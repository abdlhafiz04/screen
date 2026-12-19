import {
  DEFAULT_POLICY,
  EMERGENCY_WHITELIST_IDS,
  ENFORCEMENT_ACTIONS,
  ESCALATION_COOLDOWN_SECONDS,
  PROTECTED_SETTINGS_PACKAGES,
} from './constants.js';

export function clamp(val, min, max) {
  return Math.max(min, Math.min(max, val));
}

export function formatDurationHMS(totalSeconds) {
  const safe = Math.max(0, Math.floor(totalSeconds || 0));
  const hrs = Math.floor(safe / 3600);
  const mins = Math.floor((safe % 3600) / 60);
  const secs = safe % 60;
  if (hrs > 0) return `${hrs}h ${String(mins).padStart(2, '0')}m ${String(secs).padStart(2, '0')}s`;
  return `${mins}m ${String(secs).padStart(2, '0')}s`;
}

export function formatDurationHM(totalSeconds) {
  const safe = Math.max(0, Math.floor(totalSeconds || 0));
  const hrs = Math.floor(safe / 3600);
  const mins = Math.floor((safe % 3600) / 60);
  if (hrs > 0) return `${hrs}h ${mins}m`;
  return `${mins}m`;
}

export function isEmergencyWhitelisted(app) {
  if (!app) return false;
  if (app.isWhitelisted) return true;
  const id = String(app.id || '').toLowerCase();
  const pkg = String(app.packageName || '').toLowerCase();
  return EMERGENCY_WHITELIST_IDS.some(
    (allowed) => allowed.toLowerCase() === id || allowed.toLowerCase() === pkg
  );
}

export function isHourInWindow(currentMinutes, startMinutes, endMinutes) {
  if (startMinutes === endMinutes) return true;
  if (startMinutes < endMinutes) {
    return currentMinutes >= startMinutes && currentMinutes < endMinutes;
  }
  // Overnight window (e.g., 22:30 -> 06:30)
  return currentMinutes >= startMinutes || currentMinutes < endMinutes;
}

export function getLocalTimeParts(timestampMs = Date.now(), timezoneOffsetMinutes = 0) {
  const shifted = new Date(timestampMs + timezoneOffsetMinutes * 60_000);
  const hour = shifted.getUTCHours();
  const minute = shifted.getUTCMinutes();
  const dayOfWeek = shifted.getUTCDay();
  return {
    hour,
    minute,
    dayOfWeek,
    minutesOfDay: hour * 60 + minute,
    isoDate: shifted.toISOString().slice(0, 10),
  };
}

export function evaluateSchedules(schedules = [], timestampMs = Date.now(), timezoneOffsetMinutes = 0) {
  const { dayOfWeek, minutesOfDay } = getLocalTimeParts(timestampMs, timezoneOffsetMinutes);
  const active = [];
  for (const schedule of schedules) {
    if (!schedule || !schedule.enabled) continue;
    const days = Array.isArray(schedule.daysOfWeek) ? schedule.daysOfWeek : [0, 1, 2, 3, 4, 5, 6];
    if (!days.includes(dayOfWeek)) continue;
    const start = (schedule.startHour ?? 0) * 60 + (schedule.startMinute ?? 0);
    const end = (schedule.endHour ?? 0) * 60 + (schedule.endMinute ?? 0);
    if (isHourInWindow(minutesOfDay, start, end)) {
      active.push(schedule);
    }
  }
  return active;
}

export function isLateNight(policy, timestampMs = Date.now()) {
  const merged = { ...DEFAULT_POLICY, ...policy };
  const { minutesOfDay } = getLocalTimeParts(timestampMs, merged.timezoneOffsetMinutes || 0);
  const start = merged.lateNightStartHour * 60;
  const end = merged.lateNightEndHour * 60;
  return isHourInWindow(minutesOfDay, start, end);
}

export function computeCooldownSeconds(lockoutCountToday = 0) {
  const idx = clamp(Math.floor(lockoutCountToday), 0, ESCALATION_COOLDOWN_SECONDS.length - 1);
  return ESCALATION_COOLDOWN_SECONDS[idx];
}

