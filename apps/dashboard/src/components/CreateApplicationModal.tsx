'use client';

import React, { useState } from 'react';
import {
  AlertCircle,
  Building2,
  Check,
  CheckCircle2,
  Code2,
  Copy,
  KeyRound,
  Loader2,
  Plus,
  Trash2,
  X,
} from 'lucide-react';
import { dashboardApi } from '@/lib/api';

interface CreateApplicationModalProps {
  isOpen: boolean;
  oidcDiscoveryUrl: string;
  onClose: () => void;
  onCreated: (selectedTarget?: { kind: 'org' | 'personal'; id: string }) => Promise<void>;
}

type AppKind = 'ORGANIZATION_SUITE' | 'PERSONAL_APP';

interface ServiceDraft {
  name: string;
  serviceKey: string;
  redirectUri: string;
  clientType: 'PUBLIC' | 'CONFIDENTIAL';
}

const COLOR_PRESETS = ['#06B6D4', '#2563EB', '#0EA5E9', '#7C3AED', '#059669', '#0F172A'];

function slugify(input: string): string {
  return input
    .toLowerCase()
    .trim()
    .replace(/[^a-z0-9]+/g, '-')
    .replace(/^-+|-+$/g, '');
}

export function CreateApplicationModal({
  isOpen,
  oidcDiscoveryUrl,
  onClose,
  onCreated,
}: CreateApplicationModalProps) {
  const [kind, setKind] = useState<AppKind>('ORGANIZATION_SUITE');

  // Option 1: B2B Organization Suite
  const [orgName, setOrgName] = useState('');
  const [orgSlug, setOrgSlug] = useState('');
  const [logoUrl, setLogoUrl] = useState('');
  const [primaryColor, setPrimaryColor] = useState('#06B6D4');
  const [loginTitle, setLoginTitle] = useState('');
  const [requireMfa, setRequireMfa] = useState(false);
  const [services, setServices] = useState<ServiceDraft[]>([
    {
      name: 'Main Dashboard',
      serviceKey: 'main',
      redirectUri: 'http://localhost:5173/api/auth/callback',
      clientType: 'CONFIDENTIAL',
    },
    {
      name: 'HRM App',
      serviceKey: 'hrm',
      redirectUri: 'http://localhost:5174/api/auth/callback',
      clientType: 'CONFIDENTIAL',
    },
    {
      name: 'Finance App',
      serviceKey: 'finance',
      redirectUri: 'http://localhost:5175/api/auth/callback',
      clientType: 'CONFIDENTIAL',
    },
  ]);

  // Option 2: Personal Project
  const [appName, setAppName] = useState('');
  const [redirectUri, setRedirectUri] = useState('http://localhost:4000/api/auth/callback');
  const [clientType, setClientType] = useState<'PUBLIC' | 'CONFIDENTIAL'>('CONFIDENTIAL');
  const [allowedScopes, setAllowedScopes] = useState<
    Array<'openid' | 'profile' | 'email' | 'offline_access'>
  >(['openid', 'profile', 'email']);

  const [isSubmitting, setIsSubmitting] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [copiedKey, setCopiedKey] = useState<string | null>(null);

  // One-time credential reveal after creation
  const [createdResult, setCreatedResult] = useState<{
    kind: AppKind;
    title: string;
    targetId: string;
    credentials: Array<{ name: string; clientId: string; clientSecret: string; redirectUri: string }>;
  } | null>(null);

  if (!isOpen) return null;

  const copyText = async (key: string, value: string) => {
    try {
      await navigator.clipboard.writeText(value);
      setCopiedKey(key);
      setTimeout(() => setCopiedKey(null), 1800);
    } catch {
      // Ignore clipboard permission failure
    }
  };

  const resetAndClose = () => {
    setError(null);
    setCreatedResult(null);
    onClose();
  };

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    setError(null);
    setIsSubmitting(true);

    try {
      if (kind === 'ORGANIZATION_SUITE') {
        const res = await dashboardApi.apps.createOrganizationSuite({
          name: orgName,
          slug: orgSlug || slugify(orgName),
          logoUrl: logoUrl.trim() || null,
          primaryColor,
          loginTitle: loginTitle.trim() || `Sign in to ${orgName}`,
          requireMfa,
          services: services.filter((s) => s.name.trim() && s.redirectUri.trim()),
        });

        await onCreated({ kind: 'org', id: res.organization.id });

        setCreatedResult({
          kind: 'ORGANIZATION_SUITE',
          title: res.organization.name,
          targetId: res.organization.id,
          credentials: (res.organization.services || []).map((svc) => ({
            name: svc.name,
            clientId: svc.clientId,
            clientSecret: res.clientSecrets[svc.clientId] || '',
            redirectUri: svc.redirectUris[0] || '',
          })),
        });
      } else {
        const res = await dashboardApi.apps.createPersonalApp({
          name: appName,
          redirectUri,
          allowedScopes,
          clientType,
        });

        await onCreated({ kind: 'personal', id: res.app.clientId });

        setCreatedResult({
          kind: 'PERSONAL_APP',
          title: res.app.name,
          targetId: res.app.clientId,
          credentials: [
            {
              name: res.app.name,
              clientId: res.app.clientId,
              clientSecret: res.clientSecret,
              redirectUri: res.app.redirectUris[0] || redirectUri,
            },
          ],
        });
      }
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Failed to create application.');
    } finally {
      setIsSubmitting(false);
    }
  };

  const toggleScope = (scope: 'openid' | 'profile' | 'email' | 'offline_access') => {
    setAllowedScopes((prev) => {
      if (scope === 'openid') return prev;
      return prev.includes(scope) ? prev.filter((s) => s !== scope) : [...prev, scope];
    });
  };

  return (
    <div className="fixed inset-0 z-50 bg-slate-950/50 backdrop-blur-[2px] flex items-center justify-center p-4 overflow-y-auto">
      <div className="w-full max-w-2xl bg-white border border-slate-200 rounded-2xl shadow-card overflow-hidden my-8">
        <div className="px-6 py-4 border-b border-slate-100 flex items-center justify-between">
          <div>
            <h2 className="text-base font-semibold text-slate-900">
              {createdResult ? 'Application Credentials Ready' : 'Create Application'}
            </h2>
            <p className="text-xs text-slate-500">
              {createdResult
                ? 'Copy your one-time Client Secret(s) now — they are hashed on the server.'
                : 'Choose a multi-service B2B Organization Suite or a single Personal Project.'}
            </p>
          </div>
          <button
            type="button"
            onClick={resetAndClose}
            className="p-1.5 rounded-lg text-slate-400 hover:text-slate-700 hover:bg-slate-100"
          >
            <X className="w-4 h-4" />
          </button>
        </div>

        {createdResult ? (
          <div className="p-6 space-y-5 max-h-[75vh] overflow-y-auto">
            <div className="p-3.5 rounded-xl bg-emerald-50 border border-emerald-200 flex items-start gap-2.5 text-xs text-emerald-800">
              <CheckCircle2 className="w-4 h-4 text-emerald-600 shrink-0 mt-0.5" />
              <div>
                <strong>{createdResult.title}</strong> created across PostgreSQL &amp; MongoDB!
              </div>
            </div>

            {createdResult.credentials.map((cred) => {
              const envBlock = [
                `OIDC_DISCOVERY_URL=${oidcDiscoveryUrl}`,
                `IDENTITYHUB_CLIENT_ID=${cred.clientId}`,
                `IDENTITYHUB_CLIENT_SECRET=${cred.clientSecret}`,
                `IDENTITYHUB_REDIRECT_URI=${cred.redirectUri}`,
              ].join('\n');

              return (
                <div
                  key={cred.clientId}
                  className="p-4 rounded-xl border border-slate-200 bg-slate-50/70 space-y-3"
                >
                  <div className="flex items-center justify-between">
                    <span className="text-xs font-semibold text-slate-900">{cred.name}</span>
                    <span className="font-mono text-[11px] text-slate-500">{cred.redirectUri}</span>
                  </div>

                  <div className="grid grid-cols-1 sm:grid-cols-2 gap-2.5">
                    <div className="p-2.5 rounded-lg bg-white border border-slate-200">
                      <div className="flex items-center justify-between text-[10px] text-slate-500">
                        <span>Client ID</span>
                        <button
                          type="button"
                          onClick={() => copyText(`id-${cred.clientId}`, cred.clientId)}
                          className="inline-flex items-center gap-1 text-slate-700 hover:text-slate-900"
                        >
                          {copiedKey === `id-${cred.clientId}` ? (
                            <Check className="w-3 h-3 text-emerald-600" />
                          ) : (
                            <Copy className="w-3 h-3" />
                          )}
                          <span>Copy</span>
                        </button>
                      </div>
                      <p className="mt-1 font-mono text-xs text-slate-900 break-all">
                        {cred.clientId}
                      </p>
                    </div>

                    <div className="p-2.5 rounded-lg bg-white border border-slate-200">
                      <div className="flex items-center justify-between text-[10px] text-slate-500">
                        <span>One-Time Client Secret</span>
                        <button
                          type="button"
                          onClick={() => copyText(`sec-${cred.clientId}`, cred.clientSecret)}
                          className="inline-flex items-center gap-1 text-slate-700 hover:text-slate-900"
                        >
                          {copiedKey === `sec-${cred.clientId}` ? (
                            <Check className="w-3 h-3 text-emerald-600" />
                          ) : (
                            <Copy className="w-3 h-3" />
                          )}
                          <span>Copy</span>
                        </button>
                      </div>
                      <p className="mt-1 font-mono text-xs text-slate-900 break-all">
                        {cred.clientSecret}
                      </p>
                    </div>
                  </div>

                  <div className="rounded-lg bg-slate-950 p-3 text-[11px] font-mono text-slate-100 space-y-1.5">
                    <div className="flex items-center justify-between text-slate-400">
                      <span className="inline-flex items-center gap-1">
                        <Code2 className="w-3 h-3" /> .env quickstart
                      </span>
                      <button
                        type="button"
                        onClick={() => copyText(`env-${cred.clientId}`, envBlock)}
                        className="text-slate-200 hover:text-white inline-flex items-center gap-1"
                      >
                        {copiedKey === `env-${cred.clientId}` ? (
                          <Check className="w-3 h-3 text-emerald-400" />
                        ) : (
                          <Copy className="w-3 h-3" />
                        )}
                        <span>Copy .env</span>
                      </button>
                    </div>
                    <pre className="whitespace-pre-wrap break-all">{envBlock}</pre>
                  </div>
                </div>
              );
            })}

            <div className="flex justify-end">
              <button
                type="button"
                onClick={resetAndClose}
                className="px-4 py-2 rounded-xl bg-slate-900 hover:bg-slate-800 text-white text-xs font-semibold"
              >
                Done
              </button>
            </div>
          </div>
        ) : (
          <form onSubmit={handleSubmit} className="p-6 space-y-5 max-h-[75vh] overflow-y-auto">
            {error && (
              <div className="p-3 rounded-xl bg-red-50 border border-red-200 flex items-center gap-2 text-xs text-red-700">
                <AlertCircle className="w-4 h-4 shrink-0" />
                <span>{error}</span>
              </div>
            )}

            {/* Option Switcher */}
            <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
              <button
                type="button"
                onClick={() => setKind('ORGANIZATION_SUITE')}
                className={`p-3.5 rounded-xl border text-left transition ${
                  kind === 'ORGANIZATION_SUITE'
                    ? 'border-slate-900 bg-slate-50 ring-1 ring-slate-900/10'
                    : 'border-slate-200 hover:border-slate-300'
                }`}
              >
                <div className="flex items-center gap-2">
                  <Building2 className="w-4 h-4 text-cyan-600" />
                  <span className="text-xs font-semibold text-slate-900">
                    Option 1: B2B Organization Suite
                  </span>
                </div>
                <p className="text-[11px] text-slate-500 mt-1">
                  White-label SSO, multiple connected services (Main, HRM, Finance), and employee
                  permission matrix.
                </p>
              </button>

              <button
                type="button"
                onClick={() => setKind('PERSONAL_APP')}
                className={`p-3.5 rounded-xl border text-left transition ${
                  kind === 'PERSONAL_APP'
                    ? 'border-slate-900 bg-slate-50 ring-1 ring-slate-900/10'
                    : 'border-slate-200 hover:border-slate-300'
                }`}
              >
                <div className="flex items-center gap-2">
                  <KeyRound className="w-4 h-4 text-slate-900" />
                  <span className="text-xs font-semibold text-slate-900">
                    Option 2: Personal Project
                  </span>
                </div>
                <p className="text-[11px] text-slate-500 mt-1">
                  Single standalone OAuth 2.0 + OIDC application with Client ID, Secret &amp;{' '}
                  <code className="font-mono">.env</code> quickstart.
                </p>
              </button>
            </div>

            {kind === 'ORGANIZATION_SUITE' ? (
              <div className="space-y-4">
                <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                  <div>
                    <label className="block text-xs font-medium text-slate-700 mb-1">
                      Organization Name
                    </label>
                    <input
                      type="text"
                      required
                      value={orgName}
                      onChange={(e) => {
                        setOrgName(e.target.value);
                        if (!orgSlug) setLoginTitle(`Sign in to ${e.target.value}`);
                      }}
                      placeholder="e.g., Acme Corp"
                      className="w-full px-3 py-2 text-xs rounded-xl border border-slate-200"
                    />
                  </div>

                  <div>
                    <label className="block text-xs font-medium text-slate-700 mb-1">
                      Slug (for /sso/login?org=...)
                    </label>
                    <input
                      type="text"
                      value={orgSlug}
                      onChange={(e) => setOrgSlug(slugify(e.target.value))}
                      placeholder={slugify(orgName) || 'acme-corp'}
                      className="w-full px-3 py-2 font-mono text-xs rounded-xl border border-slate-200"
                    />
                  </div>
                </div>

                <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                  <div>
                    <label className="block text-xs font-medium text-slate-700 mb-1">
                      Logo URL (optional)
                    </label>
                    <input
                      type="url"
                      value={logoUrl}
                      onChange={(e) => setLogoUrl(e.target.value)}
                      placeholder="https://placehold.co/120x120/06b6d4/ffffff?text=ACME"
                      className="w-full px-3 py-2 text-xs rounded-xl border border-slate-200"
                    />
                  </div>

                  <div>
                    <label className="block text-xs font-medium text-slate-700 mb-1">
                      Login Card Title
                    </label>
                    <input
                      type="text"
                      value={loginTitle}
                      onChange={(e) => setLoginTitle(e.target.value)}
                      placeholder="Sign in to Acme Workspace"
                      className="w-full px-3 py-2 text-xs rounded-xl border border-slate-200"
                    />
                  </div>
                </div>

                <div className="flex flex-wrap items-center justify-between gap-3">
                  <div className="flex items-center gap-2">
                    <span className="text-xs font-medium text-slate-700">Brand Color:</span>
                    <input
                      type="color"
                      value={primaryColor}
                      onChange={(e) => setPrimaryColor(e.target.value)}
                      className="w-8 h-7 rounded border border-slate-200 cursor-pointer"
                    />
                    {COLOR_PRESETS.map((hex) => (
                      <button
                        key={hex}
                        type="button"
                        onClick={() => setPrimaryColor(hex)}
                        className={`w-5 h-5 rounded-full border ${
                          primaryColor.toUpperCase() === hex
                            ? 'ring-2 ring-offset-1 ring-slate-900'
                            : 'border-slate-200'
                        }`}
                        style={{ backgroundColor: hex }}
                      />
                    ))}
                  </div>

                  <label className="flex items-center gap-2 text-xs text-slate-700 cursor-pointer">
                    <input
                      type="checkbox"
                      checked={requireMfa}
                      onChange={(e) => setRequireMfa(e.target.checked)}
                      className="rounded border-slate-300"
                    />
                    <span>Enforce MFA for organization logins</span>
                  </label>
                </div>

                {/* Suite Services */}
                <div className="space-y-2.5 pt-2 border-t border-slate-100">
                  <div className="flex items-center justify-between">
                    <span className="text-xs font-semibold text-slate-900">
                      Connected Suite Services ({services.length})
                    </span>
                    <button
                      type="button"
                      onClick={() =>
                        setServices((prev) => [
                          ...prev,
                          {
                            name: '',
                            serviceKey: '',
                            redirectUri: 'http://localhost:5176/api/auth/callback',
                            clientType: 'CONFIDENTIAL',
                          },
                        ])
                      }
                      className="inline-flex items-center gap-1 px-2.5 py-1 rounded-lg border border-slate-200 text-[11px] font-medium text-slate-700 hover:bg-slate-50"
                    >
                      <Plus className="w-3 h-3" />
                      <span>Add Service</span>
                    </button>
                  </div>

                  <div className="space-y-2">
                    {services.map((svc, idx) => (
                      <div
                        key={idx}
                        className="grid grid-cols-1 sm:grid-cols-[1fr_95px_1.3fr_auto] gap-2 items-center p-2.5 rounded-xl bg-slate-50 border border-slate-200/80"
                      >
                        <input
                          type="text"
                          required
                          placeholder="Service Name"
                          value={svc.name}
                          onChange={(e) =>
                            setServices((prev) =>
                              prev.map((row, i) =>
                                i === idx ? { ...row, name: e.target.value } : row
                              )
                            )
                          }
                          className="px-2.5 py-1.5 text-xs rounded-lg border border-slate-200 bg-white"
                        />
                        <input
                          type="text"
                          required
                          placeholder="key (hrm)"
                          value={svc.serviceKey}
                          onChange={(e) =>
                            setServices((prev) =>
                              prev.map((row, i) =>
                                i === idx
                                  ? { ...row, serviceKey: slugify(e.target.value) }
                                  : row
                              )
                            )
                          }
                          className="px-2.5 py-1.5 font-mono text-xs rounded-lg border border-slate-200 bg-white"
                        />
                        <input
                          type="url"
                          required
                          placeholder="http://localhost:5174/api/auth/callback"
                          value={svc.redirectUri}
                          onChange={(e) =>
                            setServices((prev) =>
                              prev.map((row, i) =>
                                i === idx ? { ...row, redirectUri: e.target.value } : row
                              )
                            )
                          }
                          className="px-2.5 py-1.5 font-mono text-xs rounded-lg border border-slate-200 bg-white"
                        />
                        <button
                          type="button"
                          onClick={() =>
                            setServices((prev) => prev.filter((_, i) => i !== idx))
                          }
                          className="p-1.5 rounded-lg text-slate-400 hover:text-red-600 hover:bg-red-50"
                          title="Remove service"
                        >
                          <Trash2 className="w-3.5 h-3.5" />
                        </button>
                      </div>
                    ))}
                  </div>
                </div>
              </div>
            ) : (
              <div className="space-y-4">
                <div>
                  <label className="block text-xs font-medium text-slate-700 mb-1">
                    Application Name
                  </label>
                  <input
                    type="text"
                    required
                    value={appName}
                    onChange={(e) => setAppName(e.target.value)}
                    placeholder="e.g., My SaaS Web App"
                    className="w-full px-3 py-2 text-xs rounded-xl border border-slate-200"
                  />
                </div>

                <div>
                  <label className="block text-xs font-medium text-slate-700 mb-1">
                    Callback Redirect URI
                  </label>
                  <input
                    type="url"
                    required
                    value={redirectUri}
                    onChange={(e) => setRedirectUri(e.target.value)}
                    placeholder="http://localhost:4000/api/auth/callback"
                    className="w-full px-3 py-2 font-mono text-xs rounded-xl border border-slate-200"
                  />
                </div>

                <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                  <div>
                    <label className="block text-xs font-medium text-slate-700 mb-1">
                      Client Type
                    </label>
                    <select
                      value={clientType}
                      onChange={(e) => setClientType(e.target.value as 'PUBLIC' | 'CONFIDENTIAL')}
                      className="w-full px-3 py-2 text-xs rounded-xl border border-slate-200 bg-white"
                    >
                      <option value="CONFIDENTIAL">CONFIDENTIAL (Server + Client Secret)</option>
                      <option value="PUBLIC">PUBLIC (SPA / PKCE Browser App)</option>
                    </select>
                  </div>

                  <div>
                    <label className="block text-xs font-medium text-slate-700 mb-1">
                      Allowed Scopes
                    </label>
                    <div className="flex flex-wrap gap-2 pt-1">
                      {(['openid', 'profile', 'email', 'offline_access'] as const).map((sc) => (
                        <label
                          key={sc}
                          className="inline-flex items-center gap-1 text-xs font-mono text-slate-700"
                        >
                          <input
                            type="checkbox"
                            checked={allowedScopes.includes(sc)}
                            disabled={sc === 'openid'}
                            onChange={() => toggleScope(sc)}
                            className="rounded border-slate-300"
                          />
                          <span>{sc}</span>
                        </label>
                      ))}
                    </div>
                  </div>
                </div>
              </div>
            )}

            <div className="pt-3 border-t border-slate-100 flex items-center justify-end gap-2">
              <button
                type="button"
                onClick={resetAndClose}
                className="px-3.5 py-2 rounded-xl border border-slate-200 bg-white hover:bg-slate-50 text-xs font-medium text-slate-700"
              >
                Cancel
              </button>
              <button
                type="submit"
                disabled={isSubmitting}
                className="inline-flex items-center gap-2 px-4 py-2 rounded-xl bg-slate-900 hover:bg-slate-800 text-white text-xs font-semibold disabled:opacity-50"
              >
                {isSubmitting && <Loader2 className="w-3.5 h-3.5 animate-spin" />}
                <span>
                  {kind === 'ORGANIZATION_SUITE'
                    ? 'Create Organization Suite'
                    : 'Create Personal Application'}
                </span>
              </button>
            </div>
          </form>
        )}
      </div>
    </div>
  );
}
