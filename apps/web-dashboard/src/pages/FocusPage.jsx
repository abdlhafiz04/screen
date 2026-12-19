import React, { useEffect, useState } from 'react';
import { Timer, Play, CheckCircle2, XCircle, Shield } from 'lucide-react';

export function FocusPage({ activeFocus, profiles = [], onStartFocus, onFinishFocus }) {
  const [nowMs, setNowMs] = useState(Date.now());

  useEffect(() => {
    if (!activeFocus) return undefined;
    const t = setInterval(() => setNowMs(Date.now()), 1000);
    return () => clearInterval(t);
  }, [activeFocus?.id]);

  const remainingSec = activeFocus ? Math.max(0, Math.round((activeFocus.endsAtMs - nowMs) / 1000)) : 0;
  const mins = Math.floor(remainingSec / 60);
  const secs = remainingSec % 60;

  return (
    <div className="space-y-6">
      {activeFocus && (
        <div className="sg-card border-sky-500/40 bg-sky-500/10 p-6">
          <div className="flex flex-wrap items-center justify-between gap-4">
            <div>
              <div className="text-xs font-semibold uppercase tracking-widest text-sky-300">
                Active Focus Shield • {activeFocus.strict ? 'Strict Close Enabled' : 'Soft Shield'}
              </div>
              <h2 className="mt-1 text-2xl font-bold text-white">{activeFocus.name}</h2>
              <p className="mt-1 text-xs text-slate-300">
                Blocking: {(activeFocus.blockedCategories || []).join(', ')} • Distraction attempts blocked:{' '}
                <strong className="text-rose-300">{activeFocus.distractionAttempts || 0}</strong>
              </p>
            </div>
            <div className="font-mono text-4xl font-bold text-white">
              {String(mins).padStart(2, '0')}:{String(secs).padStart(2, '0')}
            </div>
          </div>
          <div className="mt-5 flex gap-3">
            <button onClick={() => onFinishFocus(activeFocus.id, false)} className="sg-btn-primary">
              <CheckCircle2 className="h-4 w-4" />
              Complete & Claim +{activeFocus.xpReward} XP
            </button>
            <button onClick={() => onFinishFocus(activeFocus.id, true)} className="sg-btn-danger">
              <XCircle className="h-4 w-4" />
              Abort Session
            </button>
          </div>
        </div>
      )}

      <div className="grid gap-4 md:grid-cols-2">
        {profiles.map((p) => (
          <div key={p.id} className="sg-card flex flex-col justify-between p-6">
            <div>
              <div className="flex items-center justify-between">
                <span className="inline-flex items-center gap-1.5 text-xs font-semibold text-sky-400">
                  <Timer className="h-4 w-4" />
                  {p.durationMinutes} min • +{p.xpReward} XP
                </span>
                {p.strict && (
                  <span className="inline-flex items-center gap-1 rounded-full bg-rose-500/15 px-2.5 py-0.5 text-[11px] text-rose-300">
                    <Shield className="h-3 w-3" /> Strict
                  </span>
                )}
              </div>
              <h3 className="mt-2 text-lg font-bold text-white">{p.name}</h3>
              <p className="mt-1 text-xs text-slate-400">
                Blocks categories: {p.blockedCategories.join(', ')}
              </p>
            </div>
            <button
              onClick={() => onStartFocus(p)}
              disabled={Boolean(activeFocus)}
              className="sg-btn-primary mt-5 w-full"
            >
              <Play className="h-4 w-4" />
              Start {p.name}
            </button>
          </div>
        ))}
      </div>
    </div>
  );
}
