// A deliberately small Supabase client (auth + PostgREST over fetch).
// The official SDK is ~45 KB gzipped; this is ~2 KB and does all the POS needs.
import { load, save } from './local.js';

const URL_ = (import.meta.env.VITE_SUPABASE_URL || '').replace(/\/+$/, '');
const KEY = import.meta.env.VITE_SUPABASE_ANON_KEY || import.meta.env.VITE_SUPABASE_PUBLISHABLE_KEY || '';

export const configured = Boolean(URL_ && KEY);

export class ApiError extends Error {
  constructor(message, status = 0, code = '') {
    super(message);
    this.status = status;
    this.code = code;
  }
  get offline() {
    return this.status === 0;
  }
}

let session = load('dnd.session');
const listeners = new Set();

export const getSession = () => session;
export const onSession = (fn) => (listeners.add(fn), () => listeners.delete(fn));

function setSession(s) {
  session = s && s.access_token
    ? {
        access_token: s.access_token,
        refresh_token: s.refresh_token,
        expires_at: s.expires_at || Math.floor(Date.now() / 1000) + (s.expires_in || 3600),
        email: s.user?.email || session?.email || '',
      }
    : null;
  save('dnd.session', session);
  listeners.forEach((fn) => fn(session));
  return session;
}

async function call(url, init) {
  let res;
  try {
    res = await fetch(url, init);
  } catch {
    throw new ApiError('No internet connection', 0);
  }
  const text = await res.text();
  let body = null;
  try {
    body = text ? JSON.parse(text) : null;
  } catch {
    body = text;
  }
  if (!res.ok) {
    const msg = (body && (body.error_description || body.msg || body.message || body.error)) || res.statusText;
    throw new ApiError(String(msg), res.status, body?.code || body?.error_code || '');
  }
  return body;
}

const auth = (path, body, token) =>
  call(`${URL_}/auth/v1/${path}`, {
    method: 'POST',
    headers: {
      apikey: KEY,
      'Content-Type': 'application/json',
      ...(token ? { Authorization: `Bearer ${token}` } : {}),
    },
    body: JSON.stringify(body || {}),
  });

export async function signIn(email, password) {
  const s = await auth('token?grant_type=password', { email: email.trim(), password });
  return setSession(s);
}

export async function signOut() {
  const t = session?.access_token;
  setSession(null);
  if (t) auth('logout', {}, t).catch(() => {});
}

let refreshing = null;
async function refresh() {
  if (!refreshing) {
    refreshing = auth('token?grant_type=refresh_token', { refresh_token: session.refresh_token })
      .then(setSession)
      .catch((e) => {
        // Only a rejected refresh token signs you out; a dropped network never does.
        if (e.status >= 400 && e.status < 500 && e.status !== 429) setSession(null);
        throw e;
      })
      .finally(() => {
        refreshing = null;
      });
  }
  return refreshing;
}

async function accessToken() {
  if (!session) throw new ApiError('Signed out', 401);
  if (session.expires_at * 1000 - Date.now() < 60_000) await refresh();
  return session.access_token;
}

/**
 * PostgREST request. `path` is relative to /rest/v1/, e.g. "items?select=*".
 */
export async function rest(path, { method = 'GET', body, prefer, retry = true } = {}) {
  const token = await accessToken();
  try {
    return await call(`${URL_}/rest/v1/${path}`, {
      method,
      headers: {
        apikey: KEY,
        Authorization: `Bearer ${token}`,
        'Content-Type': 'application/json',
        ...(prefer ? { Prefer: prefer } : {}),
      },
      body: body === undefined ? undefined : JSON.stringify(body),
    });
  } catch (e) {
    if (retry && e.status === 401 && session) {
      await refresh();
      return rest(path, { method, body, prefer, retry: false });
    }
    throw e;
  }
}

export const rpc = (fn, args = {}) => rest(`rpc/${fn}`, { method: 'POST', body: args });

/** Friendly message for UI toasts. */
export function errorText(e) {
  if (!e) return 'Something went wrong';
  if (e.offline) return 'You are offline. Try again when connected.';
  if (e.status === 401) return 'Session expired. Please sign in again.';
  if (e.status === 403 || e.code === '42501') return 'You do not have permission to do that.';
  return e.message || 'Something went wrong';
}
