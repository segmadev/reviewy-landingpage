/**
 * Public signup with email OTP. The backend decides whether verification is on:
 *  - 201 → account created, tokens returned (verification off)
 *  - 202 → VERIFICATION_REQUIRED, code emailed, nothing created yet (verification on)
 */

export interface VerificationPending {
  status: 'verification_required';
  verificationId: string;
  email: string;
  expiresAt: string;
  resendAvailableAt: string;
}

export interface SignupTokens {
  status: 'created';
  accessToken: string;
  refreshToken: string;
  tokenType?: string;
}

export type SignupResult = SignupTokens | VerificationPending;

export type SignupOtpErrorKind =
  | 'wrong_code'     // stay on the code screen
  | 'expired'        // direct the user to resend
  | 'restart'        // send the user back to the signup form
  | 'resend_blocked' // cooldown or resend limit
  | 'send_failed'    // 503: email could not be sent
  | 'other';

export const SEND_FAILED_MESSAGE = "Couldn't send the code, please try again.";

export class SignupOtpError extends Error {
  readonly kind: SignupOtpErrorKind;
  constructor(kind: SignupOtpErrorKind, message: string) {
    super(message);
    this.name = 'SignupOtpError';
    this.kind = kind;
  }
}

/** Reads the verification payload from a 202 response. Returns null for any other shape. */
export function parseVerificationPending(response: unknown): VerificationPending | null {
  if (!response || typeof response !== 'object') return null;
  const body = response as Record<string, unknown>;
  if (typeof body.verificationId !== 'string' || !body.verificationId) return null;
  return {
    status: 'verification_required',
    verificationId: body.verificationId,
    email: typeof body.email === 'string' ? body.email : '',
    expiresAt: typeof body.expiresAt === 'string' ? body.expiresAt : '',
    resendAvailableAt: typeof body.resendAvailableAt === 'string' ? body.resendAvailableAt : '',
  };
}

/** Reads the token payload from a 201 response. */
export function parseSignupTokens(response: unknown): SignupTokens | null {
  if (!response || typeof response !== 'object') return null;
  const body = response as Record<string, unknown>;
  if (typeof body.accessToken !== 'string' || typeof body.refreshToken !== 'string') return null;
  return {
    status: 'created',
    accessToken: body.accessToken,
    refreshToken: body.refreshToken,
    tokenType: typeof body.tokenType === 'string' ? body.tokenType : undefined,
  };
}

/** Maps a 400 "reason" from /user/signup/verify to the UI action the spec requires. */
export function classifyVerifyReason(reason: string): SignupOtpErrorKind {
  if (/too many incorrect attempts|start the signup again/i.test(reason)) return 'restart';
  if (/has expired|request a new code/i.test(reason)) return 'expired';
  if (/incorrect verification code/i.test(reason)) return 'wrong_code';
  return 'other';
}

/** Maps a 400 "reason" from /user/signup/resend to the UI action. */
export function classifyResendReason(reason: string): SignupOtpErrorKind {
  if (/please wait|too many codes|requested/i.test(reason)) return 'resend_blocked';
  return 'other';
}

/** Whole seconds left until an ISO timestamp, never negative. */
export function secondsUntil(isoTimestamp: string, now = Date.now()): number {
  const target = Date.parse(isoTimestamp);
  if (Number.isNaN(target)) return 0;
  return Math.max(0, Math.ceil((target - now) / 1000));
}

/** Formats seconds as m:ss for the countdown labels. */
export function formatCountdown(totalSeconds: number): string {
  const minutes = Math.floor(totalSeconds / 60);
  const seconds = totalSeconds % 60;
  return `${minutes}:${String(seconds).padStart(2, '0')}`;
}
