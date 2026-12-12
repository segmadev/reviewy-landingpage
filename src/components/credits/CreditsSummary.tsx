import { useEffect, useState } from 'react';
import { createPortal } from 'react-dom';
import { Sparkles, X } from 'lucide-react';
import PaymentModal from '../PaymentModal';
import { useCredits } from '../../hooks/useCredits';
import { hasSubscription } from '../../services/creditBalance';
import type { CreditFieldUsage } from '../../services/api';

/** Human labels for the backend field names used by AI features. */
const CREDIT_FIELD_LABELS: Record<string, string> = {
  workExperience: 'Work Experience',
  skills: 'Skills',
  professionalSummary: 'Professional Summary',
  certifications: 'Certifications',
};

function creditFieldLabel(fieldName: string): string {
  return CREDIT_FIELD_LABELS[fieldName] ?? fieldName;
}

/** Clamps a percentage to 0–100 for bar widths. */
function clampPercent(value: number): number {
  if (!Number.isFinite(value)) return 0;
  return Math.min(100, Math.max(0, value));
}

function UsageBar({ percent, label }: { percent: number; label: string }) {
  const value = clampPercent(percent);
  return (
    <div
      role="progressbar"
      aria-label={label}
      aria-valuemin={0}
      aria-valuemax={100}
      aria-valuenow={Math.round(value)}
      className="h-2 w-full overflow-hidden rounded-full bg-gray-100"
    >
      <div
        className="h-full rounded-full transition-[width] duration-500"
        style={{ width: `${value}%`, background: value >= 100 ? '#EF4444' : '#68AE24' }}
      />
    </div>
  );
}

function FieldRow({ field }: { field: CreditFieldUsage }) {
  const label = creditFieldLabel(field.fieldName);
  const exhausted = field.creditsRemaining <= 0;
  return (
    <div>
      <div className="mb-1.5 flex items-baseline justify-between gap-3 text-sm">
        <span className="font-medium text-gray-800">{label}</span>
        <span className={exhausted ? 'text-xs font-semibold text-red-500' : 'text-xs text-gray-500'}>
          {field.creditsRemaining} of {field.creditsAllocated} left · {field.creditCostPerUse} per use
        </span>
      </div>
      <UsageBar percent={field.usagePercentage} label={`${label} credits used`} />
    </div>
  );
}

/** Full credits breakdown in a dialog, opened from the sidebar card so users don't need to visit their profile. */
function CreditsDetailsDialog({ onClose }: { onClose: () => void }) {
  useEffect(() => {
    const onKey = (event: KeyboardEvent) => {
      if (event.key === 'Escape') onClose();
    };
    document.addEventListener('keydown', onKey);
    return () => document.removeEventListener('keydown', onKey);
  }, [onClose]);

  return (
    <div
      className="fixed inset-0 z-50 flex items-center justify-center bg-black/50 p-4"
      onMouseDown={(event) => {
        if (event.target === event.currentTarget) onClose();
      }}
    >
      <div
        role="dialog"
        aria-modal="true"
        aria-labelledby="credits-details-title"
        className="relative max-h-[85vh] w-full max-w-lg overflow-y-auto rounded-2xl bg-white p-6 shadow-2xl"
      >
        <button
          type="button"
          onClick={onClose}
          aria-label="Close"
          className="absolute right-4 top-4 rounded-lg p-1.5 text-gray-400 hover:bg-gray-100 hover:text-gray-700"
        >
          <X className="h-5 w-5" />
        </button>
        <h2 id="credits-details-title" className="pr-8 text-xl font-bold text-gray-900">
          Your AI credits
        </h2>
        <div className="mt-5">
          <CreditsSummary />
        </div>
      </div>
    </div>
  );
}

/**
 * Account balance and usage. Reads the shared store, so a purchase or an AI use updates it immediately.
 * `compact` shows a single line for the sidebar.
 */
