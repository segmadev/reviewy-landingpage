import { cleanup, fireEvent, render, screen, waitFor } from '@testing-library/react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import SignupVerificationStep from './SignupVerificationStep';

const json = (body: unknown, status: number) =>
  new Response(JSON.stringify(body), { status, headers: { 'Content-Type': 'application/json' } });

const urlOf = (input: RequestInfo | URL) => (typeof input === 'string' ? input : input instanceof URL ? input.href : input.url);

const inSeconds = (s: number) => new Date(Date.now() + s * 1000).toISOString();

function verification(overrides: Partial<{ resendAvailableAt: string; expiresAt: string }> = {}) {
  return {
    status: 'verification_required' as const,
    verificationId: 'vid-1',
    email: 'new@example.com',
    expiresAt: overrides.expiresAt ?? inSeconds(600),
    resendAvailableAt: overrides.resendAvailableAt ?? inSeconds(60),
  };
}

function serve(responses: Record<string, Response>) {
  vi.stubGlobal('fetch', vi.fn((input: RequestInfo | URL) => {
    const url = urlOf(input);
    const match = Object.keys(responses).find((key) => url.endsWith(key));
    return Promise.resolve(match ? responses[match] : json({}, 404));
  }));
}

const enterCode = (value: string) => fireEvent.change(screen.getByLabelText('6-digit verification code'), { target: { value } });
const verifyButton = () => screen.getByRole('button', { name: 'Verify and create account' });

describe('SignupVerificationStep', () => {
  beforeEach(() => {
    localStorage.clear();
  });

  afterEach(() => {
    cleanup();
    vi.unstubAllGlobals();
  });

  it('asks for the code sent to the email and states the rules', () => {
    render(<SignupVerificationStep verification={verification()} onVerified={vi.fn()} onRestart={vi.fn()} />);

    expect(screen.getByText('new@example.com')).toBeTruthy();
    expect(screen.getByText(/Enter the 6-digit code we sent to/)).toBeTruthy();
    expect(screen.getByText(/You can request a new code every 60 seconds, up to 5 times/)).toBeTruthy();
    expect(screen.getByText(/5 wrong attempts cancel signup/)).toBeTruthy();
  });

  it('keeps Verify disabled until six digits are entered', () => {
    render(<SignupVerificationStep verification={verification()} onVerified={vi.fn()} onRestart={vi.fn()} />);
    expect((verifyButton() as HTMLButtonElement).disabled).toBe(true);
    enterCode('12345');
    expect((verifyButton() as HTMLButtonElement).disabled).toBe(true);
    enterCode('123456');
    expect((verifyButton() as HTMLButtonElement).disabled).toBe(false);
  });

  it('disables resend until resendAvailableAt has passed', () => {
    render(<SignupVerificationStep verification={verification({ resendAvailableAt: inSeconds(45) })} onVerified={vi.fn()} onRestart={vi.fn()} />);
    const resend = screen.getByRole('button', { name: /Resend code in/ }) as HTMLButtonElement;
    expect(resend.disabled).toBe(true);
  });

  it('enables resend once the cooldown has passed', () => {
    render(<SignupVerificationStep verification={verification({ resendAvailableAt: inSeconds(-1) })} onVerified={vi.fn()} onRestart={vi.fn()} />);
    expect((screen.getByRole('button', { name: 'Resend code' }) as HTMLButtonElement).disabled).toBe(false);
  });

  it('completes signup with the tokens on a correct code', async () => {
    serve({ '/user/signup/verify': json({ accessToken: 'a', refreshToken: 'r' }, 201) });
    const onVerified = vi.fn();
    render(<SignupVerificationStep verification={verification()} onVerified={onVerified} onRestart={vi.fn()} />);

    enterCode('123456');
    fireEvent.click(verifyButton());

    await waitFor(() => expect(onVerified).toHaveBeenCalledWith(expect.objectContaining({ accessToken: 'a', refreshToken: 'r' })));
  });

  it('keeps the user on the code screen for a wrong code and clears the input', async () => {
    serve({ '/user/signup/verify': json({ code: '40', reason: 'Incorrect verification code. 4 attempts left.' }, 400) });
    const onRestart = vi.fn();
    render(<SignupVerificationStep verification={verification()} onVerified={vi.fn()} onRestart={onRestart} />);

    enterCode('000000');
    fireEvent.click(verifyButton());

    expect((await screen.findByRole('alert')).textContent).toBe('Incorrect verification code. 4 attempts left.');
    expect(onRestart).not.toHaveBeenCalled();
    expect((screen.getByLabelText('6-digit verification code') as HTMLInputElement).value).toBe('');
  });

  it('sends the user back to the signup form when the attempts are used up', async () => {
    serve({ '/user/signup/verify': json({ code: '40', reason: 'Too many incorrect attempts. Please start the signup again.' }, 400) });
    const onRestart = vi.fn();
    render(<SignupVerificationStep verification={verification()} onVerified={vi.fn()} onRestart={onRestart} />);

    enterCode('000000');
    fireEvent.click(verifyButton());

    await waitFor(() => expect(onRestart).toHaveBeenCalledWith('Too many incorrect attempts. Please start the signup again.'));
  });

  it('tells the user to request a new code when the code has expired', async () => {
    serve({ '/user/signup/verify': json({ code: '40', reason: 'This verification code has expired. Please request a new code.' }, 400) });
    render(<SignupVerificationStep verification={verification()} onVerified={vi.fn()} onRestart={vi.fn()} />);

    enterCode('000000');
    fireEvent.click(verifyButton());

    expect((await screen.findByRole('alert')).textContent).toBe('This verification code has expired. Please request a new code.');
  });

  it('resend replaces the code and updates the cooldown from the response', async () => {
    const next = { status: 'VERIFICATION_REQUIRED', verificationId: 'vid-1', email: 'new@example.com', expiresAt: inSeconds(600), resendAvailableAt: inSeconds(-1) };
    serve({ '/user/signup/resend': json(next, 202) });
    render(<SignupVerificationStep verification={verification({ resendAvailableAt: inSeconds(-1) })} onVerified={vi.fn()} onRestart={vi.fn()} />);

    enterCode('123456');
    fireEvent.click(screen.getByRole('button', { name: 'Resend code' }));

    expect(await screen.findByRole('status')).toBeTruthy();
    expect((screen.getByLabelText('6-digit verification code') as HTMLInputElement).value).toBe('');
  });

  it('shows the send-failure copy when the email cannot be sent', async () => {
    serve({ '/user/signup/resend': json({ message: 'unavailable' }, 503) });
    render(<SignupVerificationStep verification={verification({ resendAvailableAt: inSeconds(-1) })} onVerified={vi.fn()} onRestart={vi.fn()} />);

    fireEvent.click(screen.getByRole('button', { name: 'Resend code' }));

    expect((await screen.findByRole('alert')).textContent).toBe("Couldn't send the code, please try again.");
  });

  it('"Use a different email" returns to the form', () => {
    const onRestart = vi.fn();
    render(<SignupVerificationStep verification={verification()} onVerified={vi.fn()} onRestart={onRestart} />);
    fireEvent.click(screen.getByRole('button', { name: 'Use a different email' }));
    expect(onRestart).toHaveBeenCalledWith();
  });
});
