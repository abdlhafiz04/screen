import assert from 'node:assert/strict';
import { describe, it } from 'node:test';
import {
  DEFAULT_APPS,
  DEFAULT_POLICY,
  ENFORCEMENT_ACTIONS,
  computeCooldownSeconds,
  detectStrictDowngrade,
  evaluateEnforcement,
  evaluateSchedules,
  generateChallenge,
  verifyChallengeAnswer,
} from '../packages/shared-core/src/index.js';

describe('Shared Policy Engine', () => {
  it('always allows emergency whitelisted apps even over daily goal', () => {
    const dialer = DEFAULT_APPS.find((a) => a.id === 'dialer');
    const decision = evaluateEnforcement({
      policy: DEFAULT_POLICY,
      apps: DEFAULT_APPS,
      activeApp: dialer,
      totalDailySeconds: 99_999,
      currentSessionSeconds: 99_999,
    });
    assert.equal(decision.action, ENFORCEMENT_ACTIONS.ALLOW);
    assert.equal(decision.shouldCloseApp, false);
  });

  it('blocks Settings access when Strict Mode anti-tamper lock is active', () => {
    const decision = evaluateEnforcement({
      policy: { ...DEFAULT_POLICY, strictModeEnabled: true, antiTamperSettingsLock: true },
      packageName: 'com.android.settings',
    });
    assert.equal(decision.action, ENFORCEMENT_ACTIONS.FORCE_CLOSE_HOME);
    assert.equal(decision.shouldCloseApp, true);
    assert.equal(decision.tamperAttempt, true);
  });

  it('triggers STRICT_LOCKOUT when daily screen goal is exceeded', () => {
    const decision = evaluateEnforcement({
      policy: { ...DEFAULT_POLICY, dailyGoalMinutes: 120 },
      apps: DEFAULT_APPS,
      activeApp: DEFAULT_APPS[0],
      totalDailySeconds: 121 * 60,
      timestampMs: Date.UTC(2026, 5, 1, 14, 0, 0),
    });
    assert.equal(decision.action, ENFORCEMENT_ACTIONS.STRICT_LOCKOUT);
    assert.equal(decision.shouldCloseApp, true);
  });

  it('triggers FORCE_CLOSE_HOME when per-app strict cap is reached', () => {
    const cappedApp = { ...DEFAULT_APPS[0], usedSeconds: 45 * 60, limitMinutes: 45, strictBlock: true };
    const decision = evaluateEnforcement({
      policy: DEFAULT_POLICY,
      apps: [cappedApp],
      activeApp: cappedApp,
      totalDailySeconds: 60 * 60,
      timestampMs: Date.UTC(2026, 5, 1, 12, 0, 0),
    });
    assert.equal(decision.action, ENFORCEMENT_ACTIONS.FORCE_CLOSE_HOME);
    assert.equal(decision.shouldCloseApp, true);
  });

  it('triggers DEVICE_DOWNTIME during overnight bedtime schedule', () => {
    const schedules = [
      {
        id: 'bedtime',
        name: 'Bedtime Shield',
        type: 'DOWNTIME',
        startHour: 22,
        startMinute: 30,
        endHour: 6,
        endMinute: 30,
        daysOfWeek: [0, 1, 2, 3, 4, 5, 6],
        blockedCategories: ['Social Media'],
        enabled: true,
      },
    ];
    const lateUtc = Date.UTC(2026, 5, 1, 23, 15, 0);
    assert.equal(evaluateSchedules(schedules, lateUtc).length, 1);

    const decision = evaluateEnforcement({
      policy: DEFAULT_POLICY,
      apps: DEFAULT_APPS,
      schedules,
      activeApp: DEFAULT_APPS[0],
      timestampMs: lateUtc,
    });
    assert.equal(decision.action, ENFORCEMENT_ACTIONS.DEVICE_DOWNTIME);
    assert.equal(decision.shouldCloseApp, true);
  });

  it('detects strict mode downgrade attempts for anti-tamper cooldown queuing', () => {
    const res = detectStrictDowngrade(DEFAULT_POLICY, { dailyGoalMinutes: 240, strictModeEnabled: false });
    assert.equal(res.isDowngrade, true);
    assert.ok(res.reasons.length >= 2);
  });

  it('escalates cooldown duration progressively', () => {
    assert.equal(computeCooldownSeconds(0), 120);
    assert.equal(computeCooldownSeconds(2), 900);
    assert.equal(computeCooldownSeconds(10), 3600);
  });

  it('generates and verifies math, phrase, sequence, and breathing challenges', () => {
    const math = generateChallenge('math', 1);
    assert.equal(verifyChallengeAnswer(math, 'wrong').valid, false);
    assert.equal(verifyChallengeAnswer(math, math.expectedAnswer).valid, true);

    const seq = generateChallenge('sequence', 1);
    assert.equal(verifyChallengeAnswer(seq, seq.expectedAnswer).valid, true);

    const phrase = generateChallenge('phrase', 1);
    assert.equal(verifyChallengeAnswer(phrase, phrase.display).valid, true);

    const breath = generateChallenge('breathing', 1);
    assert.equal(verifyChallengeAnswer(breath, 'BREATH_COMPLETE', 2).valid, false);
    assert.equal(verifyChallengeAnswer(breath, 'BREATH_COMPLETE', breath.durationSeconds).valid, true);
  });
});
