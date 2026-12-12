import { motion, AnimatePresence } from 'framer-motion';
import { Plus, X } from 'lucide-react';
import { Button } from '../../ui/Button';
import { useBuilder, useBuilderField, useBuilderInput } from '../../../context/BuilderContext';
import { useToast } from '../../../context/ToastContext';
import { usePaymentGate } from '../../../hooks/usePaymentGate';
import PaymentModal from '../../PaymentModal';
import type { Certification, Reference } from '../../../types/resume';
import { isDateFieldComplete, monthInputToDate } from '../../../utils/dateFields';
import { createEntityId } from '../../../utils/entityIds';

export interface AdditionalInfoSubmission {
  languages: string[];
  certifications: Certification[];
  awards: string[];
  hobbies: string[];
  references: Reference[];
}

interface Step7AdditionalProps {
  onFinish: (additionalInfo: AdditionalInfoSubmission) => void;
}

function newCert(): Certification {
  return { id: createEntityId(), title: '', issuer: '', date: '' };
}
function newRef(): Reference {
  return { id: createEntityId(), name: '', position: '', company: '', contact: '' };
}

function updateItemById<T extends { id: string }>(items: T[], id: string, patch: Partial<T>): T[] {
  return items.map(item => item.id === id ? { ...item, ...patch } : item);
}

function removeItemById<T extends { id: string }>(items: T[], id: string): T[] {
  return items.filter(item => item.id !== id);
}

