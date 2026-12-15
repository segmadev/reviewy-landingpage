import { USER_DRAFTS_KEY } from './builderDraftStorage';

const USER_LOCAL_STORAGE_PREFIX = 'rym_';

const USER_SESSION_STORAGE_KEYS = [
  'paymentTransactionId',
  'paymentTimestamp',
] as const;

/**
 * Removes the signed-in account's data from this browser: tokens, profile, CV drafts and
 * CV library. The backend holds the saved CVs, so nothing is lost for a registered user
 * who signs in again. Pre-sign-up anonymous drafts are not touched here.
 */
export function clearSignedInUserStorage(): void {
  try {
    for (let index = localStorage.length - 1; index >= 0; index -= 1) {
      const key = localStorage.key(index);
      if (key?.startsWith(USER_LOCAL_STORAGE_PREFIX)) {
        localStorage.removeItem(key);
      }
    }
    localStorage.removeItem(USER_DRAFTS_KEY);
  } catch (error) {
    console.error('Failed to clear signed-in user local storage:', error);
  }

  try {
    USER_SESSION_STORAGE_KEYS.forEach((key) => sessionStorage.removeItem(key));
  } catch (error) {
    console.error('Failed to clear signed-in user session storage:', error);
  }
}
