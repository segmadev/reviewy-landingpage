import { useRef, useState } from 'react';
import { motion, AnimatePresence } from 'framer-motion';
import { Plus, Trash2, Sparkles, Check, X, AlertCircle } from 'lucide-react';
import { Button } from '../../ui/Button';
import { useBuilder, useBuilderField } from '../../../context/BuilderContext';
import { useToast } from '../../../context/ToastContext';
import { getAIBulletPoints } from '../../../services/api';
import { useCVSuggestions } from '../../../hooks/useCVSuggestions';
import { usePaymentGate } from '../../../hooks/usePaymentGate';
import PaymentModal from '../../PaymentModal';
import type { WorkExperience } from '../../../types/resume';
import { isDateFieldComplete, isPresentDate, monthInputToDate, PRESENT_DATE } from '../../../utils/dateFields';
import { useAIConversation } from '../../../hooks/useAIConversation';
import { useSaveAndContinue } from '../../../hooks/useSaveAndContinue';
import { createEntityId } from '../../../utils/entityIds';
import { useUndoRemoval } from '../../../hooks/useUndoRemoval';
import UndoRemovalToast from '../UndoRemovalToast';
import SourceBadge, { type ContentSource } from '../SourceBadge';

function newEntry(): WorkExperience {
  return { id: createEntityId(), company: '', position: '', startDate: '', endDate: '', responsibilities: [''] };
}

const isAIBullet = (entry: WorkExperience, text: string) => (entry.aiResponsibilities ?? []).includes(text);

function withoutBullet(entry: WorkExperience, idx: number): WorkExperience {
  const removed = entry.responsibilities[idx];
  const remaining = entry.responsibilities.filter((_, i) => i !== idx);
  return {
    ...entry,
    responsibilities: remaining.length > 0 ? remaining : [''],
    aiResponsibilities: (entry.aiResponsibilities ?? []).filter((t) => t !== removed),
  };
}

function withBullet(entry: WorkExperience, idx: number, text: string, wasAI: boolean): WorkExperience {
  const current =
    entry.responsibilities.length === 1 && entry.responsibilities[0] === ''
      ? []
      : [...entry.responsibilities];
  current.splice(Math.min(idx, current.length), 0, text);
  return {
    ...entry,
    responsibilities: current,
    aiResponsibilities: wasAI ? [...(entry.aiResponsibilities ?? []), text] : entry.aiResponsibilities,
  };
}

