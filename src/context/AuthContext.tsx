import React, { createContext, useContext, useState, useCallback, useEffect, useRef } from 'react';
import type { User } from '../types/resume';
import { STORAGE_KEYS } from '../config/api.config';
import { tokenManager, http, SESSION_EXPIRED_EVENT } from '../services/http-client';
import { getUserProfile } from '../services/api';
import { clearSignedInUserStorage } from '../services/userSessionStorage';
import { resetCredits } from '../services/creditStore';
import { getStoredBuilderUserId } from '../services/builderDraftStorage';
import { savePendingDraftsBeforeLogout } from '../services/draftSaveOnLogout';

interface AuthState {
  user: User | null;
  accessToken: string | null;
  refreshToken: string | null;
  isAuthenticated: boolean;
  isLoading: boolean;
}

interface LogoutOptions {
  /** Skip saving local CV changes first (used after the account has been deleted). */
  skipDraftSave?: boolean;
}

interface AuthContextValue extends AuthState {
  isSessionExpired: boolean;
  login: (accessToken: string, refreshToken: string, user?: User) => void;
  /** Resolves false when the user chooses to stay signed in because changes could not be saved. */
  logout: (options?: LogoutOptions) => Promise<boolean>;
  fetchProfile: (token?: string) => Promise<void>;
}

const AuthContext = createContext<AuthContextValue | null>(null);

