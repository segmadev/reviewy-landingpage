import { useEffect, useRef, useState } from 'react';
import { AnimatePresence, motion } from 'framer-motion';
import { Download, FileText, Image, FileType2, Loader2, Lock } from 'lucide-react';
import { downloadAsPDF, downloadAsDoc, downloadAsImage } from '../../services/downloadCV';
import { useAuth } from '../../context/AuthContext';
import { useToast } from '../../context/ToastContext';
import { refreshCredits } from '../../services/creditStore';
import { hasSubscription } from '../../services/creditBalance';
import PaymentModal from '../PaymentModal';

interface Props {
  /** Ref to the FULL-SCALE (unscaled) CV element used for image/PDF capture */
  printRef: React.RefObject<HTMLElement | null>;
  filename?: string;
  /** Optional className for the trigger button */
  className?: string;
  /** Optional inline style for the trigger button */
  triggerStyle?: React.CSSProperties;
  /** Button label — defaults to "Download" */
  label?: string;
}

type DownloadFormat = 'pdf' | 'doc' | 'image';

const FORMATS = [
  { id: 'pdf',   icon: FileText,  label: 'PDF Document',  sub: '.pdf via print' },
  { id: 'doc',   icon: FileType2, label: 'Word Document',  sub: '.doc'           },
  { id: 'image', icon: Image,     label: 'PNG Image',      sub: '.png'           },
] as const;

const PAYWALL_FEATURE = 'CV downloads';

export default function DownloadMenu({ printRef, filename = 'My CV', className = '', triggerStyle, label = 'Download' }: Props) {
  const { isAuthenticated, user } = useAuth();
  const { error: showError } = useToast();
  const [open,    setOpen]    = useState(false);
  const [loading, setLoading] = useState<DownloadFormat | null>(null);
  const [checking, setChecking] = useState(false);
  const [showPaywall, setShowPaywall] = useState(false);
  const [subscribed, setSubscribed] = useState(false);
  const ref = useRef<HTMLDivElement>(null);

  // Background check only drives the lock icon. Every action re-checks the balance first.
  useEffect(() => {
    if (!isAuthenticated || !user?.id) {
      setSubscribed(false);
      return;
    }
    refreshCredits(user.id)
      .then((balance) => setSubscribed(hasSubscription(balance)))
      .catch(() => setSubscribed(false));
  }, [isAuthenticated, user?.id]);

  // Close on outside click
  useEffect(() => {
    if (!open) return;
    const h = (e: MouseEvent) => { if (ref.current && !ref.current.contains(e.target as Node)) setOpen(false); };
    document.addEventListener('mousedown', h);
    return () => document.removeEventListener('mousedown', h);
  }, [open]);

  /**
   * Checks the server right now. Subscribed users continue, everyone else sees the subscription paywall.
   * A failed check is reported as such, never as a missing subscription.
   */
  const checkAccess = async (): Promise<'allowed' | 'paywall' | 'failed'> => {
    if (!user?.id) return 'paywall';
    setChecking(true);
    try {
      const balance = await refreshCredits(user.id);
      const allowed = hasSubscription(balance);
      setSubscribed(allowed);
      return allowed ? 'allowed' : 'paywall';
    } catch {
      showError('We could not verify your subscription. Please try again.');
      return 'failed';
    } finally {
      setChecking(false);
    }
  };

  const handleDownloadClick = async () => {
    if (!isAuthenticated) {
      showError('Please sign in to download your CV');
      return;
    }
    if (open) {
      setOpen(false);
      return;
    }
    const access = await checkAccess();
    if (access === 'paywall') setShowPaywall(true);
    if (access === 'allowed') setOpen(true);
  };

  const runDownload = (fmt: DownloadFormat) => {
    if (!printRef.current) return;
    if (fmt === 'pdf') downloadAsPDF(printRef.current, filename);
    if (fmt === 'doc') downloadAsDoc(printRef.current, filename);
    if (fmt === 'image') {
      setLoading(fmt);
      void downloadAsImage(printRef.current, filename)
        .catch(() => showError('We could not create the PNG. Please try again.'))
        .finally(() => setLoading(null));
    }
  };

  const handleFormat = async (fmt: DownloadFormat) => {
    if (!isAuthenticated) {
      showError('Please sign in to download your CV');
      return;
    }
    setOpen(false);
    const access = await checkAccess();
    if (access === 'paywall') {
      setShowPaywall(true);
      return;
    }
    if (access !== 'allowed') return;
    runDownload(fmt);
  };

  const busy = !!loading || checking;

  return (
    <div className="relative" ref={ref}>
      <button
        onClick={handleDownloadClick}
        disabled={busy}
        className={`flex items-center gap-2 font-semibold text-sm transition-opacity hover:opacity-90 disabled:opacity-60 ${className}`}
        style={triggerStyle}
        title={!isAuthenticated ? 'Sign in to download your CV' : !subscribed ? 'Subscribe to download your CV' : ''}
      >
        {busy
          ? <Loader2 className="w-4 h-4 animate-spin" />
          : !isAuthenticated || !subscribed
          ? <Lock className="w-4 h-4" />
          : <Download className="w-4 h-4" />}
        {loading ? 'Preparing…' : checking ? 'Checking…' : label}
      </button>

      <AnimatePresence>
        {open && (
          <motion.div
            initial={{ opacity: 0, scale: 0.96, y: -4 }}
            animate={{ opacity: 1, scale: 1, y: 0 }}
            exit={{ opacity: 0, scale: 0.96, y: -4 }}
            transition={{ duration: 0.12 }}
            className="absolute right-0 top-full mt-2 z-50 bg-white rounded-xl shadow-xl border border-gray-100 overflow-hidden min-w-[200px]"
          >
            <p className="text-[10px] font-semibold text-gray-400 uppercase tracking-widest px-4 pt-3 pb-1.5">
              Download as
            </p>
            {FORMATS.map(({ id, icon: Icon, label: fmtLabel, sub }) => (
              <button
                key={id}
                onClick={() => handleFormat(id)}
                className="w-full flex items-center gap-3 px-4 py-2.5 hover:bg-gray-50 transition-colors text-left"
              >
                <div
                  className="w-8 h-8 rounded-lg flex items-center justify-center shrink-0"
                  style={{ background: 'rgba(104,174,36,0.1)' }}
                >
                  <Icon className="w-4 h-4" style={{ color: '#58AF24' }} />
                </div>
                <div>
                  <p className="text-sm font-semibold text-gray-800">{fmtLabel}</p>
                  <p className="text-[10px] text-gray-400">{sub}</p>
                </div>
              </button>
            ))}
          </motion.div>
        )}
      </AnimatePresence>

      <PaymentModal
        isOpen={showPaywall}
        onClose={() => setShowPaywall(false)}
        onPaymentSuccess={() => setShowPaywall(false)}
        aiFeatureName={PAYWALL_FEATURE}
        creditsFor={PAYWALL_FEATURE}
      />
    </div>
  );
}
