/**
 * Payment gate for AI features.
 *
 * Flow:
 *  1. A user click runs the gate. Nothing runs automatically.
 *  2. Signed-out users, or users without enough credits for this field, see the paywall.
 *     The request is kept so it can run once after a confirmed payment.
 *  3. Otherwise the AI request runs. On success the shared balance is updated at once.
 *  4. A credit error from the backend (code "50") opens the paywall, never a generic error.
 */

import { useCallback, useRef, useState } from 'react';
import { useAuth } from '../context/AuthContext';
import { useToast } from '../context/ToastContext';
import {
  canUseField,
  creditCostFor,
  creditErrorReason,
  isInsufficientCreditsError,
} from '../services/creditBalance';
import { getCreditSnapshot, recordCreditUsage, refreshCredits } from '../services/creditStore';
import { HttpError } from '../services/http-client';

interface PendingRequest {
  featureName: string;
  fieldName: string;
  apiCall: () => Promise<unknown>;
  onSuccess?: (result: never) => void;
}

interface PaymentGateState {
  showPaymentModal: boolean;
  aiFeatureName: string;
  requiredCredits: number;
}

const CLOSED: PaymentGateState = { showPaymentModal: false, aiFeatureName: '', requiredCredits: 1 };

function errorMessage(error: unknown, fallback: string): string {
  if (error instanceof HttpError) return creditErrorReason(error) ?? error.message ?? fallback;
  if (error instanceof Error && error.message) return error.message;
  return fallback;
}

/**
 * Gates one AI feature. `fieldName` is the backend field whose credits are charged
 * (for example "workExperience", "skills", "professionalSummary").
 */
export const usePaymentGate = () => {
  const { isAuthenticated, user } = useAuth();
  const { error: showError } = useToast();

  const [state, setState] = useState<PaymentGateState>(CLOSED);
  const [hasPendingRequest, setHasPendingRequest] = useState(false);
  const pendingRef = useRef<PendingRequest | null>(null);
  const busyRef = useRef(false);

  const openPaywall = useCallback((request: PendingRequest, requiredCredits: number) => {
    pendingRef.current = request;
    setHasPendingRequest(true);
    setState({ showPaymentModal: true, aiFeatureName: request.featureName, requiredCredits });
  }, []);

  /** Runs the request, records the usage on success and handles a credit error from the backend. */
  const execute = useCallback(
    async (request: PendingRequest, userId: string) => {
      const cost = creditCostFor(getCreditSnapshot().balance, request.fieldName);
      try {
        const result = await request.apiCall();
        (request.onSuccess as ((value: unknown) => void) | undefined)?.(result);
        recordCreditUsage(userId, request.fieldName, cost);
        void refreshCredits(userId).catch(() => undefined);
        return result;
      } catch (error) {
        if (isInsufficientCreditsError(error)) {
          openPaywall(request, cost);
          return null;
        }
        showError(errorMessage(error, 'Failed to get AI suggestions. Please try again.'));
        return null;
      }
    },
    [openPaywall, showError]
  );

  const gateAIFeature = useCallback(
    async <T,>(
      featureName: string,
      apiCall: () => Promise<T>,
      fieldName: string,
      onSuccess?: (result: T) => void
    ): Promise<T | null> => {
      if (busyRef.current) return null;
      busyRef.current = true;

      const request: PendingRequest = {
        featureName,
        fieldName,
        apiCall: apiCall as () => Promise<unknown>,
        onSuccess: onSuccess as PendingRequest['onSuccess'],
      };

      try {
        if (!isAuthenticated || !user?.id) {
          openPaywall(request, creditCostFor(null, fieldName));
          return null;
        }

        // Always check the server first, so a stale balance never opens the paywall for a paid user.
        let balance;
        try {
          balance = await refreshCredits(user.id);
        } catch {
          showError('We could not check your credits. Please try again.');
          return null;
        }

        if (!canUseField(balance, fieldName)) {
          openPaywall(request, creditCostFor(balance, fieldName));
          return null;
        }

        return (await execute(request, user.id)) as T | null;
      } finally {
        busyRef.current = false;
      }
    },
    [isAuthenticated, user?.id, openPaywall, execute, showError]
  );

  /** Called after a confirmed payment. Retries the one request that was waiting, exactly once. */
  const retryAfterPayment = useCallback(async () => {
    const request = pendingRef.current;
    if (!request) return;
    pendingRef.current = null;
    setHasPendingRequest(false);
    setState(CLOSED);

    if (!user?.id) return;
    await execute(request, user.id);
  }, [execute, user?.id]);

  /** Closing the paywall cancels the waiting request. Nothing is retried later without a new click. */
  const closePaymentModal = useCallback(() => {
    pendingRef.current = null;
    setHasPendingRequest(false);
    setState(CLOSED);
  }, []);

  return {
    showPaymentModal: state.showPaymentModal,
    aiFeatureName: state.aiFeatureName,
    requiredCredits: state.requiredCredits,
    hasPendingRequest,
    gateAIFeature,
    retryAfterPayment,
    closePaymentModal,
  };
};

export default usePaymentGate;
