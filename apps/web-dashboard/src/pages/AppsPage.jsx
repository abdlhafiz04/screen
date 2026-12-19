import React, { useState } from 'react';
import { Plus, Trash2, ShieldCheck, Lock } from 'lucide-react';

export function AppsPage({ apps, onAddApp, onToggleApp, onDeleteApp }) {
  const [name, setName] = useState('');
  const [category, setCategory] = useState('Social Media');
  const [limitMinutes, setLimitMinutes] = useState(30);
  const [strictBlock, setStrictBlock] = useState(true);

  async function handleAdd(e) {
    e.preventDefault();
    if (!name.trim()) return;
    await onAddApp({ name: name.trim(), category, limitMinutes: Number(limitMinutes), strictBlock });
    setName('');
  }

  return (
    <div className="space-y-6">
      <form onSubmit={handleAdd} className="sg-card grid gap-3 p-5 md:grid-cols-5">
        <input
          value={name}
          onChange={(e) => setName(e.target.value)}
          placeholder="App name (e.g. Reddit, X, Netflix)"
          className="sg-input md:col-span-2"
          required
        />
        <select value={category} onChange={(e) => setCategory(e.target.value)} className="sg-input">
          <option>Social Media</option>
          <option>Video</option>
          <option>Games</option>
          <option>Messaging</option>
          <option>Utility</option>
          <option>Productivity</option>
        </select>
        <input
          type="number"
          min={1}
          max={1440}
          value={limitMinutes}
          onChange={(e) => setLimitMinutes(e.target.value)}
          className="sg-input"
          placeholder="Limit (min)"
        />
        <button type="submit" className="sg-btn-primary">
          <Plus className="h-4 w-4" />
          Add App Rule
        </button>
      </form>

      <div className="grid gap-4 md:grid-cols-2 xl:grid-cols-3">
        {apps.map((app) => {
          const usedMin = Math.round((app.usedSeconds || 0) / 60);
          const pct = Math.min(100, Math.round((usedMin / Math.max(1, app.limitMinutes)) * 100));
          const over = !app.isWhitelisted && usedMin >= app.limitMinutes;

          return (
            <div key={app.id} className="sg-card flex flex-col gap-3 p-5">
              <div className="flex items-start justify-between gap-2">
                <div className="flex items-center gap-3">
                  <span className="text-2xl">{app.icon}</span>
                  <div>
                    <h3 className="font-semibold text-white">{app.name}</h3>
                    <p className="text-[11px] text-slate-400">
                      {app.category} • {app.packageName}
                    </p>
                  </div>
                </div>
                {!app.isWhitelisted && (
                  <button
                    onClick={() => onDeleteApp(app.id)}
                    className="rounded-lg p-1.5 text-slate-500 hover:bg-rose-500/20 hover:text-rose-300"
                    title="Delete rule"
                  >
                    <Trash2 className="h-4 w-4" />
                  </button>
                )}
              </div>

              <div>
                <div className="mb-1 flex justify-between text-xs">
                  <span className="text-slate-400">
                    {usedMin}m / {app.isWhitelisted ? '∞' : `${app.limitMinutes}m`}
                  </span>
                  <span className={over ? 'font-semibold text-rose-400' : 'text-slate-400'}>
                    {app.isWhitelisted ? 'Always Allowed' : `${pct}%`}
                  </span>
                </div>
                <div className="h-2 overflow-hidden rounded-full bg-slate-800">
                  <div
                    className={`h-full transition-all ${app.isWhitelisted ? 'bg-emerald-500' : over ? 'bg-rose-500' : pct > 80 ? 'bg-amber-400' : 'bg-sky-500'}`}
                    style={{ width: `${app.isWhitelisted ? 100 : pct}%` }}
                  />
                </div>
              </div>

              <div className="flex items-center justify-between pt-1 text-xs">
                {app.isWhitelisted ? (
                  <span className="inline-flex items-center gap-1 rounded-full bg-emerald-500/15 px-2.5 py-1 text-emerald-300">
                    <ShieldCheck className="h-3.5 w-3.5" />
                    Emergency Whitelist
                  </span>
                ) : (
                  <button
                    onClick={() => onToggleApp(app.id, { strictBlock: !app.strictBlock })}
                    className={`inline-flex items-center gap-1 rounded-full border px-2.5 py-1 ${
                      app.strictBlock
                        ? 'border-rose-500/40 bg-rose-500/15 text-rose-300'
                        : 'border-slate-700 bg-slate-800 text-slate-400'
                    }`}
                  >
                    <Lock className="h-3 w-3" />
                    {app.strictBlock ? 'Strict Force-Close' : 'Soft Overlay'}
                  </button>
                )}
              </div>
            </div>
          );
        })}
      </div>
    </div>
  );
}
