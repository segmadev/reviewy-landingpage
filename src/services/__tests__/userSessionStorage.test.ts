import { beforeEach, describe, expect, it } from 'vitest';
import { USER_DRAFTS_KEY } from '../builderDraftStorage';
import { clearSignedInUserStorage } from '../userSessionStorage';

describe('clearSignedInUserStorage', () => {
  beforeEach(() => {
    localStorage.clear();
    sessionStorage.clear();
  });

  it('removes tokens, profile, CV drafts and CV library from this browser', () => {
    localStorage.setItem('rym_access_token', 'a');
    localStorage.setItem('rym_refresh_token', 'r');
    localStorage.setItem('rym_user', '{"id":"1"}');
    localStorage.setItem('rym_cv_library', '[]');
    localStorage.setItem(USER_DRAFTS_KEY, '{"1":{}}');
    sessionStorage.setItem('paymentTransactionId', 'tx');

    clearSignedInUserStorage();

    expect(localStorage.getItem('rym_access_token')).toBeNull();
    expect(localStorage.getItem('rym_user')).toBeNull();
    expect(localStorage.getItem('rym_cv_library')).toBeNull();
    expect(localStorage.getItem(USER_DRAFTS_KEY)).toBeNull();
    expect(sessionStorage.getItem('paymentTransactionId')).toBeNull();
  });

  it('keeps the cookie choice and pre-sign-up anonymous drafts', () => {
    localStorage.setItem('reviewyme_cookie_consent_v1', '{"version":2}');
    localStorage.setItem('anon_session_current', '{}');
    localStorage.setItem('anon_draft_x_default', '{}');

    clearSignedInUserStorage();

    expect(localStorage.getItem('reviewyme_cookie_consent_v1')).not.toBeNull();
    expect(localStorage.getItem('anon_session_current')).not.toBeNull();
    expect(localStorage.getItem('anon_draft_x_default')).not.toBeNull();
  });
});
