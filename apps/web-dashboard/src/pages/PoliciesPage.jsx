import React, { useEffect, useState } from 'react';
import { Save, ShieldAlert, Clock, Plus, XCircle } from 'lucide-react';

export function PoliciesPage({
  policy,
  schedules,
  pendingChanges = [],
  onSavePolicy,
  onCancelPending,
  onToggleSchedule,
  onAddSchedule,
}) {
  const [form, setForm] = useState(policy);
  const [schName, setSchName] = useState('');
  const [schStart, setSchStart] = useState(23);
  const [schEnd, setSchEnd] = useState(6);

  useEffect(() => setForm(policy), [policy]);

  const setField = (key, value) => setForm((f) => ({ ...f, [key]: value }));

  return (
    <div className="space-y-6">
      {pendingChanges.length > 0 && (
        <div className="sg-card border-amber-500/40 bg-amber-500/10 p-5">
          <div className="flex items-center gap-2 text-sm font-semibold text-amber-300">
            <ShieldAlert className="h-5 w-5" />
            Anti-Tamper Cooldown Queue ({pendingChanges.length})
          </div>
          <p className="mt-1 text-xs text-amber-200/80">
            Weakening changes requested under Strict Mode are delayed to prevent impulsive bypasses.
          </p>
          <div className="mt-3 space-y-2">
            {pendingChanges.map((p) => (
              <div key={p.id} className="flex flex-wrap items-center justify-between gap-2 rounded-xl bg-slate-950/70 p-3 text-xs">
                <div>
                  <div className="font-medium text-white">{p.reasons.join(' • ')}</div>
                  <div className="text-slate-400">
                    Applies after: {new Date(p.applyAfterMs).toLocaleString()}
                  </div>
                </div>
                <button onClick={() => onCancelPending(p.id)} className="sg-btn-ghost py-1 text-xs">
                  <XCircle className="h-3.5 w-3.5 text-rose-400" />
                  Cancel
                </button>
              </div>
            ))}
          </div>
        </div>
      )}

      <div className="sg-card p-6">
        <div className="flex items-center justify-between">
          <div>
            <h2 className="text-lg font-semibold text-white">Global Enforcement Policy</h2>
            <p className="text-xs text-slate-400">
              Tightening rules applies immediately; weakening Strict Mode queues a cooldown.
            </p>
          </div>
          <button onClick={() => onSavePolicy(form)} className="sg-btn-primary">
            <Save className="h-4 w-4" />
            Save Policy
          </button>
        </div>

        <div className="mt-5 grid gap-4 sm:grid-cols-2 lg:grid-cols-3">
          {[
            ['dailyGoalMinutes', 'Daily Screen Goal (min)', 15, 960],
            ['sessionLimitMinutes', 'Continuous Session Cap (min)', 5, 240],
            ['dailyPickupLimit', 'Daily Pickup Limit', 5, 500],
            ['scrollBurstLimit', 'Scroll Burst Limit (events/min)', 10, 500],
            ['extremeRiskThreshold', 'Extreme Risk Auto-Close Score', 40, 100],
            ['strictCooldownMinutes', 'Anti-Tamper Downgrade Delay (min)', 1, 1440],
          ].map(([key, label, min, max]) => (
            <label key={key} className="block space-y-1">
              <span className="text-xs text-slate-400">{label}</span>
              <input
                type="number"
                min={min}
                max={max}
                value={form[key] ?? 0}
                onChange={(e) => setField(key, Number(e.target.value))}
                className="sg-input"
              />
            </label>
          ))}
        </div>

        <div className="mt-5 flex flex-wrap gap-4 border-t border-slate-800 pt-4 text-sm">
          {[
            ['autoCloseEnabled', 'Auto Force-Close Apps'],
            ['strictModeEnabled', 'Strict Mode (Cooldown Lock)'],
            ['antiTamperSettingsLock', 'Block Settings / Uninstall Access'],
          ].map(([key, label]) => (
            <label key={key} className="flex cursor-pointer items-center gap-2 text-slate-200">
              <input
                type="checkbox"
                checked={Boolean(form[key])}
                onChange={(e) => setField(key, e.target.checked)}
                className="h-4 w-4 accent-sky-500"
              />
              {label}
            </label>
          ))}
        </div>
      </div>

      {/* Schedules */}
      <div className="sg-card p-6">
        <div className="flex flex-wrap items-center justify-between gap-3">
          <div className="flex items-center gap-2">
            <Clock className="h-5 w-5 text-sky-400" />
            <h2 className="text-lg font-semibold text-white">Bedtime & Focus Schedules</h2>
          </div>
          <form
            onSubmit={async (e) => {
              e.preventDefault();
              if (!schName.trim()) return;
              await onAddSchedule({
                name: schName.trim(),
                type: 'DOWNTIME',
                startHour: Number(schStart),
                endHour: Number(schEnd),
              });
              setSchName('');
            }}
            className="flex flex-wrap gap-2"
          >
            <input
              value={schName}
              onChange={(e) => setSchName(e.target.value)}
              placeholder="Schedule name"
              className="sg-input w-44"
            />
            <input
              type="number"
              min={0}
              max={23}
              value={schStart}
              onChange={(e) => setSchStart(e.target.value)}
              className="sg-input w-20"
              title="Start hour"
            />
            <input
              type="number"
              min={0}
              max={23}
              value={schEnd}
              onChange={(e) => setSchEnd(e.target.value)}
              className="sg-input w-20"
              title="End hour"
            />
            <button type="submit" className="sg-btn-ghost">
              <Plus className="h-4 w-4" />
              Add
            </button>
          </form>
        </div>

        <div className="mt-4 grid gap-3 md:grid-cols-3">
          {schedules.map((s) => (
            <div key={s.id} className="rounded-2xl border border-slate-800 bg-slate-950/60 p-4">
              <div className="flex items-start justify-between">
                <div>
                  <span className="text-[10px] font-semibold uppercase tracking-wider text-sky-400">
                    {s.type}
                  </span>
                  <h3 className="font-semibold text-white">{s.name}</h3>
                  <p className="mt-1 font-mono text-xs text-slate-400">
                    {String(s.startHour).padStart(2, '0')}:{String(s.startMinute || 0).padStart(2, '0')} →{' '}
                    {String(s.endHour).padStart(2, '0')}:{String(s.endMinute || 0).padStart(2, '0')}
                  </p>
                </div>
                <button
                  onClick={() => onToggleSchedule(s.id, !s.enabled)}
                  className={`rounded-full px-3 py-1 text-xs font-semibold ${
                    s.enabled ? 'bg-emerald-500/20 text-emerald-300' : 'bg-slate-800 text-slate-400'
                  }`}
                >
                  {s.enabled ? 'ON' : 'OFF'}
                </button>
              </div>
            </div>
          ))}
        </div>
      </div>
    </div>
  );
}
