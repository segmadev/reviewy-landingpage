/**
 * Payment Modal Component
 * Handles the complete payment flow:
 * 1. Show login/signup if not authenticated (embedded forms)
 * 2. Check credit balance
 * 3. Show products if insufficient credits
 * 4. Initiate payment and redirect to payment page only
 * 5. Verify payment on return
 */

import React, { useState, useEffect, useRef } from 'react';
import { motion, AnimatePresence } from 'framer-motion';
import { X, Loader2, CheckCircle2, Mail, Lock, Eye, EyeOff, AlertCircle } from 'lucide-react';
import { useAuth } from '../context/AuthContext';
import { useToast } from '../context/ToastContext';
import { getActiveProducts, loginJobSeeker, registerUser, initiatePayment, verifyPayment, type SignupData, type SignupTokens, type VerificationPending } from '../services/api';
import { refreshCredits } from '../services/creditStore';
import SignupVerificationStep from './auth/SignupVerificationStep';
import { Button } from './ui/Button';
import type { Product } from '../types/resume';
import LegalConsentCheckbox from './legal/LegalConsentCheckbox';
import RefundDisclosure from './legal/RefundDisclosure';

interface PaymentModalProps {
  isOpen: boolean;
  onClose: () => void;
  onPaymentSuccess: () => void;
  aiFeatureName: string;
  requiredCredits?: number;
  /** True only when a user-initiated AI request is waiting on this payment. Enables the automatic retry. */
  hasPendingRetry?: boolean;
  /** What the credits unlock, shown in the plan copy. Defaults to AI suggestions. */
  creditsFor?: string;
}

type ModalStep = 'auth' | 'products' | 'payment-processing' | 'payment-success';
type AuthMode = 'login' | 'signup';

