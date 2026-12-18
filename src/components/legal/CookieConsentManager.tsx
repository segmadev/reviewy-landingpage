import { useEffect, useId, useRef, useState } from 'react';
import { Link } from 'react-router-dom';
import { X } from 'lucide-react';
import { OPEN_COOKIE_SETTINGS_EVENT } from '../../config/consent';
import {
  ACCEPT_ALL,
  REJECT_ALL,
  commitConsent,
  effectiveConsent,
  useCookieConsentRecord,
  type ConsentCategory,
  type ConsentPurposes,
} from '../../services/cookieConsent';

const focusRing =
  'focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-primary';

const actionButton =
  'min-h-11 min-w-0 flex-1 cursor-pointer rounded-full px-5 text-sm font-semibold transition-colors sm:flex-none ' +
  focusRing;

const solidButton = `${actionButton} bg-primary text-white hover:bg-primary-hover active:brightness-90`;
const outlineButton = `${actionButton} border-2 border-primary text-primary hover:bg-primary/5`;

/** Cookie banner (first visit, until a choice is saved) and the settings dialog it opens. */
export default function CookieConsentManager() {
  const record = useCookieConsentRecord();
  const [settingsOpen, setSettingsOpen] = useState(false);

  useEffect(() => {
    const open = () => setSettingsOpen(true);
    window.addEventListener(OPEN_COOKIE_SETTINGS_EVENT, open);
    return () => window.removeEventListener(OPEN_COOKIE_SETTINGS_EVENT, open);
  }, []);

  const save = (purposes: ConsentPurposes) => {
    setSettingsOpen(false);
    commitConsent(purposes);
  };

  return (
    <>
      {!record && !settingsOpen && (
        <Banner onAcceptAll={() => save(ACCEPT_ALL)} onRejectAll={() => save(REJECT_ALL)} onSettings={() => setSettingsOpen(true)} />
      )}
      {settingsOpen && <SettingsDialog onSave={save} onClose={() => setSettingsOpen(false)} />}
    </>
  );
}

function Banner({
  onAcceptAll,
  onRejectAll,
  onSettings,
}: {
  onAcceptAll: () => void;
  onRejectAll: () => void;
  onSettings: () => void;
}) {
  const titleId = useId();

  return (
    <section
      aria-labelledby={titleId}
      className="fixed inset-x-0 bottom-0 z-[100] px-3 sm:px-6"
      style={{ paddingBottom: 'max(0.75rem, env(safe-area-inset-bottom))' }}
    >
      <div className="mx-auto max-w-5xl rounded-2xl border border-gray-200 bg-white p-4 shadow-2xl sm:p-5">
        <h2 id={titleId} className="text-sm font-semibold text-gray-900">
          Your privacy choices
        </h2>
        <p className="mt-1 max-w-3xl text-xs leading-5 text-gray-600">
          We use cookies and similar storage to keep you signed in, save your CV draft, protect payments and remember your
          editor settings. We also measure how ReviewyMe is used, which you can switch off. With your permission, we and our
          partners show you relevant ads. Read our{' '}
          <Link to="/cookies" className={`font-semibold text-gray-900 underline underline-offset-2 hover:text-primary ${focusRing}`}>
            Cookie Policy
          </Link>{' '}
          and{' '}
          <Link to="/privacy" className={`font-semibold text-gray-900 underline underline-offset-2 hover:text-primary ${focusRing}`}>
            Privacy Policy
          </Link>
          .
        </p>
        <div className="mt-4 flex flex-col gap-2 sm:flex-row sm:justify-end">
          <button type="button" onClick={onAcceptAll} className={solidButton}>
            Accept all
          </button>
          <button type="button" onClick={onRejectAll} className={solidButton}>
            Reject all
          </button>
          <button type="button" onClick={onSettings} className={outlineButton}>
            Cookie settings
          </button>
        </div>
      </div>
    </section>
  );
}

interface CategoryDefinition {
  key: ConsentCategory | 'strictlyNecessary';
  title: string;
  description: string;
  status: string;
}

const CATEGORIES: CategoryDefinition[] = [
  {
    key: 'strictlyNecessary',
    title: 'Strictly necessary',
    description:
      'Keeps you signed in, protects your account and payments, saves your CV draft and records your cookie choice.',
    status: 'Always on',
  },
  {
    key: 'preferences',
    title: 'Preferences',
    description: 'Remembers your autosave and on-screen hint settings.',
    status: 'On, can be switched off',
  },
  {
    key: 'analytics',
    title: 'Performance and analytics',
    description: 'Helps us understand how the site is used, how quickly it loads and where errors happen.',
    status: 'On, can be switched off',
  },
  {
    key: 'advertising',
    title: 'Advertising and marketing',
    description:
      'Lets us and our partners (Meta, Google and TikTok) measure our ads and show you relevant ones.',
    status: 'Off',
  },
];

