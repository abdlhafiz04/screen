import React, { useState } from 'react';
import {
  Zap,
  ShieldAlert,
  RotateCcw,
  Phone,
  Settings,
  ScrollText,
  Flame,
  Smartphone,
  Activity,
} from 'lucide-react';
import { formatDurationHMS, formatDurationHM } from '../../../../packages/shared-core/src/index.js';
import { RingGauge } from '../components/Gauge.jsx';

const ACTION_BADGE = {
  ALLOW: 'bg-emerald-500/15 text-emerald-300 border-emerald-500/30',
  WARN: 'bg-amber-500/15 text-amber-300 border-amber-500/30',
  THROTTLE_GRAYSCALE: 'bg-amber-500/20 text-amber-200 border-amber-500/40',
  SOFT_OVERLAY: 'bg-orange-500/20 text-orange-300 border-orange-500/40',
  FORCE_CLOSE_HOME: 'bg-rose-500/20 text-rose-300 border-rose-500/40',
  STRICT_LOCKOUT: 'bg-rose-600/30 text-rose-200 border-rose-500/60',
  DEVICE_DOWNTIME: 'bg-purple-500/25 text-purple-200 border-purple-500/50',
};

export function DashboardPage({
  state,
  liveEvents,
  onSimulateEvent,
  onTriggerLockout,
  onResetDay,
}) {
  const [selectedAppId, setSelectedAppId] = useState(state.apps?.[0]?.id || 'tiktok');
  const { policy, counters, evaluation, apps = [], devices = [], user } = state;
  const dailyGoalSeconds = (policy?.dailyGoalMinutes || 180) * 60;
  const dailyPct = Math.round((counters.totalDailySeconds / Math.max(1, dailyGoalSeconds)) * 100);
  const riskScore = evaluation?.riskScore ?? 0;

  return (
    <div className="space-y-6">
      {/* Top KPI Row */}
      <div className="grid gap-4 md:grid-cols-2 xl:grid-cols-4">
        <div className="sg-card flex flex-col items-center p-5">
          <RingGauge
            value={counters.totalDailySeconds}
            max={dailyGoalSeconds}
            label={formatDurationHM(counters.totalDailySeconds)}
            sublabel={`of ${policy.dailyGoalMinutes}m goal (${dailyPct}%)`}
            tone={dailyPct >= 100 ? 'rose' : dailyPct >= 80 ? 'amber' : 'sky'}
          />
          <span className="mt-2 text-xs font-medium text-slate-400">Daily Screen Goal Burn</span>
        </div>

        <div className="sg-card flex flex-col items-center p-5">
          <RingGauge
            value={riskScore}
            max={100}
            label={`${riskScore}`}
            sublabel="Risk Index / 100"
            tone={riskScore >= policy.extremeRiskThreshold ? 'rose' : riskScore >= 60 ? 'amber' : 'emerald'}
          />
          <span
            className={`mt-2 rounded-full border px-3 py-0.5 text-[11px] font-semibold ${ACTION_BADGE[evaluation?.action] || ACTION_BADGE.ALLOW}`}
          >
            {evaluation?.action || 'ALLOW'}
          </span>
        </div>

        <div className="sg-card flex flex-col justify-between p-5">
          <div className="flex items-center justify-between">
            <span className="text-xs font-medium text-slate-400">Current Session</span>
            <Activity className="h-4 w-4 text-sky-400" />
          </div>
          <div>
            <div className="text-3xl font-bold text-white">
              {formatDurationHMS(counters.currentSessionSeconds)}
            </div>
            <p className="mt-1 text-xs text-slate-400">
              Continuous cap: {policy.sessionLimitMinutes}m • Pickups today: {counters.pickupsToday}/{policy.dailyPickupLimit}
            </p>
          </div>
          <div className="mt-3 text-xs text-slate-400">
            Lockouts today: <strong className="text-rose-300">{counters.lockoutCountToday}</strong>
          </div>
        </div>

        <div className="sg-card flex flex-col justify-between p-5">
          <div className="flex items-center justify-between">
            <span className="text-xs font-medium text-slate-400">Discipline Streak</span>
            <Flame className="h-4 w-4 text-amber-400" />
          </div>
          <div>
            <div className="text-3xl font-bold text-white">{user?.streakDays ?? 7} days</div>
            <p className="mt-1 text-xs text-slate-400">
              {user?.xpPoints ?? 1280} XP • {devices.filter((d) => d.status === 'ONLINE').length} devices online
            </p>
          </div>
          <div className="mt-3 flex gap-2">
            <button onClick={onTriggerLockout} className="sg-btn-danger flex-1 py-1.5 text-xs">
              <ShieldAlert className="h-3.5 w-3.5" />
              Lock Now
            </button>
            <button onClick={onResetDay} className="sg-btn-ghost py-1.5 text-xs" title="Reset Day">
              <RotateCcw className="h-3.5 w-3.5" />
            </button>
          </div>
        </div>
      </div>

      {/* Enforcement Simulator + Live SSE Feed */}
      <div className="grid gap-6 lg:grid-cols-5">
        <div className="sg-card p-6 lg:col-span-3">
          <div className="flex items-center justify-between">
            <div>
              <h2 className="text-lg font-semibold text-white">Live Phone App Enforcement Simulator</h2>
              <p className="text-xs text-slate-400">
                Sends real telemetry events through the policy engine & backend SQLite pipeline.
              </p>
            </div>
            <Smartphone className="h-5 w-5 text-sky-400" />
          </div>

          <div className="mt-4 flex flex-wrap items-center gap-3">
            <select
              value={selectedAppId}
              onChange={(e) => setSelectedAppId(e.target.value)}
              className="sg-input max-w-xs"
            >
              {apps.map((a) => (
                <option key={a.id} value={a.id}>
                  {a.icon} {a.name} ({Math.round(a.usedSeconds / 60)}m / {a.limitMinutes}m)
                </option>
              ))}
            </select>
            <span className="text-xs text-slate-400">
              Decision: <strong className="text-sky-300">{evaluation?.reasons?.[0]}</strong>
            </span>
          </div>

          <div className="mt-5 grid gap-3 sm:grid-cols-2">
            <button
              onClick={() => onSimulateEvent({ appId: selectedAppId, secondsDelta: 900, pickupsDelta: 4, scrollEventsPerMin: 45 })}
              className="sg-btn-ghost justify-start py-3"
            >
              <Zap className="h-4 w-4 text-amber-400" />
              Simulate +15m Heavy Usage
            </button>
            <button
              onClick={() => onSimulateEvent({ appId: selectedAppId, secondsDelta: 180, pickupsDelta: 6, scrollEventsPerMin: 120 })}
              className="sg-btn-danger justify-start py-3"
            >
              <ScrollText className="h-4 w-4" />
              Doomscroll Burst (120/min)
            </button>
            <button
              onClick={() => onSimulateEvent({ packageName: 'com.android.settings', secondsDelta: 0, pickupsDelta: 1 })}
              className="sg-btn-ghost justify-start py-3 border-amber-500/30 text-amber-200"
            >
              <Settings className="h-4 w-4 text-amber-400" />
              Test Anti-Tamper (Open Settings)
            </button>
            <button
              onClick={() => onSimulateEvent({ appId: 'dialer', packageName: 'com.google.android.dialer', secondsDelta: 60 })}
              className="sg-btn-ghost justify-start py-3 border-emerald-500/30 text-emerald-200"
            >
              <Phone className="h-4 w-4 text-emerald-400" />
              Test Emergency Dialer Whitelist
            </button>
          </div>

          {/* Risk Breakdown */}
          {evaluation?.breakdown && (
            <div className="mt-5 grid grid-cols-2 gap-3 rounded-2xl border border-slate-800 bg-slate-950/60 p-4 sm:grid-cols-4">
              {[
                ['Daily Burn', `${evaluation.breakdown.dailyPoints} pts`, `${Math.round(evaluation.breakdown.dailyRatio * 100)}%`],
                ['Session', `${evaluation.breakdown.sessionPoints} pts`, `${Math.round(evaluation.breakdown.sessionRatio * 100)}%`],
                ['App Quota', `${evaluation.breakdown.appPoints} pts`, `${Math.round(evaluation.breakdown.appRatio * 100)}%`],
                ['Spike/Scroll', `${evaluation.breakdown.spikePoints} pts`, `${evaluation.breakdown.pickupRatio}x`],
              ].map(([k, v, sub]) => (
                <div key={k}>
                  <div className="text-[11px] text-slate-500">{k}</div>
                  <div className="text-sm font-bold text-white">{v}</div>
                  <div className="text-[11px] text-slate-400">{sub} ratio</div>
                </div>
              ))}
            </div>
          )}
        </div>

        <div className="sg-card flex flex-col p-6 lg:col-span-2">
          <div className="mb-3 flex items-center justify-between">
            <h2 className="text-lg font-semibold text-white">Real-Time Event Feed</h2>
            <span className="text-[11px] text-emerald-400">SSE Stream</span>
          </div>
          <div className="flex-1 space-y-2 overflow-y-auto pr-1" style={{ maxHeight: 320 }}>
            {liveEvents.length === 0 ? (
              <p className="py-10 text-center text-xs text-slate-500">
                Trigger a simulation or policy update to watch live enforcement events appear here.
              </p>
            ) : (
              liveEvents.map((ev, idx) => (
                <div key={idx} className="rounded-xl border border-slate-800 bg-slate-950/70 p-3 text-xs">
                  <div className="flex items-center justify-between">
                    <span className="font-mono font-semibold text-sky-300">{ev.name}</span>
                    <span className="text-[10px] text-slate-500">{ev.time}</span>
                  </div>
                  <p className="mt-1 text-slate-300">{ev.summary}</p>
                </div>
              ))
            )}
          </div>
        </div>
      </div>
    </div>
  );
}