export const PaymentModal: React.FC<PaymentModalProps> = ({
  isOpen,
  onClose,
  onPaymentSuccess: _onPaymentSuccess,
  aiFeatureName,
  hasPendingRetry = false,
  creditsFor = 'AI suggestions',
}) => {
  const { isAuthenticated, user, login, fetchProfile } = useAuth();
  const { error: showError, success: showSuccess } = useToast();

  const [step, setStep] = useState<ModalStep>(isAuthenticated ? 'products' : 'auth');
  const [authMode, setAuthMode] = useState<AuthMode>('login');
  const [products, setProducts] = useState<Product[]>([]);
  const [selectedProduct, setSelectedProduct] = useState<Product | null>(null);
  const [loading, setLoading] = useState(false);
  const [showPassword, setShowPassword] = useState(false);
  const [authError, setAuthError] = useState('');
  const [paymentStatus, setPaymentStatus] = useState<string | null>(null);
  const [verifying, setVerifying] = useState(false);
  const [transactionId, setTransactionId] = useState<string | null>(null);
  const pollIntervalRef = useRef<ReturnType<typeof setInterval> | null>(null);
  const pollTimeoutRef = useRef<ReturnType<typeof setTimeout> | null>(null);

  // Cleanup polling on unmount to prevent lingering intervals
  useEffect(() => {
    return () => {
      if (pollIntervalRef.current) clearInterval(pollIntervalRef.current);
      if (pollTimeoutRef.current) clearTimeout(pollTimeoutRef.current);
    };
  }, []);

  // Auth form states
  const [loginForm, setLoginForm] = useState({ email: '', password: '' });
  const [signupForm, setSignupForm] = useState({
    email: '',
    password: '',
  });
  const [hasAcceptedLegal, setHasAcceptedLegal] = useState(false);
  const [verification, setVerification] = useState<VerificationPending | null>(null);

  // Stable refs so the effect doesn't re-run when parent re-renders
  const onPaymentSuccessRef = useRef(_onPaymentSuccess);
  const onCloseRef = useRef(onClose);
  useEffect(() => { onPaymentSuccessRef.current = _onPaymentSuccess; }, [_onPaymentSuccess]);
  useEffect(() => { onCloseRef.current = onClose; }, [onClose]);
  const hasPendingRetryRef = useRef(hasPendingRetry);
  useEffect(() => { hasPendingRetryRef.current = hasPendingRetry; }, [hasPendingRetry]);

  /** A confirmed payment refreshes the shared balance and, only if a user request is waiting, retries it once. */
  const handlePaymentConfirmed = () => {
    if (user?.id) void refreshCredits(user.id).catch(() => undefined);
    if (hasPendingRetryRef.current) onPaymentSuccessRef.current();
  };

  // Load products when modal opens and user is authenticated
  useEffect(() => {
    if (!isOpen) return;

    // Check if there's a pending payment to verify
    const pendingTransactionId = sessionStorage.getItem('paymentTransactionId');
    if (pendingTransactionId && isAuthenticated) {
      // Try to verify the payment
      (async () => {
        try {
          const verification = await verifyPayment(pendingTransactionId);
          const status = verification.paymentStatus || verification.status;

          if (status === 'SUCCESS' || status === 'success') {
            setStep('payment-success');
            sessionStorage.removeItem('paymentTransactionId');
            sessionStorage.removeItem('paymentTimestamp');

            // Auto-retry the AI request after a short delay
            setTimeout(() => {
              handlePaymentConfirmed();
              onCloseRef.current();
            }, 2000);
            return;
          }
        } catch (error) {
          console.log('Payment verification check:', error);
        }
      })();
    }

    if (!isAuthenticated) {
      setStep('auth');
      setAuthMode('login');
      return;
    }

    // User is authenticated, fetch products and credits
    const loadData = async () => {
      setLoading(true);
      try {
        const prods = await getActiveProducts();
        setProducts(prods);
        setStep('products');
      } catch (error) {
        console.error('Failed to load products:', error);
        showError('Failed to load products. Please try again.');
      } finally {
        setLoading(false);
      }
    };

    loadData();
  // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [isOpen, isAuthenticated]);

  const handleLogin = async (e: React.FormEvent) => {
    e.preventDefault();
    setAuthError('');
    setLoading(true);
    try {
      const res = await loginJobSeeker(loginForm.email, loginForm.password);
      login(res.token, res.refreshToken, res.user);

      try {
        await fetchProfile(res.token);
      } catch (profileErr) {
        console.error('Profile fetch error:', profileErr);
      }

      showSuccess('Logged in successfully!');

      // Load products after login
      const prods = await getActiveProducts();
      setProducts(prods);
      setStep('products');
      setLoginForm({ email: '', password: '' });
    } catch (err) {
      const message = err instanceof Error ? err.message : 'Login failed. Please try again.';
      setAuthError(message);
      showError(message);
    } finally {
      setLoading(false);
    }
  };

  /** Completes signup with tokens from a normal signup or a verified code, then shows the products. */
  const completeSignup = async (tokens: SignupTokens) => {
    login(tokens.accessToken, tokens.refreshToken, undefined);

    try {
      await fetchProfile(tokens.accessToken);
    } catch (profileErr) {
      console.error('Profile fetch error:', profileErr);
    }

    showSuccess('Account created successfully!');

    const prods = await getActiveProducts();
    setProducts(prods);
    setStep('products');
    setSignupForm({ email: '', password: '' });
    setHasAcceptedLegal(false);
  };

  const handleSignup = async (e: React.FormEvent) => {
    e.preventDefault();
    setAuthError('');

    if (!hasAcceptedLegal) {
      const message = 'Please agree to the Terms & Conditions and Privacy Policy to create an account.';
      setAuthError(message);
      showError(message);
      return;
    }

    setLoading(true);
    try {
      const signupData: SignupData = {
        email: signupForm.email,
        password: signupForm.password,
      };

      const res = await registerUser(signupData);
      if (res.status === 'verification_required') {
        setVerification(res);
        return;
      }
      await completeSignup(res);
    } catch (err) {
      const message = err instanceof Error ? err.message : 'Signup failed. Please try again.';
      setAuthError(message);
      showError(message);
    } finally {
      setLoading(false);
    }
  };

  const restartSignup = (message?: string) => {
    setVerification(null);
    setAuthError(message ?? '');
  };

  const handleSelectProduct = async (product: Product) => {
    if (!user?.id) {
      showError('User ID not found. Please try again.');
      return;
    }

    if (!product.id) {
      showError('Product ID not found. Please try again.');
      console.error('Product object:', product);
      return;
    }

    setSelectedProduct(product);
    setStep('payment-processing');

    try {
      // Initiate payment using API service
      console.log('Initiating payment:', { userId: user.id, productId: product.id, quantity: 1 });
      const response = await initiatePayment(user.id, product.id, 1);

      // Store transaction ID in session for verification
      if (response.transactionId) {
        setTransactionId(response.transactionId);
        sessionStorage.setItem('paymentTransactionId', response.transactionId);
        sessionStorage.setItem('paymentTimestamp', Date.now().toString());
      }

      // Open payment link in new tab instead of redirecting
      if (response.paymentLink) {
        window.open(response.paymentLink, '_blank');

        // Clear any existing poll before starting a new one
        if (pollIntervalRef.current) clearInterval(pollIntervalRef.current);
        if (pollTimeoutRef.current) clearTimeout(pollTimeoutRef.current);

        // Start polling for payment verification after user closes payment tab
        pollIntervalRef.current = setInterval(async () => {
          try {
            // Check if payment was verified
            const verification = await verifyPayment(response.transactionId);
            const status = verification.paymentStatus || verification.status;

            if (status === 'SUCCESS' || status === 'success') {
              if (pollIntervalRef.current) clearInterval(pollIntervalRef.current);
              if (pollTimeoutRef.current) clearTimeout(pollTimeoutRef.current);
              setStep('payment-success');

              // Auto-retry the AI request after a short delay
              setTimeout(() => {
                handlePaymentConfirmed();
                onCloseRef.current();
              }, 2000);
            }
          } catch {
            console.log('Payment verification pending...');
          }
        }, 3000); // Check every 3 seconds

        // Stop polling after 15 minutes
        pollTimeoutRef.current = setTimeout(() => {
          if (pollIntervalRef.current) clearInterval(pollIntervalRef.current);
        }, 15 * 60 * 1000);
      } else {
        showError('Payment link not provided by server.');
        setStep('products');
      }
    } catch (error) {
      console.error('Payment initiation failed:', error);
      showError('Failed to initiate payment. Please try again.');
      setStep('products');
    }
  };

  const handleVerifyPayment = async () => {
    if (!transactionId) {
      showError('Transaction ID not found. Please try again.');
      return;
    }

    setVerifying(true);
    try {
      const verification = await verifyPayment(transactionId);
      const status = verification.paymentStatus || verification.status;

      setPaymentStatus(status ?? null);

      if (status === 'SUCCESS' || status === 'success') {
        setStep('payment-success');

        // Auto-retry the AI request after a short delay
        setTimeout(() => {
          handlePaymentConfirmed();
          onCloseRef.current();
        }, 2000);
      }
    } catch (error) {
      console.error('Payment verification failed:', error);
      showError('Failed to verify payment. Please try again.');
      setPaymentStatus('ERROR');
    } finally {
      setVerifying(false);
    }
  };

  if (!isOpen) return null;

  return (
    <AnimatePresence>
      <motion.div
        initial={{ opacity: 0 }}
        animate={{ opacity: 1 }}
        exit={{ opacity: 0 }}
        className="fixed inset-0 bg-black/50 z-50 flex items-center justify-center p-4"
        onClick={onClose}
      >
        <motion.div
          initial={{ scale: 0.9, opacity: 0 }}
          animate={{ scale: 1, opacity: 1 }}
          exit={{ scale: 0.9, opacity: 0 }}
          onClick={(e) => e.stopPropagation()}
          className="bg-white rounded-2xl shadow-xl max-w-md w-full max-h-[90vh] overflow-y-auto"
        >
          {/* Header */}
          <div className="sticky top-0 bg-white border-b border-gray-200 px-6 py-4 flex items-center justify-between">
            <h2 className="text-lg font-bold text-gray-900">
              {step === 'auth' && (authMode === 'login' ? 'Sign In to Continue' : 'Create Account')}
              {step === 'products' && 'Get AI Credits'}
              {step === 'payment-processing' && 'Processing Payment'}
              {step === 'payment-success' && 'Payment Successful'}
            </h2>
            {step !== 'payment-processing' && (
              <button
                onClick={onClose}
                className="text-gray-400 hover:text-gray-600"
              >
                <X className="w-6 h-6" />
              </button>
            )}
          </div>

          {/* Content */}
          <div className="p-6 space-y-4">
            {step === 'auth' && (
              <div>
                <p className="text-gray-600 text-sm mb-6">
                  Sign in to access AI features and use <strong>{aiFeatureName}</strong>.
                </p>

                {authError && (
                  <div className="mb-4 p-3 rounded-lg bg-red-50 border border-red-100 text-red-600 text-sm">
                    {authError}
                  </div>
                )}

                {verification ? (
                  <SignupVerificationStep
                    verification={verification}
                    onVerified={(tokens) => { void completeSignup(tokens); }}
                    onRestart={restartSignup}
                  />
                ) : authMode === 'login' ? (
                  <form onSubmit={handleLogin} noValidate className="space-y-4">
                    <div>
                      <label className="block text-sm font-medium text-gray-700 mb-1">
                        Email
                      </label>
                      <div className="relative">
                        <Mail className="absolute left-3 top-1/2 -translate-y-1/2 w-4 h-4 text-gray-400" />
                        <input
                          type="email"
                          required
                          placeholder="you@example.com"
                          value={loginForm.email}
                          onChange={(e) => setLoginForm({ ...loginForm, email: e.target.value })}
                          className="w-full pl-10 pr-4 py-2.5 rounded-lg bg-gray-50 border border-transparent focus:border-primary focus:bg-white focus:outline-none transition-colors text-sm"
                        />
                      </div>
                    </div>

                    <div>
                      <label className="block text-sm font-medium text-gray-700 mb-1">Password</label>
                      <div className="relative">
                        <Lock className="absolute left-3 top-1/2 -translate-y-1/2 w-4 h-4 text-gray-400" />
                        <input
                          type={showPassword ? 'text' : 'password'}
                          required
                          placeholder="••••••••"
                          value={loginForm.password}
                          onChange={(e) => setLoginForm({ ...loginForm, password: e.target.value })}
                          className="w-full pl-10 pr-10 py-2.5 rounded-lg bg-gray-50 border border-transparent focus:border-primary focus:bg-white focus:outline-none transition-colors text-sm"
                        />
                        <button
                          type="button"
                          onClick={() => setShowPassword(!showPassword)}
                          className="absolute right-3 top-1/2 -translate-y-1/2 text-gray-400 hover:text-gray-600"
                        >
                          {showPassword ? (
                            <EyeOff className="w-4 h-4" />
                          ) : (
                            <Eye className="w-4 h-4" />
                          )}
                        </button>
                      </div>
                    </div>

                    <Button
                      type="submit"
                      disabled={loading}
                      size="lg"
                      className="w-full mt-2"
                    >
                      {loading ? 'Signing in…' : 'Log In'}
                    </Button>
                  </form>
                ) : (
                  <form onSubmit={handleSignup} noValidate className="space-y-3">
                    <div>
                      <label className="block text-xs font-medium text-gray-700 mb-1">Email</label>
                      <div className="relative">
                        <Mail className="absolute left-3 top-1/2 -translate-y-1/2 w-4 h-4 text-gray-400" />
                        <input
                          type="email"
                          required
                          placeholder="you@example.com"
                          value={signupForm.email}
                          onChange={(e) => setSignupForm({ ...signupForm, email: e.target.value })}
                          className="w-full pl-10 pr-4 py-2 rounded-lg bg-gray-50 border border-transparent focus:border-primary focus:bg-white focus:outline-none transition-colors text-xs"
                        />
                      </div>
                    </div>

                    <div>
                      <label className="block text-xs font-medium text-gray-700 mb-1">Password</label>
                      <div className="relative">
                        <Lock className="absolute left-3 top-1/2 -translate-y-1/2 w-4 h-4 text-gray-400" />
                        <input
                          type={showPassword ? 'text' : 'password'}
                          required
                          placeholder="••••••••"
                          value={signupForm.password}
                          onChange={(e) => setSignupForm({ ...signupForm, password: e.target.value })}
                          className="w-full pl-10 pr-10 py-2 rounded-lg bg-gray-50 border border-transparent focus:border-primary focus:bg-white focus:outline-none transition-colors text-xs"
                        />
                        <button
                          type="button"
                          onClick={() => setShowPassword(!showPassword)}
                          className="absolute right-3 top-1/2 -translate-y-1/2 text-gray-400 hover:text-gray-600"
                        >
                          {showPassword ? (
                            <EyeOff className="w-4 h-4" />
                          ) : (
                            <Eye className="w-4 h-4" />
                          )}
                        </button>
                      </div>
                    </div>

                    <LegalConsentCheckbox
                      id="payment-signup-legal-consent"
                      checked={hasAcceptedLegal}
                      onChange={setHasAcceptedLegal}
                    />

                    <Button
                      type="submit"
                      disabled={loading || !hasAcceptedLegal}
                      size="lg"
                      className="w-full mt-2"
                    >
                      {loading ? 'Creating Account...' : 'Create Account'}
                    </Button>
                  </form>
                )}

                <div className="relative my-4">
                  <div className="absolute inset-0 flex items-center">
                    <div className="w-full border-t border-gray-200" />
                  </div>
                  <div className="relative flex justify-center text-xs text-gray-400 bg-white px-2">
                    or
                  </div>
                </div>

                <p className="text-center text-xs text-gray-600">
                  {authMode === 'login' ? (
                    <>
                      Don't have an account?{' '}
                      <button
                        type="button"
                        onClick={() => {
                          setAuthMode('signup');
                          setAuthError('');
                          setLoginForm({ email: '', password: '' });
                        }}
                        className="text-primary font-medium hover:underline"
                      >
                        Sign up
                      </button>
                    </>
                  ) : (
                    <>
                      Already have an account?{' '}
                      <button
                        type="button"
                        onClick={() => {
                          setAuthMode('login');
                          setAuthError('');
                          setSignupForm({ email: '', password: '' });
                        }}
                        className="text-primary font-medium hover:underline"
                      >
                        Sign in
                      </button>
                    </>
                  )}
                </p>
              </div>
            )}

            {step === 'products' && (
              <div className="space-y-6">
                <div>
                  <p className="text-gray-700 text-sm font-medium mb-2">
                    Get AI Credits
                  </p>
                  <p className="text-gray-500 text-sm leading-relaxed">
                    You need <strong className="text-gray-700">credits</strong> to use <strong className="text-gray-700">{creditsFor}</strong>. Choose a plan that best fits your needs.
                  </p>
                </div>

                <div className="space-y-3">
                  {loading ? (
                    <div className="flex justify-center py-12">
                      <Loader2 className="w-6 h-6 animate-spin text-primary" />
                    </div>
                  ) : products.length > 0 ? (
                    products.map((product, idx) => {
                      const isMostPopular = idx === 1; // Middle option is typically most popular
                      const price = product.price || 0;

                      return (
                        <motion.button
                          key={product.id}
                          whileHover={{ scale: 1.01 }}
                          onClick={() => handleSelectProduct(product)}
                          className={`w-full p-4 sm:p-5 rounded-xl border-2 transition-all text-left group ${
                            isMostPopular
                              ? 'border-primary bg-gradient-to-br from-primary/5 to-primary/2 shadow-md'
                              : 'border-gray-200 hover:border-primary/50 hover:bg-gray-50'
                          }`}
                        >
                          <div className="flex justify-between items-start gap-3 mb-3">
                            <div className="flex-1 min-w-0">
                              <div className="flex items-center gap-2 mb-1">
                                <h3 className="font-bold text-gray-900 text-base leading-tight">
                                  {product.name}
                                </h3>
                                {isMostPopular && (
                                  <span className="inline-block px-2 py-0.5 rounded-full bg-primary/10 text-primary text-[10px] font-bold uppercase whitespace-nowrap">
                                    Most Popular
                                  </span>
                                )}
                              </div>
                              <p className="text-xs text-gray-500">
                                {product.description?.split('.')[0]}.
                              </p>
                            </div>
                            <div className="text-right flex-shrink-0">
                              <div className="text-2xl font-bold text-primary">
                                £{price}
                              </div>
                              <div className="text-[10px] text-gray-500 font-medium">
                                One-time
                              </div>
                            </div>
                          </div>

                          {product.features && product.features.length > 0 && (
                            <div className="mt-4 pt-4 border-t border-gray-200">
                              <ul className="space-y-2">
                                {product.features.map((feat: string, i: number) => (
                                  <li key={i} className="text-xs text-gray-600 flex items-start gap-2">
                                    <span className="text-primary font-bold mt-0.5 flex-shrink-0">✓</span>
                                    <span className="leading-snug">{feat}</span>
                                  </li>
                                ))}
                              </ul>
                            </div>
                          )}

                          <div className="mt-4 pt-4 border-t border-gray-100 flex items-center justify-between">
                            <span className="text-xs font-medium text-gray-500">
                              Click to select
                            </span>
                            <span className="text-sm font-semibold text-primary group-hover:translate-x-0.5 transition-transform">
                              →
                            </span>
                          </div>
                        </motion.button>
                      );
                    })
                  ) : (
                    <p className="text-gray-500 text-center py-12 text-sm">
                      No products available. Please try again later.
                    </p>
                  )}
                </div>
                {products.length > 0 && <RefundDisclosure compact />}
              </div>
            )}

            {step === 'payment-processing' && (
              <div className="flex flex-col items-center justify-center py-12 space-y-6">
                {!paymentStatus ? (
                  <>
                    <div className="flex flex-col items-center">
                      <Loader2 className="w-12 h-12 animate-spin text-primary mb-4" />
                      <p className="text-gray-600 text-center">
                        Processing your payment for <strong>{selectedProduct?.name}</strong>...
                      </p>
                      <p className="text-sm text-gray-500 mt-2">
                        A payment window should have opened in a new tab.
                      </p>
                    </div>
                    <div className="w-full flex gap-2">
                      <button
                        onClick={handleVerifyPayment}
                        disabled={verifying}
                        className="flex-1 px-4 py-2.5 rounded-lg bg-primary text-white font-medium text-sm hover:bg-primary-hover disabled:opacity-60 transition-colors flex items-center justify-center gap-2"
                      >
                        {verifying ? (
                          <>
                            <Loader2 className="w-4 h-4 animate-spin" />
                            Verifying...
                          </>
                        ) : (
                          <>
                            ✓ Verify Payment
                          </>
                        )}
                      </button>
                      <button
                        onClick={() => {
                          setPaymentStatus(null);
                          setTransactionId(null);
                          setStep('products');
                        }}
                        className="px-4 py-2.5 rounded-lg border border-gray-200 text-gray-700 font-medium text-sm hover:bg-gray-50 transition-colors"
                      >
                        Back
                      </button>
                    </div>
                  </>
                ) : (
                  <div className="w-full text-center space-y-4">
                    {paymentStatus === 'SUCCESS' || paymentStatus === 'success' ? (
                      <>
                        <CheckCircle2 className="w-12 h-12 text-green-500 mx-auto" />
                        <div>
                          <p className="text-gray-900 font-semibold">Payment Confirmed!</p>
                          <p className="text-sm text-gray-600 mt-1">
                            Your payment has been processed successfully.
                          </p>
                        </div>
                      </>
                    ) : paymentStatus === 'PENDING' || paymentStatus === 'pending' ? (
                      <>
                        <div className="flex justify-center">
                          <Loader2 className="w-12 h-12 text-yellow-500 animate-spin" />
                        </div>
                        <div>
                          <p className="text-gray-900 font-semibold">Payment Pending</p>
                          <p className="text-sm text-gray-600 mt-1">
                            Your payment is still being processed. Please wait or try verifying again.
                          </p>
                        </div>
                      </>
                    ) : paymentStatus === 'CANCELLED' || paymentStatus === 'cancelled' ? (
                      <>
                        <X className="w-12 h-12 text-red-500 mx-auto" />
                        <div>
                          <p className="text-gray-900 font-semibold">Payment Cancelled</p>
                          <p className="text-sm text-gray-600 mt-1">
                            Your payment was cancelled. Please try again if you'd like to purchase credits.
                          </p>
                        </div>
                      </>
                    ) : paymentStatus === 'FAILED' || paymentStatus === 'failed' ? (
                      <>
                        <X className="w-12 h-12 text-red-500 mx-auto" />
                        <div>
                          <p className="text-gray-900 font-semibold">Payment Failed</p>
                          <p className="text-sm text-gray-600 mt-1">
                            Your payment could not be processed. Please try again or contact support.
                          </p>
                        </div>
                      </>
                    ) : (
                      <>
                        <AlertCircle className="w-12 h-12 text-yellow-500 mx-auto" />
                        <div>
                          <p className="text-gray-900 font-semibold">Unknown Status</p>
                          <p className="text-sm text-gray-600 mt-1">
                            Status: <strong>{paymentStatus}</strong>
                          </p>
                          <p className="text-sm text-gray-600 mt-1">
                            Please try verifying again or contact support.
                          </p>
                        </div>
                      </>
                    )}
                    <div className="flex gap-2 mt-6">
                      <button
                        onClick={handleVerifyPayment}
                        disabled={verifying || paymentStatus === 'SUCCESS' || paymentStatus === 'success'}
                        className="flex-1 px-4 py-2 rounded-lg bg-primary text-white font-medium text-sm hover:bg-primary-hover disabled:opacity-60 transition-colors"
                      >
                        {verifying ? 'Verifying...' : 'Verify Again'}
                      </button>
                      <button
                        onClick={() => {
                          setPaymentStatus(null);
                          setTransactionId(null);
                          setStep('products');
                        }}
                        className="px-4 py-2 rounded-lg border border-gray-200 text-gray-700 font-medium text-sm hover:bg-gray-50 transition-colors"
                      >
                        Back
                      </button>
                    </div>
                  </div>
                )}
              </div>
            )}

            {step === 'payment-success' && (
              <div className="flex flex-col items-center justify-center py-12 text-center">
                <CheckCircle2 className="w-16 h-16 text-green-500 mb-4" />
                <h3 className="text-xl font-bold text-gray-900 mb-2">
                  Payment Successful!
                </h3>
                <p className="text-gray-600 mb-4">
                  Your credits have been added. Retrying{' '}
                  <strong>{aiFeatureName}</strong>...
                </p>
                <Loader2 className="w-5 h-5 animate-spin text-primary" />
              </div>
            )}
          </div>
        </motion.div>
      </motion.div>
    </AnimatePresence>
  );
};

export default PaymentModal;
