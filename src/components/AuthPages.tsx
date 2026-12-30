import { useEffect, useState, type FormEvent } from 'react';
import { ArrowLeft, CheckCircle2, KeyRound, Loader2, Lock, Mail, ShieldAlert, UserPlus } from 'lucide-react';
import { BrandLogo } from './BrandLogo';
import { apiRequest, ApiError } from '../lib/api';
import type { AuthStatus, UserProfile } from '../types';

export type AuthViewMode =
  | 'investigator-login'
  | 'investigator-register'
  | 'forgot-password'
  | 'reset-new-password'
  | 'admin-login';

interface AuthPagesProps {
  mode: AuthViewMode;
  authStatus: AuthStatus | null;
  initialResetToken?: string;
  onModeChange: (mode: AuthViewMode) => void;
  onBackHome: () => void;
  onAuthenticated: (token: string, user: UserProfile) => void;
  onRefreshAuthStatus: () => void;
}

export function AuthPages({
  mode,
  authStatus,
  initialResetToken = '',
  onModeChange,
  onBackHome,
  onAuthenticated,
  onRefreshAuthStatus,
}: AuthPagesProps) {
  const [fullName, setFullName] = useState('');
  const [email, setEmail] = useState('');
  const [password, setPassword] = useState('');
  const [confirmPassword, setConfirmPassword] = useState('');
  const [organization, setOrganization] = useState('');
  const [badgeId, setBadgeId] = useState('');
  const [resetToken, setResetToken] = useState(initialResetToken);
  const [validatingToken, setValidatingToken] = useState(false);
  const [tokenValid, setTokenValid] = useState<boolean | null>(null);
  const [tokenRole, setTokenRole] = useState<'investigator' | 'admin'>('investigator');
  const [resetEmailSent, setResetEmailSent] = useState(false);
  const [resetComplete, setResetComplete] = useState(false);
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [infoMessage, setInfoMessage] = useState<string | null>(null);

  useEffect(() => {
    if (initialResetToken) {
      setResetToken(initialResetToken);
    }
  }, [initialResetToken]);

  useEffect(() => {
    if (mode !== 'reset-new-password') return;
    let cancelled = false;
    setError(null);
    setInfoMessage(null);
    setResetComplete(false);

    if (!resetToken.trim()) {
      setTokenValid(false);
      setError('This password reset link is missing a valid token. Please request a new reset email.');
      return;
    }

    setValidatingToken(true);
    setTokenValid(null);
    apiRequest<{ valid: boolean; role: 'investigator' | 'admin'; expiresAt: string }>(
      `/api/auth/reset-password/validate?token=${encodeURIComponent(resetToken.trim())}`,
    )
      .then((res) => {
        if (cancelled) return;
        setTokenValid(res.valid);
        setTokenRole(res.role);
      })
      .catch((err) => {
        if (cancelled) return;
        setTokenValid(false);
        setError(
          err instanceof ApiError
            ? err.message
            : 'This password reset link is invalid or has expired.',
        );
      })
      .finally(() => {
        if (!cancelled) setValidatingToken(false);
      });

    return () => {
      cancelled = true;
    };
  }, [mode, resetToken]);

  const resetFeedback = () => {
    setError(null);
    setInfoMessage(null);
  };

  const handleInvestigatorLogin = async (e: FormEvent) => {
    e.preventDefault();
    resetFeedback();
    setLoading(true);
    try {
      const data = await apiRequest<{ token: string; user: UserProfile }>('/api/auth/login', {
        method: 'POST',
        body: JSON.stringify({ email, password }),
      });
      onAuthenticated(data.token, data.user);
    } catch (err) {
      setError(err instanceof ApiError ? err.message : 'Unable to sign in. Please try again.');
    } finally {
      setLoading(false);
    }
  };

  const handleInvestigatorRegister = async (e: FormEvent) => {
    e.preventDefault();
    resetFeedback();
    if (password !== confirmPassword) {
      setError('Passwords do not match.');
      return;
    }
    setLoading(true);
    try {
      const data = await apiRequest<{ token: string; user: UserProfile }>('/api/auth/register', {
        method: 'POST',
        body: JSON.stringify({ fullName, email, password, organization, badgeId }),
      });
      onAuthenticated(data.token, data.user);
    } catch (err) {
      setError(err instanceof ApiError ? err.message : 'Registration failed.');
    } finally {
      setLoading(false);
    }
  };

  const handleAdminLogin = async (e: FormEvent) => {
    e.preventDefault();
    resetFeedback();
    setLoading(true);
    try {
      const data = await apiRequest<{ token: string; user: UserProfile }>('/api/auth/admin/login', {
        method: 'POST',
        body: JSON.stringify({ email, password }),
      });
      onAuthenticated(data.token, data.user);
    } catch (err) {
      setError(err instanceof ApiError ? err.message : 'Administrator sign-in failed.');
    } finally {
      setLoading(false);
    }
  };

  const handleAdminSetup = async (e: FormEvent) => {
    e.preventDefault();
    resetFeedback();
    if (password !== confirmPassword) {
      setError('Passwords do not match.');
      return;
    }
    setLoading(true);
    try {
      const data = await apiRequest<{ token: string; user: UserProfile }>('/api/auth/admin/setup', {
        method: 'POST',
        body: JSON.stringify({
          fullName,
          email,
          password,
          organization: organization || 'TMM Platform Administration',
        }),
      });
      onRefreshAuthStatus();
      onAuthenticated(data.token, data.user);
    } catch (err) {
      setError(err instanceof ApiError ? err.message : 'Initial admin setup failed.');
    } finally {
      setLoading(false);
    }
  };

  const handleRequestReset = async (e: FormEvent) => {
    e.preventDefault();
    resetFeedback();
    setResetEmailSent(false);
    setLoading(true);
    try {
      const data = await apiRequest<{ ok: boolean; message: string }>(
        '/api/auth/forgot-password',
        {
          method: 'POST',
          body: JSON.stringify({ email }),
        },
      );
      if (data.ok) {
        setInfoMessage(data.message);
        setResetEmailSent(true);
      } else {
        setError(data.message || 'Unable to send password reset email.');
      }
    } catch (err) {
      setError(
        err instanceof ApiError
          ? err.message
          : 'Could not send password reset email. Please try again later.',
      );
    } finally {
      setLoading(false);
    }
  };

  const handleApplyReset = async (e: FormEvent) => {
    e.preventDefault();
    resetFeedback();
    if (password.length < 8 || !/[A-Za-z]/.test(password) || !/[0-9]/.test(password)) {
      setError('New password must be at least 8 characters and include both letters and numbers.');
      return;
    }
    if (password !== confirmPassword) {
      setError('New passwords do not match.');
      return;
    }
    setLoading(true);
    try {
      const data = await apiRequest<{
        ok: boolean;
        role: 'investigator' | 'admin';
        message: string;
      }>('/api/auth/reset-password', {
        method: 'POST',
        body: JSON.stringify({ token: resetToken.trim(), newPassword: password }),
      });
      setResetComplete(true);
      setInfoMessage(data.message);
      setPassword('');
      setConfirmPassword('');
      setResetToken('');
      const targetMode: AuthViewMode =
        data.role === 'admin' ? 'admin-login' : 'investigator-login';
      setTimeout(() => {
        resetFeedback();
        setResetComplete(false);
        onModeChange(targetMode);
      }, 1800);
    } catch (err) {
      setError(err instanceof ApiError ? err.message : 'Password reset failed.');
    } finally {
      setLoading(false);
    }
  };

  const isAdminFirstRun = mode === 'admin-login' && Boolean(authStatus?.adminSetupRequired);

  return (
    <div className="eg-grid-bg flex min-h-screen flex-col items-center justify-center bg-[#080B09] px-4 py-10">
      <div className="mb-6 w-full max-w-md">
        <button
          type="button"
          onClick={onBackHome}
          className="inline-flex items-center gap-2 text-sm text-[#8A9B90] transition-colors hover:text-[#F4FAF6]"
        >
          <ArrowLeft className="h-4 w-4" />
          Back to EVIDENCE GUARD
        </button>
      </div>

      <div className="w-full max-w-md rounded-xl border border-[#1E2821] bg-[#0F1411] p-7 sm:p-8">
        <div className="flex flex-col items-center text-center">
          <BrandLogo size="lg" />
          <h1 className="mt-4 text-xl font-bold tracking-tight text-[#F4FAF6]">
            {mode === 'investigator-login' && 'Investigator Sign In'}
            {mode === 'investigator-register' && 'Create Investigator Account'}
            {mode === 'forgot-password' && 'Reset Password'}
            {mode === 'reset-new-password' && 'Set New Password'}
            {mode === 'admin-login' &&
              (isAdminFirstRun ? 'Initial Administrator Setup' : 'Administrator Login')}
          </h1>
          <p className="mt-1.5 text-sm text-[#8A9B90]">
            {mode === 'investigator-login' &&
              'Access your private evidence workspace, verification tools, and custody records.'}
            {mode === 'investigator-register' &&
              'Register an individual investigator account with backend-verified credentials.'}
            {mode === 'forgot-password' &&
              'Enter your registered email address to receive a secure, single-use password reset link.'}
            {mode === 'reset-new-password' &&
              `Choose a strong new password for your EVIDENCE GUARD ${tokenRole === 'admin' ? 'administrator' : 'investigator'} account.`}
            {mode === 'admin-login' &&
              (isAdminFirstRun
                ? 'No administrator account exists yet. Complete this one-time setup to lock the console.'
                : 'Restricted console for authorized platform administrators only.')}
          </p>
        </div>

        {error && (
          <div className="mt-5 rounded-md border border-[#F43F5E]/40 bg-[#F43F5E]/10 px-3.5 py-2.5 text-sm text-[#FDA4AF]">
            {error}
          </div>
        )}
        {infoMessage && (
          <div className="mt-5 rounded-md border border-[#22E574]/40 bg-[#22E574]/10 px-3.5 py-2.5 text-sm text-[#86EFAC]">
            {infoMessage}
          </div>
        )}

        {/* Investigator Login */}
        {mode === 'investigator-login' && (
          <form onSubmit={handleInvestigatorLogin} className="mt-6 space-y-4">
            <div>
              <label className="mb-1.5 block text-xs font-medium text-[#C7D6CC]">Email Address</label>
              <input
                type="email"
                required
                value={email}
                onChange={(e) => setEmail(e.target.value)}
                placeholder="investigator@agency.org"
                className="w-full rounded-md border border-[#2B3A30] bg-[#080B09] px-3.5 py-2.5 text-sm text-[#F4FAF6] placeholder-[#5B6B60] focus:border-[#22E574] focus:outline-none"
              />
            </div>
            <div>
              <div className="mb-1.5 flex items-center justify-between">
                <label className="text-xs font-medium text-[#C7D6CC]">Password</label>
                <button
                  type="button"
                  onClick={() => {
                    resetFeedback();
                    onModeChange('forgot-password');
                  }}
                  className="text-xs text-[#22E574] hover:underline"
                >
                  Forgot password?
                </button>
              </div>
              <input
                type="password"
                required
                value={password}
                onChange={(e) => setPassword(e.target.value)}
                placeholder="Enter your password"
                className="w-full rounded-md border border-[#2B3A30] bg-[#080B09] px-3.5 py-2.5 text-sm text-[#F4FAF6] placeholder-[#5B6B60] focus:border-[#22E574] focus:outline-none"
              />
            </div>
            <button
              type="submit"
              disabled={loading}
              className="mt-2 flex w-full items-center justify-center gap-2 rounded-md bg-[#22E574] px-4 py-2.5 text-sm font-semibold text-[#050A07] transition-colors hover:bg-[#1BD167] disabled:opacity-60"
            >
              {loading ? <Loader2 className="h-4 w-4 animate-spin" /> : <Lock className="h-4 w-4" />}
              Sign In
            </button>

            <div className="border-t border-[#1E2821] pt-4 text-center text-xs text-[#8A9B90]">
              New investigator?{' '}
              <button
                type="button"
                onClick={() => {
                  resetFeedback();
                  onModeChange('investigator-register');
                }}
                className="font-medium text-[#22E574] hover:underline"
              >
                Create an account
              </button>
              <span className="mx-2 text-[#2B3A30]">·</span>
              <button
                type="button"
                onClick={() => {
                  resetFeedback();
                  onModeChange('admin-login');
                }}
                className="text-[#C7D6CC] hover:text-[#F4FAF6] hover:underline"
              >
                Administrator Login
              </button>
            </div>
          </form>
        )}

        {/* Investigator Registration */}
        {mode === 'investigator-register' && (
          <form onSubmit={handleInvestigatorRegister} className="mt-6 space-y-3.5">
            {authStatus && !authStatus.allowInvestigatorRegistration && (
              <div className="rounded-md border border-[#F59E0B]/40 bg-[#F59E0B]/10 px-3.5 py-2.5 text-xs text-[#FCD34D]">
                New investigator sign-ups are temporarily disabled by the platform administrator.
              </div>
            )}
            <div>
              <label className="mb-1 block text-xs font-medium text-[#C7D6CC]">Full Name</label>
              <input
                type="text"
                required
                minLength={2}
                value={fullName}
                onChange={(e) => setFullName(e.target.value)}
                placeholder="Aarav Sharma"
                className="w-full rounded-md border border-[#2B3A30] bg-[#080B09] px-3.5 py-2 text-sm text-[#F4FAF6] placeholder-[#5B6B60] focus:border-[#22E574] focus:outline-none"
              />
            </div>
            <div>
              <label className="mb-1 block text-xs font-medium text-[#C7D6CC]">Email Address</label>
              <input
                type="email"
                required
                value={email}
                onChange={(e) => setEmail(e.target.value)}
                placeholder="aarav@forensics.org"
                className="w-full rounded-md border border-[#2B3A30] bg-[#080B09] px-3.5 py-2 text-sm text-[#F4FAF6] placeholder-[#5B6B60] focus:border-[#22E574] focus:outline-none"
              />
            </div>
            <div className="grid grid-cols-2 gap-3">
              <div>
                <label className="mb-1 block text-xs font-medium text-[#C7D6CC]">Organization</label>
                <input
                  type="text"
                  value={organization}
                  onChange={(e) => setOrganization(e.target.value)}
                  placeholder="Optional"
                  className="w-full rounded-md border border-[#2B3A30] bg-[#080B09] px-3 py-2 text-sm text-[#F4FAF6] placeholder-[#5B6B60] focus:border-[#22E574] focus:outline-none"
                />
              </div>
              <div>
                <label className="mb-1 block text-xs font-medium text-[#C7D6CC]">Badge / ID</label>
                <input
                  type="text"
                  value={badgeId}
                  onChange={(e) => setBadgeId(e.target.value)}
                  placeholder="Optional"
                  className="w-full rounded-md border border-[#2B3A30] bg-[#080B09] px-3 py-2 text-sm text-[#F4FAF6] placeholder-[#5B6B60] focus:border-[#22E574] focus:outline-none"
                />
              </div>
            </div>
            <div>
              <label className="mb-1 block text-xs font-medium text-[#C7D6CC]">
                Password (min 8 chars, letters &amp; numbers)
              </label>
              <input
                type="password"
                required
                minLength={8}
                value={password}
                onChange={(e) => setPassword(e.target.value)}
                placeholder="Create a strong password"
                className="w-full rounded-md border border-[#2B3A30] bg-[#080B09] px-3.5 py-2 text-sm text-[#F4FAF6] placeholder-[#5B6B60] focus:border-[#22E574] focus:outline-none"
              />
            </div>
            <div>
              <label className="mb-1 block text-xs font-medium text-[#C7D6CC]">Confirm Password</label>
              <input
                type="password"
                required
                value={confirmPassword}
                onChange={(e) => setConfirmPassword(e.target.value)}
                placeholder="Re-enter password"
                className="w-full rounded-md border border-[#2B3A30] bg-[#080B09] px-3.5 py-2 text-sm text-[#F4FAF6] placeholder-[#5B6B60] focus:border-[#22E574] focus:outline-none"
              />
            </div>
            <button
              type="submit"
              disabled={loading || (authStatus ? !authStatus.allowInvestigatorRegistration : false)}
              className="mt-2 flex w-full items-center justify-center gap-2 rounded-md bg-[#22E574] px-4 py-2.5 text-sm font-semibold text-[#050A07] transition-colors hover:bg-[#1BD167] disabled:opacity-60"
            >
              {loading ? <Loader2 className="h-4 w-4 animate-spin" /> : <UserPlus className="h-4 w-4" />}
              Register Account
            </button>
            <div className="border-t border-[#1E2821] pt-4 text-center text-xs text-[#8A9B90]">
              Already have an account?{' '}
              <button
                type="button"
                onClick={() => {
                  resetFeedback();
                  onModeChange('investigator-login');
                }}
                className="font-medium text-[#22E574] hover:underline"
              >
                Sign in
              </button>
            </div>
          </form>
        )}

        {/* Password Reset Email Request */}
        {mode === 'forgot-password' && (
          <div className="mt-6 space-y-5">
            {authStatus && !authStatus.emailServiceConfigured && (
              <div className="flex items-start gap-2.5 rounded-md border border-[#F59E0B]/40 bg-[#F59E0B]/10 p-3 text-xs leading-relaxed text-[#FCD34D]">
                <ShieldAlert className="mt-0.5 h-4 w-4 shrink-0" />
                <span>
                  Outbound email delivery (SMTP) is not yet configured on this server. Add{' '}
                  <code>SMTP_HOST</code>, <code>SMTP_PORT</code>, <code>SMTP_USER</code>,{' '}
                  <code>SMTP_PASS</code>, and <code>SMTP_FROM</code> in server secrets (for Gmail,
                  use <code>smtp.gmail.com</code> and a Google App Password) to deliver reset
                  emails.
                </span>
              </div>
            )}

            {!resetEmailSent ? (
              <form onSubmit={handleRequestReset} className="space-y-4">
                <div>
                  <label className="mb-1.5 block text-xs font-medium text-[#C7D6CC]">
                    Registered Email Address
                  </label>
                  <input
                    type="email"
                    required
                    value={email}
                    onChange={(e) => setEmail(e.target.value)}
                    placeholder="investigator@gmail.com"
                    className="w-full rounded-md border border-[#2B3A30] bg-[#080B09] px-3.5 py-2.5 text-sm text-[#F4FAF6] placeholder-[#5B6B60] focus:border-[#22E574] focus:outline-none"
                  />
                </div>
                <button
                  type="submit"
                  disabled={loading}
                  className="flex w-full items-center justify-center gap-2 rounded-md bg-[#22E574] px-4 py-2.5 text-sm font-semibold text-[#050A07] transition-colors hover:bg-[#1BD167] disabled:opacity-60"
                >
                  {loading ? <Loader2 className="h-4 w-4 animate-spin" /> : <Mail className="h-4 w-4" />}
                  {loading ? 'Sending Reset Email…' : 'Send Reset Link'}
                </button>
              </form>
            ) : (
              <div className="space-y-4 rounded-md border border-[#1E2821] bg-[#080B09] p-4 text-center">
                <CheckCircle2 className="mx-auto h-7 w-7 text-[#22E574]" />
                <p className="text-sm font-medium text-[#F4FAF6]">Check Your Email Inbox</p>
                <p className="text-xs leading-relaxed text-[#8A9B90]">
                  We sent a single-use password reset link valid for 30 minutes. Open the link from
                  your email to choose a new password.
                </p>
                <button
                  type="button"
                  onClick={() => {
                    resetFeedback();
                    setResetEmailSent(false);
                  }}
                  className="text-xs font-medium text-[#22E574] hover:underline"
                >
                  Send to a different email or resend
                </button>
              </div>
            )}

            <div className="border-t border-[#1E2821] pt-4 text-center text-xs text-[#8A9B90]">
              <button
                type="button"
                onClick={() => {
                  resetFeedback();
                  setResetEmailSent(false);
                  onModeChange('investigator-login');
                }}
                className="text-[#22E574] hover:underline"
              >
                Return to Sign In
              </button>
            </div>
          </div>
        )}

        {/* Dedicated Reset New Password Page (opened from emailed single-use link) */}
        {mode === 'reset-new-password' && (
          <div className="mt-6 space-y-5">
            {validatingToken ? (
              <div className="flex flex-col items-center justify-center py-8 text-center">
                <Loader2 className="h-6 w-6 animate-spin text-[#22E574]" />
                <p className="mt-3 text-sm text-[#8A9B90]">Verifying secure reset link…</p>
              </div>
            ) : resetComplete ? (
              <div className="space-y-3 rounded-md border border-[#22E574]/40 bg-[#22E574]/10 p-5 text-center">
                <CheckCircle2 className="mx-auto h-7 w-7 text-[#22E574]" />
                <p className="text-sm font-semibold text-[#F4FAF6]">Password Updated</p>
                <p className="text-xs text-[#C7D6CC]">
                  All previous sessions have been revoked. Redirecting you to Sign In…
                </p>
                <button
                  type="button"
                  onClick={() => {
                    resetFeedback();
                    setResetComplete(false);
                    onModeChange(tokenRole === 'admin' ? 'admin-login' : 'investigator-login');
                  }}
                  className="mt-1 inline-flex items-center justify-center rounded-md bg-[#22E574] px-4 py-2 text-xs font-semibold text-[#050A07] hover:bg-[#1BD167]"
                >
                  Go to Sign In
                </button>
              </div>
            ) : tokenValid ? (
              <form onSubmit={handleApplyReset} className="space-y-4">
                <div>
                  <label className="mb-1.5 block text-xs font-medium text-[#C7D6CC]">
                    New Password (min 8 chars, letters &amp; numbers)
                  </label>
                  <input
                    type="password"
                    required
                    minLength={8}
                    value={password}
                    onChange={(e) => setPassword(e.target.value)}
                    placeholder="Enter your new password"
                    className="w-full rounded-md border border-[#2B3A30] bg-[#080B09] px-3.5 py-2.5 text-sm text-[#F4FAF6] placeholder-[#5B6B60] focus:border-[#22E574] focus:outline-none"
                  />
                </div>
                <div>
                  <label className="mb-1.5 block text-xs font-medium text-[#C7D6CC]">
                    Confirm New Password
                  </label>
                  <input
                    type="password"
                    required
                    value={confirmPassword}
                    onChange={(e) => setConfirmPassword(e.target.value)}
                    placeholder="Re-enter your new password"
                    className="w-full rounded-md border border-[#2B3A30] bg-[#080B09] px-3.5 py-2.5 text-sm text-[#F4FAF6] placeholder-[#5B6B60] focus:border-[#22E574] focus:outline-none"
                  />
                </div>
                <button
                  type="submit"
                  disabled={loading}
                  className="flex w-full items-center justify-center gap-2 rounded-md bg-[#22E574] px-4 py-2.5 text-sm font-semibold text-[#050A07] transition-colors hover:bg-[#1BD167] disabled:opacity-60"
                >
                  {loading ? <Loader2 className="h-4 w-4 animate-spin" /> : <KeyRound className="h-4 w-4" />}
                  {loading ? 'Updating Password…' : 'Update Password'}
                </button>
              </form>
            ) : (
              <div className="space-y-4 text-center">
                <button
                  type="button"
                  onClick={() => {
                    resetFeedback();
                    setResetEmailSent(false);
                    onModeChange('forgot-password');
                  }}
                  className="w-full rounded-md bg-[#22E574] px-4 py-2.5 text-sm font-semibold text-[#050A07] hover:bg-[#1BD167]"
                >
                  Request a New Reset Link
                </button>
              </div>
            )}

            <div className="border-t border-[#1E2821] pt-4 text-center text-xs text-[#8A9B90]">
              <button
                type="button"
                onClick={() => {
                  resetFeedback();
                  setResetToken('');
                  onModeChange(tokenRole === 'admin' ? 'admin-login' : 'investigator-login');
                }}
                className="text-[#22E574] hover:underline"
              >
                Return to Sign In
              </button>
            </div>
          </div>
        )}

        {/* Separate Administrator Login / One-Time First-Run Setup */}
        {mode === 'admin-login' && (
          <div className="mt-6">
            {isAdminFirstRun ? (
              <form onSubmit={handleAdminSetup} className="space-y-3.5">
                <div className="flex items-start gap-2.5 rounded-md border border-[#F59E0B]/40 bg-[#F59E0B]/10 p-3 text-xs leading-relaxed text-[#FCD34D]">
                  <ShieldAlert className="mt-0.5 h-4 w-4 shrink-0" />
                  <span>
                    One-time setup: creating the first administrator permanently locks this setup
                    form. You can also configure <code>ADMIN_EMAIL</code> and{' '}
                    <code>ADMIN_INITIAL_PASSWORD</code> via server environment variables.
                  </span>
                </div>
                <div>
                  <label className="mb-1 block text-xs font-medium text-[#C7D6CC]">Administrator Name</label>
                  <input
                    type="text"
                    required
                    minLength={2}
                    value={fullName}
                    onChange={(e) => setFullName(e.target.value)}
                    placeholder="Platform Creator"
                    className="w-full rounded-md border border-[#2B3A30] bg-[#080B09] px-3.5 py-2 text-sm text-[#F4FAF6] focus:border-[#22E574] focus:outline-none"
                  />
                </div>
                <div>
                  <label className="mb-1 block text-xs font-medium text-[#C7D6CC]">Administrator Email</label>
                  <input
                    type="email"
                    required
                    value={email}
                    onChange={(e) => setEmail(e.target.value)}
                    placeholder="admin@tmm-security.org"
                    className="w-full rounded-md border border-[#2B3A30] bg-[#080B09] px-3.5 py-2 text-sm text-[#F4FAF6] focus:border-[#22E574] focus:outline-none"
                  />
                </div>
                <div>
                  <label className="mb-1 block text-xs font-medium text-[#C7D6CC]">
                    Password (min 10 chars, letters &amp; numbers)
                  </label>
                  <input
                    type="password"
                    required
                    minLength={10}
                    value={password}
                    onChange={(e) => setPassword(e.target.value)}
                    className="w-full rounded-md border border-[#2B3A30] bg-[#080B09] px-3.5 py-2 text-sm text-[#F4FAF6] focus:border-[#22E574] focus:outline-none"
                  />
                </div>
                <div>
                  <label className="mb-1 block text-xs font-medium text-[#C7D6CC]">Confirm Password</label>
                  <input
                    type="password"
                    required
                    value={confirmPassword}
                    onChange={(e) => setConfirmPassword(e.target.value)}
                    className="w-full rounded-md border border-[#2B3A30] bg-[#080B09] px-3.5 py-2 text-sm text-[#F4FAF6] focus:border-[#22E574] focus:outline-none"
                  />
                </div>
                <button
                  type="submit"
                  disabled={loading}
                  className="mt-2 flex w-full items-center justify-center gap-2 rounded-md bg-[#22E574] px-4 py-2.5 text-sm font-semibold text-[#050A07] hover:bg-[#1BD167] disabled:opacity-60"
                >
                  {loading ? <Loader2 className="h-4 w-4 animate-spin" /> : <Lock className="h-4 w-4" />}
                  Claim Administrator Account
                </button>
              </form>
            ) : (
              <form onSubmit={handleAdminLogin} className="space-y-4">
                <div>
                  <label className="mb-1.5 block text-xs font-medium text-[#C7D6CC]">
                    Administrator Email
                  </label>
                  <input
                    type="email"
                    required
                    value={email}
                    onChange={(e) => setEmail(e.target.value)}
                    placeholder="admin@tmm-security.org"
                    className="w-full rounded-md border border-[#2B3A30] bg-[#080B09] px-3.5 py-2.5 text-sm text-[#F4FAF6] placeholder-[#5B6B60] focus:border-[#22E574] focus:outline-none"
                  />
                </div>
                <div>
                  <div className="mb-1.5 flex items-center justify-between">
                    <label className="text-xs font-medium text-[#C7D6CC]">Password</label>
                    <button
                      type="button"
                      onClick={() => {
                        resetFeedback();
                        setResetEmailSent(false);
                        onModeChange('forgot-password');
                      }}
                      className="text-xs text-[#22E574] hover:underline"
                    >
                      Forgot password?
                    </button>
                  </div>
                  <input
                    type="password"
                    required
                    value={password}
                    onChange={(e) => setPassword(e.target.value)}
                    placeholder="Enter administrator password"
                    className="w-full rounded-md border border-[#2B3A30] bg-[#080B09] px-3.5 py-2.5 text-sm text-[#F4FAF6] placeholder-[#5B6B60] focus:border-[#22E574] focus:outline-none"
                  />
                </div>
                <button
                  type="submit"
                  disabled={loading}
                  className="mt-2 flex w-full items-center justify-center gap-2 rounded-md bg-[#22E574] px-4 py-2.5 text-sm font-semibold text-[#050A07] hover:bg-[#1BD167] disabled:opacity-60"
                >
                  {loading ? <Loader2 className="h-4 w-4 animate-spin" /> : <Lock className="h-4 w-4" />}
                  Sign In as Administrator
                </button>
              </form>
            )}
            <div className="mt-5 border-t border-[#1E2821] pt-4 text-center text-xs text-[#8A9B90]">
              Public administrator account creation is disabled.{' '}
              <button
                type="button"
                onClick={() => {
                  resetFeedback();
                  onModeChange('investigator-login');
                }}
                className="text-[#22E574] hover:underline"
              >
                Investigator Login
              </button>
            </div>
          </div>
        )}
      </div>

      <div className="mt-6 text-center">
        <p className="font-mono text-xs font-semibold tracking-[0.08em] text-[#E6EDE8]">
          EVIDENCE GUARD · PRESERVE<span className="text-[#22E574]">.</span>{' '}
          <span className="text-[#22E574]">VERIFY</span>.{' '}
          PROTECT<span className="text-[#22E574]">.</span>
        </p>
        <p className="mt-1 text-xs text-[#5B6B60]">
          Securing Digital Evidence. Preserving Digital Trust.
        </p>
      </div>
    </div>
  );
}