export default function CreditsSummary({ compact = false }: { compact?: boolean }) {
  const { balance, loading, error, refresh } = useCredits();
  const [purchaseOpen, setPurchaseOpen] = useState(false);
  const [detailsOpen, setDetailsOpen] = useState(false);

  if (compact) {
    if (!balance) {
      return (
        <div className="rounded-xl border border-gray-100 bg-gray-50 px-3 py-3">
          <p className="text-xs text-gray-400">{loading ? 'Checking your AI credits…' : 'AI credits unavailable'}</p>
        </div>
      );
    }

    const subscribed = hasSubscription(balance);
    const remaining = balance.totalCreditsRemaining;
    const outOfCredits = !subscribed || remaining <= 0;
    const usedPercent = Math.round(clampPercent(balance.overallUsagePercentage));

    return (
      <div
        data-testid="credit-chip"
        className={`rounded-xl border p-3 ${outOfCredits ? 'border-amber-200 bg-amber-50' : 'border-[#CFE8B4] bg-[#F4FAEC]'}`}
      >
        <button
          type="button"
          onClick={() => setDetailsOpen(true)}
          aria-label="View your AI credits"
          className="block w-full rounded-lg text-left focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-primary"
        >
        <div className="flex items-center justify-between">
          <span className="flex items-center gap-1.5 text-[11px] font-semibold uppercase tracking-wider text-gray-500">
            <Sparkles className="h-3.5 w-3.5 text-[#58AF24]" aria-hidden="true" />
            AI credits
          </span>
          {subscribed && <span className="text-[11px] font-semibold text-gray-500">{usedPercent}% used</span>}
        </div>

        {outOfCredits ? (
          <>
            <p className="mt-1.5 text-sm font-semibold text-gray-900">
              {subscribed ? 'No credits left' : 'No credits yet'}
            </p>
            <p className="mt-0.5 text-xs text-gray-600">Buy credits to use AI suggestions and download your CV.</p>
          </>
        ) : (
          <>
            <p className="mt-1 text-gray-900">
              <span className="text-2xl font-bold leading-none">{remaining}</span>
              <span className="ml-1 text-xs text-gray-500">of {balance.totalCreditsAllocated} left</span>
            </p>
            <div className="mt-2.5">
              <UsageBar percent={balance.overallUsagePercentage} label="Overall credits used" />
            </div>
          </>
        )}

        </button>

        <button
          type="button"
          onClick={() => setPurchaseOpen(true)}
          className={`mt-3 flex w-full items-center justify-center rounded-lg px-3 py-2 text-xs font-semibold transition-colors ${
            outOfCredits
              ? 'bg-[#58AF24] text-white hover:bg-[#4a9a1f]'
              : 'bg-white text-[#3f8a17] ring-1 ring-[#CFE8B4] hover:bg-[#F4FAEC]'
          }`}
        >
          {outOfCredits ? 'Buy credits' : 'Buy more credits'}
        </button>
        {purchaseOpen &&
          createPortal(
            <PaymentModal
              isOpen
              onClose={() => setPurchaseOpen(false)}
              onPaymentSuccess={() => setPurchaseOpen(false)}
              aiFeatureName="AI credits"
              creditsFor="AI suggestions and CV downloads"
            />,
            document.body,
          )}
        {detailsOpen && createPortal(<CreditsDetailsDialog onClose={() => setDetailsOpen(false)} />, document.body)}
      </div>
    );
  }

  if (loading && !balance) {
    return <p className="text-sm text-gray-500">Loading your credits…</p>;
  }

  if (error && !balance) {
    return (
      <div className="space-y-2">
        <p className="text-sm text-red-600">We could not load your credits.</p>
        <button type="button" onClick={() => void refresh()} className="text-sm font-semibold text-[#58AF24] hover:underline">
          Try again
        </button>
      </div>
    );
  }

  if (!balance || !hasSubscription(balance)) {
    return (
      <p className="text-sm text-gray-600">
        You have no AI credits yet. Purchase credits to use AI suggestions and download your CV.
      </p>
    );
  }

  return (
    <div className="space-y-6">
      <div>
        <div className="mb-2 flex items-baseline justify-between gap-3">
          <p className="text-sm text-gray-600">
            <span className="text-2xl font-bold text-gray-900">{balance.totalCreditsRemaining}</span>{' '}
            of {balance.totalCreditsAllocated} AI credits remaining
          </p>
          <span className="text-sm font-semibold text-gray-700">{Math.round(clampPercent(balance.overallUsagePercentage))}% used</span>
        </div>
        <UsageBar percent={balance.overallUsagePercentage} label="Overall credits used" />
        <p className="mt-2 text-xs text-gray-500">{balance.totalCreditsUsed} used so far</p>
      </div>

      {balance.fields.length > 0 && (
        <div className="space-y-4">
          <p className="text-xs font-semibold uppercase tracking-wide text-gray-400">By feature</p>
          {balance.fields.map((field) => (
            <FieldRow key={field.fieldName} field={field} />
          ))}
        </div>
      )}
    </div>
  );
}
