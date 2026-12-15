const linkClass =
  'font-semibold text-gray-800 underline decoration-gray-400 underline-offset-2 hover:text-primary-hover focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-primary';

interface SignupLegalAgreementProps {
  id: string;
  checked: boolean;
  onChange: (checked: boolean) => void;
  /** Shown next to the form when Create account is pressed without the box ticked. */
  error?: string;
}

/**
 * Terms agreement for the registration form. The checkbox is required; the privacy notice
 * below it is information only, with no checkbox. Policy links open in a new tab so typed
 * details are not lost.
 */
export default function SignupLegalAgreement({ id, checked, onChange, error }: SignupLegalAgreementProps) {
  const errorId = `${id}-error`;

  return (
    <div className="space-y-2">
      <div
        className={`flex items-start gap-3 rounded-xl border p-3 ${
          error ? 'border-red-300 bg-red-50' : 'border-gray-200 bg-gray-50'
        }`}
      >
        <input
          id={id}
          type="checkbox"
          checked={checked}
          onChange={(event) => onChange(event.target.checked)}
          aria-invalid={error ? true : undefined}
          aria-describedby={error ? errorId : undefined}
          className="mt-0.5 size-4 shrink-0 cursor-pointer rounded border-gray-300 accent-primary focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-primary"
        />
        <label htmlFor={id} className="text-xs leading-5 text-gray-600">
          I agree to the{' '}
          <a href="/terms" target="_blank" rel="noopener noreferrer" className={linkClass}>
            Terms &amp; Conditions
          </a>
          .
        </label>
      </div>

      <p className="px-1 text-xs leading-5 text-gray-500">
        See our{' '}
        <a href="/privacy" target="_blank" rel="noopener noreferrer" className={linkClass}>
          Privacy Policy
        </a>{' '}
        to learn how we use your data.
      </p>

      {error && (
        <p id={errorId} role="alert" className="px-1 text-xs font-medium text-red-600">
          {error}
        </p>
      )}
    </div>
  );
}