export default function Step3WorkHistory() {
  const { state, prevStep } = useBuilder();
  const { saveAndContinue, isSaving } = useSaveAndContinue();
  const { suggestions } = useCVSuggestions();
  const { error: showError } = useToast();
  const paymentGate = usePaymentGate();
  const { conversationId, rememberConversation } = useAIConversation();
  const [emptyEntries] = useState(() => [newEntry()]);
  const [entries, setEntries] = useBuilderField('workExperience', emptyEntries);
  const [aiTarget, setAiTarget] = useState<string | null>(null);
  const [aiBullets, setAiBullets] = useState<string[]>([]);
  const [aiLoading, setAiLoading] = useState(false);
  const aiInFlight = useRef(false);


  const update = (id: string, patch: Partial<WorkExperience>) =>
    setEntries((prev) => prev.map((e) => (e.id === id ? { ...e, ...patch } : e)));

  const updateBullet = (id: string, idx: number, val: string) =>
    setEntries((prev) =>
      prev.map((e) =>
        e.id === id
          ? { ...e, responsibilities: e.responsibilities.map((r, i) => (i === idx ? val : r)) }
          : e
      )
    );

  const addBullet = (id: string) =>
    setEntries((prev) =>
      prev.map((e) => (e.id === id ? { ...e, responsibilities: [...e.responsibilities, ''] } : e))
    );

  const undo = useUndoRemoval();

  const removeBullet = (id: string, idx: number) => {
    const entry = entries.find((e) => e.id === id);
    const text = entry?.responsibilities[idx];
    if (!entry || text === undefined) return;

    const wasAI = isAIBullet(entry, text);
    setEntries((prev) => prev.map((e) => (e.id === id ? withoutBullet(e, idx) : e)));

    if (text.trim().length === 0) return;
    const preview = text.length > 48 ? `${text.slice(0, 48).trimEnd()}…` : text;
    undo.register(preview, () =>
      setEntries((prev) => prev.map((e) => (e.id === id ? withBullet(e, idx, text, wasAI) : e)))
    );
  };

  const requestAI = async (id: string) => {
    // Ignore repeat clicks while a request is running, so one click = one backend call.
    if (aiInFlight.current) return;

    setAiTarget(id);

    // Find the specific entry the user clicked — only send that entry to the AI
    // so the response is contextually relevant to that position, not position 1.
    const targetEntry = entries.find((e) => e.id === id);
    if (!targetEntry) return;

    aiInFlight.current = true;
    setAiLoading(true);
    setAiBullets([]);
    try {
      await paymentGate.gateAIFeature(
        'Key Achievements / Responsibilities',
        () => getAIBulletPoints(state.jobDescription, [targetEntry], conversationId),
        'workExperience',
        (response) => {
          setAiBullets(response.items);
          rememberConversation(response.conversationId);
        }
      );
    } finally {
      aiInFlight.current = false;
      setAiLoading(false);
    }
  };

  const acceptBullet = (id: string, bullet: string) => {
    setEntries((prev) =>
      prev.map((e) =>
        e.id === id
          ? {
              ...e,
              responsibilities: [...e.responsibilities.filter(Boolean), bullet],
              aiResponsibilities: [...(e.aiResponsibilities ?? []), bullet],
            }
          : e
      )
    );
    setAiBullets((prev) => prev.filter((b) => b !== bullet));
  };

  const handleNext = () => {
    // Validate positions: if job title is filled, require company and achievements
    const errors: string[] = [];
    entries.forEach((entry, idx) => {
      const posIdx = idx + 1;
      const hasPosition = entry.position?.trim().length > 0;
      const hasCompany = entry.company?.trim().length > 0;
      const hasResponsibilities = entry.responsibilities.some((r) => r?.trim().length > 0);
      const hasStartDate = isDateFieldComplete(entry.startDate);
      const hasEndDate = isDateFieldComplete(entry.endDate);

      // Only validate if job title is filled (incomplete entries are skipped)
      if (hasPosition) {
        if (!hasCompany) errors.push(`Position ${posIdx}: Employer & Location is required`);
        if (!hasStartDate) errors.push(`Position ${posIdx}: Start Date is required`);
        if (!hasEndDate) errors.push(`Position ${posIdx}: End Date is required`);
        if (!hasResponsibilities) errors.push(`Position ${posIdx}: At least one Key Achievement/Responsibility is required`);
      }
    });

    if (errors.length > 0) {
      showError('Please complete all required fields in each position');
      return;
    }

    // Drafts retain partially entered positions, even when they are not ready for export.
    void saveAndContinue();
  };

  return (
    <>
    <motion.div
      key="step3"
      initial={{ opacity: 0, x: 20 }}
      animate={{ opacity: 1, x: 0 }}
      exit={{ opacity: 0, x: -20 }}
      className="max-w-xl"
    >
      <h2 className="text-3xl font-bold text-gray-900 mb-1">Work History</h2>
      <p className="text-gray-500 text-sm leading-relaxed mb-6">Add your most recent positions first.</p>

      <div className="space-y-6">
        {entries.map((entry, entryIdx) => {
          const hasPosition = entry.position?.trim().length > 0;
          const hasCompany = entry.company?.trim().length > 0;
          const hasResponsibilities = entry.responsibilities.some((r) => r?.trim().length > 0);
          const hasStartDate = isDateFieldComplete(entry.startDate);
          const hasEndDate = isDateFieldComplete(entry.endDate);

          // Show error only if job title is filled but achievements or company are missing
          const isInvalid = hasPosition && (!hasCompany || !hasStartDate || !hasEndDate || !hasResponsibilities);
          const borderColor = isInvalid ? 'border-red-200' : 'border-gray-100';
          const bgColor = isInvalid ? 'bg-red-50/50' : 'bg-gray-50';

          return (
            <div key={entry.id} className={`rounded-xl p-4 border ${borderColor} ${bgColor} transition-colors`}>
              <div className="flex justify-between items-start mb-3">
                <div className="flex items-center gap-2">
                  <span className="text-xs font-semibold text-gray-500 uppercase tracking-wide">
                    Position {entryIdx + 1}
                  </span>
                  {isInvalid && (
                    <motion.div
                      initial={{ opacity: 0, scale: 0.8 }}
                      animate={{ opacity: 1, scale: 1 }}
                      className="flex items-center gap-1 px-2 py-0.5 rounded-md bg-red-100"
                    >
                      <AlertCircle className="w-3 h-3 text-red-600" />
                      <span className="text-[10px] font-semibold text-red-600">Incomplete</span>
                    </motion.div>
                  )}
                </div>
                {entries.length > 1 && (
                  <button
                    onClick={() => setEntries((prev) => prev.filter((e) => e.id !== entry.id))}
                    className="text-gray-400 hover:text-danger transition-colors"
                  >
                    <Trash2 className="w-4 h-4" />
                  </button>
                )}
              </div>

              <div className="grid grid-cols-2 gap-3 mb-3">
                <div className="col-span-2">
                  <label className="block text-xs font-medium text-gray-600 mb-1">Job Title</label>
                  <input
                    type="text"
                    placeholder="Senior Software Engineer"
                    value={entry.position}
                    onChange={(e) => update(entry.id, { position: e.target.value })}
                    className="w-full px-3 py-2 rounded-lg bg-white border border-gray-200 focus:border-primary focus:outline-none text-sm"
                  />
                </div>
                <div className="col-span-2">
                  <label className="block text-xs font-medium text-gray-600 mb-1">Employer & Location</label>
                  <input
                    type="text"
                    placeholder="Global Fintech Hub (London)"
                    value={entry.company}
                    onChange={(e) => update(entry.id, { company: e.target.value })}
                    className="w-full px-3 py-2 rounded-lg bg-white border border-gray-200 focus:border-primary focus:outline-none text-sm"
                  />
                </div>
                <div>
                  <label className="block text-xs font-medium text-gray-600 mb-1">Start Date <span className="text-red-500">*</span></label>
                  <input
                    type="month"
                    value={entry.startDate.slice(0, 7)}
                    onChange={(e) => update(entry.id, { startDate: monthInputToDate(e.target.value) })}
                    max={new Date().toISOString().slice(0, 7)}
                    required
                    className="w-full px-3 py-2 rounded-lg bg-white border border-gray-200 focus:border-primary focus:outline-none text-sm"
                  />
                </div>
                <div>
                  <label className="block text-xs font-medium text-gray-600 mb-1">End Date <span className="text-red-500">*</span></label>
                  <input
                    type="month"
                    value={isPresentDate(entry.endDate) ? '' : entry.endDate.slice(0, 7)}
                    onChange={(e) => update(entry.id, { endDate: monthInputToDate(e.target.value) })}
                    max={new Date().toISOString().slice(0, 7)}
                    disabled={isPresentDate(entry.endDate)}
                    required={!isPresentDate(entry.endDate)}
                    className="w-full px-3 py-2 rounded-lg bg-white border border-gray-200 focus:border-primary focus:outline-none text-sm disabled:bg-gray-100 disabled:text-gray-400 disabled:cursor-not-allowed"
                  />
                  <label className="mt-2 inline-flex cursor-pointer items-center gap-1.5 text-xs font-medium text-gray-600">
                    <input
                      type="checkbox"
                      checked={isPresentDate(entry.endDate)}
                      onChange={(e) => update(entry.id, { endDate: e.target.checked ? PRESENT_DATE : '' })}
                      className="h-3.5 w-3.5 accent-primary"
                    />
                    Present
                  </label>
                </div>
              </div>

              {/* Responsibilities */}
              <div className="mb-3">
                <label className="block text-xs font-medium text-gray-600 mb-2">
                  Key Achievements / Responsibilities
                  <span className="text-red-500 ml-1">*</span>
                </label>
                <div className="space-y-2">
                  {entry.responsibilities.map((r, ri) => {
                    const source: ContentSource = isAIBullet(entry, r) ? 'ai' : 'user';
                    return (
                      <div key={ri} className="flex gap-2 items-start">
                        <span className="text-primary mt-2.5 text-xs shrink-0">▪</span>
                        <div className="flex-1 min-w-0 space-y-1.5">
                          <div className="flex items-center justify-between gap-2">
                            {r.trim().length > 0 ? <SourceBadge source={source} /> : <span />}
                            <button
                              type="button"
                              onClick={() => removeBullet(entry.id, ri)}
                              aria-label="Remove this bullet point"
                              className="inline-flex items-center gap-1 text-xs text-gray-400 hover:text-red-600 transition-colors"
                            >
                              <Trash2 aria-hidden="true" className="w-3 h-3" />
                              Remove
                            </button>
                          </div>
                          <textarea
                            value={r}
                            onChange={(e) => updateBullet(entry.id, ri, e.target.value)}
                            placeholder="Describe your key achievements and experience honestly. This may include previous employment, volunteer work, relevant school projects, or online courses, provided they relate to the position you are applying for."
                            rows={5}
                            className="w-full px-3 py-2 rounded-lg bg-white border border-gray-200 focus:border-primary focus:outline-none text-sm resize-none overflow-hidden"
                          />
                        </div>
                      </div>
                    );
                  })}
                </div>
                <button
                  onClick={() => addBullet(entry.id)}
                  className="mt-2 text-xs text-primary hover:underline flex items-center gap-1"
                >
                  <Plus className="w-3 h-3" /> Add bullet point
                </button>
              </div>

              {/* AI Tailoring Button */}
              <button
                onClick={() => requestAI(entry.id)}
                disabled={aiLoading}
                aria-busy={aiLoading && aiTarget === entry.id}
                className="flex items-center gap-2 text-xs font-medium text-primary border border-primary/30 bg-mint-50 px-3 py-1.5 rounded-lg hover:bg-primary hover:text-white transition-colors disabled:cursor-not-allowed disabled:opacity-60 disabled:hover:bg-mint-50 disabled:hover:text-primary"
              >
                {aiLoading && aiTarget === entry.id ? (
                  <>
                    <motion.div
                      animate={{ rotate: 360 }}
                      transition={{ duration: 1, repeat: Infinity, ease: 'linear' }}
                      className="w-3.5 h-3.5 border-2 border-primary border-t-transparent rounded-full"
                    />
                    Getting suggestions…
                  </>
                ) : (
                  <>
                    <Sparkles className="w-3.5 h-3.5" />
                    AI Tailoring — suggest bullets
                  </>
                )}
              </button>

              {/* AI Popup */}
              <AnimatePresence>
                {aiTarget === entry.id && (
                  <motion.div
                    initial={{ opacity: 0, y: 8 }}
                    animate={{ opacity: 1, y: 0 }}
                    exit={{ opacity: 0, y: 8 }}
                    className="mt-3 bg-white border border-primary/20 rounded-xl p-4 shadow-md"
                  >
                    <div className="flex items-center gap-2 mb-3">
                      <Sparkles className="w-4 h-4 text-primary" />
                      <span className="text-sm font-semibold text-gray-900">AI Suggested Bullets</span>
                      <button
                        onClick={() => { setAiTarget(null); setAiBullets([]); }}
                        className="ml-auto text-gray-400 hover:text-gray-600"
                      >
                        <X className="w-4 h-4" />
                      </button>
                    </div>
                    {aiLoading ? (
                      <div className="flex items-center gap-2 text-sm text-gray-500 py-2">
                        <motion.div
                          animate={{ rotate: 360 }}
                          transition={{ duration: 1, repeat: Infinity, ease: 'linear' }}
                          className="w-4 h-4 border-2 border-primary border-t-transparent rounded-full"
                        />
                        AI is generating tailored bullets…
                      </div>
                    ) : (
                      <div className="space-y-2">
                        {aiBullets.map((bullet) => (
                          <div key={bullet} className="flex items-start gap-2 p-2 rounded-lg bg-gray-50 hover:bg-mint-50 transition-colors">
                            <p className="flex-1 text-xs text-gray-700">{bullet}</p>
                            <div className="flex gap-1 shrink-0">
                              <button
                                onClick={() => acceptBullet(entry.id, bullet)}
                                className="p-1 rounded-md bg-primary text-white hover:bg-primary-hover"
                                title="Accept"
                              >
                                <Check className="w-3 h-3" />
                              </button>
                              <button
                                onClick={() => setAiBullets((prev) => prev.filter((b) => b !== bullet))}
                                className="p-1 rounded-md bg-gray-200 text-gray-500 hover:bg-gray-300"
                                title="Reject"
                              >
                                <X className="w-3 h-3" />
                              </button>
                            </div>
                          </div>
                        ))}
                        {aiBullets.length === 0 && (
                          <p className="text-xs text-gray-400 text-center py-2">All suggestions used!</p>
                        )}
                      </div>
                    )}
                  </motion.div>
                )}
              </AnimatePresence>
            </div>
          );
        })}
      </div>

      {/* Suggestions from past CVs */}
      {suggestions.workExperiences.length > 0 && (
        <motion.div
          initial={{ opacity: 0, y: -10 }}
          animate={{ opacity: 1, y: 0 }}
          className="mt-6 p-4 rounded-lg border border-primary/20 bg-mint-50"
        >
          <div className="flex items-start gap-2 mb-3">
            <Sparkles className="w-5 h-5 text-primary flex-shrink-0 mt-0.5" />
            <div className="flex-1">
              <p className="text-sm font-semibold text-gray-900">Relevant Work Experience</p>
              <p className="text-xs text-gray-600 mt-1">Select past roles that match this job target. Click to add them quickly.</p>
            </div>
          </div>
          <div className="space-y-2">
            {suggestions.workExperiences.slice(0, 3).map((exp, idx) => (
              <button
                key={idx}
                onClick={() => {
                  setEntries((prev) => [...prev, {
                    id: createEntityId(),
                    position: exp.position,
                    company: exp.company,
                    startDate: exp.startDate,
                    endDate: exp.endDate,
                    responsibilities: exp.responsibilities,
                  }]);
                }}
                className="w-full text-left p-2 rounded-lg bg-white hover:bg-gray-50 transition-colors border border-gray-200"
              >
                <p className="text-sm font-medium text-gray-900">{exp.position}</p>
                <p className="text-xs text-gray-600">{exp.company}</p>
              </button>
            ))}
          </div>
        </motion.div>
      )}

      <button
        onClick={() => setEntries((prev) => [...prev, newEntry()])}
        className="mt-4 flex items-center gap-2 text-sm text-primary hover:underline font-medium"
      >
        <Plus className="w-4 h-4" /> Add another position
      </button>

      <div className="flex justify-between mt-8 pb-6 lg:pb-0 gap-3">
        <Button variant="outline" size="md" onClick={prevStep} className="hidden lg:inline-flex">← Previous</Button>
        <Button size="lg" onClick={handleNext} loading={isSaving} className="w-full lg:w-auto">Save & Continue →</Button>
      </div>

      <PaymentModal
        isOpen={paymentGate.showPaymentModal}
        onClose={paymentGate.closePaymentModal}
        onPaymentSuccess={paymentGate.retryAfterPayment}
        aiFeatureName={paymentGate.aiFeatureName}
        requiredCredits={paymentGate.requiredCredits}
        hasPendingRetry={paymentGate.hasPendingRequest}
      />
    </motion.div>
    <UndoRemovalToast pending={undo.pending} onUndo={undo.undo} onDismiss={undo.dismiss} />
    </>
  );
}
