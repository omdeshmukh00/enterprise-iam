'use client';

import React, { useEffect, useMemo, useState, Suspense } from 'react';
import { useRouter, useSearchParams } from 'next/navigation';
import { AlertCircle, Check, Loader2 } from 'lucide-react';
import { IdentityHubMark, toSafeImageSrc } from '@identityhub/ui';
import { api, type OrgBranding, type User } from '@/lib/api';
import { useAuth } from '@/context/AuthContext';

const SCOPE_DETAILS: Record<string, { title: string; description: string }> = {
  openid: {
    title: 'Verify your identity',
    description: 'Confirm your unique IdentityHub identifier via OpenID Connect.',
  },
  profile: {
    title: 'Basic profile information',
    description: 'Read your full name, organization role, and permitted services.',
  },
  email: {
    title: 'Primary email address',
    description: 'View your verified email address.',
  },
  offline_access: {
    title: 'Offline access',
    description: 'Maintain background session refresh tokens.',
  },
  admin: {
    title: 'Administrative privileges',
    description: 'Manage IdentityHub resources when platform-authorized.',
  },
};

function ConsentContent() {
  const searchParams = useSearchParams();
  const router = useRouter();
  const { user, isLoading: authLoading } = useAuth();

  const clientIdParam = searchParams.get('client_id') || '';
  const appnameParam = searchParams.get('appname') || '';
  const appIdParam = searchParams.get('app_id') || '';
  const scopesParam = searchParams.get('scopes') || 'openid profile email';
  const orgSlug = searchParams.get('org') || '';
  const returnTo = searchParams.get('return_to') || '';

  const parsedReturn = useMemo(() => {
    if (!returnTo) return { clientId: '', appname: '' };
    try {
      const parsed = new URL(returnTo);
      return {
        clientId: parsed.searchParams.get('client_id') || '',
        appname: parsed.searchParams.get('appname') || '',
      };
    } catch {
      return { clientId: '', appname: '' };
    }
  }, [returnTo]);

  const clientId = clientIdParam || parsedReturn.clientId;
  const appname = appnameParam || parsedReturn.appname;
  const appId = appIdParam;

  const [branding, setBranding] = useState<OrgBranding | null>(null);
  const [appUser, setAppUser] = useState<User | null>(null);
  const [contextChecked, setContextChecked] = useState(false);
  const [submitting, setSubmitting] = useState(false);
  const [error, setError] = useState<string | null>(null);

  useEffect(() => {
    let cancelled = false;
    Promise.all([
      api.public
        .getBranding({
          org: orgSlug || undefined,
          clientId: clientId || undefined,
          appname: appname || undefined,
          appId: appId || undefined,
        })
        .catch(() => null),
      api.appAuth
        .getMe({
          clientId: clientId || undefined,
          appname: appname || undefined,
          appId: appId || undefined,
          org: orgSlug || undefined,
        })
        .catch(() => null),
    ]).then(([brandRes, appMeRes]) => {
      if (cancelled) return;
      if (brandRes?.branding) setBranding(brandRes.branding);
      if (appMeRes?.user) setAppUser(appMeRes.user);
      setContextChecked(true);
    });
    return () => {
      cancelled = true;
    };
  }, [orgSlug, clientId, appname, appId]);

  const isAppScoped = Boolean(branding?.applicationId || appname || appId);
  const effectiveUser = isAppScoped ? appUser : appUser || user;

  useEffect(() => {
    if (!contextChecked) return;
    if (!isAppScoped && authLoading) return;
    if (!effectiveUser) {
      const q = new URLSearchParams();
      if (clientId) q.set('client_id', clientId);
      if (appname) q.set('appname', appname);
      if (appId) q.set('app_id', appId);
      if (orgSlug) q.set('org', orgSlug);
      if (returnTo) q.set('return_to', returnTo);
      router.replace(`/sso/login${q.toString() ? `?${q.toString()}` : ''}`);
    }
  }, [
    contextChecked,
    isAppScoped,
    authLoading,
    effectiveUser,
    clientId,
    appname,
    appId,
    orgSlug,
    returnTo,
    router,
  ]);

  const scopes = scopesParam
    .split(/\s+/)
    .map((s) => s.trim())
    .filter(Boolean);

  const primaryColor = branding?.buttonColor || branding?.primaryColor || '#6C47FF';
  const radius = branding?.borderRadius || '12px';

  const handleDecision = async (action: 'allow' | 'deny') => {
    if (!returnTo) {
      setError('Missing authorization return_to context.');
      return;
    }

    setSubmitting(true);
    setError(null);
    try {
      const authUrl = new URL(returnTo);
      const res = await api.oauth.submitConsent({
        action,
        client_id:
          authUrl.searchParams.get('client_id') ||
          authUrl.searchParams.get('appname') ||
          clientId ||
          appname,
        redirect_uri: authUrl.searchParams.get('redirect_uri') || '',
        scope: authUrl.searchParams.get('scope') || scopes.join(' '),
        state: authUrl.searchParams.get('state') || '',
        code_challenge: authUrl.searchParams.get('code_challenge') || '',
        code_challenge_method: authUrl.searchParams.get('code_challenge_method') || 'S256',
        nonce: authUrl.searchParams.get('nonce') || undefined,
      });

      if (res.redirectTo) {
        window.location.href = res.redirectTo;
      }
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Unable to submit consent decision.');
      setSubmitting(false);
    }
  };

  if (!contextChecked || (!isAppScoped && authLoading) || !effectiveUser) {
    return (
      <div className="min-h-screen bg-[#F6F6F6] flex items-center justify-center">
        <Loader2 className="w-6 h-6 text-[#6C47FF] animate-spin" />
      </div>
    );
  }

  return (
    <div className="min-h-screen application-grid-background flex items-center justify-center p-4 sm:p-8">
      <div
        className="w-full max-w-[420px] bg-white border border-[#E4E4E7] shadow-sm overflow-hidden"
        style={{ borderRadius: radius }}
      >
        <div className="p-7 space-y-5">
          <div className="text-center space-y-1.5">
            {toSafeImageSrc(branding?.logoUrl) ? (
              // eslint-disable-next-line @next/next/no-img-element
              <img
                src={toSafeImageSrc(branding?.logoUrl)!}
                alt={branding?.name || clientId}
                className="w-10 h-10 rounded-xl object-cover mx-auto border border-[#E4E4E7]"
              />
            ) : (
              <IdentityHubMark className="w-11 h-11 mx-auto" />
            )}
            <h1 className="text-lg font-semibold text-[#18181B]">
              Authorize {branding?.clientName || branding?.name || clientId || appname}
            </h1>
            <p className="text-xs text-[#71717A]">
              Signed in as <strong className="text-[#18181B]">{effectiveUser.email}</strong>
            </p>
          </div>

          {error && (
            <div className="p-3 rounded-lg bg-red-50 border border-red-200 flex items-start gap-2 text-xs text-[#DC2626]">
              <AlertCircle className="w-4 h-4 shrink-0 mt-0.5" />
              <span>{error}</span>
            </div>
          )}

          <div className="divide-y divide-[#E4E4E7] border border-[#E4E4E7] rounded-xl bg-[#FAFAFA]">
            {scopes.map((scope) => {
              const info = SCOPE_DETAILS[scope] || {
                title: scope,
                description: `Grant permission scope "${scope}".`,
              };
              return (
                <div key={scope} className="px-4 py-3 flex items-start gap-2.5">
                  <Check className="w-4 h-4 text-[#16A34A] shrink-0 mt-0.5" />
                  <div>
                    <p className="text-xs font-semibold text-[#18181B]">{info.title}</p>
                    <p className="text-[11px] text-[#71717A]">{info.description}</p>
                  </div>
                </div>
              );
            })}
          </div>

          <div className="grid grid-cols-2 gap-3 pt-1">
            <button
              type="button"
              disabled={submitting}
              onClick={() => handleDecision('deny')}
              className="py-2.5 px-4 rounded-lg border border-[#E4E4E7] bg-white hover:bg-[#EFEFEF] text-xs font-medium text-[#18181B]"
            >
              Deny
            </button>
            <button
              type="button"
              disabled={submitting}
              onClick={() => handleDecision('allow')}
              className="py-2.5 px-4 rounded-lg text-white text-xs font-semibold inline-flex items-center justify-center gap-1.5"
              style={{ backgroundColor: primaryColor }}
            >
              {submitting && <Loader2 className="w-3.5 h-3.5 animate-spin" />}
              <span>Allow access</span>
            </button>
          </div>
        </div>

        <div className="px-6 py-3 border-t border-[#E4E4E7] bg-[#F6F6F6]/70 flex items-center justify-center gap-1.5 text-[11px] text-[#71717A]">
          <span>Secured by</span>
          <IdentityHubMark className="w-3.5 h-3.5" />
          <span className="font-semibold text-[#18181B]">IdentityHub</span>
        </div>
      </div>
    </div>
  );
}

export default function SsoConsentPage() {
  return (
    <Suspense
      fallback={
        <div className="min-h-screen bg-[#F6F6F6] flex items-center justify-center">
          <Loader2 className="w-6 h-6 text-[#6C47FF] animate-spin" />
        </div>
      }
    >
      <ConsentContent />
    </Suspense>
  );
}
