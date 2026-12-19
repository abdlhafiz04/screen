import http from 'node:http';
import {
  ENFORCEMENT_ACTIONS,
  FOCUS_PROFILES,
  detectStrictDowngrade,
  escapeCsvCell,
  evaluateEnforcement,
  generateChallenge,
  validateAppRule,
  validateEmail,
  validatePolicyPatch,
  validateSchedule,
  verifyChallengeAnswer,
} from '../../../packages/shared-core/src/index.js';
import { appendAuditLog, verifyAuditChain } from './audit.js';
import { loadConfig } from './config.js';
import {
  generatePairingCode,
  hashPassword,
  hmacSha256Hex,
  randomId,
  randomSecret,
  sha256Hex,
  signToken,
  verifyPassword,
  verifyToken,
} from './crypto.js';
import { openDatabase } from './db.js';
import { EventHub } from './events.js';
import { RateLimiter, applyCors, parseBearerToken, readJsonBody, sendJson } from './http-utils.js';
import { startScheduler } from './scheduler.js';
import { provisionUserDefaults, seedDemoAccount } from './seed.js';

function mapAppRow(row) {
  return {
    id: row.id,
    name: row.name,
    packageName: row.package_name,
    bundleId: row.bundle_id,
    category: row.category,
    icon: row.icon,
    color: row.color,
    limitMinutes: row.limit_minutes,
    strictBlock: Boolean(row.strict_block),
    isWhitelisted: Boolean(row.is_whitelisted),
    usedSeconds: row.used_seconds,
    createdAt: row.created_at,
  };
}

function mapScheduleRow(row) {
  return {
    id: row.id,
    name: row.name,
    type: row.type,
    startHour: row.start_hour,
    startMinute: row.start_minute,
    endHour: row.end_hour,
    endMinute: row.end_minute,
    daysOfWeek: JSON.parse(row.days_json || '[]'),
    blockedCategories: JSON.parse(row.blocked_categories_json || '[]'),
    enabled: Boolean(row.enabled),
    strictLock: Boolean(row.strict_lock),
  };
}

function mapDeviceRow(row) {
  return {
    id: row.id,
    name: row.name,
    platform: row.platform,
    osVersion: row.os_version,
    agentVersion: row.agent_version,
    status: row.status,
    batteryPercent: row.battery_percent,
    lastForegroundApp: row.last_foreground_app,
    lastRiskScore: row.last_risk_score,
    accessibilityEnabled: Boolean(row.accessibility_enabled),
    deviceAdminEnabled: Boolean(row.device_admin_enabled),
    overlayEnabled: Boolean(row.overlay_enabled),
    lastSeenAt: row.last_seen_at,
    pairedAt: row.paired_at,
  };
}

function mapFocusRow(row) {
  return {
    id: row.id,
    profileId: row.profile_id,
    name: row.name,
    durationMinutes: row.duration_minutes,
    blockedCategories: JSON.parse(row.blocked_categories_json || '[]'),
    strict: Boolean(row.strict),
    xpReward: row.xp_reward,
    status: row.status,
    distractionAttempts: row.distraction_attempts,
    startedAt: row.started_at,
    endsAtMs: row.ends_at_ms,
    completedAt: row.completed_at,
  };
}

function buildWebhookAlert(db, config, { userId, eventType, payload }) {
  const guardians = db
    .prepare(
      `SELECT id, webhook_url FROM guardians WHERE user_id = ? AND status = 'ACTIVE' AND webhook_url IS NOT NULL AND webhook_url != ''`
    )
    .all(userId);
  const nowIso = new Date().toISOString();
  for (const g of guardians) {
    const body = JSON.stringify({ eventType, timestamp: nowIso, payload });
    const sig = hmacSha256Hex(body, config.webhookSigningSecret);
    // Recorded cleanly without making unrequested external network calls from sandbox
    db.prepare(
      `INSERT INTO webhook_deliveries (id, user_id, guardian_id, event_type, target_url, status, response_code, payload_json, signature, created_at)
       VALUES (?, ?, ?, ?, ?, 'QUEUED', 202, ?, ?, ?)`
    ).run(randomId('whk'), userId, g.id, eventType, g.webhook_url, body, sig, nowIso);
  }
}

