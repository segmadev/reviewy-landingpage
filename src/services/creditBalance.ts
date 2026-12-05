import type { CreditBalance, CreditFieldUsage } from './api';
import { HttpError } from './http-client';

/** Backend code for "insufficient AI credits" (400 response body: { code: "50", reason: "..." }). */
export const INSUFFICIENT_CREDITS_CODE = '50';

/** A balance with nothing allocated. Used for users the backend has no credit record for yet. */
export function emptyCreditBalance(userId: string): CreditBalance {
  return {
    userId,
    overallUsagePercentage: 0,
    totalCreditsAllocated: 0,
    totalCreditsRemaining: 0,
    totalCreditsUsed: 0,
    fields: [],
  };
}

export function isInsufficientCreditsError(error: unknown): boolean {
  if (!(error instanceof HttpError)) return false;
  const data = error.data as { code?: unknown } | null;
  return data != null && String(data.code) === INSUFFICIENT_CREDITS_CODE;
}

/** The backend reason string for a credit error, e.g. "Insufficient AI credits for field …". */
export function creditErrorReason(error: unknown): string | null {
  if (!(error instanceof HttpError)) return null;
  const data = error.data as { reason?: unknown; message?: unknown } | null;
  if (typeof data?.reason === 'string') return data.reason;
  if (typeof data?.message === 'string') return data.message;
  return null;
}

export function findFieldCredits(balance: CreditBalance | null, fieldName: string): CreditFieldUsage | null {
  return balance?.fields.find((field) => field.fieldName === fieldName) ?? null;
}

/** Credits one use of a field costs. Defaults to 1 when the backend does not report a cost. */
export function creditCostFor(balance: CreditBalance | null, fieldName: string): number {
  const cost = findFieldCredits(balance, fieldName)?.creditCostPerUse;
  return typeof cost === 'number' && cost > 0 ? cost : 1;
}

/**
 * Whether one AI use of `fieldName` can run now. Uses the field's own remaining credits when the
 * backend reports them, and the account total otherwise.
 */
export function canUseField(balance: CreditBalance | null, fieldName: string): boolean {
  if (!balance) return false;
  const field = findFieldCredits(balance, fieldName);
  const remaining = field ? field.creditsRemaining : balance.totalCreditsRemaining;
  return remaining >= creditCostFor(balance, fieldName);
}

/** A user is subscribed once any credits have been allocated to the account by a purchase. */
export function hasSubscription(balance: CreditBalance | null): boolean {
  return (balance?.totalCreditsAllocated ?? 0) > 0;
}

/**
 * Local, immediate deduction after a successful AI call. The next server refresh replaces it
 * with the authoritative numbers.
 */
export function applyOptimisticUsage(balance: CreditBalance, fieldName: string, cost: number): CreditBalance {
  const clampedCost = Math.min(cost, balance.totalCreditsRemaining);
  if (clampedCost <= 0) return balance;

  const fields = balance.fields.map((field) => {
    if (field.fieldName !== fieldName) return field;
    const creditsUsed = field.creditsUsed + clampedCost;
    const creditsRemaining = Math.max(0, field.creditsRemaining - clampedCost);
    return {
      ...field,
      creditsUsed,
      creditsRemaining,
      usagePercentage: percentage(creditsUsed, field.creditsAllocated),
    };
  });

  const totalCreditsUsed = balance.totalCreditsUsed + clampedCost;
  const totalCreditsRemaining = Math.max(0, balance.totalCreditsRemaining - clampedCost);
  return {
    ...balance,
    fields,
    totalCreditsUsed,
    totalCreditsRemaining,
    overallUsagePercentage: percentage(totalCreditsUsed, balance.totalCreditsAllocated),
  };
}

/** Percentage rounded to two decimals, matching the backend's usagePercentage format. */
export function percentage(part: number, whole: number): number {
  if (!whole || whole <= 0) return 0;
  return Math.round((part / whole) * 10000) / 100;
}
