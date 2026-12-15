'use client';

import React, { useEffect, useState, useCallback } from 'react';
import {
  api,
  OrganizationDetails,
  OrganizationItem,
  TenantRole,
} from '../../lib/api';
import { useAuth } from '../../context/AuthContext';
import {
  Building2,
  Plus,
  Users,
  ShieldCheck,
  Loader2,
  AlertCircle,
  CheckCircle2,
  Trash2,
} from 'lucide-react';

const TENANT_ROLES: TenantRole[] = ['OWNER', 'ADMIN', 'MEMBER', 'VIEWER'];

export default function OrganizationsPage() {
  const { user } = useAuth();
  const [organizations, setOrganizations] = useState<OrganizationItem[]>([]);
  const [selectedOrgId, setSelectedOrgId] = useState<string | null>(null);
  const [selectedDetails, setSelectedDetails] = useState<OrganizationDetails | null>(null);
  const [myRole, setMyRole] = useState<TenantRole | null>(null);
  const [myPermissions, setMyPermissions] = useState<string[]>([]);

  const [isLoading, setIsLoading] = useState(true);
  const [isDetailsLoading, setIsDetailsLoading] = useState(false);

  // Create org form
  const [newOrgName, setNewOrgName] = useState('');
  const [isCreating, setIsCreating] = useState(false);

  // Add member form
  const [inviteEmail, setInviteEmail] = useState('');
  const [inviteRole, setInviteRole] = useState<TenantRole>('MEMBER');
  const [isInviting, setIsInviting] = useState(false);

  const [feedback, setFeedback] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);

  const loadOrganizations = useCallback(async () => {
    setIsLoading(true);
    try {
      const res = await api.organizations.list();
      const orgs = res.organizations || [];
      setOrganizations(orgs);
      if (orgs.length > 0 && !selectedOrgId) {
        setSelectedOrgId(orgs[0].id);
      }
    } catch (err: any) {
      setError(err.message || 'Failed to load organizations.');
    } finally {
      setIsLoading(false);
    }
  }, [selectedOrgId]);

  const loadDetails = useCallback(async (orgId: string) => {
    setIsDetailsLoading(true);
    try {
      const res = await api.organizations.getDetails(orgId);
      setSelectedDetails(res.organization);
      setMyRole(res.myRole);
      setMyPermissions(res.myPermissions || []);
    } catch (err: any) {
      setError(err.message || 'Failed to load organization details.');
      setSelectedDetails(null);
    } finally {
      setIsDetailsLoading(false);
    }
  }, []);

  useEffect(() => {
    if (user) {
      loadOrganizations();
    }
  }, [user, loadOrganizations]);

  useEffect(() => {
    if (selectedOrgId) {
      loadDetails(selectedOrgId);
    } else {
      setSelectedDetails(null);
      setMyRole(null);
      setMyPermissions([]);
    }
  }, [selectedOrgId, loadDetails]);

  const handleCreateOrg = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!newOrgName.trim()) return;
    setIsCreating(true);
    setError(null);
    setFeedback(null);
    try {
      const res = await api.organizations.create({ name: newOrgName.trim() });
      setNewOrgName('');
      setFeedback(`Organization "${res.organization.name}" created with you as OWNER.`);
      setSelectedOrgId(res.organization.id);
      await loadOrganizations();
    } catch (err: any) {
      setError(err.message || 'Failed to create organization.');
    } finally {
      setIsCreating(false);
    }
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
      });
      setInviteEmail('');
      setFeedback(res.message || 'Member added.');
      await loadDetails(selectedOrgId);
      await loadOrganizations();
    } catch (err: any) {
      setError(err.message || 'Failed to add member.');
    } finally {
      setIsInviting(false);
    }
  };

  const handleRoleChange = async (memberUserId: string, role: TenantRole) => {
    if (!selectedOrgId) return;
    setError(null);
    setFeedback(null);
    try {
      const res = await api.organizations.updateMemberRole(selectedOrgId, memberUserId, role);
      setFeedback(res.message || 'Role updated.');
      await loadDetails(selectedOrgId);
    } catch (err: any) {
      setError(err.message || 'Failed to update role.');
    }
  };

  const handleRemoveMember = async (memberUserId: string) => {
    if (!selectedOrgId) return;
    setError(null);
    setFeedback(null);
    try {
      const res = await api.organizations.removeMember(selectedOrgId, memberUserId);
      setFeedback(res.message || 'Member removed.');
      await loadDetails(selectedOrgId);
      await loadOrganizations();
    } catch (err: any) {
      setError(err.message || 'Failed to remove member.');
    }
  };

  const canInvite = myPermissions.includes('member:invite');
  const canUpdateRole = myPermissions.includes('member:update_role');
  const canRemove = myPermissions.includes('member:remove');

  return (
    <div className="space-y-6 max-w-5xl">
      <div className="pb-4 border-b border-slate-200">
        <h1 className="text-2xl font-bold tracking-tight text-slate-900">Organizations &amp; Tenant RBAC</h1>
        <p className="text-xs text-slate-500 mt-1">
          Tenant-isolated workspaces with Role-Based Access Control (OWNER, ADMIN, MEMBER, VIEWER).
        </p>
      </div>

      {feedback && (
        <div className="p-3 bg-emerald-50 border border-emerald-200 rounded-lg flex items-center space-x-2 text-emerald-800 text-xs">
          <CheckCircle2 className="w-4 h-4 text-emerald-600 flex-shrink-0" />
          <span>{feedback}</span>
        </div>
      )}

      {error && (
        <div className="p-3 bg-red-50 border border-red-200 rounded-lg flex items-center space-x-2 text-red-800 text-xs">
          <AlertCircle className="w-4 h-4 text-red-600 flex-shrink-0" />
          <span>{error}</span>
        </div>
      )}

      {/* Create Organization Card */}
      <div className="bg-white rounded-xl border border-slate-200 shadow-sm p-5">
        <form onSubmit={handleCreateOrg} className="flex flex-col sm:flex-row gap-3 items-end">
          <div className="flex-1 w-full">
            <label htmlFor="orgName" className="block text-xs font-semibold text-slate-700 mb-1">
              Create New Organization Tenant
            </label>
            <input
              id="orgName"
              type="text"
              required
              value={newOrgName}
              onChange={(e) => setNewOrgName(e.target.value)}
              placeholder="Acme Security Corp"
              className="w-full px-3 py-2 border border-slate-300 rounded-md text-sm focus:outline-none focus:ring-2 focus:ring-indigo-500"
            />
          </div>
          <button
            type="submit"
            disabled={isCreating}
            className="px-4 py-2 bg-indigo-600 hover:bg-indigo-700 text-white rounded-md text-xs font-semibold shadow-sm transition-colors disabled:opacity-50 inline-flex items-center space-x-1.5"
          >
            {isCreating ? <Loader2 className="w-3.5 h-3.5 animate-spin" /> : <Plus className="w-3.5 h-3.5" />}
            <span>Create Organization</span>
          </button>
        </form>
      </div>

      <div className="grid grid-cols-1 lg:grid-cols-3 gap-6">
        {/* Organization List */}
        <div className="bg-white rounded-xl border border-slate-200 shadow-sm overflow-hidden">
          <div className="p-4 border-b border-slate-100 flex items-center justify-between">
            <h2 className="text-sm font-bold text-slate-900 flex items-center space-x-2">
              <Building2 className="w-4 h-4 text-indigo-600" />
              <span>Your Tenants</span>
            </h2>
            <span className="text-xs text-slate-500">{organizations.length}</span>
          </div>

          {isLoading ? (
            <div className="py-10 flex justify-center">
              <Loader2 className="w-6 h-6 text-indigo-600 animate-spin" />
            </div>
          ) : organizations.length === 0 ? (
            <div className="p-6 text-center text-xs text-slate-500">
              You do not belong to any organization tenant yet. Create one above to get started.
            </div>
          ) : (
            <div className="divide-y divide-slate-100">
              {organizations.map((org) => {
                const isSelected = org.id === selectedOrgId;
                return (
                  <button
                    key={org.id}
                    type="button"
                    onClick={() => setSelectedOrgId(org.id)}
                    className={`w-full text-left p-4 transition-colors ${
                      isSelected ? 'bg-indigo-50/70' : 'hover:bg-slate-50'
                    }`}
                  >
                    <div className="flex items-center justify-between">
                      <span className="text-xs font-bold text-slate-900">{org.name}</span>
                      <span className="px-2 py-0.5 rounded text-[10px] font-bold bg-indigo-100 text-indigo-700">
                        {org.role}
                      </span>
                    </div>
                    <p className="text-[11px] text-slate-500 font-mono mt-0.5">{org.slug}</p>
                  </button>
                );
              })}
            </div>
          )}
        </div>

        {/* Selected Tenant RBAC & Members */}
        <div className="lg:col-span-2 bg-white rounded-xl border border-slate-200 shadow-sm overflow-hidden">
          {!selectedOrgId ? (
            <div className="p-10 text-center text-xs text-slate-500">
              Select an organization to inspect RBAC permissions and manage tenant members.
            </div>
          ) : isDetailsLoading ? (
            <div className="py-12 flex justify-center">
              <Loader2 className="w-6 h-6 text-indigo-600 animate-spin" />
            </div>
          ) : selectedDetails ? (
            <div className="p-6 space-y-6">
              <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-2 pb-4 border-b border-slate-100">
                <div>
                  <h2 className="text-base font-bold text-slate-900">{selectedDetails.name}</h2>
                  <p className="text-[11px] font-mono text-slate-500">
                    Tenant ID: {selectedDetails.id}
                  </p>
                </div>
                <div className="flex items-center space-x-2">
                  <ShieldCheck className="w-4 h-4 text-indigo-600" />
                  <span className="text-xs font-semibold text-slate-700">Your Role:</span>
                  <span className="px-2 py-0.5 rounded text-[11px] font-bold bg-indigo-100 text-indigo-700">
                    {myRole}
                  </span>
                </div>
              </div>

              <div>
                <p className="text-[11px] font-semibold text-slate-500 uppercase tracking-wider mb-2">
                  Granted Tenant Permissions
                </p>
                <div className="flex flex-wrap gap-1.5">
                  {myPermissions.map((perm) => (
                    <span
                      key={perm}
                      className="px-2 py-0.5 rounded bg-slate-100 text-slate-700 font-mono text-[10px]"
                    >
                      {perm}
                    </span>
                  ))}
                </div>
              </div>

              {canInvite && (
                <form
                  onSubmit={handleInviteMember}
                  className="p-4 bg-slate-50 border border-slate-200 rounded-lg flex flex-col sm:flex-row gap-3 items-end"
                >
                  <div className="flex-1 w-full">
                    <label htmlFor="inviteEmail" className="block text-xs font-semibold text-slate-700 mb-1">
                      Add Member by Email
                    </label>
                    <input
                      id="inviteEmail"
                      type="email"
                      required
                      value={inviteEmail}
                      onChange={(e) => setInviteEmail(e.target.value)}
                      placeholder="colleague@company.com"
                      className="w-full px-3 py-1.5 border border-slate-300 rounded-md text-xs bg-white focus:outline-none focus:ring-2 focus:ring-indigo-500"
                    />
                  </div>
                  <div>
                    <label htmlFor="inviteRole" className="block text-xs font-semibold text-slate-700 mb-1">
                      Tenant Role
                    </label>
                    <select
                      id="inviteRole"
                      value={inviteRole}
                      onChange={(e) => setInviteRole(e.target.value as TenantRole)}
                      className="px-3 py-1.5 border border-slate-300 rounded-md text-xs bg-white focus:outline-none focus:ring-2 focus:ring-indigo-500"
                    >
                      {TENANT_ROLES.map((r) => (
                        <option key={r} value={r}>
                          {r}
                        </option>
                      ))}
                    </select>
                  </div>
                  <button
                    type="submit"
                    disabled={isInviting}
                    className="px-3.5 py-1.5 bg-indigo-600 hover:bg-indigo-700 text-white rounded-md text-xs font-semibold shadow-sm transition-colors disabled:opacity-50"
                  >
                    {isInviting ? 'Adding...' : 'Add Member'}
                  </button>
                </form>
              )}

              <div className="space-y-2">
                <h3 className="text-xs font-bold text-slate-900 flex items-center space-x-1.5">
                  <Users className="w-3.5 h-3.5 text-indigo-600" />
                  <span>Tenant Members ({selectedDetails.members.length})</span>
                </h3>
                <div className="divide-y divide-slate-100 border border-slate-200 rounded-lg">
                  {selectedDetails.members.map((m) => (
                    <div key={m.id} className="p-3 flex items-center justify-between gap-3 text-xs">
                      <div>
                        <p className="font-semibold text-slate-900">
                          {m.firstName} {m.lastName}
                        </p>
                        <p className="text-[11px] font-mono text-slate-500">{m.email}</p>
                      </div>
                      <div className="flex items-center space-x-2">
                        {canUpdateRole ? (
                          <select
                            value={m.role}
                            onChange={(e) => handleRoleChange(m.userId, e.target.value as TenantRole)}
                            className="px-2 py-1 border border-slate-300 rounded text-[11px] font-semibold bg-white"
                          >
                            {TENANT_ROLES.map((r) => (
                              <option key={r} value={r}>
                                {r}
                              </option>
                            ))}
                          </select>
                        ) : (
                          <span className="px-2 py-0.5 rounded bg-slate-100 text-slate-700 text-[10px] font-bold">
                            {m.role}
                          </span>
                        )}
                        {canRemove && (
                          <button
                            type="button"
                            onClick={() => handleRemoveMember(m.userId)}
                            title="Remove member"
                            className="p-1.5 text-slate-400 hover:text-red-600 hover:bg-red-50 rounded transition-colors"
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
          ) : null}
        </div>
      </div>
    </div>
  );
}
