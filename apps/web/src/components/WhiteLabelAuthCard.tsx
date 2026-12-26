'use client';

import React, { useEffect, useState } from 'react';
import Link from 'next/link';
import { useSearchParams } from 'next/navigation';
import { api, OrgBranding } from '@/lib/api';
import { useAuth } from '@/context/AuthContext';
import {
  Shield,
  KeyRound,
  Mail,
  Smartphone,
  Loader2,
  AlertCircle,
  CheckCircle2,
  ArrowRight,
  Eye,
  EyeOff,
  RefreshCw,
} from 'lucide-react';

type AuthMode = 'password' | 'otp' | 'totp';

const DEFAULT_BRANDING: OrgBranding = {
  organizationId: null,
  slug: null,
  name: 'IdentityHub',
  logoUrl: null,
  primaryColor: '#0F172A',
  loginTitle: 'Sign in to IdentityHub',
  requireMfa: false,
  isDefaultBranding: true,
};

function isSafeReturnTo(url: string | null): url is string {
  if (!url) return false;
  if (url.startsWith('/') && !url.startsWith('//')) return true;
  try {
    const parsed = new URL(url);
    return (
      parsed.hostname === 'localhost' ||
      parsed.hostname === '127.0.0.1' ||
      parsed.origin === window.location.origin
    );
  } catch {
    return false;
  }
}

