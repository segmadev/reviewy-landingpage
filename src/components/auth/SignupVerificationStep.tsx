import { useEffect, useRef, useState } from 'react';
import { Button } from '../ui/Button';
import { resendSignupOtp, SignupOtpError, verifySignupOtp, type SignupTokens, type VerificationPending } from '../../services/api';
import { formatCountdown, secondsUntil } from '../../services/signupVerification';

export const OTP_LENGTH = 6;

interface SignupVerificationStepProps {
  verification: VerificationPending;
  /** Called with the same tokens a normal signup returns. The caller stores them and completes signup. */
  onVerified: (tokens: SignupTokens) => void;
  /** Sends the user back to the signup form, with a reason when there is one. */
  onRestart: (message?: string) => void;
}

/**
 * Email code entry for public signup (verification on).
 * Copy and rules: 10-minute code, 5 wrong attempts cancel signup, a new code every 60 seconds up to 5 times.
 */
export default function SignupVerificationStep({ verification: initial, onVerified, onRestart }: SignupVerificationStepProps) {
  const [verification, setVerification] = useState(initial);
  const [code, setCode] = useState('');
  const [error, setError] = useState('');
  const [info, setInfo] = useState('');
  const [verifying, setVerifying] = useState(false);
  const [resending, setResending] = useState(false);
  const [resendLimitReached, setResendLimitReached] = useState(false);
  const [now, setNow] = useState(() => Date.now());
  const inputRef = useRef<HTMLInputElement>(null);

  useEffect(() => {
    const timer = window.setInterval(() => setNow(Date.now()), 1000);
    return () => window.clearInterval(timer);
  }, []);

  useEffect(() => {
    inputRef.current?.focus();
  }, []);

  const resendIn = verification.resendAvailableAt ? secondsUntil(verification.resendAvailableAt, now) : 0;
  const expiresIn = verification.expiresAt ? secondsUntil(verification.expiresAt, now) : null;
  const codeExpired = expiresIn !== null && expiresIn === 0;
  const canResend = resendIn === 0 && !resending && !resendLimitReached;

  const handleVerify = async (event: React.FormEvent) => {
    event.preventDefault();
    if (code.length !== OTP_LENGTH || verifying) return;

    setVerifying(true);
    setError('');
    setInfo('');
    try {
      const tokens = await verifySignupOtp(verification.verificationId, code);
      onVerified(tokens);
    } catch (err) {
      if (err instanceof SignupOtpError && err.kind === 'restart') {
        onRestart(err.message);
        return;
      }
      setError(err instanceof Error ? err.message : 'Verification failed. Please try again.');
      if (err instanceof SignupOtpError && (err.kind === 'wrong_code' || err.kind === 'expired')) {
        setCode('');
        if (err.kind === 'wrong_code') inputRef.current?.focus();
      }
    } finally {
      setVerifying(false);
    }
  };

  const handleResend = async () => {
    if (!canResend) return;

    setResending(true);
    setError('');
    setInfo('');
    try {
      const next = await resendSignupOtp(verification.verificationId);
      setVerification(next);
      setCode('');
      setInfo('We sent a new code. Each new code replaces the previous one.');
      inputRef.current?.focus();
    } catch (err) {
      if (err instanceof SignupOtpError && err.kind === 'resend_blocked' && /too many/i.test(err.message)) {
        setResendLimitReached(true);
      }
      setError(err instanceof Error ? err.message : 'Could not send a new code. Please try again.');
    } finally {
      setResending(false);
    }
  };

  return (
    <div className="space-y-5">
      <div>
        <h2 className="text-lg font-bold text-gray-900">Check your email</h2>
        <p className="mt-1 text-sm text-gray-600">
          Enter the 6-digit code we sent to <span className="font-semibold text-gray-900 break-all">{verification.email || 'your email'}</span>
        </p>
      </div>

      {error && (
        <div role="alert" className="p-3 rounded-lg bg-red-50 border border-red-100 text-red-600 text-sm">
          {error}
        </div>
      )}
      {info && !error && (
        <div role="status" className="p-3 rounded-lg bg-green-50 border border-green-100 text-green-700 text-sm">
          {info}
        </div>
      )}

      <form onSubmit={handleVerify} noValidate className="space-y-4">
        <input
          ref={inputRef}
          type="text"
          inputMode="numeric"
          autoComplete="one-time-code"
          maxLength={OTP_LENGTH}
          aria-label="6-digit verification code"
          placeholder="123456"
          value={code}
          onChange={(e) => setCode(e.target.value.replace(/\D/g, '').slice(0, OTP_LENGTH))}
          className="w-full text-center text-2xl font-semibold tracking-[0.5em] py-3 rounded-lg bg-gray-50 border border-transparent focus:border-primary focus:bg-white focus:outline-none"
        />

        <p className="text-xs text-gray-500">
          {codeExpired
            ? 'This code has expired. Request a new code to continue.'
            : expiresIn !== null
              ? `Code expires in ${formatCountdown(expiresIn)}.`
              : 'Codes are valid for 10 minutes.'}{' '}
          5 wrong attempts cancel signup.
        </p>

        <Button type="submit" size="lg" className="w-full" loading={verifying} disabled={code.length !== OTP_LENGTH}>
          Verify and create account
        </Button>
      </form>

      <div className="flex items-center justify-between gap-3 text-sm">
        <button
          type="button"
          onClick={handleResend}
          disabled={!canResend}
          className="font-semibold text-primary hover:underline disabled:text-gray-400 disabled:no-underline disabled:cursor-not-allowed"
        >
          {resendLimitReached
            ? 'Resend limit reached'
            : resendIn > 0
              ? `Resend code in ${resendIn}s`
              : resending
                ? 'Sending…'
                : 'Resend code'}
        </button>
        <button type="button" onClick={() => onRestart()} className="text-gray-500 hover:text-gray-800 hover:underline">
          Use a different email
        </button>
      </div>
      <p className="text-xs text-gray-400">You can request a new code every 60 seconds, up to 5 times.</p>
    </div>
  );
}
