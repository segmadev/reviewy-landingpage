import { describe, expect, it } from 'vitest';
import {
  applyOptimisticUsage,
  canUseField,
  creditCostFor,
  hasSubscription,
  isInsufficientCreditsError,
  percentage,
} from '../creditBalance';
import { HttpError } from '../http-client';
import type { CreditBalance } from '../api';

const balance: CreditBalance = {
  userId: 'u1',
  overallUsagePercentage: 22.22,
  totalCreditsAllocated: 9,
  totalCreditsRemaining: 7,
  totalCreditsUsed: 2,
  fields: [
    { fieldName: 'professionalSummary', creditsAllocated: 3, creditsRemaining: 3, creditsUsed: 0, creditCostPerUse: 1, usagePercentage: 0 },
    { fieldName: 'skills', creditsAllocated: 3, creditsRemaining: 3, creditsUsed: 0, creditCostPerUse: 1, usagePercentage: 0 },
    { fieldName: 'workExperience', creditsAllocated: 3, creditsRemaining: 1, creditsUsed: 2, creditCostPerUse: 1, usagePercentage: 66.67 },
  ],
};

describe('canUseField', () => {
  it('uses the field balance, not the account total', () => {
    expect(canUseField(balance, 'workExperience')).toBe(true);
    expect(canUseField({ ...balance, fields: balance.fields.map(f => f.fieldName === 'workExperience' ? { ...f, creditsRemaining: 0 } : f) }, 'workExperience')).toBe(false);
  });

  it('falls back to the account total for an unknown field', () => {
    expect(canUseField(balance, 'certifications')).toBe(true);
    expect(canUseField({ ...balance, totalCreditsRemaining: 0 }, 'certifications')).toBe(false);
  });

  it('denies when there is no balance yet', () => {
    expect(canUseField(null, 'skills')).toBe(false);
  });

  it('respects the per-use cost', () => {
    const expensive = { ...balance, fields: balance.fields.map(f => ({ ...f, creditCostPerUse: 2 })) };
    expect(creditCostFor(expensive, 'skills')).toBe(2);
    expect(canUseField({ ...expensive, fields: expensive.fields.map(f => ({ ...f, creditsRemaining: 1 })) }, 'skills')).toBe(false);
  });
});

describe('subscription and usage', () => {
  it('treats any allocated credit as a subscription', () => {
    expect(hasSubscription(balance)).toBe(true);
    expect(hasSubscription({ ...balance, totalCreditsAllocated: 0 })).toBe(false);
    expect(hasSubscription(null)).toBe(false);
  });

  it('deducts one field use immediately and keeps totals consistent', () => {
    const next = applyOptimisticUsage(balance, 'skills', 1);
    expect(next.totalCreditsRemaining).toBe(6);
    expect(next.totalCreditsUsed).toBe(3);
    const skills = next.fields.find(f => f.fieldName === 'skills')!;
    expect(skills).toMatchObject({ creditsRemaining: 2, creditsUsed: 1, usagePercentage: 33.33 });
    expect(balance.totalCreditsRemaining).toBe(7); // input unchanged
  });

  it('never deducts below zero', () => {
    const next = applyOptimisticUsage({ ...balance, totalCreditsRemaining: 0 }, 'skills', 1);
    expect(next).toEqual({ ...balance, totalCreditsRemaining: 0 });
  });

  it('rounds percentages to two decimals and handles zero allocation', () => {
    expect(percentage(2, 9)).toBe(22.22);
    expect(percentage(1, 0)).toBe(0);
  });
});

describe('insufficient credit detection', () => {
  it('recognises the backend code 50 in an HttpError body', () => {
    expect(isInsufficientCreditsError(new HttpError(400, { code: '50', reason: 'x' }))).toBe(true);
    expect(isInsufficientCreditsError(new HttpError(400, { code: 50 }))).toBe(true);
  });

  it('ignores other errors', () => {
    expect(isInsufficientCreditsError(new HttpError(400, { code: '40' }))).toBe(false);
    expect(isInsufficientCreditsError(new Error('code 50'))).toBe(false);
    expect(isInsufficientCreditsError(null)).toBe(false);
  });
});
