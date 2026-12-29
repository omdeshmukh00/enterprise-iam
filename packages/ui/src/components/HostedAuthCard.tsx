'use client';

import React, { useState } from 'react';
import type {
  ApplicationAccessMode,
  AuthenticationConfiguration,
  OrgBranding,
} from '@identityhub/shared-types';
import { IdentityHubMark } from './IdentityHubLogo';
import { GoogleLogoIcon } from './GoogleIcon';
import { toSafeImageSrc, toSafeLinkHref } from '../lib/safeUrl';
import {
  AlertCircle,
  CheckCircle2,
  Eye,
  EyeOff,
  KeyRound,
  Loader2,
  Mail,
  Play,
  RefreshCw,
  Smartphone,
  Upload,
} from 'lucide-react';

export interface TotpEnrollmentData {
  secret: string;
  otpauthUrl: string;
  qrCodeDataUrl: string;
  setupToken?: string;
}

export interface HostedAuthCallbacks {
  onPasswordLogin?: (payload: {
    identifier: string;
    password: string;
    clientId?: string;
    appname?: string;
  }) => Promise<{
    requiresTotp?: boolean;
    mfaToken?: string;
    requiresMfaSetup?: boolean;
    totpSetup?: TotpEnrollmentData;
  }>;
  onSendOtp?: (payload: { email: string; clientId?: string }) => Promise<{ message?: string }>;
  onVerifyOtp?: (payload: {
    email: string;
    code: string;
    clientId?: string;
  }) => Promise<{
    requiresTotp?: boolean;
    mfaToken?: string;
    requiresMfaSetup?: boolean;
    totpSetup?: TotpEnrollmentData;
  }>;
  onTotpLogin?: (payload: {
    identifier: string;
    code: string;
    clientId?: string;
  }) => Promise<void>;
  onTotpChallenge?: (payload: { mfaToken: string; code: string }) => Promise<void>;
  onConfirmMfaSetup?: (payload: {
    setupToken: string;
    code: string;
  }) => Promise<{ recoveryCodes?: string[] }>;
  onGoogleLogin?: () => void;
  onSuccess?: () => void | Promise<void>;
}

export interface HostedAuthCardProps {
  title?: string;
  subtitle?: string;
  appName?: string;
  logoUrl?: string | null;
  primaryColor?: string;
  buttonColor?: string;
  borderRadius?: string;
  authConfig?: AuthenticationConfiguration;
  accessMode?: ApplicationAccessMode;
  allowSignup?: boolean;
  allowForgotPassword?: boolean;
  signupHref?: string;
  forgotPasswordHref?: string;
  isPreview?: boolean;
  clientId?: string;
  appname?: string;
  branding?: OrgBranding | null;
  initialError?: string | null;
  initialMfaToken?: string | null;
  callbacks?: HostedAuthCallbacks;
}

type ActiveMethod = 'password' | 'otp' | 'totp';

function GoogleLogoSvg() {
  return <GoogleLogoIcon />;
}

const DEFAULT_CFG: AuthenticationConfiguration = {
  identifiers: { email: true, username: false },
  methods: { password: true, emailOtp: true, authenticator: true, google: false },
  mfa: { enabled: false, required: false },
};

