import { beforeEach, describe, expect, it } from 'vitest';
import { CONSENT_MAX_AGE_MS, CONSENT_STORAGE_KEY, CONSENT_VERSION } from '../../config/consent';
import {
  PRE_CHOICE_DEFAULTS,
  REJECT_ALL,
  ACCEPT_ALL,
  effectiveConsent,
  getCurrentConsent,
  isRecordCurrent,
  readPreferenceFlag,
  withdrawCategories,
  writePreferenceFlag,
  type ConsentRecord,
} from '../cookieConsent';

function storeRecord(overrides: Partial<ConsentRecord> = {}) {
  const record: ConsentRecord = {
    version: CONSENT_VERSION,
    preferences: true,
    analytics: true,
    advertising: false,
    timestamp: new Date().toISOString(),
    ...overrides,
  };
  localStorage.setItem(CONSENT_STORAGE_KEY, JSON.stringify(record));
  return record;
}

function clearCookies() {
  for (const part of document.cookie.split(';')) {
    const name = part.split('=')[0].trim();
    if (name) document.cookie = `${name}=; expires=Thu, 01 Jan 1970 00:00:00 GMT; path=/`;
  }
}

describe('cookie consent record', () => {
  beforeEach(() => {
    localStorage.clear();
    clearCookies();
  });

  it('uses the pre-choice defaults when nothing is saved', () => {
    expect(getCurrentConsent()).toBeNull();
    expect(effectiveConsent()).toEqual(PRE_CHOICE_DEFAULTS);
    expect(PRE_CHOICE_DEFAULTS).toEqual({ preferences: true, analytics: false, advertising: false });
  });

  it('treats an old record version as missing', () => {
    localStorage.setItem(
      CONSENT_STORAGE_KEY,
      JSON.stringify({ choice: 'all', version: 1, savedAt: new Date().toISOString() })
    );
    expect(getCurrentConsent()).toBeNull();
    expect(effectiveConsent()).toEqual(PRE_CHOICE_DEFAULTS);
  });

  it('treats a record older than 12 months as missing', () => {
    const old = new Date(Date.now() - CONSENT_MAX_AGE_MS - 60_000).toISOString();
    storeRecord({ timestamp: old });
    expect(getCurrentConsent()).toBeNull();
  });

  it('accepts a recent record of the current version', () => {
    storeRecord({ analytics: true, advertising: false });
    expect(getCurrentConsent()).not.toBeNull();
    expect(effectiveConsent()).toEqual({ preferences: true, analytics: true, advertising: false });
  });

  it('rejects malformed timestamps', () => {
    expect(isRecordCurrent({ ...ACCEPT_ALL, version: CONSENT_VERSION, timestamp: 'not-a-date' })).toBe(false);
  });
});

describe('withdrawing categories', () => {
  beforeEach(() => {
    localStorage.clear();
    clearCookies();
  });

  it('removes preference keys and nothing else when preferences are withdrawn', () => {
    localStorage.setItem('rym_pref_autosave', 'true');
    localStorage.setItem('rym_pref_hints', 'false');
    localStorage.setItem('rym_access_token', 'keep-me');

    withdrawCategories(['preferences']);

    expect(localStorage.getItem('rym_pref_autosave')).toBeNull();
    expect(localStorage.getItem('rym_pref_hints')).toBeNull();
    expect(localStorage.getItem('rym_access_token')).toBe('keep-me');
  });

  it('deletes analytics cookies (_ga and _ga_*) only', () => {
    document.cookie = '_ga=1';
    document.cookie = '_ga_ABC123=1';
    document.cookie = '_fbp=1';

    withdrawCategories(['analytics']);

    const names = document.cookie.split(';').map((part) => part.split('=')[0].trim()).filter(Boolean);
    expect(names).not.toContain('_ga');
    expect(names).not.toContain('_ga_ABC123');
    expect(names).toContain('_fbp');
  });

  it('deletes advertising cookies (_gcl_*, _fbp, _fbc, _ttp)', () => {
    document.cookie = '_gcl_au=1';
    document.cookie = '_fbc=1';
    document.cookie = '_ttp=1';
    document.cookie = '_ga=1';

    withdrawCategories(['advertising']);

    const names = document.cookie.split(';').map((part) => part.split('=')[0].trim()).filter(Boolean);
    expect(names).not.toContain('_gcl_au');
    expect(names).not.toContain('_fbc');
    expect(names).not.toContain('_ttp');
    expect(names).toContain('_ga');
  });
});

describe('editor preferences', () => {
  beforeEach(() => {
    localStorage.clear();
  });

  it('stores preference flags while preferences are on (default)', () => {
    writePreferenceFlag('rym_pref_autosave', false);
    expect(localStorage.getItem('rym_pref_autosave')).toBe('false');
    expect(readPreferenceFlag('rym_pref_autosave', true)).toBe(false);
  });

  it('does not store preference flags once preferences are rejected', () => {
    storeRecord({ ...REJECT_ALL });
    writePreferenceFlag('rym_pref_hints', false);
    expect(localStorage.getItem('rym_pref_hints')).toBeNull();
  });

  it('falls back to the given default when a flag is unset', () => {
    expect(readPreferenceFlag('rym_pref_hints', true)).toBe(true);
    expect(readPreferenceFlag('rym_pref_hints', false)).toBe(false);
  });
});
