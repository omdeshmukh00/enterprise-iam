'use client';

import React, { useCallback, useEffect, useState } from 'react';
import { PortalShell } from '@/components/PortalShell';
import {
  api,
  OrganizationDetails,
  OrganizationSummary,
  TenantRole,
} from '@/lib/api';
import {
  Building2,
  CheckCircle2,
  AlertCircle,
  Loader2,
  Plus,
  Shield,
  Users,
  Trash2,
  Palette,
} from 'lucide-react';

const COLOR_PRESETS = ['#0F172A', '#0EA5E9', '#4F46E5', '#059669', '#D97706', '#E11D48'];
const SERVICE_TAGS = ['finance', 'hr', 'admin'];
const ROLES: TenantRole[] = ['OWNER', 'ADMIN', 'MEMBER', 'VIEWER'];

export default function OrganizationStudioPage() {
  const [orgs, setOrgs] = useState<OrganizationSummary[]>([]);
  const [selectedOrgId, setSelectedOrgId] = useState<string | null>(null);
  const [details, setDetails] = useState<OrganizationDetails | null>(null);
  const [myPermissions, setMyPermissions] = useState<string[]>([]);

  const [isLoading, setIsLoading] = useState(true);
  const [isSavingBranding, setIsSavingBranding] = useState(false);

  // Create Org
  const [newOrgName, setNewOrgName] = useState('');
  const [isCreatingOrg, setIsCreatingOrg] = useState(false);

  // White-label branding editor fields
  const [brandName, setBrandName] = useState('');
  const [brandLogoUrl, setBrandLogoUrl] = useState('');
  const [brandColor, setBrandColor] = useState('#0F172A');
  const [brandLoginTitle, setBrandLoginTitle] = useState('');
  const [brandRequireMfa, setBrandRequireMfa] = useState(false);

  // Invite member fields
  const [inviteEmail, setInviteEmail] = useState('');
  const [inviteRole, setInviteRole] = useState<TenantRole>('MEMBER');
  const [inviteDepartment, setInviteDepartment] = useState('Finance');
  const [inviteServices, setInviteServices] = useState<string[]>(['finance']);
  const [isInviting, setIsInviting] = useState(false);

  const [feedback, setFeedback] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);

  const loadOrganizations = useCallback(async () => {
    setIsLoading(true);
    try {
      const res = await api.organizations.list();
      const list = res.organizations || [];
      setOrgs(list);
      if (list.length > 0 && !selectedOrgId) {
        setSelectedOrgId(list[0].id);
      }
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Failed to load organizations.');
    } finally {
      setIsLoading(false);
    }
  }, [selectedOrgId]);

  const loadDetails = useCallback(async (orgId: string) => {
    try {
      const res = await api.organizations.getDetails(orgId);
      setDetails(res.organization);
      setMyPermissions(res.myPermissions || []);
      setBrandName(res.organization.name);
      setBrandLogoUrl(res.organization.logoUrl || '');
      setBrandColor(res.organization.primaryColor || '#0F172A');
      setBrandLoginTitle(res.organization.loginTitle || `Sign in to ${res.organization.name}`);
      setBrandRequireMfa(Boolean(res.organization.requireMfa));
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Failed to load organization details.');
    }
  }, []);

  useEffect(() => {
    void loadOrganizations();
  }, [loadOrganizations]);

  useEffect(() => {
    if (selectedOrgId) {
      void loadDetails(selectedOrgId);
    }
  }, [selectedOrgId, loadDetails]);

  const handleCreateOrg = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!newOrgName.trim()) return;
    setIsCreatingOrg(true);
    setError(null);
    setFeedback(null);
    try {
      const res = await api.organizations.create({ name: newOrgName.trim() });
      setNewOrgName('');
      setSelectedOrgId(res.organization.id);
      setFeedback(`Created organization "${res.organization.name}".`);
      await loadOrganizations();
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Failed to create organization.');
    } finally {
      setIsCreatingOrg(false);
    }
  };

  const handleSaveBranding = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!selectedOrgId) return;
    setIsSavingBranding(true);
    setError(null);
    setFeedback(null);
    try {
      await api.organizations.updateBranding(selectedOrgId, {
        name: brandName.trim(),
        logoUrl: brandLogoUrl.trim() ? brandLogoUrl.trim() : null,
        primaryColor: brandColor,
        loginTitle: brandLoginTitle.trim() ? brandLoginTitle.trim() : null,
        requireMfa: brandRequireMfa,
      });
      setFeedback('White-label branding saved to PostgreSQL and MongoDB.');
      await loadDetails(selectedOrgId);
      await loadOrganizations();
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Failed to update branding.');
    } finally {
      setIsSavingBranding(false);
    }
  };

  const toggleInviteService = (svc: string) => {
    setInviteServices((prev) =>
      prev.includes(svc) ? prev.filter((item) => item !== svc) : [...prev, svc]
    );
  };

  const handleInviteMember = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!selectedOrgId || !inviteEmail.trim()) return;
    setIsInviting(true);
    setError(null);
    setFeedback(null);
    try {
      const res = await api.organizations.addMember(selectedOrgId, {
        email: inviteEmail.trim(),
        role: inviteRole,
        department: inviteDepartment.trim() || null,
        allowedServices: inviteServices,
      });
      setInviteEmail('');
      setFeedback(res.message);
      await loadDetails(selectedOrgId);
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Failed to invite member.');
    } finally {
      setIsInviting(false);
    }
  };

  const handleUpdateMemberRole = async (memberUserId: string, role: TenantRole) => {
    if (!selectedOrgId) return;
    setError(null);
    setFeedback(null);
    try {
      await api.organizations.updateMember(selectedOrgId, memberUserId, { role });
      setFeedback('Member role updated.');
      await loadDetails(selectedOrgId);
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Failed to update member.');
    }
  };

  const handleRemoveMember = async (memberUserId: string) => {
    if (!selectedOrgId) return;
    setError(null);
    setFeedback(null);
    try {
      await api.organizations.removeMember(selectedOrgId, memberUserId);
      setFeedback('Member removed.');
      await loadDetails(selectedOrgId);
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Failed to remove member.');
    }
  };

  const canUpdateBranding = myPermissions.includes('org:update');
  const canInvite = myPermissions.includes('member:invite');
  const canEditRoles = myPermissions.includes('member:update_role');
  const canRemove = myPermissions.includes('member:remove');

  return (
    <PortalShell
      title="White-Label Studio & Organization RBAC"
      subtitle="Customize your hosted SSO login branding with live preview and manage tenant department claims."
    >
      {feedback && (
        <div className="p-3 rounded-xl bg-emerald-50 border border-emerald-200 flex items-center gap-2 text-xs text-emerald-700">
          <CheckCircle2 className="w-4 h-4 shrink-0" />
          <span>{feedback}</span>
        </div>
      )}

      {error && (
        <div className="p-3 rounded-xl bg-red-50 border border-red-200 flex items-center gap-2 text-xs text-red-700">
          <AlertCircle className="w-4 h-4 shrink-0" />
          <span>{error}</span>
        </div>
      )}

      {/* Tenant Selector & New Org */}
      <div className="flex flex-col md:flex-row md:items-center justify-between gap-3 p-4 rounded-xl bg-slate-50/70 border border-slate-200/80">
        <div className="flex flex-wrap items-center gap-2">
          {isLoading ? (
            <Loader2 className="w-4 h-4 animate-spin text-slate-500" />
          ) : (
            orgs.map((org) => (
              <button
                key={org.id}
                type="button"
                onClick={() => setSelectedOrgId(org.id)}
                className={`inline-flex items-center gap-2 px-3 py-1.5 rounded-lg text-xs font-medium border transition-colors ${
                  selectedOrgId === org.id
                    ? 'bg-slate-900 text-white border-slate-900'
                    : 'bg-white text-slate-700 border-slate-200 hover:bg-slate-50'
                }`}
              >
                <Building2 className="w-3.5 h-3.5" />
                <span>{org.name}</span>
              </button>
            ))
          )}
        </div>

        <form onSubmit={handleCreateOrg} className="flex items-center gap-2">
          <input
            type="text"
            value={newOrgName}
            onChange={(e) => setNewOrgName(e.target.value)}
            placeholder="New org name..."
            className="px-3 py-1.5 text-xs rounded-lg border border-slate-200 bg-white focus:outline-none"
          />
          <button
            type="submit"
            disabled={isCreatingOrg || !newOrgName.trim()}
            className="inline-flex items-center gap-1 px-3 py-1.5 rounded-lg bg-slate-900 text-white text-xs font-semibold hover:bg-slate-800 disabled:opacity-50"
          >
            <Plus className="w-3.5 h-3.5" />
            <span>Create</span>
          </button>
        </form>
      </div>

      {details && (
        <div className="space-y-6">
          {/* Customizer + Live Preview */}
          <div className="grid grid-cols-1 lg:grid-cols-2 gap-6">
            <form
              onSubmit={handleSaveBranding}
              className="p-5 rounded-xl border border-slate-200/80 bg-white space-y-4"
            >
              <div className="flex items-center gap-2 pb-3 border-b border-slate-100">
                <Palette className="w-4 h-4 text-slate-700" />
                <h2 className="text-sm font-semibold text-slate-900">Branding Customizer</h2>
              </div>

              <div>
                <label className="block text-xs font-medium text-slate-700 mb-1">Organization Name</label>
                <input
                  type="text"
                  disabled={!canUpdateBranding}
                  value={brandName}
                  onChange={(e) => setBrandName(e.target.value)}
                  className="w-full px-3 py-2 text-xs rounded-lg border border-slate-200 disabled:bg-slate-50"
                />
              </div>

              <div>
                <label className="block text-xs font-medium text-slate-700 mb-1">Hosted Login Title</label>
                <input
                  type="text"
                  disabled={!canUpdateBranding}
                  value={brandLoginTitle}
                  onChange={(e) => setBrandLoginTitle(e.target.value)}
                  placeholder="Sign in to Org A Workspace"
                  className="w-full px-3 py-2 text-xs rounded-lg border border-slate-200 disabled:bg-slate-50"
                />
              </div>

              <div>
                <label className="block text-xs font-medium text-slate-700 mb-1">Logo URL</label>
                <input
                  type="url"
                  disabled={!canUpdateBranding}
                  value={brandLogoUrl}
                  onChange={(e) => setBrandLogoUrl(e.target.value)}
                  placeholder="https://..."
                  className="w-full px-3 py-2 text-xs rounded-lg border border-slate-200 disabled:bg-slate-50"
                />
              </div>

              <div>
                <label className="block text-xs font-medium text-slate-700 mb-1.5">Primary Brand Color</label>
                <div className="flex flex-wrap items-center gap-2">
                  <input
                    type="color"
                    disabled={!canUpdateBranding}
                    value={brandColor}
                    onChange={(e) => setBrandColor(e.target.value)}
                    className="h-8 w-10 rounded border border-slate-200 cursor-pointer"
                  />
                  <input
                    type="text"
                    disabled={!canUpdateBranding}
                    value={brandColor}
                    onChange={(e) => setBrandColor(e.target.value)}
                    className="w-24 px-2.5 py-1.5 font-mono text-xs rounded-lg border border-slate-200"
                  />
                  {COLOR_PRESETS.map((c) => (
                    <button
                      key={c}
                      type="button"
                      disabled={!canUpdateBranding}
                      onClick={() => setBrandColor(c)}
                      style={{ backgroundColor: c }}
                      className={`w-6 h-6 rounded-full border-2 ${
                        brandColor.toUpperCase() === c ? 'border-slate-900 scale-110' : 'border-white'
                      } shadow-sm`}
                    />
                  ))}
                </div>
              </div>

              <label className="flex items-center justify-between p-3 rounded-xl bg-slate-50 border border-slate-200/80 cursor-pointer">
                <div>
                  <span className="text-xs font-medium text-slate-900 block">Require MFA (TOTP)</span>
                  <span className="text-[11px] text-slate-500">
                    Signal SSO screens to enforce authenticator verification
                  </span>
                </div>
                <input
                  type="checkbox"
                  disabled={!canUpdateBranding}
                  checked={brandRequireMfa}
                  onChange={(e) => setBrandRequireMfa(e.target.checked)}
                  className="h-4 w-4 rounded border-slate-300 text-slate-900"
                />
              </label>

              {canUpdateBranding && (
                <button
                  type="submit"
                  disabled={isSavingBranding}
                  className="inline-flex items-center gap-2 px-4 py-2 rounded-lg bg-slate-900 hover:bg-slate-800 text-white text-xs font-semibold disabled:opacity-50"
                >
                  {isSavingBranding && <Loader2 className="w-3.5 h-3.5 animate-spin" />}
                  <span>Save Branding</span>
                </button>
              )}
            </form>

            {/* Real-Time Interactive Preview */}
            <div className="p-5 rounded-xl border border-slate-200/80 bg-slate-50/70 flex flex-col justify-between gap-4">
              <div className="flex items-center justify-between">
                <span className="text-[11px] font-semibold uppercase tracking-wider text-slate-500">
                  Live /sso/login Preview
                </span>
                <span className="font-mono text-[11px] text-slate-400">?org={details.slug}</span>
              </div>

              <div className="bg-white border border-slate-200/80 rounded-2xl shadow-card overflow-hidden max-w-xs w-full mx-auto">
                <div className="h-1.5 w-full" style={{ backgroundColor: brandColor }} />
                <div className="p-5 space-y-4">
                  <div className="text-center space-y-1.5">
                    {brandLogoUrl ? (
                      // eslint-disable-next-line @next/next/no-img-element
                      <img
                        src={brandLogoUrl}
                        alt={brandName}
                        className="w-9 h-9 rounded-lg mx-auto object-cover border border-slate-200"
                      />
                    ) : (
                      <div
                        className="w-9 h-9 rounded-lg mx-auto text-white flex items-center justify-center text-xs font-bold"
                        style={{ backgroundColor: brandColor }}
                      >
                        {brandName.slice(0, 2).toUpperCase()}
                      </div>
                    )}
                    <p className="text-sm font-semibold text-slate-900">
                      {brandLoginTitle || `Sign in to ${brandName}`}
                    </p>
                    <p className="text-[11px] text-slate-500">
                      {brandRequireMfa ? 'MFA enforcement enabled' : `Workspace: ${brandName}`}
                    </p>
                  </div>

                  <div className="space-y-2">
                    <div className="h-8 rounded-lg border border-slate-200 bg-slate-50 px-2.5 flex items-center text-[11px] text-slate-400">
                      you@{details.slug}.com
                    </div>
                    <div className="h-8 rounded-lg border border-slate-200 bg-slate-50 px-2.5 flex items-center text-[11px] text-slate-400">
                      ••••••••••••
                    </div>
                    <div
                      className="h-8 rounded-lg text-white text-xs font-semibold flex items-center justify-center"
                      style={{ backgroundColor: brandColor }}
                    >
                      Continue
                    </div>
                  </div>
                </div>
                <div className="px-4 py-2 bg-slate-50 border-t border-slate-100 flex items-center justify-center gap-1 text-[10px] text-slate-400">
                  <Shield className="w-3 h-3" />
                  <span>Secured by IdentityHub</span>
                </div>
              </div>
            </div>
          </div>

          {/* Organization Members & Department/Services */}
          <div className="p-5 rounded-xl border border-slate-200/80 bg-white space-y-4">
            <div className="flex items-center justify-between pb-3 border-b border-slate-100">
              <div className="flex items-center gap-2">
                <Users className="w-4 h-4 text-slate-700" />
                <h2 className="text-sm font-semibold text-slate-900">
                  Members &amp; Service Access ({details.members.length})
                </h2>
              </div>
            </div>

            {canInvite && (
              <form
                onSubmit={handleInviteMember}
                className="p-4 rounded-xl bg-slate-50 border border-slate-200/80 grid grid-cols-1 md:grid-cols-4 gap-3 items-end"
              >
                <div>
                  <label className="block text-[11px] font-medium text-slate-700 mb-1">User Email</label>
                  <input
                    type="email"
                    required
                    value={inviteEmail}
                    onChange={(e) => setInviteEmail(e.target.value)}
                    placeholder="user@company.com"
                    className="w-full px-2.5 py-1.5 text-xs rounded-lg border border-slate-200 bg-white"
                  />
                </div>
                <div>
                  <label className="block text-[11px] font-medium text-slate-700 mb-1">Role</label>
                  <select
                    value={inviteRole}
                    onChange={(e) => setInviteRole(e.target.value as TenantRole)}
                    className="w-full px-2.5 py-1.5 text-xs rounded-lg border border-slate-200 bg-white"
                  >
                    {ROLES.map((r) => (
                      <option key={r} value={r}>
                        {r}
                      </option>
                    ))}
                  </select>
                </div>
                <div>
                  <label className="block text-[11px] font-medium text-slate-700 mb-1">Department</label>
                  <input
                    type="text"
                    value={inviteDepartment}
                    onChange={(e) => setInviteDepartment(e.target.value)}
                    placeholder="Finance"
                    className="w-full px-2.5 py-1.5 text-xs rounded-lg border border-slate-200 bg-white"
                  />
                </div>
                <div className="space-y-1">
                  <div className="flex flex-wrap gap-1">
                    {SERVICE_TAGS.map((svc) => (
                      <button
                        key={svc}
                        type="button"
                        onClick={() => toggleInviteService(svc)}
                        className={`px-2 py-0.5 rounded text-[10px] font-mono border ${
                          inviteServices.includes(svc)
                            ? 'bg-slate-900 text-white border-slate-900'
                            : 'bg-white text-slate-600 border-slate-200'
                        }`}
                      >
                        {svc}
                      </button>
                    ))}
                  </div>
                  <button
                    type="submit"
                    disabled={isInviting}
                    className="w-full py-1.5 px-3 rounded-lg bg-slate-900 text-white text-xs font-semibold hover:bg-slate-800 disabled:opacity-50"
                  >
                    {isInviting ? 'Adding...' : 'Add Member'}
                  </button>
                </div>
              </form>
            )}

            <div className="divide-y divide-slate-100 border border-slate-200/80 rounded-xl">
              {details.members.map((m) => (
                <div
                  key={m.id}
                  className="p-3.5 flex flex-col sm:flex-row sm:items-center justify-between gap-3 text-xs"
                >
                  <div>
                    <p className="font-semibold text-slate-900">
                      {m.firstName} {m.lastName}
                    </p>
                    <div className="flex flex-wrap items-center gap-2 mt-0.5">
                      <span className="font-mono text-[11px] text-slate-500">{m.email}</span>
                      {m.department && (
                        <span className="px-1.5 py-0.5 rounded bg-slate-100 text-slate-600 text-[10px]">
                          {m.department}
                        </span>
                      )}
                      {(m.allowedServices || []).map((svc) => (
                        <span
                          key={svc}
                          className="px-1.5 py-0.5 rounded bg-emerald-50 text-emerald-700 border border-emerald-200 font-mono text-[10px]"
                        >
                          {svc}
                        </span>
                      ))}
                    </div>
                  </div>

                  <div className="flex items-center gap-2">
                    {canEditRoles ? (
                      <select
                        value={m.role}
                        onChange={(e) => handleUpdateMemberRole(m.userId, e.target.value as TenantRole)}
                        className="px-2 py-1 rounded-lg border border-slate-200 text-xs font-medium bg-white"
                      >
                        {ROLES.map((r) => (
                          <option key={r} value={r}>
                            {r}
                          </option>
                        ))}
                      </select>
                    ) : (
                      <span className="px-2 py-0.5 rounded bg-slate-100 text-slate-700 text-[10px] font-semibold">
                        {m.role}
                      </span>
                    )}
                    {canRemove && (
                      <button
                        type="button"
                        onClick={() => handleRemoveMember(m.userId)}
                        className="p-1.5 rounded-lg text-slate-400 hover:text-red-600 hover:bg-red-50"
                      >
                        <Trash2 className="w-3.5 h-3.5" />
                      </button>
                    )}
                  </div>
                </div>
              ))}
            </div>
          </div>
        </div>
      )}
    </PortalShell>
  );
}
