import { beforeEach, describe, expect, it } from 'vitest';
import { getAnonymousDraft, getCurrentSession, saveAnonymousDraft } from '../anonymousSession';

const DAY = 24 * 60 * 60 * 1000;

describe('anonymous CV draft expiry', () => {
  beforeEach(() => {
    localStorage.clear();
  });

  it('keeps an untouched draft for 30 days from its last change', () => {
    const before = Date.now();
    saveAnonymousDraft({ fullName: 'Ada' });

    const session = getCurrentSession();
    expect(session).not.toBeNull();
    expect(session!.expiresAt - before).toBeGreaterThanOrEqual(30 * DAY - 1000);
    expect(session!.expiresAt - before).toBeLessThanOrEqual(30 * DAY + 60_000);
  });

  it('moves the expiry forward on each save (rolling expiry)', () => {
    saveAnonymousDraft({ fullName: 'Ada' });
    const session = getCurrentSession()!;
    // Simulate a session that would expire in 2 days, then save again.
    session.expiresAt = Date.now() + 2 * DAY;
    localStorage.setItem('anon_session_current', JSON.stringify(session));

    saveAnonymousDraft({ fullName: 'Ada Lovelace' });

    expect(getCurrentSession()!.expiresAt - Date.now()).toBeGreaterThan(29 * DAY);
    expect(getAnonymousDraft()).toEqual({ fullName: 'Ada Lovelace' });
  });

  it('drops the draft once it has been untouched past the expiry', () => {
    saveAnonymousDraft({ fullName: 'Ada' });
    const session = getCurrentSession()!;
    session.expiresAt = Date.now() - 1000;
    localStorage.setItem('anon_session_current', JSON.stringify(session));

    expect(getAnonymousDraft()).toBeNull();
  });
});
