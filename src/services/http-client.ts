import { API_CONFIG, STORAGE_KEYS } from '../config/api.config';

// Custom error class
export class HttpError extends Error {
  status: number;
  data: unknown;

  constructor(status: number, data: unknown, message?: string) {
    super(message || `HTTP Error ${status}`);
    this.name = 'HttpError';
    this.status = status;
    this.data = data;
  }
}

// Type definitions
export interface RequestConfig {
  method?: 'GET' | 'POST' | 'PUT' | 'PATCH' | 'DELETE';
  headers?: Record<string, string>;
  body?: unknown;
  signal?: AbortSignal;
}

interface TokenResponse {
  accessToken: string;
  refreshToken?: string;
  user?: unknown;
}

export const SESSION_EXPIRED_EVENT = 'reviewyme:session-expired';

function notifySessionExpired(): void {
  window.dispatchEvent(new Event(SESSION_EXPIRED_EVENT));
}

// Token management
const getStoredToken = (type: 'access' | 'refresh'): string | null => {
  const key = type === 'access' ? STORAGE_KEYS.ACCESS_TOKEN : STORAGE_KEYS.REFRESH_TOKEN;
  return localStorage.getItem(key);
};

const setStoredToken = (type: 'access' | 'refresh', token: string): void => {
  const key = type === 'access' ? STORAGE_KEYS.ACCESS_TOKEN : STORAGE_KEYS.REFRESH_TOKEN;
  localStorage.setItem(key, token);
};

let authStorageGeneration = 0;

const clearTokens = (): void => {
  authStorageGeneration += 1;
  try {
    localStorage.removeItem(STORAGE_KEYS.ACCESS_TOKEN);
    localStorage.removeItem(STORAGE_KEYS.REFRESH_TOKEN);
    localStorage.removeItem(STORAGE_KEYS.USER);
  } catch (error) {
    console.error('Failed to clear authentication storage:', error);
  }
};

const NON_REFRESHABLE_PREFIXES = [
  '/user/login',
  '/user/signup',
  '/user/refresh-token',
  '/user/password-reset',
];

/** Whether a 401 on this endpoint should trigger a token refresh. */
export function isRefreshableRequest(endpoint: string): boolean {
  return !NON_REFRESHABLE_PREFIXES.some((prefix) => endpoint.startsWith(prefix));
}

function hasSessionTokens(): boolean {
  return Boolean(getStoredToken('access') || getStoredToken('refresh'));
}

// Global token refresh flag to prevent multiple refresh attempts
let isRefreshing = false;
let refreshSubscribers: Array<(refreshed: boolean) => void> = [];

const subscribeToRefresh = (callback: (refreshed: boolean) => void) => {
  refreshSubscribers.push(callback);
};

const notifyRefreshSubscribers = (refreshed: boolean) => {
  refreshSubscribers.forEach((cb) => cb(refreshed));
  refreshSubscribers = [];
};

// Refresh access token
async function refreshAccessToken(): Promise<boolean> {
  if (isRefreshing) {
    return new Promise((resolve) => {
      subscribeToRefresh(resolve);
    });
  }

  isRefreshing = true;
  const generationAtStart = authStorageGeneration;
  let refreshed = false;

  try {
    const refreshToken = getStoredToken('refresh');
    if (!refreshToken) {
      clearTokens();
      notifySessionExpired();
      return false;
    }

    const response = await fetch(`${API_CONFIG.GATEWAY_URL}/user/refresh-token`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ refreshToken }),
    });

    if (response.ok) {
      const data = (await response.json()) as TokenResponse;

      // Logout invalidates the generation immediately. Never allow a refresh
      // that started for the previous user to recreate their stored session.
      if (generationAtStart !== authStorageGeneration) {
        return false;
      }

      setStoredToken('access', data.accessToken);
      if (data.refreshToken) {
        setStoredToken('refresh', data.refreshToken);
      }
      refreshed = true;
      return true;
    }

    clearTokens();
    notifySessionExpired();
    return false;
  } catch (error) {
    // A network failure says nothing about the session itself. Keep the stored tokens so the
    // next request can refresh again; only a refresh the server rejects ends the session.
    console.error('Token refresh failed (network):', error);
    return false;
  } finally {
    isRefreshing = false;
    notifyRefreshSubscribers(refreshed);
  }
}

