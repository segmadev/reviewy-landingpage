import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { httpClient, HttpError, SESSION_EXPIRED_EVENT, isRefreshableRequest, tokenManager } from '../http-client';
import { API_CONFIG, STORAGE_KEYS } from '../../config/api.config';

const json = (body: unknown, status = 200) =>
  new Response(JSON.stringify(body), { status, headers: { 'Content-Type': 'application/json' } });

const urlOf = (input: RequestInfo | URL) => (typeof input === 'string' ? input : input instanceof URL ? input.href : input.url);

function mockFetch(handler: (url: string, init: RequestInit) => Response | Promise<Response>) {
  const fn = vi.fn((input: RequestInfo | URL, init?: RequestInit) => Promise.resolve(handler(urlOf(input), init ?? {})));
  vi.stubGlobal('fetch', fn);
  return fn;
}

const callsTo = (fn: ReturnType<typeof mockFetch>, suffix: string) =>
  fn.mock.calls.filter(([input]) => urlOf(input).endsWith(suffix));

describe('token refresh on 401', () => {
  beforeEach(() => {
    localStorage.clear();
    localStorage.setItem(STORAGE_KEYS.ACCESS_TOKEN, 'old-access');
    localStorage.setItem(STORAGE_KEYS.REFRESH_TOKEN, 'refresh-1');
  });

  afterEach(() => {
    vi.unstubAllGlobals();
  });

  it('refreshes once and retries the original request with the new token', async () => {
    const fetchMock = mockFetch((url, init) => {
      if (url.endsWith('/user/refresh-token')) return json({ accessToken: 'new-access', refreshToken: 'refresh-2' });
      const auth = (init.headers as Record<string, string>).Authorization;
      return auth === 'Bearer new-access' ? json({ ok: true }) : json({ message: 'expired' }, 401);
    });

    const result = await httpClient('/resume/resumes/user');

    expect(result).toEqual({ ok: true });
    expect(callsTo(fetchMock, '/user/refresh-token')).toHaveLength(1);
    expect(localStorage.getItem(STORAGE_KEYS.ACCESS_TOKEN)).toBe('new-access');
    expect(localStorage.getItem(STORAGE_KEYS.REFRESH_TOKEN)).toBe('refresh-2');
  });

  it('only redirects to login when the refresh itself is rejected', async () => {
    const expired = vi.fn();
    window.addEventListener(SESSION_EXPIRED_EVENT, expired);
    mockFetch((url) => (url.endsWith('/user/refresh-token') ? json({ message: 'refresh expired' }, 401) : json({}, 401)));

    await expect(httpClient('/resume/resumes/user')).rejects.toMatchObject({ status: 401 });

    expect(expired).toHaveBeenCalledTimes(1);
    expect(localStorage.getItem(STORAGE_KEYS.ACCESS_TOKEN)).toBeNull();
    expect(localStorage.getItem(STORAGE_KEYS.REFRESH_TOKEN)).toBeNull();
    window.removeEventListener(SESSION_EXPIRED_EVENT, expired);
  });

  it('keeps the session when the refresh fails because of the network', async () => {
    const expired = vi.fn();
    window.addEventListener(SESSION_EXPIRED_EVENT, expired);
    mockFetch((url) => {
      if (url.endsWith('/user/refresh-token')) throw new TypeError('Failed to fetch');
      return json({}, 401);
    });

    const error = await httpClient('/resume/resumes/user').catch((e: unknown) => e);

    expect(error).toBeInstanceOf(HttpError);
    expect((error as HttpError).status).toBe(0);
    expect(expired).not.toHaveBeenCalled();
    expect(localStorage.getItem(STORAGE_KEYS.REFRESH_TOKEN)).toBe('refresh-1');
    window.removeEventListener(SESSION_EXPIRED_EVENT, expired);
  });

  it('shares one refresh between concurrent 401s', async () => {
    const fetchMock = mockFetch((url, init) => {
      if (url.endsWith('/user/refresh-token')) return json({ accessToken: 'new-access', refreshToken: 'refresh-2' });
      return (init.headers as Record<string, string>).Authorization === 'Bearer new-access'
        ? json({ ok: true })
        : json({}, 401);
    });

    await Promise.all([httpClient('/resume/resumes/a'), httpClient('/resume/resumes/b'), httpClient('/resume/resumes/c')]);

    expect(callsTo(fetchMock, '/user/refresh-token')).toHaveLength(1);
  });

  it('does not refresh for login, so wrong passwords never end a session', async () => {
    const fetchMock = mockFetch(() => json({ message: 'Invalid email or password' }, 401));

    await expect(httpClient('/user/login', { method: 'POST', body: { email: 'a', password: 'b' } })).rejects.toMatchObject({ status: 401 });

    expect(callsTo(fetchMock, '/user/refresh-token')).toHaveLength(0);
    expect(localStorage.getItem(STORAGE_KEYS.REFRESH_TOKEN)).toBe('refresh-1');
  });

  it('refreshes when only a refresh token is stored', async () => {
    localStorage.removeItem(STORAGE_KEYS.ACCESS_TOKEN);
    const fetchMock = mockFetch((url, init) => {
      if (url.endsWith('/user/refresh-token')) return json({ accessToken: 'new-access', refreshToken: 'refresh-2' });
      return (init.headers as Record<string, string>).Authorization === 'Bearer new-access' ? json({ ok: 1 }) : json({}, 401);
    });

    await expect(httpClient('/resume/resumes/user')).resolves.toEqual({ ok: 1 });
    expect(callsTo(fetchMock, '/user/refresh-token')).toHaveLength(1);
  });

  it('exposes the refresh endpoint through the gateway', () => {
    expect(API_CONFIG.GATEWAY_URL).toBeTruthy();
    expect(tokenManager.getRefreshToken()).toBe('refresh-1');
  });

  it('classifies which endpoints may refresh', () => {
    expect(isRefreshableRequest('/resume/resumes/user')).toBe(true);
    expect(isRefreshableRequest('/user/profile')).toBe(true);
    expect(isRefreshableRequest('/user/login')).toBe(false);
    expect(isRefreshableRequest('/user/signup/verify')).toBe(false);
    expect(isRefreshableRequest('/user/refresh-token')).toBe(false);
  });
});