export function AuthProvider({ children }: { children: React.ReactNode }) {
  const sessionGeneration = useRef(0);
  const [isSessionExpired, setIsSessionExpired] = useState(false);
  const [state, setState] = useState<AuthState>(() => {
    // Restore session from localStorage if present
    const accessToken = localStorage.getItem(STORAGE_KEYS.ACCESS_TOKEN);
    const refreshToken = localStorage.getItem(STORAGE_KEYS.REFRESH_TOKEN);
    const userRaw = localStorage.getItem(STORAGE_KEYS.USER);

    // Validate user data - skip if it's the string "undefined" or null
    if (accessToken && refreshToken && userRaw && userRaw !== 'undefined' && userRaw !== 'null') {
      try {
        const user = JSON.parse(userRaw);
        if (user && typeof user === 'object' && user.id) {
          return {
            accessToken,
            refreshToken,
            user,
            isAuthenticated: true,
            isLoading: false,
          };
        }
      } catch {
        // ignore corrupt storage
        console.error('Failed to parse user from storage');
      }
    }

    // Clear invalid tokens
    tokenManager.clearTokens();
    localStorage.removeItem(STORAGE_KEYS.USER);

    return {
      accessToken: null,
      refreshToken: null,
      user: null,
      isAuthenticated: false,
      isLoading: false,
    };
  });

  const login = useCallback((accessToken: string, refreshToken: string, user?: User) => {
    // Store tokens even if user is missing - we'll fetch it separately
    if (accessToken && refreshToken) {
      setIsSessionExpired(false);
      sessionGeneration.current += 1;
      console.log('[AuthContext] Storing tokens:');
      console.log('  - accessToken:', accessToken.substring(0, 50) + '...');
      console.log('  - refreshToken:', refreshToken.substring(0, 50) + '...');
      if (user) {
        console.log('  - user:', user.email);
      } else {
        console.warn('  - user: not provided by API, will fetch separately');
      }

      localStorage.setItem(STORAGE_KEYS.ACCESS_TOKEN, accessToken);
      localStorage.setItem(STORAGE_KEYS.REFRESH_TOKEN, refreshToken);
      if (user) {
        localStorage.setItem(STORAGE_KEYS.USER, JSON.stringify(user));
      }

      console.log('[AuthContext] ✓ Tokens stored in localStorage');
      console.log('  - rym_access_token:', localStorage.getItem(STORAGE_KEYS.ACCESS_TOKEN)?.substring(0, 50) + '...');

      setState({
        accessToken,
        refreshToken,
        user: user || null,
        isAuthenticated: true,
        isLoading: false,
      });
    } else {
      console.error('[AuthContext] ✗ Missing required tokens for login:', {
        hasToken: !!accessToken,
        hasRefresh: !!refreshToken,
      });
    }
  }, []);

  useEffect(() => {
    const handleSessionExpired = () => setIsSessionExpired(true);
    window.addEventListener(SESSION_EXPIRED_EVENT, handleSessionExpired);
    return () => window.removeEventListener(SESSION_EXPIRED_EVENT, handleSessionExpired);
  }, []);

  const fetchProfile = useCallback(async (token?: string) => {
    const generation = sessionGeneration.current;
    // Use provided token or fall back to state token
    const tokenToUse = token || state.accessToken;
    console.log('[AuthContext] fetchProfile called, token:', tokenToUse ? '✓' : '✗');

    if (!tokenToUse) {
      console.warn('[AuthContext] No token available, skipping profile fetch');
      return;
    }

    console.log('[AuthContext] → Calling getUserProfile()...');
    setState((prev) => ({ ...prev, isLoading: true }));
    try {
      const profile = await getUserProfile();
      if (generation !== sessionGeneration.current) return;
      console.log('[AuthContext] ✓ Profile received:', profile?.email);

      if (profile) {
        // Update both state and localStorage
        setState((prev) => ({
          ...prev,
          user: profile,
          isLoading: false,
        }));
        // Ensure we store valid JSON
        localStorage.setItem(STORAGE_KEYS.USER, JSON.stringify(profile));
        console.log('[AuthContext] ✓ Stored in localStorage');
      }
    } catch (error) {
      if (generation !== sessionGeneration.current) return;
      console.error('[AuthContext] ✗ Profile fetch failed:', error instanceof Error ? error.message : error);
      setState((prev) => ({ ...prev, isLoading: false }));
    }
  }, [state.accessToken]);

  const currentUserId = state.user?.id;

  /** Clears this browser's signed-in data and state. Makes no network call. */
  const endLocalSession = useCallback(() => {
    sessionGeneration.current += 1;
    setIsSessionExpired(false);
    tokenManager.clearTokens();
    clearSignedInUserStorage();
    resetCredits();
    setState({
      accessToken: null,
      refreshToken: null,
      user: null,
      isAuthenticated: false,
      isLoading: false,
    });
  }, []);

  // Storage events fire in the other open tabs when this tab removes the access token,
  // so a logout (or a session that ends) signs out every tab.
  useEffect(() => {
    const handleStorage = (event: StorageEvent) => {
      if (event.key === STORAGE_KEYS.ACCESS_TOKEN && event.newValue === null) {
        endLocalSession();
      }
    };
    window.addEventListener('storage', handleStorage);
    return () => window.removeEventListener('storage', handleStorage);
  }, [endLocalSession]);

  const logout = useCallback(async (options: LogoutOptions = {}): Promise<boolean> => {
    // Save local CV changes to the server first. While the access token is still valid,
    // the save can refresh it if needed.
    const draftOwner = currentUserId ?? getStoredBuilderUserId();
    if (draftOwner && !options.skipDraftSave) {
      const result = await savePendingDraftsBeforeLogout(draftOwner);
      if (result.failed > 0) {
        const countLabel = result.failed === 1 ? '1 CV change' : `${result.failed} CV changes`;
        const discard = window.confirm(
          `We could not save ${countLabel} to your account. Press OK to log out and discard them, or Cancel to stay signed in and try again.`
        );
        if (!discard) return false;
      }
    }

    // Start the request while the current access token is still available, then
    // clear the browser session synchronously instead of waiting on the network.
    const logoutRequest = currentUserId
      ? http.delete(`/user/logout/${currentUserId}`)
      : null;

    endLocalSession();

    if (logoutRequest) {
      try {
        await logoutRequest;
      } catch (error) {
        // The local logout is already complete even if the backend is unavailable.
        console.error('Logout API call failed:', error);
      }
    }
    return true;
  }, [currentUserId, endLocalSession]);

  return (
    <AuthContext.Provider value={{ ...state, isSessionExpired, login, logout, fetchProfile }}>
      {children}
    </AuthContext.Provider>
  );
}

// The provider and hook intentionally share one public authentication module.
// eslint-disable-next-line react-refresh/only-export-components
export function useAuth() {
  const ctx = useContext(AuthContext);
  if (!ctx) throw new Error('useAuth must be used inside AuthProvider');
  return ctx;
}
