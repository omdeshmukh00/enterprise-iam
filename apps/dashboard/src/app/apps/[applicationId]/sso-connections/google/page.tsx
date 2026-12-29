'use client';

import React, { useCallback, useEffect, useState } from 'react';
import Link from 'next/link';
import {
  AlertTriangle,
  ArrowLeft,
  Check,
  Copy,
  ExternalLink,
  Eye,
  EyeOff,
  Globe,
  Info,
  KeyRound,
  Loader2,
  Plus,
  X,
} from 'lucide-react';
import type { SsoConnectionItem } from '@identityhub/shared-types';
import { GoogleLogoIcon, ToggleSwitch, useToast } from '@identityhub/ui';
import { useApplication } from '@/context/ApplicationContext';
import { dashboardApi } from '@/lib/api';

const DEFAULT_GOOGLE_SCOPES = [
  'openid',
  'https://www.googleapis.com/auth/userinfo.email',
  'https://www.googleapis.com/auth/userinfo.profile',
];

export default function GoogleSsoConnectionDetailPage() {
  const { applicationId, application, reload } = useApplication();
  const { notify } = useToast();

  const [conn, setConn] = useState<SsoConnectionItem | null>(null);
  const [authorizedRedirectUri, setAuthorizedRedirectUri] = useState(
    'http://localhost:5000/auth/google/callback'
  );
  const [loading, setLoading] = useState(true);
  const [saving, setSaving] = useState(false);

  // Editable form state
  const [enabled, setEnabled] = useState(true);
  const [useCustomCredentials, setUseCustomCredentials] = useState(false);
  const [customAppName, setCustomAppName] = useState('');
  const [customClientId, setCustomClientId] = useState('');
  const [customClientSecret, setCustomClientSecret] = useState('');
  const [showSecret, setShowSecret] = useState(false);
  const [allowedDomains, setAllowedDomains] = useState<string[]>([]);
  const [domainInput, setDomainInput] = useState('');
  const [scopes, setScopes] = useState<string[]>(DEFAULT_GOOGLE_SCOPES);
  const [scopeInput, setScopeInput] = useState('');
  const [alwaysSelectAccount, setAlwaysSelectAccount] = useState(false);
  const [copiedUri, setCopiedUri] = useState(false);

  const loadData = useCallback(async () => {
    setLoading(true);
    try {
      const res = await dashboardApi.applications.getSsoConnections(applicationId);
      const google = res.ssoConnections.find((c) => c.provider === 'google') || null;
      setAuthorizedRedirectUri(
        res.authorizedRedirectUri ||
          google?.authorizedRedirectUri ||
          'http://localhost:5000/auth/google/callback'
      );
      if (google) {
        setConn(google);
        setEnabled(google.enabled);
        setUseCustomCredentials(google.useCustomCredentials);
        setCustomAppName(google.customAppName || '');
        setCustomClientId(google.customClientId || '');
        setAllowedDomains(google.allowedDomains || []);
        setScopes(google.scopes?.length ? google.scopes : DEFAULT_GOOGLE_SCOPES);
        setAlwaysSelectAccount(google.alwaysSelectAccount);
      }
    } catch (err) {
      notify(err instanceof Error ? err.message : 'Unable to load Google SSO settings.', 'error');
    } finally {
      setLoading(false);
    }
  }, [applicationId, notify]);

  useEffect(() => {
    void loadData();
  }, [loadData]);

  const handleAddDomain = () => {
    const clean = domainInput.trim().toLowerCase().replace(/^@/, '');
    if (!clean) return;
    if (!/^[a-z0-9.-]+\.[a-z]{2,}$/.test(clean)) {
      notify('Enter a valid domain such as acme.com.', 'error');
      return;
    }
    if (allowedDomains.length >= 10) {
      notify('You can add up to 10 allowed email domains.', 'error');
      return;
    }
    if (!allowedDomains.includes(clean)) {
      setAllowedDomains((prev) => [...prev, clean]);
    }
    setDomainInput('');
  };

  const handleAddScope = () => {
    const clean = scopeInput.trim();
    if (!clean) return;
    if (!scopes.includes(clean)) {
      setScopes((prev) => [...prev, clean]);
    }
    setScopeInput('');
  };

  const handleCopyRedirectUri = async () => {
    await navigator.clipboard.writeText(authorizedRedirectUri);
    setCopiedUri(true);
    notify('Authorized Redirect URI copied.', 'success');
    setTimeout(() => setCopiedUri(false), 1800);
  };

  const persistConnection = async (nextEnabled: boolean) => {
    if (nextEnabled && useCustomCredentials && !customClientId.trim()) {
      notify('Enter your Google Client ID from console.google.com.', 'error');
      return;
    }
    if (
      nextEnabled &&
      useCustomCredentials &&
      !customClientSecret.trim() &&
      !conn?.hasCustomClientSecret
    ) {
      notify('Enter your Google Client Secret from console.google.com.', 'error');
      return;
    }

    setSaving(true);
    try {
      const res = await dashboardApi.applications.updateGoogleSso(applicationId, {
        enabled: nextEnabled,
        useCustomCredentials,
        customClientId: customClientId.trim() || null,
        customClientSecret: customClientSecret.trim() || null,
        customAppName: customAppName.trim() || null,
        allowedDomains,
        scopes,
        alwaysSelectAccount,
        linkEmailToExisting: true,
      });
      setConn(res.connection);
      setEnabled(res.connection.enabled);
      setCustomClientSecret('');
      notify(
        nextEnabled ? 'Google SSO configuration saved.' : 'Google SSO connection disabled.',
        'success'
      );
      await reload();
    } catch (err) {
      notify(err instanceof Error ? err.message : 'Unable to save Google SSO settings.', 'error');
    } finally {
      setSaving(false);
    }
  };

  if (!application || loading) {
    return (
      <div className="py-12 flex items-center justify-center">
        <Loader2 className="w-5 h-5 text-[#6C47FF] animate-spin" />
      </div>
    );
  }

  return (
    <div className="space-y-6 max-w-4xl">
      {/* Breadcrumb & Header */}
      <div className="flex flex-wrap items-center justify-between gap-4">
        <div className="space-y-1.5">
          <Link
            href={`/apps/${applicationId}/sso-connections`}
            className="inline-flex items-center gap-1.5 text-xs font-medium text-[#71717A] hover:text-[#18181B]"
          >
            <ArrowLeft className="w-3.5 h-3.5" />
            <span>Back to SSO connections</span>
          </Link>

          <div className="flex flex-wrap items-center gap-3">
            <div className="w-9 h-9 rounded-xl border border-[#E4E4E7] bg-white flex items-center justify-center shadow-2xs">
              <GoogleLogoIcon />
            </div>
            <div>
              <h1 className="text-xl font-semibold text-[#18181B]">Google</h1>
              <div className="flex flex-wrap items-center gap-1.5 mt-0.5">
                <span
                  className={`px-2 py-0.5 rounded-md text-[10px] font-semibold border ${
                    enabled
                      ? 'bg-emerald-50 text-[#16A34A] border-emerald-200'
                      : 'bg-[#F6F6F6] text-[#71717A] border-[#E4E4E7]'
                  }`}
                >
                  {enabled ? 'Used for sign-in' : 'Disabled'}
                </span>
                <span
                  className={`inline-flex items-center gap-1 px-2 py-0.5 rounded-md text-[10px] font-semibold border ${
                    useCustomCredentials
                      ? 'bg-[#6C47FF]/10 text-[#6C47FF] border-[#6C47FF]/25'
                      : 'bg-[#F6F6F6] text-[#71717A] border-[#E4E4E7]'
                  }`}
                >
                  {useCustomCredentials ? (
                    <KeyRound className="w-2.5 h-2.5" />
                  ) : (
                    <Globe className="w-2.5 h-2.5" />
                  )}
                  <span>{useCustomCredentials ? 'Custom credentials' : 'Shared credentials'}</span>
                </span>
              </div>
            </div>
          </div>
        </div>

        <button
          type="button"
          disabled={saving}
          onClick={() => void persistConnection(enabled)}
          className="px-4 py-2 rounded-lg bg-[#6C47FF] hover:bg-[#5935E8] text-white text-xs font-semibold inline-flex items-center gap-1.5 disabled:opacity-50"
        >
          {saving && <Loader2 className="w-3.5 h-3.5 animate-spin" />}
          <span>{saving ? 'Saving...' : 'Save changes'}</span>
        </button>
      </div>

      {!enabled && (
        <div className="bg-amber-50 border border-amber-200 rounded-[14px] px-4 py-3 flex flex-wrap items-center justify-between gap-3">
          <div className="flex items-center gap-2 text-xs text-amber-900">
            <Info className="w-4 h-4 shrink-0" />
            <span>
              Continue with Google is currently disabled for {application.name}. Enable it below to
              show Google login on your hosted sign-in cards.
            </span>
          </div>
          <button
            type="button"
            disabled={saving}
            onClick={() => void persistConnection(true)}
            className="px-3 py-1.5 rounded-lg bg-[#6C47FF] hover:bg-[#5935E8] text-white text-xs font-semibold"
          >
            Enable Google connection
          </button>
        </div>
      )}

      {/* Allowed Email Domains */}
      <div className="bg-white border border-[#E4E4E7] rounded-[14px] p-5 space-y-3 shadow-2xs">
        <div>
          <h2 className="text-sm font-semibold text-[#18181B]">Allowed email domains</h2>
          <p className="text-xs text-[#71717A] mt-0.5">
            Reject Google sign-in and sign-up unless the verified Google email belongs to one of these
            domains. Leave empty to allow any Google account.
          </p>
        </div>

        <div className="flex gap-2">
          <input
            type="text"
            value={domainInput}
            onChange={(e) => setDomainInput(e.target.value)}
            onKeyDown={(e) => {
              if (e.key === 'Enter') {
                e.preventDefault();
                handleAddDomain();
              }
            }}
            placeholder="acme.com"
            className="flex-1 px-3 py-2 rounded-lg border border-[#E4E4E7] text-xs bg-white focus:outline-none focus:ring-2 focus:ring-[#6C47FF]/25"
          />
          <button
            type="button"
            onClick={handleAddDomain}
            className="inline-flex items-center gap-1 px-3.5 py-2 rounded-lg border border-[#E4E4E7] bg-white hover:bg-[#EFEFEF] text-xs font-medium text-[#18181B]"
          >
            <Plus className="w-3.5 h-3.5" />
            <span>Add</span>
          </button>
        </div>

        {allowedDomains.length > 0 && (
          <div className="flex flex-wrap gap-1.5 pt-1">
            {allowedDomains.map((dom) => (
              <span
                key={dom}
                className="inline-flex items-center gap-1.5 px-2.5 py-1 rounded-lg bg-[#F6F6F6] border border-[#E4E4E7] text-xs font-mono text-[#18181B]"
              >
                <span>{dom}</span>
                <button
                  type="button"
                  onClick={() => setAllowedDomains((prev) => prev.filter((d) => d !== dom))}
                  aria-label={`Remove domain ${dom}`}
                  className="text-[#71717A] hover:text-[#DC2626]"
                >
                  <X className="w-3 h-3" />
                </button>
              </span>
            ))}
          </div>
        )}
      </div>

      {/* Use Custom Credentials Card */}
      <div className="bg-white border border-[#E4E4E7] rounded-[14px] p-5 space-y-5 shadow-2xs">
        <div className="flex items-start justify-between gap-4">
          <div className="space-y-1">
            <h2 className="text-sm font-semibold text-[#18181B]">Use custom credentials</h2>
            <p className="text-xs text-[#71717A]">
              Enable this to provide your own OAuth 2.0 Client ID and Client Secret from Google Cloud
              Console. When active, users clicking <strong>Continue with Google</strong> see the exact{' '}
              <strong>App Name</strong> you created in Google Cloud Console.
            </p>
          </div>
          <ToggleSwitch
            label=""
            checked={useCustomCredentials}
            onChange={(val) => setUseCustomCredentials(val)}
          />
        </div>

        {useCustomCredentials && (
          <div className="pt-4 border-t border-[#E4E4E7] space-y-5">
            {/* Console navigation + Setup Walkthrough */}
            <div className="rounded-xl border border-[#6C47FF]/25 bg-[#6C47FF]/[0.03] p-4 space-y-3">
              <div className="flex flex-wrap items-center justify-between gap-3">
                <div className="space-y-0.5">
                  <p className="text-xs font-semibold text-[#18181B]">
                    Steps to enable custom Google credentials
                  </p>
                  <p className="text-[11px] text-[#71717A]">
                    Configure your own OAuth app so Google displays your App Name during login.
                  </p>
                </div>
                <a
                  href="https://console.cloud.google.com/apis/credentials"
                  target="_blank"
                  rel="noopener noreferrer"
                  className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg bg-[#6C47FF] hover:bg-[#5935E8] text-white text-xs font-semibold shrink-0"
                >
                  <span>Open console.google.com</span>
                  <ExternalLink className="w-3.5 h-3.5" />
                </a>
              </div>

              <ol className="space-y-1.5 text-xs text-[#18181B] list-decimal list-inside">
                <li>
                  Open{' '}
                  <a
                    href="https://console.cloud.google.com/"
                    target="_blank"
                    rel="noopener noreferrer"
                    className="font-semibold text-[#6C47FF] hover:underline"
                  >
                    console.google.com
                  </a>{' '}
                  and select or create a Google Cloud project.
                </li>
                <li>
                  Go to <strong>APIs &amp; Services → OAuth consent screen</strong>, choose{' '}
                  <strong>External</strong>, and set your <strong>App name</strong> (for example,{' '}
                  <em>{application.name}</em>). Google displays that App name on its login prompt.
                </li>
                <li>
                  Go to <strong>Credentials → + Create Credentials → OAuth client ID</strong>, select{' '}
                  <strong>Web application</strong>, and paste the <strong>Authorized Redirect URI</strong>{' '}
                  below into <strong>Authorized redirect URIs</strong>.
                </li>
                <li>
                  Copy the generated <strong>Client ID</strong> and <strong>Client Secret</strong> into
                  the fields below and click <strong>Save changes</strong>.
                </li>
              </ol>
            </div>

            <div className="space-y-1.5">
              <label className="block text-xs font-medium text-[#18181B]">
                Google Console App Name{' '}
                <span className="text-[#71717A] font-normal">(reference label)</span>
              </label>
              <input
                type="text"
                value={customAppName}
                onChange={(e) => setCustomAppName(e.target.value)}
                placeholder={application.name}
                className="w-full px-3 py-2 rounded-lg border border-[#E4E4E7] text-xs bg-white focus:outline-none focus:ring-2 focus:ring-[#6C47FF]/25"
              />
            </div>

            {/* Client ID & Secret */}
            <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
              <div className="space-y-1.5">
                <label className="block text-xs font-medium text-[#18181B]">Client ID</label>
                <input
                  type="text"
                  value={customClientId}
                  onChange={(e) => setCustomClientId(e.target.value)}
                  placeholder="1234567890-xxxx.apps.googleusercontent.com"
                  className="w-full px-3 py-2 rounded-lg border border-[#E4E4E7] text-xs font-mono bg-white focus:outline-none focus:ring-2 focus:ring-[#6C47FF]/25"
                />
              </div>

              <div className="space-y-1.5">
                <div className="flex items-center justify-between gap-2">
                  <label className="block text-xs font-medium text-[#18181B]">Client Secret</label>
                  {conn?.hasCustomClientSecret && (
                    <span className="text-[10px] font-mono text-[#16A34A]">
                      Saved: {conn.customClientSecretMask || '••••••••'}
                    </span>
                  )}
                </div>
                <div className="relative">
                  <input
                    type={showSecret ? 'text' : 'password'}
                    value={customClientSecret}
                    onChange={(e) => setCustomClientSecret(e.target.value)}
                    placeholder={
                      conn?.hasCustomClientSecret
                        ? 'Leave blank to keep existing secret'
                        : 'GOCSPX-...'
                    }
                    className="w-full px-3 py-2 pr-9 rounded-lg border border-[#E4E4E7] text-xs font-mono bg-white focus:outline-none focus:ring-2 focus:ring-[#6C47FF]/25"
                  />
                  <button
                    type="button"
                    onClick={() => setShowSecret((p) => !p)}
                    aria-label="Toggle client secret visibility"
                    className="absolute right-2.5 top-1/2 -translate-y-1/2 text-[#71717A] hover:text-[#18181B]"
                  >
                    {showSecret ? <EyeOff className="w-3.5 h-3.5" /> : <Eye className="w-3.5 h-3.5" />}
                  </button>
                </div>
              </div>
            </div>

            {/* Authorized Redirect URI */}
            <div className="space-y-1.5">
              <label className="block text-xs font-medium text-[#18181B]">
                Authorized Redirect URI
              </label>
              <div className="flex items-center gap-2">
                <input
                  type="text"
                  readOnly
                  value={authorizedRedirectUri}
                  className="flex-1 px-3 py-2 rounded-lg border border-[#E4E4E7] bg-[#F6F6F6] text-xs font-mono text-[#18181B]"
                />
                <button
                  type="button"
                  onClick={handleCopyRedirectUri}
                  className="inline-flex items-center gap-1.5 px-3 py-2 rounded-lg border border-[#E4E4E7] bg-white hover:bg-[#EFEFEF] text-xs font-medium text-[#18181B]"
                >
                  {copiedUri ? (
                    <Check className="w-3.5 h-3.5 text-[#16A34A]" />
                  ) : (
                    <Copy className="w-3.5 h-3.5 text-[#71717A]" />
                  )}
                  <span>{copiedUri ? 'Copied' : 'Copy'}</span>
                </button>
              </div>
              <p className="text-[11px] text-[#71717A]">
                Copy this exact URL into Google Cloud Console under{' '}
                <strong>Authorized redirect URIs</strong>.
              </p>
            </div>

            {/* Scopes */}
            <div className="space-y-2">
              <label className="block text-xs font-medium text-[#18181B]">Scopes</label>
              <div className="flex gap-2">
                <input
                  type="text"
                  value={scopeInput}
                  onChange={(e) => setScopeInput(e.target.value)}
                  onKeyDown={(e) => {
                    if (e.key === 'Enter') {
                      e.preventDefault();
                      handleAddScope();
                    }
                  }}
                  placeholder="https://www.googleapis.com/auth/userinfo.email"
                  className="flex-1 px-3 py-2 rounded-lg border border-[#E4E4E7] text-xs font-mono bg-white"
                />
                <button
                  type="button"
                  onClick={handleAddScope}
                  className="px-3.5 py-2 rounded-lg border border-[#E4E4E7] bg-white hover:bg-[#EFEFEF] text-xs font-medium text-[#18181B]"
                >
                  Add
                </button>
              </div>

              <div className="flex flex-wrap gap-1.5 pt-0.5">
                {scopes.map((sc) => (
                  <span
                    key={sc}
                    className="inline-flex items-center gap-1.5 px-2.5 py-1 rounded-md bg-[#F6F6F6] border border-[#E4E4E7] text-[11px] font-mono text-[#18181B]"
                  >
                    <span>{sc}</span>
                    {scopes.length > 1 && (
                      <button
                        type="button"
                        onClick={() => setScopes((prev) => prev.filter((item) => item !== sc))}
                        aria-label={`Remove scope ${sc}`}
                        className="text-[#71717A] hover:text-[#DC2626]"
                      >
                        <X className="w-3 h-3" />
                      </button>
                    )}
                  </span>
                ))}
              </div>
            </div>

            {/* Account Selector Prompt */}
            <div className="pt-2 border-t border-[#E4E4E7]">
              <ToggleSwitch
                label="Always show account selector prompt"
                description="Allows users to choose which Google account to sign in with (prompt=select_account) every time."
                checked={alwaysSelectAccount}
                onChange={(val) => setAlwaysSelectAccount(val)}
              />
            </div>
          </div>
        )}
      </div>

      {/* Danger Zone */}
      {enabled && (
        <div className="bg-white border border-red-200 rounded-[14px] p-5 space-y-3 shadow-2xs">
          <div className="flex items-center gap-2 text-[#DC2626]">
            <AlertTriangle className="w-4 h-4" />
            <h2 className="text-sm font-semibold">Danger zone</h2>
          </div>
          <div className="flex flex-wrap items-center justify-between gap-4">
            <div>
              <p className="text-xs font-medium text-[#18181B]">Disable connection</p>
              <p className="text-xs text-[#71717A]">
                Disabling this connection turns off Google sign-in in your application. You can
                re-enable it anytime without losing saved settings.
              </p>
            </div>
            <button
              type="button"
              disabled={saving}
              onClick={() => void persistConnection(false)}
              className="px-3.5 py-2 rounded-lg border border-red-200 bg-red-50 hover:bg-red-100 text-xs font-semibold text-[#DC2626] disabled:opacity-50"
            >
              Disable connection
            </button>
          </div>
        </div>
      )}
    </div>
  );
}
