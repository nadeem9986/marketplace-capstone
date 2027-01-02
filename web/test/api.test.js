import { describe, it, expect, beforeEach, vi } from 'vitest';
import { api, queryString, money, tokenStore, ApiError } from '../src/api.js';

beforeEach(() => { localStorage.clear(); vi.restoreAllMocks(); });

describe('queryString', () => {
  it('skips empty values and encodes the rest', () => {
    expect(queryString({ q: 'blue shirt', minPrice: '', page: null })).toBe('?q=blue+shirt');
    expect(queryString({ q: '' })).toBe('');
  });
});

describe('money', () => {
  it('formats rupees', () => { expect(money(1500)).toContain('1,500'); });
});

describe('api', () => {
  it('sends the token and the JSON body', async () => {
    tokenStore.set('abc');
    const f = vi.fn().mockResolvedValue({ ok: true, status: 200, json: async () => ({ hi: 1 }) });
    vi.stubGlobal('fetch', f);
    const r = await api('/x', { method: 'POST', body: { a: 1 } });
    expect(r).toEqual({ hi: 1 });
    const [url, opts] = f.mock.calls[0];
    expect(url).toBe('/api/x');
    expect(opts.headers.authorization).toBe('Bearer abc');
    expect(opts.body).toBe('{"a":1}');
  });
  it('turns server errors into ApiError and clears the token on 401', async () => {
    tokenStore.set('abc');
    vi.stubGlobal('fetch', vi.fn().mockResolvedValue({ ok: false, status: 401, json: async () => ({ error: { code: 'UNAUTHORIZED', message: 'Login required' } }) }));
    await expect(api('/x')).rejects.toMatchObject({ status: 401, code: 'UNAUTHORIZED', message: 'Login required' });
    expect(tokenStore.get()).toBeNull();
  });
  it('gives up on a request that never answers instead of leaving the page waiting', async () => {
    // A server that takes the request and never replies: fetch itself has no timeout.
    vi.stubGlobal('fetch', vi.fn((url, opts) => new Promise((resolve, reject) => {
      if (opts && opts.signal) opts.signal.addEventListener('abort', () => reject(Object.assign(new Error('aborted'), { name: 'TimeoutError' })));
    })));
    const err = await api('/x', { timeoutMs: 30 }).catch((e) => e);
    expect(err).toBeInstanceOf(ApiError);
    expect(err.code).toBe('TIMEOUT');
  });

  it('explains network failures', async () => {
    vi.stubGlobal('fetch', vi.fn().mockRejectedValue(new Error('down')));
    const err = await api('/x').catch((e) => e);
    expect(err).toBeInstanceOf(ApiError);
    expect(err.code).toBe('NETWORK');
  });
  it('returns null on 204', async () => {
    vi.stubGlobal('fetch', vi.fn().mockResolvedValue({ ok: true, status: 204 }));
    expect(await api('/x', { method: 'DELETE' })).toBeNull();
  });
});