export function HostedAuthCard({
  title,
  subtitle,
  appName = 'My Application',
  logoUrl = null,
  primaryColor = '#6C47FF',
  buttonColor,
  borderRadius = '14px',
  authConfig = DEFAULT_CFG,
  accessMode,
  allowSignup = true,
  allowForgotPassword = true,
  signupHref = '/signup',
  forgotPasswordHref = '/forgot-password',
  isPreview = false,
  clientId,
  appname,
  branding,
  initialError = null,
  initialMfaToken = null,
  callbacks,
}: HostedAuthCardProps) {
  const cfg = branding?.authConfig || authConfig;
  const resolvedName = appName || branding?.name || 'IdentityHub';
  const resolvedTitle = title || branding?.loginTitle || `Sign in to ${resolvedName}`;
  const resolvedSubtitle =
    subtitle || branding?.loginSubtitle || 'Welcome back! Please sign in to continue';
  const resolvedLogo = toSafeImageSrc(logoUrl ?? branding?.logoUrl ?? null);
  const safeSignupHref = toSafeLinkHref(signupHref, '/signup');
  const safeForgotPasswordHref = toSafeLinkHref(forgotPasswordHref, '/forgot-password');
  const resolvedPrimary = primaryColor || branding?.primaryColor || '#6C47FF';
  const resolvedButton = buttonColor || branding?.buttonColor || resolvedPrimary || '#18181B';
  const resolvedRadius = borderRadius || branding?.borderRadius || '14px';
  const resolvedAccessMode = accessMode || branding?.accessMode || 'OPEN';

  const initialMode: ActiveMethod = cfg.methods.password
    ? 'password'
    : cfg.methods.emailOtp
    ? 'otp'
    : 'totp';

  const [mode, setMode] = useState<ActiveMethod>(initialMode);
  const [identifier, setIdentifier] = useState('');
  const [password, setPassword] = useState('');
  const [showPassword, setShowPassword] = useState(false);

  const [otpSent, setOtpSent] = useState(false);
  const [otpCode, setOtpCode] = useState('');
  const [otpMsg, setOtpMsg] = useState<string | null>(null);
  const [totpCode, setTotpCode] = useState('');

  // MFA challenge state
  const [mfaToken, setMfaToken] = useState<string | null>(initialMfaToken || null);
  const [mfaCode, setMfaCode] = useState('');

  // Required MFA Setup state
  const [mfaSetup, setMfaSetup] = useState<TotpEnrollmentData | null>(null);
  const safeMfaQrSrc = toSafeImageSrc(mfaSetup?.qrCodeDataUrl);
  const [setupCode, setSetupCode] = useState('');
  const [recoveryCodes, setRecoveryCodes] = useState<string[] | null>(null);

  const [loading, setLoading] = useState(false);
  const [error, setError] = useState<string | null>(initialError || null);

  const effectiveMode: ActiveMethod =
    (mode === 'password' && !cfg.methods.password) ||
    (mode === 'otp' && !cfg.methods.emailOtp) ||
    (mode === 'totp' && !cfg.methods.authenticator)
      ? initialMode
      : mode;

  const identifierLabel =
    cfg.identifiers.email && cfg.identifiers.username
      ? 'Email address or username'
      : cfg.identifiers.username
      ? 'Username'
      : 'Email address';

  const identifierPlaceholder =
    cfg.identifiers.email && cfg.identifiers.username
      ? 'Enter email or username'
      : cfg.identifiers.username
      ? 'Enter your username'
      : 'Enter your email address';

  const handlePasswordSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    if (isPreview) return;
    if (!callbacks?.onPasswordLogin) return;

    setLoading(true);
    setError(null);
    try {
      const res = await callbacks.onPasswordLogin({
        identifier,
        password,
        clientId,
        appname,
      });
      if (res.requiresTotp && res.mfaToken) {
        setMfaToken(res.mfaToken);
        setMfaCode('');
        return;
      }
      if (res.requiresMfaSetup && res.totpSetup) {
        setMfaSetup(res.totpSetup);
        setSetupCode('');
        return;
      }
      await callbacks.onSuccess?.();
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Unable to sign in.');
    } finally {
      setLoading(false);
    }
  };

  const handleSendOtp = async (e?: React.FormEvent) => {
    if (e) e.preventDefault();
    if (isPreview || !callbacks?.onSendOtp) return;
    if (!identifier.trim()) {
      setError('Enter your email address first.');
      return;
    }
    setLoading(true);
    setError(null);
    try {
      const res = await callbacks.onSendOtp({ email: identifier.trim(), clientId });
      setOtpSent(true);
      setOtpMsg(res.message || 'Verification code sent to your email.');
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Failed to dispatch OTP.');
    } finally {
      setLoading(false);
    }
  };

  const handleVerifyOtp = async (e: React.FormEvent) => {
    e.preventDefault();
    if (isPreview || !callbacks?.onVerifyOtp) return;
    setLoading(true);
    setError(null);
    try {
      const res = await callbacks.onVerifyOtp({
        email: identifier.trim(),
        code: otpCode.trim(),
        clientId,
      });
      if (res.requiresTotp && res.mfaToken) {
        setMfaToken(res.mfaToken);
        setMfaCode('');
        return;
      }
      if (res.requiresMfaSetup && res.totpSetup) {
        setMfaSetup(res.totpSetup);
        setSetupCode('');
        return;
      }
      await callbacks.onSuccess?.();
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Invalid verification code.');
    } finally {
      setLoading(false);
    }
  };

  const handleTotpSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    if (isPreview || !callbacks?.onTotpLogin) return;
    setLoading(true);
    setError(null);
    try {
      await callbacks.onTotpLogin({
        identifier: identifier.trim(),
        code: totpCode.trim(),
        clientId,
      });
      await callbacks.onSuccess?.();
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Invalid authenticator code.');
    } finally {
      setLoading(false);
    }
  };

  const handleChallengeSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!mfaToken || !callbacks?.onTotpChallenge) return;
    setLoading(true);
    setError(null);
    try {
      await callbacks.onTotpChallenge({ mfaToken, code: mfaCode.trim() });
      await callbacks.onSuccess?.();
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Invalid code.');
    } finally {
      setLoading(false);
    }
  };

  const handleConfirmSetup = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!mfaSetup?.setupToken || !callbacks?.onConfirmMfaSetup) return;
    setLoading(true);
    setError(null);
    try {
      const res = await callbacks.onConfirmMfaSetup({
        setupToken: mfaSetup.setupToken,
        code: setupCode.trim(),
      });
      setRecoveryCodes(res.recoveryCodes || []);
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Invalid verification code.');
    } finally {
      setLoading(false);
    }
  };

  return (
    <div className="w-full max-w-[396px] mx-auto">
      <div
        className="bg-white border border-[#E4E4E7] shadow-sm overflow-hidden transition-all duration-200"
        style={{ borderRadius: resolvedRadius }}
      >
        {/* Top White-Label Header + Form */}
        <div className="p-7 space-y-5">
          <div className="text-center space-y-1.5">
            {resolvedLogo ? (
              // eslint-disable-next-line @next/next/no-img-element
              <img
                src={resolvedLogo}
                alt={resolvedName}
                className="w-10 h-10 rounded-xl mx-auto object-cover border border-[#E4E4E7] mb-2"
              />
            ) : (
              <IdentityHubMark className="w-10 h-10 mx-auto mb-2" alt={resolvedName} />
            )}
            <h2 className="text-lg font-semibold tracking-tight text-[#18181B]">
              {mfaToken
                ? 'Two-factor verification'
                : mfaSetup
                ? 'MFA setup required'
                : resolvedTitle}
            </h2>
            <p className="text-xs text-[#71717A]">
              {mfaToken
                ? 'Enter your 6-digit authenticator code or backup recovery code'
                : mfaSetup
                ? 'Scan this QR code in your authenticator app before continuing'
                : resolvedSubtitle}
            </p>
          </div>

          {error && (
            <div className="p-2.5 rounded-lg bg-red-50 border border-red-200 flex items-start gap-2 text-xs text-[#DC2626]">
              <AlertCircle className="w-4 h-4 shrink-0 mt-0.5" />
              <span>{error}</span>
            </div>
          )}

          {mfaSetup ? (
            recoveryCodes ? (
              <div className="space-y-4">
                <div className="p-3 rounded-lg bg-emerald-50 border border-emerald-200 text-xs text-[#16A34A] flex items-center gap-2">
                  <CheckCircle2 className="w-4 h-4 shrink-0" />
                  <span>MFA enabled! Save these single-use backup recovery codes:</span>
                </div>
                <div className="grid grid-cols-2 gap-1.5 p-3 rounded-lg bg-[#F6F6F6] border border-[#E4E4E7] font-mono text-xs text-[#18181B]">
                  {recoveryCodes.map((c) => (
                    <span key={c}>{c}</span>
                  ))}
                </div>
                <button
                  type="button"
                  onClick={() => {
                    setMfaSetup(null);
                    setRecoveryCodes(null);
                  }}
                  style={{ backgroundColor: resolvedButton }}
                  className="w-full py-2.5 px-4 rounded-lg text-white text-xs font-semibold"
                >
                  Continue to Sign In
                </button>
              </div>
            ) : (
              <form onSubmit={handleConfirmSetup} className="space-y-4">
                <div className="p-3 rounded-xl bg-[#F6F6F6] border border-[#E4E4E7] flex flex-col items-center gap-2">
                  {safeMfaQrSrc && (
                    // eslint-disable-next-line @next/next/no-img-element
                    <img
                      src={safeMfaQrSrc}
                      alt="MFA QR Code"
                      className="w-36 h-36 rounded-lg bg-white p-1.5 border border-[#E4E4E7]"
                    />
                  )}
                  <code className="text-[11px] font-mono text-[#71717A] break-all">
                    {mfaSetup.secret}
                  </code>
                </div>
                <input
                  type="text"
                  inputMode="numeric"
                  maxLength={6}
                  required
                  value={setupCode}
                  onChange={(e) => setSetupCode(e.target.value.replace(/\D/g, ''))}
                  placeholder="000000"
                  className="w-full px-3 py-2 text-center font-mono text-lg tracking-[0.4em] rounded-lg border border-[#E4E4E7] focus:outline-none focus:ring-2 focus:ring-[#6C47FF]/30"
                />
                <button
                  type="submit"
                  disabled={loading}
                  style={{ backgroundColor: resolvedButton }}
                  className="w-full py-2.5 px-4 rounded-lg text-white text-xs font-semibold disabled:opacity-50"
                >
                  {loading ? 'Verifying...' : 'Verify & Activate MFA'}
                </button>
              </form>
            )
          ) : mfaToken ? (
            <form onSubmit={handleChallengeSubmit} className="space-y-4">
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
                  className="w-full px-3 py-2 text-center font-mono text-base tracking-widest rounded-lg border border-[#E4E4E7] focus:outline-none focus:ring-2 focus:ring-[#6C47FF]/30"
                />
              </div>
              <button
                type="submit"
                disabled={loading || !mfaCode.trim()}
                style={{ backgroundColor: resolvedButton }}
                className="w-full flex items-center justify-center gap-1.5 py-2.5 px-4 rounded-lg text-white text-xs font-semibold disabled:opacity-50"
              >
                {loading && <Loader2 className="w-3.5 h-3.5 animate-spin" />}
                <span>Verify &amp; Continue</span>
              </button>
              <button
                type="button"
                onClick={() => {
                  setMfaToken(null);
                  setError(null);
                }}
                className="w-full text-center text-xs text-[#71717A] hover:text-[#18181B]"
              >
                Back to sign in
              </button>
            </form>
          ) : (
            <div className="space-y-4">
              {/* Continue with Google when enabled */}
              {cfg.methods.google && (
                <>
                  <button
                    type="button"
                    onClick={() => {
                      if (!isPreview) callbacks?.onGoogleLogin?.();
                    }}
                    className="w-full flex items-center justify-center gap-2.5 py-2.5 px-3.5 rounded-lg border border-[#E4E4E7] bg-white hover:bg-[#F6F6F6] text-xs font-medium text-[#18181B] transition-colors duration-150"
                  >
                    <GoogleLogoSvg />
                    <span>Continue with Google</span>
                  </button>

                  {(cfg.methods.password || cfg.methods.emailOtp || cfg.methods.authenticator) && (
                    <div className="flex items-center gap-3 text-[11px] text-[#71717A]">
                      <span className="h-px flex-1 bg-[#E4E4E7]" />
                      <span>or</span>
                      <span className="h-px flex-1 bg-[#E4E4E7]" />
                    </div>
                  )}
                </>
              )}

              {/* Active Form */}
              {effectiveMode === 'password' && cfg.methods.password && (
                <form onSubmit={handlePasswordSubmit} className="space-y-3.5">
                  <div>
                    <label className="block text-xs font-medium text-[#18181B] mb-1.5">
                      {identifierLabel}
                    </label>
                    <input
                      type={cfg.identifiers.email && !cfg.identifiers.username ? 'email' : 'text'}
                      required={!isPreview}
                      readOnly={isPreview}
                      value={identifier}
                      onChange={(e) => setIdentifier(e.target.value)}
                      placeholder={identifierPlaceholder}
                      className="w-full px-3 py-2 text-xs rounded-lg border border-[#E4E4E7] bg-white text-[#18181B] placeholder:text-[#71717A]/70 focus:outline-none focus:ring-2 focus:ring-[#6C47FF]/25"
                    />
                  </div>

                  <div>
                    <div className="flex items-center justify-between mb-1.5">
                      <label className="block text-xs font-medium text-[#18181B]">Password</label>
                      {allowForgotPassword && (
                        <a
                          href={isPreview ? '#preview' : safeForgotPasswordHref}
                          onClick={(e) => isPreview && e.preventDefault()}
                          className="text-[11px] font-medium hover:underline"
                          style={{ color: resolvedPrimary }}
                        >
                          Forgot password?
                        </a>
                      )}
                    </div>
                    <div className="relative">
                      <input
                        type={showPassword ? 'text' : 'password'}
                        required={!isPreview}
                        readOnly={isPreview}
                        value={password}
                        onChange={(e) => setPassword(e.target.value)}
                        placeholder="Enter your password"
                        className="w-full px-3 py-2 pr-9 text-xs rounded-lg border border-[#E4E4E7] bg-white text-[#18181B] placeholder:text-[#71717A]/70 focus:outline-none focus:ring-2 focus:ring-[#6C47FF]/25"
                      />
                      <button
                        type="button"
                        onClick={() => setShowPassword((v) => !v)}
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
                    type={isPreview ? 'button' : 'submit'}
                    disabled={loading}
                    style={{ backgroundColor: resolvedButton }}
                    className="w-full flex items-center justify-center gap-1.5 py-2.5 px-4 rounded-lg text-white text-xs font-semibold hover:opacity-95 transition-opacity disabled:opacity-50"
                  >
                    {loading && <Loader2 className="w-3.5 h-3.5 animate-spin" />}
                    <span>Continue</span>
                    <Play className="w-2.5 h-2.5 fill-current" />
                  </button>
                </form>
              )}

              {effectiveMode === 'otp' && cfg.methods.emailOtp && (
                <form
                  onSubmit={otpSent ? handleVerifyOtp : handleSendOtp}
                  className="space-y-3.5"
                >
                  <div>
                    <label className="block text-xs font-medium text-[#18181B] mb-1.5">
                      Email address
                    </label>
                    <input
                      type="email"
                      required={!isPreview}
                      readOnly={isPreview}
                      value={identifier}
                      onChange={(e) => setIdentifier(e.target.value)}
                      placeholder="Enter your email address"
                      className="w-full px-3 py-2 text-xs rounded-lg border border-[#E4E4E7] bg-white text-[#18181B] placeholder:text-[#71717A]/70 focus:outline-none focus:ring-2 focus:ring-[#6C47FF]/25"
                    />
                  </div>

                  {otpMsg && (
                    <div className="p-2.5 rounded-lg bg-emerald-50 border border-emerald-200 text-[11px] text-[#16A34A]">
                      {otpMsg}
                    </div>
                  )}

                  {otpSent && (
                    <div className="space-y-1.5">
                      <div className="flex items-center justify-between">
                        <label className="text-xs font-medium text-[#18181B]">
                          6-digit Email Code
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
                    type={isPreview ? 'button' : 'submit'}
                    disabled={loading}
                    style={{ backgroundColor: resolvedButton }}
                    className="w-full flex items-center justify-center gap-1.5 py-2.5 px-4 rounded-lg text-white text-xs font-semibold hover:opacity-95 disabled:opacity-50"
                  >
                    {loading && <Loader2 className="w-3.5 h-3.5 animate-spin" />}
                    <span>{otpSent ? 'Verify Code' : 'Send Email OTP'}</span>
                    <Play className="w-2.5 h-2.5 fill-current" />
                  </button>
                </form>
              )}

              {effectiveMode === 'totp' && cfg.methods.authenticator && (
                <form onSubmit={handleTotpSubmit} className="space-y-3.5">
                  <div>
                    <label className="block text-xs font-medium text-[#18181B] mb-1.5">
                      {identifierLabel}
                    </label>
                    <input
                      type="text"
                      required={!isPreview}
                      readOnly={isPreview}
                      value={identifier}
                      onChange={(e) => setIdentifier(e.target.value)}
                      placeholder={identifierPlaceholder}
                      className="w-full px-3 py-2 text-xs rounded-lg border border-[#E4E4E7] bg-white text-[#18181B]"
                    />
                  </div>
                  <div>
                    <label className="block text-xs font-medium text-[#18181B] mb-1.5">
                      Authenticator Code
                    </label>
                    <input
                      type="text"
                      required={!isPreview}
                      readOnly={isPreview}
                      value={totpCode}
                      onChange={(e) => setTotpCode(e.target.value)}
                      placeholder="123456 or ABCD-EF12"
                      className="w-full px-3 py-2 text-center font-mono text-sm tracking-widest rounded-lg border border-[#E4E4E7]"
                    />
                  </div>
                  <button
                    type={isPreview ? 'button' : 'submit'}
                    disabled={loading}
                    style={{ backgroundColor: resolvedButton }}
                    className="w-full flex items-center justify-center gap-1.5 py-2.5 px-4 rounded-lg text-white text-xs font-semibold hover:opacity-95 disabled:opacity-50"
                  >
                    {loading && <Loader2 className="w-3.5 h-3.5 animate-spin" />}
                    <span>Sign in with Authenticator</span>
                    <Play className="w-2.5 h-2.5 fill-current" />
                  </button>
                </form>
              )}

              {/* Secondary Authentication Method Switchers */}
              {(cfg.methods.password || cfg.methods.emailOtp || cfg.methods.authenticator) && (
                <div className="flex flex-wrap items-center justify-center gap-x-3 gap-y-1.5 pt-1 text-[11px] text-[#71717A]">
                  {cfg.methods.password && effectiveMode !== 'password' && (
                    <button
                      type="button"
                      onClick={() => {
                        setMode('password');
                        setError(null);
                      }}
                      className="inline-flex items-center gap-1 hover:text-[#18181B]"
                    >
                      <KeyRound className="w-3 h-3" />
                      <span>Use password</span>
                    </button>
                  )}
                  {cfg.methods.emailOtp && effectiveMode !== 'otp' && (
                    <button
                      type="button"
                      onClick={() => {
                        setMode('otp');
                        setError(null);
                      }}
                      className="inline-flex items-center gap-1 hover:text-[#18181B]"
                    >
                      <Mail className="w-3 h-3" />
                      <span>Sign in using email OTP</span>
                    </button>
                  )}
                  {cfg.methods.authenticator && effectiveMode !== 'totp' && (
                    <button
                      type="button"
                      onClick={() => {
                        setMode('totp');
                        setError(null);
                      }}
                      className="inline-flex items-center gap-1 hover:text-[#18181B]"
                    >
                      <Smartphone className="w-3 h-3" />
                      <span>Sign in using authenticator</span>
                    </button>
                  )}
                </div>
              )}
            </div>
          )}
        </div>

        {/* Sign up / Access mode row */}
        {allowSignup && !mfaToken && !mfaSetup && (
          <div className="px-6 py-3.5 border-t border-[#E4E4E7] bg-[#FAFAFA] text-center text-xs text-[#71717A]">
            {resolvedAccessMode === 'WAITLIST' ? (
              <>
                Sign-ups are waitlist only.{' '}
                <a
                  href={isPreview ? '#preview' : safeSignupHref}
                  onClick={(e) => isPreview && e.preventDefault()}
                  className="font-semibold hover:underline"
                  style={{ color: resolvedPrimary }}
                >
                  Join waitlist
                </a>
              </>
            ) : resolvedAccessMode === 'INVITE_ONLY' ? (
              <span>Invite-only access — only invited users can join.</span>
            ) : (
              <>
                Don&apos;t have an account?{' '}
                <a
                  href={isPreview ? '#preview' : safeSignupHref}
                  onClick={(e) => isPreview && e.preventDefault()}
                  className="font-semibold hover:underline"
                  style={{ color: resolvedPrimary }}
                >
                  Sign up
                </a>
              </>
            )}
          </div>
        )}

        {/* Secured by IdentityHub Attribution */}
        <div className="px-6 py-3 border-t border-[#E4E4E7] bg-[#F6F6F6]/70 flex items-center justify-center gap-1.5 text-[11px] text-[#71717A]">
          <span>Secured by</span>
          <IdentityHubMark className="w-3.5 h-3.5" />
          <span className="font-semibold text-[#18181B]">IdentityHub</span>
        </div>
      </div>

      {isPreview && (
        <p className="mt-3 text-center text-xs text-[#71717A]">This is a preview</p>
      )}
    </div>
  );
}

export interface OrganizationSetupPreviewCardProps {
  orgName: string;
  orgSlug: string;
  logoUrl?: string | null;
  signedInEmail?: string;
  primaryColor?: string;
  onOrgNameChange?: (name: string) => void;
  onLogoUpload?: (dataUrl: string) => void;
}

export function OrganizationSetupPreviewCard({
  orgName,
  orgSlug,
  logoUrl,
  signedInEmail = 'owner@identityhub.dev',
  primaryColor = '#6C47FF',
  onOrgNameChange,
  onLogoUpload,
}: OrganizationSetupPreviewCardProps) {
  const safeOrgLogoSrc = toSafeImageSrc(logoUrl);
  const handleFile = (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    if (!file || !onLogoUpload) return;
    const reader = new FileReader();
    reader.onload = () => {
      if (typeof reader.result === 'string') {
        onLogoUpload(reader.result);
      }
    };
    reader.readAsDataURL(file);
  };

  return (
    <div className="w-full max-w-[396px] mx-auto">
      <div className="bg-white border border-[#E4E4E7] rounded-[14px] shadow-sm overflow-hidden">
        <div className="p-7 space-y-5">
          <div>
            <h2 className="text-lg font-semibold text-[#18181B]">Setup your organization</h2>
            <p className="text-xs text-[#71717A] mt-1">
              Enter your organization details to continue
            </p>
          </div>

          <div className="space-y-1.5">
            <label className="block text-xs font-medium text-[#18181B]">Logo</label>
            <div className="flex items-center gap-3">
              <div className="w-14 h-14 rounded-xl border border-dashed border-[#D4D4D8] bg-[#F6F6F6] flex items-center justify-center overflow-hidden shrink-0">
                {safeOrgLogoSrc ? (
                  // eslint-disable-next-line @next/next/no-img-element
                  <img src={safeOrgLogoSrc} alt="Org logo" className="w-full h-full object-cover" />
                ) : (
                  <Upload className="w-4 h-4 text-[#71717A]" />
                )}
              </div>
              <div className="space-y-1">
                <label className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg border border-[#E4E4E7] bg-white hover:bg-[#EFEFEF] text-xs font-medium text-[#18181B] cursor-pointer">
                  <span>Upload</span>
                  <input
                    type="file"
                    accept="image/png,image/jpeg,image/webp"
                    onChange={handleFile}
                    className="hidden"
                  />
                </label>
                <p className="text-[11px] text-[#71717A]">
                  Recommended size 1:1, up to 10MB.
                </p>
              </div>
            </div>
          </div>

          <div className="space-y-1.5">
            <label className="block text-xs font-medium text-[#18181B]">Name</label>
            <input
              type="text"
              value={orgName}
              onChange={(e) => onOrgNameChange?.(e.target.value)}
              placeholder="My Organization"
              className="w-full px-3 py-2 text-xs rounded-lg border border-[#E4E4E7] bg-white text-[#18181B]"
            />
            {orgSlug && (
              <p className="text-[11px] font-mono text-[#71717A]">Slug: {orgSlug}</p>
            )}
          </div>

          <div className="flex justify-end">
            <span
              className="inline-flex items-center px-4 py-2 rounded-lg text-xs font-semibold text-white"
              style={{ backgroundColor: primaryColor }}
            >
              Continue
            </span>
          </div>
        </div>

        <div className="px-6 py-3 border-t border-[#E4E4E7] bg-[#FAFAFA] text-center text-[11px] text-[#71717A]">
          Signed in as <span className="font-medium text-[#18181B]">{signedInEmail}</span>{' '}
          <span className="underline">Sign out</span>
        </div>

        <div className="px-6 py-3 border-t border-[#E4E4E7] bg-[#F6F6F6]/70 flex items-center justify-center gap-1.5 text-[11px] text-[#71717A]">
          <span>Secured by</span>
          <IdentityHubMark className="w-3.5 h-3.5" />
          <span className="font-semibold text-[#18181B]">IdentityHub</span>
        </div>
      </div>

      <p className="mt-3 text-center text-xs text-[#71717A]">This is a preview</p>
    </div>
  );
}
