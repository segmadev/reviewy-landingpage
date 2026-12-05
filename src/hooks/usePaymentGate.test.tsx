import { act, renderHook, waitFor } from '@testing-library/react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

const h = vi.hoisted(() => ({
  auth: { isAuthenticated: true, user: { id: 'u1' } } as { isAuthenticated: boolean; user: { id: string } | null },
  error: vi.fn(),
}));

vi.mock('../context/AuthContext', () => ({ useAuth: () => h.auth }));
vi.mock('../context/ToastContext', () => ({ useToast: () => ({ error: h.error }) }));

import { usePaymentGate } from './usePaymentGate';
import { resetCredits } from '../services/creditStore';

const AI_URL = '/resume/resumes/ai-suggestions';
const BALANCE_URL = '/internal/ai-credits/user-balance/u1/usage';

function balanceWith(fieldRemaining: Record<string, number>) {
  const fields = Object.entries(fieldRemaining).map(([fieldName, creditsRemaining]) => ({
    fieldName,
    creditsAllocated: 3,
    creditsRemaining,
    creditsUsed: 3 - creditsRemaining,
    creditCostPerUse: 1,
    usagePercentage: ((3 - creditsRemaining) / 3) * 100,
  }));
  const remaining = fields.reduce((sum, f) => sum + f.creditsRemaining, 0);
  return {
    userId: 'u1',
    overallUsagePercentage: 0,
    totalCreditsAllocated: 9,
    totalCreditsRemaining: remaining,
    totalCreditsUsed: 9 - remaining,
    fields,
  };
}

const json = (body: unknown, status = 200) =>
  new Response(JSON.stringify(body), { status, headers: { 'Content-Type': 'application/json' } });

const urlOf = (input: RequestInfo | URL) => (typeof input === 'string' ? input : input instanceof URL ? input.href : input.url);

/** Serves the balance for `field` and the AI endpoint from `aiResponses` in order. */
function serve(remaining: Record<string, number>, aiResponses: Array<() => Response>) {
  const ai = [...aiResponses];
  const fn = vi.fn((input: RequestInfo | URL) => {
    const url = urlOf(input);
    if (url.includes(BALANCE_URL)) return Promise.resolve(json(balanceWith(remaining)));
    if (url.endsWith(AI_URL)) {
      const next = ai.shift();
      return Promise.resolve(next ? next() : json({ message: 'unexpected' }, 500));
    }
    return Promise.resolve(json({}, 404));
  });
  vi.stubGlobal('fetch', fn);
  return fn;
}

const aiCalls = (fn: ReturnType<typeof serve>) => fn.mock.calls.filter(([i]) => urlOf(i).endsWith(AI_URL));
const aiRequest = () => fetch(AI_URL, { method: 'POST' }).then((r) => r.json());
const suggestions = () => json({ conversationId: 'c1', items: ['Did a thing'], fieldName: 'skills', reasoning: 'why' });

