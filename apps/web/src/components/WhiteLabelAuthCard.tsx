'use client';

import React, { useCallback, useEffect, useState } from 'react';
import { usePathname, useSearchParams } from 'next/navigation';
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
  const pathname = usePathname();
  const { user, isLoading: authLoading, refreshUser } = useAuth();
  const { notify } = useToast();

  const clientId = searchParams.get('client_id') || '';
  const appname = searchParams.get('appname') || '';
  const orgSlug = searchParams.get('org') || '';
  const appId = searchParams.get('app_id') || '';
  const returnTo = searchParams.get('return_to');
  const switchAccount = searchParams.get('switch_account') === '1';
  const isAppServiceFlow = Boolean(clientId || appname || appId || pathname === '/sso/login');

  const [branding, setBranding] = useState<OrgBranding>(DEFAULT_BRANDING);
  const [loadingBranding, setLoadingBranding] = useState(true);
  const [checkingExistingSession, setCheckingExistingSession] = useState(false);

  const initialError = searchParams.get('error');
  const initialMfaToken = searchParams.get('mfa_token');

  const finishSignIn = useCallback(async () => {
    if (!isAppServiceFlow) {
      await refreshUser();
    }
    if (isSafeReturnTo(returnTo)) {
      window.location.href = returnTo;
      return;
    }
    const dashboardUrl = (
      process.env.NEXT_PUBLIC_DASHBOARD_URL || 'http://localhost:3002/apps'
    ).replace(/\/$/, '');
    window.location.href = dashboardUrl.endsWith('/apps') ? dashboardUrl : `${dashboardUrl}/apps`;
  }, [isAppServiceFlow, refreshUser, returnTo]);

  // Redirect already authenticated IdentityHub Dashboard users back to return_to / Dashboard
  useEffect(() => {
    if (isAppServiceFlow || switchAccount || initialMfaToken || initialError) return;
    if (!authLoading && user) {
      void finishSignIn();
    }
  }, [isAppServiceFlow, switchAccount, initialMfaToken, initialError, authLoading, user, finishSignIn]);

  // Redirect already authenticated AppServices users smoothly when return_to is present
  useEffect(() => {
    if (!isAppServiceFlow || switchAccount || initialMfaToken || initialError) return;
    if (!clientId && !appname && !appId && !orgSlug) return;
    if (!isSafeReturnTo(returnTo)) return;

    let cancelled = false;
    setCheckingExistingSession(true);
    api.appAuth
      .getMe({
        clientId: clientId || undefined,
        appname: appname || undefined,
        appId: appId || undefined,
        org: orgSlug || undefined,
      })
      .then((res) => {
        if (!cancelled && res?.user) {
          window.location.href = returnTo;
        }
      })
      .catch(() => {})
      .finally(() => {
        if (!cancelled) setCheckingExistingSession(false);
      });

    return () => {
      cancelled = true;
    };
  }, [isAppServiceFlow, switchAccount, initialMfaToken, initialError, clientId, appname, appId, orgSlug, returnTo]);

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

  const querySuffix = (() => {
    const q = new URLSearchParams();
    if (clientId) q.set('client_id', clientId);
    if (appname) q.set('appname', appname);
    if (appId) q.set('app_id', appId);
    if (orgSlug) q.set('org', orgSlug);
    if (returnTo) q.set('return_to', returnTo);
    const qs = q.toString();
    return qs ? `?${qs}` : '';
  })();

  const signupHref = `/signup${querySuffix}`;
  const forgotPasswordHref = `/forgot-password${querySuffix}`;

  if (
    loadingBranding ||
    checkingExistingSession ||
    (!isAppServiceFlow && !switchAccount && !initialMfaToken && !initialError && (authLoading || Boolean(user)))
  ) {
    return (
      <div className="min-h-screen application-grid-background flex items-center justify-center p-4">
        <div className="flex flex-col items-center gap-3">
          <Loader2 className="w-6 h-6 text-[#6C47FF] animate-spin" />
          <p className="text-xs text-[#71717A]">
            {!isAppServiceFlow && user
              ? 'Redirecting to your IdentityHub workspace...'
              : 'Loading workspace authentication...'}
          </p>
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
        forgotPasswordHref={forgotPasswordHref}
        clientId={clientId || undefined}
        appname={appname || undefined}
        initialError={initialError}
        initialMfaToken={initialMfaToken}
        callbacks={{
          onPasswordLogin: async (payload) => {
            const reqPayload = {
              identifier: payload.identifier,
              email: payload.identifier,
              password: payload.password,
              ...(payload.clientId ? { clientId: payload.clientId } : {}),
              ...(payload.appname ? { appname: payload.appname } : {}),
              ...(appId ? { appId } : {}),
              ...(orgSlug ? { org: orgSlug } : {}),
            };
            const res = isAppServiceFlow
              ? await api.appAuth.login(reqPayload)
              : await api.auth.login(reqPayload);
            return {
              requiresTotp: res.requiresTotp,
              mfaToken: res.mfaToken,
              requiresMfaSetup: res.requiresMfaSetup,
              totpSetup: res.totpSetup,
            };
          },
          onSendOtp: async (payload) => {
            const res = isAppServiceFlow
              ? await api.appAuth.sendOtp({
                  email: payload.email,
                  ...(payload.clientId ? { clientId: payload.clientId } : {}),
                  ...(appname ? { appname } : {}),
                  ...(appId ? { appId } : {}),
                  ...(orgSlug ? { org: orgSlug } : {}),
                })
              : await api.auth.sendOtp(payload.email, payload.clientId);
            notify(res.message || 'Verification code sent.', 'success');
            return res;
          },
          onVerifyOtp: async (payload) => {
            const res = isAppServiceFlow
              ? await api.appAuth.verifyOtp({
                  ...payload,
                  ...(appname ? { appname } : {}),
                  ...(appId ? { appId } : {}),
                  ...(orgSlug ? { org: orgSlug } : {}),
                })
              : await api.auth.verifyOtp(payload);
            return {
              requiresTotp: res.requiresTotp,
              mfaToken: res.mfaToken,
              requiresMfaSetup: res.requiresMfaSetup,
              totpSetup: res.totpSetup,
            };
          },
          onTotpLogin: async (payload) => {
            if (isAppServiceFlow) {
              await api.appAuth.verifyTotpLogin({
                identifier: payload.identifier,
                email: payload.identifier,
                code: payload.code,
                ...(payload.clientId ? { clientId: payload.clientId } : {}),
                ...(appname ? { appname } : {}),
                ...(appId ? { appId } : {}),
                ...(orgSlug ? { org: orgSlug } : {}),
              });
            } else {
              await api.auth.verifyTotpLogin({
                identifier: payload.identifier,
                email: payload.identifier,
                code: payload.code,
                ...(payload.clientId ? { clientId: payload.clientId } : {}),
              });
            }
          },
          onTotpChallenge: async (payload) => {
            if (isAppServiceFlow) {
              await api.appAuth.verifyTotpChallenge(payload);
            } else {
              await api.auth.verifyTotpChallenge(payload);
            }
          },
          onConfirmMfaSetup: async (payload) => {
            const res = isAppServiceFlow
              ? await api.appAuth.confirmSignupTotp(payload)
              : await api.auth.confirmSignupTotp(payload);
            return { recoveryCodes: res.recoveryCodes };
          },
          onGoogleLogin: () => {
            const q = new URLSearchParams();
            if (returnTo && isSafeReturnTo(returnTo)) q.set('return_to', returnTo);
            if (clientId) q.set('client_id', clientId);
            if (appname) q.set('appname', appname);
            if (appId) q.set('app_id', appId);
            if (orgSlug) q.set('org', orgSlug);
            if (isAppServiceFlow) {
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
