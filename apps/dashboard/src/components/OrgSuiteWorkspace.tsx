'use client';

import React, { useEffect, useMemo, useState } from 'react';
import {
  AlertCircle,
  Check,
  CheckCircle2,
  Copy,
  ExternalLink,
  KeyRound,
  Loader2,
  Palette,
  Plus,
  RefreshCw,
  Shield,
  UserPlus,
  Users,
} from 'lucide-react';
import {
  dashboardApi,
  type OrganizationEmployeeRow,
  type TenantRole,
  type UserAppOrganizationSuite,
} from '@/lib/api';

interface OrgSuiteWorkspaceProps {
  suite: UserAppOrganizationSuite;
  oidcDiscoveryUrl: string;
  onRefresh: () => Promise<void>;
}

type OrgTab = 'services' | 'branding' | 'employees';

const WEB_URL = (process.env.NEXT_PUBLIC_WEB_URL || 'http://localhost:3001').replace(/\/$/, '');
const COLOR_PRESETS = ['#06B6D4', '#2563EB', '#0EA5E9', '#7C3AED', '#059669', '#0F172A'];

function extractServiceKey(clientId: string, orgSlug: string): string {
  if (clientId.startsWith(`${orgSlug}-`)) {
    return clientId.slice(orgSlug.length + 1);
  }
  const parts = clientId.split('-');
  return parts[parts.length - 1] || clientId;
}

