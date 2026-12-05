import type { Certification, Education, ResumeData, WorkExperience } from '../types/resume';
import { isDateFieldComplete, isPresentDate, PRESENT_DATE } from '../utils/dateFields';

/** Backend date format: YYYY-MM or YYYY-MM-DD (see backend "must match" validation). */
export const BACKEND_DATE_PATTERN = /^\d{4}-\d{2}(-\d{2})?$/;

/**
 * Converts a builder date into a backend-valid value, or `undefined` so the key is omitted.
 * Empty strings must never reach the API: they fail the date pattern and produce 400s.
 */
export function toBackendDate(value: string | undefined, allowPresent = false): string | undefined {
  if (allowPresent && isPresentDate(value)) return PRESENT_DATE;
  const trimmed = value?.trim();
  if (!trimmed || !isDateFieldComplete(trimmed)) return undefined;
  return BACKEND_DATE_PATTERN.test(trimmed) ? trimmed : undefined;
}

const hasText = (value: string | undefined) => Boolean(value && value.trim().length > 0);

/** A work entry is kept when the user typed anything into it; fully blank placeholders are dropped. */
export function hasWorkContent(entry: WorkExperience): boolean {
  return (
    hasText(entry.position) ||
    hasText(entry.company) ||
    (entry.responsibilities ?? []).some(hasText) ||
    isDateFieldComplete(entry.startDate) ||
    isDateFieldComplete(entry.endDate)
  );
}

export function hasEducationContent(entry: Education): boolean {
  return (
    hasText(entry.institution) ||
    hasText(entry.degree) ||
    isDateFieldComplete(entry.startDate) ||
    isDateFieldComplete(entry.endDate)
  );
}

export function hasCertificationContent(entry: Certification): boolean {
  return hasText(entry.title) || hasText(entry.issuer) || isDateFieldComplete(entry.date);
}

/**
 * Builder-only fields and placeholder entries are removed before a payload leaves the app.
 * Unset dates are omitted rather than sent as "".
 */
export function sanitizeResumePayload<T extends Partial<ResumeData>>(data: T): T {
  const payload: Partial<ResumeData> = { ...data, aiSkills: undefined };

  if (data.workExperience) {
    payload.workExperience = data.workExperience
      .filter(hasWorkContent)
      .map((entry) => ({
        ...entry,
        responsibilities: (entry.responsibilities ?? []).filter(hasText),
        aiResponsibilities: undefined,
        startDate: toBackendDate(entry.startDate) as string,
        endDate: toBackendDate(entry.endDate, true) as string,
      })) as WorkExperience[];
  }

  if (data.education) {
    payload.education = data.education
      .filter(hasEducationContent)
      .map((entry) => ({
        ...entry,
        startDate: toBackendDate(entry.startDate) as string,
        endDate: toBackendDate(entry.endDate) as string,
      })) as Education[];
  }

  if (data.certifications) {
    payload.certifications = data.certifications
      .filter(hasCertificationContent)
      .map((entry) => ({
        ...entry,
        date: toBackendDate(entry.date) as string,
      })) as Certification[];
  }

  return payload as T;
}
