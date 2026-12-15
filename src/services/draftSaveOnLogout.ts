import { saveBuilderStep } from './api';
import { clearBuilderDraft, getPendingDraftStates } from './builderDraftStorage';

export interface DraftSaveResult {
  /** CV drafts with progress that were sent to the server. */
  pending: number;
  /** Drafts the server did not confirm. Their local copies are kept. */
  failed: number;
}

/**
 * Saves this account's local CV changes to the server before logout.
 * A local copy is removed only after the server confirms it. If any save fails, the local
 * copies that remain are left for the caller to warn about.
 */
export async function savePendingDraftsBeforeLogout(userId: string): Promise<DraftSaveResult> {
  const pending = getPendingDraftStates(userId);
  let failed = 0;

  for (const state of pending) {
    try {
      await saveBuilderStep(state.submittedCvId || '', state);
      if (state.draftId) clearBuilderDraft(userId, state.draftId);
    } catch (error) {
      failed += 1;
      console.error('Failed to save CV before logout:', error);
    }
  }

  // Remove the account's remaining local drafts only when nothing is left unsaved.
  if (failed === 0) clearBuilderDraft(userId);

  return { pending: pending.length, failed };
}
