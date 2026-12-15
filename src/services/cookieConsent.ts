import { useSyncExternalStore } from 'react';
import {
  CONSENT_MAX_AGE_MS,
  CONSENT_STORAGE_KEY,
  CONSENT_VERSION,
  COOKIES_BY_CATEGORY,
  OPEN_COOKIE_SETTINGS_EVENT,
  PREFERENCE_KEY_PREFIX,
  TRACKING_IDS,
} from '../config/consent';

export type ConsentCategory = 'preferences' | 'analytics' | 'advertising';

export interface ConsentPurposes {
  preferences: boolean;
  analytics: boolean;
  advertising: boolean;
}

export interface ConsentRecord extends ConsentPurposes {
  version: number;
  timestamp: string;
}

const CATEGORIES: ConsentCategory[] = ['preferences', 'analytics', 'advertising'];

/**
 * Used until the visitor chooses. Preferences are on (UK appearance exception). Analytics and
 * advertising stay off. Without a trusted country signal, every new visitor gets the EEA-safe
 * default; UK analytics-on needs a country value from the backend (see docs/cookie-audit.txt).
 */
export const PRE_CHOICE_DEFAULTS: ConsentPurposes = {
  preferences: true,
  analytics: false,
  advertising: false,
};

export const ACCEPT_ALL: ConsentPurposes = { preferences: true, analytics: true, advertising: true };
export const REJECT_ALL: ConsentPurposes = { preferences: false, analytics: false, advertising: false };

// ---------- Record storage ----------

function parseRecord(raw: string | null): ConsentRecord | null {
  if (!raw) return null;
  try {
    const value = JSON.parse(raw) as Partial<ConsentRecord> | null;
    if (
      !value ||
      typeof value.version !== 'number' ||
      typeof value.timestamp !== 'string' ||
      typeof value.preferences !== 'boolean' ||
      typeof value.analytics !== 'boolean' ||
      typeof value.advertising !== 'boolean'
    ) {
      return null;
    }
    return {
      version: value.version,
      timestamp: value.timestamp,
      preferences: value.preferences,
      analytics: value.analytics,
      advertising: value.advertising,
    };
  } catch {
    return null;
  }
}

/** The stored record as-is, even if it is stale. Used to detect withdrawals. */
function readStoredRecord(): ConsentRecord | null {
  try {
    return parseRecord(localStorage.getItem(CONSENT_STORAGE_KEY));
  } catch {
    return null;
  }
}

export function isRecordCurrent(record: ConsentRecord | null, now = Date.now()): boolean {
  if (!record || record.version !== CONSENT_VERSION) return false;
  const savedAt = Date.parse(record.timestamp);
  if (Number.isNaN(savedAt)) return false;
  return now - savedAt < CONSENT_MAX_AGE_MS;
}

/** The visitor's saved choice, or null when the banner must be shown again. */
export function getCurrentConsent(now?: number): ConsentRecord | null {
  const record = readStoredRecord();
  return isRecordCurrent(record, now) ? record : null;
}

/** The purposes that apply right now: the saved choice, or the pre-choice defaults. */
export function effectiveConsent(now?: number): ConsentPurposes {
  const record = getCurrentConsent(now);
  if (!record) return { ...PRE_CHOICE_DEFAULTS };
  return { preferences: record.preferences, analytics: record.analytics, advertising: record.advertising };
}

function saveRecord(purposes: ConsentPurposes): ConsentRecord {
  const record: ConsentRecord = {
    version: CONSENT_VERSION,
    ...purposes,
    timestamp: new Date().toISOString(),
  };
  try {
    localStorage.setItem(CONSENT_STORAGE_KEY, JSON.stringify(record));
  } catch (error) {
    console.error('Failed to save cookie consent:', error);
  }
  return record;
}

// ---------- Store for React ----------

type Listener = () => void;
const listeners = new Set<Listener>();
let snapshot: ConsentRecord | null | undefined;

function getSnapshot(): ConsentRecord | null {
  if (snapshot === undefined) snapshot = getCurrentConsent();
  return snapshot;
}

function subscribe(listener: Listener): () => void {
  listeners.add(listener);
  return () => {
    listeners.delete(listener);
  };
}

/** The current valid consent record, or null when the visitor still needs to choose. */
export function useCookieConsentRecord(): ConsentRecord | null {
  return useSyncExternalStore(subscribe, getSnapshot, () => null);
}