describe('usePaymentGate', () => {
  beforeEach(() => {
    resetCredits();
    h.auth = { isAuthenticated: true, user: { id: 'u1' } };
    h.error.mockClear();
  });

  afterEach(() => {
    vi.unstubAllGlobals();
  });

  it('runs the AI request once when the field has credits, and never opens the paywall', async () => {
    const fn = serve({ skills: 2 }, [suggestions]);
    const onSuccess = vi.fn();
    const { result } = renderHook(() => usePaymentGate());

    await act(async () => {
      await result.current.gateAIFeature('Skills', () => aiRequest(), 'skills', onSuccess);
    });

    expect(aiCalls(fn)).toHaveLength(1);
    expect(onSuccess).toHaveBeenCalledWith(expect.objectContaining({ items: ['Did a thing'] }));
    expect(result.current.showPaymentModal).toBe(false);
  });

  it('opens the paywall instead of calling AI when the field is out of credits', async () => {
    const fn = serve({ skills: 0, workExperience: 2 }, []);
    const { result } = renderHook(() => usePaymentGate());

    await act(async () => {
      await result.current.gateAIFeature('Skills', () => aiRequest(), 'skills');
    });

    expect(aiCalls(fn)).toHaveLength(0);
    expect(result.current.showPaymentModal).toBe(true);
    expect(result.current.hasPendingRequest).toBe(true);
  });

  it('checks the field the feature uses, not the account total', async () => {
    serve({ skills: 0, workExperience: 2 }, [suggestions]);
    const { result } = renderHook(() => usePaymentGate());

    await act(async () => {
      await result.current.gateAIFeature('Work', () => Promise.resolve('ok'), 'workExperience');
    });

    expect(result.current.showPaymentModal).toBe(false);
  });

  it('a backend code 50 opens the paywall with the request kept for one retry', async () => {
    serve({ skills: 2 }, []);
    const { HttpError } = await import('../services/http-client');
    const apiCall = vi
      .fn<() => Promise<string>>()
      .mockRejectedValueOnce(new HttpError(400, { code: '50', reason: 'Insufficient AI credits' }))
      .mockResolvedValue('ok');
    const onSuccess = vi.fn();
    const { result } = renderHook(() => usePaymentGate());

    // The balance looked fine, but the backend says no (code 50): paywall, no error toast.
    await act(async () => {
      await result.current.gateAIFeature('Skills', apiCall, 'skills', onSuccess);
    });
    expect(apiCall).toHaveBeenCalledTimes(1);
    expect(result.current.showPaymentModal).toBe(true);
    expect(result.current.hasPendingRequest).toBe(true);
    expect(h.error).not.toHaveBeenCalled();

    // Payment confirmed: the waiting request runs once, and a second confirmation does nothing.
    await act(async () => {
      await result.current.retryAfterPayment();
    });
    await act(async () => {
      await result.current.retryAfterPayment();
    });
    expect(apiCall).toHaveBeenCalledTimes(2);
    expect(onSuccess).toHaveBeenCalledWith('ok');
    expect(result.current.hasPendingRequest).toBe(false);
    expect(result.current.showPaymentModal).toBe(false);
  });

  it('closing the paywall cancels the waiting request, so nothing runs later', async () => {
    const apiCall = vi.fn(() => Promise.resolve('ok'));
    serve({ skills: 0 }, []);
    const { result } = renderHook(() => usePaymentGate());

    await act(async () => {
      await result.current.gateAIFeature('Skills', apiCall, 'skills');
    });
    act(() => result.current.closePaymentModal());
    await act(async () => {
      await result.current.retryAfterPayment();
    });

    expect(apiCall).not.toHaveBeenCalled();
    expect(result.current.showPaymentModal).toBe(false);
  });

  it('a failed balance check reports the problem and does not open the paywall', async () => {
    vi.stubGlobal('fetch', vi.fn(() => Promise.resolve(json({ message: 'boom' }, 500))));
    const apiCall = vi.fn(() => Promise.resolve('ok'));
    const { result } = renderHook(() => usePaymentGate());

    await act(async () => {
      await result.current.gateAIFeature('Skills', apiCall, 'skills');
    });

    expect(apiCall).not.toHaveBeenCalled();
    expect(result.current.showPaymentModal).toBe(false);
    expect(h.error).toHaveBeenCalledWith('We could not check your credits. Please try again.');
  });

  it('signed-out users see the paywall without any AI call', async () => {
    h.auth = { isAuthenticated: false, user: null };
    const fn = serve({ skills: 9 }, []);
    const apiCall = vi.fn(() => Promise.resolve('ok'));
    const { result } = renderHook(() => usePaymentGate());

    await act(async () => {
      await result.current.gateAIFeature('Skills', apiCall, 'skills');
    });

    expect(apiCall).not.toHaveBeenCalled();
    expect(fn).not.toHaveBeenCalled();
    expect(result.current.showPaymentModal).toBe(true);
  });

  it('an ordinary failure shows an error and never the paywall', async () => {
    serve({ skills: 2 }, []);
    const { result } = renderHook(() => usePaymentGate());
    const { HttpError } = await import('../services/http-client');

    await act(async () => {
      await result.current.gateAIFeature('Skills', () => Promise.reject(new HttpError(500, { message: 'Server broke' })), 'skills');
    });

    expect(result.current.showPaymentModal).toBe(false);
    await waitFor(() => expect(h.error).toHaveBeenCalledWith('Server broke'));
  });
});
