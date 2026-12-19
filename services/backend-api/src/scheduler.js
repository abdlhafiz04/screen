import { appendAuditLog } from './audit.js';

export function startScheduler({ db, eventHub, config }) {
  const intervalMs = Math.max(5, config.schedulerIntervalSeconds) * 1000;

  const tick = () => {
    const nowMs = Date.now();
    const nowIso = new Date(nowMs).toISOString();
    const todayKey = nowIso.slice(0, 10);

    try {
      // 1. Apply matured anti-tamper pending policy changes
      const matured = db
        .prepare(
          `SELECT * FROM pending_policy_changes WHERE status = 'PENDING' AND apply_after_ms <= ?`
        )
        .all(nowMs);

      for (const req of matured) {
        const policyRow = db.prepare('SELECT * FROM policies WHERE user_id = ?').get(req.user_id);
        if (!policyRow) continue;
        const current = JSON.parse(policyRow.config_json);
        const patch = JSON.parse(req.patch_json);
        const next = { ...current, ...patch };
        db.prepare('UPDATE policies SET config_json = ?, updated_at = ? WHERE user_id = ?').run(
          JSON.stringify(next),
          nowIso,
          req.user_id
        );
        db.prepare(
          `UPDATE pending_policy_changes SET status = 'APPLIED', resolved_at = ? WHERE id = ?`
        ).run(nowIso, req.id);
        appendAuditLog(db, {
          userId: req.user_id,
          actor: 'scheduler',
          eventType: 'POLICY_DOWNGRADE_APPLIED',
          severity: 'WARN',
          summary: 'Cooldown completed; queued policy change is now active.',
          metadata: { changeId: req.id, patch },
        });
        eventHub.publish(req.user_id, 'policy.updated', { policy: next, appliedChangeId: req.id });
      }

      // 2. Dead-man's switch: detect stale/offline devices
      const staleCutoffIso = new Date(
        nowMs - config.staleDeviceThresholdSeconds * 1000
      ).toISOString();
      const staleDevices = db
        .prepare(
          `SELECT id, user_id, name FROM devices WHERE status = 'ONLINE' AND last_seen_at < ?`
        )
        .all(staleCutoffIso);

      for (const dev of staleDevices) {
        db.prepare(`UPDATE devices SET status = 'STALE' WHERE id = ?`).run(dev.id);
        appendAuditLog(db, {
          userId: dev.user_id,
          actor: 'scheduler',
          eventType: 'DEVICE_HEARTBEAT_LOST',
          severity: 'WARN',
          summary: `Dead-man's switch: device "${dev.name}" stopped sending heartbeats.`,
          metadata: { deviceId: dev.id },
        });
        eventHub.publish(dev.user_id, 'device.stale', { deviceId: dev.id, name: dev.name });
      }

      // 3. Daily rollover for policies when date advances
      const rolloverPolicies = db
        .prepare('SELECT user_id, last_reset_date FROM policies WHERE last_reset_date < ?')
        .all(todayKey);
      for (const pol of rolloverPolicies) {
        db.prepare(
          `UPDATE policies
           SET total_daily_seconds = 0, current_session_seconds = 0, pickups_today = 0, lockout_count_today = 0, last_reset_date = ?, updated_at = ?
           WHERE user_id = ?`
        ).run(todayKey, nowIso, pol.user_id);
        db.prepare('UPDATE apps SET used_seconds = 0 WHERE user_id = ?').run(pol.user_id);
        db.prepare('UPDATE users SET sos_used_today = 0, sos_reset_date = ? WHERE id = ?').run(
          todayKey,
          pol.user_id
        );
        appendAuditLog(db, {
          userId: pol.user_id,
          actor: 'scheduler',
          eventType: 'DAILY_QUOTA_RESET',
          severity: 'INFO',
          summary: `Daily screen-time counters rolled over for ${todayKey}.`,
          metadata: { previousDate: pol.last_reset_date },
        });
      }

      // 4. Cleanup expired pairing codes
      db.prepare('DELETE FROM pairing_codes WHERE expires_at_ms < ?').run(nowMs - 300_000);
    } catch (err) {
      console.error('[scheduler] tick error:', err.message);
    }
  };

  const timer = setInterval(tick, intervalMs);
  timer.unref?.();
  return { stop: () => clearInterval(timer), tick };
}