export function computeExtremeRiskScore({
  policy = DEFAULT_POLICY,
  totalDailySeconds = 0,
  currentSessionSeconds = 0,
  app = null,
  categoryUsedSeconds = 0,
  pickupsToday = 0,
  scrollEventsPerMin = 0,
  timestampMs = Date.now(),
}) {
  const p = { ...DEFAULT_POLICY, ...policy };
  const dailyGoalSeconds = Math.max(60, (p.dailyGoalMinutes || 180) * 60);
  const sessionLimitSeconds = Math.max(60, (p.sessionLimitMinutes || 30) * 60);

  const dailyRatio = totalDailySeconds / dailyGoalSeconds;
  const sessionRatio = currentSessionSeconds / sessionLimitSeconds;
  const appRatio = app && app.limitMinutes > 0 ? (app.usedSeconds || 0) / (app.limitMinutes * 60) : 0;
  const categoryBudgetMin = app?.category ? p.categoryBudgetsMinutes?.[app.category] : 0;
  const categoryRatio = categoryBudgetMin > 0 ? categoryUsedSeconds / (categoryBudgetMin * 60) : 0;
  const pickupRatio = p.dailyPickupLimit > 0 ? pickupsToday / p.dailyPickupLimit : 0;
  const scrollRatio = p.scrollBurstLimit > 0 ? scrollEventsPerMin / p.scrollBurstLimit : 0;

  const dailyPoints = clamp(dailyRatio * 35, 0, 42);
  const sessionPoints = clamp(sessionRatio * 25, 0, 30);
  const appPoints = clamp(Math.max(appRatio, categoryRatio * 0.9) * 20, 0, 25);
  const spikePoints = clamp(pickupRatio * 8 + scrollRatio * 10, 0, 18);

  const lateNight = isLateNight(p, timestampMs);
  const baseScore = dailyPoints + sessionPoints + appPoints + spikePoints;
  const weighted = lateNight ? baseScore * (p.lateNightMultiplier || 1.25) : baseScore;

  return {
    score: Math.round(clamp(weighted, 0, 100)),
    lateNight,
    breakdown: {
      dailyRatio: Number(dailyRatio.toFixed(2)),
      sessionRatio: Number(sessionRatio.toFixed(2)),
      appRatio: Number(appRatio.toFixed(2)),
      categoryRatio: Number(categoryRatio.toFixed(2)),
      pickupRatio: Number(pickupRatio.toFixed(2)),
      scrollRatio: Number(scrollRatio.toFixed(2)),
      dailyPoints: Math.round(dailyPoints),
      sessionPoints: Math.round(sessionPoints),
      appPoints: Math.round(appPoints),
      spikePoints: Math.round(spikePoints),
    },
  };
}

/**
 * Authoritative enforcement decision function shared by backend API,
 * web dashboard simulator, desktop watcher, and unit tests.
 */
