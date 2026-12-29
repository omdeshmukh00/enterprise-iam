'use client';

import React, { useEffect, useState } from 'react';
import { useSearchParams } from 'next/navigation';
import { Loader2 } from 'lucide-react';
import { HostedAuthCard, useToast } from '@identityhub/ui';
import { api, type OrgBranding } from '@/lib/api';
import { useAuth } from '@/context/AuthContext';

const DEFAULT_BRANDING: OrgBranding = {
  organizationId: null,
  applicationId: null,
  slug: null,
  name: 'IdentityHub',
  logoUrl: null,
  primaryColor: '#6C47FF',
  buttonColor: '#6C47FF',
  backgroundColor: '#F6F6F6',
  borderRadius: '12px',
  loginTitle: 'Sign in to IdentityHub',
  loginSubtitle: 'Welcome back! Please sign in to continue.',
  requireMfa: false,
  allowSignup: true,
  allowForgotPassword: true,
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
  const { notify } = useToast();

  const clientId = searchParams.get('client_id') || '';
  const appname = searchParams.get('appname') || '';
  const orgSlug = searchParams.get('org') || '';
  const appId = searchParams.get('app_id') || '';
  const returnTo = searchParams.get('return_to');

  const [branding, setBranding] = useState<OrgBranding>(DEFAULT_BRANDING);
  const [loadingBranding, setLoadingBranding] = useState(true);

  const initialError = searchParams.get('error');
  const initialMfaToken = searchParams.get('mfa_token');

  useEffect(() => {
    let cancelled = false;
    setLoadingBranding(true);

    api.public
      .getBranding({
        org: orgSlug || undefined,
        clientId: clientId || undefined,
        appname: appname || undefined,
        appId: appId || undefined,
      })
      .then((res) => {
        if (!cancelled && res.branding) {
          setBranding(res.branding);
        }
      })
      .catch(() => {
        if (!cancelled) setBranding(DEFAULT_BRANDING);
      })
      .finally(() => {
        if (!cancelled) setLoadingBranding(false);
      });

    return () => {
      cancelled = true;
    };
  }, [clientId, appname, orgSlug, appId]);

  const finishSignIn = async () => {
    await refreshUser();
    if (isSafeReturnTo(returnTo)) {
      window.location.href = returnTo;
      return;
    }
    const dashboardUrl = (
      process.env.NEXT_PUBLIC_DASHBOARD_URL || 'http://localhost:3002/apps'
    ).replace(/\/$/, '');
    window.location.href = dashboardUrl.endsWith('/apps') ? dashboardUrl : `${dashboardUrl}/apps`;
  };

  const signupHref = (() => {
    const q = new URLSearchParams();
    if (clientId) q.set('client_id', clientId);
    if (appname) q.set('appname', appname);
    if (appId) q.set('app_id', appId);
    if (orgSlug) q.set('org', orgSlug);
    if (returnTo) q.set('return_to', returnTo);
    const qs = q.toString();
    return `/signup${qs ? `?${qs}` : ''}`;
  })();

  if (loadingBranding) {
    return (
      <div className="min-h-screen application-grid-background flex items-center justify-center p-4">
        <div className="flex flex-col items-center gap-3">
          <Loader2 className="w-6 h-6 text-[#6C47FF] animate-spin" />
          <p className="text-xs text-[#71717A]">Loading workspace authentication...</p>
        </div>
      </div>
    );
  }

  return (
    <div
      className="min-h-screen application-grid-background flex flex-col items-center justify-center p-4 sm:p-8"
      style={branding.backgroundColor ? { backgroundColor: branding.backgroundColor } : undefined}
    >
      <HostedAuthCard
        branding={branding}
        appName={branding.clientName || branding.name}
        logoUrl={branding.logoUrl}
        primaryColor={branding.primaryColor}
        buttonColor={branding.buttonColor || branding.primaryColor}
        borderRadius={branding.borderRadius || '12px'}
        title={branding.loginTitle}
        subtitle={branding.loginSubtitle || 'Welcome back! Please sign in to continue.'}
        authConfig={branding.authConfig}
        accessMode={branding.accessMode}
        allowSignup={branding.allowSignup ?? true}
        allowForgotPassword={branding.allowForgotPassword ?? true}
        signupHref={signupHref}
        forgotPasswordHref="/forgot-password"
        clientId={clientId || undefined}
        appname={appname || undefined}
        initialError={initialError}
        initialMfaToken={initialMfaToken}
        callbacks={{
          onPasswordLogin: async (payload) => {
            const res = await api.auth.login({
              identifier: payload.identifier,
              email: payload.identifier,
              password: payload.password,
              ...(payload.clientId ? { clientId: payload.clientId } : {}),
              ...(payload.appname ? { appname: payload.appname } : {}),
            });
            return {
              requiresTotp: res.requiresTotp,
              mfaToken: res.mfaToken,
              requiresMfaSetup: res.requiresMfaSetup,
              totpSetup: res.totpSetup,
            };
          },
          onSendOtp: async (payload) => {
            const res = await api.auth.sendOtp(payload.email, payload.clientId);
            notify(res.message || 'Verification code sent.', 'success');
            return res;
          },
          onVerifyOtp: async (payload) => {
            const res = await api.auth.verifyOtp(payload);
            return {
              requiresTotp: res.requiresTotp,
              mfaToken: res.mfaToken,
              requiresMfaSetup: res.requiresMfaSetup,
              totpSetup: res.totpSetup,
            };
          },
          onTotpLogin: async (payload) => {
            await api.auth.verifyTotpLogin({
              identifier: payload.identifier,
              email: payload.identifier,
              code: payload.code,
              ...(payload.clientId ? { clientId: payload.clientId } : {}),
            });
          },
          onTotpChallenge: async (payload) => {
            await api.auth.verifyTotpChallenge(payload);
          },
          onConfirmMfaSetup: async (payload) => {
            const res = await api.auth.confirmSignupTotp(payload);
            return { recoveryCodes: res.recoveryCodes };
          },
          onGoogleLogin: () => {
            const q = new URLSearchParams();
            if (returnTo && isSafeReturnTo(returnTo)) q.set('return_to', returnTo);
            if (clientId) q.set('client_id', clientId);
            if (appname) q.set('appname', appname);
            if (appId) q.set('app_id', appId);
            if (orgSlug) q.set('org', orgSlug);
            if (typeof window !== 'undefined' && window.location.pathname === '/sso/login') {
              q.set('login_path', '/sso/login');
            }
            window.location.href = `/api/idp/auth/google${q.toString() ? `?${q.toString()}` : ''}`;
          },
          onSuccess: finishSignIn,
        }}
      />
    </div>
  );
}
