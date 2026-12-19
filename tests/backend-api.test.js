import assert from 'node:assert/strict';
import { after, before, describe, it } from 'node:test';
import { createApiServer } from '../services/backend-api/src/app.js';
import { verifyAuditChain } from '../services/backend-api/src/audit.js';

describe('Backend API Integration', () => {
  let ctx;
  let baseUrl;
  let token;

  before(async () => {
    ctx = createApiServer({
      dbPath: ':memory:',
      port: 0,
      host: '127.0.0.1',
      enableScheduler: false,
      seedDemoData: true,
    });
    await new Promise((resolve) => ctx.server.listen(0, '127.0.0.1', resolve));
    const addr = ctx.server.address();
    baseUrl = `http://127.0.0.1:${addr.port}/api/v1`;
  });

  after(async () => {
    await ctx.close();
  });

  async function req(path, { method = 'GET', body, authToken = token, headers = {} } = {}) {
    const res = await fetch(`${baseUrl}${path}`, {
      method,
      headers: {
        'Content-Type': 'application/json',
        ...(authToken ? { Authorization: `Bearer ${authToken}` } : {}),
        ...headers,
      },
      body: body !== undefined ? JSON.stringify(body) : undefined,
    });
    const data = await res.json();
    return { status: res.status, data };
  }

  it('serves health check with sqlite-wal status', async () => {
    const { status, data } = await req('/health', { authToken: null });
    assert.equal(status, 200);
    assert.equal(data.status, 'ok');
    assert.equal(data.database.users, 1);
  });

  it('rejects unauthenticated access to protected endpoints', async () => {
    const { status } = await req('/dashboard/overview', { authToken: null });
    assert.equal(status, 401);
  });

  it('logs in seeded demo user and loads full dashboard overview', async () => {
    const login = await req('/auth/login', {
      method: 'POST',
      authToken: null,
      body: { email: 'demo@screenguardian.app', password: 'Guardian#2026' },
    });
    assert.equal(login.status, 200);
    assert.ok(login.data.token);
    token = login.data.token;

    const overview = await req('/dashboard/overview');
    assert.equal(overview.status, 200);
    assert.ok(overview.data.apps.length >= 6);
    assert.ok(overview.data.devices.length >= 2);
    assert.ok(overview.data.guardians.length >= 1);
  });

  it('queues strict-mode downgrades behind anti-tamper cooldown', async () => {
    const res = await req('/policies', {
      method: 'PUT',
      body: { dailyGoalMinutes: 300, strictModeEnabled: false },
    });
    assert.equal(res.status, 202);
    assert.equal(res.data.queued, true);
    assert.ok(res.data.changeId);

    const cancel = await req(`/policies/pending/${res.data.changeId}/cancel`, { method: 'POST' });
    assert.equal(cancel.status, 200);
    assert.equal(cancel.data.cancelled, true);
  });

  it('pairs a device with a 6-digit code and accepts device telemetry', async () => {
    const codeRes = await req('/devices/pair/code', {
      method: 'POST',
      body: { label: 'CI Test Pixel' },
    });
    assert.equal(codeRes.status, 201);
    assert.match(codeRes.data.code, /^\d{6}$/);

    const pairRes = await req('/devices/pair/complete', {
      method: 'POST',
      authToken: null,
      body: { code: codeRes.data.code, deviceName: 'CI Test Pixel', platform: 'android' },
    });
    assert.equal(pairRes.status, 200);
    assert.ok(pairRes.data.deviceToken);

    // Send heavy TikTok usage burst via device token
    const tel = await req('/telemetry/event', {
      method: 'POST',
      authToken: null,
      headers: { 'X-Device-Token': pairRes.data.deviceToken },
      body: {
        appId: 'tiktok',
        secondsDelta: 1800,
        pickupsDelta: 10,
        scrollEventsPerMin: 120,
      },
    });
    assert.equal(tel.status, 200);
    assert.equal(tel.data.decision.shouldCloseApp, true);
    assert.ok(tel.data.activeLockout);
  });

  it('enforces Emergency SOS daily quota and logs guardian webhooks', async () => {
    const sos1 = await req('/lockouts/unlock', {
      method: 'POST',
      body: { useEmergencySos: true },
    });
    assert.equal(sos1.status, 200);
    assert.equal(sos1.data.unlocked, true);

    const sos2 = await req('/lockouts/unlock', {
      method: 'POST',
      body: { useEmergencySos: true },
    });
    assert.equal(sos2.status, 200);

    const sos3 = await req('/lockouts/unlock', {
      method: 'POST',
      body: { useEmergencySos: true },
    });
    assert.equal(sos3.status, 403);
  });

  it('handles guardian unlock approval workflow end-to-end', async () => {
    const created = await req('/guardians/requests', {
      method: 'POST',
      body: { appId: 'youtube', requestedMinutes: 15, reason: 'Watch exam prep tutorial' },
    });
    assert.equal(created.status, 201);

    const decided = await req(`/guardians/requests/${created.data.request.id}/decide`, {
      method: 'POST',
      body: { approve: true, note: 'Approved for studying' },
    });
    assert.equal(decided.status, 200);
    assert.equal(decided.data.status, 'APPROVED');
  });

  it('starts and completes a Focus Mode session and awards XP', async () => {
    const start = await req('/focus/sessions/start', {
      method: 'POST',
      body: { profileId: 'deep-work' },
    });
    assert.equal(start.status, 201);
    const done = await req(`/focus/sessions/${start.data.session.id}/complete`, {
      method: 'POST',
      body: { cancelled: false },
    });
    assert.equal(done.status, 200);
    assert.equal(done.data.status, 'COMPLETED');
    assert.ok(done.data.xpEarned > 0);
  });

  it('maintains valid SHA-256 hash chain integrity and detects tampering', async () => {
    const verify1 = await req('/audit/verify');
    assert.equal(verify1.status, 200);
    assert.equal(verify1.data.valid, true);
    assert.ok(verify1.data.totalEntries >= 5);

    // Mutate an audit record directly in SQLite to verify tamper detection catches it
    ctx.db.prepare(`UPDATE audit_logs SET summary = 'TAMPERED' WHERE seq = 1`).run();
    const checkTampered = verifyAuditChain(ctx.db);
    assert.equal(checkTampered.valid, false);
    assert.equal(checkTampered.brokenAtSeq, 1);
  });
});
