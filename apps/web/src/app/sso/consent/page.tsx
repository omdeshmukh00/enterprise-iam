'use client';

import React, { useEffect, useState, Suspense } from 'react';
import { useRouter, useSearchParams } from 'next/navigation';
import { api, OrgBranding } from '@/lib/api';
import { useAuth } from '@/context/AuthContext';
import {
  Shield,
  Check,
  Loader2,
  AlertCircle,
  ArrowRight,
  Lock,
} from 'lucide-react';

const SCOPE_DETAILS: Record<string, { title: string; description: string }> = {
  openid: {
    title: 'Verify your identity',
    description: 'Confirm your unique IdentityHub user identifier via OpenID Connect.',
  },
  profile: {
    title: 'Basic profile information',
    description: 'Read your full name, role, and organization department details.',
  },
  email: {
    title: 'Primary email address',
    description: 'View your email address and email verification status.',
  },
  offline_access: {
    title: 'Offline access',
    description: 'Maintain background access and refresh session tokens.',
  },
  admin: {
    title: 'Administrative privileges',
    description: 'Manage users, OAuth clients, and organization settings.',
  },
};

function ConsentContent() {
  const searchParams = useSearchParams();
  const router = useRouter();
  const { user, isLoading: isAuthLoading } = useAuth();

  const clientId = searchParams.get('client_id') || '';
  const scopesParam = searchParams.get('scopes') || 'openid profile email';
  const orgSlug = searchParams.get('org') || '';
  const returnTo = searchParams.get('return_to') || '';

  const [branding, setBranding] = useState<OrgBranding | null>(null);
  const [isSubmitting, setIsSubmitting] = useState(false);
  const [error, setError] = useState<string | null>(null);

  useEffect(() => {
    if (!isAuthLoading && !user) {
      const loginUrl = new URL('/sso/login', window.location.origin);
      if (clientId) loginUrl.searchParams.set('client_id', clientId);
      if (orgSlug) loginUrl.searchParams.set('org', orgSlug);
      if (returnTo) loginUrl.searchParams.set('return_to', returnTo);
      router.replace(loginUrl.pathname + loginUrl.search);
    }
  }, [isAuthLoading, user, clientId, orgSlug, returnTo, router]);

  useEffect(() => {
    api.public
      .getBranding({ org: orgSlug || undefined, clientId: clientId || undefined })
      .then((res) => setBranding(res.branding))
      .catch(() => {});
  }, [orgSlug, clientId]);

  const scopes = scopesParam
    .split(/\s+/)
    .map((s) => s.trim())
    .filter(Boolean);

  const handleDecision = async (action: 'allow' | 'deny') => {
    if (!returnTo) {
      setError('Missing OAuth return_to authorization context.');
      return;
    }

    setIsSubmitting(true);
    setError(null);

    try {
      const authUrl = new URL(returnTo);
      const res = await api.oauth.submitConsent({
        action,
        client_id: authUrl.searchParams.get('client_id') || clientId,
        redirect_uri: authUrl.searchParams.get('redirect_uri') || '',
        scope: authUrl.searchParams.get('scope') || scopes.join(' '),
        state: authUrl.searchParams.get('state') || '',
        code_challenge: authUrl.searchParams.get('code_challenge') || '',
        code_challenge_method: authUrl.searchParams.get('code_challenge_method') || 'S256',
        nonce: authUrl.searchParams.get('nonce') || undefined,
      });

      window.location.href = res.redirectTo;
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Failed to process authorization consent.');
      setIsSubmitting(false);
    }
  };

  if (isAuthLoading || !user) {
    return (
      <div className="min-h-screen flex items-center justify-center bg-[#F8FAFC]">
        <Loader2 className="w-6 h-6 text-slate-900 animate-spin" />
      </div>
    );
  }

  const accent = branding?.primaryColor || '#0F172A';
  const appName = branding?.clientName || clientId || 'External Application';

  return (
    <div
      className="min-h-screen flex flex-col items-center justify-center px-4 py-12 bg-[#F8FAFC]"
      style={{ backgroundImage: `radial-gradient(at 50% 0%, ${accent}14 0px, transparent 55%)` }}
    >
      <div className="w-full max-w-[460px]">
        <div className="bg-white border border-slate-200/80 rounded-2xl shadow-card overflow-hidden">
          <div className="h-1.5 w-full" style={{ backgroundColor: accent }} />

          <div className="p-7 sm:p-8 space-y-6">
            <div className="text-center space-y-2">
              <div className="flex items-center justify-center gap-3">
                <div
                  className="w-10 h-10 rounded-xl text-white flex items-center justify-center font-bold text-sm shadow-sm"
                  style={{ backgroundColor: accent }}
                >
                  {appName[0]?.toUpperCase() || 'A'}
                </div>
                <ArrowRight className="w-4 h-4 text-slate-400" />
                <div className="w-10 h-10 rounded-xl bg-slate-900 text-white flex items-center justify-center shadow-sm">
                  <Shield className="w-5 h-5" />
                </div>
              </div>
              <h1 className="text-lg font-semibold tracking-tight text-slate-900 pt-1">
                Authorize {appName}
              </h1>
              <p className="text-xs text-slate-500">
                <strong className="text-slate-800">{appName}</strong> wants to access your IdentityHub account
              </p>
            </div>

            {/* Active Profile Pill */}
            <div className="p-3 rounded-xl bg-slate-50 border border-slate-200/80 flex items-center justify-between">
              <div className="flex items-center gap-2.5 min-w-0">
                <div className="w-8 h-8 rounded-full bg-slate-900 text-white text-xs font-semibold flex items-center justify-center shrink-0">
                  {user.firstName?.[0]}
                  {user.lastName?.[0]}
                </div>
                <div className="min-w-0">
                  <p className="text-xs font-semibold text-slate-900 truncate">
                    {user.firstName} {user.lastName}
                  </p>
                  <p className="text-[11px] text-slate-500 truncate">{user.email}</p>
                </div>
              </div>
              <span className="px-2 py-0.5 rounded-full text-[10px] font-semibold bg-emerald-50 text-emerald-700 border border-emerald-200 shrink-0">
                Signed In
              </span>
            </div>

            {error && (
              <div className="p-3 rounded-xl bg-red-50 border border-red-200 flex items-start gap-2 text-xs text-red-700">
                <AlertCircle className="w-4 h-4 text-red-600 shrink-0 mt-0.5" />
                <span>{error}</span>
              </div>
            )}

            {/* Requested Scopes */}
            <div className="space-y-2.5">
              <p className="text-[11px] font-semibold uppercase tracking-wider text-slate-400">
                Requested Permissions
              </p>
              <div className="divide-y divide-slate-100 border border-slate-200/80 rounded-xl overflow-hidden">
                {scopes.map((scope) => {
                  const detail = SCOPE_DETAILS[scope] || {
                    title: scope,
                    description: `Access permission for "${scope}" scope.`,
                  };
                  return (
                    <div key={scope} className="p-3.5 flex items-start gap-3 bg-white">
                      <div className="w-5 h-5 rounded-full bg-emerald-50 border border-emerald-200 text-emerald-600 flex items-center justify-center shrink-0 mt-0.5">
                        <Check className="w-3 h-3" />
                      </div>
                      <div className="min-w-0">
                        <div className="flex items-center gap-2">
                          <p className="text-xs font-semibold text-slate-900">{detail.title}</p>
                          <span className="px-1.5 py-0.5 rounded bg-slate-100 text-slate-600 font-mono text-[10px]">
                            {scope}
                          </span>
                        </div>
                        <p className="text-[11px] text-slate-500 mt-0.5">{detail.description}</p>
                      </div>
                    </div>
                  );
                })}
              </div>
            </div>

            {/* Actions */}
            <div className="grid grid-cols-2 gap-3 pt-1">
              <button
                type="button"
                disabled={isSubmitting}
                onClick={() => handleDecision('deny')}
                className="py-2.5 px-4 rounded-xl border border-slate-200 bg-white hover:bg-slate-50 text-xs font-semibold text-slate-700 transition-colors disabled:opacity-50"
              >
                Deny
              </button>
              <button
                type="button"
                disabled={isSubmitting}
                onClick={() => handleDecision('allow')}
                style={{ backgroundColor: accent }}
                className="flex items-center justify-center gap-2 py-2.5 px-4 rounded-xl text-white text-xs font-semibold shadow-sm hover:opacity-95 transition-opacity disabled:opacity-50"
              >
                {isSubmitting ? (
                  <>
                    <Loader2 className="w-3.5 h-3.5 animate-spin" />
                    <span>Authorizing...</span>
                  </>
                ) : (
                  <>
                    <span>Allow Access</span>
                    <ArrowRight className="w-3.5 h-3.5" />
                  </>
                )}
              </button>
            </div>
          </div>

          <div className="px-6 py-3 bg-slate-50/80 border-t border-slate-200/70 flex items-center justify-center gap-1.5 text-[11px] text-slate-500">
            <Lock className="w-3 h-3 text-slate-400" />
            <span>You can revoke app access anytime in Developer Dashboard → Connected Applications</span>
          </div>
        </div>
      </div>
    </div>
  );
}

export default function SsoConsentPage() {
  return (
    <Suspense
      fallback={
        <div className="min-h-screen flex items-center justify-center bg-[#F8FAFC]">
          <Loader2 className="w-6 h-6 text-slate-900 animate-spin" />
        </div>
      }
    >
      <ConsentContent />
    </Suspense>
  );
}
