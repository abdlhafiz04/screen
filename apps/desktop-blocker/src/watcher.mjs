#!/usr/bin/env node
/**
 * ScreenGuardian Desktop Companion Daemon
 * Runs the shared policy engine against simulated or real desktop distraction checks.
 * Safe --dry-run mode is enabled by default so it never terminates local processes unexpectedly.
 */
import {
  DEFAULT_APPS,
  DEFAULT_POLICY,
  evaluateEnforcement,
  formatDurationHMS,
} from '../../../packages/shared-core/src/index.js';

const args = process.argv.slice(2);
const isDryRun = !args.includes('--enforce');
const apiUrlIdx = args.indexOf('--api');
const apiUrl = apiUrlIdx >= 0 ? args[apiUrlIdx + 1] : null;
const tokenIdx = args.indexOf('--device-token');
const deviceToken = tokenIdx >= 0 ? args[tokenIdx + 1] : null;

console.log('=====================================================');
console.log(' ScreenGuardian Desktop Companion v2.0');
console.log(` Mode: ${isDryRun ? 'DRY-RUN (safe preview)' : 'ENFORCE'}`);
console.log(` Backend Sync: ${apiUrl ? apiUrl : 'Local shared-core engine'}`);
console.log('=====================================================');

let totalDailySeconds = 9900; // 2h 45m demo start
let currentSessionSeconds = 1650; // 27m 30s
const activeApp = { ...DEFAULT_APPS[0], usedSeconds: 2580 };

async function tick(step) {
  totalDailySeconds += 120;
  currentSessionSeconds += 120;
  activeApp.usedSeconds += 120;

  const localDecision = evaluateEnforcement({
    policy: DEFAULT_POLICY,
    apps: [activeApp],
    activeApp,
    totalDailySeconds,
    currentSessionSeconds,
    pickupsToday: 44 + step,
    scrollEventsPerMin: step >= 2 ? 96 : 38,
  });

  console.log(
    `[tick #${step}] Daily=${formatDurationHMS(totalDailySeconds)} | Risk=${localDecision.riskScore}/100 | Action=${localDecision.action}`
  );
  console.log(`   Reason: ${localDecision.reasons[0]}`);

  if (localDecision.shouldCloseApp) {
    console.log(
      isDryRun
        ? `   [DRY-RUN] Would close "${activeApp.name}" and lock for ${localDecision.cooldownSeconds}s.`
        : `   [ENFORCE] Dispatching close command for "${activeApp.name}"!`
    );
  }

  if (apiUrl && deviceToken) {
    try {
      const res = await fetch(`${apiUrl}/telemetry/event`, {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          'X-Device-Token': deviceToken,
        },
        body: JSON.stringify({
          appId: activeApp.id,
          packageName: activeApp.packageName,
          secondsDelta: 120,
          pickupsDelta: 1,
          scrollEventsPerMin: step >= 2 ? 96 : 38,
        }),
      });
      if (!res.ok) console.warn(`   [sync warning] HTTP ${res.status}`);
    } catch (err) {
      console.warn(`   [sync offline] ${err.message}`);
    }
  }
}

for (let i = 1; i <= 3; i += 1) {
  await tick(i);
}
console.log('Desktop companion check completed cleanly.');
