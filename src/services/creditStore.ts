/**
 * Shared, app-wide credit balance. Every surface (sidebar, account page, paywall, download gate)
 * reads the same snapshot, so a purchase or an AI use updates all of them at once.
 */
import type { CreditBalance } from './api';
import { getUserCreditBalance } from './api';
import { applyOptimisticUsage } from './creditBalance';

export interface CreditSnapshot {
  userId: string | null;
  balance: CreditBalance | null;
  loading: boolean;
  error: string | null;
}

const EMPTY: CreditSnapshot = { userId: null, balance: null, loading: false, error: null };

let snapshot: CreditSnapshot = EMPTY;
const listeners = new Set<() => void>();
const inFlight = new Map<string, Promise<CreditBalance>>();

function setSnapshot(next: CreditSnapshot) {
  snapshot = next;
  listeners.forEach((listener) => listener());
}

export function getCreditSnapshot(): CreditSnapshot {
  return snapshot;
}

export function subscribeCredits(listener: () => void): () => void {
  listeners.add(listener);
  return () => {
    listeners.delete(listener);
  };
}

/** Fetches the balance from the server and publishes it. Concurrent calls share one request. */
export function refreshCredits(userId: string): Promise<CreditBalance> {
  const pending = inFlight.get(userId);
  if (pending) return pending;

  setSnapshot({
    userId,
    balance: snapshot.userId === userId ? snapshot.balance : null,
    loading: true,
    error: null,
  });

  const request = getUserCreditBalance(userId)
    .then((balance) => {
      // Ignore responses that arrive after a logout or an account switch.
      if (snapshot.userId === userId) {
        setSnapshot({ userId, balance, loading: false, error: null });
      }
      return balance;
    })
    .catch((error: unknown) => {
      const message = error instanceof Error ? error.message : 'Failed to load credit balance.';
      if (snapshot.userId === userId) {
        setSnapshot({ ...snapshot, loading: false, error: message });
      }
      throw error;
    })
    .finally(() => {
      inFlight.delete(userId);
    });

  inFlight.set(userId, request);
  return request;
}

/** Reflects a successful AI use immediately. The caller should refresh from the server afterwards. */
export function recordCreditUsage(userId: string, fieldName: string, cost: number): void {
  if (snapshot.userId !== userId || !snapshot.balance) return;
  setSnapshot({ ...snapshot, balance: applyOptimisticUsage(snapshot.balance, fieldName, cost) });
}

/** Clears the shared balance, for example on logout. */
export function resetCredits(): void {
  inFlight.clear();
  setSnapshot(EMPTY);
}
