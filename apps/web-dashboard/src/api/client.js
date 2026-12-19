const TOKEN_KEY = 'sg_platform_token_v2';
export const API_BASE =
  (typeof import.meta !== 'undefined' && import.meta.env?.VITE_API_URL) ||
  'http://localhost:4000/api/v1';

export function getStoredToken() {
  try {
    return localStorage.getItem(TOKEN_KEY);
  } catch {
    return null;
  }
}

export function setStoredToken(token) {
  try {
    if (token) localStorage.setItem(TOKEN_KEY, token);
    else localStorage.removeItem(TOKEN_KEY);
  } catch {
    // ignore storage quota failures
  }
}

export async function apiRequest(path, { method = 'GET', body, token } = {}) {
  const activeToken = token ?? getStoredToken();
  const headers = { 'Content-Type': 'application/json' };
  if (activeToken) headers.Authorization = `Bearer ${activeToken}`;

  const res = await fetch(`${API_BASE}${path}`, {
    method,
    headers,
    body: body !== undefined ? JSON.stringify(body) : undefined,
  });

  const contentType = res.headers.get('content-type') || '';
  const data = contentType.includes('application/json') ? await res.json() : await res.text();

  if (!res.ok) {
    const err = new Error(data?.error || `HTTP ${res.status}`);
    err.status = res.status;
    err.data = data;
    throw err;
  }
  return data;
}

export function subscribeEventStream(token, onEvent, onStatus) {
  if (!token || typeof EventSource === 'undefined') return () => {};
  const url = `${API_BASE}/events/stream?token=${encodeURIComponent(token)}`;
  const es = new EventSource(url);

  es.addEventListener('connected', () => onStatus?.('connected'));
  es.onerror = () => onStatus?.('reconnecting');

  const eventNames = [
    'telemetry.ingested',
    'telemetry.reset',
    'enforcement.lockout',
    'enforcement.unlocked',
    'enforcement.command',
    'policy.updated',
    'policy.pending_downgrade',
    'app.updated',
    'schedule.updated',
    'device.paired',
    'device.stale',
    'focus.started',
    'focus.completed',
    'guardian.request_created',
    'guardian.request_decided',
  ];

  for (const name of eventNames) {
    es.addEventListener(name, (evt) => {
      try {
        const parsed = JSON.parse(evt.data);
        onEvent?.(name, parsed.payload, parsed.timestamp);
      } catch {
        // ignore malformed chunk
      }
    });
  }

  return () => es.close();
}
