import { describe, expect, it } from 'vitest';
import { normalizeSavedCV } from '../savedCvNormalizer';

describe('normalizeSavedCV', () => {
  it('turns missing optional sections into empty lists so they are not dropped silently', () => {
    const cv = normalizeSavedCV({ id: 'c1', name: 'CV' } as never);
    expect(cv.languages).toEqual([]);
    expect(cv.awards).toEqual([]);
    expect(cv.hobbies).toEqual([]);
    expect(cv.certifications).toEqual([]);
    expect(cv.workExperience).toEqual([]);
  });

  it('keeps sections the backend returned', () => {
    const cv = normalizeSavedCV({
      id: 'c1',
      languages: ['English', 'French'],
      awards: ['Award'],
      hobbies: ['Chess'],
      certifications: [{ id: 'x', title: 'PRINCE2', issuer: 'AXELOS', date: '2020-03-01' }],
    } as never);
    expect(cv.languages).toEqual(['English', 'French']);
    expect(cv.awards).toEqual(['Award']);
    expect(cv.hobbies).toEqual(['Chess']);
    expect(cv.certifications).toHaveLength(1);
  });

  it('falls back to this device\'s draft for a section the backend omitted', () => {
    const draft = { draftId: 'c1', languages: ['German'], hobbies: ['Cycling'], awards: [] };
    const cv = normalizeSavedCV({ id: 'c1', languages: undefined, hobbies: undefined } as never, draft);
    expect(cv.languages).toEqual(['German']);
    expect(cv.hobbies).toEqual(['Cycling']);
  });

  it('prefers the backend value over the local draft when both exist', () => {
    const cv = normalizeSavedCV({ id: 'c1', languages: ['English'] } as never, { languages: ['German'] });
    expect(cv.languages).toEqual(['English']);
  });

  it('fills contact details and text fields with safe defaults', () => {
    const cv = normalizeSavedCV({ id: 'c1', contactDetails: { fullName: 'A' } } as never);
    expect(cv.contactDetails).toMatchObject({ fullName: 'A', email: '', country: 'GB' });
    expect(cv.professionalSummary).toBe('');
    expect(cv.linkedinProfile).toBe('');
  });

  it('turns null dates and names into strings so month pickers and helpers do not crash', () => {
    const cv = normalizeSavedCV({
      id: 'c1',
      workExperience: [{ id: 'w', company: null, position: 'Dev', startDate: null, endDate: '2021-05-01', responsibilities: null }],
      education: [{ id: 'e', institution: 'Uni', degree: null, startDate: undefined, endDate: null }],
      certifications: [{ id: 'c', title: 'PRINCE2', issuer: null, date: null }],
    } as never);
    expect(cv.workExperience[0]).toMatchObject({ company: '', startDate: '', endDate: '2021-05-01', responsibilities: [] });
    expect(cv.education[0]).toMatchObject({ institution: 'Uni', degree: '', startDate: '', endDate: '' });
    expect(cv.certifications[0]).toMatchObject({ title: 'PRINCE2', issuer: '', date: '' });
    // every value the month input slices must now be a string
    for (const w of cv.workExperience) expect(typeof w.startDate.slice(0, 7)).toBe('string');
  });
});
