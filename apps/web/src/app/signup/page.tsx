'use client';

import React, { useEffect, useState, Suspense } from 'react';
import Link from 'next/link';
import { useSearchParams } from 'next/navigation';
import { api, OrgBranding, TotpSetupPayload } from '@/lib/api';
import { TotpEnrollmentCard } from '@/components/TotpEnrollmentCard';
import {
  Shield,
  AlertCircle,
  CheckCircle2,
  Loader2,
  ArrowRight,
  Mail,
  Eye,
  EyeOff,
  Smartphone,
} from 'lucide-react';

function SignupContent() {
  const searchParams = useSearchParams();
  const clientId = searchParams.get('client_id') || '';
  const orgSlug = searchParams.get('org') || '';
  const returnTo = searchParams.get('return_to') || '';

  const [branding, setBranding] = useState<OrgBranding | null>(null);
  const [firstName, setFirstName] = useState('');
  const [lastName, setLastName] = useState('');
  const [email, setEmail] = useState('');
  const [password, setPassword] = useState('');
  const [confirmPassword, setConfirmPassword] = useState('');
  const [showPassword, setShowPassword] = useState(false);
  const [setupTotp, setSetupTotp] = useState(false);

  const [isLoading, setIsLoading] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [isSuccess, setIsSuccess] = useState(false);
  const [totpSetup, setTotpSetup] = useState<TotpSetupPayload | null>(null);
  const [totpConfirmed, setTotpConfirmed] = useState(false);

  useEffect(() => {
    if (!clientId && !orgSlug) return;
    api.public
      .getBranding({ org: orgSlug || undefined, clientId: clientId || undefined })
      .then((res) => setBranding(res.branding))
      .catch(() => {});
  }, [clientId, orgSlug]);

  const accent = branding?.primaryColor || '#0F172A';

  const loginHref = (() => {
    const q = new URLSearchParams();
    if (clientId) q.set('client_id', clientId);
    if (orgSlug) q.set('org', orgSlug);
    if (returnTo) q.set('return_to', returnTo);
    const qs = q.toString();
    return `/login${qs ? `?${qs}` : ''}`;
  })();

  const checks = [
    { label: '8+ characters', ok: password.length >= 8 },
    { label: 'Uppercase', ok: /[A-Z]/.test(password) },
    { label: 'Lowercase', ok: /[a-z]/.test(password) },
    { label: 'Number', ok: /[0-9]/.test(password) },
    { label: 'Symbol', ok: /[^A-Za-z0-9]/.test(password) },
  ];

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    setError(null);
    if (password !== confirmPassword) {
      setError('Passwords do not match.');
      return;
    }
    if (!checks.every((c) => c.ok)) {
      setError('Please meet all password complexity requirements.');
      return;
    }

    setIsLoading(true);
    try {
      const res = await api.auth.register({
        firstName,
        lastName,
        email,
        password,
        confirmPassword,
        setupTotp,
      });
      setTotpSetup(res.totpSetup ?? null);
      setIsSuccess(true);
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Registration failed.');
    } finally {
      setIsLoading(false);
    }
  };

  const handleConfirmTotp = async (code: string) => {
    if (!totpSetup?.setupToken) {
      throw new Error('Missing setup token.');
    }
    await api.auth.confirmSignupTotp({ setupToken: totpSetup.setupToken, code });
    setTotpConfirmed(true);
  };

  return (
    <div
      className="min-h-screen flex flex-col items-center justify-center px-4 py-12 bg-[#F8FAFC]"
      style={{ backgroundImage: `radial-gradient(at 50% 0%, ${accent}14 0px, transparent 55%)` }}
    >
      <div className="w-full max-w-[440px]">
        <div className="bg-white border border-slate-200/80 rounded-2xl shadow-card overflow-hidden">
          <div className="h-1.5 w-full" style={{ backgroundColor: accent }} />

          <div className="p-7 sm:p-8 space-y-6">
            {isSuccess ? (
              totpSetup && !totpConfirmed ? (
                <div className="space-y-5">
                  <div className="text-center space-y-1.5">
                    <div className="w-10 h-10 rounded-xl bg-slate-100 text-slate-900 mx-auto flex items-center justify-center">
                      <Smartphone className="w-5 h-5" />
                    </div>
                    <h2 className="text-lg font-semibold text-slate-900">Set up Authenticator (TOTP)</h2>
                    <p className="text-xs text-slate-500">
                      Account created for <strong className="text-slate-800">{email}</strong>.
                    </p>
                  </div>

                  <TotpEnrollmentCard
                    setupData={totpSetup}
                    onConfirm={handleConfirmTotp}
                    onCancel={() => setTotpSetup(null)}
                    submitLabel="Activate Authenticator"
                    cancelLabel="Skip for now"
                  />
                </div>
              ) : (
                <div className="text-center space-y-4">
                  <div className="w-11 h-11 rounded-full bg-emerald-50 text-emerald-600 mx-auto flex items-center justify-center border border-emerald-200">
                    <Mail className="w-5 h-5" />
                  </div>
                  <h2 className="text-lg font-semibold text-slate-900">Check your inbox</h2>
                  <p className="text-xs text-slate-600 leading-relaxed">
                    We sent a verification link and 6-digit code to <strong>{email}</strong>.
                  </p>
                  {totpConfirmed && (
                    <div className="p-2.5 rounded-xl bg-emerald-50 border border-emerald-200 text-xs text-emerald-700 flex items-center justify-center gap-1.5">
                      <CheckCircle2 className="w-4 h-4" />
                      <span>Authenticator (TOTP) enabled</span>
                    </div>
                  )}
                  <Link
                    href={loginHref}
                    style={{ backgroundColor: accent }}
                    className="w-full inline-flex items-center justify-center gap-2 py-2.5 px-4 rounded-xl text-white text-xs font-semibold hover:opacity-95 transition-opacity"
                  >
                    <span>Proceed to Sign In</span>
                    <ArrowRight className="w-3.5 h-3.5" />
                  </Link>
                </div>
              )
            ) : (
              <>
                <div className="text-center space-y-1.5">
                  <div
                    className="w-10 h-10 rounded-xl text-white mx-auto flex items-center justify-center shadow-sm"
                    style={{ backgroundColor: accent }}
                  >
                    <Shield className="w-5 h-5" />
                  </div>
                  <h1 className="text-lg font-semibold tracking-tight text-slate-900">
                    Create your IdentityHub account
                  </h1>
                  <p className="text-xs text-slate-500">
                    Unified enterprise credentials with password, OTP, and TOTP support
                  </p>
                </div>

                {error && (
                  <div className="p-3 rounded-xl bg-red-50 border border-red-200 flex items-start gap-2 text-xs text-red-700">
                    <AlertCircle className="w-4 h-4 text-red-600 shrink-0 mt-0.5" />
                    <span>{error}</span>
                  </div>
                )}

                <form onSubmit={handleSubmit} className="space-y-4">
                  <div className="grid grid-cols-2 gap-3">
                    <div>
                      <label htmlFor="su-fn" className="block text-xs font-medium text-slate-700 mb-1">
                        First name
                      </label>
                      <input
                        id="su-fn"
                        type="text"
                        required
                        value={firstName}
                        onChange={(e) => setFirstName(e.target.value)}
                        placeholder="Jane"
                        className="w-full px-3 py-2 text-sm rounded-xl border border-slate-200 focus:outline-none focus:ring-2 focus:ring-slate-900/15"
                      />
                    </div>
                    <div>
                      <label htmlFor="su-ln" className="block text-xs font-medium text-slate-700 mb-1">
                        Last name
                      </label>
                      <input
                        id="su-ln"
                        type="text"
                        required
                        value={lastName}
                        onChange={(e) => setLastName(e.target.value)}
                        placeholder="Doe"
                        className="w-full px-3 py-2 text-sm rounded-xl border border-slate-200 focus:outline-none focus:ring-2 focus:ring-slate-900/15"
                      />
                    </div>
                  </div>

                  <div>
                    <label htmlFor="su-email" className="block text-xs font-medium text-slate-700 mb-1">
                      Work Email
                    </label>
                    <input
                      id="su-email"
                      type="email"
                      required
                      value={email}
                      onChange={(e) => setEmail(e.target.value)}
                      placeholder="jane@company.com"
                      className="w-full px-3 py-2 text-sm rounded-xl border border-slate-200 focus:outline-none focus:ring-2 focus:ring-slate-900/15"
                    />
                  </div>

                  <div>
                    <label htmlFor="su-pw" className="block text-xs font-medium text-slate-700 mb-1">
                      Password
                    </label>
                    <div className="relative">
                      <input
                        id="su-pw"
                        type={showPassword ? 'text' : 'password'}
                        required
                        value={password}
                        onChange={(e) => setPassword(e.target.value)}
                        placeholder="••••••••••••"
                        className="w-full px-3 py-2 pr-10 text-sm rounded-xl border border-slate-200 focus:outline-none focus:ring-2 focus:ring-slate-900/15"
                      />
                      <button
                        type="button"
                        onClick={() => setShowPassword(!showPassword)}
                        className="absolute inset-y-0 right-0 pr-3 flex items-center text-slate-400 hover:text-slate-600"
                      >
                        {showPassword ? <EyeOff className="w-4 h-4" /> : <Eye className="w-4 h-4" />}
                      </button>
                    </div>
                    {password.length > 0 && (
                      <div className="flex flex-wrap gap-1.5 mt-2">
                        {checks.map((c) => (
                          <span
                            key={c.label}
                            className={`px-2 py-0.5 rounded-full text-[10px] font-medium border ${
                              c.ok
                                ? 'bg-emerald-50 text-emerald-700 border-emerald-200'
                                : 'bg-slate-50 text-slate-500 border-slate-200'
                            }`}
                          >
                            {c.ok ? '✓ ' : ''}
                            {c.label}
                          </span>
                        ))}
                      </div>
                    )}
                  </div>

                  <div>
                    <label htmlFor="su-cpw" className="block text-xs font-medium text-slate-700 mb-1">
                      Confirm Password
                    </label>
                    <input
                      id="su-cpw"
                      type="password"
                      required
                      value={confirmPassword}
                      onChange={(e) => setConfirmPassword(e.target.value)}
                      placeholder="••••••••••••"
                      className="w-full px-3 py-2 text-sm rounded-xl border border-slate-200 focus:outline-none focus:ring-2 focus:ring-slate-900/15"
                    />
                  </div>

                  <label
                    htmlFor="su-totp"
                    className="flex items-start gap-2.5 p-3 rounded-xl bg-slate-50 border border-slate-200/80 cursor-pointer"
                  >
                    <input
                      id="su-totp"
                      type="checkbox"
                      checked={setupTotp}
                      onChange={(e) => setSetupTotp(e.target.checked)}
                      className="mt-0.5 h-4 w-4 rounded border-slate-300 text-slate-900"
                    />
                    <div className="text-xs">
                      <span className="font-medium text-slate-900 flex items-center gap-1.5">
                        <Smartphone className="w-3.5 h-3.5 text-slate-700" />
                        <span>Enable Authenticator App (TOTP)</span>
                      </span>
                      <span className="block text-[11px] text-slate-500 mt-0.5">
                        Scan a QR code immediately after creating your account.
                      </span>
                    </div>
                  </label>

                  <button
                    type="submit"
                    disabled={isLoading}
                    style={{ backgroundColor: accent }}
                    className="w-full flex items-center justify-center gap-2 py-2.5 px-4 rounded-xl text-white text-xs font-semibold shadow-sm hover:opacity-95 transition-opacity disabled:opacity-50"
                  >
                    {isLoading ? (
                      <>
                        <Loader2 className="w-4 h-4 animate-spin" />
                        <span>Creating account...</span>
                      </>
                    ) : (
                      <>
                        <span>Create Account</span>
                        <ArrowRight className="w-3.5 h-3.5" />
                      </>
                    )}
                  </button>
                </form>

                <div className="pt-4 border-t border-slate-100 text-center">
                  <p className="text-xs text-slate-500">
                    Already have an account?{' '}
                    <Link href={loginHref} className="font-semibold text-slate-900 hover:underline">
                      Sign in
                    </Link>
                  </p>
                </div>
              </>
            )}
          </div>

          <div className="px-6 py-3 bg-slate-50/80 border-t border-slate-200/70 flex items-center justify-center gap-1.5 text-[11px] text-slate-500">
            <Shield className="w-3.5 h-3.5 text-slate-400" />
            <span>Secured by IdentityHub</span>
          </div>
        </div>
      </div>
    </div>
  );
}

export default function SignupPage() {
  return (
    <Suspense
      fallback={
        <div className="min-h-screen flex items-center justify-center bg-[#F8FAFC]">
          <Loader2 className="w-6 h-6 text-slate-900 animate-spin" />
        </div>
      }
    >
      <SignupContent />
    </Suspense>
  );
}
