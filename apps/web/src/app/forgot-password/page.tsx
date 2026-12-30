'use client';

import React, { useEffect, useState, Suspense } from 'react';
import Link from 'next/link';
import { useSearchParams } from 'next/navigation';
import { AlertCircle, CheckCircle2, Loader2 } from 'lucide-react';
import { IdentityHubMark, toSafeImageSrc } from '@identityhub/ui';
import { api, type OrgBranding } from '@/lib/api';

function ForgotPasswordContent() {
  const searchParams = useSearchParams();
  const clientId = searchParams.get('client_id') || '';
  const appname = searchParams.get('appname') || '';
  const appId = searchParams.get('app_id') || '';
  const orgSlug = searchParams.get('org') || '';
  const returnTo = searchParams.get('return_to') || '';
  const isAppScoped = Boolean(clientId || appname || appId);

  const [branding, setBranding] = useState<OrgBranding | null>(null);
  const [email, setEmail] = useState('');
  const [isLoading, setIsLoading] = useState(false);
  const [sentMessage, setSentMessage] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);

  useEffect(() => {
    if (!clientId && !appname && !appId && !orgSlug) return;
    api.public
      .getBranding({
        org: orgSlug || undefined,
        clientId: clientId || undefined,
        appname: appname || undefined,
        appId: appId || undefined,
      })
      .then((res) => setBranding(res.branding))
      .catch(() => {});
  }, [clientId, appname, appId, orgSlug]);

  const primaryColor = branding?.buttonColor || branding?.primaryColor || '#6C47FF';
  const radius = branding?.borderRadius || '12px';

  const loginHref = (() => {
    const q = new URLSearchParams();
    if (clientId) q.set('client_id', clientId);
    if (appname) q.set('appname', appname);
    if (appId) q.set('app_id', appId);
    if (orgSlug) q.set('org', orgSlug);
    if (returnTo) q.set('return_to', returnTo);
    const qs = q.toString();
    return `${isAppScoped ? '/sso/login' : '/login'}${qs ? `?${qs}` : ''}`;
  })();

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    setIsLoading(true);
    setError(null);
    try {
      const res = isAppScoped
        ? await api.appAuth.forgotPassword({
            email: email.trim(),
            ...(clientId ? { clientId } : {}),
            ...(appname ? { appname } : {}),
            ...(appId ? { appId } : {}),
            ...(orgSlug ? { org: orgSlug } : {}),
          })
        : await api.auth.forgotPassword(email.trim());
      setSentMessage(res.message);
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Unable to send reset email.');
    } finally {
      setIsLoading(false);
    }
  };

  return (
    <div
      className="min-h-screen application-grid-background flex items-center justify-center p-4"
      style={branding?.backgroundColor ? { backgroundColor: branding.backgroundColor } : undefined}
    >
      <div
        className="w-full max-w-[400px] bg-white border border-[#E4E4E7] shadow-sm overflow-hidden"
        style={{ borderRadius: radius }}
      >
        <div className="p-7 space-y-5">
          <div className="text-center space-y-1.5">
            {toSafeImageSrc(branding?.logoUrl) ? (
              // eslint-disable-next-line @next/next/no-img-element
              <img
                src={toSafeImageSrc(branding?.logoUrl)!}
                alt={branding?.name || 'IdentityHub'}
                className="w-10 h-10 rounded-xl object-cover mx-auto mb-1 border border-[#E4E4E7]"
              />
            ) : (
              <IdentityHubMark className="w-11 h-11 mx-auto" />
            )}
            <h1 className="text-lg font-semibold text-[#18181B]">
              {isAppScoped && branding?.name
                ? `Reset ${branding.name} password`
                : 'Reset your password'}
            </h1>
            <p className="text-xs text-[#71717A]">
              We&apos;ll send a single-use reset link to your email address.
            </p>
          </div>

          {sentMessage ? (
            <div className="p-3.5 rounded-xl bg-emerald-50 border border-emerald-200 text-xs text-[#16A34A] flex items-start gap-2">
              <CheckCircle2 className="w-4 h-4 shrink-0 mt-0.5" />
              <span>{sentMessage}</span>
            </div>
          ) : (
            <form onSubmit={handleSubmit} className="space-y-4">
              {error && (
                <div className="p-2.5 rounded-lg bg-red-50 border border-red-200 text-xs text-[#DC2626] flex items-center gap-2">
                  <AlertCircle className="w-4 h-4 shrink-0" />
                  <span>{error}</span>
                </div>
              )}
              <div className="space-y-1.5">
                <label htmlFor="fp-email" className="block text-xs font-medium text-[#18181B]">
                  Email address
                </label>
                <input
                  id="fp-email"
                  type="email"
                  required
                  value={email}
                  onChange={(e) => setEmail(e.target.value)}
                  placeholder="name@company.com"
                  className="w-full px-3 py-2 rounded-lg border border-[#E4E4E7] text-xs"
                />
              </div>
              <button
                type="submit"
                disabled={isLoading}
                className="w-full py-2.5 px-4 rounded-lg text-white text-xs font-semibold inline-flex items-center justify-center gap-1.5 disabled:opacity-60"
                style={{ backgroundColor: primaryColor }}
              >
                {isLoading && <Loader2 className="w-3.5 h-3.5 animate-spin" />}
                <span>{isLoading ? 'Sending...' : 'Send reset link'}</span>
              </button>
            </form>
          )}
        </div>

        <div className="px-6 py-3 border-t border-[#E4E4E7] bg-[#FAFAFA] text-center text-xs text-[#71717A]">
          Remembered your password?{' '}
          <Link href={loginHref} className="font-semibold text-[#6C47FF] hover:underline">
            Back to Sign in
          </Link>
        </div>
      </div>
    </div>
  );
}

export default function ForgotPasswordPage() {
  return (
    <Suspense
      fallback={
        <div className="min-h-screen bg-[#F6F6F6] flex items-center justify-center">
          <Loader2 className="w-6 h-6 text-[#6C47FF] animate-spin" />
        </div>
      }
    >
      <ForgotPasswordContent />
    </Suspense>
  );
}