export function openCookieSettings(): void {
  window.dispatchEvent(new Event(OPEN_COOKIE_SETTINGS_EVENT));
}

// ---------- Tag handling ----------

type Gtag = (...args: unknown[]) => void;
type FbqStub = ((...args: unknown[]) => void) & { queue: unknown[][]; loaded: boolean; version: string };

interface TagWindow extends Window {
  dataLayer?: unknown[];
  gtag?: Gtag;
  fbq?: FbqStub;
  ttq?: unknown[];
}

const tagWindow = (): TagWindow => window as unknown as TagWindow;
const loadedScripts = new Set<string>();
const configuredGoogleIds = new Set<string>();

function appendScript(id: string, src: string): void {
  if (loadedScripts.has(id) || document.getElementById(id)) return;
  loadedScripts.add(id);
  const script = document.createElement('script');
  script.id = id;
  script.async = true;
  script.src = src;
  document.head.appendChild(script);
}

function gtagCall(...args: unknown[]): void {
  const w = tagWindow();
  if (!w.gtag) return;
  w.gtag(...args);
}

const grant = (value: boolean): 'granted' | 'denied' => (value ? 'granted' : 'denied');

/** Consent Mode v2 defaults. Must run before any Google tag loads. */
function initConsentMode(): void {
  const w = tagWindow();
  w.dataLayer = w.dataLayer ?? [];
  if (!w.gtag) {
    // gtag.js reads the pushed Arguments object, so this must stay a function, not an arrow.
    // eslint-disable-next-line prefer-rest-params
    w.gtag = function gtag() { w.dataLayer?.push(arguments); };
  }
  gtagCall('consent', 'default', {
    ad_storage: 'denied',
    ad_user_data: 'denied',
    ad_personalization: 'denied',
    analytics_storage: 'denied',
    wait_for_update: 500,
  });
}

function loadGoogleTag(): void {
  const id = TRACKING_IDS.GA_MEASUREMENT_ID || TRACKING_IDS.GOOGLE_ADS_ID;
  if (!id || loadedScripts.has('google-tag')) return;
  appendScript('google-tag', `https://www.googletagmanager.com/gtag/js?id=${encodeURIComponent(id)}`);
  gtagCall('js', new Date());
}

function configureGoogleAnalytics(): void {
  const id = TRACKING_IDS.GA_MEASUREMENT_ID;
  if (!id || configuredGoogleIds.has(id)) return;
  configuredGoogleIds.add(id);
  loadGoogleTag();
  // Google signals and ad personalisation stay off; GA is not linked to Google Ads.
  gtagCall('config', id, {
    allow_google_signals: false,
    allow_ad_personalization_signals: false,
  });
}

function configureGoogleAds(): void {
  const id = TRACKING_IDS.GOOGLE_ADS_ID;
  if (!id || configuredGoogleIds.has(id)) return;
  configuredGoogleIds.add(id);
  loadGoogleTag();
  gtagCall('config', id);
}

function loadMetaPixel(): void {
  const id = TRACKING_IDS.META_PIXEL_ID;
  if (!id || loadedScripts.has('meta-pixel')) return;
  const w = tagWindow();
  if (!w.fbq) {
    const stub = ((...args: unknown[]) => {
      stub.queue.push(args);
    }) as FbqStub;
    stub.queue = [];
    stub.loaded = true;
    stub.version = '2.0';
    w.fbq = stub;
  }
  appendScript('meta-pixel', 'https://connect.facebook.net/en_US/fbevents.js');
  w.fbq('consent', 'grant');
  w.fbq('init', id);
  w.fbq('track', 'PageView');
}

function loadTikTokPixel(): void {
  const id = TRACKING_IDS.TIKTOK_PIXEL_ID;
  if (!id || loadedScripts.has('tiktok-pixel')) return;
  const w = tagWindow();
  const ttq: unknown[] = w.ttq ?? [];
  w.ttq = ttq;
  appendScript('tiktok-pixel', `https://analytics.tiktok.com/i18n/pixel/events.js?sdkid=${encodeURIComponent(id)}&lib=ttq`);
  ttq.push(['load', id]);
  ttq.push(['page']);
}

/** Loads the tags allowed by the given purposes. Tags without an ID do nothing. */
export function applyConsent(purposes: ConsentPurposes): void {
  initConsentMode();
  gtagCall('consent', 'update', {
    analytics_storage: grant(purposes.analytics),
    ad_storage: grant(purposes.advertising),
    ad_user_data: grant(purposes.advertising),
    ad_personalization: grant(purposes.advertising),
  });

  if (purposes.analytics) configureGoogleAnalytics();
  if (purposes.advertising) {
    configureGoogleAds();
    loadMetaPixel();
    loadTikTokPixel();
  }
}

