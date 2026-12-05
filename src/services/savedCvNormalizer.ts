import type { SavedCV } from '../types/resume';

const LIST_KEYS = [
  'skills', 'workExperience', 'education', 'certifications', 'references',
  'languages', 'awards', 'hobbies', 'portfolioLinks',
] as const;

const TEXT_KEYS = ['linkedinProfile', 'professionalSummary', 'relevantCourseWork', 'jobDescription'] as const;

/** Null or non-string values become "" so date inputs and string helpers never receive null. */
const asText = (value: unknown): string => (typeof value === 'string' ? value : value == null ? '' : String(value));

const asList = (value: unknown): string[] => (Array.isArray(value) ? value.map(asText) : []);

function asWorkEntry(value: unknown) {
  const e = (value ?? {}) as Record<string, unknown>;
  return {
    ...e,
    id: asText(e.id),
    company: asText(e.company),
    position: asText(e.position),
    startDate: asText(e.startDate),
    endDate: asText(e.endDate),
    responsibilities: asList(e.responsibilities),
  };
}

function asEducationEntry(value: unknown) {
  const e = (value ?? {}) as Record<string, unknown>;
  return {
    ...e,
    id: asText(e.id),
    institution: asText(e.institution),
    degree: asText(e.degree),
    startDate: asText(e.startDate),
    endDate: asText(e.endDate),
  };
}

function asCertificationEntry(value: unknown) {
  const e = (value ?? {}) as Record<string, unknown>;
  return {
    ...e,
    id: asText(e.id),
    title: asText(e.title),
    issuer: asText(e.issuer),
    date: asText(e.date),
  };
}

/**
 * Makes a backend CV safe to render. Every list becomes an array, so an optional section the
 * response omits is not dropped from the preview or the download. When `fallback` (the same CV from
 * this device's draft) has the section, its value is used.
 */
export function normalizeSavedCV(raw: Partial<SavedCV>, fallback?: object | null): SavedCV {
  const local = (fallback ?? {}) as Record<string, unknown>;
  const source = raw as Record<string, unknown>;

  const list = (key: string): unknown[] => {
    if (Array.isArray(source[key])) return source[key] as unknown[];
    if (Array.isArray(local[key])) return local[key] as unknown[];
    return [];
  };

  const text = (key: string): string => {
    const value = source[key] ?? local[key];
    return typeof value === 'string' ? value : '';
  };

  const contactSource = (source.contactDetails ?? local.contactDetails ?? {}) as Record<string, unknown>;
  const toggles = (source.toggles ?? local.toggles ?? {}) as Partial<SavedCV['toggles']>;

  const normalized: Record<string, unknown> = {
    ...source,
    id: typeof source.id === 'string' ? source.id : String(local.id ?? local.draftId ?? ''),
    name: typeof source.name === 'string' ? source.name : '',
    templateId: typeof source.templateId === 'string' ? source.templateId : (typeof local.templateId === 'string' ? local.templateId : 'classic'),
    templateCustomizations: (source.templateCustomizations ?? local.templateCustomizations ?? {}) as SavedCV['templateCustomizations'],
    contactDetails: {
      fullName: '', address: '', city: '', postcode: '', phone: '', email: '', country: 'GB',
      ...contactSource,
    },
    toggles: {
      languages: false, certifications: false, awards: false, hobbies: false, references: false,
      ...toggles,
    },
    createdAt: typeof source.createdAt === 'string' ? source.createdAt : new Date().toISOString(),
    updatedAt: typeof source.updatedAt === 'string' ? source.updatedAt : new Date().toISOString(),
    isDraft: typeof source.isDraft === 'boolean' ? source.isDraft : true,
  };

  for (const key of LIST_KEYS) normalized[key] = list(key);
  for (const key of TEXT_KEYS) normalized[key] = text(key);

  normalized.workExperience = (normalized.workExperience as unknown[]).map(asWorkEntry);
  normalized.education = (normalized.education as unknown[]).map(asEducationEntry);
  normalized.certifications = (normalized.certifications as unknown[]).map(asCertificationEntry);
  normalized.skills = (normalized.skills as unknown[]).map(asText);
  normalized.languages = (normalized.languages as unknown[]).map(asText);
  normalized.awards = (normalized.awards as unknown[]).map(asText);
  normalized.hobbies = (normalized.hobbies as unknown[]).map(asText);
  normalized.portfolioLinks = (normalized.portfolioLinks as unknown[]).map(asText);

  return normalized as unknown as SavedCV;
}
