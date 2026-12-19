import React, { useState } from 'react';
import { Users, Check, X, Webhook, Plus } from 'lucide-react';

export function GuardiansPage({
  guardians = [],
  requests = [],
  webhooks = [],
  onAddGuardian,
  onDecideRequest,
}) {
  const [name, setName] = useState('');
  const [email, setEmail] = useState('');
  const [webhookUrl, setWebhookUrl] = useState('');

  return (
    <div className="space-y-6">
      <form
        onSubmit={async (e) => {
          e.preventDefault();
          if (!name.trim() || !email.trim()) return;
          await onAddGuardian({ name: name.trim(), email: email.trim(), webhookUrl: webhookUrl.trim() || null });
          setName('');
          setEmail('');
          setWebhookUrl('');
        }}
        className="sg-card grid gap-3 p-5 md:grid-cols-4"
      >
        <input value={name} onChange={(e) => setName(e.target.value)} placeholder="Guardian Name" className="sg-input" required />
        <input value={email} onChange={(e) => setEmail(e.target.value)} type="email" placeholder="Email Address" className="sg-input" required />
        <input value={webhookUrl} onChange={(e) => setWebhookUrl(e.target.value)} placeholder="Webhook URL (optional)" className="sg-input" />
        <button type="submit" className="sg-btn-primary">
          <Plus className="h-4 w-4" />
          Invite Guardian
        </button>
      </form>

      <div className="grid gap-6 lg:grid-cols-2">
        <div className="sg-card p-6">
          <h2 className="mb-3 flex items-center gap-2 text-lg font-semibold text-white">
            <Users className="h-5 w-5 text-emerald-400" />
            Accountability Partners ({guardians.length})
          </h2>
          <div className="space-y-3">
            {guardians.map((g) => (
              <div key={g.id} className="rounded-xl border border-slate-800 bg-slate-950/60 p-4 text-xs">
                <div className="font-semibold text-white">{g.name}</div>
                <div className="text-slate-400">{g.email} • {g.relationship}</div>
                {g.webhook_url && (
                  <div className="mt-1 truncate font-mono text-[10px] text-sky-400">{g.webhook_url}</div>
                )}
              </div>
            ))}
          </div>
        </div>

        <div className="sg-card p-6">
          <h2 className="mb-3 text-lg font-semibold text-white">Unlock Approval Queue</h2>
          <div className="space-y-3">
            {requests.length === 0 ? (
              <p className="text-xs text-slate-500">No unlock requests yet.</p>
            ) : (
              requests.map((r) => (
                <div key={r.id} className="rounded-xl border border-slate-800 bg-slate-950/60 p-4 text-xs">
                  <div className="flex items-center justify-between">
                    <span className="font-semibold text-white">
                      {r.app_id} • +{r.requested_minutes}m
                    </span>
                    <span
                      className={`rounded-full px-2 py-0.5 text-[10px] font-bold ${
                        r.status === 'PENDING'
                          ? 'bg-amber-500/20 text-amber-300'
                          : r.status === 'APPROVED'
                            ? 'bg-emerald-500/20 text-emerald-300'
                            : 'bg-rose-500/20 text-rose-300'
                      }`}
                    >
                      {r.status}
                    </span>
                  </div>
                  <p className="mt-1 text-slate-300">{r.reason}</p>
                  {r.status === 'PENDING' && (
                    <div className="mt-3 flex gap-2">
                      <button onClick={() => onDecideRequest(r.id, true)} className="sg-btn-primary py-1 text-xs">
                        <Check className="h-3.5 w-3.5" /> Approve
                      </button>
                      <button onClick={() => onDecideRequest(r.id, false)} className="sg-btn-danger py-1 text-xs">
                        <X className="h-3.5 w-3.5" /> Deny
                      </button>
                    </div>
                  )}
                </div>
              ))
            )}
          </div>
        </div>
      </div>

      <div className="sg-card p-6">
        <h2 className="mb-3 flex items-center gap-2 text-lg font-semibold text-white">
          <Webhook className="h-5 w-5 text-sky-400" />
          Signed Webhook Delivery Queue
        </h2>
        <div className="overflow-x-auto">
          <table className="w-full text-left text-xs">
            <thead className="border-b border-slate-800 text-slate-400">
              <tr>
                <th className="py-2 pr-4">Event</th>
                <th className="py-2 pr-4">Target</th>
                <th className="py-2 pr-4">Status</th>
                <th className="py-2">Time</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-slate-800/60">
              {webhooks.length === 0 ? (
                <tr>
                  <td colSpan={4} className="py-4 text-slate-500">
                    Alerts will appear here whenever a lockout, SOS pass, or tamper event triggers.
                  </td>
                </tr>
              ) : (
                webhooks.map((w) => (
                  <tr key={w.id}>
                    <td className="py-2 pr-4 font-mono text-sky-300">{w.event_type}</td>
                    <td className="py-2 pr-4 text-slate-400">{w.target_url}</td>
                    <td className="py-2 pr-4 text-emerald-300">{w.status}</td>
                    <td className="py-2 text-slate-500">{new Date(w.created_at).toLocaleTimeString()}</td>
                  </tr>
                ))
              )}
            </tbody>
          </table>
        </div>
      </div>
    </div>
  );
}
