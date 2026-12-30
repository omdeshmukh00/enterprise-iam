'use client';

import React, { useCallback, useEffect, useState } from 'react';
import {
  Check,
  Loader2,
  MailPlus,
  ShieldAlert,
  Trash2,
  UserPlus,
  Users,
} from 'lucide-react';
import { ConfirmDialog, useToast } from '@identityhub/ui';
import { useApplication } from '@/context/ApplicationContext';
import {
  dashboardApi,
  type ApplicationSessionItem,
  type OrganizationEmployeeRow,
  type OrganizationInvitationItem,
  type ServiceItem,
  type TenantRole,
} from '@/lib/api';

export default function ApplicationUsersPage() {
  const { applicationId, application } = useApplication();
  const { notify } = useToast();

  const [services, setServices] = useState<ServiceItem[]>([]);
  const [employees, setEmployees] = useState<OrganizationEmployeeRow[]>([]);
  const [invitations, setInvitations] = useState<OrganizationInvitationItem[]>([]);
  const [activeSessions, setActiveSessions] = useState<ApplicationSessionItem[]>([]);
  const [isLoading, setIsLoading] = useState(true);
  const [savingUserId, setSavingUserId] = useState<string | null>(null);
  const [removeTarget, setRemoveTarget] = useState<OrganizationEmployeeRow | null>(null);
  const [removing, setRemoving] = useState(false);

  // Invite / Direct AppServices user creation form
  const [showInvite, setShowInvite] = useState(false);
  const [inviteEmail, setInviteEmail] = useState('');
  const [inviteFirstName, setInviteFirstName] = useState('');
  const [inviteLastName, setInviteLastName] = useState('');
  const [invitePassword, setInvitePassword] = useState('');
  const [inviteRole, setInviteRole] = useState<TenantRole>('MEMBER');
  const [inviteDept, setInviteDept] = useState('');
  const [inviteServices, setInviteServices] = useState<string[]>([]);
  const [inviting, setInviting] = useState(false);

  const loadUsers = useCallback(async () => {
    setIsLoading(true);
    try {
      const res = await dashboardApi.applications.getUsers(applicationId);
      setServices(res.services || []);
      setEmployees(res.employees || []);
      setInvitations(res.invitations || []);
      setActiveSessions(res.activeSessions || []);
      if (inviteServices.length === 0 && res.services.length > 0) {
        setInviteServices([res.services[0].serviceKey]);
      }
    } catch (err) {
      notify(err instanceof Error ? err.message : 'Unable to load users.', 'error');
    } finally {
      setIsLoading(false);
    }
  }, [applicationId, inviteServices.length, notify]);

  useEffect(() => {
    void loadUsers();
  }, [loadUsers]);

  const handleToggleService = async (emp: OrganizationEmployeeRow, serviceKey: string) => {
    const nextAllowed = emp.allowedServices.includes(serviceKey)
      ? emp.allowedServices.filter((s) => s !== serviceKey)
      : [...emp.allowedServices, serviceKey];

    setSavingUserId(emp.userId);
    try {
      await dashboardApi.applications.updateUserServices(applicationId, emp.userId, {
        role: emp.role,
        department: emp.department,
        allowedServices: nextAllowed,
      });
      setEmployees((prev) =>
        prev.map((row) =>
          row.userId === emp.userId ? { ...row, allowedServices: nextAllowed } : row
        )
      );
      notify(`Updated service access for ${emp.firstName} ${emp.lastName}.`, 'success');
    } catch (err) {
      notify(err instanceof Error ? err.message : 'Failed to update access.', 'error');
    } finally {
      setSavingUserId(null);
    }
  };

  const handleRoleChange = async (emp: OrganizationEmployeeRow, role: TenantRole) => {
    setSavingUserId(emp.userId);
    try {
      await dashboardApi.applications.updateUserServices(applicationId, emp.userId, {
        role,
        department: emp.department,
        allowedServices: emp.allowedServices,
      });
      setEmployees((prev) =>
        prev.map((row) => (row.userId === emp.userId ? { ...row, role } : row))
      );
      notify(`Role updated to ${role}.`, 'success');
    } catch (err) {
      notify(err instanceof Error ? err.message : 'Failed to update role.', 'error');
    } finally {
      setSavingUserId(null);
    }
  };

  const handleInviteSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    setInviting(true);
    try {
      const res = await dashboardApi.applications.inviteUser(applicationId, {
        email: inviteEmail.trim(),
        ...(inviteFirstName.trim() ? { firstName: inviteFirstName.trim() } : {}),
        ...(inviteLastName.trim() ? { lastName: inviteLastName.trim() } : {}),
        ...(invitePassword ? { password: invitePassword } : {}),
        role: inviteRole,
        department: inviteDept.trim() || null,
        allowedServices: inviteServices,
      });
      notify(
        res.status === 'CREATED' || res.status === 'ADDED'
          ? `Saved AppServices user ${inviteEmail} for ${application?.name || 'application'}.`
          : `Created invitation for ${inviteEmail}.`,
        'success'
      );
      setInviteEmail('');
      setInviteFirstName('');
      setInviteLastName('');
      setInvitePassword('');
      setInviteDept('');
      setShowInvite(false);
      await loadUsers();
    } catch (err) {
      notify(err instanceof Error ? err.message : 'Unable to save user.', 'error');
    } finally {
      setInviting(false);
    }
  };

  const handleToggleUserStatus = async (emp: OrganizationEmployeeRow) => {
    const nextStatus = emp.userStatus === 'SUSPENDED' ? 'ACTIVE' : 'SUSPENDED';
    setSavingUserId(emp.userId);
    try {
      await dashboardApi.applications.updateUserStatus(applicationId, emp.userId, nextStatus);
      setEmployees((prev) =>
        prev.map((row) => (row.userId === emp.userId ? { ...row, userStatus: nextStatus } : row))
      );
      notify(
        `${emp.email} is now ${nextStatus === 'ACTIVE' ? 'active' : 'suspended'}.`,
        'success'
      );
    } catch (err) {
      notify(err instanceof Error ? err.message : 'Failed to update status.', 'error');
    } finally {
      setSavingUserId(null);
    }
  };

  const handleRevokeUserSessions = async (emp: OrganizationEmployeeRow) => {
    setSavingUserId(emp.userId);
    try {
      const res = await dashboardApi.applications.revokeAppUserSessions(applicationId, emp.userId);
      notify(`Revoked ${res.revokedCount} session(s) for ${emp.email}.`, 'success');
      await loadUsers();
    } catch (err) {
      notify(err instanceof Error ? err.message : 'Failed to revoke sessions.', 'error');
    } finally {
      setSavingUserId(null);
    }
  };

  const handleRemoveConfirm = async () => {
    if (!removeTarget) return;
    setRemoving(true);
    try {
      await dashboardApi.applications.removeUser(applicationId, removeTarget.userId);
      setEmployees((prev) => prev.filter((e) => e.userId !== removeTarget.userId));
      notify(`Removed ${removeTarget.email} from AppServices users and revoked sessions.`, 'success');
      setRemoveTarget(null);
    } catch (err) {
      notify(err instanceof Error ? err.message : 'Failed to remove user.', 'error');
    } finally {
      setRemoving(false);
    }
  };

  const isB2B = application?.applicationType === 'B2B';

  return (
    <div className="space-y-6">
      <div className="flex flex-wrap items-center justify-between gap-4">
        <div>
          <h1 className="text-xl font-semibold text-[#18181B]">
            {isB2B ? 'AppServices Users & Service Permissions' : 'AppServices Users'}
          </h1>
          <p className="text-xs text-[#71717A] mt-0.5">
            {isB2B
              ? 'Isolated AppServices directory for your application portals. Assign departments and toggle per-service SSO permissions.'
              : 'Isolated AppServices user directory for this application. Accounts here are separate from IdentityHub Dashboard accounts.'}
          </p>
        </div>

        <button
          type="button"
          onClick={() => setShowInvite((p) => !p)}
          className="inline-flex items-center gap-1.5 px-4 py-2 rounded-lg bg-[#6C47FF] hover:bg-[#5935E8] text-white text-xs font-semibold"
        >
          <UserPlus className="w-3.5 h-3.5" />
          <span>{isB2B ? 'Add AppServices user' : 'Create AppServices user'}</span>
        </button>
      </div>

      {/* Add / Create AppServices User Panel */}
      {showInvite && (
        <form
          onSubmit={handleInviteSubmit}
          className="bg-white border border-[#E4E4E7] rounded-[14px] p-5 space-y-4 shadow-2xs"
        >
          <div className="flex items-center gap-2">
            <MailPlus className="w-4 h-4 text-[#6C47FF]" />
            <h2 className="text-sm font-semibold text-[#18181B]">
              {isB2B ? 'Add AppServices employee or send invitation' : 'Create AppServices user'}
            </h2>
          </div>

          <div className="grid grid-cols-1 sm:grid-cols-3 gap-3">
            <div className="space-y-1">
              <label className="text-xs font-medium text-[#18181B]">Email address</label>
              <input
                type="email"
                required
                value={inviteEmail}
                onChange={(e) => setInviteEmail(e.target.value)}
                placeholder="employee@company.com"
                className="w-full px-3 py-2 rounded-lg border border-[#E4E4E7] text-xs"
              />
            </div>
            <div className="space-y-1">
              <label className="text-xs font-medium text-[#18181B]">First name</label>
              <input
                type="text"
                value={inviteFirstName}
                onChange={(e) => setInviteFirstName(e.target.value)}
                placeholder="Optional"
                className="w-full px-3 py-2 rounded-lg border border-[#E4E4E7] text-xs"
              />
            </div>
            <div className="space-y-1">
              <label className="text-xs font-medium text-[#18181B]">Last name</label>
              <input
                type="text"
                value={inviteLastName}
                onChange={(e) => setInviteLastName(e.target.value)}
                placeholder="Optional"
                className="w-full px-3 py-2 rounded-lg border border-[#E4E4E7] text-xs"
              />
            </div>
            <div className="space-y-1">
              <label className="text-xs font-medium text-[#18181B]">
                Password {isB2B ? '(optional for email invite)' : '(required)'}
              </label>
              <input
                type="password"
                required={!isB2B}
                value={invitePassword}
                onChange={(e) => setInvitePassword(e.target.value)}
                placeholder={isB2B ? 'Leave blank to email invite' : 'Min 8 chars, mixed case, symbol'}
                className="w-full px-3 py-2 rounded-lg border border-[#E4E4E7] text-xs"
              />
            </div>
            {isB2B && (
              <>
                <div className="space-y-1">
                  <label className="text-xs font-medium text-[#18181B]">Role</label>
                  <select
                    value={inviteRole}
                    onChange={(e) => setInviteRole(e.target.value as TenantRole)}
                    className="w-full px-3 py-2 rounded-lg border border-[#E4E4E7] text-xs bg-white"
                  >
                    <option value="OWNER">OWNER</option>
                    <option value="ADMIN">ADMIN</option>
                    <option value="MEMBER">MEMBER</option>
                    <option value="VIEWER">VIEWER</option>
                  </select>
                </div>
                <div className="space-y-1">
                  <label className="text-xs font-medium text-[#18181B]">Department</label>
                  <input
                    type="text"
                    value={inviteDept}
                    onChange={(e) => setInviteDept(e.target.value)}
                    placeholder="Finance / Engineering / HR"
                    className="w-full px-3 py-2 rounded-lg border border-[#E4E4E7] text-xs"
                  />
                </div>
              </>
            )}
          </div>

          {isB2B && services.length > 0 && (
            <div className="space-y-2">
              <label className="text-xs font-medium text-[#18181B]">Allowed services</label>
              <div className="flex flex-wrap gap-2">
                {services.map((srv) => {
                  const checked = inviteServices.includes(srv.serviceKey);
                  return (
                    <button
                      key={srv.id}
                      type="button"
                      onClick={() =>
                        setInviteServices((prev) =>
                          checked
                            ? prev.filter((k) => k !== srv.serviceKey)
                            : [...prev, srv.serviceKey]
                        )
                      }
                      className={`inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg border text-xs font-medium ${
                        checked
                          ? 'bg-[#6C47FF]/10 border-[#6C47FF] text-[#6C47FF]'
                          : 'bg-white border-[#E4E4E7] text-[#71717A]'
                      }`}
                    >
                      {checked && <Check className="w-3 h-3" />}
                      <span>{srv.name}</span>
                      <span className="font-mono text-[10px] opacity-75">({srv.serviceKey})</span>
                    </button>
                  );
                })}
              </div>
            </div>
          )}

          <div className="flex justify-end gap-2">
            <button
              type="button"
              onClick={() => setShowInvite(false)}
              className="px-3.5 py-2 rounded-lg border border-[#E4E4E7] text-xs font-medium text-[#18181B]"
            >
              Cancel
            </button>
            <button
              type="submit"
              disabled={inviting}
              className="px-4 py-2 rounded-lg bg-[#6C47FF] hover:bg-[#5935E8] text-white text-xs font-semibold inline-flex items-center gap-1.5 disabled:opacity-60"
            >
              {inviting && <Loader2 className="w-3.5 h-3.5 animate-spin" />}
              <span>{inviting ? 'Saving...' : 'Save user'}</span>
            </button>
          </div>
        </form>
      )}

      {isLoading ? (
        <div className="bg-white border border-[#E4E4E7] rounded-[14px] p-12 flex justify-center">
          <Loader2 className="w-5 h-5 text-[#6C47FF] animate-spin" />
        </div>
      ) : isB2B ? (
        <>
          {/* Employee Service Access Matrix */}
          <div className="bg-white border border-[#E4E4E7] rounded-[14px] overflow-x-auto shadow-2xs">
            <table className="w-full text-left border-collapse">
              <thead>
                <tr className="border-b border-[#E4E4E7] bg-[#FAFAFA] text-[11px] font-semibold uppercase tracking-wider text-[#71717A]">
                  <th className="py-3 px-4">Employee</th>
                  <th className="py-3 px-4">Department</th>
                  <th className="py-3 px-4">Role</th>
                  {services.map((srv) => (
                    <th key={srv.id} className="py-3 px-4 text-center">
                      <div className="text-[#18181B] normal-case font-semibold text-xs">
                        {srv.serviceKey.toUpperCase()}
                      </div>
                      <div className="text-[10px] font-mono text-[#71717A]">{srv.appname}</div>
                    </th>
                  ))}
                  <th className="py-3 px-4 text-right">Actions</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-[#E4E4E7] text-xs">
                {employees.map((emp) => (
                  <tr key={emp.id} className="hover:bg-[#FAFAFA]">
                    <td className="py-3 px-4">
                      <div className="font-medium text-[#18181B] flex items-center gap-2">
                        <span>
                          {emp.firstName} {emp.lastName}
                        </span>
                        {emp.userStatus === 'SUSPENDED' && (
                          <span className="px-1.5 py-0.5 rounded bg-red-50 text-[#DC2626] border border-red-200 text-[10px]">
                            SUSPENDED
                          </span>
                        )}
                      </div>
                      <div className="text-[11px] text-[#71717A]">{emp.email}</div>
                    </td>
                    <td className="py-3 px-4 text-[#71717A]">{emp.department || '—'}</td>
                    <td className="py-3 px-4">
                      <select
                        value={emp.role}
                        disabled={savingUserId === emp.userId}
                        onChange={(e) => handleRoleChange(emp, e.target.value as TenantRole)}
                        className="px-2 py-1 rounded-lg border border-[#E4E4E7] bg-white text-xs font-medium"
                      >
                        <option value="OWNER">OWNER</option>
                        <option value="ADMIN">ADMIN</option>
                        <option value="MEMBER">MEMBER</option>
                        <option value="VIEWER">VIEWER</option>
                      </select>
                    </td>
                    {services.map((srv) => {
                      const granted = emp.allowedServices.includes(srv.serviceKey);
                      return (
                        <td key={srv.id} className="py-3 px-4 text-center">
                          <button
                            type="button"
                            disabled={savingUserId === emp.userId}
                            aria-label={`Toggle ${srv.name} access for ${emp.email}`}
                            onClick={() => handleToggleService(emp, srv.serviceKey)}
                            className={`w-6 h-6 rounded-md inline-flex items-center justify-center border transition-colors ${
                              granted
                                ? 'bg-[#6C47FF] border-[#6C47FF] text-white'
                                : 'bg-white border-[#D4D4D8] text-transparent hover:border-[#6C47FF]/60'
                            }`}
                          >
                            <Check className="w-3.5 h-3.5" />
                          </button>
                        </td>
                      );
                    })}
                    <td className="py-3 px-4 text-right space-x-1.5 whitespace-nowrap">
                      <button
                        type="button"
                        disabled={savingUserId === emp.userId}
                        onClick={() => handleToggleUserStatus(emp)}
                        className="px-2 py-1 rounded border border-[#E4E4E7] bg-white hover:bg-[#EFEFEF] text-[11px] font-medium"
                      >
                        {emp.userStatus === 'ACTIVE' ? 'Suspend' : 'Restore'}
                      </button>
                      <button
                        type="button"
                        disabled={savingUserId === emp.userId}
                        onClick={() => handleRevokeUserSessions(emp)}
                        className="px-2 py-1 rounded border border-[#E4E4E7] bg-white hover:bg-[#EFEFEF] text-[11px] font-medium"
                      >
                        Revoke
                      </button>
                      <button
                        type="button"
                        onClick={() => setRemoveTarget(emp)}
                        aria-label={`Remove ${emp.email}`}
                        className="p-1.5 rounded-lg text-[#71717A] hover:text-[#DC2626] hover:bg-red-50 align-middle"
                      >
                        <Trash2 className="w-3.5 h-3.5" />
                      </button>
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>

          {invitations.length > 0 && (
            <div className="bg-white border border-[#E4E4E7] rounded-[14px] p-5 space-y-3">
              <h2 className="text-xs font-semibold text-[#18181B]">Pending invitations</h2>
              <div className="divide-y divide-[#E4E4E7] text-xs">
                {invitations.map((inv) => (
                  <div key={inv.id} className="py-2.5 flex items-center justify-between gap-3">
                    <div>
                      <span className="font-medium text-[#18181B]">{inv.email}</span>
                      <span className="ml-2 text-[#71717A]">
                        ({inv.role}
                        {inv.department ? ` · ${inv.department}` : ''})
                      </span>
                    </div>
                    <span className="px-2 py-0.5 rounded-md bg-[#F6F6F6] border border-[#E4E4E7] text-[10px] font-medium text-[#71717A]">
                      {inv.status}
                    </span>
                  </div>
                ))}
              </div>
            </div>
          )}
        </>
      ) : (
        /* Consumer AppServices users directory + active sessions */
        <div className="space-y-4">
          <div className="bg-white border border-[#E4E4E7] rounded-[14px] overflow-x-auto shadow-2xs">
            {employees.length === 0 ? (
              <div className="py-10 px-6 text-center space-y-2">
                <Users className="w-7 h-7 text-[#71717A] mx-auto" />
                <p className="text-sm font-semibold text-[#18181B]">No AppServices users yet</p>
                <p className="text-xs text-[#71717A]">
                  Create a user above or sign up via the hosted portal screen. Accounts here live in
                  the isolated AppServices directory.
                </p>
              </div>
            ) : (
              <table className="w-full text-left border-collapse text-xs">
                <thead>
                  <tr className="border-b border-[#E4E4E7] bg-[#FAFAFA] text-[11px] font-semibold uppercase tracking-wider text-[#71717A]">
                    <th className="py-3 px-4">AppServices User</th>
                    <th className="py-3 px-4">Status</th>
                    <th className="py-3 px-4">Joined</th>
                    <th className="py-3 px-4 text-right">Actions</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-[#E4E4E7]">
                  {employees.map((emp) => (
                    <tr key={emp.id} className="hover:bg-[#FAFAFA]">
                      <td className="py-3 px-4">
                        <div className="font-medium text-[#18181B]">
                          {emp.firstName} {emp.lastName}
                        </div>
                        <div className="text-[11px] text-[#71717A]">{emp.email}</div>
                      </td>
                      <td className="py-3 px-4">
                        <span
                          className={`px-2 py-0.5 rounded text-[10px] font-semibold border ${
                            emp.userStatus === 'ACTIVE'
                              ? 'bg-emerald-50 text-[#16A34A] border-emerald-200'
                              : 'bg-red-50 text-[#DC2626] border-red-200'
                          }`}
                        >
                          {emp.userStatus}
                        </span>
                      </td>
                      <td className="py-3 px-4 text-[#71717A]">
                        {new Date(emp.joinedAt).toLocaleDateString()}
                      </td>
                      <td className="py-3 px-4 text-right space-x-1.5 whitespace-nowrap">
                        <button
                          type="button"
                          disabled={savingUserId === emp.userId}
                          onClick={() => handleToggleUserStatus(emp)}
                          className="px-2 py-1 rounded border border-[#E4E4E7] bg-white hover:bg-[#EFEFEF] text-[11px] font-medium"
                        >
                          {emp.userStatus === 'ACTIVE' ? 'Suspend' : 'Restore'}
                        </button>
                        <button
                          type="button"
                          disabled={savingUserId === emp.userId}
                          onClick={() => handleRevokeUserSessions(emp)}
                          className="px-2 py-1 rounded border border-[#E4E4E7] bg-white hover:bg-[#EFEFEF] text-[11px] font-medium"
                        >
                          Revoke sessions
                        </button>
                        <button
                          type="button"
                          onClick={() => setRemoveTarget(emp)}
                          aria-label={`Remove ${emp.email}`}
                          className="p-1.5 rounded-lg text-[#71717A] hover:text-[#DC2626] hover:bg-red-50 align-middle"
                        >
                          <Trash2 className="w-3.5 h-3.5" />
                        </button>
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            )}
          </div>

          {activeSessions.length > 0 && (
            <div className="bg-white border border-[#E4E4E7] rounded-[14px] p-5 space-y-3">
              <h2 className="text-xs font-semibold text-[#18181B]">Active application sessions</h2>
              <div className="divide-y divide-[#E4E4E7] text-xs">
                {activeSessions.map((sess) => (
                  <div key={sess.id} className="py-3 flex items-center justify-between gap-3">
                    <div>
                      <p className="font-medium text-[#18181B]">
                        {sess.deviceName || 'Browser'} ({sess.browser || 'Web'} · {sess.os || 'OS'})
                      </p>
                      <p className="text-[#71717A]">
                        Actor ID:{' '}
                        <span className="font-mono">{sess.appUserId || sess.userId}</span> · Last
                        active {new Date(sess.lastActiveAt).toLocaleString()}
                      </p>
                    </div>
                    <button
                      type="button"
                      onClick={async () => {
                        await dashboardApi.applications.revokeAppSession(applicationId, sess.id);
                        setActiveSessions((prev) => prev.filter((s) => s.id !== sess.id));
                        notify('Application session revoked.', 'success');
                      }}
                      className="px-2.5 py-1 rounded-lg border border-red-200 text-[#DC2626] hover:bg-red-50 text-xs font-medium"
                    >
                      Revoke
                    </button>
                  </div>
                ))}
              </div>
            </div>
          )}
        </div>
      )}

      <div className="p-4 rounded-xl bg-white border border-[#E4E4E7] flex items-start gap-3 text-xs text-[#71717A]">
        <ShieldAlert className="w-4 h-4 text-[#6C47FF] shrink-0 mt-0.5" />
        <span>
          Revoking a service checkbox takes effect immediately server-side across OAuth
          authorization, consent, token exchange, UserInfo introspection, and{' '}
          <code className="font-mono text-[#18181B]">/api/sdk/verify</code>.
        </span>
      </div>

      <ConfirmDialog
        open={Boolean(removeTarget)}
        title={`Remove ${removeTarget?.firstName} ${removeTarget?.lastName}?`}
        description="Removes organization membership, clears service permissions, and immediately revokes active application sessions across this organization."
        confirmLabel="Remove employee"
        destructive
        loading={removing}
        onCancel={() => setRemoveTarget(null)}
        onConfirm={handleRemoveConfirm}
      />
    </div>
  );
}