// Main HTTP client
export async function httpClient(
  endpoint: string,
  config: RequestConfig = {}
): Promise<unknown> {
  const { method = 'GET', headers = {}, body, signal } = config;
  const url = `${API_CONFIG.GATEWAY_URL}${endpoint}`;
  const authGenerationAtRequestStart = authStorageGeneration;
  const isMultipart = typeof FormData !== 'undefined' && body instanceof FormData;

  // Let the browser generate the multipart boundary for FormData requests.
  const finalHeaders: Record<string, string> = {
    ...(isMultipart ? {} : { 'Content-Type': 'application/json' }),
    ...headers,
  };

  // Inject auth token
  const accessToken = getStoredToken('access');
  if (accessToken) {
    finalHeaders.Authorization = `Bearer ${accessToken}`;
    console.log(`[HTTP] Adding auth header for ${method} ${endpoint}`);
  } else {
    console.warn(`[HTTP] ⚠ No access token for ${method} ${endpoint}`);
  }

  // Prepare options
  const fetchOptions: RequestInit = {
    method,
    headers: finalHeaders,
    signal,
  };

  if (body) {
    fetchOptions.body = isMultipart ? body : JSON.stringify(body);
  }

  try {
    console.log(`[HTTP] ${method} request to: ${url}`);
    let response: Response;
    try {
      response = await fetch(url, fetchOptions);
    } catch (fetchError) {
      // The gateway's 401 can lack CORS headers. The browser then hides the status and rejects
      // the fetch with a TypeError, so a stale token looks like a network failure. For an
      // authenticated request, try one refresh and retry before reporting a network error.
      const sentToken = Boolean(finalHeaders.Authorization);
      if (!(fetchError instanceof TypeError) || !sentToken || !isRefreshableRequest(endpoint) || !hasSessionTokens()) {
        throw fetchError;
      }
      if (authGenerationAtRequestStart !== authStorageGeneration) {
        throw new HttpError(401, null, 'Unauthorized');
      }
      const refreshedAfterBlock = await refreshAccessToken();
      if (!refreshedAfterBlock) {
        if (hasSessionTokens()) throw fetchError;
        throw new HttpError(401, null, 'Session expired. Please login again.');
      }
      finalHeaders.Authorization = `Bearer ${getStoredToken('access')}`;
      response = await fetch(url, { ...fetchOptions, headers: finalHeaders });
    }

    // Handle 401 - token expired, refresh once and retry. Auth endpoints answer 401 for wrong
    // credentials, so they never trigger a refresh.
    if (response.status === 401 && isRefreshableRequest(endpoint) && hasSessionTokens()) {
      // An explicit logout may finish while this request is still in flight.
      // Do not turn that expected 401 into a session-expired prompt.
      if (authGenerationAtRequestStart !== authStorageGeneration) {
        throw new HttpError(401, null, 'Unauthorized');
      }

      const refreshed = await refreshAccessToken();
      if (refreshed) {
        // Retry request with new token
        const newToken = getStoredToken('access');
        finalHeaders.Authorization = `Bearer ${newToken}`;
        response = await fetch(url, { ...fetchOptions, headers: finalHeaders });
      } else {
        // A rejected refresh already cleared credentials and emitted the one global prompt.
        // A network failure keeps the tokens, so report it as a connection problem instead.
        console.warn('[HTTP] Token refresh failed');
        if (hasSessionTokens()) {
          throw new HttpError(0, null, 'Network error. Please check your connection.');
        }
        throw new HttpError(401, null, 'Session expired. Please login again.');
      }
    }

    let data;
    try {
      data = await response.json();
    } catch (parseErr) {
      console.error(`[HTTP] Failed to parse JSON response from ${endpoint}:`, parseErr);
      data = null;
    }

    if (!response.ok) {
      const errorMsg = data?.message || `HTTP Error ${response.status}`;
      console.error(`[HTTP] ${method} ${endpoint} → ${response.status}:`, errorMsg);
      console.error(`[HTTP] Full URL was: ${url}`);
      console.error(`[HTTP] Response data:`, data);
      throw new HttpError(response.status, data, errorMsg);
    }

    console.log(`[HTTP] ${method} ${endpoint} → ${response.status}`);
    return data;
  } catch (error) {
    // Handle network errors
    if (error instanceof HttpError) {
      throw error;
    }

    if (error instanceof TypeError) {
      console.error(`[HTTP] Network error on ${method} ${endpoint}:`, error);
      throw new HttpError(0, null, 'Network error. Please check your connection.');
    }

    console.error(`[HTTP] Unknown error on ${method} ${endpoint}:`, error);
    throw new HttpError(500, null, String(error));
  }
}

// Convenience methods
export const http = {
  get: (endpoint: string, config?: RequestConfig) =>
    httpClient(endpoint, { ...config, method: 'GET' }),

  post: (endpoint: string, body?: unknown, config?: RequestConfig) =>
    httpClient(endpoint, { ...config, method: 'POST', body }),

  put: (endpoint: string, body?: unknown, config?: RequestConfig) =>
    httpClient(endpoint, { ...config, method: 'PUT', body }),

  patch: (endpoint: string, body?: unknown, config?: RequestConfig) =>
    httpClient(endpoint, { ...config, method: 'PATCH', body }),

  delete: (endpoint: string, config?: RequestConfig) =>
    httpClient(endpoint, { ...config, method: 'DELETE' }),
};

// Token getters for external use
export const tokenManager = {
  getAccessToken: () => getStoredToken('access'),
  getRefreshToken: () => getStoredToken('refresh'),
  setAccessToken: (token: string) => setStoredToken('access', token),
  setRefreshToken: (token: string) => setStoredToken('refresh', token),
  clearTokens,
};