export function createApiServer(overrides = {}) {
  const config = loadConfig(overrides);
  const db = openDatabase(config.dbPath);
  const eventHub = new EventHub();
  const limiter = new RateLimiter(config.rateLimitMaxRequests, config.rateLimitWindowSeconds);
  const startedAt = Date.now();

  if (config.seedDemoData) {
    seedDemoAccount(db);
  }

  const scheduler = config.enableScheduler ? startScheduler({ db, eventHub, config }) : null;

  function getAuthContext(req, url) {
    const deviceToken = req.headers['x-device-token'];
    if (deviceToken) {
      const tokenHash = sha256Hex(deviceToken);
      const dev = db.prepare('SELECT * FROM devices WHERE device_token_hash = ?').get(tokenHash);
      if (dev) {
        return { userId: dev.user_id, deviceId: dev.id, actor: `device:${dev.id}` };
      }
    }
    const bearer = parseBearerToken(req) || url.searchParams.get('token');
    if (bearer) {
      const decoded = verifyToken(bearer, config.tokenSecret);
      if (decoded?.sub) {
        return { userId: decoded.sub, email: decoded.email, deviceId: null, actor: decoded.email };
      }
    }
    return null;
  }

  function loadUserState(userId) {
    const user = db.prepare('SELECT * FROM users WHERE id = ?').get(userId);
    const policyRow = db.prepare('SELECT * FROM policies WHERE user_id = ?').get(userId);
    const policy = policyRow ? JSON.parse(policyRow.config_json) : {};
    const apps = db.prepare('SELECT * FROM apps WHERE user_id = ? ORDER BY is_whitelisted ASC, used_seconds DESC').all(userId).map(mapAppRow);
    const schedules = db.prepare('SELECT * FROM schedules WHERE user_id = ?').all(userId).map(mapScheduleRow);
    const activeFocusRow = db
      .prepare(`SELECT * FROM focus_sessions WHERE user_id = ? AND status = 'ACTIVE' ORDER BY started_at DESC LIMIT 1`)
      .get(userId);
    const activeLockoutRow = db
      .prepare(`SELECT * FROM lockouts WHERE user_id = ? AND status = 'ACTIVE' ORDER BY created_at DESC LIMIT 1`)
      .get(userId);
    return {
      user,
      policyRow,
      policy,
      apps,
      schedules,
      activeFocus: activeFocusRow ? mapFocusRow(activeFocusRow) : null,
      activeLockout: activeLockoutRow || null,
    };
  }

  function buildAnalyticsSummary(userId) {
    const rollups = db
      .prepare('SELECT * FROM daily_rollups WHERE user_id = ? ORDER BY date_key ASC LIMIT 14')
      .all(userId);
    const telemetry = db
      .prepare('SELECT hour_of_day, seconds_delta, pickups_delta, risk_score FROM usage_telemetry WHERE user_id = ?')
      .all(userId);
    const apps = db.prepare('SELECT category, used_seconds, limit_minutes, is_whitelisted FROM apps WHERE user_id = ?').all(userId);

    const heatmap = Array.from({ length: 24 }, (_, hour) => ({
      hour,
      minutes: 0,
      pickups: 0,
      avgRisk: 0,
      samples: 0,
    }));
    for (const row of telemetry) {
      const slot = heatmap[row.hour_of_day];
      if (!slot) continue;
      slot.minutes += row.seconds_delta / 60;
      slot.pickups += row.pickups_delta;
      slot.avgRisk += row.risk_score;
      slot.samples += 1;
    }
    for (const slot of heatmap) {
      slot.minutes = Math.round(slot.minutes);
      slot.avgRisk = slot.samples ? Math.round(slot.avgRisk / slot.samples) : 0;
      delete slot.samples;
    }

    const categoryMap = {};
    for (const a of apps) {
      if (a.is_whitelisted) continue;
      categoryMap[a.category] = (categoryMap[a.category] || 0) + Math.round(a.used_seconds / 60);
    }

    const totalWeeklyHours = rollups.reduce((s, r) => s + r.total_seconds / 3600, 0);
    const goalMetDays = rollups.filter((r) => r.total_seconds <= r.goal_seconds).length;
    const totalLockouts = rollups.reduce((s, r) => s + r.lockouts, 0);
    const totalFocusMinutes = rollups.reduce((s, r) => s + r.focus_minutes, 0);

    const user = db.prepare('SELECT streak_days, xp_points FROM users WHERE id = ?').get(userId);

    return {
      weekly: rollups.map((r) => ({
        dateKey: r.date_key,
        day: r.label,
        hours: Number((r.total_seconds / 3600).toFixed(2)),
        goalHours: Number((r.goal_seconds / 3600).toFixed(2)),
        pickups: r.pickups,
        lockouts: r.lockouts,
        focusMinutes: r.focus_minutes,
        peakRisk: r.peak_risk,
      })),
      heatmap24h: heatmap,
      categories: Object.entries(categoryMap).map(([category, minutes]) => ({ category, minutes })),
      kpis: {
        avgDailyHours: rollups.length ? Number((totalWeeklyHours / rollups.length).toFixed(2)) : 0,
        goalMetDays,
        totalDays: rollups.length,
        totalLockouts,
        totalFocusMinutes,
        streakDays: user?.streak_days ?? 0,
        xpPoints: user?.xp_points ?? 0,
        level: Math.max(1, Math.floor((user?.xp_points ?? 0) / 250) + 1),
      },
    };
  }

  const server = http.createServer(async (req, res) => {
    try {
      applyCors(req, res, config.allowedOrigins);
      if (req.method === 'OPTIONS') {
        res.writeHead(204);
        res.end();
        return;
      }

      const url = new URL(req.url || '/', `http://${req.headers.host || 'localhost'}`);
      const pathname = url.pathname.replace(/\/+$/, '') || '/';
      const method = req.method || 'GET';

      // Rate limiting (skip health check)
      if (pathname !== '/api/v1/health') {
        const clientKey = req.socket.remoteAddress || 'unknown';
        const rate = limiter.allow(clientKey);
        if (!rate.allowed) {
          return sendJson(res, 429, { error: 'Rate limit exceeded. Slow down.' });
        }
      }

      // ---- HEALTH & METRICS ----
      if (method === 'GET' && pathname === '/api/v1/health') {
        const userCount = db.prepare('SELECT COUNT(*) AS c FROM users').get().c;
        const deviceCount = db.prepare('SELECT COUNT(*) AS c FROM devices').get().c;
        const auditCount = db.prepare('SELECT COUNT(*) AS c FROM audit_logs').get().c;
        return sendJson(res, 200, {
          status: 'ok',
          service: 'screen-guardian-api',
          version: '2.0.0',
          uptimeSeconds: Math.floor((Date.now() - startedAt) / 1000),
          database: { engine: 'sqlite-wal', users: userCount, devices: deviceCount, auditEntries: auditCount },
          sse: eventHub.getStats(),
        });
      }

      // ---- AUTH: REGISTER ----
      if (method === 'POST' && pathname === '/api/v1/auth/register') {
        const body = await readJsonBody(req);
        const email = String(body.email || '').trim().toLowerCase();
        const password = String(body.password || '');
        const displayName = String(body.displayName || email.split('@')[0] || 'User').trim();
        if (!validateEmail(email)) return sendJson(res, 400, { error: 'Valid email is required.' });
        if (password.length < 8) return sendJson(res, 400, { error: 'Password must be at least 8 characters.' });

        const existing = db.prepare('SELECT id FROM users WHERE email = ?').get(email);
        if (existing) return sendJson(res, 409, { error: 'Email already registered.' });

        const userId = randomId('usr');
        const nowIso = new Date().toISOString();
        db.prepare(
          `INSERT INTO users (id, email, display_name, password_hash, streak_days, xp_points, sos_used_today, sos_reset_date, created_at)
           VALUES (?, ?, ?, ?, 0, 100, 0, ?, ?)`
        ).run(userId, email, displayName, hashPassword(password), nowIso.slice(0, 10), nowIso);

        provisionUserDefaults(db, userId, { withDemoHistory: false });
        appendAuditLog(db, {
          userId,
          actor: email,
          eventType: 'USER_REGISTERED',
          severity: 'INFO',
          summary: `Account created for ${email}.`,
        });

        const token = signToken({ sub: userId, email }, config.tokenSecret);
        return sendJson(res, 201, {
          token,
          user: { id: userId, email, displayName, streakDays: 0, xpPoints: 100 },
        });
      }

      // ---- AUTH: LOGIN ----
      if (method === 'POST' && pathname === '/api/v1/auth/login') {
        const body = await readJsonBody(req);
        const email = String(body.email || '').trim().toLowerCase();
        const password = String(body.password || '');
        const user = db.prepare('SELECT * FROM users WHERE email = ?').get(email);
        if (!user || !verifyPassword(password, user.password_hash)) {
          return sendJson(res, 401, { error: 'Invalid email or password.' });
        }
        const token = signToken({ sub: user.id, email: user.email }, config.tokenSecret);
        appendAuditLog(db, {
          userId: user.id,
          actor: user.email,
          eventType: 'USER_LOGIN',
          severity: 'INFO',
          summary: `Successful login for ${user.email}.`,
        });
        return sendJson(res, 200, {
          token,
          user: {
            id: user.id,
            email: user.email,
            displayName: user.display_name,
            streakDays: user.streak_days,
            xpPoints: user.xp_points,
          },
        });
      }

      // ---- DEVICE PAIRING COMPLETE (Public w/ valid 6-digit code) ----
      if (method === 'POST' && pathname === '/api/v1/devices/pair/complete') {
        const body = await readJsonBody(req);
        const code = String(body.code || '').trim();
        const row = db
          .prepare('SELECT * FROM pairing_codes WHERE code = ? AND used = 0')
          .get(code);
        if (!row || row.expires_at_ms < Date.now()) {
          return sendJson(res, 400, { error: 'Pairing code is invalid or expired.' });
        }
        const deviceId = randomId('dev');
        const deviceToken = `sgdev_${randomSecret(24)}`;
        const hmacSecret = randomSecret(24);
        const nowIso = new Date().toISOString();

        db.prepare(
          `INSERT INTO devices (id, user_id, name, platform, os_version, agent_version, device_token_hash, hmac_secret, status, battery_percent, accessibility_enabled, device_admin_enabled, overlay_enabled, last_seen_at, paired_at)
           VALUES (?, ?, ?, ?, ?, ?, ?, ?, 'ONLINE', ?, ?, ?, ?, ?, ?)`
        ).run(
          deviceId,
          row.user_id,
          String(body.deviceName || row.label || 'Paired Device'),
          String(body.platform || 'android'),
          String(body.osVersion || 'Unknown'),
          String(body.agentVersion || '2.0.0'),
          sha256Hex(deviceToken),
          hmacSecret,
          Number.isFinite(body.batteryPercent) ? body.batteryPercent : 100,
          body.accessibilityEnabled ? 1 : 0,
          body.deviceAdminEnabled ? 1 : 0,
          body.overlayEnabled ? 1 : 0,
          nowIso,
          nowIso
        );
        db.prepare('UPDATE pairing_codes SET used = 1 WHERE code = ?').run(code);

        appendAuditLog(db, {
          userId: row.user_id,
          actor: `device:${deviceId}`,
          eventType: 'DEVICE_PAIRED',
          severity: 'INFO',
          summary: `Paired new ${body.platform || 'android'} device "${body.deviceName || row.label}".`,
          metadata: { deviceId, platform: body.platform || 'android' },
        });
        eventHub.publish(row.user_id, 'device.paired', { deviceId, name: body.deviceName || row.label });

        return sendJson(res, 200, {
          deviceId,
          deviceToken,
          hmacSecret,
          syncIntervalSeconds: 15,
        });
      }

      // ---- AUTHENTICATED ROUTES BELOW ----
      const auth = getAuthContext(req, url);
      if (!auth) {
        return sendJson(res, 401, { error: 'Authentication required (Bearer token or X-Device-Token).' });
      }
      const { userId, actor } = auth;

      // ---- REAL-TIME SSE STREAM ----
      if (method === 'GET' && pathname === '/api/v1/events/stream') {
        res.writeHead(200, {
          'Content-Type': 'text/event-stream',
          'Cache-Control': 'no-cache, no-transform',
          Connection: 'keep-alive',
          'X-Accel-Buffering': 'no',
        });
        const unsubscribe = eventHub.subscribe(userId, res);
        req.on('close', unsubscribe);
        return;
      }

      // ---- AUTH: ME ----
      if (method === 'GET' && pathname === '/api/v1/auth/me') {
        const user = db.prepare('SELECT id, email, display_name, streak_days, xp_points, sos_used_today, created_at FROM users WHERE id = ?').get(userId);
        if (!user) return sendJson(res, 404, { error: 'User not found.' });
        return sendJson(res, 200, {
          id: user.id,
          email: user.email,
          displayName: user.display_name,
          streakDays: user.streak_days,
          xpPoints: user.xp_points,
          sosUsedToday: user.sos_used_today,
          createdAt: user.created_at,
        });
      }

      // ---- DASHBOARD OVERVIEW ----
      if (method === 'GET' && pathname === '/api/v1/dashboard/overview') {
        const state = loadUserState(userId);
        const devices = db.prepare('SELECT * FROM devices WHERE user_id = ? ORDER BY paired_at DESC').all(userId).map(mapDeviceRow);
        const pendingChanges = db
          .prepare(`SELECT * FROM pending_policy_changes WHERE user_id = ? AND status = 'PENDING' ORDER BY apply_after_ms ASC`)
          .all(userId)
          .map((r) => ({
            id: r.id,
            patch: JSON.parse(r.patch_json),
            reasons: JSON.parse(r.reasons_json),
            requestedAt: r.requested_at,
            applyAfterMs: r.apply_after_ms,
          }));
        const guardians = db.prepare('SELECT * FROM guardians WHERE user_id = ? ORDER BY created_at DESC').all(userId);
        const guardianRequests = db.prepare('SELECT * FROM guardian_requests WHERE user_id = ? ORDER BY created_at DESC LIMIT 20').all(userId);
        const webhooks = db.prepare('SELECT id, event_type, target_url, status, response_code, created_at FROM webhook_deliveries WHERE user_id = ? ORDER BY created_at DESC LIMIT 15').all(userId);
        const auditLogs = db.prepare('SELECT id, seq, actor, event_type, severity, summary, prev_hash, entry_hash, created_at FROM audit_logs WHERE user_id = ? ORDER BY seq DESC LIMIT 25').all(userId);

        const evaluation = evaluateEnforcement({
          policy: state.policy,
          apps: state.apps,
          schedules: state.schedules,
          activeApp: state.apps.find((a) => !a.isWhitelisted) || null,
          totalDailySeconds: state.policyRow.total_daily_seconds,
          currentSessionSeconds: state.policyRow.current_session_seconds,
          pickupsToday: state.policyRow.pickups_today,
          lockoutCountToday: state.policyRow.lockout_count_today,
          snoozeUntilTimestamp: state.policyRow.snooze_until_ms,
          activeFocusSession: state.activeFocus,
        });

        return sendJson(res, 200, {
          user: {
            id: state.user.id,
            email: state.user.email,
            displayName: state.user.display_name,
            streakDays: state.user.streak_days,
            xpPoints: state.user.xp_points,
            sosUsedToday: state.user.sos_used_today,
          },
          policy: state.policy,
          counters: {
            totalDailySeconds: state.policyRow.total_daily_seconds,
            currentSessionSeconds: state.policyRow.current_session_seconds,
            pickupsToday: state.policyRow.pickups_today,
            lockoutCountToday: state.policyRow.lockout_count_today,
            snoozeUntilMs: state.policyRow.snooze_until_ms,
          },
          pendingPolicyChanges: pendingChanges,
          evaluation,
          apps: state.apps,
          schedules: state.schedules,
          devices,
          activeFocus: state.activeFocus,
          focusProfiles: FOCUS_PROFILES,
          activeLockout: state.activeLockout,
          guardians,
          guardianRequests,
          webhooks,
          analytics: buildAnalyticsSummary(userId),
          auditLogs,
        });
      }

      // ---- POLICIES ----
      if (method === 'GET' && pathname === '/api/v1/policies') {
        const state = loadUserState(userId);
        const pending = db
          .prepare(`SELECT * FROM pending_policy_changes WHERE user_id = ? AND status = 'PENDING'`)
          .all(userId)
          .map((r) => ({
            id: r.id,
            patch: JSON.parse(r.patch_json),
            reasons: JSON.parse(r.reasons_json),
            applyAfterMs: r.apply_after_ms,
            requestedAt: r.requested_at,
          }));
        return sendJson(res, 200, {
          policy: state.policy,
          counters: {
            totalDailySeconds: state.policyRow.total_daily_seconds,
            currentSessionSeconds: state.policyRow.current_session_seconds,
            pickupsToday: state.policyRow.pickups_today,
            lockoutCountToday: state.policyRow.lockout_count_today,
            snoozeUntilMs: state.policyRow.snooze_until_ms,
          },
          schedules: state.schedules,
          pendingChanges: pending,
        });
      }

      if (method === 'PUT' && pathname === '/api/v1/policies') {
        const body = await readJsonBody(req);
        const errors = validatePolicyPatch(body);
        if (errors.length > 0) return sendJson(res, 400, { error: errors.join(' '), errors });

        const state = loadUserState(userId);
        const bypassCooldown = Boolean(body.forceImmediate && !state.policy.strictModeEnabled);
        const downgrade = detectStrictDowngrade(state.policy, body);

        if (downgrade.isDowngrade && !bypassCooldown && state.policy.strictCooldownMinutes > 0) {
          const changeId = randomId('pcr');
          const applyAfterMs = Date.now() + state.policy.strictCooldownMinutes * 60_000;
          const nowIso = new Date().toISOString();
          db.prepare(
            `INSERT INTO pending_policy_changes (id, user_id, patch_json, reasons_json, status, requested_at, apply_after_ms)
             VALUES (?, ?, ?, ?, 'PENDING', ?, ?)`
          ).run(changeId, userId, JSON.stringify(body), JSON.stringify(downgrade.reasons), nowIso, applyAfterMs);

          appendAuditLog(db, {
            userId,
            actor,
            eventType: 'POLICY_DOWNGRADE_QUEUED',
            severity: 'WARN',
            summary: `Anti-tamper cooldown queued strict policy downgrade for ${state.policy.strictCooldownMinutes}m.`,
            metadata: { changeId, reasons: downgrade.reasons },
          });
          buildWebhookAlert(db, config, {
            userId,
            eventType: 'tamper.policy_downgrade_requested',
            payload: { reasons: downgrade.reasons, applyAfterMs },
          });
          eventHub.publish(userId, 'policy.pending_downgrade', { changeId, applyAfterMs, reasons: downgrade.reasons });

          return sendJson(res, 202, {
            queued: true,
            changeId,
            applyAfterMs,
            cooldownMinutes: state.policy.strictCooldownMinutes,
            reasons: downgrade.reasons,
            message: `Strict Mode anti-tamper active: weakening changes are delayed by ${state.policy.strictCooldownMinutes} minutes.`,
          });
        }

        const merged = { ...state.policy, ...body };
        delete merged.forceImmediate;
        db.prepare('UPDATE policies SET config_json = ?, updated_at = ? WHERE user_id = ?').run(
          JSON.stringify(merged),
          new Date().toISOString(),
          userId
        );
        appendAuditLog(db, {
          userId,
          actor,
          eventType: 'POLICY_UPDATED',
          severity: 'INFO',
          summary: 'Global screen-time policy updated.',
          metadata: { changedKeys: Object.keys(body) },
        });
        eventHub.publish(userId, 'policy.updated', { policy: merged });
        return sendJson(res, 200, { queued: false, policy: merged });
      }

      const cancelMatch = pathname.match(/^\/api\/v1\/policies\/pending\/([^/]+)\/cancel$/);
      if (method === 'POST' && cancelMatch) {
        const changeId = cancelMatch[1];
        const resUpdate = db
          .prepare(
            `UPDATE pending_policy_changes SET status = 'CANCELLED', resolved_at = ? WHERE id = ? AND user_id = ? AND status = 'PENDING'`
          )
          .run(new Date().toISOString(), changeId, userId);
        if (resUpdate.changes === 0) return sendJson(res, 404, { error: 'Pending change not found.' });
        appendAuditLog(db, {
          userId,
          actor,
          eventType: 'POLICY_DOWNGRADE_CANCELLED',
          severity: 'INFO',
          summary: `Cancelled pending policy downgrade ${changeId}.`,
        });
        return sendJson(res, 200, { cancelled: true, changeId });
      }

      // ---- APPS ----
      if (method === 'GET' && pathname === '/api/v1/apps') {
        const apps = db.prepare('SELECT * FROM apps WHERE user_id = ? ORDER BY is_whitelisted ASC, used_seconds DESC').all(userId).map(mapAppRow);
        return sendJson(res, 200, { apps });
      }

      if (method === 'POST' && pathname === '/api/v1/apps') {
        const body = await readJsonBody(req);
        const errors = validateAppRule(body);
        if (errors.length > 0) return sendJson(res, 400, { error: errors.join(' '), errors });

        const appId = String(body.id || body.name.toLowerCase().replace(/[^a-z0-9]+/g, '-')).slice(0, 40);
        const nowIso = new Date().toISOString();
        db.prepare(
          `INSERT INTO apps (id, user_id, name, package_name, bundle_id, category, icon, color, limit_minutes, strict_block, is_whitelisted, used_seconds, created_at)
           VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, 0, ?)`
        ).run(
          appId,
          userId,
          body.name.trim(),
          body.packageName || `com.custom.${appId}`,
          body.bundleId || `com.custom.${appId}`,
          body.category || 'Social Media',
          body.icon || '📱',
          body.color || 'cyan',
          Number(body.limitMinutes || 30),
          body.strictBlock === false ? 0 : 1,
          body.isWhitelisted ? 1 : 0,
          nowIso
        );
        const created = mapAppRow(db.prepare('SELECT * FROM apps WHERE user_id = ? AND id = ?').get(userId, appId));
        appendAuditLog(db, {
          userId,
          actor,
          eventType: 'APP_RULE_CREATED',
          severity: 'INFO',
          summary: `Added app rule "${created.name}" (${created.limitMinutes}m/day).`,
          metadata: { appId },
        });
        eventHub.publish(userId, 'app.updated', { app: created });
        return sendJson(res, 201, { app: created });
      }

      const appMatch = pathname.match(/^\/api\/v1\/apps\/([^/]+)$/);
      if (appMatch && method === 'PATCH') {
        const appId = appMatch[1];
        const existing = db.prepare('SELECT * FROM apps WHERE user_id = ? AND id = ?').get(userId, appId);
        if (!existing) return sendJson(res, 404, { error: 'App rule not found.' });
        const body = await readJsonBody(req);
        const nextLimit = body.limitMinutes !== undefined ? Number(body.limitMinutes) : existing.limit_minutes;
        const nextStrict = body.strictBlock !== undefined ? (body.strictBlock ? 1 : 0) : existing.strict_block;
        const nextWhite = body.isWhitelisted !== undefined ? (body.isWhitelisted ? 1 : 0) : existing.is_whitelisted;
        const nextCat = body.category !== undefined ? String(body.category) : existing.category;
        const nextUsed = body.usedSeconds !== undefined ? Math.max(0, Number(body.usedSeconds)) : existing.used_seconds;

        db.prepare(
          `UPDATE apps SET limit_minutes = ?, strict_block = ?, is_whitelisted = ?, category = ?, used_seconds = ? WHERE user_id = ? AND id = ?`
        ).run(nextLimit, nextStrict, nextWhite, nextCat, nextUsed, userId, appId);

        const updated = mapAppRow(db.prepare('SELECT * FROM apps WHERE user_id = ? AND id = ?').get(userId, appId));
        appendAuditLog(db, {
          userId,
          actor,
          eventType: 'APP_RULE_UPDATED',
          severity: 'INFO',
          summary: `Updated "${updated.name}" (${updated.limitMinutes}m, strict=${updated.strictBlock}).`,
        });
        eventHub.publish(userId, 'app.updated', { app: updated });
        return sendJson(res, 200, { app: updated });
      }

      if (appMatch && method === 'DELETE') {
        const appId = appMatch[1];
        const deleted = db.prepare('DELETE FROM apps WHERE user_id = ? AND id = ?').run(userId, appId);
        if (deleted.changes === 0) return sendJson(res, 404, { error: 'App rule not found.' });
        appendAuditLog(db, {
          userId,
          actor,
          eventType: 'APP_RULE_DELETED',
          severity: 'INFO',
          summary: `Removed app rule "${appId}".`,
        });
        return sendJson(res, 200, { deleted: true, id: appId });
      }

      // ---- SCHEDULES ----
      if (method === 'GET' && pathname === '/api/v1/schedules') {
        const schedules = db.prepare('SELECT * FROM schedules WHERE user_id = ?').all(userId).map(mapScheduleRow);
        return sendJson(res, 200, { schedules });
      }

      if (method === 'POST' && pathname === '/api/v1/schedules') {
        const body = await readJsonBody(req);
        const errors = validateSchedule(body);
        if (errors.length > 0) return sendJson(res, 400, { error: errors.join(' '), errors });
        const id = randomId('sch');
        db.prepare(
          `INSERT INTO schedules (id, user_id, name, type, start_hour, start_minute, end_hour, end_minute, days_json, blocked_categories_json, enabled, strict_lock)
           VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`
        ).run(
          id,
          userId,
          body.name.trim(),
          body.type || 'DOWNTIME',
          Number(body.startHour),
          Number(body.startMinute || 0),
          Number(body.endHour),
          Number(body.endMinute || 0),
          JSON.stringify(body.daysOfWeek || [0, 1, 2, 3, 4, 5, 6]),
          JSON.stringify(body.blockedCategories || ['Social Media', 'Video', 'Games']),
          body.enabled === false ? 0 : 1,
          body.strictLock === false ? 0 : 1
        );
        const created = mapScheduleRow(db.prepare('SELECT * FROM schedules WHERE user_id = ? AND id = ?').get(userId, id));
        eventHub.publish(userId, 'schedule.updated', { schedule: created });
        return sendJson(res, 201, { schedule: created });
      }

      const schMatch = pathname.match(/^\/api\/v1\/schedules\/([^/]+)$/);
      if (schMatch && method === 'PATCH') {
        const schId = schMatch[1];
        const row = db.prepare('SELECT * FROM schedules WHERE user_id = ? AND id = ?').get(userId, schId);
        if (!row) return sendJson(res, 404, { error: 'Schedule not found.' });
        const body = await readJsonBody(req);
        db.prepare('UPDATE schedules SET enabled = ?, strict_lock = ? WHERE user_id = ? AND id = ?').run(
          body.enabled !== undefined ? (body.enabled ? 1 : 0) : row.enabled,
          body.strictLock !== undefined ? (body.strictLock ? 1 : 0) : row.strict_lock,
          userId,
          schId
        );
        const updated = mapScheduleRow(db.prepare('SELECT * FROM schedules WHERE user_id = ? AND id = ?').get(userId, schId));
        eventHub.publish(userId, 'schedule.updated', { schedule: updated });
        return sendJson(res, 200, { schedule: updated });
      }

      if (schMatch && method === 'DELETE') {
        db.prepare('DELETE FROM schedules WHERE user_id = ? AND id = ?').run(userId, schMatch[1]);
        return sendJson(res, 200, { deleted: true });
      }

      // ---- DEVICES ----
      if (method === 'GET' && pathname === '/api/v1/devices') {
        const devices = db.prepare('SELECT * FROM devices WHERE user_id = ? ORDER BY paired_at DESC').all(userId).map(mapDeviceRow);
        return sendJson(res, 200, { devices });
      }

      if (method === 'POST' && pathname === '/api/v1/devices/pair/code') {
        const body = await readJsonBody(req);
        const code = generatePairingCode();
        const expiresAtMs = Date.now() + 10 * 60_000;
        db.prepare(
          `INSERT INTO pairing_codes (code, user_id, label, expires_at_ms, used, created_at)
           VALUES (?, ?, ?, ?, 0, ?)`
        ).run(code, userId, String(body.label || 'New Mobile Device'), expiresAtMs, new Date().toISOString());
        return sendJson(res, 201, { code, expiresAtMs, ttlSeconds: 600 });
      }

      const devCmdMatch = pathname.match(/^\/api\/v1\/devices\/([^/]+)\/command$/);
      if (method === 'POST' && devCmdMatch) {
        const deviceId = devCmdMatch[1];
        const dev = db.prepare('SELECT * FROM devices WHERE user_id = ? AND id = ?').get(userId, deviceId);
        if (!dev) return sendJson(res, 404, { error: 'Device not found.' });
        const body = await readJsonBody(req);
        const command = String(body.command || 'FORCE_CLOSE_HOME').toUpperCase();
        const payload = {
          deviceId,
          command,
          targetPackage: body.targetPackage || null,
          reason: body.reason || `Remote command "${command}" issued from Command Center.`,
          issuedAt: new Date().toISOString(),
        };
        const delivered = eventHub.publish(userId, 'enforcement.command', payload);
        appendAuditLog(db, {
          userId,
          actor,
          eventType: `REMOTE_CMD_${command}`,
          severity: command === 'LOCK_DEVICE' || command === 'FORCE_CLOSE_HOME' ? 'HIGH' : 'INFO',
          summary: `Sent remote command ${command} to "${dev.name}".`,
          metadata: payload,
        });
        return sendJson(res, 200, { dispatched: true, sseDelivered: delivered, command: payload });
      }

      // ---- TELEMETRY & REAL-TIME ENFORCEMENT ENGINE ----
      if (method === 'POST' && pathname === '/api/v1/telemetry/event') {
        const body = await readJsonBody(req);
        const state = loadUserState(userId);
        const secondsDelta = Math.max(0, Math.min(10_800, Number(body.secondsDelta || 0)));
        const pickupsDelta = Math.max(0, Math.min(100, Number(body.pickupsDelta || 0)));
        const scrollEventsPerMin = Math.max(0, Math.min(1000, Number(body.scrollEventsPerMin || 0)));
        const appId = body.appId || null;
        const packageName = body.packageName || null;
        const deviceId = auth.deviceId || body.deviceId || null;
        const timestampMs = body.timestampMs ? Number(body.timestampMs) : Date.now();

        // Detect client clock tampering (> 120s drift from authoritative server time)
        const clockDriftSeconds = Math.round((timestampMs - Date.now()) / 1000);
        const clockTamperSuspected = Math.abs(clockDriftSeconds) > 120;

        let targetApp = state.apps.find(
          (a) =>
            (appId && a.id === appId) ||
            (packageName && String(a.packageName || '').toLowerCase() === String(packageName).toLowerCase())
        );

        let nextDaily = state.policyRow.total_daily_seconds;
        let nextSession = state.policyRow.current_session_seconds;
        let nextPickups = state.policyRow.pickups_today + pickupsDelta;

        if (!targetApp || !targetApp.isWhitelisted) {
          nextDaily += secondsDelta;
          nextSession = body.resetSession ? 0 : nextSession + secondsDelta;
        }

        if (targetApp && secondsDelta > 0) {
          const updatedUsed = targetApp.usedSeconds + secondsDelta;
          db.prepare('UPDATE apps SET used_seconds = ? WHERE user_id = ? AND id = ?').run(
            updatedUsed,
            userId,
            targetApp.id
          );
          targetApp = { ...targetApp, usedSeconds: updatedUsed };
          state.apps = state.apps.map((a) => (a.id === targetApp.id ? targetApp : a));
        }

        const nowIso = new Date().toISOString();
        const decision = evaluateEnforcement({
          policy: state.policy,
          apps: state.apps,
          schedules: state.schedules,
          activeApp: targetApp || null,
          packageName: packageName || targetApp?.packageName || null,
          totalDailySeconds: nextDaily,
          currentSessionSeconds: nextSession,
          pickupsToday: nextPickups,
          scrollEventsPerMin,
          lockoutCountToday: state.policyRow.lockout_count_today,
          snoozeUntilTimestamp: state.policyRow.snooze_until_ms,
          activeFocusSession: state.activeFocus,
          timestampMs: Date.now(), // Always trust authoritative server clock!
        });

        let lockoutCountToday = state.policyRow.lockout_count_today;
        let activeLockout = null;

        if (decision.shouldCloseApp) {
          lockoutCountToday += 1;
          const lockoutId = randomId('lck');
          db.prepare(
            `INSERT INTO lockouts (id, user_id, device_id, app_id, action, reason, risk_score, cooldown_seconds, status, created_at)
             VALUES (?, ?, ?, ?, ?, ?, ?, ?, 'ACTIVE', ?)`
          ).run(
            lockoutId,
            userId,
            deviceId,
            targetApp?.id || packageName || null,
            decision.action,
            decision.reasons.join(' '),
            decision.riskScore,
            decision.cooldownSeconds,
            nowIso
          );
          activeLockout = {
            id: lockoutId,
            action: decision.action,
            reason: decision.reasons.join(' '),
            riskScore: decision.riskScore,
            cooldownSeconds: decision.cooldownSeconds,
            createdAt: nowIso,
          };

          if (state.activeFocus) {
            db.prepare('UPDATE focus_sessions SET distraction_attempts = distraction_attempts + 1 WHERE id = ?').run(
              state.activeFocus.id
            );
          }

          appendAuditLog(db, {
            userId,
            actor,
            eventType: decision.tamperAttempt ? 'TAMPER_ATTEMPT_BLOCKED' : 'APP_FORCE_CLOSED',
            severity: decision.severity,
            summary: `${decision.action} triggered (risk ${decision.riskScore}): ${decision.reasons[0]}`,
            metadata: { appId: targetApp?.id || packageName, deviceId, clockDriftSeconds },
          });
          buildWebhookAlert(db, config, {
            userId,
            eventType: `enforcement.${decision.action.toLowerCase()}`,
            payload: { appId: targetApp?.id || packageName, riskScore: decision.riskScore, reasons: decision.reasons },
          });
        }

        if (clockTamperSuspected) {
          appendAuditLog(db, {
            userId,
            actor,
            eventType: 'CLOCK_DRIFT_TAMPER_ALERT',
            severity: 'HIGH',
            summary: `Device clock drift of ${clockDriftSeconds}s detected; authoritative server time enforced.`,
            metadata: { deviceId, clockDriftSeconds },
          });
        }

        db.prepare(
          `UPDATE policies
           SET total_daily_seconds = ?, current_session_seconds = ?, pickups_today = ?, lockout_count_today = ?, updated_at = ?
           WHERE user_id = ?`
        ).run(nextDaily, nextSession, nextPickups, lockoutCountToday, nowIso, userId);

        if (deviceId) {
          db.prepare(
            `UPDATE devices
             SET status = 'ONLINE', last_seen_at = ?, last_foreground_app = ?, last_risk_score = ?, battery_percent = COALESCE(?, battery_percent)
             WHERE id = ? AND user_id = ?`
          ).run(
            nowIso,
            packageName || targetApp?.packageName || null,
            decision.riskScore,
            Number.isFinite(body.batteryPercent) ? body.batteryPercent : null,
            deviceId,
            userId
          );
        }

        db.prepare(
          `INSERT INTO usage_telemetry (id, user_id, device_id, app_id, package_name, seconds_delta, pickups_delta, scroll_events_per_min, hour_of_day, risk_score, enforcement_action, reasons_json, created_at)
           VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`
        ).run(
          randomId('tel'),
          userId,
          deviceId,
          targetApp?.id || null,
          packageName || targetApp?.packageName || null,
          secondsDelta,
          pickupsDelta,
          scrollEventsPerMin,
          new Date().getHours(),
          decision.riskScore,
          decision.action,
          JSON.stringify(decision.reasons),
          nowIso
        );

        const todayKey = nowIso.slice(0, 10);
        const dayLabel = ['Sun', 'Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat'][new Date().getDay()];
        db.prepare(
          `INSERT INTO daily_rollups (user_id, date_key, label, total_seconds, goal_seconds, pickups, lockouts, focus_minutes, peak_risk)
           VALUES (?, ?, ?, ?, ?, ?, ?, 0, ?)
           ON CONFLICT(user_id, date_key) DO UPDATE SET
             total_seconds = ?, pickups = ?, lockouts = ?, peak_risk = MAX(peak_risk, ?)`
        ).run(
          userId,
          todayKey,
          dayLabel,
          nextDaily,
          state.policy.dailyGoalMinutes * 60,
          nextPickups,
          lockoutCountToday,
          decision.riskScore,
          nextDaily,
          nextPickups,
          lockoutCountToday,
          decision.riskScore
        );

        const eventPayload = {
          decision,
          counters: {
            totalDailySeconds: nextDaily,
            currentSessionSeconds: nextSession,
            pickupsToday: nextPickups,
            lockoutCountToday,
          },
          activeLockout,
          clockTamperSuspected,
        };
        eventHub.publish(userId, decision.shouldCloseApp ? 'enforcement.lockout' : 'telemetry.ingested', eventPayload);
        return sendJson(res, 200, eventPayload);
      }

      // ---- RESET DEMO DAY COUNTERS ----
      if (method === 'POST' && pathname === '/api/v1/telemetry/reset-day') {
        const nowIso = new Date().toISOString();
        db.prepare(
          `UPDATE policies SET total_daily_seconds = 0, current_session_seconds = 0, pickups_today = 0, lockout_count_today = 0, snooze_until_ms = 0, updated_at = ? WHERE user_id = ?`
        ).run(nowIso, userId);
        db.prepare('UPDATE apps SET used_seconds = 0 WHERE user_id = ?').run(userId);
        db.prepare(`UPDATE lockouts SET status = 'RESOLVED', resolved_at = ?, resolved_by = 'reset' WHERE user_id = ? AND status = 'ACTIVE'`).run(nowIso, userId);
        appendAuditLog(db, {
          userId,
          actor,
          eventType: 'COUNTERS_RESET',
          severity: 'INFO',
          summary: 'Manual reset of daily simulation usage counters.',
        });
        eventHub.publish(userId, 'telemetry.reset', { resetAt: nowIso });
        return sendJson(res, 200, { reset: true });
      }

      // ---- LOCKOUTS & CHALLENGES ----
      if (method === 'POST' && pathname === '/api/v1/lockouts/trigger') {
        const body = await readJsonBody(req);
        const state = loadUserState(userId);
        const lockoutId = randomId('lck');
        const nowIso = new Date().toISOString();
        const reason = body.reason || 'Manual extreme-usage lockout triggered from Command Center.';
        const cooldownSeconds = Number(body.cooldownSeconds || 120);
        db.prepare(
          `INSERT INTO lockouts (id, user_id, app_id, action, reason, risk_score, cooldown_seconds, status, created_at)
           VALUES (?, ?, ?, ?, ?, 100, ?, 'ACTIVE', ?)`
        ).run(lockoutId, userId, body.appId || 'all', ENFORCEMENT_ACTIONS.STRICT_LOCKOUT, reason, cooldownSeconds, nowIso);
        db.prepare('UPDATE policies SET lockout_count_today = lockout_count_today + 1, snooze_until_ms = 0, updated_at = ? WHERE user_id = ?').run(
          nowIso,
          userId
        );
        appendAuditLog(db, {
          userId,
          actor,
          eventType: 'MANUAL_LOCKOUT_TRIGGERED',
          severity: 'HIGH',
          summary: reason,
        });
        const payload = { id: lockoutId, action: ENFORCEMENT_ACTIONS.STRICT_LOCKOUT, reason, riskScore: 100, cooldownSeconds, createdAt: nowIso };
        eventHub.publish(userId, 'enforcement.lockout', { activeLockout: payload });
        return sendJson(res, 200, { lockout: payload });
      }

      if (method === 'POST' && pathname === '/api/v1/lockouts/challenge') {
        const body = await readJsonBody(req);
        const state = loadUserState(userId);
        const type = body.type || state.policy.frictionType || 'math';
        const difficulty = Math.min(3, Math.floor((state.policyRow.lockout_count_today || 0) / 2) + 1);
        const generated = generateChallenge(type, difficulty);
        const challengeId = randomId('chl');
        const nowMs = Date.now();
        db.prepare(
          `INSERT INTO challenges (id, user_id, type, payload_json, created_at_ms, expires_at_ms, consumed)
           VALUES (?, ?, ?, ?, ?, ?, 0)`
        ).run(challengeId, userId, generated.type, JSON.stringify(generated), nowMs, nowMs + 10 * 60_000);

        return sendJson(res, 200, {
          challengeId,
          type: generated.type,
          prompt: generated.prompt,
          display: generated.display,
          hint: generated.hint,
          durationSeconds: generated.durationSeconds || null,
          expiresAtMs: nowMs + 10 * 60_000,
        });
      }

      if (method === 'POST' && pathname === '/api/v1/lockouts/unlock') {
        const body = await readJsonBody(req);
        const state = loadUserState(userId);
        const nowMs = Date.now();
        const nowIso = new Date(nowMs).toISOString();

        // Option A: Limited daily Emergency SOS pass
        if (body.useEmergencySos) {
          const todayKey = nowIso.slice(0, 10);
          const usedToday = state.user.sos_reset_date === todayKey ? state.user.sos_used_today : 0;
          const quota = state.policy.emergencySosDailyQuota ?? 2;
          if (usedToday >= quota) {
            return sendJson(res, 403, { error: `Daily Emergency SOS quota (${quota}) is exhausted. Request Guardian approval instead.` });
          }
          const minutes = state.policy.emergencySosMinutes || 5;
          const snoozeUntilMs = nowMs + minutes * 60_000;
          db.prepare('UPDATE users SET sos_used_today = ?, sos_reset_date = ? WHERE id = ?').run(usedToday + 1, todayKey, userId);
          db.prepare('UPDATE policies SET snooze_until_ms = ?, current_session_seconds = 0, updated_at = ? WHERE user_id = ?').run(snoozeUntilMs, nowIso, userId);
          db.prepare(`UPDATE lockouts SET status = 'RESOLVED', resolved_at = ?, resolved_by = 'emergency_sos' WHERE user_id = ? AND status = 'ACTIVE'`).run(nowIso, userId);
          appendAuditLog(db, {
            userId,
            actor,
            eventType: 'EMERGENCY_SOS_USED',
            severity: 'HIGH',
            summary: `Emergency SOS pass activated (${minutes}m). Used ${usedToday + 1}/${quota} today.`,
          });
          buildWebhookAlert(db, config, { userId, eventType: 'lockout.emergency_sos', payload: { minutes, used: usedToday + 1, quota } });
          eventHub.publish(userId, 'enforcement.unlocked', { method: 'emergency_sos', snoozeUntilMs });
          return sendJson(res, 200, { unlocked: true, method: 'emergency_sos', snoozeUntilMs, sosRemaining: quota - (usedToday + 1) });
        }

        // Option B: Server-verified friction challenge
        const row = db
          .prepare('SELECT * FROM challenges WHERE id = ? AND user_id = ? AND consumed = 0')
          .get(String(body.challengeId || ''), userId);
        if (!row || row.expires_at_ms < nowMs) {
          return sendJson(res, 400, { error: 'Challenge expired or already used.' });
        }
        const challenge = JSON.parse(row.payload_json);
        const elapsedSeconds = (nowMs - row.created_at_ms) / 1000;
        const check = verifyChallengeAnswer(challenge, body.answer, elapsedSeconds);
        if (!check.valid) {
          return sendJson(res, 400, { unlocked: false, error: check.reason });
        }

        const snoozeMinutes = Math.max(2, Math.min(30, Number(body.snoozeMinutes || 5)));
        const snoozeUntilMs = nowMs + snoozeMinutes * 60_000;
        db.prepare('UPDATE challenges SET consumed = 1 WHERE id = ?').run(row.id);
        db.prepare('UPDATE policies SET snooze_until_ms = ?, current_session_seconds = 0, updated_at = ? WHERE user_id = ?').run(snoozeUntilMs, nowIso, userId);
        db.prepare(`UPDATE lockouts SET status = 'RESOLVED', resolved_at = ?, resolved_by = ? WHERE user_id = ? AND status = 'ACTIVE'`).run(
          nowIso,
          `challenge:${challenge.type}`,
          userId
        );
        appendAuditLog(db, {
          userId,
          actor,
          eventType: 'LOCKOUT_UNLOCKED_CHALLENGE',
          severity: 'INFO',
          summary: `Completed ${challenge.type} friction challenge; granted ${snoozeMinutes}m pass.`,
        });
        eventHub.publish(userId, 'enforcement.unlocked', { method: challenge.type, snoozeUntilMs });
        return sendJson(res, 200, { unlocked: true, method: challenge.type, snoozeUntilMs, message: check.reason });
      }

      // ---- FOCUS SESSIONS ----
      if (method === 'GET' && pathname === '/api/v1/focus/sessions') {
        const sessions = db.prepare('SELECT * FROM focus_sessions WHERE user_id = ? ORDER BY started_at DESC LIMIT 20').all(userId).map(mapFocusRow);
        return sendJson(res, 200, { profiles: FOCUS_PROFILES, sessions });
      }

      if (method === 'POST' && pathname === '/api/v1/focus/sessions/start') {
        const body = await readJsonBody(req);
        const profile = FOCUS_PROFILES.find((p) => p.id === body.profileId) || FOCUS_PROFILES[0];
        const nowMs = Date.now();
        const durationMinutes = Number(body.durationMinutes || profile.durationMinutes);
        const id = randomId('foc');

        db.prepare(`UPDATE focus_sessions SET status = 'CANCELLED', completed_at = ? WHERE user_id = ? AND status = 'ACTIVE'`).run(
          new Date(nowMs).toISOString(),
          userId
        );
        db.prepare(
          `INSERT INTO focus_sessions (id, user_id, profile_id, name, duration_minutes, blocked_categories_json, strict, xp_reward, status, distraction_attempts, started_at, ends_at_ms)
           VALUES (?, ?, ?, ?, ?, ?, ?, ?, 'ACTIVE', 0, ?, ?)`
        ).run(
          id,
          userId,
          profile.id,
          body.name || profile.name,
          durationMinutes,
          JSON.stringify(body.blockedCategories || profile.blockedCategories),
          body.strict !== undefined ? (body.strict ? 1 : 0) : profile.strict ? 1 : 0,
          profile.xpReward,
          new Date(nowMs).toISOString(),
          nowMs + durationMinutes * 60_000
        );
        const created = mapFocusRow(db.prepare('SELECT * FROM focus_sessions WHERE id = ?').get(id));
        appendAuditLog(db, {
          userId,
          actor,
          eventType: 'FOCUS_SESSION_STARTED',
          severity: 'INFO',
          summary: `Started Focus Mode "${created.name}" (${durationMinutes}m).`,
        });
        eventHub.publish(userId, 'focus.started', { session: created });
        return sendJson(res, 201, { session: created });
      }

      const focusMatch = pathname.match(/^\/api\/v1\/focus\/sessions\/([^/]+)\/complete$/);
      if (method === 'POST' && focusMatch) {
        const sessionId = focusMatch[1];
        const row = db.prepare('SELECT * FROM focus_sessions WHERE id = ? AND user_id = ?').get(sessionId, userId);
        if (!row) return sendJson(res, 404, { error: 'Focus session not found.' });
        const body = await readJsonBody(req);
        const completed = body.cancelled ? false : true;
        const nowIso = new Date().toISOString();
        db.prepare('UPDATE focus_sessions SET status = ?, completed_at = ? WHERE id = ?').run(
          completed ? 'COMPLETED' : 'CANCELLED',
          nowIso,
          sessionId
        );
        if (completed) {
          db.prepare('UPDATE users SET xp_points = xp_points + ? WHERE id = ?').run(row.xp_reward, userId);
          const todayKey = nowIso.slice(0, 10);
          db.prepare(
            `UPDATE daily_rollups SET focus_minutes = focus_minutes + ? WHERE user_id = ? AND date_key = ?`
          ).run(row.duration_minutes, userId, todayKey);
        }
        appendAuditLog(db, {
          userId,
          actor,
          eventType: completed ? 'FOCUS_SESSION_COMPLETED' : 'FOCUS_SESSION_CANCELLED',
          severity: 'INFO',
          summary: completed
            ? `Completed "${row.name}" and earned +${row.xp_reward} XP.`
            : `Cancelled Focus Mode "${row.name}".`,
        });
        eventHub.publish(userId, 'focus.completed', { sessionId, completed, xpEarned: completed ? row.xp_reward : 0 });
        return sendJson(res, 200, { sessionId, status: completed ? 'COMPLETED' : 'CANCELLED', xpEarned: completed ? row.xp_reward : 0 });
      }

      // ---- GUARDIANS & ACCOUNTABILITY ----
      if (method === 'GET' && pathname === '/api/v1/guardians') {
        const guardians = db.prepare('SELECT * FROM guardians WHERE user_id = ? ORDER BY created_at DESC').all(userId);
        const webhooks = db.prepare('SELECT * FROM webhook_deliveries WHERE user_id = ? ORDER BY created_at DESC LIMIT 25').all(userId);
        return sendJson(res, 200, { guardians, webhooks });
      }

      if (method === 'POST' && pathname === '/api/v1/guardians') {
        const body = await readJsonBody(req);
        if (!body.name || !validateEmail(body.email)) {
          return sendJson(res, 400, { error: 'Guardian name and valid email are required.' });
        }
        const id = randomId('grd');
        db.prepare(
          `INSERT INTO guardians (id, user_id, name, email, relationship, webhook_url, can_approve_unlocks, notify_on_tamper, status, created_at)
           VALUES (?, ?, ?, ?, ?, ?, ?, ?, 'ACTIVE', ?)`
        ).run(
          id,
          userId,
          body.name.trim(),
          body.email.trim().toLowerCase(),
          body.relationship || 'Accountability Partner',
          body.webhookUrl || null,
          body.canApproveUnlocks === false ? 0 : 1,
          body.notifyOnTamper === false ? 0 : 1,
          new Date().toISOString()
        );
        const guardian = db.prepare('SELECT * FROM guardians WHERE id = ?').get(id);
        appendAuditLog(db, {
          userId,
          actor,
          eventType: 'GUARDIAN_ADDED',
          severity: 'INFO',
          summary: `Added accountability guardian "${guardian.name}" (${guardian.email}).`,
        });
        return sendJson(res, 201, { guardian });
      }

      if (method === 'GET' && pathname === '/api/v1/guardians/requests') {
        const requests = db.prepare('SELECT * FROM guardian_requests WHERE user_id = ? ORDER BY created_at DESC LIMIT 30').all(userId);
        return sendJson(res, 200, { requests });
      }

      if (method === 'POST' && pathname === '/api/v1/guardians/requests') {
        const body = await readJsonBody(req);
        const id = randomId('req');
        const guardian = db.prepare('SELECT id FROM guardians WHERE user_id = ? ORDER BY created_at ASC LIMIT 1').get(userId);
        const nowIso = new Date().toISOString();
        db.prepare(
          `INSERT INTO guardian_requests (id, user_id, guardian_id, app_id, requested_minutes, reason, status, created_at)
           VALUES (?, ?, ?, ?, ?, ?, 'PENDING', ?)`
        ).run(
          id,
          userId,
          body.guardianId || guardian?.id || null,
          body.appId || 'all',
          Math.max(5, Math.min(120, Number(body.requestedMinutes || 15))),
          String(body.reason || 'Requesting temporary extension.').trim(),
          nowIso
        );
        const created = db.prepare('SELECT * FROM guardian_requests WHERE id = ?').get(id);
        buildWebhookAlert(db, config, { userId, eventType: 'guardian.unlock_requested', payload: created });
        eventHub.publish(userId, 'guardian.request_created', { request: created });
        return sendJson(res, 201, { request: created });
      }

      const grdDecideMatch = pathname.match(/^\/api\/v1\/guardians\/requests\/([^/]+)\/decide$/);
      if (method === 'POST' && grdDecideMatch) {
        const reqId = grdDecideMatch[1];
        const row = db.prepare('SELECT * FROM guardian_requests WHERE id = ? AND user_id = ?').get(reqId, userId);
        if (!row) return sendJson(res, 404, { error: 'Guardian request not found.' });
        const body = await readJsonBody(req);
        const approve = Boolean(body.approve);
        const nowIso = new Date().toISOString();
        db.prepare('UPDATE guardian_requests SET status = ?, decision_note = ?, decided_at = ? WHERE id = ?').run(
          approve ? 'APPROVED' : 'DENIED',
          body.note || (approve ? 'Approved temporarily.' : 'Denied to protect daily goal.'),
          nowIso,
          reqId
        );
        let snoozeUntilMs = 0;
        if (approve) {
          snoozeUntilMs = Date.now() + row.requested_minutes * 60_000;
          db.prepare('UPDATE policies SET snooze_until_ms = ?, updated_at = ? WHERE user_id = ?').run(snoozeUntilMs, nowIso, userId);
          db.prepare(`UPDATE lockouts SET status = 'RESOLVED', resolved_at = ?, resolved_by = 'guardian' WHERE user_id = ? AND status = 'ACTIVE'`).run(nowIso, userId);
        }
        appendAuditLog(db, {
          userId,
          actor: 'guardian',
          eventType: approve ? 'GUARDIAN_REQUEST_APPROVED' : 'GUARDIAN_REQUEST_DENIED',
          severity: 'INFO',
          summary: `Guardian ${approve ? 'approved' : 'denied'} ${row.requested_minutes}m request for "${row.app_id}".`,
        });
        eventHub.publish(userId, 'guardian.request_decided', { id: reqId, status: approve ? 'APPROVED' : 'DENIED', snoozeUntilMs });
        return sendJson(res, 200, { id: reqId, status: approve ? 'APPROVED' : 'DENIED', snoozeUntilMs });
      }

      // ---- ANALYTICS & EXPORT ----
      if (method === 'GET' && pathname === '/api/v1/analytics/summary') {
        return sendJson(res, 200, buildAnalyticsSummary(userId));
      }

      if (method === 'GET' && pathname === '/api/v1/analytics/export') {
        const format = url.searchParams.get('format') || 'json';
        const state = loadUserState(userId);
        const analytics = buildAnalyticsSummary(userId);
        if (format === 'csv') {
          const lines = ['Date,Day,Hours,GoalHours,Pickups,Lockouts,FocusMinutes,PeakRisk'];
          for (const row of analytics.weekly) {
            lines.push(
              [row.dateKey, row.day, row.hours, row.goalHours, row.pickups, row.lockouts, row.focusMinutes, row.peakRisk]
                .map(escapeCsvCell)
                .join(',')
            );
          }
          res.writeHead(200, {
            'Content-Type': 'text/csv; charset=utf-8',
            'Content-Disposition': 'attachment; filename="screenguardian-report.csv"',
          });
          res.end(lines.join('\n'));
          return;
        }
        return sendJson(res, 200, {
          exportedAt: new Date().toISOString(),
          policy: state.policy,
          apps: state.apps,
          schedules: state.schedules,
          analytics,
        });
      }

      // ---- TAMPER-EVIDENT AUDIT LOG ----
      if (method === 'GET' && pathname === '/api/v1/audit') {
        const limit = Math.min(200, Math.max(1, Number(url.searchParams.get('limit') || 50)));
        const entries = db
          .prepare('SELECT id, seq, actor, event_type, severity, summary, metadata_json, prev_hash, entry_hash, created_at FROM audit_logs WHERE user_id = ? ORDER BY seq DESC LIMIT ?')
          .all(userId, limit)
          .map((r) => ({
            id: r.id,
            seq: r.seq,
            actor: r.actor,
            eventType: r.event_type,
            severity: r.severity,
            summary: r.summary,
            metadata: JSON.parse(r.metadata_json || '{}'),
            prevHash: r.prev_hash,
            entryHash: r.entry_hash,
            createdAt: r.created_at,
          }));
        return sendJson(res, 200, { entries });
      }

      if (method === 'GET' && pathname === '/api/v1/audit/verify') {
        return sendJson(res, 200, verifyAuditChain(db));
      }

      return sendJson(res, 404, { error: `Route not found: ${method} ${pathname}` });
    } catch (err) {
      const status = err.statusCode || 500;
      if (status >= 500) console.error('[API Error]', err);
      return sendJson(res, status, { error: err.message || 'Internal server error.' });
    }
  });

  const close = () =>
    new Promise((resolve) => {
      scheduler?.stop();
      server.close(() => {
        try {
          db.close();
        } catch {
          // ignore if already closed
        }
        resolve();
      });
    });

  return { server, db, config, eventHub, scheduler, close };
}
