'use client';

import React, { useState } from 'react';
import { Check, Loader2, Pencil, Plus, Trash2, UserPlus, X } from 'lucide-react';
import { IdentityHubMark, useToast } from '@identityhub/ui';
import { adminApi, type SuperAdminProfile, type SuperAdminRole } from '@/lib/api';

interface SuperAdminDirectorySectionProps {
  currentAdmin: SuperAdminProfile;
  superAdmins: SuperAdminProfile[];
  onReload: () => Promise<void>;
}

function roleBadgeClass(role: SuperAdminRole): string {
  if (role === 'SUPERADMIN') {
    return 'bg-[#6C47FF]/10 text-[#6C47FF] border-[#6C47FF]/25';
  }
  if (role === 'MANAGER') {
    return 'bg-amber-50 text-amber-700 border-amber-200';
  }
  return 'bg-[#F6F6F6] text-[#71717A] border-[#E4E4E7]';
}

export function SuperAdminDirectorySection({
  currentAdmin,
  superAdmins,
  onReload,
}: SuperAdminDirectorySectionProps) {
  const { notify } = useToast();
  const isFullSuperAdmin = currentAdmin.role === 'SUPERADMIN';

  const [showCreateForm, setShowCreateForm] = useState(false);
  const [creating, setCreating] = useState(false);
  const [firstName, setFirstName] = useState('');
  const [lastName, setLastName] = useState('');
  const [email, setEmail] = useState('');
  const [password, setPassword] = useState('');
  const [role, setRole] = useState<SuperAdminRole>('VIEWER');
  const [editingEmailId, setEditingEmailId] = useState<string | null>(null);
  const [editingEmailVal, setEditingEmailVal] = useState('');
  const [savingEmailId, setSavingEmailId] = useState<string | null>(null);

  const activeSuperAdminCount = superAdmins.filter(
    (s) => s.role === 'SUPERADMIN' && s.status === 'ACTIVE'
  ).length;

  const handleCreate = async (e: React.FormEvent) => {
    e.preventDefault();
    setCreating(true);
    try {
      const res = await adminApi.createSuperAdmin({
        firstName: firstName.trim(),
        lastName: lastName.trim(),
        email: email.trim(),
        password,
        role,
      });
      notify(res.message || 'Superadmin account created.', 'success');
      setFirstName('');
      setLastName('');
      setEmail('');
      setPassword('');
      setRole('VIEWER');
      setShowCreateForm(false);
      await onReload();
    } catch (err) {
      notify(err instanceof Error ? err.message : 'Unable to add superadmin user.', 'error');
    } finally {
      setCreating(false);
    }
  };

  return (
    <div className="space-y-4">
      <div className="bg-white border border-[#E4E4E7] rounded-[14px] p-5 flex flex-wrap items-center justify-between gap-4 shadow-2xs">
        <div className="space-y-1">
          <div className="flex items-center gap-2">
            <IdentityHubMark className="w-5 h-5" />
            <h2 className="text-sm font-semibold text-[#18181B]">
              Isolated Superadmin Directory (<code className="font-mono">superadmin_users</code>)
            </h2>
          </div>
          <p className="text-xs text-[#71717A]">
            <strong className="text-[#18181B]">VIEWER</strong>: read-only ·{' '}
            <strong className="text-[#18181B]">MANAGER</strong>: manage platform users, orgs, clients &amp; sync ·{' '}
            <strong className="text-[#18181B]">SUPERADMIN</strong>: full access including directory governance.
          </p>
        </div>

        {isFullSuperAdmin && (
          <button
            type="button"
            onClick={() => setShowCreateForm((v) => !v)}
            className="inline-flex items-center gap-1.5 px-3.5 py-2 rounded-lg bg-[#6C47FF] hover:bg-[#5935E8] text-white text-xs font-semibold transition-colors"
          >
            {showCreateForm ? <X className="w-3.5 h-3.5" /> : <Plus className="w-3.5 h-3.5" />}
            <span>{showCreateForm ? 'Cancel' : 'Add superadmin user'}</span>
          </button>
        )}
      </div>

      {isFullSuperAdmin && showCreateForm && (
        <form
          onSubmit={handleCreate}
          className="bg-white border border-[#E4E4E7] rounded-[14px] p-5 space-y-4 shadow-2xs"
        >
          <div className="flex items-center gap-2 text-xs font-semibold text-[#18181B]">
            <UserPlus className="w-4 h-4 text-[#6C47FF]" />
            <span>Create Directory Account in superadmin_users</span>
          </div>

          <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-5 gap-3 text-xs">
            <input
              type="text"
              required
              value={firstName}
              onChange={(e) => setFirstName(e.target.value)}
              placeholder="First name"
              className="px-3 py-2 rounded-lg border border-[#E4E4E7] bg-white"
            />
            <input
              type="text"
              required
              value={lastName}
              onChange={(e) => setLastName(e.target.value)}
              placeholder="Last name"
              className="px-3 py-2 rounded-lg border border-[#E4E4E7] bg-white"
            />
            <input
              type="email"
              required
              value={email}
              onChange={(e) => setEmail(e.target.value)}
              placeholder="operator@company.com"
              className="px-3 py-2 rounded-lg border border-[#E4E4E7] bg-white"
            />
            <input
              type="password"
              required
              value={password}
              onChange={(e) => setPassword(e.target.value)}
              placeholder="Strong password (8+ chars, Aa1!)"
              className="px-3 py-2 rounded-lg border border-[#E4E4E7] bg-white"
            />
            <select
              value={role}
              onChange={(e) => setRole(e.target.value as SuperAdminRole)}
              className="px-3 py-2 rounded-lg border border-[#E4E4E7] bg-white font-medium"
            >
              <option value="VIEWER">VIEWER (Read-only)</option>
              <option value="MANAGER">MANAGER (Operations)</option>
              <option value="SUPERADMIN">SUPERADMIN (Full Access)</option>
            </select>
          </div>

          <div className="flex items-center justify-end gap-2">
            <button
              type="submit"
              disabled={creating}
              className="inline-flex items-center gap-1.5 px-4 py-2 rounded-lg bg-[#6C47FF] hover:bg-[#5935E8] text-white text-xs font-semibold disabled:opacity-50"
            >
              {creating && <Loader2 className="w-3.5 h-3.5 animate-spin" />}
              <span>{creating ? 'Adding...' : 'Save directory user'}</span>
            </button>
          </div>
        </form>
      )}

      <div className="bg-white border border-[#E4E4E7] rounded-[14px] overflow-x-auto shadow-2xs">
        <table className="w-full text-left border-collapse text-xs">
          <thead>
            <tr className="border-b border-[#E4E4E7] bg-[#FAFAFA] text-[11px] font-semibold uppercase text-[#71717A]">
              <th className="py-3 px-4">Operator</th>
              <th className="py-3 px-4">Role</th>
              <th className="py-3 px-4">Status</th>
              <th className="py-3 px-4">Last Login</th>
              {isFullSuperAdmin && <th className="py-3 px-4 text-right">Actions</th>}
            </tr>
          </thead>
          <tbody className="divide-y divide-[#E4E4E7]">
            {superAdmins.map((sa) => {
              const isSelf = sa.id === currentAdmin.id;
              const isOnlyActiveSuperAdmin =
                sa.role === 'SUPERADMIN' && sa.status === 'ACTIVE' && activeSuperAdminCount <= 1;
              const disableDemoteOrRemove = isSelf || isOnlyActiveSuperAdmin;

              return (
                <tr key={sa.id} className="hover:bg-[#FAFAFA]">
                  <td className="py-3 px-4">
                    <div className="flex items-center gap-2">
                      <p className="font-semibold text-[#18181B]">
                        {sa.firstName} {sa.lastName}
                      </p>
                      {isSelf && (
                        <span className="px-1.5 py-0.5 rounded bg-[#F6F6F6] border border-[#E4E4E7] text-[10px] text-[#71717A]">
                          You
                        </span>
                      )}
                    </div>
                    {isFullSuperAdmin && editingEmailId === sa.id ? (
                      <form
                        onSubmit={async (e) => {
                          e.preventDefault();
                          setSavingEmailId(sa.id);
                          try {
                            await adminApi.updateSuperAdminEmail(sa.id, editingEmailVal.trim());
                            notify('Directory email updated.', 'success');
                            setEditingEmailId(null);
                            await onReload();
                          } catch (err) {
                            notify(err instanceof Error ? err.message : 'Unable to update email.', 'error');
                          } finally {
                            setSavingEmailId(null);
                          }
                        }}
                        className="mt-1 flex items-center gap-1.5"
                      >
                        <input
                          type="email"
                          required
                          value={editingEmailVal}
                          onChange={(e) => setEditingEmailVal(e.target.value)}
                          className="px-2 py-1 rounded border border-[#E4E4E7] bg-white text-[11px] w-48"
                        />
                        <button
                          type="submit"
                          disabled={savingEmailId === sa.id}
                          aria-label="Save email"
                          className="p-1 rounded border border-emerald-200 text-[#16A34A] hover:bg-emerald-50"
                        >
                          {savingEmailId === sa.id ? (
                            <Loader2 className="w-3 h-3 animate-spin" />
                          ) : (
                            <Check className="w-3 h-3" />
                          )}
                        </button>
                        <button
                          type="button"
                          onClick={() => setEditingEmailId(null)}
                          aria-label="Cancel email edit"
                          className="p-1 rounded border border-[#E4E4E7] text-[#71717A] hover:bg-[#EFEFEF]"
                        >
                          <X className="w-3 h-3" />
                        </button>
                      </form>
                    ) : (
                      <div className="flex items-center gap-1.5">
                        <p className="text-[11px] text-[#71717A]">{sa.email}</p>
                        {isFullSuperAdmin && (
                          <button
                            type="button"
                            onClick={() => {
                              setEditingEmailId(sa.id);
                              setEditingEmailVal(sa.email);
                            }}
                            title="Change email address"
                            aria-label={`Change email for ${sa.email}`}
                            className="p-0.5 text-[#71717A] hover:text-[#6C47FF]"
                          >
                            <Pencil className="w-3 h-3" />
                          </button>
                        )}
                      </div>
                    )}
                  </td>
                  <td className="py-3 px-4">
                    {isFullSuperAdmin && !disableDemoteOrRemove ? (
                      <select
                        value={sa.role}
                        onChange={async (e) => {
                          try {
                            await adminApi.updateSuperAdminRole(
                              sa.id,
                              e.target.value as SuperAdminRole
                            );
                            notify('Superadmin role updated.', 'success');
                            await onReload();
                          } catch (err) {
                            notify(err instanceof Error ? err.message : 'Failed to update role.', 'error');
                          }
                        }}
                        className="px-2 py-1 rounded border border-[#E4E4E7] bg-white text-xs font-medium"
                      >
                        <option value="VIEWER">VIEWER</option>
                        <option value="MANAGER">MANAGER</option>
                        <option value="SUPERADMIN">SUPERADMIN</option>
                      </select>
                    ) : (
                      <span
                        className={`px-2 py-0.5 rounded text-[10px] font-semibold border ${roleBadgeClass(
                          sa.role
                        )}`}
                      >
                        {sa.role}
                      </span>
                    )}
                  </td>
                  <td className="py-3 px-4">
                    <span
                      className={`px-2 py-0.5 rounded text-[10px] font-semibold border ${
                        sa.status === 'ACTIVE'
                          ? 'bg-emerald-50 text-[#16A34A] border-emerald-200'
                          : 'bg-red-50 text-[#DC2626] border-red-200'
                      }`}
                    >
                      {sa.status}
                    </span>
                  </td>
                  <td className="py-3 px-4 text-[#71717A]">
                    {sa.lastLoginAt ? new Date(sa.lastLoginAt).toLocaleString() : 'Never'}
                  </td>
                  {isFullSuperAdmin && (
                    <td className="py-3 px-4 text-right space-x-2 whitespace-nowrap">
                      <button
                        type="button"
                        disabled={disableDemoteOrRemove}
                        onClick={async () => {
                          try {
                            await adminApi.updateSuperAdminStatus(
                              sa.id,
                              sa.status === 'ACTIVE' ? 'SUSPENDED' : 'ACTIVE'
                            );
                            notify('Superadmin status updated.', 'success');
                            await onReload();
                          } catch (err) {
                            notify(err instanceof Error ? err.message : 'Failed.', 'error');
                          }
                        }}
                        className="px-2.5 py-1 rounded border border-[#E4E4E7] bg-white hover:bg-[#EFEFEF] text-[11px] font-medium disabled:opacity-40"
                      >
                        {sa.status === 'ACTIVE' ? 'Suspend' : 'Restore'}
                      </button>
                      <button
                        type="button"
                        onClick={async () => {
                          try {
                            const r = await adminApi.revokeSuperAdminSessions(sa.id);
                            notify(`Revoked ${r.revokedCount} session(s).`, 'success');
                          } catch (err) {
                            notify(err instanceof Error ? err.message : 'Failed.', 'error');
                          }
                        }}
                        className="px-2.5 py-1 rounded border border-[#E4E4E7] bg-white hover:bg-[#EFEFEF] text-[11px] font-medium"
                      >
                        Revoke sessions
                      </button>
                      <button
                        type="button"
                        disabled={disableDemoteOrRemove}
                        onClick={async () => {
                          try {
                            await adminApi.deleteSuperAdmin(sa.id);
                            notify('Superadmin directory user removed.', 'success');
                            await onReload();
                          } catch (err) {
                            notify(err instanceof Error ? err.message : 'Failed.', 'error');
                          }
                        }}
                        className="inline-flex items-center gap-1 px-2.5 py-1 rounded border border-red-200 text-[#DC2626] hover:bg-red-50 text-[11px] font-medium disabled:opacity-40"
                      >
                        <Trash2 className="w-3 h-3" />
                        <span>Remove</span>
                      </button>
                    </td>
                  )}
                </tr>
              );
            })}
          </tbody>
        </table>
      </div>
    </div>
  );
}
