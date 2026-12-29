'use client';

import React, { useEffect, useMemo, useState } from 'react';
import Link from 'next/link';
import { AlertCircle, ArrowUpRight, KeyRound, Loader2, Mail, Smartphone, User } from 'lucide-react';
import type { AuthenticationConfiguration } from '@identityhub/shared-types';
import { GoogleLogoIcon, HostedAuthCard, ToggleSwitch, useToast } from '@identityhub/ui';
import { useApplication } from '@/context/ApplicationContext';
import { dashboardApi } from '@/lib/api';

export default function ApplicationAuthenticationPage() {
  const { applicationId, application, reload } = useApplication();
  const { notify } = useToast();

  const [config, setConfig] = useState<AuthenticationConfiguration | null>(null);
  const [saving, setSaving] = useState(false);

  useEffect(() => {
    if (application) {
      setConfig(application.authConfig);
    }
  }, [application]);

  const validationError = useMemo(() => {
    if (!config) return null;
    const { identifiers, methods, mfa } = config;
    const anyIdentifier = identifiers.email || identifiers.username;
    const anyMethod =
      methods.password || methods.emailOtp || methods.authenticator || methods.google;

    if (!anyMethod) return 'At least one authentication method must remain enabled.';
    if (methods.password && !anyIdentifier) {
      return 'Password authentication requires Email address or Username identifier.';
    }
    if (methods.emailOtp && !identifiers.email) {
      return 'Email OTP requires Email address identifier to be enabled.';
    }
    if (mfa.required && !mfa.enabled) {
      return 'MFA must be enabled before marking it required.';
    }
    if (mfa.required && !methods.authenticator) {
      return 'Required MFA needs Authenticator (TOTP) enabled.';
    }
    return null;
  }, [config]);

  if (!application || !config) return null;

  const handleSave = async () => {
    if (validationError) {
      notify(validationError, 'error');
      return;
    }
    setSaving(true);
    try {
      await dashboardApi.applications.updateAuthConfig(applicationId, config);
      notify('Authentication configuration saved.', 'success');
      await reload();
    } catch (err) {
      notify(err instanceof Error ? err.message : 'Unable to save auth settings.', 'error');
    } finally {
      setSaving(false);
    }
  };

  return (
    <div className="space-y-6">
      <div className="flex flex-wrap items-center justify-between gap-4">
        <div>
          <h1 className="text-xl font-semibold text-[#18181B]">Authentication</h1>
          <p className="text-xs text-[#71717A] mt-0.5">
            Configure per-application sign-in identifiers, methods, and MFA enforcement.
          </p>
        </div>
        <button
          type="button"
          disabled={saving || Boolean(validationError)}
          onClick={handleSave}
          className="px-4 py-2 rounded-lg bg-[#6C47FF] hover:bg-[#5935E8] text-white text-xs font-semibold inline-flex items-center gap-1.5 disabled:opacity-50"
        >
          {saving && <Loader2 className="w-3.5 h-3.5 animate-spin" />}
          <span>{saving ? 'Saving...' : 'Save changes'}</span>
        </button>
      </div>

      <div className="grid grid-cols-1 lg:grid-cols-2 gap-6 items-start">
        <div className="bg-white border border-[#E4E4E7] rounded-[14px] p-5 space-y-5 shadow-2xs">
          <div className="space-y-2.5">
            <p className="text-[11px] font-medium uppercase tracking-wider text-[#71717A]">
              Sign-in identifiers
            </p>
            <div className="divide-y divide-[#E4E4E7] border border-[#E4E4E7] rounded-xl">
              <div className="px-4 py-3">
                <ToggleSwitch
                  label="Email address"
                  checked={config.identifiers.email}
                  icon={<Mail className="w-3.5 h-3.5" />}
                  onChange={(val) =>
                    setConfig((c) => (c ? { ...c, identifiers: { ...c.identifiers, email: val } } : c))
                  }
                />
              </div>
              <div className="px-4 py-3">
                <ToggleSwitch
                  label="Username"
                  checked={config.identifiers.username}
                  icon={<User className="w-3.5 h-3.5" />}
                  onChange={(val) =>
                    setConfig((c) =>
                      c ? { ...c, identifiers: { ...c.identifiers, username: val } } : c
                    )
                  }
                />
              </div>
            </div>
          </div>

          <div className="space-y-2.5">
            <p className="text-[11px] font-medium uppercase tracking-wider text-[#71717A]">
              Authentication methods
            </p>
            <div className="divide-y divide-[#E4E4E7] border border-[#E4E4E7] rounded-xl">
              <div className="px-4 py-3">
                <ToggleSwitch
                  label="Password"
                  checked={config.methods.password}
                  icon={<KeyRound className="w-3.5 h-3.5" />}
                  onChange={(val) =>
                    setConfig((c) => (c ? { ...c, methods: { ...c.methods, password: val } } : c))
                  }
                />
              </div>
              <div className="px-4 py-3">
                <ToggleSwitch
                  label="Email OTP"
                  checked={config.methods.emailOtp}
                  icon={<Mail className="w-3.5 h-3.5" />}
                  onChange={(val) =>
                    setConfig((c) => (c ? { ...c, methods: { ...c.methods, emailOtp: val } } : c))
                  }
                />
              </div>
              <div className="px-4 py-3">
                <ToggleSwitch
                  label="Authenticator application (TOTP)"
                  checked={config.methods.authenticator}
                  icon={<Smartphone className="w-3.5 h-3.5" />}
                  onChange={(val) =>
                    setConfig((c) =>
                      c
                        ? {
                            ...c,
                            methods: { ...c.methods, authenticator: val },
                            mfa: { ...c.mfa, enabled: val ? true : c.mfa.enabled },
                          }
                        : c
                    )
                  }
                />
              </div>
              <div className="px-4 py-3 space-y-2">
                <ToggleSwitch
                  label="Continue with Google"
                  checked={config.methods.google}
                  icon={<GoogleLogoIcon />}
                  onChange={(val) =>
                    setConfig((c) => (c ? { ...c, methods: { ...c.methods, google: val } } : c))
                  }
                />
                {config.methods.google && (
                  <div className="flex flex-wrap items-center justify-between gap-2 pl-6 pt-1 text-[11px]">
                    <span className="text-[#71717A]">
                      {application.ssoConnections?.find((s) => s.provider === 'google')?.useCustomCredentials
                        ? 'Using custom Google Cloud Console credentials'
                        : 'Using shared IdentityHub credentials'}
                    </span>
                    <Link
                      href={`/apps/${applicationId}/sso-connections/google`}
                      className="inline-flex items-center gap-1 font-medium text-[#6C47FF] hover:underline"
                    >
                      <span>Configure SSO connection &amp; custom credentials</span>
                      <ArrowUpRight className="w-3 h-3" />
                    </Link>
                  </div>
                )}
              </div>
            </div>
          </div>

          <div className="space-y-2.5">
            <p className="text-[11px] font-medium uppercase tracking-wider text-[#71717A]">
              MFA Policy
            </p>
            <div className="divide-y divide-[#E4E4E7] border border-[#E4E4E7] rounded-xl">
              <div className="px-4 py-3">
                <ToggleSwitch
                  label="Allow MFA enrollment"
                  checked={config.mfa.enabled}
                  onChange={(val) =>
                    setConfig((c) =>
                      c
                        ? { ...c, mfa: { enabled: val, required: val ? c.mfa.required : false } }
                        : c
                    )
                  }
                />
              </div>
              <div className="px-4 py-3">
                <ToggleSwitch
                  label="Require MFA for all sign-ins"
                  checked={config.mfa.required}
                  onChange={(val) =>
                    setConfig((c) =>
                      c
                        ? {
                            ...c,
                            methods: val ? { ...c.methods, authenticator: true } : c.methods,
                            mfa: { enabled: val ? true : c.mfa.enabled, required: val },
                          }
                        : c
                    )
                  }
                />
              </div>
            </div>
          </div>

          {validationError && (
            <div className="p-3 rounded-xl border border-red-200 bg-red-50 flex items-start gap-2 text-xs text-[#DC2626]">
              <AlertCircle className="w-4 h-4 shrink-0 mt-0.5" />
              <span>{validationError}</span>
            </div>
          )}
        </div>

        <div className="application-grid-background border border-[#E4E4E7] rounded-[14px] p-6 sm:p-8 flex items-center justify-center">
          <HostedAuthCard
            isPreview
            appName={application.branding.appName || application.name}
            logoUrl={application.branding.logoUrl}
            primaryColor={application.branding.primaryColor}
            buttonColor={application.branding.buttonColor}
            borderRadius={application.branding.borderRadius}
            title={application.branding.cardTitle}
            subtitle={application.branding.cardSubtitle}
            allowSignup={application.branding.allowSignup}
            allowForgotPassword={application.branding.allowForgotPassword}
            authConfig={config}
          />
        </div>
      </div>
    </div>
  );
}
