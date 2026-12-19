import React, { useState } from 'react';
import { BarChart3, Download, ShieldCheck, AlertTriangle } from 'lucide-react';
import { API_BASE, apiRequest, getStoredToken } from '../api/client.js';

export function AnalyticsPage({ analytics, auditLogs = [], isOffline }) {
  const [verifyResult, setVerifyResult] = useState(null);
  const weekly = analytics?.weekly || [];
  const heatmap = analytics?.heatmap24h || [];
  const kpis = analytics?.kpis || {};
  const maxHours = Math.max(4, ...weekly.map((w) => Math.max(w.hours, w.goalHours || 3)));
  const maxHeat = Math.max(10, ...heatmap.map((h) => h.minutes || 0));

  async function handleVerifyAudit() {
    if (isOffline) return;
    const result = await apiRequest('/audit/verify');
    setVerifyResult(result);
  }

  function downloadCsv() {
    const token = getStoredToken();
    const url = `${API_BASE}/analytics/export?format=csv`;
    fetch(url, { headers: token ? { Authorization: `Bearer ${token}` } : {} })
      .then((r) => r.text())
      .then((csv) => {
        const blob = new Blob([csv], { type: 'text/csv;charset=utf-8' });
        const a = document.createElement('a');
        a.href = URL.createObjectURL(blob);
        a.download = 'screenguardian-report.csv';
        a.click();
      });
  }

  return (
    <div className="space-y-6">
      <div className="grid gap-4 sm:grid-cols-2 lg:grid-cols-4">
        {[
          ['Avg Daily Screen', `${kpis.avgDailyHours ?? 0}h`],
          ['Goal Met Days', `${kpis.goalMetDays ?? 0} / ${kpis.totalDays ?? 0}`],
          ['Total Lockouts', `${kpis.totalLockouts ?? 0}`],
          ['Level & XP', `Lv.${kpis.level ?? 1} (${kpis.xpPoints ?? 0} XP)`],
        ].map(([label, val]) => (
          <div key={label} className="sg-card p-5">
            <div className="text-xs text-slate-400">{label}</div>
            <div className="mt-1 text-2xl font-bold text-white">{val}</div>
          </div>
        ))}
      </div>

      {/* 7-Day Trend Chart */}
      <div className="sg-card p-6">
        <div className="mb-4 flex items-center justify-between">
          <h2 className="flex items-center gap-2 text-lg font-semibold text-white">
            <BarChart3 className="h-5 w-5 text-sky-400" />
            7-Day Screen Time vs. Goal
          </h2>
          {!isOffline && (
            <button onClick={downloadCsv} className="sg-btn-ghost py-1.5 text-xs">
              <Download className="h-3.5 w-3.5" /> Export CSV
            </button>
          )}
        </div>
        <div className="grid h-48 grid-cols-7 items-end gap-3 pt-4">
          {weekly.map((d) => {
            const pct = Math.min(100, (d.hours / maxHours) * 100);
            const over = d.hours > (d.goalHours || 3);
            return (
              <div key={d.dateKey} className="flex h-full flex-col items-center justify-end gap-1.5">
                <span className="text-[11px] font-semibold text-slate-300">{d.hours}h</span>
                <div className="flex h-full w-full items-end rounded-xl bg-slate-950/80 p-1">
                  <div
                    className={`w-full rounded-lg transition-all ${over ? 'bg-rose-500/80' : 'bg-emerald-500/80'}`}
                    style={{ height: `${Math.max(4, pct)}%` }}
                  />
                </div>
                <span className="text-xs text-slate-400">{d.day}</span>
              </div>
            );
          })}
        </div>
      </div>

      {/* 24-Hour Addiction Heatmap */}
      <div className="sg-card p-6">
        <h2 className="mb-4 text-lg font-semibold text-white">24-Hour Usage Vulnerability Heatmap</h2>
        <div className="grid grid-cols-6 gap-2 sm:grid-cols-12">
          {heatmap.map((slot) => {
            const intensity = slot.minutes / maxHeat;
            const bg =
              intensity > 0.7
                ? 'bg-rose-500/80 text-white'
                : intensity > 0.4
                  ? 'bg-amber-500/60 text-white'
                  : intensity > 0.1
                    ? 'bg-sky-500/40 text-sky-100'
                    : 'bg-slate-800/60 text-slate-500';
            return (
              <div key={slot.hour} className={`rounded-xl p-2 text-center text-[11px] ${bg}`}>
                <div className="font-mono font-bold">{String(slot.hour).padStart(2, '0')}h</div>
                <div>{slot.minutes}m</div>
              </div>
            );
          })}
        </div>
      </div>

      {/* Tamper-Evident Audit Log */}
      <div className="sg-card p-6">
        <div className="mb-4 flex flex-wrap items-center justify-between gap-3">
          <div>
            <h2 className="text-lg font-semibold text-white">SHA-256 Hash-Chained Audit Trail</h2>
            <p className="text-xs text-slate-400">
              Every policy update, force-close, SOS pass, and tamper alert is cryptographically chained.
            </p>
          </div>
          {!isOffline && (
            <button onClick={handleVerifyAudit} className="sg-btn-primary py-1.5 text-xs">
              <ShieldCheck className="h-4 w-4" />
              Verify Chain Integrity
            </button>
          )}
        </div>

        {verifyResult && (
          <div
            className={`mb-4 flex items-center gap-2 rounded-xl border p-3 text-xs ${
              verifyResult.valid
                ? 'border-emerald-500/40 bg-emerald-500/10 text-emerald-300'
                : 'border-rose-500/40 bg-rose-500/10 text-rose-300'
            }`}
          >
            {verifyResult.valid ? <ShieldCheck className="h-4 w-4" /> : <AlertTriangle className="h-4 w-4" />}
            {verifyResult.valid
              ? `Integrity Verified — ${verifyResult.totalEntries} immutable entries checked (head: ${verifyResult.headHash?.slice(0, 14)}...).`
              : `Tampering Detected at seq ${verifyResult.brokenAtSeq}: ${verifyResult.reason}`}
          </div>
        )}

        <div className="overflow-x-auto">
          <table className="w-full text-left text-xs">
            <thead className="border-b border-slate-800 text-slate-400">
              <tr>
                <th className="py-2 pr-3">#</th>
                <th className="py-2 pr-3">Event</th>
                <th className="py-2 pr-3">Summary</th>
                <th className="py-2 pr-3">Hash</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-slate-800/60">
              {auditLogs.slice(0, 15).map((log) => (
                <tr key={log.id}>
                  <td className="py-2 pr-3 font-mono text-slate-500">{log.seq}</td>
                  <td className="py-2 pr-3 font-mono text-sky-300">{log.event_type || log.eventType}</td>
                  <td className="py-2 pr-3 text-slate-300">{log.summary}</td>
                  <td className="py-2 font-mono text-[10px] text-slate-500">
                    {(log.entry_hash || log.entryHash || '').slice(0, 12)}…
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      </div>
    </div>
  );
}
