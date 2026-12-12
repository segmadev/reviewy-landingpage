import { useCallback, useEffect, useSyncExternalStore } from 'react';
import { useAuth } from '../context/AuthContext';
import { getCreditSnapshot, refreshCredits, subscribeCredits } from '../services/creditStore';
import type { CreditBalance } from '../services/api';

/**
 * The signed-in user's live credit balance. Every component reads the same store, so a purchase or
 * an AI use is reflected everywhere without a page reload.
 */
export function useCredits() {
  const { isAuthenticated, user } = useAuth();
  const userId = isAuthenticated ? user?.id ?? null : null;
  const snapshot = useSyncExternalStore(subscribeCredits, getCreditSnapshot, getCreditSnapshot);

  const refresh = useCallback(async (): Promise<CreditBalance | null> => {
    if (!userId) return null;
    try {
      return await refreshCredits(userId);
    } catch {
      return null;
    }
  }, [userId]);

  useEffect(() => {
    void refresh();
  }, [refresh]);

  const current = userId && snapshot.userId === userId ? snapshot : null;
  return {
    balance: current?.balance ?? null,
    loading: current?.loading ?? Boolean(userId),
    error: current?.error ?? null,
    refresh,
  };
}
