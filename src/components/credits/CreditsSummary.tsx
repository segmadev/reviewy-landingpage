import { Sparkles } from 'lucide-react';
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

/**
 * Account balance and usage. Reads the shared store, so a purchase or an AI use updates it immediately.
 * `compact` shows a single line for the sidebar.
 */
export default function CreditsSummary({ compact = false }: { compact?: boolean }) {
  const { balance, loading, error, refresh } = useCredits();

  if (compact) {
    if (!balance) {
      return <p className="text-xs text-gray-400">{loading ? 'Checking credits…' : 'Credits unavailable'}</p>;
    }
    return (
      <p className="flex items-center gap-1.5 text-xs font-medium text-gray-600" data-testid="credit-chip">
        <Sparkles className="h-3.5 w-3.5 text-[#68AE24]" aria-hidden="true" />
        {balance.totalCreditsRemaining} of {balance.totalCreditsAllocated} AI credits left
      </p>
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