function SettingsDialog({
  onSave,
  onClose,
}: {
  onSave: (purposes: ConsentPurposes) => void;
  onClose: () => void;
}) {
  const titleId = useId();
  const dialogRef = useRef<HTMLDivElement>(null);
  // Starts from the saved choice (or pre-choice defaults). Closing discards these edits.
  const [draft, setDraft] = useState<ConsentPurposes>(() => effectiveConsent());

  useEffect(() => {
    dialogRef.current?.focus();
    const onKeyDown = (event: KeyboardEvent) => {
      if (event.key === 'Escape') onClose();
    };
    window.addEventListener('keydown', onKeyDown);
    return () => window.removeEventListener('keydown', onKeyDown);
  }, [onClose]);

  const toggle = (key: ConsentCategory) => {
    setDraft((current) => ({ ...current, [key]: !current[key] }));
  };

  return (
    <div className="fixed inset-0 z-[110] flex items-end justify-center bg-black/40 p-0 sm:items-center sm:p-6" onMouseDown={(event) => {
      if (event.target === event.currentTarget) onClose();
    }}>
      <div
        ref={dialogRef}
        role="dialog"
        aria-modal="true"
        aria-labelledby={titleId}
        tabIndex={-1}
        className="relative flex max-h-[90vh] w-full max-w-lg flex-col rounded-t-2xl bg-white shadow-2xl sm:rounded-2xl"
        style={{ paddingBottom: 'env(safe-area-inset-bottom)' }}
      >
        <div className="flex items-start justify-between gap-4 border-b border-gray-100 p-5">
          <h2 id={titleId} className="text-base font-semibold text-gray-900">
            Manage your cookie settings
          </h2>
          <button
            type="button"
            onClick={onClose}
            aria-label="Close cookie settings without saving"
            className={`flex size-9 shrink-0 items-center justify-center rounded-full text-gray-500 hover:bg-gray-100 ${focusRing}`}
          >
            <X aria-hidden="true" className="size-5" />
          </button>
        </div>

        <ul className="flex-1 space-y-1 overflow-y-auto p-5">
          {CATEGORIES.map((category) => {
            const labelId = `${titleId}-${category.key}`;
            const key = category.key;
            const isNecessary = key === 'strictlyNecessary';
            const checked = key === 'strictlyNecessary' ? true : draft[key];
            return (
              <li key={category.key} className="flex items-start justify-between gap-4 border-b border-gray-100 py-4 last:border-b-0">
                <div className="min-w-0">
                  <p id={labelId} className="text-sm font-semibold text-gray-900">
                    {category.title}
                  </p>
                  <p className="mt-0.5 text-xs font-medium text-gray-500">{category.status}</p>
                  <p className="mt-1 text-xs leading-5 text-gray-600">{category.description}</p>
                </div>
                <Switch
                  labelledBy={labelId}
                  checked={checked}
                  disabled={isNecessary}
                  onToggle={() => {
                    if (key !== 'strictlyNecessary') toggle(key);
                  }}
                />
              </li>
            );
          })}
        </ul>

        <div className="border-t border-gray-100 p-5">
          <button
            type="button"
            onClick={() => onSave(draft)}
            className={`${solidButton} w-full`}
          >
            Save and close
          </button>
        </div>
      </div>
    </div>
  );
}

function Switch({
  labelledBy,
  checked,
  disabled,
  onToggle,
}: {
  labelledBy: string;
  checked: boolean;
  disabled: boolean;
  onToggle: () => void;
}) {
  return (
    <button
      type="button"
      role="switch"
      aria-checked={checked}
      aria-labelledby={labelledBy}
      aria-disabled={disabled}
      onClick={onToggle}
      className={`relative mt-1 h-6 w-11 shrink-0 rounded-full transition-colors ${
        disabled ? 'cursor-not-allowed bg-primary/60' : 'cursor-pointer'
      } ${checked ? 'bg-primary' : 'bg-gray-300'} ${focusRing}`}
    >
      <span
        aria-hidden="true"
        className={`absolute left-0.5 top-0.5 size-5 rounded-full bg-white shadow transition-transform ${
          checked ? 'translate-x-5' : 'translate-x-0'
        }`}
      />
    </button>
  );
}
