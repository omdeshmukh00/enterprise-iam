'use client';

import React, { useState } from 'react';
import Link from 'next/link';
import {
  AlertCircle,
  Eye,
  EyeOff,
  KeyRound,
  Loader2,
  Lock,
  Mail,
  RefreshCw,
  Shield,
  ShieldCheck,
  Smartphone,
} from 'lucide-react';
import { adminApi, type SuperAdminProfile } from '@/lib/api';

interface SuperAdminLoginViewProps {
  onSuccess: (superAdmin: SuperAdminProfile) => void;
}

type AuthMode = 'password' | 'otp' | 'totp';

export function SuperAdminLoginView({ onSuccess }: SuperAdminLoginViewProps) {
  const [mode, setMode] = useState<AuthMode>('password');
  const [email, setEmail] = useState('');
  const [password, setPassword] = useState('');
  const [showPassword, setShowPassword] = useState(false);

  const [otpSent, setOtpSent] = useState(false);
  const [otpCode, setOtpCode] = useState('');
  const [otpInfo, setOtpInfo] = useState<string | null>(null);
  const [totpCode, setTotpCode] = useState('');

  const [mfaToken, setMfaToken] = useState<string | null>(null);
  const [mfaCode, setMfaCode] = useState('');

  const [submitting, setSubmitting] = useState(false);
  const [error, setError] = useState<string | null>(null);

  const switchMode = (next: AuthMode) => {
    setMode(next);
    setError(null);
    setOtpInfo(null);
  };

  const handlePasswordSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    setSubmitting(true);
    setError(null);
    try {
      const res = await adminApi.login({ email: email.trim(), password });
      if (res.requiresTotp && res.mfaToken) {
        setMfaToken(res.mfaToken);
        setMfaCode('');
        return;
      }
      onSuccess(res.superAdmin);
    } catch (err) {
      setError(
        err instanceof Error ? err.message : 'Unable to authenticate with superadmin directory.'
      );
    } finally {
      setSubmitting(false);
    }
  };

  const handleSendOtp = async (e?: React.FormEvent) => {
    if (e) e.preventDefault();
    if (!email.trim()) {
      setError('Enter your superadmin email first.');
      return;
    }
    setSubmitting(true);
    setError(null);
    try {
      const res = await adminApi.sendOtp(email.trim());
      setOtpSent(true);
      setOtpInfo(res.message);
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Unable to send OTP.');
    } finally {
      setSubmitting(false);
    }
  };

  const handleVerifyOtp = async (e: React.FormEvent) => {
    e.preventDefault();
    setSubmitting(true);
    setError(null);
    try {
      const res = await adminApi.verifyOtp({ email: email.trim(), code: otpCode.trim() });
      if (res.requiresTotp && res.mfaToken) {
        setMfaToken(res.mfaToken);
        setMfaCode('');
        return;
      }
      onSuccess(res.superAdmin);
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Invalid login code.');
    } finally {
      setSubmitting(false);
    }
  };

  const handleTotpLogin = async (e: React.FormEvent) => {
    e.preventDefault();
    setSubmitting(true);
    setError(null);
    try {
      const res = await adminApi.verifyTotp({ email: email.trim(), code: totpCode.trim() });
      onSuccess(res.superAdmin);
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Invalid authenticator or recovery code.');
    } finally {
      setSubmitting(false);
    }
  };

  const handleMfaChallenge = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!mfaToken) return;
    setSubmitting(true);
    setError(null);
    try {
      const res = await adminApi.verifyTotpChallenge({ mfaToken, code: mfaCode.trim() });
      onSuccess(res.superAdmin);
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Invalid authenticator code.');
    } finally {
      setSubmitting(false);
    }
  };

  return (
    <div className="min-h-screen application-grid-background flex items-center justify-center p-4">
      <div className="w-full max-w-[420px] bg-white border border-[#E4E4E7] rounded-[14px] shadow-card overflow-hidden">
        <div className="h-1 w-full bg-[#6C47FF]" />
        <div className="p-7 space-y-5">
          <div className="text-center space-y-2">
            <div className="w-10 h-10 rounded-xl bg-[#6C47FF] text-white flex items-center justify-center mx-auto shadow-xs">
              <Shield className="w-5 h-5" />
            </div>
            <h1 className="text-lg font-semibold text-[#18181B]">
              {mfaToken ? 'Two-Factor Verification' : 'Superadmin Console'}
            </h1>
            <p className="text-xs text-[#71717A] leading-relaxed">
              {mfaToken
                ? 'Enter the 6-digit code from your authenticator app or an 8-character recovery code.'
                : 'Sign in with your isolated superadmin_users directory credentials.'}
            </p>
          </div>

          {error && (
            <div className="p-3 rounded-lg bg-red-50 border border-red-200 text-xs text-[#DC2626] flex items-start gap-2">
              <AlertCircle className="w-4 h-4 shrink-0 mt-0.5" />
              <span>{error}</span>
            </div>
          )}

          {mfaToken ? (
            <form onSubmit={handleMfaChallenge} className="space-y-4">
              <div className="space-y-1.5">
                <label className="block text-xs font-medium text-[#18181B]">
                  Authenticator or Recovery Code
                </label>
                <input
                  type="text"
                  required
                  value={mfaCode}
                  onChange={(e) => setMfaCode(e.target.value)}
                  placeholder="123456 or ABCD-EF12"
                  className="w-full px-3 py-2 text-center font-mono text-sm tracking-widest rounded-lg border border-[#E4E4E7] bg-white focus:outline-none focus:ring-2 focus:ring-[#6C47FF]/25 focus:border-[#6C47FF]"
                />
              </div>

              <button
                type="submit"
                disabled={submitting || !mfaCode.trim()}
                className="w-full py-2.5 px-4 rounded-lg bg-[#6C47FF] hover:bg-[#5935E8] text-white text-xs font-semibold inline-flex items-center justify-center gap-2 disabled:opacity-50"
              >
                {submitting ? (
                  <Loader2 className="w-3.5 h-3.5 animate-spin" />
                ) : (
                  <ShieldCheck className="w-3.5 h-3.5" />
                )}
                <span>Verify &amp; Enter Portal</span>
              </button>

              <button
                type="button"
                onClick={() => {
                  setMfaToken(null);
                  setMfaCode('');
                  setError(null);
                }}
                className="w-full text-center text-xs text-[#71717A] hover:text-[#18181B]"
              >
                Back to sign in
              </button>
            </form>
          ) : (
            <>
              <div className="grid grid-cols-3 gap-1 p-1 rounded-xl bg-[#F6F6F6] border border-[#E4E4E7]">
                {(
                  [
                    { id: 'password', label: 'Password', icon: KeyRound },
                    { id: 'otp', label: 'Email OTP', icon: Mail },
                    { id: 'totp', label: 'Authenticator', icon: Smartphone },
                  ] as const
                ).map((tab) => {
                  const Icon = tab.icon;
                  const active = mode === tab.id;
                  return (
                    <button
                      key={tab.id}
                      type="button"
                      onClick={() => switchMode(tab.id)}
                      className={`flex items-center justify-center gap-1.5 py-1.5 px-2 rounded-lg text-[11px] font-medium transition-colors ${
                        active
                          ? 'bg-white text-[#18181B] shadow-2xs border border-[#E4E4E7]'
                          : 'text-[#71717A] hover:text-[#18181B]'
                      }`}
                    >
                      <Icon className={`w-3 h-3 ${active ? 'text-[#6C47FF]' : ''}`} />
                      <span>{tab.label}</span>
                    </button>
                  );
                })}
              </div>

              {mode === 'password' && (
                <form onSubmit={handlePasswordSubmit} className="space-y-4">
                  <div className="space-y-1.5">
                    <label
                      htmlFor="superadmin-email"
                      className="block text-xs font-medium text-[#18181B]"
                    >
                      Superadmin email
                    </label>
                    <input
                      id="superadmin-email"
                      type="email"
                      required
                      autoComplete="email"
                      value={email}
                      onChange={(e) => setEmail(e.target.value)}
                      placeholder="admin@example.com"
                      className="w-full px-3 py-2 text-xs rounded-lg border border-[#E4E4E7] bg-white text-[#18181B] placeholder:text-[#71717A]/70 focus:outline-none focus:ring-2 focus:ring-[#6C47FF]/25 focus:border-[#6C47FF]"
                    />
                  </div>

                  <div className="space-y-1.5">
                    <div className="flex items-center justify-between">
                      <label
                        htmlFor="superadmin-password"
                        className="block text-xs font-medium text-[#18181B]"
                      >
                        Password
                      </label>
                      <Link
                        href="/forgot-password"
                        className="text-[11px] font-medium text-[#6C47FF] hover:underline"
                      >
                        Forgot password?
                      </Link>
                    </div>
                    <div className="relative">
                      <input
                        id="superadmin-password"
                        type={showPassword ? 'text' : 'password'}
                        required
                        autoComplete="current-password"
                        value={password}
                        onChange={(e) => setPassword(e.target.value)}
                        placeholder="Enter superadmin password"
                        className="w-full px-3 py-2 pr-9 text-xs rounded-lg border border-[#E4E4E7] bg-white text-[#18181B] placeholder:text-[#71717A]/70 focus:outline-none focus:ring-2 focus:ring-[#6C47FF]/25 focus:border-[#6C47FF]"
                      />
                      <button
                        type="button"
                        onClick={() => setShowPassword((prev) => !prev)}
                        aria-label={showPassword ? 'Hide password' : 'Show password'}
                        className="absolute right-2.5 top-1/2 -translate-y-1/2 text-[#71717A] hover:text-[#18181B]"
                      >
                        {showPassword ? (
                          <EyeOff className="w-3.5 h-3.5" />
                        ) : (
                          <Eye className="w-3.5 h-3.5" />
                        )}
                      </button>
                    </div>
                  </div>

                  <button
                    type="submit"
                    disabled={submitting}
                    className="w-full py-2.5 px-4 rounded-lg bg-[#6C47FF] hover:bg-[#5935E8] text-white text-xs font-semibold inline-flex items-center justify-center gap-2 transition-colors disabled:opacity-50"
                  >
                    {submitting ? (
                      <Loader2 className="w-3.5 h-3.5 animate-spin" />
                    ) : (
                      <Lock className="w-3.5 h-3.5" />
                    )}
                    <span>{submitting ? 'Signing in...' : 'Sign in to Superadmin Portal'}</span>
                  </button>
                </form>
              )}

              {mode === 'otp' && (
                <form
                  onSubmit={otpSent ? handleVerifyOtp : handleSendOtp}
                  className="space-y-4"
                >
                  <div className="space-y-1.5">
                    <label className="block text-xs font-medium text-[#18181B]">
                      Superadmin email
                    </label>
                    <input
                      type="email"
                      required
                      value={email}
                      onChange={(e) => setEmail(e.target.value)}
                      placeholder="admin@example.com"
                      className="w-full px-3 py-2 text-xs rounded-lg border border-[#E4E4E7] bg-white focus:outline-none focus:ring-2 focus:ring-[#6C47FF]/25 focus:border-[#6C47FF]"
                    />
                  </div>

                  {otpInfo && (
                    <div className="p-2.5 rounded-lg bg-emerald-50 border border-emerald-200 text-[11px] text-[#16A34A]">
                      {otpInfo}
                    </div>
                  )}

                  {otpSent && (
                    <div className="space-y-1.5">
                      <div className="flex items-center justify-between">
                        <label className="text-xs font-medium text-[#18181B]">
                          6-digit Email OTP
                        </label>
                        <button
                          type="button"
                          onClick={() => void handleSendOtp()}
                          className="inline-flex items-center gap-1 text-[11px] text-[#71717A] hover:text-[#18181B]"
                        >
                          <RefreshCw className="w-3 h-3" />
                          <span>Resend</span>
                        </button>
                      </div>
                      <input
                        type="text"
                        inputMode="numeric"
                        maxLength={6}
                        required
                        value={otpCode}
                        onChange={(e) => setOtpCode(e.target.value.replace(/\D/g, ''))}
                        placeholder="000000"
                        className="w-full px-3 py-2 text-center font-mono text-base tracking-[0.4em] rounded-lg border border-[#E4E4E7]"
                      />
                    </div>
                  )}

                  <button
                    type="submit"
                    disabled={submitting}
                    className="w-full py-2.5 px-4 rounded-lg bg-[#6C47FF] hover:bg-[#5935E8] text-white text-xs font-semibold inline-flex items-center justify-center gap-2 disabled:opacity-50"
                  >
                    {submitting && <Loader2 className="w-3.5 h-3.5 animate-spin" />}
                    <span>{otpSent ? 'Verify Email OTP' : 'Send Email OTP'}</span>
                  </button>
                </form>
              )}

              {mode === 'totp' && (
                <form onSubmit={handleTotpLogin} className="space-y-4">
                  <div className="space-y-1.5">
                    <label className="block text-xs font-medium text-[#18181B]">
                      Superadmin email
                    </label>
                    <input
                      type="email"
                      required
                      value={email}
                      onChange={(e) => setEmail(e.target.value)}
                      placeholder="admin@example.com"
                      className="w-full px-3 py-2 text-xs rounded-lg border border-[#E4E4E7] bg-white focus:outline-none focus:ring-2 focus:ring-[#6C47FF]/25 focus:border-[#6C47FF]"
                    />
                  </div>

                  <div className="space-y-1.5">
                    <label className="block text-xs font-medium text-[#18181B]">
                      Authenticator or Recovery Code
                    </label>
                    <input
                      type="text"
                      required
                      value={totpCode}
                      onChange={(e) => setTotpCode(e.target.value)}
                      placeholder="123456 or ABCD-EF12"
                      className="w-full px-3 py-2 text-center font-mono text-sm tracking-widest rounded-lg border border-[#E4E4E7]"
                    />
                  </div>

                  <button
                    type="submit"
                    disabled={submitting || !totpCode.trim()}
                    className="w-full py-2.5 px-4 rounded-lg bg-[#6C47FF] hover:bg-[#5935E8] text-white text-xs font-semibold inline-flex items-center justify-center gap-2 disabled:opacity-50"
                  >
                    {submitting ? (
                      <Loader2 className="w-3.5 h-3.5 animate-spin" />
                    ) : (
                      <Smartphone className="w-3.5 h-3.5" />
                    )}
                    <span>Sign in with Authenticator</span>
                  </button>
                </form>
              )}
            </>
          )}
        </div>

        <div className="px-7 py-3 bg-[#FAFAFA] border-t border-[#E4E4E7] text-center">
          <p className="text-[11px] text-[#71717A]">
            Isolated session scope · Strictly separated from public Developer &amp; SSO logins
          </p>
        </div>
      </div>
    </div>
  );
}
