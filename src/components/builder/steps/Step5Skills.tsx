import { useRef, useState } from 'react';
import { motion, AnimatePresence } from 'framer-motion';
import { Sparkles, X, Plus } from 'lucide-react';
import { Button } from '../../ui/Button';
import { useBuilder, useBuilderField, useBuilderInput } from '../../../context/BuilderContext';
import { useToast } from '../../../context/ToastContext';
import { getAISkillSuggestions } from '../../../services/api';
import { useCVSuggestions } from '../../../hooks/useCVSuggestions';
import { usePaymentGate } from '../../../hooks/usePaymentGate';
import PaymentModal from '../../PaymentModal';
import { useAIConversation } from '../../../hooks/useAIConversation';
import { useSaveAndContinue } from '../../../hooks/useSaveAndContinue';
import { useUndoRemoval } from '../../../hooks/useUndoRemoval';
import UndoRemovalToast from '../UndoRemovalToast';
import SourceBadge, { type ContentSource } from '../SourceBadge';

export default function Step5Skills() {
  const { state, prevStep } = useBuilder();
  const { saveAndContinue, isSaving } = useSaveAndContinue();
  const { error: showError } = useToast();
  const { suggestions: cvSuggestions } = useCVSuggestions();
  const paymentGate = usePaymentGate();
  const { conversationId, rememberConversation } = useAIConversation();
  const [skills, setSkills] = useBuilderField('skills');
  const [aiSkills, setAiSkills] = useBuilderField('aiSkills');
  const aiSkillList = aiSkills ?? [];
  const undo = useUndoRemoval();
  const [suggestions, setSuggestions] = useState<string[]>([]);
  const [reasoning, setReasoning] = useState('');
  const [loadingSuggestions, setLoadingSuggestions] = useState(false);
  const suggestionsInFlight = useRef(false);
  const [custom, setCustom] = useBuilderInput('skill');


  // Runs only from the "Get Suggestions" click, through the same credit gate as every AI feature.
  const loadAISuggestions = async () => {
    if (!state.jobDescription) {
      showError('Please complete Step 1 (Job Targeting) first');
      return;
    }
    // Ignore repeat clicks while a request is running, so one click = one backend call.
    if (suggestionsInFlight.current) return;

    suggestionsInFlight.current = true;
    setLoadingSuggestions(true);
    try {
      await paymentGate.gateAIFeature(
        'Skills',
        () => getAISkillSuggestions(state.jobDescription, skills, conversationId),
        'skills',
        (response) => {
          setSuggestions(response.items.filter((s) => !skills.includes(s)));
          setReasoning(response.reasoning);
          rememberConversation(response.conversationId);
        }
      );
    } finally {
      suggestionsInFlight.current = false;
      setLoadingSuggestions(false);
    }
  };

  const addSkill = (skill: string, source: ContentSource = 'user') => {
    if (skills.includes(skill)) return;
    setSkills((prev) => [...prev, skill]);
    if (source === 'ai') setAiSkills((prev) => [...(prev ?? []), skill]);
    setSuggestions((prev) => prev.filter((s) => s !== skill));
  };

  const removeSkill = (skill: string) => {
    const wasAI = aiSkillList.includes(skill);
    const index = skills.indexOf(skill);
    setSkills((prev) => prev.filter((s) => s !== skill));
    setAiSkills((prev) => (prev ?? []).filter((s) => s !== skill));
    if (wasAI) setSuggestions((prev) => [...prev, skill]);

    undo.register(skill, () => {
      setSkills((prev) => {
        if (prev.includes(skill)) return prev;
        const next = [...prev];
        next.splice(Math.min(index, next.length), 0, skill);
        return next;
      });
      if (wasAI) setAiSkills((prev) => [...(prev ?? []).filter((s) => s !== skill), skill]);
      setSuggestions((prev) => prev.filter((s) => s !== skill));
    });
  };

  const addCustom = () => {
    const trimmed = custom.trim();
    if (trimmed && !skills.includes(trimmed)) {
      addSkill(trimmed);
      setCustom('');
    }
  };

  const handleNext = () => {
    void saveAndContinue();
  };

  return (
    <>
    <motion.div
      key="step5"
      initial={{ opacity: 0, x: 20 }}
      animate={{ opacity: 1, x: 0 }}
      exit={{ opacity: 0, x: -20 }}
      className="max-w-xl"
    >
      <h2 className="text-3xl font-bold text-gray-900 mb-1">Skills</h2>
      <p className="text-gray-500 text-sm leading-relaxed mb-6">Add the skills that best represent your expertise.</p>

      {/* Current skills */}
      <div className="mb-6">
        <div className="flex items-center justify-between gap-2 mb-3">
          <label className="block text-sm font-medium text-gray-700">Your Skills</label>
          {skills.length > 0 && (
            <div className="flex items-center gap-2">
              <SourceBadge source="user" userLabel="Added by you" />
              <SourceBadge source="ai" />
            </div>
          )}
        </div>
        <div className="min-h-[60px] p-3 rounded-xl bg-gray-50 border border-gray-200 flex flex-wrap gap-2">
          <AnimatePresence>
            {skills.map((skill) => {
              const isAI = aiSkillList.includes(skill);
              return (
                <motion.span
                  key={skill}
                  initial={{ opacity: 0, scale: 0.8 }}
                  animate={{ opacity: 1, scale: 1 }}
                  exit={{ opacity: 0, scale: 0.8 }}
                  className={`inline-flex items-center gap-1.5 px-3 py-1 rounded-full text-xs font-medium ${
                    isAI
                      ? 'bg-white border border-primary/40 text-primary'
                      : 'bg-primary text-white'
                  }`}
                >
                  {isAI && <Sparkles aria-hidden="true" className="w-3 h-3" />}
                  {skill}
                  <button
                    type="button"
                    onClick={() => removeSkill(skill)}
                    aria-label={`Remove ${skill}`}
                    className="hover:opacity-70"
                  >
                    <X className="w-3 h-3" />
                  </button>
                </motion.span>
              );
            })}
          </AnimatePresence>
          {skills.length === 0 && (
            <span className="text-gray-400 text-sm">Click suggestions below to add skills…</span>
          )}
        </div>
      </div>

      {/* Custom skill input */}
      <div className="mb-6">
        <label className="block text-sm font-medium text-gray-700 mb-2">Add Custom Skill</label>
        <div className="flex gap-2">
          <input
            type="text"
            placeholder="e.g. Kubernetes, Figma, SQL…"
            value={custom}
            onChange={(e) => setCustom(e.target.value)}
            onKeyDown={(e) => e.key === 'Enter' && addCustom()}
            className="flex-1 px-3 py-2.5 rounded-lg bg-gray-50 border border-transparent focus:border-primary focus:bg-white focus:outline-none text-sm"
          />
          <Button size="md" variant="outline" onClick={addCustom}>
            <Plus className="w-4 h-4" />
          </Button>
        </div>
      </div>

      {/* AI Suggestions - Above Your Proven Skills */}
      <div className="mb-6">
        <div className="flex items-center justify-between gap-2 mb-3">
          <div className="flex items-center gap-2">
            <Sparkles className="w-4 h-4 text-primary" />
            <span className="text-sm font-medium text-gray-700">AI Suggestions</span>
            {loadingSuggestions && (
              <>
                <motion.div
                  animate={{ rotate: 360 }}
                  transition={{ duration: 1, repeat: Infinity, ease: 'linear' }}
                  className="w-3.5 h-3.5 border-2 border-primary border-t-transparent rounded-full ml-1"
                />
                <span className="text-xs text-primary font-medium">Getting suggestions…</span>
              </>
            )}
          </div>
          {suggestions.length === 0 && !loadingSuggestions && (
            <button
              onClick={loadAISuggestions}
              className="text-xs font-medium text-primary hover:underline flex items-center gap-1"
            >
              <Sparkles className="w-3 h-3" />
              Get Suggestions
            </button>
          )}
        </div>
        {reasoning && (
          <p className="text-xs text-gray-500 mb-2 italic">{reasoning}</p>
        )}
        <div className="flex flex-wrap gap-2">
          {suggestions.map((s) => (
            <motion.button
              key={s}
              whileHover={{ scale: 1.03 }}
              onClick={() => addSkill(s, 'ai')}
              className="px-3 py-1 rounded-full border border-primary/30 text-primary text-xs font-medium bg-mint-50 hover:bg-primary hover:text-white transition-colors"
            >
              + {s}
            </motion.button>
          ))}
          {!loadingSuggestions && suggestions.length === 0 && (
            <p className="text-xs text-gray-400">All suggestions added!</p>
          )}
        </div>
      </div>

      {/* Your Proven Skills */}
      {cvSuggestions.skills.length > 0 && (
        <motion.div
          initial={{ opacity: 0, y: -10 }}
          animate={{ opacity: 1, y: 0 }}
          className="mb-6 p-4 rounded-lg border border-primary/20 bg-mint-50"
        >
          <div className="flex items-start gap-2 mb-3">
            <Sparkles className="w-5 h-5 text-primary flex-shrink-0 mt-0.5" />
            <div className="flex-1">
              <p className="text-sm font-semibold text-gray-900">Your Proven Skills</p>
              <p className="text-xs text-gray-600 mt-1">Select relevant skills you've used in past roles. Click to add them for this job.</p>
            </div>
          </div>
          <div className="flex flex-wrap gap-2">
            {cvSuggestions.skills.filter((s) => !skills.includes(s)).slice(0, 8).map((skill) => (
              <button
                key={skill}
                onClick={() => addSkill(skill)}
                className="px-3 py-1 rounded-full border border-gray-300 text-gray-700 text-xs font-medium bg-white hover:bg-primary hover:text-white hover:border-primary transition-colors"
              >
                + {skill}
              </button>
            ))}
          </div>
        </motion.div>
      )}

      <div className="flex justify-between mt-8 pb-6 lg:pb-0 gap-3">
        <Button variant="outline" size="md" onClick={prevStep} className="hidden lg:inline-flex">
          ← Previous
        </Button>
        <Button size="lg" onClick={handleNext} loading={isSaving} disabled={skills.length === 0} className="w-full lg:w-auto">
          Save & Continue →
        </Button>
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
