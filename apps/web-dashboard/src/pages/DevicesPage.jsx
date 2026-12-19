import React, { useState } from 'react';
import { Smartphone, KeyRound, ShieldAlert, Radio, RefreshCw } from 'lucide-react';

export function DevicesPage({ devices = [], onGeneratePairingCode, onSendCommand }) {
  const [label, setLabel] = useState('My Android Phone');
  const [pairingInfo, setPairingInfo] = useState(null);

  return (
    <div className="space-y-6">
      <div className="sg-card p-6">
        <div className="flex flex-wrap items-center justify-between gap-4">
          <div>
            <h2 className="text-lg font-semibold text-white">Pair New Native Enforcement Device</h2>
            <p className="text-xs text-slate-400">
              Generate a 10-minute one-time 6-digit code for the Android Kotlin Agent or iOS Screen Time App.
            </p>
          </div>
          <div className="flex gap-2">
            <input
              value={label}
              onChange={(e) => setLabel(e.target.value)}
              className="sg-input w-48"
              placeholder="Device label"
            />
            <button
              onClick={async () => {
                const info = await onGeneratePairingCode(label);
                setPairingInfo(info);
              }}
              className="sg-btn-primary"
            >
              <KeyRound className="h-4 w-4" />
              Generate Code
            </button>
          </div>
        </div>
        {pairingInfo && (
          <div className="mt-4 rounded-2xl border border-sky-500/40 bg-sky-500/10 p-4 text-center">
            <div className="text-xs text-sky-300">Enter this pairing code on your phone agent:</div>
            <div className="mt-1 font-mono text-4xl font-bold tracking-[0.25em] text-white">
              {pairingInfo.code}
            </div>
            <div className="mt-1 text-[11px] text-slate-400">
              Expires at {new Date(pairingInfo.expiresAtMs).toLocaleTimeString()}
            </div>
          </div>
        )}
      </div>

      <div className="grid gap-4 md:grid-cols-2">
        {devices.map((d) => (
          <div key={d.id} className="sg-card p-6">
            <div className="flex items-start justify-between">
              <div className="flex items-center gap-3">
                <div className="rounded-xl bg-slate-800 p-2.5 text-sky-400">
                  <Smartphone className="h-5 w-5" />
                </div>
                <div>
                  <h3 className="font-semibold text-white">{d.name}</h3>
                  <p className="text-xs text-slate-400">
                    {d.platform.toUpperCase()} • {d.osVersion} • Agent v{d.agentVersion}
                  </p>
                </div>
              </div>
              <span
                className={`inline-flex items-center gap-1 rounded-full px-2.5 py-0.5 text-[11px] font-semibold ${
                  d.status === 'ONLINE'
                    ? 'bg-emerald-500/20 text-emerald-300'
                    : 'bg-amber-500/20 text-amber-300'
                }`}
              >
                <Radio className="h-3 w-3" /> {d.status}
              </span>
            </div>

            <div className="mt-4 grid grid-cols-3 gap-2 text-center text-[11px]">
              {[
                ['Accessibility', d.accessibilityEnabled],
                ['Device Admin', d.deviceAdminEnabled],
                ['Overlay Lock', d.overlayEnabled],
              ].map(([name, ok]) => (
                <div
                  key={name}
                  className={`rounded-lg border px-2 py-1.5 ${
                    ok ? 'border-emerald-500/30 bg-emerald-500/10 text-emerald-300' : 'border-slate-700 bg-slate-900 text-slate-500'
                  }`}
                >
                  {name}: {ok ? 'ON' : 'OFF'}
                </div>
              ))}
            </div>

            <div className="mt-4 flex flex-wrap gap-2">
              <button onClick={() => onSendCommand(d.id, 'FORCE_CLOSE_HOME')} className="sg-btn-danger py-1.5 text-xs">
                <ShieldAlert className="h-3.5 w-3.5" /> Force Close Active App
              </button>
              <button onClick={() => onSendCommand(d.id, 'SYNC_POLICY')} className="sg-btn-ghost py-1.5 text-xs">
                <RefreshCw className="h-3.5 w-3.5" /> Sync Policy
              </button>
            </div>
          </div>
        ))}
      </div>
    </div>
  );
}