export function WhiteLabelAuthCard() {
  const searchParams = useSearchParams();
  const { refreshUser } = useAuth();

  const clientId = searchParams.get('client_id') || '';
  const orgSlug = searchParams.get('org') || '';
  const returnTo = searchParams.get('return_to');

  const [branding, setBranding] = useState<OrgBranding>(DEFAULT_BRANDING);
  const [isLoadingBranding, setIsLoadingBranding] = useState(Boolean(clientId || orgSlug));

  const [mode, setMode] = useState<AuthMode>('password');
  const [email, setEmail] = useState('');
  const [password, setPassword] = useState('');
  const [showPassword, setShowPassword] = useState(false);

  // Email OTP
  const [otpSent, setOtpSent] = useState(false);
  const [otpCode, setOtpCode] = useState('');
  const [otpStatusMsg, setOtpStatusMsg] = useState<string | null>(null);
  const [isSendingOtp, setIsSendingOtp] = useState(false);

  // Direct TOTP
  const [totpCode, setTotpCode] = useState('');

  // 2FA TOTP Challenge
  const [mfaToken, setMfaToken] = useState<string | null>(null);
  const [mfaCode, setMfaCode] = useState('');

  const [isSubmitting, setIsSubmitting] = useState(false);
  const [error, setError] = useState<string | null>(null);

  useEffect(() => {
    if (!clientId && !orgSlug) {
      setBranding(DEFAULT_BRANDING);
      setIsLoadingBranding(false);
      return;
    }

    let cancelled = false;
    setIsLoadingBranding(true);
    api.public
      .getBranding({ org: orgSlug || undefined, clientId: clientId || undefined })
      .then((res) => {
        if (!cancelled && res.branding) {
          setBranding(res.branding);
        }
      })
      .catch(() => {
        if (!cancelled) setBranding(DEFAULT_BRANDING);
      })
      .finally(() => {
        if (!cancelled) setIsLoadingBranding(false);
      });

    return () => {
      cancelled = true;
    };
  }, [clientId, orgSlug]);

  const finishSignIn = async () => {
    await refreshUser();
    if (isSafeReturnTo(returnTo)) {
      window.location.href = returnTo;
      return;
    }
    window.location.href = process.env.NEXT_PUBLIC_DASHBOARD_URL || 'http://localhost:3002';
  };

  const handlePasswordSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    setIsSubmitting(true);
    setError(null);

    try {
      const res = await api.auth.login({ email, password });
      if (res.requiresTotp && res.mfaToken) {
        setMfaToken(res.mfaToken);
        setMfaCode('');
        return;
      }
      await finishSignIn();
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Unable to sign in.');
    } finally {
      setIsSubmitting(false);
    }
  };

  const handleSendOtp = async (e?: React.FormEvent) => {
    if (e) e.preventDefault();
    if (!email) {
      setError('Enter your email address first.');
      return;
    }
    setIsSendingOtp(true);
    setError(null);
    setOtpStatusMsg(null);
    try {
      const res = await api.auth.sendOtp(email);
      setOtpSent(true);
      setOtpStatusMsg(res.message || '6-digit code dispatched to your inbox.');
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Failed to send login code.');
    } finally {
      setIsSendingOtp(false);
    }
  };

  const handleVerifyOtp = async (e: React.FormEvent) => {
    e.preventDefault();
    setIsSubmitting(true);
    setError(null);
    try {
      const res = await api.auth.verifyOtp({ email, code: otpCode.trim() });
      if (res.requiresTotp && res.mfaToken) {
        setMfaToken(res.mfaToken);
        setMfaCode('');
        setOtpStatusMsg(null);
        return;
      }
      await finishSignIn();
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Invalid or expired code.');
    } finally {
      setIsSubmitting(false);
    }
  };

  const handleDirectTotpSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    setIsSubmitting(true);
    setError(null);
    try {
      await api.auth.verifyTotpLogin({ email, code: totpCode.trim() });
      await finishSignIn();
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Invalid authenticator code.');
    } finally {
      setIsSubmitting(false);
    }
  };

  const handleMfaChallengeSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!mfaToken) return;
    setIsSubmitting(true);
    setError(null);
    try {
      await api.auth.verifyTotpChallenge({ mfaToken, code: mfaCode.trim() });
      await finishSignIn();
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Invalid authenticator code.');
    } finally {
      setIsSubmitting(false);
    }
  };

  const accent = branding.primaryColor || '#0F172A';
  const monogram = branding.name
    .split(/\s+/)
    .slice(0, 2)
    .map((w) => w[0]?.toUpperCase() || '')
    .join('');

  const signupHref = (() => {
    const q = new URLSearchParams();
    if (clientId) q.set('client_id', clientId);
    if (orgSlug) q.set('org', orgSlug);
    if (returnTo) q.set('return_to', returnTo);
    const qs = q.toString();
    return `/signup${qs ? `?${qs}` : ''}`;
  })();

  return (
    <div
      className="min-h-screen flex flex-col items-center justify-center px-4 py-12 bg-[#F8FAFC]"
      style={{
        backgroundImage: `radial-gradient(at 50% 0%, ${accent}14 0px, transparent 55%)`,
      }}
    >
      <div className="w-full max-w-[420px] space-y-5">
        {/* Main Clerk-Style Card */}
        <div className="bg-white border border-slate-200/80 rounded-2xl shadow-card overflow-hidden">
          <div className="h-1.5 w-full" style={{ backgroundColor: accent }} />

          <div className="p-7 sm:p-8 space-y-6">
            {/* Brand Header */}
            <div className="text-center space-y-2.5">
              <div className="flex justify-center">
                {branding.logoUrl ? (
                  // eslint-disable-next-line @next/next/no-img-element
                  <img
                    src={branding.logoUrl}
                    alt={branding.name}
                    className="w-11 h-11 rounded-xl object-cover border border-slate-200/80 shadow-sm"
                  />
                ) : (
                  <div
                    className="w-11 h-11 rounded-xl text-white flex items-center justify-center font-bold text-sm shadow-sm"
                    style={{ backgroundColor: accent }}
                  >
                    {monogram || <Shield className="w-5 h-5" />}
                  </div>
                )}
              </div>

              <div>
                <h1 className="text-lg font-semibold tracking-tight text-slate-900">
                  {isLoadingBranding ? 'Loading workspace...' : branding.loginTitle}
                </h1>
                <p className="text-xs text-slate-500 mt-1">
                  {branding.clientName
                    ? `Continue to ${branding.clientName}`
                    : `Centralized access for ${branding.name}`}
                </p>
              </div>
            </div>

            {/* Error / Status Banners */}
            {error && (
              <div className="p-3 rounded-xl bg-red-50 border border-red-200 flex items-start gap-2.5 text-xs text-red-700">
                <AlertCircle className="w-4 h-4 text-red-600 shrink-0 mt-0.5" />
                <span>{error}</span>
              </div>
            )}

            {otpStatusMsg && (
              <div className="p-3 rounded-xl bg-emerald-50 border border-emerald-200 flex items-start gap-2.5 text-xs text-emerald-700">
                <CheckCircle2 className="w-4 h-4 text-emerald-600 shrink-0 mt-0.5" />
                <span>{otpStatusMsg}</span>
              </div>
            )}

            {/* 2FA TOTP Challenge State */}
            {mfaToken ? (
              <form onSubmit={handleMfaChallengeSubmit} className="space-y-4">
                <div className="p-3 rounded-xl bg-slate-50 border border-slate-200/80 flex items-start gap-2.5 text-xs">
                  <Smartphone className="w-4 h-4 text-slate-700 mt-0.5 shrink-0" />
                  <div>
                    <p className="font-semibold text-slate-900">Two-Factor Verification</p>
                    <p className="text-slate-600 mt-0.5">
                      Enter the 6-digit code from your authenticator app for{' '}
                      <span className="font-medium text-slate-900">{email}</span>.
                    </p>
                  </div>
                </div>

                <div>
                  <div className="flex items-center justify-between mb-1.5">
                    <label htmlFor="mfa-code" className="text-xs font-medium text-slate-700">
                      Authenticator Code
                    </label>
                    <button
                      type="button"
                      onClick={() => {
                        setMfaToken(null);
                        setMfaCode('');
                        setError(null);
                      }}
                      className="text-xs font-medium text-slate-500 hover:text-slate-900"
                    >
                      Back
                    </button>
                  </div>
                  <input
                    id="mfa-code"
                    type="text"
                    inputMode="numeric"
                    autoComplete="one-time-code"
                    autoFocus
                    maxLength={6}
                    required
                    value={mfaCode}
                    onChange={(e) => setMfaCode(e.target.value.replace(/\D/g, ''))}
                    placeholder="000000"
                    className="w-full px-3 py-2.5 text-center font-mono text-xl font-semibold tracking-[0.45em] rounded-xl border border-slate-200 focus:outline-none focus:ring-2 focus:ring-slate-900/15"
                  />
                </div>

                <button
                  type="submit"
                  disabled={isSubmitting || mfaCode.length !== 6}
                  style={{ backgroundColor: accent }}
                  className="w-full flex items-center justify-center gap-2 py-2.5 px-4 rounded-xl text-white text-xs font-semibold shadow-sm hover:opacity-95 transition-opacity disabled:opacity-50"
                >
                  {isSubmitting ? (
                    <>
                      <Loader2 className="w-4 h-4 animate-spin" />
                      <span>Verifying...</span>
                    </>
                  ) : (
                    <>
                      <span>Verify &amp; Continue</span>
                      <ArrowRight className="w-3.5 h-3.5" />
                    </>
                  )}
                </button>
              </form>
            ) : (
              <>
                {/* 3 Auth Method Tabs */}
                <div className="grid grid-cols-3 gap-1 p-1 rounded-xl bg-slate-100 border border-slate-200/60">
                  {[
                    { key: 'password', label: 'Password', icon: KeyRound },
                    { key: 'otp', label: 'Email OTP', icon: Mail },
                    { key: 'totp', label: 'TOTP', icon: Smartphone },
                  ].map((tab) => {
                    const Icon = tab.icon;
                    const active = mode === tab.key;
                    return (
                      <button
                        key={tab.key}
                        type="button"
                        onClick={() => {
                          setMode(tab.key as AuthMode);
                          setError(null);
                          setOtpStatusMsg(null);
                        }}
                        className={`flex items-center justify-center gap-1.5 py-1.5 rounded-lg text-xs font-medium transition-all ${
                          active
                            ? 'bg-white text-slate-900 shadow-sm'
                            : 'text-slate-500 hover:text-slate-900'
                        }`}
                      >
                        <Icon className="w-3.5 h-3.5" />
                        <span>{tab.label}</span>
                      </button>
                    );
                  })}
                </div>

                {/* Tab 1: Password */}
                {mode === 'password' && (
                  <form onSubmit={handlePasswordSubmit} className="space-y-4">
                    <div>
                      <label htmlFor="pw-email" className="block text-xs font-medium text-slate-700 mb-1.5">
                        Email address
                      </label>
                      <input
                        id="pw-email"
                        type="email"
                        autoComplete="email"
                        required
                        value={email}
                        onChange={(e) => setEmail(e.target.value)}
                        placeholder="you@company.com"
                        className="w-full px-3 py-2 text-sm rounded-xl border border-slate-200 focus:outline-none focus:ring-2 focus:ring-slate-900/15 focus:border-slate-400"
                      />
                    </div>

                    <div>
                      <div className="flex items-center justify-between mb-1.5">
                        <label htmlFor="pw-input" className="block text-xs font-medium text-slate-700">
                          Password
                        </label>
                        <Link
                          href="/forgot-password"
                          className="text-[11px] font-medium text-slate-500 hover:text-slate-900"
                        >
                          Forgot password?
                        </Link>
                      </div>
                      <div className="relative">
                        <input
                          id="pw-input"
                          type={showPassword ? 'text' : 'password'}
                          autoComplete="current-password"
                          required
                          value={password}
                          onChange={(e) => setPassword(e.target.value)}
                          placeholder="••••••••••••"
                          className="w-full px-3 py-2 pr-10 text-sm rounded-xl border border-slate-200 focus:outline-none focus:ring-2 focus:ring-slate-900/15 focus:border-slate-400"
                        />
                        <button
                          type="button"
                          onClick={() => setShowPassword(!showPassword)}
                          className="absolute inset-y-0 right-0 pr-3 flex items-center text-slate-400 hover:text-slate-600"
                          aria-label={showPassword ? 'Hide password' : 'Show password'}
                        >
                          {showPassword ? <EyeOff className="w-4 h-4" /> : <Eye className="w-4 h-4" />}
                        </button>
                      </div>
                    </div>

                    <button
                      type="submit"
                      disabled={isSubmitting}
                      style={{ backgroundColor: accent }}
                      className="w-full flex items-center justify-center gap-2 py-2.5 px-4 rounded-xl text-white text-xs font-semibold shadow-sm hover:opacity-95 transition-opacity disabled:opacity-50"
                    >
                      {isSubmitting ? (
                        <>
                          <Loader2 className="w-4 h-4 animate-spin" />
                          <span>Signing in...</span>
                        </>
                      ) : (
                        <>
                          <span>Continue</span>
                          <ArrowRight className="w-3.5 h-3.5" />
                        </>
                      )}
                    </button>
                  </form>
                )}

                {/* Tab 2: Email OTP */}
                {mode === 'otp' && (
                  <div className="space-y-4">
                    {!otpSent ? (
                      <form onSubmit={handleSendOtp} className="space-y-4">
                        <div>
                          <label htmlFor="otp-email" className="block text-xs font-medium text-slate-700 mb-1.5">
                            Email address
                          </label>
                          <input
                            id="otp-email"
                            type="email"
                            autoComplete="email"
                            required
                            value={email}
                            onChange={(e) => setEmail(e.target.value)}
                            placeholder="you@company.com"
                            className="w-full px-3 py-2 text-sm rounded-xl border border-slate-200 focus:outline-none focus:ring-2 focus:ring-slate-900/15 focus:border-slate-400"
                          />
                          <p className="text-[11px] text-slate-500 mt-1.5">
                            We&apos;ll send a single-use 6-digit login code to your email.
                          </p>
                        </div>

                        <button
                          type="submit"
                          disabled={isSendingOtp}
                          style={{ backgroundColor: accent }}
                          className="w-full flex items-center justify-center gap-2 py-2.5 px-4 rounded-xl text-white text-xs font-semibold shadow-sm hover:opacity-95 transition-opacity disabled:opacity-50"
                        >
                          {isSendingOtp ? (
                            <>
                              <Loader2 className="w-4 h-4 animate-spin" />
                              <span>Sending code...</span>
                            </>
                          ) : (
                            <>
                              <Mail className="w-3.5 h-3.5" />
                              <span>Send Login Code</span>
                            </>
                          )}
                        </button>
                      </form>
                    ) : (
                      <form onSubmit={handleVerifyOtp} className="space-y-4">
                        <div>
                          <div className="flex items-center justify-between mb-1.5">
                            <label htmlFor="otp-code" className="text-xs font-medium text-slate-700">
                              6-Digit Email Code
                            </label>
                            <button
                              type="button"
                              onClick={() => {
                                setOtpSent(false);
                                setOtpCode('');
                                setOtpStatusMsg(null);
                              }}
                              className="text-[11px] font-medium text-slate-500 hover:text-slate-900"
                            >
                              Change email
                            </button>
                          </div>
                          <input
                            id="otp-code"
                            type="text"
                            inputMode="numeric"
                            autoFocus
                            maxLength={6}
                            required
                            value={otpCode}
                            onChange={(e) => setOtpCode(e.target.value.replace(/\D/g, ''))}
                            placeholder="000000"
                            className="w-full px-3 py-2.5 text-center font-mono text-xl font-semibold tracking-[0.45em] rounded-xl border border-slate-200 focus:outline-none focus:ring-2 focus:ring-slate-900/15"
                          />
                        </div>

                        <button
                          type="submit"
                          disabled={isSubmitting || otpCode.length !== 6}
                          style={{ backgroundColor: accent }}
                          className="w-full flex items-center justify-center gap-2 py-2.5 px-4 rounded-xl text-white text-xs font-semibold shadow-sm hover:opacity-95 transition-opacity disabled:opacity-50"
                        >
                          {isSubmitting ? (
                            <>
                              <Loader2 className="w-4 h-4 animate-spin" />
                              <span>Verifying...</span>
                            </>
                          ) : (
                            <>
                              <span>Verify &amp; Continue</span>
                              <ArrowRight className="w-3.5 h-3.5" />
                            </>
                          )}
                        </button>

                        <button
                          type="button"
                          disabled={isSendingOtp}
                          onClick={() => handleSendOtp()}
                          className="w-full inline-flex items-center justify-center gap-1.5 text-xs text-slate-500 hover:text-slate-900"
                        >
                          <RefreshCw className={`w-3 h-3 ${isSendingOtp ? 'animate-spin' : ''}`} />
                          <span>Resend code</span>
                        </button>
                      </form>
                    )}
                  </div>
                )}

                {/* Tab 3: Direct Authenticator (TOTP) */}
                {mode === 'totp' && (
                  <form onSubmit={handleDirectTotpSubmit} className="space-y-4">
                    <div>
                      <label htmlFor="totp-email" className="block text-xs font-medium text-slate-700 mb-1.5">
                        Email address
                      </label>
                      <input
                        id="totp-email"
                        type="email"
                        autoComplete="email"
                        required
                        value={email}
                        onChange={(e) => setEmail(e.target.value)}
                        placeholder="you@company.com"
                        className="w-full px-3 py-2 text-sm rounded-xl border border-slate-200 focus:outline-none focus:ring-2 focus:ring-slate-900/15 focus:border-slate-400"
                      />
                    </div>

                    <div>
                      <label htmlFor="totp-code" className="block text-xs font-medium text-slate-700 mb-1.5">
                        6-Digit Authenticator Code
                      </label>
                      <input
                        id="totp-code"
                        type="text"
                        inputMode="numeric"
                        autoComplete="one-time-code"
                        maxLength={6}
                        required
                        value={totpCode}
                        onChange={(e) => setTotpCode(e.target.value.replace(/\D/g, ''))}
                        placeholder="000000"
                        className="w-full px-3 py-2.5 text-center font-mono text-xl font-semibold tracking-[0.45em] rounded-xl border border-slate-200 focus:outline-none focus:ring-2 focus:ring-slate-900/15"
                      />
                    </div>

                    <button
                      type="submit"
                      disabled={isSubmitting || totpCode.length !== 6}
                      style={{ backgroundColor: accent }}
                      className="w-full flex items-center justify-center gap-2 py-2.5 px-4 rounded-xl text-white text-xs font-semibold shadow-sm hover:opacity-95 transition-opacity disabled:opacity-50"
                    >
                      {isSubmitting ? (
                        <>
                          <Loader2 className="w-4 h-4 animate-spin" />
                          <span>Verifying TOTP...</span>
                        </>
                      ) : (
                        <>
                          <Smartphone className="w-3.5 h-3.5" />
                          <span>Sign In with TOTP</span>
                        </>
                      )}
                    </button>
                  </form>
                )}
              </>
            )}

            <div className="pt-4 border-t border-slate-100 text-center">
              <p className="text-xs text-slate-500">
                Don&apos;t have an account?{' '}
                <Link href={signupHref} className="font-semibold text-slate-900 hover:underline">
                  Sign up
                </Link>
              </p>
            </div>
          </div>

          {/* Footer Badge */}
          <div className="px-6 py-3 bg-slate-50/80 border-t border-slate-200/70 flex items-center justify-center gap-1.5 text-[11px] text-slate-500">
            <Shield className="w-3.5 h-3.5 text-slate-400" />
            <span>Secured by IdentityHub</span>
          </div>
        </div>
      </div>
    </div>
  );
}
