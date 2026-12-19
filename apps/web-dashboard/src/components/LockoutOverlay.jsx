import React, { useEffect, useState } from 'react';
import { ShieldAlert, Calculator, Brain, Wind, KeyRound, Siren, UserCheck } from 'lucide-react';
import { apiRequest } from '../api/client.js';

export function LockoutOverlay({
  lockout,
  onUnlocked,
  onRequestGuardian,
  toast,
  isOffline,
}) {
  const [challengeType, setChallengeType] = useState('math');
  const [challenge, setChallenge] = useState(null);
  const [answer, setAnswer] = useState('');
  const [breathLeft, setBreathLeft] = useState(0);
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState('');
  const [guardianReason, setGuardianReason] = useState('');

  async function loadChallenge(type) {
    setError('');
    setAnswer('');
    setChallengeType(type);
    if (isOffline) {
      setChallenge({
        challengeId: 'offline-local',
        type,
        prompt: type === 'math' ? 'Solve: (17 × 12) + 46 = ?' : 'Type: I choose my goals.',
        display: type === 'math' ? '(17 × 12) + 46' : 'I choose my goals.',
        localAnswer: type === 'math' ? '250' : 'I choose my goals.',
        durationSeconds: 20,
      });
      if (type === 'breathing') setBreathLeft(20);
      return;
    }
    try {
      const data = await apiRequest('/lockouts/challenge', {
        method: 'POST',
        body: { type },
      });
      setChallenge(data);
      if (data.type === 'breathing') setBreathLeft(data.durationSeconds || 30);
    } catch (err) {
      setError(err.message);
    }
  }

  useEffect(() => {
    if (lockout) loadChallenge('math');
  }, [lockout?.id]);

  useEffect(() => {
    if (challenge?.type !== 'breathing' || breathLeft <= 0) return undefined;
    const t = setTimeout(() => setBreathLeft((s) => s - 1), 1000);
    return () => clearTimeout(t);
  }, [challenge?.type, breathLeft]);

  if (!lockout) return null;

  async function handleUnlock() {
    setError('');
    setLoading(true);
    try {
      if (isOffline) {
        if (challenge?.type === 'breathing' && breathLeft > 0) {
          throw new Error('Wait for the breathing reset to finish.');
        }
        if (challenge?.type !== 'breathing' && answer.trim() !== challenge?.localAnswer) {
          throw new Error('Incorrect answer.');
        }
        onUnlocked({ method: challengeType, snoozeUntilMs: Date.now() + 5 * 60_000 });
        return;
      }
      const res = await apiRequest('/lockouts/unlock', {
        method: 'POST',
        body: {
          challengeId: challenge?.challengeId,
          answer: challenge?.type === 'breathing' ? 'BREATH_COMPLETE' : answer,
          snoozeMinutes: 5,
        },
      });
      toast?.('Temporary 5m unlock pass granted.');
      onUnlocked(res);
    } catch (err) {
      setError(err.message);
    } finally {
      setLoading(false);
    }
  }

  async function handleSos() {
    setError('');
    setLoading(true);
    try {
      const res = await apiRequest('/lockouts/unlock', {
        method: 'POST',
        body: { useEmergencySos: true },
      });
      toast?.('Emergency SOS pass used. Guardian alerted.');
      onUnlocked(res);
    } catch (err) {
      setError(err.message);
    } finally {
      setLoading(false);
    }
  }

  async function handleGuardianAsk() {
    if (!guardianReason.trim()) return setError('Explain briefly why you need an extension.');
    setLoading(true);
    try {
      await onRequestGuardian(guardianReason.trim());
      setGuardianReason('');
      toast?.('Unlock request sent to Accountability Guardian.');
    } catch (err) {
      setError(err.message);
    } finally {
      setLoading(false);
    }
  }

  const tabs = [
    { id: 'math', label: 'Math', icon: Calculator },
    { id: 'phrase', label: 'Pledge', icon: Brain },
    { id: 'sequence', label: 'Reverse', icon: KeyRound },
    { id: 'breathing', label: 'Breathe', icon: Wind },
  ];

  return (
    <div className="fixed inset-0 z-50 flex items-center justify-center bg-slate-950/95 p-4 backdrop-blur-md">
      <div className="w-full max-w-2xl rounded-3xl border border-rose-500/40 bg-slate-900 p-6 shadow-2xl shadow-rose-950/50 sm:p-8">
        <div className="flex items-start gap-4">
          <div className="rounded-2xl bg-rose-500/20 p-3 text-rose-400">
            <ShieldAlert className="h-8 w-8" />
          </div>
          <div className="flex-1">
            <div className="text-xs font-semibold uppercase tracking-widest text-rose-400">
              {lockout.action || 'STRICT_LOCKOUT'} • Risk {lockout.riskScore ?? 96}/100
            </div>
            <h2 className="mt-1 text-2xl font-bold text-white">App Closed to Protect Your Focus</h2>
            <p className="mt-1 text-sm text-slate-300">{lockout.reason}</p>
          </div>
        </div>

        <div className="mt-6 flex flex-wrap gap-2">
          {tabs.map((t) => {
            const Icon = t.icon;
            const active = challengeType === t.id;
            return (
              <button
                key={t.id}
                onClick={() => loadChallenge(t.id)}
                className={`sg-btn ${active ? 'bg-sky-500 text-slate-950' : 'bg-slate-800 text-slate-300 hover:bg-slate-700'}`}
              >
                <Icon className="h-4 w-4" />
                {t.label}
              </button>
            );
          })}
        </div>

        <div className="mt-4 rounded-2xl border border-slate-700/80 bg-slate-950/80 p-5">
          <p className="text-xs text-slate-400">{challenge?.prompt}</p>
          <div className="mt-2 select-all text-center font-mono text-xl font-bold text-sky-300">
            {challenge?.type === 'breathing' ? `${breathLeft}s Remaining` : challenge?.display}
          </div>
          {challenge?.hint && (
            <p className="mt-1 text-center text-xs text-slate-500">{challenge.hint}</p>
          )}

          {challenge?.type !== 'breathing' ? (
            <input
              value={answer}
              onChange={(e) => setAnswer(e.target.value)}
              placeholder="Enter exact answer..."
              className="sg-input mt-4 font-mono"
            />
          ) : (
            <div className="mt-4 h-2 overflow-hidden rounded-full bg-slate-800">
              <div
                className="h-full bg-emerald-400 transition-all duration-1000"
                style={{
                  width: `${100 - (breathLeft / Math.max(1, challenge.durationSeconds || 30)) * 100}%`,
                }}
              />
            </div>
          )}

          {error && <p className="mt-3 text-sm text-rose-400">{error}</p>}

          <div className="mt-4 flex flex-wrap items-center justify-between gap-3">
            <button onClick={handleUnlock} disabled={loading} className="sg-btn-primary">
              Verify & Grant 5m Pass
            </button>
            {!isOffline && (
              <button onClick={handleSos} disabled={loading} className="sg-btn-danger">
                <Siren className="h-4 w-4" />
                Use Emergency SOS Pass
              </button>
            )}
          </div>
        </div>

        {!isOffline && (
          <div className="mt-5 border-t border-slate-800 pt-4">
            <div className="mb-2 flex items-center gap-2 text-xs font-medium text-slate-400">
              <UserCheck className="h-4 w-4 text-emerald-400" />
              Request Accountability Guardian Approval
            </div>
            <div className="flex gap-2">
              <input
                value={guardianReason}
                onChange={(e) => setGuardianReason(e.target.value)}
                placeholder="Reason for 15m extension..."
                className="sg-input"
              />
              <button onClick={handleGuardianAsk} disabled={loading} className="sg-btn-ghost shrink-0">
                Send Request
              </button>
            </div>
          </div>
        )}
      </div>
    </div>
  );
}