export default function Step7Additional({ onFinish }: Step7AdditionalProps) {
  const { state, dispatch, prevStep } = useBuilder();
  const { error: showError } = useToast();
  const paymentGate = usePaymentGate();
  const [languages, setLanguages] = useBuilderField('languages');
  const [certs, setCerts] = useBuilderField('certifications');
  const [awards, setAwards] = useBuilderField('awards');
  const [hobbies, setHobbies] = useBuilderField('hobbies');
  const [refs, setRefs] = useBuilderField('references');

  const [langInput, setLangInput] = useBuilderInput('language');
  const [awardInput, setAwardInput] = useBuilderInput('award');
  const [hobbyInput, setHobbyInput] = useBuilderInput('hobby');

  const toggles = state.toggles;


  const handleNext = () => {
    // Only validate enabled sections
    if (toggles.certifications) {
      const incompleteCerts = certs.filter(c =>
        !c.title.trim() || !c.issuer.trim() || !isDateFieldComplete(c.date)
      );
      if (incompleteCerts.length > 0) {
        showError('Please fill in all certification fields (Title, Issuer, Date) or delete incomplete entries');
        return;
      }
    }

    if (toggles.references) {
      const incompleteRefs = refs.filter(r => !r.name.trim() || !r.position.trim() || !r.company.trim() || !r.contact.trim());
      if (incompleteRefs.length > 0) {
        showError('Please fill in all reference fields (Name, Position, Company, Contact) or delete incomplete entries');
        return;
      }
    }

    const additionalInfo: AdditionalInfoSubmission = {
      languages: toggles.languages ? languages : [],
      certifications: toggles.certifications ? certs : [],
      awards: toggles.awards ? awards : [],
      hobbies: toggles.hobbies ? hobbies : [],
      references: toggles.references ? refs : [],
    };

    // Disabling a section excludes it from the output, not from the saved draft.
    onFinish(additionalInfo);
  };

  const sections = [
    { key: 'languages' as const, label: 'Languages', emoji: '🌐' },
    { key: 'certifications' as const, label: 'Certifications', emoji: '🏅' },
    { key: 'awards' as const, label: 'Awards', emoji: '🏆' },
    { key: 'hobbies' as const, label: 'Interests & Hobbies', emoji: '🎯' },
    { key: 'references' as const, label: 'References', emoji: '👤' },
  ];

  return (
    <motion.div
      key="step7"
      initial={{ opacity: 0, x: 20 }}
      animate={{ opacity: 1, x: 0 }}
      exit={{ opacity: 0, x: -20 }}
      className="max-w-xl"
    >
      <h2 className="text-3xl font-bold text-gray-900 mb-1">Additional Information</h2>
      <p className="text-gray-500 text-sm leading-relaxed mb-6">Toggle the sections you'd like to include in your CV.</p>

      <div className="space-y-3">
        {sections.map(({ key, label, emoji }) => (
          <div key={key} className="rounded-xl border border-gray-200 overflow-hidden">
            {/* Toggle row */}
            <button
              onClick={() => dispatch({ type: 'TOGGLE_SECTION', payload: key })}
              className="w-full flex items-center justify-between px-4 py-3 hover:bg-gray-50 transition-colors"
            >
              <div className="flex items-center gap-3">
                <span className="text-xl">{emoji}</span>
                <span className="font-medium text-gray-800 text-sm">{label}</span>
              </div>
              <div
                className={`w-10 h-5.5 rounded-full transition-colors flex items-center px-0.5 ${
                  toggles[key] ? 'bg-primary justify-end' : 'bg-gray-200 justify-start'
                }`}
                style={{ height: 22 }}
              >
                <motion.div
                  layout
                  className="w-4 h-4 rounded-full bg-white shadow"
                />
              </div>
            </button>

            {/* Expanded content */}
            <AnimatePresence>
              {toggles[key] && (
                <motion.div
                  initial={{ height: 0, opacity: 0 }}
                  animate={{ height: 'auto', opacity: 1 }}
                  exit={{ height: 0, opacity: 0 }}
                  className="overflow-hidden"
                >
                  <div className="px-4 pb-4 bg-gray-50 border-t border-gray-100">
                    {key === 'languages' && (
                      <PillInput
                        placeholder='e.g. "English (Native)"'
                        value={langInput}
                        onChange={setLangInput}
                        items={languages}
                        onAdd={() => { if (langInput.trim()) { setLanguages([...languages, langInput.trim()]); setLangInput(''); } }}
                        onRemove={(i) => setLanguages(languages.filter((_, idx) => idx !== i))}
                      />
                    )}
                    {key === 'certifications' && (
                      <div className="space-y-3 mt-3">
                        {/* Certification entries */}
                        {certs.map((cert) => (
                          <div key={cert.id} className="grid grid-cols-2 gap-2 p-2 bg-white rounded-lg border border-gray-100">
                            <input type="text" placeholder="Certification title" value={cert.title}
                              onChange={(e) => setCerts(current => updateItemById(current, cert.id, { title: e.target.value }))}
                              className="col-span-2 px-3 py-2 rounded-lg bg-gray-50 border border-gray-200 focus:border-primary focus:outline-none text-xs" />
                            <input type="text" placeholder="Issuing body" value={cert.issuer}
                              onChange={(e) => setCerts(current => updateItemById(current, cert.id, { issuer: e.target.value }))}
                              className="px-3 py-2 rounded-lg bg-gray-50 border border-gray-200 focus:border-primary focus:outline-none text-xs" />
                            <div className="flex gap-1">
                              <input type="month" value={cert.date.slice(0,7)}
                                onChange={(e) => setCerts(current => updateItemById(current, cert.id, { date: monthInputToDate(e.target.value) }))}
                                required
                                className="flex-1 px-3 py-2 rounded-lg bg-gray-50 border border-gray-200 focus:border-primary focus:outline-none text-xs" />
                              <button
                                onClick={() => setCerts(current => removeItemById(current, cert.id))}
                                className="px-3 py-2 text-red-500 hover:text-red-700 hover:bg-red-50 rounded-lg transition-colors"
                                title="Delete certification"
                              >
                                <X className="w-4 h-4" />
                              </button>
                            </div>
                          </div>
                        ))}
                        <button onClick={() => setCerts(current => [...current, newCert()])}
                          className="flex items-center gap-1 text-xs text-primary hover:underline">
                          <Plus className="w-3 h-3" /> Add certification
                        </button>
                      </div>
                    )}
                    {key === 'awards' && (
                      <PillInput
                        placeholder='e.g. "National Award 2023"'
                        value={awardInput}
                        onChange={setAwardInput}
                        items={awards}
                        onAdd={() => { if (awardInput.trim()) { setAwards([...awards, awardInput.trim()]); setAwardInput(''); } }}
                        onRemove={(i) => setAwards(awards.filter((_, idx) => idx !== i))}
                      />
                    )}
                    {key === 'hobbies' && (
                      <PillInput
                        placeholder='e.g. "Rock Climbing"'
                        value={hobbyInput}
                        onChange={setHobbyInput}
                        items={hobbies}
                        onAdd={() => { if (hobbyInput.trim()) { setHobbies([...hobbies, hobbyInput.trim()]); setHobbyInput(''); } }}
                        onRemove={(i) => setHobbies(hobbies.filter((_, idx) => idx !== i))}
                      />
                    )}
                    {key === 'references' && (
                      <div className="space-y-3 mt-3">
                        {refs.map((ref) => (
                          <div key={ref.id} className="p-2 bg-white rounded-lg border border-gray-100 space-y-2">
                            <div className="flex justify-between items-start gap-2">
                              <input type="text" placeholder="Full name" value={ref.name}
                                onChange={(e) => setRefs(current => updateItemById(current, ref.id, { name: e.target.value }))}
                                className="flex-1 px-3 py-2 rounded-lg bg-gray-50 border border-gray-200 focus:border-primary focus:outline-none text-xs" />
                              <button
                                onClick={() => setRefs(current => removeItemById(current, ref.id))}
                                className="px-3 py-2 text-red-500 hover:text-red-700 hover:bg-red-50 rounded-lg transition-colors flex-shrink-0"
                                title="Delete reference"
                              >
                                <X className="w-4 h-4" />
                              </button>
                            </div>
                            <div className="grid grid-cols-2 gap-2">
                              <input type="text" placeholder="Position" value={ref.position}
                                onChange={(e) => setRefs(current => updateItemById(current, ref.id, { position: e.target.value }))}
                                className="px-3 py-2 rounded-lg bg-gray-50 border border-gray-200 focus:border-primary focus:outline-none text-xs" />
                              <input type="text" placeholder="Company" value={ref.company}
                                onChange={(e) => setRefs(current => updateItemById(current, ref.id, { company: e.target.value }))}
                                className="px-3 py-2 rounded-lg bg-gray-50 border border-gray-200 focus:border-primary focus:outline-none text-xs" />
                            </div>
                            <input type="email" placeholder="Contact email" value={ref.contact}
                              onChange={(e) => setRefs(current => updateItemById(current, ref.id, { contact: e.target.value }))}
                              className="w-full px-3 py-2 rounded-lg bg-gray-50 border border-gray-200 focus:border-primary focus:outline-none text-xs" />
                          </div>
                        ))}
                        <button onClick={() => setRefs(current => [...current, newRef()])}
                          className="flex items-center gap-1 text-xs text-primary hover:underline">
                          <Plus className="w-3 h-3" /> Add reference
                        </button>
                      </div>
                    )}
                  </div>
                </motion.div>
              )}
            </AnimatePresence>
          </div>
        ))}
      </div>

      <div className="flex justify-between mt-8 pb-6 gap-3">
        <Button variant="outline" size="md" onClick={prevStep}>← Previous</Button>
        <Button size="lg" onClick={handleNext}>Finish & Review →</Button>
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
  );
}