/** Tells loaded tools that a category was withdrawn. */
function revokeTools(categories: ConsentCategory[]): void {
  const update: Record<string, 'denied'> = {};
  if (categories.includes('analytics')) update.analytics_storage = 'denied';
  if (categories.includes('advertising')) {
    update.ad_storage = 'denied';
    update.ad_user_data = 'denied';
    update.ad_personalization = 'denied';
  }
  if (Object.keys(update).length > 0) gtagCall('consent', 'update', update);
  if (categories.includes('advertising')) {
    tagWindow().fbq?.('consent', 'revoke');
  }
}

// ---------- Withdrawal cleanup ----------

function removePreferenceKeys(): void {
  try {
    for (let index = localStorage.length - 1; index >= 0; index -= 1) {
      const key = localStorage.key(index);
      if (key?.startsWith(PREFERENCE_KEY_PREFIX)) localStorage.removeItem(key);
    }
  } catch (error) {
    console.error('Failed to clear preference keys:', error);
  }
}

function cookieNames(): string[] {
  return document.cookie
    .split(';')
    .map((part) => part.split('=')[0].trim())
    .filter(Boolean);
}

/** Domains a first-party cookie may have been set on: host-only, then each parent domain. */
function candidateDomains(): string[] {
  const labels = window.location.hostname.split('.');
  const domains = [''];
  for (let index = 0; index < labels.length - 1; index += 1) {
    domains.push(`.${labels.slice(index).join('.')}`);
  }
  return domains;
}

function deleteCookie(name: string): void {
  for (const domain of candidateDomains()) {
    const domainPart = domain ? `; domain=${domain}` : '';
    document.cookie = `${name}=; expires=Thu, 01 Jan 1970 00:00:00 GMT; path=/${domainPart}`;
  }
}

function deleteCategoryCookies(category: 'analytics' | 'advertising'): void {
  const rule = COOKIES_BY_CATEGORY[category];
  for (const name of cookieNames()) {
    const matches =
      (rule.exact as readonly string[]).includes(name) ||
      (rule.prefixes as readonly string[]).some((prefix) => name.startsWith(prefix));
    if (matches) deleteCookie(name);
  }
}

/** Stops the tools for the given categories and deletes their stored items. */
export function withdrawCategories(categories: ConsentCategory[]): void {
  revokeTools(categories);
  if (categories.includes('preferences')) removePreferenceKeys();
  if (categories.includes('analytics')) deleteCategoryCookies('analytics');
  if (categories.includes('advertising')) deleteCategoryCookies('advertising');
}

// ---------- Saving a choice ----------

export interface CommitResult {
  /** True when a withdrawal happened; the caller should reload so loaded scripts stop running. */
  reloadRequired: boolean;
}

/** Saves a visitor's choice and applies it. Withdrawing a category reloads the page. */
export function commitConsent(next: ConsentPurposes): CommitResult {
  const previous = readStoredRecord();
  const withdrawn = previous
    ? CATEGORIES.filter((category) => previous[category] && !next[category])
    : [];

  snapshot = saveRecord(next);
  listeners.forEach((listener) => listener());

  if (withdrawn.length > 0) {
    withdrawCategories(withdrawn);
    window.location.reload();
    return { reloadRequired: true };
  }

  if (!next.preferences) removePreferenceKeys();
  applyConsent(next);
  return { reloadRequired: false };
}

/** Called once before React renders, so no tag loads before consent is known. */
export function initializeConsent(): void {
  initConsentMode();
  applyConsent(effectiveConsent());
}

// ---------- Preference reads and writes ----------

/** Reads an editor preference flag. Defaults to `fallback` when unset. */
export function readPreferenceFlag(storageKey: string, fallback: boolean): boolean {
  try {
    const raw = localStorage.getItem(storageKey);
    return raw === null ? fallback : raw !== 'false';
  } catch {
    return fallback;
  }
}

/** Stores an editor preference flag only while the Preferences category is on. */
export function writePreferenceFlag(storageKey: string, value: boolean): void {
  if (!effectiveConsent().preferences) return;
  try {
    localStorage.setItem(storageKey, String(value));
  } catch (error) {
    console.error('Failed to save preference:', error);
  }
}
