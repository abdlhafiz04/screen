import React, { useEffect, useState } from 'react';
import { Server, Database, Cpu, Layers } from 'lucide-react';
import { apiRequest } from '../api/client.js';

export function InfraPage({ isOffline }) {
  const [health, setHealth] = useState(null);

  useEffect(() => {
    if (isOffline) return;
    apiRequest('/health').then(setHealth).catch(() => {});
  }, [isOffline]);

  return (
    <div className="space-y-6">
      <div className="grid gap-4 md:grid-cols-3">
        <div className="sg-card p-5">
          <div className="flex items-center gap-2 text-xs text-slate-400">
            <Server className="h-4 w-4 text-emerald-400" /> Backend API
          </div>
          <div className="mt-2 text-xl font-bold text-white">
            {isOffline ? 'Offline Simulator' : health?.status === 'ok' ? 'Healthy v2.0' : 'Checking...'}
          </div>
          <p className="mt-1 text-xs text-slate-400">
            Uptime: {health?.uptimeSeconds ?? 0}s • SSE Clients: {health?.sse?.activeConnections ?? 0}
          </p>
        </div>

        <div className="sg-card p-5">
          <div className="flex items-center gap-2 text-xs text-slate-400">
            <Database className="h-4 w-4 text-sky-400" /> Storage Engine
          </div>
          <div className="mt-2 text-xl font-bold text-white">SQLite WAL</div>
          <p className="mt-1 text-xs text-slate-400">
            Users: {health?.database?.users ?? '—'} • Devices: {health?.database?.devices ?? '—'} • Audit:{' '}
            {health?.database?.auditEntries ?? '—'}
          </p>
        </div>

        <div className="sg-card p-5">
          <div className="flex items-center gap-2 text-xs text-slate-400">
            <Cpu className="h-4 w-4 text-amber-400" /> Enforcement Engine
          </div>
          <div className="mt-2 text-xl font-bold text-white">shared-core v2</div>
          <p className="mt-1 text-xs text-slate-400">7-tier action ladder + composite risk scoring</p>
        </div>
      </div>

      <div className="sg-card p-6">
        <h2 className="mb-3 flex items-center gap-2 text-lg font-semibold text-white">
          <Layers className="h-5 w-5 text-sky-400" /> Monorepo Infrastructure Map
        </h2>
        <pre className="overflow-x-auto rounded-2xl border border-slate-800 bg-slate-950 p-4 font-mono text-xs leading-relaxed text-sky-200">{`screen-guardian-platform/
├── packages/shared-core/     # Zero-dep policy engine, risk scoring, challenges
├── services/backend-api/     # Node.js 24 REST + SSE API, SQLite WAL, SHA-256 audit chain
├── apps/web-dashboard/       # Modular React + Vite + Tailwind Command Center
├── apps/android-agent/       # Kotlin AccessibilityService (GLOBAL_ACTION_HOME) + Overlay + DeviceAdmin
├── apps/ios-agent/           # Swift FamilyControls + DeviceActivityMonitor + Shield UI
├── apps/desktop-blocker/     # Cross-platform companion daemon (--dry-run default)
├── infra/docker/ & k8s/      # Docker Compose, Nginx SSE proxy, Kubernetes manifests
├── docs/                     # ARCHITECTURE.md, openapi.yaml, SETUP_GUIDE.md
└── tests/                    # Automated policy engine & API integration suite`}</pre>
      </div>
    </div>
  );
}
