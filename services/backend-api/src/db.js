import fs from 'node:fs';
import path from 'node:path';
import { DatabaseSync } from 'node:sqlite';

export function openDatabase(dbPath) {
  if (dbPath !== ':memory:') {
    fs.mkdirSync(path.dirname(dbPath), { recursive: true });
  }
  const db = new DatabaseSync(dbPath);
  if (dbPath !== ':memory:') {
    db.exec('PRAGMA journal_mode = WAL;');
  }
  db.exec('PRAGMA foreign_keys = ON;');
  db.exec('PRAGMA busy_timeout = 5000;');
  runMigrations(db);
  return db;
}

export function runMigrations(db) {
  db.exec(`
    CREATE TABLE IF NOT EXISTS users (
      id TEXT PRIMARY KEY,
      email TEXT NOT NULL UNIQUE,
      display_name TEXT NOT NULL,
      password_hash TEXT NOT NULL,
      streak_days INTEGER NOT NULL DEFAULT 4,
      xp_points INTEGER NOT NULL DEFAULT 640,
      sos_used_today INTEGER NOT NULL DEFAULT 0,
      sos_reset_date TEXT NOT NULL DEFAULT '',
      created_at TEXT NOT NULL
    );

    CREATE TABLE IF NOT EXISTS policies (
      user_id TEXT PRIMARY KEY REFERENCES users(id) ON DELETE CASCADE,
      config_json TEXT NOT NULL,
      total_daily_seconds INTEGER NOT NULL DEFAULT 0,
      current_session_seconds INTEGER NOT NULL DEFAULT 0,
      pickups_today INTEGER NOT NULL DEFAULT 0,
      lockout_count_today INTEGER NOT NULL DEFAULT 0,
      snooze_until_ms INTEGER NOT NULL DEFAULT 0,
      last_reset_date TEXT NOT NULL,
      updated_at TEXT NOT NULL
    );

    CREATE TABLE IF NOT EXISTS pending_policy_changes (
      id TEXT PRIMARY KEY,
      user_id TEXT NOT NULL REFERENCES users(id) ON DELETE CASCADE,
      patch_json TEXT NOT NULL,
      reasons_json TEXT NOT NULL,
      status TEXT NOT NULL DEFAULT 'PENDING',
      requested_at TEXT NOT NULL,
      apply_after_ms INTEGER NOT NULL,
      resolved_at TEXT
    );

    CREATE TABLE IF NOT EXISTS apps (
      id TEXT NOT NULL,
      user_id TEXT NOT NULL REFERENCES users(id) ON DELETE CASCADE,
      name TEXT NOT NULL,
      package_name TEXT,
      bundle_id TEXT,
      category TEXT NOT NULL,
      icon TEXT NOT NULL DEFAULT '📱',
      color TEXT NOT NULL DEFAULT 'cyan',
      limit_minutes INTEGER NOT NULL DEFAULT 30,
      strict_block INTEGER NOT NULL DEFAULT 1,
      is_whitelisted INTEGER NOT NULL DEFAULT 0,
      used_seconds INTEGER NOT NULL DEFAULT 0,
      created_at TEXT NOT NULL,
      PRIMARY KEY (user_id, id)
    );

    CREATE TABLE IF NOT EXISTS schedules (
      id TEXT NOT NULL,
      user_id TEXT NOT NULL REFERENCES users(id) ON DELETE CASCADE,
      name TEXT NOT NULL,
      type TEXT NOT NULL DEFAULT 'DOWNTIME',
      start_hour INTEGER NOT NULL,
      start_minute INTEGER NOT NULL DEFAULT 0,
      end_hour INTEGER NOT NULL,
      end_minute INTEGER NOT NULL DEFAULT 0,
      days_json TEXT NOT NULL,
      blocked_categories_json TEXT NOT NULL,
      enabled INTEGER NOT NULL DEFAULT 1,
      strict_lock INTEGER NOT NULL DEFAULT 1,
      PRIMARY KEY (user_id, id)
    );

    CREATE TABLE IF NOT EXISTS devices (
      id TEXT PRIMARY KEY,
      user_id TEXT NOT NULL REFERENCES users(id) ON DELETE CASCADE,
      name TEXT NOT NULL,
      platform TEXT NOT NULL,
      os_version TEXT,
      agent_version TEXT,
      device_token_hash TEXT NOT NULL,
      hmac_secret TEXT NOT NULL,
      status TEXT NOT NULL DEFAULT 'ONLINE',
      battery_percent INTEGER,
      last_foreground_app TEXT,
      last_risk_score INTEGER NOT NULL DEFAULT 0,
      accessibility_enabled INTEGER NOT NULL DEFAULT 1,
      device_admin_enabled INTEGER NOT NULL DEFAULT 0,
      overlay_enabled INTEGER NOT NULL DEFAULT 1,
      last_seen_at TEXT NOT NULL,
      paired_at TEXT NOT NULL
    );

    CREATE TABLE IF NOT EXISTS pairing_codes (
      code TEXT PRIMARY KEY,
      user_id TEXT NOT NULL REFERENCES users(id) ON DELETE CASCADE,
      label TEXT NOT NULL,
      expires_at_ms INTEGER NOT NULL,
      used INTEGER NOT NULL DEFAULT 0,
      created_at TEXT NOT NULL
    );

    CREATE TABLE IF NOT EXISTS usage_telemetry (
      id TEXT PRIMARY KEY,
      user_id TEXT NOT NULL REFERENCES users(id) ON DELETE CASCADE,
      device_id TEXT,
      app_id TEXT,
      package_name TEXT,
      seconds_delta INTEGER NOT NULL DEFAULT 0,
      pickups_delta INTEGER NOT NULL DEFAULT 0,
      scroll_events_per_min INTEGER NOT NULL DEFAULT 0,
      hour_of_day INTEGER NOT NULL,
      risk_score INTEGER NOT NULL DEFAULT 0,
      enforcement_action TEXT NOT NULL,
      reasons_json TEXT NOT NULL,
      created_at TEXT NOT NULL
    );

    CREATE INDEX IF NOT EXISTS idx_telemetry_user_created ON usage_telemetry(user_id, created_at DESC);

    CREATE TABLE IF NOT EXISTS daily_rollups (
      user_id TEXT NOT NULL REFERENCES users(id) ON DELETE CASCADE,
      date_key TEXT NOT NULL,
      label TEXT NOT NULL,
      total_seconds INTEGER NOT NULL,
      goal_seconds INTEGER NOT NULL,
      pickups INTEGER NOT NULL,
      lockouts INTEGER NOT NULL,
      focus_minutes INTEGER NOT NULL DEFAULT 0,
      peak_risk INTEGER NOT NULL DEFAULT 0,
      PRIMARY KEY (user_id, date_key)
    );

    CREATE TABLE IF NOT EXISTS lockouts (
      id TEXT PRIMARY KEY,
      user_id TEXT NOT NULL REFERENCES users(id) ON DELETE CASCADE,
      device_id TEXT,
      app_id TEXT,
      action TEXT NOT NULL,
      reason TEXT NOT NULL,
      risk_score INTEGER NOT NULL,
      cooldown_seconds INTEGER NOT NULL,
      status TEXT NOT NULL DEFAULT 'ACTIVE',
      created_at TEXT NOT NULL,
      resolved_at TEXT,
      resolved_by TEXT
    );

    CREATE TABLE IF NOT EXISTS challenges (
      id TEXT PRIMARY KEY,
      user_id TEXT NOT NULL REFERENCES users(id) ON DELETE CASCADE,
      type TEXT NOT NULL,
      payload_json TEXT NOT NULL,
      created_at_ms INTEGER NOT NULL,
      expires_at_ms INTEGER NOT NULL,
      consumed INTEGER NOT NULL DEFAULT 0
    );

    CREATE TABLE IF NOT EXISTS focus_sessions (
      id TEXT PRIMARY KEY,
      user_id TEXT NOT NULL REFERENCES users(id) ON DELETE CASCADE,
      profile_id TEXT NOT NULL,
      name TEXT NOT NULL,
      duration_minutes INTEGER NOT NULL,
      blocked_categories_json TEXT NOT NULL,
      strict INTEGER NOT NULL DEFAULT 1,
      xp_reward INTEGER NOT NULL DEFAULT 40,
      status TEXT NOT NULL DEFAULT 'ACTIVE',
      distraction_attempts INTEGER NOT NULL DEFAULT 0,
      started_at TEXT NOT NULL,
      ends_at_ms INTEGER NOT NULL,
      completed_at TEXT
    );

    CREATE TABLE IF NOT EXISTS guardians (
      id TEXT PRIMARY KEY,
      user_id TEXT NOT NULL REFERENCES users(id) ON DELETE CASCADE,
      name TEXT NOT NULL,
      email TEXT NOT NULL,
      relationship TEXT NOT NULL DEFAULT 'Accountability Partner',
      webhook_url TEXT,
      can_approve_unlocks INTEGER NOT NULL DEFAULT 1,
      notify_on_tamper INTEGER NOT NULL DEFAULT 1,
      status TEXT NOT NULL DEFAULT 'ACTIVE',
      created_at TEXT NOT NULL
    );

    CREATE TABLE IF NOT EXISTS guardian_requests (
      id TEXT PRIMARY KEY,
      user_id TEXT NOT NULL REFERENCES users(id) ON DELETE CASCADE,
      guardian_id TEXT REFERENCES guardians(id) ON DELETE SET NULL,
      app_id TEXT,
      requested_minutes INTEGER NOT NULL DEFAULT 15,
      reason TEXT NOT NULL,
      status TEXT NOT NULL DEFAULT 'PENDING',
      decision_note TEXT,
      created_at TEXT NOT NULL,
      decided_at TEXT
    );

    CREATE TABLE IF NOT EXISTS webhook_deliveries (
      id TEXT PRIMARY KEY,
      user_id TEXT NOT NULL REFERENCES users(id) ON DELETE CASCADE,
      guardian_id TEXT,
      event_type TEXT NOT NULL,
      target_url TEXT NOT NULL,
      status TEXT NOT NULL,
      response_code INTEGER,
      payload_json TEXT NOT NULL,
      signature TEXT NOT NULL,
      created_at TEXT NOT NULL
    );

    CREATE TABLE IF NOT EXISTS audit_logs (
      seq INTEGER PRIMARY KEY AUTOINCREMENT,
      id TEXT NOT NULL UNIQUE,
      user_id TEXT NOT NULL,
      actor TEXT NOT NULL,
      event_type TEXT NOT NULL,
      severity TEXT NOT NULL,
      summary TEXT NOT NULL,
      metadata_json TEXT NOT NULL,
      prev_hash TEXT NOT NULL,
      entry_hash TEXT NOT NULL,
      created_at TEXT NOT NULL
    );

    CREATE INDEX IF NOT EXISTS idx_audit_user_seq ON audit_logs(user_id, seq DESC);
  `);
}
