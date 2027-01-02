// One small client for the backend. Every page uses it, so token handling and errors live here.
const TOKEN_KEY = 'marketplace_token';

export const tokenStore = {
  get: () => localStorage.getItem(TOKEN_KEY),
  set: (t) => localStorage.setItem(TOKEN_KEY, t),
  clear: () => localStorage.removeItem(TOKEN_KEY),
};

// Fired when the server says the token is no longer good. The token is dropped here, and
// whoever holds the signed-in user in state listens for this: without it the page kept the
// name in the header and every request after the first 401 failed, until a reload.
export const SESSION_ENDED = 'marketplace:session-ended';

export class ApiError extends Error {
  constructor(status, code, message) { super(message); this.status = status; this.code = code; }
}

export async function api(path, { method = 'GET', body, auth = true, timeoutMs = 20000 } = {}) {
  const headers = { 'content-type': 'application/json' };
  const token = tokenStore.get();
  if (auth && token) headers.authorization = `Bearer ${token}`;
  let res;
  try {
    // A request that never answers left the page on "Placing order..." with the button disabled
    // and nothing to click: a browser will hold a request open for minutes. A timeout turns
    // that into the error the page already knows how to show.
    res = await fetch(`/api${path}`, { method, headers, body: body ? JSON.stringify(body) : undefined, signal: AbortSignal.timeout(timeoutMs) });
  } catch (e) {
    if (e && (e.name === 'TimeoutError' || e.name === 'AbortError')) {
      throw new ApiError(0, 'TIMEOUT', 'The server took too long to answer. Try again.');
    }
    throw new ApiError(0, 'NETWORK', 'Cannot reach the server. Is it running?');
  }
  if (res.status === 204) return null;
  let data = null;
  try { data = await res.json(); } catch { /* empty or not JSON */ }
  if (!res.ok) {
    if (res.status === 401) { tokenStore.clear(); window.dispatchEvent(new Event(SESSION_ENDED)); }
    const e = (data && data.error) || {};
    throw new ApiError(res.status, e.code || 'ERROR', e.message || `Request failed (${res.status})`);
  }
  return data;
}

// Turns { q: 'shirt', minPrice: '' } into "?q=shirt", skipping empty values.
export function queryString(params) {
  const p = new URLSearchParams();
  for (const [k, v] of Object.entries(params)) if (v !== '' && v != null) p.set(k, v);
  const s = p.toString();
  return s ? `?${s}` : '';
}

export const money = (n) => new Intl.NumberFormat('en-IN', { style: 'currency', currency: 'INR' }).format(n);
