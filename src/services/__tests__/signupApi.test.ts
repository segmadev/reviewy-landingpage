import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { registerUser, resendSignupOtp, verifySignupOtp, getUserCreditBalance } from '../api';
import { SignupOtpError, SEND_FAILED_MESSAGE } from '../signupVerification';
import { STORAGE_KEYS } from '../../config/api.config';

const json = (body: unknown, status: number) =>
  new Response(JSON.stringify(body), { status, headers: { 'Content-Type': 'application/json' } });

const urlOf = (input: RequestInfo | URL) => (typeof input === 'string' ? input : input instanceof URL ? input.href : input.url);

function respondWith(response: Response) {
  const fn = vi.fn((_input: RequestInfo | URL, _init?: RequestInit) => Promise.resolve(response));
  vi.stubGlobal('fetch', fn);
  return fn;
}

const PENDING = {
  status: 'VERIFICATION_REQUIRED',
  verificationId: 'vid-1',
  email: 'new@example.com',
  expiresAt: '2026-11-26T22:16:05Z',
  resendAvailableAt: '2026-11-26T22:07:05Z',
};

describe('public signup (POST /user/signup)', () => {
  beforeEach(() => {
    localStorage.clear();
  });
  afterEach(() => vi.unstubAllGlobals());

  it('201 returns tokens (verification off)', async () => {
    const fetchMock = respondWith(json({ accessToken: 'a', refreshToken: 'r' }, 201));
    const result = await registerUser({ email: 'new@example.com', password: 'pw' });
    expect(result).toMatchObject({ status: 'created', accessToken: 'a', refreshToken: 'r' });
    expect(urlOf(fetchMock.mock.calls[0][0])).toMatch(/\/user\/signup$/);
  });

  it('202 returns a pending verification and creates nothing yet', async () => {
    respondWith(json(PENDING, 202));
    const result = await registerUser({ email: 'new@example.com', password: 'pw' });
    expect(result).toEqual({
      status: 'verification_required',
      verificationId: 'vid-1',
      email: 'new@example.com',
      expiresAt: PENDING.expiresAt,
      resendAvailableAt: PENDING.resendAvailableAt,
    });
  });

  it('409 keeps the existing duplicate-email message', async () => {
    respondWith(json({ code: '40', message: 'Conflict', reason: 'A user with this email address already exists' }, 409));
    await expect(registerUser({ email: 'x@y.z', password: 'pw' })).rejects.toThrow('A user with this email address already exists');
  });

  it('503 shows the send-failure copy', async () => {
    respondWith(json({ message: 'Service Unavailable' }, 503));
    const error = await registerUser({ email: 'x@y.z', password: 'pw' }).catch((e: unknown) => e);
    expect(error).toBeInstanceOf(SignupOtpError);
    expect((error as Error).message).toBe(SEND_FAILED_MESSAGE);
    expect((error as Error).message).toBe("Couldn't send the code, please try again.");
  });
});

describe('OTP verification (POST /user/signup/verify)', () => {
  beforeEach(() => localStorage.clear());
  afterEach(() => vi.unstubAllGlobals());

  it('sends verificationId and otp, and returns tokens on 201', async () => {
    const fetchMock = respondWith(json({ accessToken: 'a', refreshToken: 'r' }, 201));
    const tokens = await verifySignupOtp('vid-1', '123456');
    expect(tokens).toMatchObject({ accessToken: 'a', refreshToken: 'r' });
    const init = fetchMock.mock.calls[0][1] as RequestInit;
    expect(JSON.parse(init.body as string)).toEqual({ verificationId: 'vid-1', otp: '123456' });
  });

  it.each([
    ['Incorrect verification code. 4 attempts left.', 'wrong_code'],
    ['This verification code has expired. Please request a new code.', 'expired'],
    ['Too many incorrect attempts. Please start the signup again.', 'restart'],
  ])('maps the 400 reason "%s" to %s', async (reason, kind) => {
    respondWith(json({ code: '40', message: 'Bad Request', reason }, 400));
    const error = await verifySignupOtp('vid-1', '000000').catch((e: unknown) => e);
    expect(error).toBeInstanceOf(SignupOtpError);
    expect((error as SignupOtpError).kind).toBe(kind);
    expect((error as Error).message).toBe(reason);
  });
});

describe('resend (POST /user/signup/resend)', () => {
  beforeEach(() => localStorage.clear());
  afterEach(() => vi.unstubAllGlobals());

  it('202 returns the new expiry and cooldown', async () => {
    const next = { ...PENDING, expiresAt: '2026-11-26T22:20:00Z', resendAvailableAt: '2026-11-26T22:21:00Z' };
    respondWith(json(next, 202));
    await expect(resendSignupOtp('vid-1')).resolves.toMatchObject({ verificationId: 'vid-1', expiresAt: next.expiresAt, resendAvailableAt: next.resendAvailableAt });
  });

  it('400 cooldown shows the backend reason', async () => {
    respondWith(json({ code: '40', reason: 'Please wait 30 seconds before requesting another code.' }, 400));
    const error = await resendSignupOtp('vid-1').catch((e: unknown) => e);
    expect((error as SignupOtpError).kind).toBe('resend_blocked');
    expect((error as Error).message).toBe('Please wait 30 seconds before requesting another code.');
  });

  it('503 shows the send-failure copy', async () => {
    respondWith(json({ message: 'unavailable' }, 503));
    const error = await resendSignupOtp('vid-1').catch((e: unknown) => e);
    expect((error as SignupOtpError).kind).toBe('send_failed');
    expect((error as Error).message).toBe("Couldn't send the code, please try again.");
  });
});

describe('credit balance lookup', () => {
  beforeEach(() => {
    localStorage.clear();
    localStorage.setItem(STORAGE_KEYS.ACCESS_TOKEN, 'a');
  });
  afterEach(() => vi.unstubAllGlobals());

  it('treats a user with no credit record as having an empty balance', async () => {
    respondWith(json({ message: 'not found' }, 404));
    await expect(getUserCreditBalance('u1')).resolves.toMatchObject({ userId: 'u1', totalCreditsAllocated: 0, fields: [] });
  });
});
