'use client';

import React, { useEffect, useMemo, useState } from 'react';
import Link from 'next/link';
import { useRouter } from 'next/navigation';
import {
  AlertCircle,
  ArrowLeft,
  Building2,
  CheckCircle2,
  Fingerprint,
  KeyRound,
  Loader2,
  Mail,
  Settings2,
  Smartphone,
  User,
} from 'lucide-react';
import type { ApplicationType, AuthenticationConfiguration } from '@identityhub/shared-types';
import {
  GoogleLogoIcon,
  HostedAuthCard,
  OrganizationSetupPreviewCard,
  ToggleSwitch,
  useToast,
} from '@identityhub/ui';
import { useAuth } from '@/context/AuthContext';
import { dashboardApi } from '@/lib/api';
import {
  setOneTimeClientSecret,
  setOneTimeCreatedSecret,
} from '@/lib/ephemeralSecretStore';

const WEB_URL = (process.env.NEXT_PUBLIC_WEB_URL || 'http://localhost:3001').replace(/\/$/, '');

function slugify(input: string): string {
  return input
    .toLowerCase()
    .trim()
    .replace(/[^a-z0-9]+/g, '-')
    .replace(/^-+|-+$/g, '');
}

const DEFAULT_AUTH_CONFIG: AuthenticationConfiguration = {
  identifiers: {
    email: true,
    username: false,
  },
  methods: {
    password: true,
    emailOtp: true,
    authenticator: false,
    google: true,
  },
  mfa: {
    enabled: false,
    required: false,
  },
};

