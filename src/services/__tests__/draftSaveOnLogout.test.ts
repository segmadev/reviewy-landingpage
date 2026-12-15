import { beforeEach, describe, expect, it, vi } from 'vitest';
import type { BuilderState } from '../../context/BuilderContext';
import { USER_DRAFTS_KEY } from '../builderDraftStorage';
import { savePendingDraftsBeforeLogout } from '../draftSaveOnLogout';
import { saveBuilderStep } from '../api';

vi.mock('../api', () => ({
  saveBuilderStep: vi.fn(),
}));

const saveMock = vi.mocked(saveBuilderStep);
const USER_ID = 'user-1';

function makeState(draftId: string, name: string): BuilderState {
  return {
    currentStep: 2,
    jobDescription: '',
    contactDetails: { fullName: name, email: '', phone: '', location: '', country: '' },
    linkedinProfile: '',
    portfolioLinks: [],
    workExperience: [],
    education: [],
    skills: [],
    professionalSummary: '',
    draftId,
    submittedCvId: undefined,
  } as unknown as BuilderState;
}

function storeDrafts(states: BuilderState[]) {
  const [first, ...rest] = states;
  const drafts = Object.fromEntries(
    rest.map((state) => [state.draftId, { savedAt: Date.now(), state }])
  );
  localStorage.setItem(
    USER_DRAFTS_KEY,
    JSON.stringify({ [USER_ID]: { savedAt: Date.now(), state: first, drafts } })
  );
}

describe('savePendingDraftsBeforeLogout', () => {
  beforeEach(() => {
    localStorage.clear();
    saveMock.mockReset();
  });

  it('saves each draft with progress and clears local copies once all saves succeed', async () => {
    storeDrafts([makeState('d1', 'Ada'), makeState('d2', 'Grace')]);
    saveMock.mockResolvedValue('server-id');

    const result = await savePendingDraftsBeforeLogout(USER_ID);

    expect(result).toEqual({ pending: 2, failed: 0 });
    expect(saveMock).toHaveBeenCalledTimes(2);
    const store = JSON.parse(localStorage.getItem(USER_DRAFTS_KEY) ?? '{}') as Record<string, unknown>;
    expect(store[USER_ID]).toBeUndefined();
  });

  it('keeps the local copies and reports the failures when a save is rejected', async () => {
    storeDrafts([makeState('d1', 'Ada'), makeState('d2', 'Grace')]);
    saveMock.mockRejectedValueOnce(new Error('Failed to save CV. Please try again.'));
    saveMock.mockResolvedValueOnce('server-id');

    const result = await savePendingDraftsBeforeLogout(USER_ID);

    expect(result).toEqual({ pending: 2, failed: 1 });
    // The account's drafts stay in the browser so the user can retry or keep them.
    expect(localStorage.getItem(USER_DRAFTS_KEY)).not.toBeNull();
  });

  it('does not save drafts without progress', async () => {
    const empty = { ...makeState('d1', ''), currentStep: 1 } as BuilderState;
    storeDrafts([empty]);

    const result = await savePendingDraftsBeforeLogout(USER_ID);

    expect(result).toEqual({ pending: 0, failed: 0 });
    expect(saveMock).not.toHaveBeenCalled();
  });

  it('does nothing when the account has no local drafts', async () => {
    const result = await savePendingDraftsBeforeLogout(USER_ID);
    expect(result).toEqual({ pending: 0, failed: 0 });
    expect(saveMock).not.toHaveBeenCalled();
  });
});