function PillInput({ placeholder, value, onChange, items, onAdd, onRemove }: {
  placeholder: string; value: string; onChange: (v: string) => void;
  items: string[]; onAdd: () => void; onRemove: (i: number) => void;
}) {
  return (
    <div className="mt-3">
      <div className="flex gap-2 mb-2">
        <input
          type="text"
          placeholder={placeholder}
          value={value}
          onChange={(e) => onChange(e.target.value)}
          onKeyDown={(e) => e.key === 'Enter' && onAdd()}
          className="flex-1 px-3 py-2 rounded-lg bg-white border border-gray-200 focus:border-primary focus:outline-none text-xs"
        />
        <button onClick={onAdd}
          className="px-3 py-2 rounded-lg bg-primary text-white text-xs hover:bg-primary-hover">
          <Plus className="w-3.5 h-3.5" />
        </button>
      </div>
      <div className="flex flex-wrap gap-2">
        {items.map((item, i) => (
          <span key={i} className="inline-flex items-center gap-1 px-3 py-1.5 rounded-full bg-primary/10 text-primary text-xs font-medium">
            {item}
            <button onClick={() => onRemove(i)} className="hover:text-red-600 transition-colors ml-0.5" title="Remove item">
              <X className="w-4 h-4" />
            </button>
          </span>
        ))}
      </div>
    </div>
  );
}
