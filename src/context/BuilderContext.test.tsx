import { act, render, renderHook } from '@testing-library/react';
import type { ReactNode } from 'react';
import { beforeEach, describe, expect, it } from 'vitest';
import { BuilderProvider, useBuilder } from './BuilderContext';
import { saveAnonymousDraft, getAnonymousDraft } from '../services/anonymousSession';
import { STORAGE_KEYS } from '../config/api.config';

const wrapper = ({ children }: { children: ReactNode }) => <BuilderProvider>{children}</BuilderProvider>;

const filledDraft = {
  draftId: 'old-draft',
  currentStep: 7,
  jobDescription: 'Old job',
  professionalSummary: 'Old summary',
  contactDetails: { fullName: 'PREVIOUS PERSON', address: '', city: '', postcode: '', phone: '', email: '', country: 'GB' },
  skills: ['OldSkill'],
};

describe('BuilderContext NEW_CV', () => {
  beforeEach(() => {
    localStorage.clear();
    sessionStorage.clear();
  });

  it('starts a blank CV at step 1 and does not keep the previous summary', () => {
    localStorage.setItem(STORAGE_KEYS.USER, 'undefined');
    const { result } = renderHook(() => useBuilder(), { wrapper });
    act(() => result.current.dispatch({ type: 'RESTORE_DRAFT', payload: { ...result.current.state, ...filledDraft } as never }));
    expect(result.current.state.currentStep).toBe(7);

    act(() => result.current.dispatch({ type: 'NEW_CV' }));

    expect(result.current.state.currentStep).toBe(1);
    expect(result.current.state.jobDescription).toBe('');
    expect(result.current.state.professionalSummary).toBe('');
    expect(result.current.state.skills).toEqual([]);
    expect(result.current.state.contactDetails.fullName).toBe('');
  });

  it('removes the saved anonymous draft so it does not come back after a reload', () => {
    localStorage.setItem(STORAGE_KEYS.USER, 'undefined');
    saveAnonymousDraft({ ...filledDraft, aiConversationId: null }, 'default');
    expect(getAnonymousDraft('default')).not.toBeNull();

    const { result } = renderHook(() => useBuilder(), { wrapper });
    act(() => result.current.dispatch({ type: 'NEW_CV' }));

    expect(getAnonymousDraft('default')).toBeNull();
  });

  it('renders children with a live builder state', () => {
    const { getByText } = render(
      <BuilderProvider>
        <Probe />
      </BuilderProvider>
    );
    expect(getByText('step:1')).toBeTruthy();
  });
});

function Probe() {
  const { state } = useBuilder();
  return <span>step:{state.currentStep}</span>;
}
