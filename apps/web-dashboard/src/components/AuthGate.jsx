import React, { useState } from 'react';
import { Shield, Lock, WifiOff } from 'lucide-react';
import { apiRequest, setStoredToken } from '../api/client.js';

export function AuthGate({ onAuthenticated, onUseOffline }) {
  const [mode, setMode] = useState('login');
  const [email, setEmail] = useState('demo@screenguardian.app');
  const [password, setPassword] = useState('Guardian#2026');
  const [displayName, setDisplayName] = useState('');
  const [error, setError] = useState('');
  const [loading, setLoading] = useState(false);

  async function handleSubmit(e) {
    e.preventDefault();
    setError('');
    setLoading(true);
    try {
      const endpoint = mode === 'login' ? '/auth/login' : '/auth/register';
      const data = await apiRequest(endpoint, {
        method: 'POST',
        body: mode === 'login' ? { email, password } : { email, password, displayName },
      });
      setStoredToken(data.token);
      onAuthenticated(data.token, data.user);
    } catch (err) {
      setError(
        err.message === 'Failed to fetch'
          ? 'Backend API not reachable at localhost:4000. Run "npm start" or click Offline Simulator.'
          : err.message
      );
    } finally {
      setLoading(false);
    }
  }

  return (
    <div className="flex min-h-screen items-center justify-center bg-[#060b14] p-4">
      <div className="sg-card w-full max-w-md p-8 shadow-2xl">
        <div className="mb-6 flex items-center gap-3">
          <div className="rounded-2xl bg-sky-500/20 p-3 text-sky-400">
            <Shield className="h-7 w-7" />
          </div>
          <div>
            <h1 className="text-xl font-bold text-white">ScreenGuardian Platform</h1>
            <p className="text-xs text-slate-400">v2.0 Real-Time Enforcement Infrastructure</p>
          </div>
        </div>

        <div className="mb-5 grid grid-cols-2 rounded-xl bg-slate-950 p-1">
          <button
            onClick={() => setMode('login')}
            className={`rounded-lg py-2 text-xs font-semibold ${mode === 'login' ? 'bg-slate-800 text-white' : 'text-slate-400'}`}
          >
            Sign In
          </button>
          <button
            onClick={() => setMode('register')}
            className={`rounded-lg py-2 text-xs font-semibold ${mode === 'register' ? 'bg-slate-800 text-white' : 'text-slate-400'}`}
          >
            Create Account
          </button>
        </div>

        <form onSubmit={handleSubmit} className="space-y-3">
          {mode === 'register' && (
            <input
              value={displayName}
              onChange={(e) => setDisplayName(e.target.value)}
              placeholder="Display Name"
              className="sg-input"
              required
            />
          )}
          <input
            type="email"
            value={email}
            onChange={(e) => setEmail(e.target.value)}
            placeholder="Email"
            className="sg-input"
            required
          />
          <input
            type="password"
            value={password}
            onChange={(e) => setPassword(e.target.value)}
            placeholder="Password (8+ chars)"
            className="sg-input"
            required
          />
          {error && <p className="rounded-xl bg-rose-500/10 p-2.5 text-xs text-rose-300">{error}</p>}
          <button type="submit" disabled={loading} className="sg-btn-primary w-full py-2.5">
            <Lock className="h-4 w-4" />
            {loading ? 'Connecting...' : mode === 'login' ? 'Enter Command Center' : 'Create & Initialize'}
          </button>
        </form>

        <div className="mt-4 text-center">
          <p className="text-[11px] text-slate-500">
            Demo pre-filled: demo@screenguardian.app / Guardian#2026
          </p>
          <button onClick={onUseOffline} className="sg-btn-ghost mt-3 w-full text-xs">
            <WifiOff className="h-3.5 w-3.5" />
            Continue in Offline Policy Simulator Mode
          </button>
        </div>
      </div>
    </div>
  );
}