export function evaluateEnforcement({
  policy = DEFAULT_POLICY,
  apps = [],
  schedules = [],
  activeApp = null,
  packageName = null,
  totalDailySeconds = 0,
  currentSessionSeconds = 0,
  pickupsToday = 0,
  scrollEventsPerMin = 0,
  lockoutCountToday = 0,
  snoozeUntilTimestamp = 0,
  activeFocusSession = null,
  timestampMs = Date.now(),
}) {
  const p = { ...DEFAULT_POLICY, ...policy };
  const targetApp =
    activeApp ||
    apps.find(
      (a) =>
        packageName &&
        (String(a.packageName || '').toLowerCase() === String(packageName).toLowerCase() ||
          String(a.id || '').toLowerCase() === String(packageName).toLowerCase())
    ) ||
    null;

  // 1. Emergency whitelist is NEVER blocked
  if (targetApp && isEmergencyWhitelisted(targetApp)) {
    return {
      action: ENFORCEMENT_ACTIONS.ALLOW,
      shouldCloseApp: false,
      severity: 'NONE',
      riskScore: 0,
      reasons: ['Emergency / whitelisted essential app is always permitted.'],
      appId: targetApp.id,
      cooldownSeconds: 0,
      lateNight: false,
      activeSchedules: [],
      breakdown: null,
    };
  }

  // 2. Anti-tamper check: block Settings/Uninstall interception when strict mode active
  if (
    p.strictModeEnabled &&
    p.antiTamperSettingsLock &&
    packageName &&
    PROTECTED_SETTINGS_PACKAGES.includes(String(packageName).toLowerCase())
  ) {
    return {
      action: ENFORCEMENT_ACTIONS.FORCE_CLOSE_HOME,
      shouldCloseApp: true,
      severity: 'CRITICAL',
      riskScore: 100,
      reasons: ['Anti-tamper protection blocked access to system app-control settings while Strict Mode is active.'],
      appId: packageName,
      cooldownSeconds: computeCooldownSeconds(lockoutCountToday),
      lateNight: isLateNight(p, timestampMs),
      activeSchedules: [],
      breakdown: null,
      tamperAttempt: true,
    };
  }

  const categoryUsedSeconds = targetApp?.category
    ? apps
        .filter((a) => a.category === targetApp.category)
        .reduce((sum, a) => sum + (a.usedSeconds || 0), 0)
    : 0;

  const risk = computeExtremeRiskScore({
    policy: p,
    totalDailySeconds,
    currentSessionSeconds,
    app: targetApp,
    categoryUsedSeconds,
    pickupsToday,
    scrollEventsPerMin,
    timestampMs,
  });

  const activeSchedules = evaluateSchedules(schedules, timestampMs, p.timezoneOffsetMinutes || 0);
  const cooldownSeconds = computeCooldownSeconds(lockoutCountToday);
  const isSnoozed = snoozeUntilTimestamp > timestampMs;
  const reasons = [];

  // 3. Hard Active Focus Session check
  if (activeFocusSession && activeFocusSession.status === 'ACTIVE') {
    const blockedCats = activeFocusSession.blockedCategories || ['Social Media', 'Video', 'Games'];
    if (targetApp && blockedCats.includes(targetApp.category)) {
      return {
        action: activeFocusSession.strict
          ? ENFORCEMENT_ACTIONS.STRICT_LOCKOUT
          : ENFORCEMENT_ACTIONS.FORCE_CLOSE_HOME,
        shouldCloseApp: true,
        severity: 'CRITICAL',
        riskScore: Math.max(risk.score, 95),
        reasons: [`Blocked by active Focus Mode "${activeFocusSession.name}".`],
        appId: targetApp.id,
        cooldownSeconds,
        lateNight: risk.lateNight,
        activeSchedules: activeSchedules.map((s) => s.name),
        breakdown: risk.breakdown,
      };
    }
  }

  // 4. Hard Schedule / Downtime check
  const matchingDowntime = activeSchedules.find((s) => {
    if (!targetApp) return s.type === 'DOWNTIME';
    const cats = s.blockedCategories || [];
    return cats.length === 0 || cats.includes(targetApp.category);
  });

  if (matchingDowntime && !isSnoozed) {
    return {
      action:
        matchingDowntime.type === 'DOWNTIME'
          ? ENFORCEMENT_ACTIONS.DEVICE_DOWNTIME
          : ENFORCEMENT_ACTIONS.FORCE_CLOSE_HOME,
      shouldCloseApp: true,
      severity: 'CRITICAL',
      riskScore: Math.max(risk.score, 92),
      reasons: [`Scheduled "${matchingDowntime.name}" (${matchingDowntime.type}) is currently active.`],
      appId: targetApp?.id || null,
      cooldownSeconds,
      lateNight: risk.lateNight,
      activeSchedules: activeSchedules.map((s) => s.name),
      breakdown: risk.breakdown,
    };
  }

  if (isSnoozed) {
    return {
      action: ENFORCEMENT_ACTIONS.ALLOW,
      shouldCloseApp: false,
      severity: 'LOW',
      riskScore: risk.score,
      reasons: [`Temporary unlock pass active until ${new Date(snoozeUntilTimestamp).toISOString()}.`],
      appId: targetApp?.id || null,
      cooldownSeconds: 0,
      lateNight: risk.lateNight,
      activeSchedules: activeSchedules.map((s) => s.name),
      breakdown: risk.breakdown,
      snoozed: true,
    };
  }

  const dailyGoalSeconds = p.dailyGoalMinutes * 60;
  const sessionLimitSeconds = p.sessionLimitMinutes * 60;

  // 5. Daily goal exceeded -> STRICT_LOCKOUT
  if (p.autoCloseEnabled && totalDailySeconds >= dailyGoalSeconds) {
    reasons.push(
      `Daily screen goal exceeded (${formatDurationHM(totalDailySeconds)} / ${formatDurationHM(dailyGoalSeconds)}).`
    );
    return {
      action: ENFORCEMENT_ACTIONS.STRICT_LOCKOUT,
      shouldCloseApp: true,
      severity: 'CRITICAL',
      riskScore: Math.max(risk.score, 96),
      reasons,
      appId: targetApp?.id || null,
      cooldownSeconds,
      lateNight: risk.lateNight,
      activeSchedules: activeSchedules.map((s) => s.name),
      breakdown: risk.breakdown,
    };
  }

  // 6. Per-app quota exceeded -> FORCE_CLOSE_HOME (if strictBlock) or SOFT_OVERLAY
  if (p.autoCloseEnabled && targetApp && targetApp.limitMinutes > 0) {
    const appLimitSeconds = targetApp.limitMinutes * 60;
    if ((targetApp.usedSeconds || 0) >= appLimitSeconds) {
      reasons.push(
        `${targetApp.name} daily cap reached (${formatDurationHM(targetApp.usedSeconds)} / ${formatDurationHM(appLimitSeconds)}).`
      );
      return {
        action: targetApp.strictBlock
          ? ENFORCEMENT_ACTIONS.FORCE_CLOSE_HOME
          : ENFORCEMENT_ACTIONS.SOFT_OVERLAY,
        shouldCloseApp: Boolean(targetApp.strictBlock),
        severity: targetApp.strictBlock ? 'HIGH' : 'MEDIUM',
        riskScore: Math.max(risk.score, 88),
        reasons,
        appId: targetApp.id,
        cooldownSeconds,
        lateNight: risk.lateNight,
        activeSchedules: activeSchedules.map((s) => s.name),
        breakdown: risk.breakdown,
      };
    }
  }

  // 7. Category budget exceeded
  const catBudgetMin = targetApp?.category ? p.categoryBudgetsMinutes?.[targetApp.category] : 0;
  if (p.autoCloseEnabled && catBudgetMin > 0 && categoryUsedSeconds >= catBudgetMin * 60) {
    reasons.push(
      `${targetApp.category} category budget exhausted (${formatDurationHM(categoryUsedSeconds)} / ${catBudgetMin}m).`
    );
    return {
      action: ENFORCEMENT_ACTIONS.FORCE_CLOSE_HOME,
      shouldCloseApp: true,
      severity: 'HIGH',
      riskScore: Math.max(risk.score, 86),
      reasons,
      appId: targetApp.id,
      cooldownSeconds,
      lateNight: risk.lateNight,
      activeSchedules: activeSchedules.map((s) => s.name),
      breakdown: risk.breakdown,
    };
  }

  // 8. Extreme composite usage risk or scroll burst -> FORCE_CLOSE_HOME
  if (p.autoCloseEnabled && risk.score >= p.extremeRiskThreshold) {
    reasons.push(`Extreme phone usage spike detected (risk score ${risk.score}/100 >= ${p.extremeRiskThreshold}).`);
    if (scrollEventsPerMin >= p.scrollBurstLimit) {
      reasons.push(`Doomscrolling burst detected (${scrollEventsPerMin} scroll events/min).`);
    }
    if (risk.lateNight) {
      reasons.push('Late-night sensitivity multiplier is active.');
    }
    return {
      action: ENFORCEMENT_ACTIONS.FORCE_CLOSE_HOME,
      shouldCloseApp: true,
      severity: 'HIGH',
      riskScore: risk.score,
      reasons,
      appId: targetApp?.id || null,
      cooldownSeconds,
      lateNight: risk.lateNight,
      activeSchedules: activeSchedules.map((s) => s.name),
      breakdown: risk.breakdown,
    };
  }

  // 9. Continuous session limit exceeded -> SOFT_OVERLAY
  if (p.autoCloseEnabled && currentSessionSeconds >= sessionLimitSeconds) {
    reasons.push(
      `Continuous session limit reached (${formatDurationHM(currentSessionSeconds)} / ${formatDurationHM(sessionLimitSeconds)}). Take a break.`
    );
    return {
      action: ENFORCEMENT_ACTIONS.SOFT_OVERLAY,
      shouldCloseApp: false,
      severity: 'MEDIUM',
      riskScore: Math.max(risk.score, 76),
      reasons,
      appId: targetApp?.id || null,
      cooldownSeconds: 60,
      lateNight: risk.lateNight,
      activeSchedules: activeSchedules.map((s) => s.name),
      breakdown: risk.breakdown,
    };
  }

  // 10. Grayscale / dim throttle
  if (risk.score >= p.grayscaleRiskThreshold) {
    reasons.push(`Elevated usage velocity (risk ${risk.score}/100). Visual softening recommended.`);
    return {
      action: ENFORCEMENT_ACTIONS.THROTTLE_GRAYSCALE,
      shouldCloseApp: false,
      severity: 'MEDIUM',
      riskScore: risk.score,
      reasons,
      appId: targetApp?.id || null,
      cooldownSeconds: 0,
      lateNight: risk.lateNight,
      activeSchedules: activeSchedules.map((s) => s.name),
      breakdown: risk.breakdown,
    };
  }

  // 11. Early warning
  if (risk.score >= p.warningRiskThreshold || totalDailySeconds >= dailyGoalSeconds * 0.8) {
    reasons.push(`Approaching screen goal threshold (risk ${risk.score}/100).`);
    return {
      action: ENFORCEMENT_ACTIONS.WARN,
      shouldCloseApp: false,
      severity: 'LOW',
      riskScore: risk.score,
      reasons,
      appId: targetApp?.id || null,
      cooldownSeconds: 0,
      lateNight: risk.lateNight,
      activeSchedules: activeSchedules.map((s) => s.name),
      breakdown: risk.breakdown,
    };
  }

  return {
    action: ENFORCEMENT_ACTIONS.ALLOW,
    shouldCloseApp: false,
    severity: 'NONE',
    riskScore: risk.score,
    reasons: ['Within healthy screen-time boundaries.'],
    appId: targetApp?.id || null,
    cooldownSeconds: 0,
    lateNight: risk.lateNight,
    activeSchedules: activeSchedules.map((s) => s.name),
    breakdown: risk.breakdown,
  };
}

