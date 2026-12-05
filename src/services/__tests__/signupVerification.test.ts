import { describe, expect, it } from 'vitest';
import {
  classifyResendReason,
  classifyVerifyReason,
  formatCountdown,
  parseSignupTokens,
  parseVerificationPending,
  secondsUntil,
} from '../signupVerification';

describe('signup response parsing', () => {
  it('reads the 202 verification payload', () => {
    const parsed = parseVerificationPending({
      status: 'VERIFICATION_REQUIRED',
      verificationId: '85a3ee9e-715f-414c-b383-b13a6f5b288e',
      email: 'femiolailerioluwa@gmail.com',
      expiresAt: '2026-11-26T22:16:05.090357386Z',
      resendAvailableAt: '2026-11-26T22:07:05.090357386Z',
    });
    expect(parsed).toEqual({
      status: 'verification_required',
      verificationId: '85a3ee9e-715f-414c-b383-b13a6f5b288e',
      email: 'femiolailerioluwa@gmail.com',
      expiresAt: '2026-11-26T22:16:05.090357386Z',
      resendAvailableAt: '2026-11-26T22:07:05.090357386Z',
    });
  });

  it('does not mistake a 201 token response for a verification', () => {
    expect(parseVerificationPending({ accessToken: 'a', refreshToken: 'r' })).toBeNull();
    expect(parseVerificationPending(null)).toBeNull();
  });

  it('reads the 201 token payload', () => {
    expect(parseSignupTokens({ accessToken: 'a', refreshToken: 'r', tokenType: 'Bearer' })).toEqual({
      status: 'created',
      accessToken: 'a',
      refreshToken: 'r',
      tokenType: 'Bearer',
    });
    expect(parseSignupTokens({ verificationId: 'x' })).toBeNull();
  });
});

describe('verification error routing', () => {
  it('keeps the user on the code screen for a wrong code', () => {
    expect(classifyVerifyReason('Incorrect verification code. 4 attempts left.')).toBe('wrong_code');
  });

  it('routes an expired code to resend', () => {
    expect(classifyVerifyReason('This verification code has expired. Please request a new code.')).toBe('expired');
  });

  it('sends the user back to the form when the signup is cancelled', () => {
    expect(classifyVerifyReason('Too many incorrect attempts. Please start the signup again.')).toBe('restart');
    expect(classifyVerifyReason('This verification is invalid or has expired. Please start the signup again.')).toBe('restart');
  });

  it('falls back to other for unknown reasons', () => {
    expect(classifyVerifyReason('Something else')).toBe('other');
  });

  it('classifies resend cooldown and limit reasons', () => {
    expect(classifyResendReason('Please wait 42 seconds before requesting another code.')).toBe('resend_blocked');
    expect(classifyResendReason('Too many codes requested. Try again later.')).toBe('resend_blocked');
    expect(classifyResendReason('Unexpected')).toBe('other');
  });
});

describe('countdowns', () => {
  it('computes whole seconds and never goes negative', () => {
    const now = Date.parse('2026-11-26T22:00:00Z');
    expect(secondsUntil('2026-11-26T22:01:00Z', now)).toBe(60);
    expect(secondsUntil('2026-11-26T21:59:00Z', now)).toBe(0);
    expect(secondsUntil('not a date', now)).toBe(0);
  });

  it('formats m:ss', () => {
    expect(formatCountdown(0)).toBe('0:00');
    expect(formatCountdown(65)).toBe('1:05');
    expect(formatCountdown(600)).toBe('10:00');
  });
});
