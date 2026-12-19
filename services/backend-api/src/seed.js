import {
  DEFAULT_APPS,
  DEFAULT_POLICY,
  DEFAULT_SCHEDULES,
} from '../../../packages/shared-core/src/index.js';
import { appendAuditLog } from './audit.js';
import { hashPassword, randomId, randomSecret, sha256Hex } from './crypto.js';

export function provisionUserDefaults(db, userId, { withDemoHistory = false } = {}) {
  const now = new Date();
  const nowIso = now.toISOString();
  const dateKey = nowIso.slice(0, 10);

  const totalDaily = withDemoHistory
    ? DEFAULT_APPS.reduce((s, a) => s + (a.isWhitelisted ? 0 : a.usedSeconds), 0)
    : 0;

  db.prepare(
    `INSERT OR IGNORE INTO policies (user_id, config_json, total_daily_seconds, current_session_seconds, pickups_today, lockout_count_today, snooze_until_ms, last_reset_date, updated_at)
     VALUES (?, ?, ?, ?, ?, ?, 0, ?, ?)`
  ).run(
    userId,
    JSON.stringify(DEFAULT_POLICY),
    totalDaily,
    withDemoHistory ? 1320 : 0,
    withDemoHistory ? 37 : 0,
    withDemoHistory ? 1 : 0,
    dateKey,
    nowIso
  );

  const insertApp = db.prepare(
    `INSERT OR IGNORE INTO apps (id, user_id, name, package_name, bundle_id, category, icon, color, limit_minutes, strict_block, is_whitelisted, used_seconds, created_at)
     VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`
  );
  for (const app of DEFAULT_APPS) {
    insertApp.run(
      app.id,
      userId,
      app.name,
      app.packageName,
      app.bundleId,
      app.category,
      app.icon,
      app.color,
      app.limitMinutes,
      app.strictBlock ? 1 : 0,
      app.isWhitelisted ? 1 : 0,
      withDemoHistory ? app.usedSeconds : 0,
      nowIso
    );
  }

  const insertSchedule = db.prepare(
    `INSERT OR IGNORE INTO schedules (id, user_id, name, type, start_hour, start_minute, end_hour, end_minute, days_json, blocked_categories_json, enabled, strict_lock)
     VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`
  );
  for (const sch of DEFAULT_SCHEDULES) {
    insertSchedule.run(
      sch.id,
      userId,
      sch.name,
      sch.type,
      sch.startHour,
      sch.startMinute,
      sch.endHour,
      sch.endMinute,
      JSON.stringify(sch.daysOfWeek),
      JSON.stringify(sch.blockedCategories),
      sch.enabled ? 1 : 0,
      sch.strictLock ? 1 : 0
    );
  }

  if (withDemoHistory) {
    const historyRows = [
      { daysAgo: 6, label: 'Mon', hours: 4.6, pickups: 64, lockouts: 3, focusMin: 45, peakRisk: 96 },
      { daysAgo: 5, label: 'Tue', hours: 3.7, pickups: 51, lockouts: 2, focusMin: 75, peakRisk: 88 },
      { daysAgo: 4, label: 'Wed', hours: 2.6, pickups: 34, lockouts: 0, focusMin: 120, peakRisk: 64 },
      { daysAgo: 3, label: 'Thu', hours: 4.1, pickups: 58, lockouts: 2, focusMin: 50, peakRisk: 91 },
      { daysAgo: 2, label: 'Fri', hours: 2.9, pickups: 39, lockouts: 1, focusMin: 95, peakRisk: 78 },
      { daysAgo: 1, label: 'Sat', hours: 4.9, pickups: 72, lockouts: 4, focusMin: 25, peakRisk: 98 },
      { daysAgo: 0, label: 'Sun', hours: Number((totalDaily / 3600).toFixed(2)), pickups: 37, lockouts: 1, focusMin: 50, peakRisk: 72 },
    ];
    const insertRollup = db.prepare(
      `INSERT OR REPLACE INTO daily_rollups (user_id, date_key, label, total_seconds, goal_seconds, pickups, lockouts, focus_minutes, peak_risk)
       VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?)`
    );
    for (const row of historyRows) {
      const d = new Date(now.getTime() - row.daysAgo * 86_400_000);
      insertRollup.run(
        userId,
        d.toISOString().slice(0, 10),
        row.label,
        Math.round(row.hours * 3600),
        DEFAULT_POLICY.dailyGoalMinutes * 60,
        row.pickups,
        row.lockouts,
        row.focusMin,
        row.peakRisk
      );
    }

    // Seed sample 24-hour heatmap telemetry
    const insertTel = db.prepare(
      `INSERT INTO usage_telemetry (id, user_id, device_id, app_id, package_name, seconds_delta, pickups_delta, scroll_events_per_min, hour_of_day, risk_score, enforcement_action, reasons_json, created_at)
       VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`
    );
    const hourlyPattern = [
      120, 60, 0, 0, 0, 180, 420, 680, 540, 360, 420, 600,
      900, 720, 480, 540, 780, 960, 1140, 1320, 1500, 1680, 1260, 600,
    ];
    hourlyPattern.forEach((secs, hour) => {
      if (secs <= 0) return;
      insertTel.run(
        randomId('tel'),
        userId,
        'dev_demo_android',
        hour >= 20 ? 'tiktok' : hour % 2 === 0 ? 'youtube' : 'instagram',
        hour >= 20 ? 'com.zhiliaoapp.musically' : 'com.google.android.youtube',
        secs,
        Math.max(1, Math.round(secs / 240)),
        hour >= 20 ? 92 : 34,
        hour,
        hour >= 21 ? 86 : hour >= 18 ? 71 : 48,
        hour >= 22 ? 'FORCE_CLOSE_HOME' : hour >= 20 ? 'WARN' : 'ALLOW',
        JSON.stringify([hour >= 22 ? 'Late-night spike detected.' : 'Routine telemetry sample.']),
        nowIso
      );
    });

    // Seed paired demo devices
    const insertDev = db.prepare(
      `INSERT OR IGNORE INTO devices (id, user_id, name, platform, os_version, agent_version, device_token_hash, hmac_secret, status, battery_percent, last_foreground_app, last_risk_score, accessibility_enabled, device_admin_enabled, overlay_enabled, last_seen_at, paired_at)
       VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`
    );
    insertDev.run(
      'dev_demo_android',
      userId,
      'Pixel 8 Pro (Primary)',
      'android',
      'Android 15',
      '2.0.0',
      sha256Hex('demo-device-android'),
      randomSecret(24),
      'ONLINE',
      78,
      'com.zhiliaoapp.musically',
      69,
      1,
      1,
      1,
      nowIso,
      nowIso
    );
    insertDev.run(
      'dev_demo_ios',
      userId,
      'iPad Air (Study)',
      'ios',
      'iPadOS 18',
      '2.0.0',
      sha256Hex('demo-device-ios'),
      randomSecret(24),
      'ONLINE',
      91,
      'com.google.ios.youtube',
      41,
      1,
      0,
      1,
      nowIso,
      nowIso
    );

    // Seed an accountability guardian
    const gId = 'grd_demo_partner';
    db.prepare(
      `INSERT OR IGNORE INTO guardians (id, user_id, name, email, relationship, webhook_url, can_approve_unlocks, notify_on_tamper, status, created_at)
       VALUES (?, ?, ?, ?, ?, ?, 1, 1, 'ACTIVE', ?)`
    ).run(
      gId,
      userId,
      'Samira (Accountability Partner)',
      'guardian@screenguardian.app',
      'Accountability Partner',
      'https://hooks.example.invalid/screenguardian-alerts',
      nowIso
    );

    db.prepare(
      `INSERT OR IGNORE INTO guardian_requests (id, user_id, guardian_id, app_id, requested_minutes, reason, status, created_at)
       VALUES (?, ?, ?, ?, ?, ?, 'PENDING', ?)`
    ).run(
      'req_demo_1',
      userId,
      gId,
      'youtube',
      15,
      'Need to watch a lecture recap video for tomorrow’s quiz.',
      nowIso
    );

    appendAuditLog(db, {
      userId,
      actor: 'system',
      eventType: 'WORKSPACE_INITIALIZED',
      severity: 'INFO',
      summary: 'Demo account seeded with policies, apps, schedules, devices, and guardian.',
      metadata: { dailyGoalMinutes: DEFAULT_POLICY.dailyGoalMinutes },
    });
  }
}

export function seedDemoAccount(db) {
  const existing = db.prepare('SELECT id FROM users WHERE email = ?').get('demo@screenguardian.app');
  if (existing) return existing.id;

  const userId = 'usr_demo_01';
  const nowIso = new Date().toISOString();
  db.prepare(
    `INSERT INTO users (id, email, display_name, password_hash, streak_days, xp_points, sos_used_today, sos_reset_date, created_at)
     VALUES (?, ?, ?, ?, 7, 1280, 0, ?, ?)`
  ).run(
    userId,
    'demo@screenguardian.app',
    'Alex (ScreenGuardian Pro)',
    hashPassword('Guardian#2026'),
    nowIso.slice(0, 10),
    nowIso
  );

  provisionUserDefaults(db, userId, { withDemoHistory: true });
  return userId;
}
