import { describe, expect, it } from 'vitest';
import { sanitizeResumePayload, toBackendDate } from '../payloadSanitizer';
import type { ResumeData } from '../../types/resume';

const base = {
  contactDetails: { fullName: 'A', address: '', city: '', postcode: '', phone: '', email: '', country: 'GB' },
  linkedinProfile: '',
  portfolioLinks: [],
  professionalSummary: '',
  skills: [],
  relevantCourseWork: '',
  references: [],
} as unknown as Partial<ResumeData>;

describe('toBackendDate', () => {
  it('omits empty and unset dates instead of sending ""', () => {
    expect(toBackendDate('')).toBeUndefined();
    expect(toBackendDate('   ')).toBeUndefined();
    expect(toBackendDate(undefined)).toBeUndefined();
    expect(toBackendDate('-01')).toBeUndefined();
  });

  it('keeps values that match the backend pattern', () => {
    expect(toBackendDate('2021-03')).toBe('2021-03');
    expect(toBackendDate('2021-03-01')).toBe('2021-03-01');
  });

  it('omits values that do not match the backend pattern', () => {
    expect(toBackendDate('March 2021')).toBeUndefined();
    expect(toBackendDate('2021/03')).toBeUndefined();
  });

  it('keeps the explicit Present marker only where allowed', () => {
    expect(toBackendDate('present', true)).toBe('present');
    expect(toBackendDate('present', false)).toBeUndefined();
  });
});

describe('sanitizeResumePayload', () => {
  it('drops blank work entries so the backend never sees workExperience[n].startDate ""', () => {
    const payload = sanitizeResumePayload({
      ...base,
      workExperience: [
        { id: '1', company: 'Acme', position: 'Dev', startDate: '2020-01-01', endDate: 'present', responsibilities: ['Built things', ''] },
        { id: '2', company: '', position: '', startDate: '', endDate: '', responsibilities: [''] },
      ],
    });

    expect(payload.workExperience).toHaveLength(1);
    expect(payload.workExperience?.[0]).toMatchObject({
      company: 'Acme',
      startDate: '2020-01-01',
      endDate: 'present',
      responsibilities: ['Built things'],
    });
  });

  it('keeps a partially filled work entry and omits its unset date', () => {
    const payload = sanitizeResumePayload({
      ...base,
      workExperience: [{ id: '1', company: 'Acme', position: 'Dev', startDate: '', endDate: '', responsibilities: [''] }],
    });
    const [entry] = payload.workExperience ?? [];
    expect(entry.company).toBe('Acme');
    expect('startDate' in entry).toBe(true);
    expect(entry.startDate).toBeUndefined();
    expect(JSON.parse(JSON.stringify(entry))).not.toHaveProperty('startDate');
  });

  it('removes blank education and certification placeholders and their empty dates', () => {
    const payload = sanitizeResumePayload({
      ...base,
      education: [
        { id: 'e1', institution: '', degree: '', startDate: '', endDate: '' },
        { id: 'e2', institution: 'Uni', degree: 'BSc', startDate: '2015-09', endDate: '2018-06' },
      ],
      certifications: [
        { id: 'c1', title: '', issuer: '', date: '' },
        { id: 'c2', title: 'AWS', issuer: 'Amazon', date: '' },
      ],
    });

    expect(payload.education).toHaveLength(1);
    expect(payload.education?.[0]).toMatchObject({ institution: 'Uni', startDate: '2015-09', endDate: '2018-06' });
    expect(payload.certifications).toHaveLength(1);
    expect(JSON.parse(JSON.stringify(payload.certifications?.[0]))).toEqual({ id: 'c2', title: 'AWS', issuer: 'Amazon' });
  });

  it('never sends builder-only tags', () => {
    const payload = sanitizeResumePayload({
      ...base,
      aiSkills: ['SQL'],
      workExperience: [{ id: '1', company: 'Acme', position: 'Dev', startDate: '2020-01', endDate: '2021-01', responsibilities: ['x'], aiResponsibilities: ['x'] }],
    });
    const json = JSON.parse(JSON.stringify(payload));
    expect(json).not.toHaveProperty('aiSkills');
    expect(json.workExperience[0]).not.toHaveProperty('aiResponsibilities');
  });

  it('does not mutate its input', () => {
    const input = {
      ...base,
      workExperience: [{ id: '1', company: '', position: '', startDate: '', endDate: '', responsibilities: [''] }],
    };
    sanitizeResumePayload(input);
    expect(input.workExperience).toHaveLength(1);
  });
});
