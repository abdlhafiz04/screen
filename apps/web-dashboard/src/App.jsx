import React, { useCallback, useEffect, useState } from 'react';
import {
  Shield,
  LayoutDashboard,
  AppWindow,
  Sliders,
  Timer,
  Users,
  BarChart3,
  Smartphone,
  Server,
  LogOut,
  Wifi,
  WifiOff,
} from 'lucide-react';
import {
  DEFAULT_APPS,
  DEFAULT_POLICY,
  DEFAULT_SCHEDULES,
  FOCUS_PROFILES,
  evaluateEnforcement,
} from '../../../packages/shared-core/src/index.js';
import {
  apiRequest,
  getStoredToken,
  setStoredToken,
  subscribeEventStream,
} from './api/client.js';
import { AuthGate } from './components/AuthGate.jsx';
import { LockoutOverlay } from './components/LockoutOverlay.jsx';
import { DashboardPage } from './pages/DashboardPage.jsx';
import { AppsPage } from './pages/AppsPage.jsx';
import { PoliciesPage } from './pages/PoliciesPage.jsx';
import { FocusPage } from './pages/FocusPage.jsx';
import { GuardiansPage } from './pages/GuardiansPage.jsx';
import { AnalyticsPage } from './pages/AnalyticsPage.jsx';
import { DevicesPage } from './pages/DevicesPage.jsx';
import { InfraPage } from './pages/InfraPage.jsx';

const NAV = [
  { id: 'dashboard', label: 'Monitor', icon: LayoutDashboard },
  { id: 'apps', label: 'Apps & Quotas', icon: AppWindow },
  { id: 'policies', label: 'Policies & Schedules', icon: Sliders },
  { id: 'focus', label: 'Focus Modes', icon: Timer },
  { id: 'guardians', label: 'Guardians', icon: Users },
  { id: 'analytics', label: 'Analytics & Audit', icon: BarChart3 },
  { id: 'devices', label: 'Devices', icon: Smartphone },
  { id: 'infra', label: 'Infrastructure', icon: Server },
];

function createOfflineInitialState() {
  const apps = DEFAULT_APPS.map((a) => ({ ...a }));
  const totalDailySeconds = apps.reduce((s, a) => s + (a.isWhitelisted ? 0 : a.usedSeconds), 0);
  const counters = {
    totalDailySeconds,
    currentSessionSeconds: 1320,
    pickupsToday: 37,
    lockoutCountToday: 1,
    snoozeUntilMs: 0,
  };
  return {
    user: { displayName: 'Offline Simulator', streakDays: 7, xpPoints: 1280 },
    policy: { ...DEFAULT_POLICY },
    counters,
    apps,
    schedules: DEFAULT_SCHEDULES.map((s) => ({ ...s })),
    devices: [
      {
        id: 'sim-android',
        name: 'Simulated Android 15',
        platform: 'android',
        osVersion: 'Android 15',
        agentVersion: '2.0.0',
        status: 'ONLINE',
        accessibilityEnabled: true,
        deviceAdminEnabled: true,
        overlayEnabled: true,
      },
    ],
    focusProfiles: FOCUS_PROFILES,
    activeFocus: null,
    activeLockout: null,
    pendingPolicyChanges: [],
    guardians: [],
    guardianRequests: [],
    webhooks: [],
    auditLogs: [],
    analytics: {
      weekly: [
        { dateKey: '1', day: 'Mon', hours: 4.5, goalHours: 3 },
        { dateKey: '2', day: 'Tue', hours: 3.4, goalHours: 3 },
        { dateKey: '3', day: 'Wed', hours: 2.6, goalHours: 3 },
        { dateKey: '4', day: 'Thu', hours: 3.9, goalHours: 3 },
        { dateKey: '5', day: 'Fri', hours: 2.8, goalHours: 3 },
        { dateKey: '6', day: 'Sat', hours: 4.8, goalHours: 3 },
        { dateKey: '7', day: 'Sun', hours: 2.4, goalHours: 3 },
      ],
      heatmap24h: Array.from({ length: 24 }, (_, hour) => ({ hour, minutes: hour >= 19 ? 24 : 8 })),
      kpis: { avgDailyHours: 3.5, goalMetDays: 3, totalDays: 7, totalLockouts: 9, level: 5, xpPoints: 1280 },
    },
    evaluation: evaluateEnforcement({
      policy: DEFAULT_POLICY,
      apps,
      schedules: DEFAULT_SCHEDULES,
      activeApp: apps[0],
      totalDailySeconds,
      currentSessionSeconds: counters.currentSessionSeconds,
      pickupsToday: counters.pickupsToday,
    }),
  };
}

