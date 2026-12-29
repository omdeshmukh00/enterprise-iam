'use client';

import React, { useEffect, useState, Suspense } from 'react';
import Link from 'next/link';
import { useSearchParams } from 'next/navigation';
import {
  AlertCircle,
  CheckCircle2,
  Eye,
  EyeOff,
  Loader2,
  Mail,
  Shield,
  Smartphone,
} from 'lucide-react';
import { api, type OrgBranding, type TotpSetupPayload } from '@/lib/api';
import { TotpEnrollmentCard } from '@/components/TotpEnrollmentCard';

function SignupContent() {
  const searchParams = useSearchParams();
  const clientId = searchParams.get('client_id') || '';
  const appname = searchParams.get('appname') || '';
  const orgSlug = searchParams.get('org') || '';
  const returnTo = searchParams.get('return_to') || '';

  const [branding, setBranding] = useState<OrgBranding | null>(null);
  const [firstName, setFirstName] = useState('');
  const [lastName, setLastName] = useState('');
  const [username, setUsername] = useState('');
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
    if (!clientId && !appname && !orgSlug) return;
    api.public
      .getBranding({
        org: orgSlug || undefined,
        clientId: clientId || undefined,
        appname: appname || undefined,
      })
      .then((res) => setBranding(res.branding))
      .catch(() => {});
  }, [clientId, appname, orgSlug]);

  const primaryColor = branding?.buttonColor || branding?.primaryColor || '#6C47FF';
  const radius = branding?.borderRadius || '12px';

  const loginHref = (() => {
    const q = new URLSearchParams();
    if (clientId) q.set('client_id', clientId);
    if (appname) q.set('appname', appname);
    if (orgSlug) q.set('org', orgSlug);
    if (returnTo) q.set('return_to', returnTo);
    const qs = q.toString();
    return `/login${qs ? `?${qs}` : ''}`;
  })();

  const checks = [
    { label: '8+ chars', ok: password.length >= 8 },
    { label: 'Upper', ok: /[A-Z]/.test(password) },
    { label: 'Lower', ok: /[a-z]/.test(password) },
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
        firstName: firstName.trim(),
        lastName: lastName.trim(),
        ...(username.trim() ? { username: username.trim().toLowerCase() } : {}),
        email: email.trim(),
        password,
        confirmPassword,
        setupTotp,
      });
      setTotpSetup(res.totpSetup ?? null);
      setIsSuccess(true);
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Unable to register account.');
    } finally {
      setIsLoading(false);
    }
  };

  if (branding && branding.allowSignup === false) {
    return (
      <div className="min-h-screen application-grid-background flex items-center justify-center p-4">
        <div className="w-full max-w-[400px] bg-white border border-[#E4E4E7] rounded-[14px] p-7 text-center space-y-4 shadow-sm">
          <h1 className="text-lg font-semibold text-[#18181B]">Public sign-up disabled</h1>
          <p className="text-xs text-[#71717A]">
            {branding.name} requires an organization invitation from an administrator before signing
            in.
          </p>
          <Link
            href={loginHref}
            className="inline-flex px-4 py-2 rounded-lg text-white text-xs font-semibold"
            style={{ backgroundColor: primaryColor }}
          >
            Back to Sign in
          </Link>
        </div>
      </div>
    );
  }

  return (
    <div
      className="min-h-screen application-grid-background flex items-center justify-center p-4 sm:p-8"
      style={branding?.backgroundColor ? { backgroundColor: branding.backgroundColor } : undefined}
    >
      <div
        className="w-full max-w-[420px] bg-white border border-[#E4E4E7] shadow-sm overflow-hidden"
        style={{ borderRadius: radius }}
      >
        <div className="p-7 space-y-5">
          <div className="text-center space-y-1.5">
            {branding?.logoUrl ? (
              // eslint-disable-next-line @next/next/no-img-element
              <img
                src={branding.logoUrl}
                alt={branding.name}
                className="w-10 h-10 rounded-xl object-cover mx-auto mb-2 border border-[#E4E4E7]"
              />
            ) : (
              <div
                className="w-9 h-9 rounded-xl text-white flex items-center justify-center mx-auto mb-2"
                style={{ backgroundColor: primaryColor }}
              >
                <Shield className="w-4 h-4" />
              </div>
            )}
            <h1 className="text-lg font-semibold text-[#18181B]">
              Create your {branding?.name || 'IdentityHub'} account
            </h1>
            <p className="text-xs text-[#71717A]">
              Welcome! Please fill in your details to get started.
            </p>
          </div>

          {error && (
            <div className="p-3 rounded-lg bg-red-50 border border-red-200 flex items-start gap-2 text-xs text-[#DC2626]">
              <AlertCircle className="w-4 h-4 shrink-0 mt-0.5" />
              <span>{error}</span>
            </div>
          )}

          {isSuccess && totpSetup && !totpConfirmed ? (
            <TotpEnrollmentCard
              setupData={totpSetup}
              submitLabel="Complete Authenticator Setup"
              onConfirm={async (code) => {
                if (!totpSetup.setupToken) throw new Error('Missing signup setup token.');
                await api.auth.confirmSignupTotp({ setupToken: totpSetup.setupToken, code });
                setTotpConfirmed(true);
              }}
              onCancel={() => setTotpSetup(null)}
            />
          ) : isSuccess ? (
            <div className="text-center space-y-4 py-2">
              <div className="w-11 h-11 rounded-full bg-emerald-50 border border-emerald-200 text-[#16A34A] flex items-center justify-center mx-auto">
                <CheckCircle2 className="w-6 h-6" />
              </div>
              <div className="space-y-1">
                <h2 className="text-base font-semibold text-[#18181B]">Account created</h2>
                <p className="text-xs text-[#71717A]">
                  We sent a verification email to <strong className="text-[#18181B]">{email}</strong>
                  . Verify your address and sign in below.
                </p>
              </div>
              <Link
                href={loginHref}
                className="w-full py-2.5 rounded-lg text-white text-xs font-semibold inline-flex items-center justify-center"
                style={{ backgroundColor: primaryColor }}
              >
                Continue to Sign in
              </Link>
            </div>
          ) : (
            <form onSubmit={handleSubmit} className="space-y-3.5">
              <div className="grid grid-cols-2 gap-3">
                <div className="space-y-1">
                  <label className="text-xs font-medium text-[#18181B]">First name</label>
                  <input
                    type="text"
                    required
                    value={firstName}
                    onChange={(e) => setFirstName(e.target.value)}
                    placeholder="Jane"
                    className="w-full px-3 py-2 rounded-lg border border-[#E4E4E7] text-xs"
                  />
                </div>
                <div className="space-y-1">
                  <label className="text-xs font-medium text-[#18181B]">Last name</label>
                  <input
                    type="text"
                    required
                    value={lastName}
                    onChange={(e) => setLastName(e.target.value)}
                    placeholder="Doe"
                    className="w-full px-3 py-2 rounded-lg border border-[#E4E4E7] text-xs"
                  />
                </div>
              </div>

              <div className="space-y-1">
                <label className="text-xs font-medium text-[#18181B]">
                  Username <span className="text-[#71717A] font-normal">(optional)</span>
                </label>
                <input
                  type="text"
                  value={username}
                  onChange={(e) => setUsername(e.target.value.toLowerCase().replace(/[^a-z0-9._-]/g, ''))}
                  placeholder="janedoe"
                  className="w-full px-3 py-2 rounded-lg border border-[#E4E4E7] text-xs font-mono"
                />
              </div>

              <div className="space-y-1">
                <label className="text-xs font-medium text-[#18181B]">Email address</label>
                <div className="relative">
                  <Mail className="w-3.5 h-3.5 text-[#71717A] absolute left-3 top-1/2 -translate-y-1/2" />
                  <input
                    type="email"
                    required
                    value={email}
                    onChange={(e) => setEmail(e.target.value)}
                    placeholder="name@company.com"
                    className="w-full pl-8 pr-3 py-2 rounded-lg border border-[#E4E4E7] text-xs"
                  />
                </div>
              </div>

              <div className="space-y-1">
                <label className="text-xs font-medium text-[#18181B]">Password</label>
                <div className="relative">
                  <input
                    type={showPassword ? 'text' : 'password'}
                    required
                    value={password}
                    onChange={(e) => setPassword(e.target.value)}
                    placeholder="Create a strong password"
                    className="w-full px-3 py-2 pr-9 rounded-lg border border-[#E4E4E7] text-xs"
                  />
                  <button
                    type="button"
                    onClick={() => setShowPassword((p) => !p)}
                    className="absolute right-2.5 top-1/2 -translate-y-1/2 text-[#71717A]"
                  >
                    {showPassword ? <EyeOff className="w-3.5 h-3.5" /> : <Eye className="w-3.5 h-3.5" />}
                  </button>
                </div>
                <div className="flex flex-wrap gap-1 pt-1">
                  {checks.map((c) => (
                    <span
                      key={c.label}
                      className={`px-1.5 py-0.5 rounded text-[10px] font-medium border ${
                        c.ok
                          ? 'bg-emerald-50 text-[#16A34A] border-emerald-200'
                          : 'bg-[#F6F6F6] text-[#71717A] border-[#E4E4E7]'
                      }`}
                    >
                      {c.label}
                    </span>
                  ))}
                </div>
              </div>

              <div className="space-y-1">
                <label className="text-xs font-medium text-[#18181B]">Confirm password</label>
                <input
                  type="password"
                  required
                  value={confirmPassword}
                  onChange={(e) => setConfirmPassword(e.target.value)}
                  placeholder="Re-enter password"
                  className="w-full px-3 py-2 rounded-lg border border-[#E4E4E7] text-xs"
                />
              </div>

              <label className="flex items-center gap-2.5 px-3 py-2.5 rounded-lg border border-[#E4E4E7] bg-[#FAFAFA] cursor-pointer text-xs">
                <input
                  type="checkbox"
                  checked={setupTotp}
                  onChange={(e) => setSetupTotp(e.target.checked)}
                  className="rounded border-[#D4D4D8] text-[#6C47FF]"
                />
                <Smartphone className="w-3.5 h-3.5 text-[#6C47FF]" />
                <span className="font-medium text-[#18181B]">
                  Set up Authenticator App (2FA) right now
                </span>
              </label>

              <button
                type="submit"
                disabled={isLoading}
                className="w-full py-2.5 px-4 rounded-lg text-white text-xs font-semibold inline-flex items-center justify-center gap-1.5 disabled:opacity-60"
                style={{ backgroundColor: primaryColor }}
              >
                {isLoading && <Loader2 className="w-3.5 h-3.5 animate-spin" />}
                <span>{isLoading ? 'Creating account...' : 'Continue'}</span>
              </button>
            </form>
          )}
        </div>

        <div className="px-6 py-3 border-t border-[#E4E4E7] bg-[#FAFAFA] text-center text-xs text-[#71717A]">
          Already have an account?{' '}
          <Link href={loginHref} className="font-semibold hover:underline" style={{ color: primaryColor }}>
            Sign in
          </Link>
        </div>

        <div className="px-6 py-3 border-t border-[#E4E4E7] bg-[#F6F6F6]/70 flex items-center justify-center gap-1.5 text-[11px] text-[#71717A]">
          <span>Secured by</span>
          <Shield className="w-3.5 h-3.5 text-[#6C47FF]" />
          <span className="font-semibold text-[#18181B]">IdentityHub</span>
        </div>
      </div>
    </div>
  );
}

export default function SignupPage() {
  return (
    <Suspense
      fallback={
        <div className="min-h-screen bg-[#F6F6F6] flex items-center justify-center">
          <Loader2 className="w-6 h-6 text-[#6C47FF] animate-spin" />
        </div>
      }
    >
      <SignupContent />
    </Suspense>
  );
}