export default function NewApplicationOnboardingPage() {
  const router = useRouter();
  const { user, isLoading: authLoading } = useAuth();
  const { notify } = useToast();

  const [step, setStep] = useState<1 | 2 | 3>(1);
  const [applicationType, setApplicationType] = useState<ApplicationType>('CONSUMER');
  const [appName, setAppName] = useState('My Application');
  const [authConfig, setAuthConfig] = useState<AuthenticationConfiguration>(DEFAULT_AUTH_CONFIG);

  // Step 3 (B2B Organization setup)
  const [orgName, setOrgName] = useState('My Organization');
  const [orgSlug, setOrgSlug] = useState('my-organization');
  const [orgSlugEdited, setOrgSlugEdited] = useState(false);
  const [orgNameEdited, setOrgNameEdited] = useState(false);
  const [orgLogoUrl, setOrgLogoUrl] = useState<string | null>(null);
  const [primaryServiceName, setPrimaryServiceName] = useState('Employee Portal');
  const [primaryServiceKey, setPrimaryServiceKey] = useState('main');

  const [isSubmitting, setIsSubmitting] = useState(false);

  useEffect(() => {
    if (!authLoading && !user) {
      const target =
        typeof window !== 'undefined' ? window.location.href : 'http://localhost:3002/apps/new';
      window.location.href = `${WEB_URL}/login?return_to=${encodeURIComponent(target)}`;
    }
  }, [authLoading, user]);

  // Keep orgName synced cleanly until user edits it explicitly
  const handleAppNameChange = (val: string) => {
    setAppName(val);
    if (!orgNameEdited && val.trim()) {
      setOrgName(val);
      if (!orgSlugEdited) {
        setOrgSlug(slugify(val) || 'my-organization');
      }
      setPrimaryServiceName(`${val.trim()} Portal`);
    }
  };

  const handleOrgNameChange = (val: string) => {
    setOrgNameEdited(true);
    setOrgName(val);
    if (!orgSlugEdited) {
      setOrgSlug(slugify(val));
    }
  };

  const validationError = useMemo(() => {
    const { identifiers, methods, mfa } = authConfig;
    const anyIdentifier = identifiers.email || identifiers.username;
    const anyMethod =
      methods.password || methods.emailOtp || methods.authenticator || methods.google;

    if (!anyMethod) return 'At least one authentication method must remain enabled.';
    if (methods.password && !anyIdentifier) {
      return 'Password authentication requires Email address or Username identifier.';
    }
    if (methods.emailOtp && !identifiers.email) {
      return 'Email OTP requires Email address to be enabled.';
    }
    if (mfa.required && !mfa.enabled) {
      return 'MFA must be enabled before enforcing it as required.';
    }
    if (mfa.required && !methods.authenticator) {
      return 'Required MFA needs Authenticator (TOTP) enabled so users can enroll.';
    }
    return null;
  }, [authConfig]);

  const totalSteps = applicationType === 'B2B' ? 3 : 2;

  const handleCreate = async () => {
    if (appName.trim().length < 2) {
      notify('Application name must be at least 2 characters.', 'error');
      setStep(1);
      return;
    }
    if (validationError) {
      notify(validationError, 'error');
      setStep(2);
      return;
    }

    setIsSubmitting(true);
    try {
      const res = await dashboardApi.applications.create({
        name: appName.trim(),
        applicationType,
        authConfig,
        ...(applicationType === 'B2B'
          ? {
              organization: {
                name: orgName.trim() || appName.trim(),
                slug: slugify(orgSlug) || slugify(orgName) || undefined,
                logoUrl: orgLogoUrl,
                primaryServiceName: primaryServiceName.trim() || `${appName.trim()} Portal`,
                primaryServiceKey: primaryServiceKey.trim().toLowerCase() || 'main',
              },
            }
          : {}),
      });

      // Store one-time raw secrets strictly in ephemeral memory for Overview & Services tabs
      if (res.iamSecretKey) {
        setOneTimeCreatedSecret(res.application.id, {
          iamSecretKey: res.iamSecretKey,
          iamIdentityUrl: res.iamIdentityUrl,
        });
      }
      for (const [clientId, secret] of Object.entries(res.initialSecrets || {})) {
        if (secret) {
          setOneTimeClientSecret(clientId, secret);
        }
      }

      notify(`Created ${res.application.name}.`, 'success');
      router.push(`/apps/${res.application.id}/overview`);
    } catch (err) {
      notify(err instanceof Error ? err.message : 'Unable to create application.', 'error');
    } finally {
      setIsSubmitting(false);
    }
  };

  if (authLoading || !user) {
    return (
      <div className="min-h-screen bg-[#F6F6F6] flex items-center justify-center">
        <Loader2 className="w-6 h-6 text-[#6C47FF] animate-spin" />
      </div>
    );
  }

  return (
    <div className="min-h-screen bg-[#F6F6F6] text-[#18181B] flex flex-col">
      {/* Top Progress Bar */}
      <header className="h-14 border-b border-[#E4E4E7] bg-white px-6 flex items-center justify-center relative">
        <Link
          href="/apps"
          className="absolute left-6 inline-flex items-center gap-1.5 text-xs font-medium text-[#71717A] hover:text-[#18181B]"
        >
          <ArrowLeft className="w-3.5 h-3.5" />
          <span>Back to Applications</span>
        </Link>

        <div className="flex items-center gap-2">
          {Array.from({ length: totalSteps }).map((_, idx) => {
            const barStep = idx + 1;
            const active = barStep <= step;
            return (
              <div
                key={barStep}
                className={`h-1 w-14 rounded-full transition-colors duration-200 ${
                  active ? 'bg-[#6C47FF]' : 'bg-[#E4E4E7]'
                }`}
              />
            );
          })}
        </div>
      </header>

      {/* Two-Column 50/50 Split */}
      <div className="flex-1 grid grid-cols-1 lg:grid-cols-2">
        {/* Left Column — Configuration */}
        <div className="bg-white border-r border-[#E4E4E7] p-6 sm:p-12 flex items-center justify-center">
          <div className="w-full max-w-[460px] space-y-6">
            {step === 1 && (
              <>
                <div className="space-y-4">
                  <div className="flex items-start gap-3">
                    <span className="w-6 h-6 rounded-full border border-[#E4E4E7] bg-[#F6F6F6] text-[11px] font-semibold text-[#18181B] flex items-center justify-center shrink-0 mt-0.5">
                      1
                    </span>
                    <div>
                      <h1 className="text-base font-semibold text-[#18181B]">
                        What type of application are you building?
                      </h1>
                      <p className="text-xs text-[#71717A] mt-0.5">
                        Select the type that best fits your use case:
                      </p>
                    </div>
                  </div>

                  <div className="pl-9 space-y-3">
                    <button
                      type="button"
                      onClick={() => setApplicationType('CONSUMER')}
                      className={`w-full text-left p-4 rounded-xl border transition-all duration-150 flex items-start gap-3 ${
                        applicationType === 'CONSUMER'
                          ? 'border-[#6C47FF] bg-[#6C47FF]/[0.04] ring-1 ring-[#6C47FF]/20'
                          : 'border-[#E4E4E7] bg-white hover:border-[#D4D4D8]'
                      }`}
                    >
                      <Fingerprint
                        className={`w-4 h-4 mt-0.5 shrink-0 ${
                          applicationType === 'CONSUMER' ? 'text-[#6C47FF]' : 'text-[#71717A]'
                        }`}
                      />
                      <div>
                        <p className="text-xs font-semibold text-[#18181B]">Consumer</p>
                        <p className="text-xs text-[#71717A] mt-1 leading-relaxed">
                          Each user signs in to their own personal account. Organizations can be
                          enabled later.
                        </p>
                      </div>
                    </button>

                    <button
                      type="button"
                      onClick={() => setApplicationType('B2B')}
                      className={`w-full text-left p-4 rounded-xl border transition-all duration-150 flex items-start gap-3 ${
                        applicationType === 'B2B'
                          ? 'border-[#6C47FF] bg-[#6C47FF]/[0.04] ring-1 ring-[#6C47FF]/20'
                          : 'border-[#E4E4E7] bg-white hover:border-[#D4D4D8]'
                      }`}
                    >
                      <Building2
                        className={`w-4 h-4 mt-0.5 shrink-0 ${
                          applicationType === 'B2B' ? 'text-[#6C47FF]' : 'text-[#71717A]'
                        }`}
                      />
                      <div>
                        <p className="text-xs font-semibold text-[#18181B]">B2B</p>
                        <p className="text-xs text-[#71717A] mt-1 leading-relaxed">
                          People collaborate inside shared workspaces. Organizations and
                          multi-tenancy are enabled automatically.
                        </p>
                      </div>
                    </button>
                  </div>
                </div>

                <div className="space-y-3">
                  <div className="flex items-start gap-3">
                    <span className="w-6 h-6 rounded-full border border-[#E4E4E7] bg-[#F6F6F6] text-[11px] font-semibold text-[#18181B] flex items-center justify-center shrink-0 mt-0.5">
                      2
                    </span>
                    <div>
                      <h2 className="text-base font-semibold text-[#18181B]">Application name</h2>
                      <p className="text-xs text-[#71717A] mt-0.5">
                        We generated one for you. Change it anytime.
                      </p>
                    </div>
                  </div>

                  <div className="pl-9 space-y-4">
                    <input
                      type="text"
                      value={appName}
                      onChange={(e) => handleAppNameChange(e.target.value)}
                      placeholder="My Application"
                      className="w-full px-3.5 py-2.5 text-sm rounded-lg border border-[#E4E4E7] bg-white text-[#18181B] focus:outline-none focus:ring-2 focus:ring-[#6C47FF]/20 focus:border-[#6C47FF]"
                    />

                    <div className="flex items-center gap-3">
                      <Link
                        href="/apps"
                        className="px-4 py-2.5 rounded-lg border border-[#E4E4E7] bg-white hover:bg-[#EFEFEF] text-xs font-medium text-[#18181B]"
                      >
                        Back
                      </Link>
                      <button
                        type="button"
                        onClick={() => {
                          if (appName.trim().length < 2) {
                            notify('Application name must be at least 2 characters.', 'error');
                            return;
                          }
                          setStep(2);
                        }}
                        className="flex-1 py-2.5 px-4 rounded-lg bg-[#6C47FF] hover:bg-[#5935E8] text-white text-xs font-semibold transition-colors"
                      >
                        Next
                      </button>
                    </div>
                  </div>
                </div>
              </>
            )}

            {step === 2 && (
              <div className="space-y-4">
                <div className="bg-white border border-[#E4E4E7] rounded-2xl overflow-hidden shadow-2xs">
                  <div className="px-5 py-4 border-b border-[#E4E4E7] bg-[#FAFAFA] flex items-center gap-2">
                    <Settings2 className="w-4 h-4 text-[#6C47FF]" />
                    <h2 className="text-sm font-semibold text-[#18181B]">Customize options</h2>
                  </div>

                  <div className="p-5 space-y-5">
                    <div>
                      <p className="text-xs font-semibold text-[#18181B]">Sign-in options</p>
                      <p className="text-[11px] text-[#71717A]">
                        You can change these anytime in the dashboard.
                      </p>
                    </div>

                    {/* Identifiers */}
                    <div className="space-y-2.5">
                      <p className="text-[11px] font-medium uppercase tracking-wider text-[#71717A]">
                        Sign-in identifiers
                      </p>
                      <div className="divide-y divide-[#E4E4E7] border border-[#E4E4E7] rounded-xl bg-white">
                        <div className="px-3.5 py-2.5">
                          <ToggleSwitch
                            label="Email address"
                            checked={authConfig.identifiers.email}
                            icon={<Mail className="w-3.5 h-3.5" />}
                            onChange={(val) =>
                              setAuthConfig((c) => ({
                                ...c,
                                identifiers: { ...c.identifiers, email: val },
                              }))
                            }
                          />
                        </div>
                        <div className="px-3.5 py-2.5">
                          <ToggleSwitch
                            label="Username"
                            checked={authConfig.identifiers.username}
                            icon={<User className="w-3.5 h-3.5" />}
                            onChange={(val) =>
                              setAuthConfig((c) => ({
                                ...c,
                                identifiers: { ...c.identifiers, username: val },
                              }))
                            }
                          />
                        </div>
                      </div>
                    </div>

                    {/* Methods */}
                    <div className="space-y-2.5">
                      <p className="text-[11px] font-medium uppercase tracking-wider text-[#71717A]">
                        Authentication methods
                      </p>
                      <div className="divide-y divide-[#E4E4E7] border border-[#E4E4E7] rounded-xl bg-white">
                        <div className="px-3.5 py-2.5">
                          <ToggleSwitch
                            label="Password"
                            checked={authConfig.methods.password}
                            icon={<KeyRound className="w-3.5 h-3.5" />}
                            onChange={(val) =>
                              setAuthConfig((c) => ({
                                ...c,
                                methods: { ...c.methods, password: val },
                              }))
                            }
                          />
                        </div>
                        <div className="px-3.5 py-2.5">
                          <ToggleSwitch
                            label="Email OTP"
                            checked={authConfig.methods.emailOtp}
                            icon={<Mail className="w-3.5 h-3.5" />}
                            onChange={(val) =>
                              setAuthConfig((c) => ({
                                ...c,
                                methods: { ...c.methods, emailOtp: val },
                              }))
                            }
                          />
                        </div>
                        <div className="px-3.5 py-2.5">
                          <ToggleSwitch
                            label="Authenticator application (TOTP)"
                            checked={authConfig.methods.authenticator}
                            icon={<Smartphone className="w-3.5 h-3.5" />}
                            onChange={(val) =>
                              setAuthConfig((c) => ({
                                ...c,
                                methods: { ...c.methods, authenticator: val },
                                mfa: { ...c.mfa, enabled: val ? true : c.mfa.enabled },
                              }))
                            }
                          />
                        </div>
                        <div className="px-3.5 py-2.5">
                          <ToggleSwitch
                            label="Continue with Google"
                            checked={authConfig.methods.google}
                            icon={<GoogleLogoIcon />}
                            onChange={(val) =>
                              setAuthConfig((c) => ({
                                ...c,
                                methods: { ...c.methods, google: val },
                              }))
                            }
                          />
                        </div>
                      </div>
                    </div>

                    {/* MFA Enforcement */}
                    <div className="divide-y divide-[#E4E4E7] border border-[#E4E4E7] rounded-xl bg-white">
                      <div className="px-3.5 py-2.5">
                        <ToggleSwitch
                          label="Require Authenticator MFA"
                          description="Enforce 2FA server-side on all sign-ins (including Google)."
                          checked={authConfig.mfa.required}
                          onChange={(val) =>
                            setAuthConfig((c) => ({
                              ...c,
                              methods: val ? { ...c.methods, authenticator: true } : c.methods,
                              mfa: { enabled: val ? true : c.mfa.enabled, required: val },
                            }))
                          }
                        />
                      </div>
                    </div>

                    {validationError && (
                      <div className="p-3 rounded-xl border border-red-200 bg-red-50 flex items-start gap-2 text-xs text-[#DC2626]">
                        <AlertCircle className="w-4 h-4 shrink-0 mt-0.5" />
                        <span>{validationError}</span>
                      </div>
                    )}
                  </div>
                </div>

                <div className="flex items-center gap-3">
                  <button
                    type="button"
                    onClick={() => setStep(1)}
                    className="flex-1 py-2.5 px-4 rounded-lg border border-[#E4E4E7] bg-white hover:bg-[#EFEFEF] text-xs font-medium text-[#18181B]"
                  >
                    Back
                  </button>
                  {applicationType === 'B2B' ? (
                    <button
                      type="button"
                      disabled={Boolean(validationError)}
                      onClick={() => setStep(3)}
                      className="flex-1 py-2.5 px-4 rounded-lg bg-[#6C47FF] hover:bg-[#5935E8] text-white text-xs font-semibold disabled:opacity-50"
                    >
                      Next
                    </button>
                  ) : (
                    <button
                      type="button"
                      disabled={isSubmitting || Boolean(validationError)}
                      onClick={handleCreate}
                      className="flex-1 py-2.5 px-4 rounded-lg bg-[#6C47FF] hover:bg-[#5935E8] text-white text-xs font-semibold inline-flex items-center justify-center gap-1.5 disabled:opacity-50"
                    >
                      {isSubmitting && <Loader2 className="w-3.5 h-3.5 animate-spin" />}
                      <span>{isSubmitting ? 'Creating...' : 'Create application'}</span>
                    </button>
                  )}
                </div>
              </div>
            )}

            {step === 3 && applicationType === 'B2B' && (
              <div className="space-y-5">
                <div>
                  <h1 className="text-base font-semibold text-[#18181B]">
                    Organizations are enabled
                  </h1>
                  <p className="text-xs text-[#71717A] mt-1">
                    You&apos;re building for teams, so your application includes multi-tenancy:
                  </p>
                </div>

                <div className="bg-white border border-[#E4E4E7] rounded-2xl overflow-hidden shadow-2xs">
                  <div className="px-5 py-3.5 border-b border-[#E4E4E7] bg-[#FAFAFA] flex items-center gap-2">
                    <Building2 className="w-4 h-4 text-[#6C47FF]" />
                    <span className="text-xs font-semibold text-[#18181B]">B2B</span>
                  </div>

                  <div className="p-5 space-y-5">
                    <ToggleSwitch
                      label="Organizations (Multi-tenancy)"
                      description="Included because you're building for teams. Roles, permissions, and invitations are ready to go."
                      checked
                      disabled
                      onChange={() => {}}
                    />

                    <div className="space-y-2 text-xs text-[#71717A]">
                      {[
                        'Shared workspaces & isolated tenants',
                        'Organization membership & employee invitations',
                        'Role management & multiple connected services',
                        'Organization-specific auth & white-label branding',
                      ].map((item) => (
                        <div key={item} className="flex items-center gap-2">
                          <CheckCircle2 className="w-3.5 h-3.5 text-[#16A34A] shrink-0" />
                          <span>{item}</span>
                        </div>
                      ))}
                    </div>

                    <div className="pt-3 border-t border-[#E4E4E7] grid grid-cols-1 sm:grid-cols-2 gap-3">
                      <div className="space-y-1">
                        <label className="text-[11px] font-medium text-[#18181B]">
                          Organization slug
                        </label>
                        <input
                          type="text"
                          value={orgSlug}
                          onChange={(e) => {
                            setOrgSlugEdited(true);
                            setOrgSlug(slugify(e.target.value));
                          }}
                          placeholder="neon"
                          className="w-full px-3 py-1.5 rounded-lg border border-[#E4E4E7] text-xs font-mono"
                        />
                      </div>
                      <div className="space-y-1">
                        <label className="text-[11px] font-medium text-[#18181B]">
                          Main service key
                        </label>
                        <input
                          type="text"
                          value={primaryServiceKey}
                          onChange={(e) =>
                            setPrimaryServiceKey(
                              e.target.value.toLowerCase().replace(/[^a-z0-9_-]/g, '')
                            )
                          }
                          placeholder="main"
                          className="w-full px-3 py-1.5 rounded-lg border border-[#E4E4E7] text-xs font-mono"
                        />
                      </div>
                      <div className="sm:col-span-2 space-y-1">
                        <label className="text-[11px] font-medium text-[#18181B]">
                          Main portal name
                        </label>
                        <input
                          type="text"
                          value={primaryServiceName}
                          onChange={(e) => setPrimaryServiceName(e.target.value)}
                          placeholder="Neon Employee"
                          className="w-full px-3 py-1.5 rounded-lg border border-[#E4E4E7] text-xs"
                        />
                      </div>
                    </div>
                  </div>
                </div>

                <div className="flex items-center gap-3">
                  <button
                    type="button"
                    onClick={() => setStep(2)}
                    className="flex-1 py-2.5 px-4 rounded-lg border border-[#E4E4E7] bg-white hover:bg-[#EFEFEF] text-xs font-medium text-[#18181B]"
                  >
                    Back
                  </button>
                  <button
                    type="button"
                    disabled={isSubmitting}
                    onClick={handleCreate}
                    className="flex-1 py-2.5 px-4 rounded-lg bg-[#6C47FF] hover:bg-[#5935E8] text-white text-xs font-semibold inline-flex items-center justify-center gap-1.5 disabled:opacity-60"
                  >
                    {isSubmitting && <Loader2 className="w-3.5 h-3.5 animate-spin" />}
                    <span>{isSubmitting ? 'Creating...' : 'Create application'}</span>
                  </button>
                </div>
              </div>
            )}
          </div>
        </div>

        {/* Right Column — Dotted Grid Preview */}
        <div className="application-grid-background p-6 sm:p-12 flex items-center justify-center border-t lg:border-t-0 border-[#E4E4E7]">
          {step === 3 && applicationType === 'B2B' ? (
            <OrganizationSetupPreviewCard
              orgName={orgName}
              orgSlug={orgSlug}
              logoUrl={orgLogoUrl}
              signedInEmail={user.email}
              onOrgNameChange={handleOrgNameChange}
              onLogoUpload={(dataUrl) => setOrgLogoUrl(dataUrl)}
            />
          ) : (
            <HostedAuthCard
              isPreview
              appName={appName.trim() || 'My Application'}
              title={`Sign in to ${appName.trim() || 'My Application'}`}
              subtitle="Welcome back! Please sign in to continue."
              authConfig={authConfig}
            />
          )}
        </div>
      </div>
    </div>
  );
}