export function OrgSuiteWorkspace({
  suite,
  oidcDiscoveryUrl,
  onRefresh,
}: OrgSuiteWorkspaceProps) {
  const [tab, setTab] = useState<OrgTab>('services');
  const [banner, setBanner] = useState<{ type: 'ok' | 'err'; text: string } | null>(null);

  // Branding state
  const [brandName, setBrandName] = useState(suite.name);
  const [logoUrl, setLogoUrl] = useState(suite.logoUrl || '');
  const [primaryColor, setPrimaryColor] = useState(suite.primaryColor || '#0F172A');
  const [loginTitle, setLoginTitle] = useState(suite.loginTitle || `Sign in to ${suite.name}`);
  const [requireMfa, setRequireMfa] = useState(suite.requireMfa);
  const [savingBrand, setSavingBrand] = useState(false);

  // Add service state
  const [svcName, setSvcName] = useState('');
  const [svcKey, setSvcKey] = useState('');
  const [svcRedirect, setSvcRedirect] = useState('http://localhost:5176/api/auth/callback');
  const [addingService, setAddingService] = useState(false);
  const [revealedSecrets, setRevealedSecrets] = useState<Record<string, string>>({});
  const [copiedId, setCopiedId] = useState<string | null>(null);

  // Invite employee state
  const [inviteEmail, setInviteEmail] = useState('');
  const [inviteDept, setInviteDept] = useState('Engineering');
  const [inviteRole, setInviteRole] = useState<TenantRole>('MEMBER');
  const [inviteServices, setInviteServices] = useState<string[]>(['main']);
  const [inviting, setInviting] = useState(false);

  // Local editable employee matrix draft
  const [memberDrafts, setMemberDrafts] = useState<
    Record<string, { allowedServices: string[]; department: string; role: TenantRole }>
  >({});
  const [savingUserId, setSavingUserId] = useState<string | null>(null);

  useEffect(() => {
    setBrandName(suite.name);
    setLogoUrl(suite.logoUrl || '');
    setPrimaryColor(suite.primaryColor || '#0F172A');
    setLoginTitle(suite.loginTitle || `Sign in to ${suite.name}`);
    setRequireMfa(suite.requireMfa);

    const drafts: Record<
      string,
      { allowedServices: string[]; department: string; role: TenantRole }
    > = {};
    for (const m of suite.members) {
      drafts[m.userId] = {
        allowedServices: [...m.allowedServices],
        department: m.department || '',
        role: m.role,
      };
    }
    setMemberDrafts(drafts);
  }, [suite]);

  const canManage = suite.role === 'OWNER' || suite.role === 'ADMIN';

  const serviceKeys = useMemo(() => {
    const keys = new Set<string>(['main', 'hrm', 'finance']);
    for (const svc of suite.services) {
      keys.add(extractServiceKey(svc.clientId, suite.slug));
    }
    for (const m of suite.members) {
      for (const s of m.allowedServices) keys.add(s);
    }
    return Array.from(keys);
  }, [suite]);

  const copyText = async (id: string, value: string) => {
    try {
      await navigator.clipboard.writeText(value);
      setCopiedId(id);
      setTimeout(() => setCopiedId(null), 1800);
    } catch {
      // Ignore
    }
  };

  const handleSaveBranding = async (e: React.FormEvent) => {
    e.preventDefault();
    setSavingBrand(true);
    setBanner(null);
    try {
      await dashboardApi.apps.updateBranding(suite.id, {
        name: brandName,
        logoUrl: logoUrl.trim() || null,
        primaryColor,
        loginTitle: loginTitle.trim() || null,
        requireMfa,
      });
      await onRefresh();
      setBanner({
        type: 'ok',
        text: `Updated white-label branding for ${brandName} (PostgreSQL + MongoDB).`,
      });
    } catch (err) {
      setBanner({ type: 'err', text: err instanceof Error ? err.message : 'Save failed' });
    } finally {
      setSavingBrand(false);
    }
  };

  const handleAddService = async (e: React.FormEvent) => {
    e.preventDefault();
    setAddingService(true);
    setBanner(null);
    try {
      const res = await dashboardApi.apps.addOrganizationService({
        organizationId: suite.id,
        name: svcName,
        serviceKey: svcKey,
        redirectUri: svcRedirect,
        clientType: 'CONFIDENTIAL',
      });
      setRevealedSecrets((prev) => ({
        ...prev,
        [res.service.clientId]: res.clientSecret,
      }));
      setSvcName('');
      setSvcKey('');
      await onRefresh();
      setBanner({
        type: 'ok',
        text: `Added service ${res.service.clientId}. Copy the one-time Client Secret below.`,
      });
    } catch (err) {
      setBanner({ type: 'err', text: err instanceof Error ? err.message : 'Failed to add service' });
    } finally {
      setAddingService(false);
    }
  };

  const handleRotateSecret = async (clientId: string) => {
    setBanner(null);
    try {
      const res = await dashboardApi.apps.rotateClientSecret(clientId);
      setRevealedSecrets((prev) => ({ ...prev, [clientId]: res.clientSecret }));
      setBanner({ type: 'ok', text: `Rotated secret for ${clientId}.` });
    } catch (err) {
      setBanner({ type: 'err', text: err instanceof Error ? err.message : 'Rotate failed' });
    }
  };

  const handleInviteEmployee = async (e: React.FormEvent) => {
    e.preventDefault();
    setInviting(true);
    setBanner(null);
    try {
      await dashboardApi.apps.addEmployee(suite.id, {
        email: inviteEmail,
        role: inviteRole,
        department: inviteDept,
        allowedServices: inviteServices,
      });
      setInviteEmail('');
      await onRefresh();
      setBanner({ type: 'ok', text: `Added employee ${inviteEmail} to ${suite.name}.` });
    } catch (err) {
      setBanner({ type: 'err', text: err instanceof Error ? err.message : 'Failed to add employee' });
    } finally {
      setInviting(false);
    }
  };

  const toggleMemberService = (userId: string, key: string) => {
    setMemberDrafts((prev) => {
      const cur = prev[userId] || { allowedServices: [], department: '', role: 'MEMBER' as TenantRole };
      const exists = cur.allowedServices.includes(key);
      return {
        ...prev,
        [userId]: {
          ...cur,
          allowedServices: exists
            ? cur.allowedServices.filter((k) => k !== key)
            : [...cur.allowedServices, key],
        },
      };
    });
  };

  const handleSaveEmployeeRow = async (member: OrganizationEmployeeRow) => {
    const draft = memberDrafts[member.userId];
    if (!draft) return;
    setSavingUserId(member.userId);
    setBanner(null);
    try {
      await dashboardApi.apps.updateEmployeeServices(suite.id, member.userId, {
        allowedServices: draft.allowedServices,
        department: draft.department || null,
        role: draft.role,
      });
      await onRefresh();
      setBanner({
        type: 'ok',
        text: `Updated service permissions for ${member.email}: [${draft.allowedServices.join(', ') || 'none'}]`,
      });
    } catch (err) {
      setBanner({ type: 'err', text: err instanceof Error ? err.message : 'Failed to update' });
    } finally {
      setSavingUserId(null);
    }
  };

  return (
    <div className="p-5 rounded-2xl border border-slate-200/80 bg-slate-50/50 space-y-5">
      {/* Suite Header */}
      <div className="flex flex-wrap items-center justify-between gap-4 border-b border-slate-200/70 pb-4">
        <div className="flex items-center gap-3">
          {suite.logoUrl ? (
            // eslint-disable-next-line @next/next/no-img-element
            <img
              src={suite.logoUrl}
              alt={suite.name}
              className="w-10 h-10 rounded-xl object-cover border border-slate-200 bg-white"
            />
          ) : (
            <div
              className="w-10 h-10 rounded-xl text-white font-bold text-sm flex items-center justify-center"
              style={{ backgroundColor: suite.primaryColor || '#0F172A' }}
            >
              {suite.name.slice(0, 2).toUpperCase()}
            </div>
          )}
          <div>
            <div className="flex items-center gap-2">
              <h2 className="text-base font-semibold text-slate-900">{suite.name}</h2>
              <span className="px-2 py-0.5 rounded-full text-[10px] font-mono bg-white border border-slate-200 text-slate-600">
                /{suite.slug}
              </span>
              <span className="px-2 py-0.5 rounded-full text-[10px] font-semibold bg-cyan-50 text-cyan-800 border border-cyan-200">
                {suite.role}
              </span>
            </div>
            <p className="text-xs text-slate-500 mt-0.5">
              {suite.services.length} connected service(s) · {suite.members.length} team member(s)
            </p>
          </div>
        </div>

        <a
          href={`${WEB_URL}/sso/login?org=${encodeURIComponent(suite.slug)}`}
          target="_blank"
          rel="noreferrer"
          className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg border border-slate-200 bg-white hover:bg-slate-50 text-xs font-medium text-slate-700"
        >
          <span>Open Branded /sso/login</span>
          <ExternalLink className="w-3 h-3 text-slate-400" />
        </a>
      </div>

      {banner && (
        <div
          className={`p-3 rounded-xl border flex items-center gap-2 text-xs ${
            banner.type === 'ok'
              ? 'bg-emerald-50 border-emerald-200 text-emerald-800'
              : 'bg-red-50 border-red-200 text-red-700'
          }`}
        >
          {banner.type === 'ok' ? (
            <CheckCircle2 className="w-4 h-4 shrink-0" />
          ) : (
            <AlertCircle className="w-4 h-4 shrink-0" />
          )}
          <span>{banner.text}</span>
        </div>
      )}

      {/* Sub-Tabs */}
      <div className="flex flex-wrap gap-2 border-b border-slate-200 pb-3">
        {[
          { id: 'services', label: `Connected Services (${suite.services.length})`, icon: KeyRound },
          { id: 'branding', label: 'White-Label Studio & Preview', icon: Palette },
          {
            id: 'employees',
            label: `Employees & Service Matrix (${suite.members.length})`,
            icon: Users,
          },
        ].map(({ id, label, icon: Icon }) => (
          <button
            key={id}
            type="button"
            onClick={() => setTab(id as OrgTab)}
            className={`inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg text-xs font-semibold transition ${
              tab === id
                ? 'bg-slate-900 text-white shadow-sm'
                : 'bg-white border border-slate-200 text-slate-600 hover:text-slate-900'
            }`}
          >
            <Icon className="w-3.5 h-3.5" />
            <span>{label}</span>
          </button>
        ))}
      </div>

      {tab === 'services' && (
        <div className="space-y-4">
          <div className="grid grid-cols-1 gap-3">
            {suite.services.map((svc) => {
              const sec = revealedSecrets[svc.clientId];
              return (
                <div
                  key={svc.clientId}
                  className="p-4 rounded-xl border border-slate-200 bg-white space-y-2.5"
                >
                  <div className="flex flex-wrap items-center justify-between gap-2">
                    <div>
                      <div className="flex items-center gap-2">
                        <span className="text-sm font-semibold text-slate-900">{svc.name}</span>
                        <span className="px-2 py-0.5 rounded bg-slate-100 font-mono text-[11px] text-slate-700">
                          {svc.clientId}
                        </span>
                        <button
                          type="button"
                          onClick={() => copyText(svc.clientId, svc.clientId)}
                          className="text-slate-400 hover:text-slate-700"
                          title="Copy Client ID"
                        >
                          {copiedId === svc.clientId ? (
                            <Check className="w-3.5 h-3.5 text-emerald-600" />
                          ) : (
                            <Copy className="w-3.5 h-3.5" />
                          )}
                        </button>
                      </div>
                      <p className="text-[11px] font-mono text-slate-500 mt-0.5">
                        Redirect URI: {svc.redirectUris.join(', ')}
                      </p>
                    </div>

                    {canManage && (
                      <button
                        type="button"
                        onClick={() => void handleRotateSecret(svc.clientId)}
                        className="inline-flex items-center gap-1.5 px-2.5 py-1.5 rounded-lg border border-slate-200 bg-white hover:bg-slate-50 text-xs font-medium text-slate-700"
                      >
                        <RefreshCw className="w-3 h-3" />
                        <span>Rotate Secret</span>
                      </button>
                    )}
                  </div>

                  {sec && (
                    <div className="p-2.5 rounded-lg bg-slate-950 text-slate-100 font-mono text-[11px] flex items-center justify-between gap-2">
                      <span className="break-all">CLIENT_SECRET={sec}</span>
                      <button
                        type="button"
                        onClick={() => copyText(`s-${svc.clientId}`, sec)}
                        className="text-cyan-300 hover:text-cyan-200 shrink-0"
                      >
                        {copiedId === `s-${svc.clientId}` ? 'Copied' : 'Copy'}
                      </button>
                    </div>
                  )}
                </div>
              );
            })}
          </div>

          <div className="p-3 rounded-xl bg-white border border-slate-200 text-xs flex flex-wrap items-center justify-between gap-2">
            <div>
              <span className="text-[11px] text-slate-500 block">OIDC Discovery Endpoint</span>
              <span className="font-mono text-slate-900">{oidcDiscoveryUrl}</span>
            </div>
            <button
              type="button"
              onClick={() => copyText('oidc-suite', oidcDiscoveryUrl)}
              className="px-2.5 py-1 rounded-lg border border-slate-200 text-xs font-medium hover:bg-slate-50"
            >
              {copiedId === 'oidc-suite' ? 'Copied' : 'Copy URL'}
            </button>
          </div>

          {canManage && (
            <form
              onSubmit={handleAddService}
              className="p-4 rounded-xl bg-white border border-slate-200 space-y-3"
            >
              <p className="text-xs font-semibold text-slate-900 flex items-center gap-1.5">
                <Plus className="w-3.5 h-3.5" /> Add Another Connected Service
              </p>
              <div className="grid grid-cols-1 sm:grid-cols-3 gap-2.5">
                <input
                  type="text"
                  required
                  value={svcName}
                  onChange={(e) => setSvcName(e.target.value)}
                  placeholder="Service Name (e.g., CRM)"
                  className="px-3 py-2 text-xs rounded-lg border border-slate-200"
                />
                <input
                  type="text"
                  required
                  value={svcKey}
                  onChange={(e) => setSvcKey(e.target.value.toLowerCase().replace(/[^a-z0-9_-]/g, ''))}
                  placeholder="serviceKey (e.g., crm)"
                  className="px-3 py-2 font-mono text-xs rounded-lg border border-slate-200"
                />
                <input
                  type="url"
                  required
                  value={svcRedirect}
                  onChange={(e) => setSvcRedirect(e.target.value)}
                  placeholder="http://localhost:5176/api/auth/callback"
                  className="px-3 py-2 font-mono text-xs rounded-lg border border-slate-200"
                />
              </div>
              <button
                type="submit"
                disabled={addingService}
                className="inline-flex items-center gap-1.5 px-3.5 py-2 rounded-lg bg-slate-900 hover:bg-slate-800 text-white text-xs font-semibold disabled:opacity-50"
              >
                {addingService && <Loader2 className="w-3.5 h-3.5 animate-spin" />}
                <span>Connect Service</span>
              </button>
            </form>
          )}
        </div>
      )}

      {tab === 'branding' && (
        <div className="grid grid-cols-1 lg:grid-cols-2 gap-6 items-start">
          <form
            onSubmit={handleSaveBranding}
            className="p-5 rounded-xl bg-white border border-slate-200 space-y-4"
          >
            <div>
              <label className="block text-xs font-medium text-slate-700 mb-1">
                Organization Name
              </label>
              <input
                type="text"
                required
                disabled={!canManage}
                value={brandName}
                onChange={(e) => setBrandName(e.target.value)}
                className="w-full px-3 py-2 text-xs rounded-xl border border-slate-200 disabled:bg-slate-50"
              />
            </div>

            <div>
              <label className="block text-xs font-medium text-slate-700 mb-1">
                Hosted Login Title
              </label>
              <input
                type="text"
                disabled={!canManage}
                value={loginTitle}
                onChange={(e) => setLoginTitle(e.target.value)}
                className="w-full px-3 py-2 text-xs rounded-xl border border-slate-200 disabled:bg-slate-50"
              />
            </div>

            <div>
              <label className="block text-xs font-medium text-slate-700 mb-1">Logo URL</label>
              <input
                type="url"
                disabled={!canManage}
                value={logoUrl}
                onChange={(e) => setLogoUrl(e.target.value)}
                placeholder="https://placehold.co/120x120/06b6d4/ffffff?text=NEON"
                className="w-full px-3 py-2 text-xs rounded-xl border border-slate-200 disabled:bg-slate-50"
              />
            </div>

            <div>
              <label className="block text-xs font-medium text-slate-700 mb-1.5">
                Primary Brand Color
              </label>
              <div className="flex flex-wrap items-center gap-2">
                <input
                  type="color"
                  disabled={!canManage}
                  value={primaryColor}
                  onChange={(e) => setPrimaryColor(e.target.value)}
                  className="w-9 h-8 rounded border border-slate-200 cursor-pointer"
                />
                <input
                  type="text"
                  disabled={!canManage}
                  value={primaryColor}
                  onChange={(e) => setPrimaryColor(e.target.value)}
                  className="w-24 px-2.5 py-1.5 font-mono text-xs rounded-lg border border-slate-200"
                />
                {COLOR_PRESETS.map((hex) => (
                  <button
                    key={hex}
                    type="button"
                    disabled={!canManage}
                    onClick={() => setPrimaryColor(hex)}
                    className="w-5 h-5 rounded-full border border-slate-200"
                    style={{ backgroundColor: hex }}
                  />
                ))}
              </div>
            </div>

            <label className="flex items-center gap-2 text-xs text-slate-700 cursor-pointer">
              <input
                type="checkbox"
                disabled={!canManage}
                checked={requireMfa}
                onChange={(e) => setRequireMfa(e.target.checked)}
                className="rounded border-slate-300"
              />
              <span>Require TOTP MFA across all SSO sign-ins</span>
            </label>

            {canManage && (
              <button
                type="submit"
                disabled={savingBrand}
                className="inline-flex items-center gap-2 px-4 py-2 rounded-xl bg-slate-900 hover:bg-slate-800 text-white text-xs font-semibold disabled:opacity-50"
              >
                {savingBrand && <Loader2 className="w-3.5 h-3.5 animate-spin" />}
                <span>Save White-Label Settings</span>
              </button>
            )}
          </form>

          {/* Real-time /sso/login Preview */}
          <div className="p-5 rounded-xl border border-slate-200 bg-slate-100/70 space-y-3">
            <p className="text-[11px] font-semibold uppercase tracking-wider text-slate-500">
              Live Hosted /sso/login Preview
            </p>
            <div className="bg-white rounded-2xl border border-slate-200 shadow-card overflow-hidden max-w-sm mx-auto">
              <div className="h-1.5 w-full" style={{ backgroundColor: primaryColor }} />
              <div className="p-6 space-y-4">
                <div className="text-center space-y-2">
                  {logoUrl ? (
                    // eslint-disable-next-line @next/next/no-img-element
                    <img
                      src={logoUrl}
                      alt="Logo Preview"
                      className="w-10 h-10 rounded-xl mx-auto object-cover border border-slate-200"
                    />
                  ) : (
                    <div
                      className="w-10 h-10 rounded-xl mx-auto text-white font-bold text-sm flex items-center justify-center"
                      style={{ backgroundColor: primaryColor }}
                    >
                      {brandName.slice(0, 2).toUpperCase()}
                    </div>
                  )}
                  <h3 className="text-sm font-semibold text-slate-900">
                    {loginTitle || `Sign in to ${brandName}`}
                  </h3>
                  <p className="text-[11px] text-slate-500">{brandName} · Central Enterprise SSO</p>
                </div>

                <div className="space-y-2">
                  <div className="h-8 rounded-lg border border-slate-200 bg-slate-50 px-2.5 flex items-center text-[11px] text-slate-400">
                    employee@{suite.slug}.example.com
                  </div>
                  <div className="h-8 rounded-lg border border-slate-200 bg-slate-50 px-2.5 flex items-center text-[11px] text-slate-400">
                    ••••••••••••
                  </div>
                  <div
                    className="h-8 rounded-lg text-white text-xs font-semibold flex items-center justify-center"
                    style={{ backgroundColor: primaryColor }}
                  >
                    Continue with Password
                  </div>
                </div>
              </div>
              <div className="px-4 py-2.5 bg-slate-50 border-t border-slate-100 flex items-center justify-center gap-1.5 text-[10px] text-slate-400">
                <Shield className="w-3 h-3" />
                <span>Secured by EnterpriseIAM</span>
              </div>
            </div>
          </div>
        </div>
      )}

      {tab === 'employees' && (
        <div className="space-y-4">
          {!canManage ? (
            <p className="text-xs text-slate-500">
              Only Organization Owners and Admins can manage employees and service permissions.
            </p>
          ) : (
            <>
              <form
                onSubmit={handleInviteEmployee}
                className="p-4 rounded-xl bg-white border border-slate-200 space-y-3"
              >
                <p className="text-xs font-semibold text-slate-900 flex items-center gap-1.5">
                  <UserPlus className="w-3.5 h-3.5" /> Assign Existing User / Employee
                </p>
                <div className="grid grid-cols-1 sm:grid-cols-3 gap-2.5">
                  <input
                    type="email"
                    required
                    value={inviteEmail}
                    onChange={(e) => setInviteEmail(e.target.value)}
                    placeholder="employee@company.com"
                    className="px-3 py-2 text-xs rounded-lg border border-slate-200"
                  />
                  <input
                    type="text"
                    value={inviteDept}
                    onChange={(e) => setInviteDept(e.target.value)}
                    placeholder="Department (e.g., HRM)"
                    className="px-3 py-2 text-xs rounded-lg border border-slate-200"
                  />
                  <select
                    value={inviteRole}
                    onChange={(e) => setInviteRole(e.target.value as TenantRole)}
                    className="px-3 py-2 text-xs rounded-lg border border-slate-200 bg-white"
                  >
                    <option value="MEMBER">MEMBER</option>
                    <option value="ADMIN">ADMIN</option>
                    <option value="VIEWER">VIEWER</option>
                    <option value="OWNER">OWNER</option>
                  </select>
                </div>

                <div className="flex flex-wrap items-center justify-between gap-3">
                  <div className="flex flex-wrap items-center gap-3 text-xs">
                    <span className="text-slate-500 font-medium">Allowed Services:</span>
                    {serviceKeys.map((key) => (
                      <label key={key} className="inline-flex items-center gap-1.5 font-mono">
                        <input
                          type="checkbox"
                          checked={inviteServices.includes(key)}
                          onChange={() =>
                            setInviteServices((prev) =>
                              prev.includes(key)
                                ? prev.filter((s) => s !== key)
                                : [...prev, key]
                            )
                          }
                          className="rounded border-slate-300"
                        />
                        <span>{key}</span>
                      </label>
                    ))}
                  </div>
                  <button
                    type="submit"
                    disabled={inviting}
                    className="inline-flex items-center gap-1.5 px-3.5 py-2 rounded-lg bg-slate-900 hover:bg-slate-800 text-white text-xs font-semibold disabled:opacity-50"
                  >
                    {inviting && <Loader2 className="w-3.5 h-3.5 animate-spin" />}
                    <span>Add Employee</span>
                  </button>
                </div>
              </form>

              <div className="rounded-xl border border-slate-200 bg-white overflow-x-auto">
                <table className="w-full text-left border-collapse text-xs">
                  <thead>
                    <tr className="border-b border-slate-200 bg-slate-50/70 text-[11px] font-semibold text-slate-500">
                      <th className="py-2.5 px-4">Employee</th>
                      <th className="py-2.5 px-3">Department</th>
                      <th className="py-2.5 px-3">Role</th>
                      {serviceKeys.map((k) => (
                        <th key={k} className="py-2.5 px-3 font-mono text-center">
                          {k}
                        </th>
                      ))}
                      <th className="py-2.5 px-4 text-right">Action</th>
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-slate-100">
                    {suite.members.map((m) => {
                      const draft = memberDrafts[m.userId] || {
                        allowedServices: m.allowedServices,
                        department: m.department || '',
                        role: m.role,
                      };
                      return (
                        <tr key={m.userId} className="hover:bg-slate-50/50">
                          <td className="py-3 px-4">
                            <p className="font-semibold text-slate-900">
                              {m.firstName} {m.lastName}
                            </p>
                            <p className="text-[11px] text-slate-500 font-mono">{m.email}</p>
                          </td>
                          <td className="py-3 px-3">
                            <input
                              type="text"
                              value={draft.department}
                              onChange={(e) =>
                                setMemberDrafts((prev) => ({
                                  ...prev,
                                  [m.userId]: { ...draft, department: e.target.value },
                                }))
                              }
                              className="w-32 px-2 py-1 text-xs rounded border border-slate-200"
                            />
                          </td>
                          <td className="py-3 px-3">
                            <select
                              value={draft.role}
                              onChange={(e) =>
                                setMemberDrafts((prev) => ({
                                  ...prev,
                                  [m.userId]: { ...draft, role: e.target.value as TenantRole },
                                }))
                              }
                              className="px-2 py-1 text-xs rounded border border-slate-200 bg-white"
                            >
                              <option value="OWNER">OWNER</option>
                              <option value="ADMIN">ADMIN</option>
                              <option value="MEMBER">MEMBER</option>
                              <option value="VIEWER">VIEWER</option>
                            </select>
                          </td>
                          {serviceKeys.map((key) => (
                            <td key={key} className="py-3 px-3 text-center">
                              <input
                                type="checkbox"
                                checked={draft.allowedServices.includes(key)}
                                onChange={() => toggleMemberService(m.userId, key)}
                                className="rounded border-slate-300 cursor-pointer"
                              />
                            </td>
                          ))}
                          <td className="py-3 px-4 text-right">
                            <button
                              type="button"
                              disabled={savingUserId === m.userId}
                              onClick={() => void handleSaveEmployeeRow(m)}
                              className="px-3 py-1.5 rounded-lg bg-slate-900 hover:bg-slate-800 text-white text-[11px] font-semibold disabled:opacity-50"
                            >
                              {savingUserId === m.userId ? 'Saving...' : 'Save'}
                            </button>
                          </td>
                        </tr>
                      );
                    })}
                  </tbody>
                </table>
              </div>
            </>
          )}
        </div>
      )}
    </div>
  );
}
