import React, { useState, useEffect } from 'react';
import { Link, useNavigate, useSearchParams } from 'react-router-dom';
import { motion } from 'framer-motion';
import { Mail, Lock, Eye, EyeOff } from 'lucide-react';
import { Button } from '../../components/ui/Button';
import { loginJobSeeker, registerUser, type SignupData, type SignupTokens, type VerificationPending } from '../../services/api';
import SignupVerificationStep from '../../components/auth/SignupVerificationStep';
import { useAuth } from '../../context/AuthContext';
import { useToast } from '../../context/ToastContext';
import SignupLegalAgreement from '../../components/legal/SignupLegalAgreement';
import { TERMS_VERSION } from '../../config/consent';
import { deleteAnonymousDraft, getAnonymousDraft } from '../../services/anonymousSession';

/** Whether a CV draft from before sign-up is stored in this browser. */
function hasPreSignupDraft(): boolean {
  try {
    return getAnonymousDraft() !== null;
  } catch {
    return false;
  }
}

export default function LoginPage() {
  const navigate = useNavigate();
  const [searchParams] = useSearchParams();
  const { login, isAuthenticated, fetchProfile } = useAuth();
  const { success, error: showError } = useToast();
  const [isSignup, setIsSignup] = useState(searchParams.get('mode') === 'signup');

  // Redirect to dashboard if already authenticated
  useEffect(() => {
    if (isAuthenticated) {
      navigate('/dashboard');
    }
  }, [isAuthenticated, navigate]);
  const [showPassword, setShowPassword] = useState(false);
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState('');

  const [loginForm, setLoginForm] = useState({ email: '', password: '' });
  const [signupForm, setSignupForm] = useState({
    email: '',
    password: '',
  });
  const [hasAcceptedLegal, setHasAcceptedLegal] = useState(false);
  const [legalError, setLegalError] = useState('');
  const [verification, setVerification] = useState<VerificationPending | null>(null);
  const [hasDraft, setHasDraft] = useState(hasPreSignupDraft);

  const handleLogin = async (e: React.FormEvent) => {
    e.preventDefault();
    setError('');
    setLoading(true);
    try {
      const res = await loginJobSeeker(loginForm.email, loginForm.password);
      console.log('✓ Login successful, token:', res.token?.substring(0, 20) + '...');

      login(res.token, res.refreshToken, res.user);
      console.log('✓ User state updated');

      // Fetch complete profile after login - pass token directly
      console.log('→ Fetching complete profile...');
      let profileFetchSuccess = false;
      try {
        await fetchProfile(res.token);
        console.log('✓ Profile fetched successfully');
        profileFetchSuccess = true;
      } catch (profileErr) {
        const profileErrMsg = profileErr instanceof Error ? profileErr.message : 'Failed to fetch profile';
        console.error('✗ PROFILE FETCH ERROR:', profileErrMsg);
        console.error('Full error object:', profileErr);
        console.error('Error type:', profileErr instanceof Error ? profileErr.constructor.name : typeof profileErr);

        // Show error to user
        const errorMsg = `Login successful, but profile fetch failed: ${profileErrMsg}. You may still continue.`;
        setError(errorMsg);
        showError(errorMsg);

        // Wait for user to see error before continuing
        console.warn('⚠ Profile fetch failed, waiting 3 seconds before redirect...');
      }

      if (profileFetchSuccess) {
        success('Logged in successfully!');
      }
      // Redirect to dashboard after login
      setTimeout(() => {
        navigate('/dashboard');
      }, 500);

    } catch (err) {
      const message = err instanceof Error ? err.message : 'Login failed. Please try again.';
      console.error('✗ LOGIN ERROR:', message);
      console.error('Full error object:', err);
      setError(message);
      showError(message);
    } finally {
      setLoading(false);
    }
  };

  /** Stores tokens for a completed signup (verification off, or after a verified code) and goes to the dashboard. */
  const completeSignup = async (tokens: SignupTokens) => {
    login(tokens.accessToken, tokens.refreshToken, undefined);

    try {
      await fetchProfile(tokens.accessToken);
    } catch (profileErr) {
      // Continue anyway - user can fill in profile details later
      console.error('Profile fetch after signup failed:', profileErr);
    }

    success('Account created successfully!');
    setTimeout(() => {
      navigate('/dashboard');
    }, 500);
  };

  const handleSignup = async (e: React.FormEvent) => {
    e.preventDefault();
    setError('');

    if (!hasAcceptedLegal) {
      setLegalError('Tick the box to agree to the Terms & Conditions to create your account.');
      return;
    }
    setLegalError('');

    setLoading(true);
    try {
      const signupData: SignupData = {
        email: signupForm.email,
        password: signupForm.password,
        termsVersion: TERMS_VERSION,
        termsAcceptedAt: new Date().toISOString(),
      };

      const res = await registerUser(signupData);
      if (res.status === 'verification_required') {
        // Nothing is created until the emailed code is confirmed.
        setVerification(res);
        return;
      }
      await completeSignup(res);
    } catch (err) {
      const message = err instanceof Error ? err.message : 'Signup failed. Please try again.';
      setError(message);
      showError(message);
    } finally {
      setLoading(false);
    }
  };

  const restartSignup = (message?: string) => {
    setVerification(null);
    setError(message ?? '');
    if (message) showError(message);
  };

  return (
    <div className="min-h-screen bg-gray-50 flex items-center justify-center px-4 py-6 sm:py-12">
      <motion.div
        initial={{ opacity: 0, y: 24 }}
        animate={{ opacity: 1, y: 0 }}
        transition={{ duration: 0.4 }}
        className="w-full max-w-md"
      >
        {/* Logo */}
        <div className="text-center mb-6 sm:mb-8">
          <Link to="/">
            <img src="/asstes/onwhite-logo.png" alt="ReviewyMe" className="h-8 sm:h-9 mx-auto mb-4 sm:mb-6" />
          </Link>
          <h1 className="text-xl sm:text-2xl font-bold text-gray-900">
            {isSignup ? 'Create Account' : 'Welcome Back'}
          </h1>
          <p className="text-gray-500 mt-1 text-xs sm:text-sm">
            {isSignup ? 'Join ReviewyMe to get started' : 'Sign in to manage your CVs'}
          </p>
        </div>

        <div className="bg-white rounded-2xl shadow-sm border border-gray-100 p-6 sm:p-8 max-h-[85vh] overflow-y-auto">
          {error && (
            <div className="mb-4 p-3 rounded-lg bg-red-50 border border-red-100 text-red-600 text-sm">
              {error}
            </div>
          )}

          {hasDraft && !verification && (
            <div role="status" className="mb-4 rounded-lg border border-amber-200 bg-amber-50 p-3 text-sm text-amber-900">
              <p>
                You have a CV draft saved on this device. On a shared computer, delete it if you don't want the next
                person to see it.
              </p>
              <button
                type="button"
                onClick={() => {
                  deleteAnonymousDraft();
                  setHasDraft(false);
                }}
                className="mt-2 cursor-pointer font-semibold text-amber-900 underline underline-offset-2 hover:text-amber-700 focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-primary"
              >
                Delete draft
              </button>
            </div>
          )}

          {verification ? (
            <SignupVerificationStep
              verification={verification}
              onVerified={(tokens) => { void completeSignup(tokens); }}
              onRestart={restartSignup}
            />
          ) : isSignup ? (
            // SIGNUP FORM
            <form onSubmit={handleSignup} noValidate className="space-y-4">
              <div>
                <label className="block text-sm font-medium text-gray-700 mb-1">Email</label>
                <div className="relative">
                  <Mail className="absolute left-3 top-1/2 -translate-y-1/2 w-4 h-4 text-gray-400" />
                  <input
                    type="email"
                    required
                    placeholder="you@example.com"
                    value={signupForm.email}
                    onChange={(e) => setSignupForm({ ...signupForm, email: e.target.value })}
                    className="w-full pl-10 pr-4 py-2 rounded-lg bg-gray-50 border border-transparent focus:border-primary focus:bg-white focus:outline-none transition-colors text-sm"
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
                    value={signupForm.password}
                    onChange={(e) => setSignupForm({ ...signupForm, password: e.target.value })}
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

              <SignupLegalAgreement
                id="account-signup-legal-consent"
                checked={hasAcceptedLegal}
                error={legalError}
                onChange={(checked) => {
                  setHasAcceptedLegal(checked);
                  if (checked) setLegalError('');
                }}
              />

              <Button
                type="submit"
                disabled={loading}
                size="lg"
                className="w-full mt-4"
              >
                {loading ? 'Creating Account...' : 'Create Account'}
              </Button>
            </form>
          ) : (
            // LOGIN FORM
            <form onSubmit={handleLogin} noValidate className="space-y-4">
              <div>
                <label className="block text-sm font-medium text-gray-700 mb-1">
                  Email / Username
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
                <div className="mb-1 flex items-center justify-between gap-3">
                  <label className="block text-sm font-medium text-gray-700">Password</label>
                  <Link
                    to="/auth/forgot-password"
                    className="text-xs font-medium text-primary hover:underline"
                  >
                    Forgot password?
                  </Link>
                </div>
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
                size="lg"
                className="w-full mt-2"
                disabled={loading}
              >
                {loading ? 'Signing in…' : 'Log In'}
              </Button>
            </form>
          )}

          <div className="relative my-5">
            <div className="absolute inset-0 flex items-center">
              <div className="w-full border-t border-gray-200" />
            </div>
            <div className="relative flex justify-center text-xs text-gray-400 bg-white px-2">
              or
            </div>
          </div>

          <p className="text-center text-sm text-gray-600">
            {isSignup ? (
              <>
                Already have an account?{' '}
                <button
                  type="button"
                  onClick={() => {
                    setIsSignup(false);
                    setVerification(null);
                    setError('');
                  }}
                  className="text-primary font-medium hover:underline"
                >
                  Sign in
                </button>
              </>
            ) : (
              <>
                Don't have an account?{' '}
                <button
                  type="button"
                  onClick={() => {
                    setIsSignup(true);
                    setVerification(null);
                    setError('');
                  }}
                  className="text-primary font-medium hover:underline"
                >
                  Sign up
                </button>
              </>
            )}
          </p>
        </div>
      </motion.div>
    </div>
  );
}