export default function App() {
  const [token, setToken] = useState(() => getStoredToken());
  const [isOffline, setIsOffline] = useState(false);
  const [tab, setTab] = useState('dashboard');
  const [state, setState] = useState(null);
  const [sseStatus, setSseStatus] = useState('disconnected');
  const [liveEvents, setLiveEvents] = useState([]);
  const [toastMsg, setToastMsg] = useState('');

  const showToast = useCallback((msg) => {
    setToastMsg(msg);
    setTimeout(() => setToastMsg((prev) => (prev === msg ? '' : prev)), 3500);
  }, []);

  const pushEvent = useCallback((name, summary) => {
    setLiveEvents((prev) => [
      { name, summary, time: new Date().toLocaleTimeString() },
      ...prev.slice(0, 29),
    ]);
  }, []);

  const refreshOverview = useCallback(async () => {
    if (!token || isOffline) return;
    try {
      const data = await apiRequest('/dashboard/overview', { token });
      setState(data);
    } catch (err) {
      if (err.status === 401) {
        setStoredToken(null);
        setToken(null);
      }
    }
  }, [token, isOffline]);

  useEffect(() => {
    if (token && !isOffline) refreshOverview();
  }, [token, isOffline, refreshOverview]);

  useEffect(() => {
    if (!token || isOffline) return undefined;
    return subscribeEventStream(
      token,
      (name, payload) => {
        pushEvent(
          name,
          payload?.decision?.reasons?.[0] ||
            payload?.activeLockout?.reason ||
            payload?.command?.reason ||
            JSON.stringify(payload).slice(0, 90)
        );
        refreshOverview();
      },
      setSseStatus
    );
  }, [token, isOffline, pushEvent, refreshOverview]);

  if (!token && !isOffline) {
    return (
      <AuthGate
        onAuthenticated={(newToken) => {
          setIsOffline(false);
          setToken(newToken);
        }}
        onUseOffline={() => {
          setIsOffline(true);
          setState(createOfflineInitialState());
        }}
      />
    );
  }

  if (!state) {
    return (
      <div className="flex min-h-screen items-center justify-center bg-[#060b14] text-sm text-slate-400">
        Loading ScreenGuardian Command Center...
      </div>
    );
  }

  async function handleSimulateEvent(payload) {
    if (isOffline) {
      const apps = state.apps.map((a) =>
        a.id === payload.appId ? { ...a, usedSeconds: a.usedSeconds + (payload.secondsDelta || 0) } : a
      );
      const target = apps.find((a) => a.id === payload.appId);
      const nextDaily =
        state.counters.totalDailySeconds + (target?.isWhitelisted ? 0 : payload.secondsDelta || 0);
      const nextSession = state.counters.currentSessionSeconds + (payload.secondsDelta || 0);
      const nextPickups = state.counters.pickupsToday + (payload.pickupsDelta || 0);
      const evaluation = evaluateEnforcement({
        policy: state.policy,
        apps,
        schedules: state.schedules,
        activeApp: target || null,
        packageName: payload.packageName,
        totalDailySeconds: nextDaily,
        currentSessionSeconds: nextSession,
        pickupsToday: nextPickups,
        scrollEventsPerMin: payload.scrollEventsPerMin || 0,
        snoozeUntilTimestamp: state.counters.snoozeUntilMs,
      });
      pushEvent(evaluation.action, evaluation.reasons[0]);
      setState({
        ...state,
        apps,
        counters: { ...state.counters, totalDailySeconds: nextDaily, currentSessionSeconds: nextSession, pickupsToday: nextPickups },
        evaluation,
        activeLockout: evaluation.shouldCloseApp
          ? { id: `lck-${Date.now()}`, action: evaluation.action, reason: evaluation.reasons[0], riskScore: evaluation.riskScore }
          : state.activeLockout,
      });
      return;
    }

    const res = await apiRequest('/telemetry/event', { method: 'POST', body: payload });
    if (res.decision?.shouldCloseApp) {
      showToast(`Force-closed app (${res.decision.action})!`);
    } else {
      showToast(`Evaluated: ${res.decision?.action} (risk ${res.decision?.riskScore})`);
    }
    await refreshOverview();
  }

  async function handleTriggerLockout() {
    if (isOffline) {
      setState({
        ...state,
        activeLockout: {
          id: `lck-${Date.now()}`,
          action: 'STRICT_LOCKOUT',
          reason: 'Manual lockout activated from Command Center.',
          riskScore: 100,
        },
      });
      return;
    }
    await apiRequest('/lockouts/trigger', { method: 'POST', body: {} });
    await refreshOverview();
  }

  async function handleResetDay() {
    if (isOffline) {
      setState(createOfflineInitialState());
      showToast('Simulator reset.');
      return;
    }
    await apiRequest('/telemetry/reset-day', { method: 'POST' });
    showToast('Daily counters reset.');
    await refreshOverview();
  }

  return (
    <div className="flex min-h-screen bg-[#060b14] text-slate-100">
      {/* Sidebar */}
      <aside className="hidden w-64 shrink-0 flex-col border-r border-slate-800/80 bg-slate-950/70 p-4 lg:flex">
        <div className="mb-6 flex items-center gap-3 px-2">
          <div className="rounded-xl bg-sky-500/20 p-2 text-sky-400">
            <Shield className="h-5 w-5" />
          </div>
          <div>
            <div className="text-sm font-bold text-white">ScreenGuardian</div>
            <div className="text-[11px] text-slate-500">Platform v2.0</div>
          </div>
        </div>
        <nav className="flex-1 space-y-1">
          {NAV.map((item) => {
            const Icon = item.icon;
            const active = tab === item.id;
            return (
              <button
                key={item.id}
                onClick={() => setTab(item.id)}
                className={`flex w-full items-center gap-3 rounded-xl px-3 py-2.5 text-sm font-medium transition ${
                  active ? 'bg-sky-500/15 text-sky-300' : 'text-slate-400 hover:bg-slate-900 hover:text-slate-200'
                }`}
              >
                <Icon className="h-4 w-4" />
                {item.label}
              </button>
            );
          })}
        </nav>
        <button
          onClick={() => {
            setStoredToken(null);
            setToken(null);
            setIsOffline(false);
            setState(null);
          }}
          className="sg-btn-ghost mt-4 justify-start text-xs"
        >
          <LogOut className="h-4 w-4" />
          Sign Out
        </button>
      </aside>

      {/* Main Content */}
      <div className="flex min-w-0 flex-1 flex-col">
        <header className="flex flex-wrap items-center justify-between gap-3 border-b border-slate-800/80 bg-slate-950/50 px-6 py-4">
          <div>
            <h1 className="text-lg font-bold text-white">{NAV.find((n) => n.id === tab)?.label}</h1>
            <p className="text-xs text-slate-400">{state.user?.displayName || state.user?.email}</p>
          </div>
          <div className="flex items-center gap-2">
            {isOffline ? (
              <span className="inline-flex items-center gap-1.5 rounded-full border border-amber-500/40 bg-amber-500/10 px-3 py-1 text-xs text-amber-300">
                <WifiOff className="h-3.5 w-3.5" /> Offline Simulator
              </span>
            ) : (
              <span className="inline-flex items-center gap-1.5 rounded-full border border-emerald-500/40 bg-emerald-500/10 px-3 py-1 text-xs text-emerald-300">
                <Wifi className="h-3.5 w-3.5" /> {sseStatus === 'connected' ? 'Live SSE Connected' : 'API Connected'}
              </span>
            )}
          </div>
        </header>

        {/* Mobile Nav */}
        <div className="flex gap-1 overflow-x-auto border-b border-slate-800 px-4 py-2 lg:hidden">
          {NAV.map((item) => (
            <button
              key={item.id}
              onClick={() => setTab(item.id)}
              className={`shrink-0 rounded-lg px-3 py-1.5 text-xs font-medium ${tab === item.id ? 'bg-sky-500 text-slate-950' : 'bg-slate-900 text-slate-400'}`}
            >
              {item.label}
            </button>
          ))}
        </div>

        <main className="mx-auto w-full max-w-7xl flex-1 p-6">
          {tab === 'dashboard' && (
            <DashboardPage
              state={state}
              liveEvents={liveEvents}
              onSimulateEvent={handleSimulateEvent}
              onTriggerLockout={handleTriggerLockout}
              onResetDay={handleResetDay}
            />
          )}
          {tab === 'apps' && (
            <AppsPage
              apps={state.apps}
              onAddApp={async (body) => {
                if (isOffline) return showToast('Connect backend API to persist new apps.');
                await apiRequest('/apps', { method: 'POST', body });
                showToast('App rule added.');
                refreshOverview();
              }}
              onToggleApp={async (id, patch) => {
                if (isOffline) {
                  setState({ ...state, apps: state.apps.map((a) => (a.id === id ? { ...a, ...patch } : a)) });
                  return;
                }
                await apiRequest(`/apps/${id}`, { method: 'PATCH', body: patch });
                refreshOverview();
              }}
              onDeleteApp={async (id) => {
                if (isOffline) return;
                await apiRequest(`/apps/${id}`, { method: 'DELETE' });
                showToast('App rule removed.');
                refreshOverview();
              }}
            />
          )}
          {tab === 'policies' && (
            <PoliciesPage
              policy={state.policy}
              schedules={state.schedules}
              pendingChanges={state.pendingPolicyChanges}
              onSavePolicy={async (nextPolicy) => {
                if (isOffline) {
                  setState({ ...state, policy: nextPolicy });
                  showToast('Policy updated locally.');
                  return;
                }
                const res = await apiRequest('/policies', { method: 'PUT', body: nextPolicy });
                showToast(res.queued ? res.message : 'Global policy saved!');
                refreshOverview();
              }}
              onCancelPending={async (id) => {
                await apiRequest(`/policies/pending/${id}/cancel`, { method: 'POST' });
                showToast('Pending downgrade cancelled.');
                refreshOverview();
              }}
              onToggleSchedule={async (id, enabled) => {
                if (isOffline) return;
                await apiRequest(`/schedules/${id}`, { method: 'PATCH', body: { enabled } });
                refreshOverview();
              }}
              onAddSchedule={async (body) => {
                if (isOffline) return;
                await apiRequest('/schedules', { method: 'POST', body });
                showToast('Schedule created.');
                refreshOverview();
              }}
            />
          )}
          {tab === 'focus' && (
            <FocusPage
              activeFocus={state.activeFocus}
              profiles={state.focusProfiles}
              onStartFocus={async (profile) => {
                if (isOffline) return showToast('Start backend API to run persistent focus sessions.');
                await apiRequest('/focus/sessions/start', { method: 'POST', body: { profileId: profile.id } });
                showToast(`Focus Mode "${profile.name}" started!`);
                refreshOverview();
              }}
              onFinishFocus={async (id, cancelled) => {
                await apiRequest(`/focus/sessions/${id}/complete`, { method: 'POST', body: { cancelled } });
                showToast(cancelled ? 'Focus session aborted.' : 'Focus complete! XP awarded.');
                refreshOverview();
              }}
            />
          )}
          {tab === 'guardians' && (
            <GuardiansPage
              guardians={state.guardians}
              requests={state.guardianRequests}
              webhooks={state.webhooks}
              onAddGuardian={async (body) => {
                if (isOffline) return showToast('Connect backend API to manage guardians.');
                await apiRequest('/guardians', { method: 'POST', body });
                showToast('Guardian added.');
                refreshOverview();
              }}
              onDecideRequest={async (id, approve) => {
                await apiRequest(`/guardians/requests/${id}/decide`, { method: 'POST', body: { approve } });
                showToast(approve ? 'Request approved!' : 'Request denied.');
                refreshOverview();
              }}
            />
          )}
          {tab === 'analytics' && (
            <AnalyticsPage analytics={state.analytics} auditLogs={state.auditLogs} isOffline={isOffline} />
          )}
          {tab === 'devices' && (
            <DevicesPage
              devices={state.devices}
              onGeneratePairingCode={async (label) => {
                if (isOffline) return { code: '482910', expiresAtMs: Date.now() + 600_000 };
                return apiRequest('/devices/pair/code', { method: 'POST', body: { label } });
              }}
              onSendCommand={async (deviceId, command) => {
                if (isOffline) return showToast(`Simulated command: ${command}`);
                await apiRequest(`/devices/${deviceId}/command`, { method: 'POST', body: { command } });
                showToast(`Sent ${command} via SSE.`);
              }}
            />
          )}
          {tab === 'infra' && <InfraPage isOffline={isOffline} />}
        </main>
      </div>

      {/* Lockout Friction Modal */}
      <LockoutOverlay
        lockout={state.activeLockout}
        isOffline={isOffline}
        toast={showToast}
        onUnlocked={(res) => {
          setState({
            ...state,
            activeLockout: null,
            counters: { ...state.counters, snoozeUntilMs: res.snoozeUntilMs || Date.now() + 300_000 },
          });
          if (!isOffline) refreshOverview();
        }}
        onRequestGuardian={async (reason) => {
          await apiRequest('/guardians/requests', {
            method: 'POST',
            body: { reason, requestedMinutes: 15, appId: state.activeLockout?.app_id || 'all' },
          });
          refreshOverview();
        }}
      />

      {/* Toast Notification */}
      {toastMsg && (
        <div className="fixed bottom-5 right-5 z-50 rounded-xl border border-sky-500/40 bg-slate-900 px-4 py-2.5 text-sm text-sky-200 shadow-xl">
          {toastMsg}
        </div>
      )}
    </div>
  );
}