/**
 * Anti-tamper helper: detects if a policy update weakens strict protection.
 * Weakening changes are queued behind `strictCooldownMinutes` instead of applying immediately.
 */
export function detectStrictDowngrade(currentPolicy, nextPatch) {
  if (!currentPolicy?.strictModeEnabled) return { isDowngrade: false, reasons: [] };
  const reasons = [];

  if (nextPatch.strictModeEnabled === false) {
    reasons.push('Disabling Strict Mode');
  }
  if (nextPatch.autoCloseEnabled === false) {
    reasons.push('Disabling automatic app closing');
  }
  if (nextPatch.antiTamperSettingsLock === false) {
    reasons.push('Disabling Settings anti-tamper lock');
  }
  if (
    typeof nextPatch.dailyGoalMinutes === 'number' &&
    nextPatch.dailyGoalMinutes > currentPolicy.dailyGoalMinutes
  ) {
    reasons.push(`Increasing daily goal (${currentPolicy.dailyGoalMinutes}m → ${nextPatch.dailyGoalMinutes}m)`);
  }
  if (
    typeof nextPatch.sessionLimitMinutes === 'number' &&
    nextPatch.sessionLimitMinutes > currentPolicy.sessionLimitMinutes
  ) {
    reasons.push(
      `Increasing continuous session limit (${currentPolicy.sessionLimitMinutes}m → ${nextPatch.sessionLimitMinutes}m)`
    );
  }
  if (
    typeof nextPatch.extremeRiskThreshold === 'number' &&
    nextPatch.extremeRiskThreshold > currentPolicy.extremeRiskThreshold
  ) {
    reasons.push(
      `Weakening extreme-usage threshold (${currentPolicy.extremeRiskThreshold} → ${nextPatch.extremeRiskThreshold})`
    );
  }

  return {
    isDowngrade: reasons.length > 0,
    reasons,
  };
}