describe('blocked 401 (no CORS header) looks like a network error', () => {
  beforeEach(() => {
    localStorage.clear();
    localStorage.setItem(STORAGE_KEYS.ACCESS_TOKEN, 'old-access');
    localStorage.setItem(STORAGE_KEYS.REFRESH_TOKEN, 'refresh-1');
  });

  afterEach(() => {
    vi.unstubAllGlobals();
  });

  /** Mimics the browser: a 401 without CORS headers rejects the fetch with a TypeError. */
  function mockBlockedFetch(
    handler: (url: string, init: RequestInit) => Response | Promise<Response> | 'blocked',
  ) {
    const fn = vi.fn((input: RequestInfo | URL, init?: RequestInit) => {
      const result = handler(urlOf(input), init ?? {});
      if (result === 'blocked') return Promise.reject(new TypeError('Failed to fetch'));
      return Promise.resolve(result);
    });
    vi.stubGlobal('fetch', fn);
    return fn;
  }

  it('refreshes and retries when the stale token is blocked, instead of reporting a network error', async () => {
    const fetchMock = mockBlockedFetch((url, init) => {
      if (url.endsWith('/user/refresh-token')) return json({ accessToken: 'new-access', refreshToken: 'refresh-2' });
      const auth = (init.headers as Record<string, string>).Authorization;
      return auth === 'Bearer new-access' ? json({ balance: 5 }) : 'blocked';
    });

    const result = await httpClient('/internal/ai-credits/user-balance/u1/usage');

    expect(result).toEqual({ balance: 5 });
    expect(callsTo(fetchMock, '/user/refresh-token')).toHaveLength(1);
    expect(localStorage.getItem(STORAGE_KEYS.ACCESS_TOKEN)).toBe('new-access');
  });

  it('ends the session when the refresh is rejected after a blocked request', async () => {
    const expired = vi.fn();
    window.addEventListener(SESSION_EXPIRED_EVENT, expired);
    mockBlockedFetch((url) => (url.endsWith('/user/refresh-token') ? json({ message: 'refresh expired' }, 401) : 'blocked'));

    await expect(httpClient('/internal/ai-credits/user-balance/u1/usage')).rejects.toMatchObject({ status: 401 });

    expect(expired).toHaveBeenCalledTimes(1);
    expect(localStorage.getItem(STORAGE_KEYS.ACCESS_TOKEN)).toBeNull();
    window.removeEventListener(SESSION_EXPIRED_EVENT, expired);
  });

  it('still reports a network error and keeps the session when the user is genuinely offline', async () => {
    mockBlockedFetch(() => 'blocked');

    await expect(httpClient('/internal/ai-credits/user-balance/u1/usage')).rejects.toMatchObject({
      status: 0,
      message: 'Network error. Please check your connection.',
    });

    expect(localStorage.getItem(STORAGE_KEYS.ACCESS_TOKEN)).toBe('old-access');
    expect(localStorage.getItem(STORAGE_KEYS.REFRESH_TOKEN)).toBe('refresh-1');
  });

  it('does not refresh for unauthenticated requests that fail with a TypeError', async () => {
    localStorage.clear();
    const fetchMock = mockBlockedFetch(() => 'blocked');

    await expect(httpClient('/product/active')).rejects.toMatchObject({ status: 0 });

    expect(callsTo(fetchMock, '/user/refresh-token')).toHaveLength(0);
  });
});
