// Cookie consent configuration. Tracking IDs come from build-time env vars and stay empty
// until the owner provides them, so no tracking script loads without an ID.

export const CONSENT_STORAGE_KEY = 'reviewyme_cookie_consent_v1';

/** Raise this when cookies or purposes change. Records with an older version show the banner again. */
export const CONSENT_VERSION = 2;

/** A consent record older than this is treated as missing. */
export const CONSENT_MAX_AGE_MS = 365 * 24 * 60 * 60 * 1000;

/** Terms & Conditions version recorded with each new account. Bump when the Terms change. */
export const TERMS_VERSION = '1.0';

export const PREFERENCE_KEY_PREFIX = 'rym_pref_';

export const TRACKING_IDS = {
  GA_MEASUREMENT_ID: import.meta.env.VITE_GA_MEASUREMENT_ID || '',
  GOOGLE_ADS_ID: import.meta.env.VITE_GOOGLE_ADS_ID || '',
  META_PIXEL_ID: import.meta.env.VITE_META_PIXEL_ID || '',
  TIKTOK_PIXEL_ID: import.meta.env.VITE_TIKTOK_PIXEL_ID || '',
};

/**
 * First-party cookies to delete when a category is withdrawn, per the cookie guide.
 * Match on the name only; deletion uses the path and domain the cookie was set with.
 */
export const COOKIES_BY_CATEGORY = {
  analytics: { exact: ['_ga'], prefixes: ['_ga_'] },
  advertising: { exact: ['_fbp', '_fbc', '_ttp'], prefixes: ['_gcl_'] },
} as const;

export const OPEN_COOKIE_SETTINGS_EVENT = 'reviewyme:open-cookie-settings';
