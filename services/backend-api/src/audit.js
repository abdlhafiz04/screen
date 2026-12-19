import { randomId, sha256Hex } from './crypto.js';

const GENESIS_HASH = '0'.repeat(64);

function canonicalPayload({ id, userId, actor, eventType, severity, summary, metadataJson, createdAt }) {
  return JSON.stringify({
    id,
    userId,
    actor,
    eventType,
    severity,
    summary,
    metadataJson,
    createdAt,
  });
}

export function appendAuditLog(db, {
  userId,
  actor = 'system',
  eventType,
  severity = 'INFO',
  summary,
  metadata = {},
}) {
  const prevRow = db
    .prepare('SELECT entry_hash FROM audit_logs ORDER BY seq DESC LIMIT 1')
    .get();
  const prevHash = prevRow ? prevRow.entry_hash : GENESIS_HASH;
  const id = randomId('aud');
  const createdAt = new Date().toISOString();
  const metadataJson = JSON.stringify(metadata || {});
  const payload = canonicalPayload({
    id,
    userId,
    actor,
    eventType,
    severity,
    summary,
    metadataJson,
    createdAt,
  });
  const entryHash = sha256Hex(`${prevHash}:${payload}`);

  db.prepare(
    `INSERT INTO audit_logs (id, user_id, actor, event_type, severity, summary, metadata_json, prev_hash, entry_hash, created_at)
     VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`
  ).run(id, userId, actor, eventType, severity, summary, metadataJson, prevHash, entryHash, createdAt);

  return {
    id,
    userId,
    actor,
    eventType,
    severity,
    summary,
    metadata,
    prevHash,
    entryHash,
    createdAt,
  };
}

export function verifyAuditChain(db) {
  const rows = db
    .prepare('SELECT * FROM audit_logs ORDER BY seq ASC')
    .all();

  let expectedPrev = GENESIS_HASH;
  for (const row of rows) {
    if (row.prev_hash !== expectedPrev) {
      return {
        valid: false,
        totalEntries: rows.length,
        brokenAtSeq: row.seq,
        brokenAtId: row.id,
        reason: 'prev_hash link mismatch — historical deletion or reordering detected.',
      };
    }
    const payload = canonicalPayload({
      id: row.id,
      userId: row.user_id,
      actor: row.actor,
      eventType: row.event_type,
      severity: row.severity,
      summary: row.summary,
      metadataJson: row.metadata_json,
      createdAt: row.created_at,
    });
    const recomputed = sha256Hex(`${row.prev_hash}:${payload}`);
    if (recomputed !== row.entry_hash) {
      return {
        valid: false,
        totalEntries: rows.length,
        brokenAtSeq: row.seq,
        brokenAtId: row.id,
        reason: 'entry_hash mismatch — record payload was altered.',
      };
    }
    expectedPrev = row.entry_hash;
  }

  return {
    valid: true,
    totalEntries: rows.length,
    headHash: expectedPrev,
    verifiedAt: new Date().toISOString(),
  };
}
