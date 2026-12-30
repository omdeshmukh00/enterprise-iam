'use client';

import React, { useCallback, useEffect, useMemo, useState } from 'react';
import { useRouter } from 'next/navigation';
import {
  Activity,
  AppWindow,
  Boxes,
  Building2,
  CheckCircle2,
  Database,
  ExternalLink,
  History,
  KeyRound,
  Laptop,
  LayoutDashboard,
  Loader2,
  LogOut,
  Menu,
  PanelLeftClose,
  PanelLeftOpen,
  RefreshCw,
  Search,
  Settings,
  ShieldAlert,
  ShieldCheck,
  UserCog,
  Users,
  X,
} from 'lucide-react';
import { IdentityHubWordmark, Skeleton, useToast } from '@identityhub/ui';
import {
  adminApi,
  type AdminAppServiceUser,
  type AdminApplicationItem,
  type AdminAuditLog,
  type AdminOAuthClient,
  type AdminOrganization,
  type AdminSessionItem,
  type AdminUser,
  type DatabaseHealthSnapshot,
  type SuperAdminProfile,
} from '@/lib/api';
import { SuperAdminDirectorySection } from '@/components/SuperAdminDirectorySection';
import { SuperAdminAccountSection } from '@/components/SuperAdminAccountSection';

type AdminSection =
  | 'overview'
  | 'superadmins'
  | 'users'
  | 'app-users'
  | 'organizations'
  | 'applications'
  | 'clients'
  | 'sessions'
  | 'logs'
  | 'security'
  | 'health'
  | 'account'
  | 'settings';

const DASHBOARD_URL = (process.env.NEXT_PUBLIC_DASHBOARD_URL || 'http://localhost:3002/apps').replace(
  /\/$/,
  ''
);

const NAV_ITEMS: Array<{
  id: AdminSection;
  label: string;
  icon: React.ComponentType<{ className?: string }>;
}> = [
  { id: 'overview', label: 'Overview', icon: LayoutDashboard },
  { id: 'superadmins', label: 'Superadmin directory', icon: ShieldAlert },
  { id: 'users', label: 'Platform users', icon: Users },
  { id: 'app-users', label: 'AppServices users', icon: AppWindow },
  { id: 'organizations', label: 'Organizations', icon: Building2 },
  { id: 'applications', label: 'Applications', icon: Boxes },
  { id: 'clients', label: 'OAuth clients', icon: KeyRound },
  { id: 'sessions', label: 'Sessions', icon: Laptop },
  { id: 'logs', label: 'Authentication logs', icon: History },
  { id: 'security', label: 'Security', icon: ShieldCheck },
  { id: 'health', label: 'Database health', icon: Database },
  { id: 'account', label: 'Account & MFA', icon: UserCog },
  { id: 'settings', label: 'Platform settings', icon: Settings },
];

export default function AdminConsolePage() {
  const router = useRouter();
  const { notify } = useToast();

  const [currentAdmin, setCurrentAdmin] = useState<SuperAdminProfile | null>(null);
  const [authChecked, setAuthChecked] = useState(false);

  const [section, setSection] = useState<AdminSection>('overview');
  const [mobileOpen, setMobileOpen] = useState(false);
  const [sidebarCollapsed, setSidebarCollapsed] = useState(false);
  const [loadingData, setLoadingData] = useState(false);
  const [syncingDb, setSyncingDb] = useState(false);

  const [health, setHealth] = useState<DatabaseHealthSnapshot | null>(null);
  const [stats, setStats] = useState<{
    totalUsers: number;
    activeUsers: number;
    suspendedUsers: number;
    totalAppServiceUsers?: number;
  } | null>(null);
  const [superAdmins, setSuperAdmins] = useState<SuperAdminProfile[]>([]);
  const [users, setUsers] = useState<AdminUser[]>([]);
  const [appUsers, setAppUsers] = useState<AdminAppServiceUser[]>([]);
  const [organizations, setOrganizations] = useState<AdminOrganization[]>([]);
  const [applications, setApplications] = useState<AdminApplicationItem[]>([]);
  const [clients, setClients] = useState<AdminOAuthClient[]>([]);
  const [sessions, setSessions] = useState<AdminSessionItem[]>([]);
  const [auditLogs, setAuditLogs] = useState<AdminAuditLog[]>([]);
  const [userSearch, setUserSearch] = useState('');
  const [appUserSearch, setAppUserSearch] = useState('');
  const [logActionFilter, setLogActionFilter] = useState('');

  const loadConsoleData = useCallback(async (search = '', actionFilter = '', appSearch = '') => {
    setLoadingData(true);
    try {
      const [hRes, sRes, saRes, uRes, auRes, oRes, aRes, cRes, sessRes, logRes] =
        await Promise.allSettled([
          adminApi.getHealth(),
          adminApi.getStats(),
          adminApi.listSuperAdmins(),
          adminApi.listUsers(search),
          adminApi.listAppUsers(appSearch),
          adminApi.listOrganizations(),
          adminApi.listApplications(),
          adminApi.listClients(),
          adminApi.listSessions(),
          adminApi.getAuditLogs(actionFilter),
        ]);

      if (hRes.status === 'fulfilled') setHealth(hRes.value);
      if (sRes.status === 'fulfilled') setStats(sRes.value);
      if (saRes.status === 'fulfilled') setSuperAdmins(saRes.value.superAdmins || []);
      if (uRes.status === 'fulfilled') setUsers(uRes.value.users || []);
      if (auRes.status === 'fulfilled') setAppUsers(auRes.value.appUsers || []);
      if (oRes.status === 'fulfilled') setOrganizations(oRes.value.organizations || []);
      if (aRes.status === 'fulfilled') setApplications(aRes.value.applications || []);
      if (cRes.status === 'fulfilled') setClients(cRes.value.clients || []);
      if (sessRes.status === 'fulfilled') setSessions(sessRes.value.sessions || []);
      if (logRes.status === 'fulfilled') setAuditLogs(logRes.value.logs || []);
    } finally {
      setLoadingData(false);
    }
  }, []);

  useEffect(() => {
    let cancelled = false;
    adminApi
      .getMe()
      .then((res) => {
        if (cancelled) return;
        setCurrentAdmin(res.superAdmin);
        setAuthChecked(true);
        void loadConsoleData();
      })
      .catch(() => {
        if (cancelled) return;
        router.replace('/login');
      });

    return () => {
      cancelled = true;
    };
  }, [loadConsoleData, router]);

  const securityLogs = useMemo(
    () =>
      auditLogs.filter(
        (l) =>
          l.status === 'FAILURE' ||
          l.action.includes('REVOKED') ||
          l.action.includes('DENIED') ||
          l.action.includes('SUSPENDED') ||
          l.action.includes('SUPERADMIN') ||
          l.action.includes('TOTP')
      ),
    [auditLogs]
  );

  const handleSignOut = async () => {
    await adminApi.logout().catch(() => {});
    setCurrentAdmin(null);
    router.replace('/login');
  };

  if (!authChecked || !currentAdmin) {
    return (
      <div className="min-h-screen bg-[#F6F6F6] flex">
        <aside className="hidden lg:flex w-[244px] shrink-0 border-r border-[#E4E4E7] p-3.5 flex-col gap-3">
          <Skeleton className="h-8 w-40" />
          <Skeleton className="h-8 w-full" />
          <Skeleton className="h-64 w-full" />
        </aside>
        <main className="flex-1 p-8 space-y-4">
          <Skeleton className="h-8 w-56" />
          <Skeleton className="h-64 w-full rounded-[14px]" />
        </main>
      </div>
    );
  }

  const canManageOperations =
    currentAdmin.role === 'MANAGER' || currentAdmin.role === 'SUPERADMIN';
  const dashboardHref = DASHBOARD_URL.endsWith('/apps') ? DASHBOARD_URL : `${DASHBOARD_URL}/apps`;
  const activeNav = NAV_ITEMS.find((n) => n.id === section)!;
  const initials =
    `${currentAdmin.firstName?.[0] || ''}${currentAdmin.lastName?.[0] || ''}`.toUpperCase() ||
    currentAdmin.email[0]?.toUpperCase() ||
    'S';

  const sidebarContent = (
    <div className="flex flex-col h-full justify-between p-3.5 overflow-y-auto">
      <div className="space-y-5">
        <div className="flex items-center justify-between gap-2 px-1">
          <div className="space-y-0.5 min-w-0">
            <IdentityHubWordmark className="h-10 w-auto" />
            <p className="text-[10px] text-[#71717A] leading-tight pl-0.5">
              Administrative Console
            </p>
          </div>
          <div className="flex items-center gap-1 shrink-0">
            <button
              type="button"
              onClick={() => setSidebarCollapsed(true)}
              title="Collapse sidebar"
              aria-label="Collapse sidebar"
              className="hidden lg:inline-flex p-1.5 rounded-lg text-[#71717A] hover:text-[#18181B] hover:bg-[#EFEFEF] transition-colors"
            >
              <PanelLeftClose className="w-4 h-4" />
            </button>
            <button
              type="button"
              onClick={() => setMobileOpen(false)}
              className="lg:hidden p-1 text-[#71717A]"
            >
              <X className="w-4 h-4" />
            </button>
          </div>
        </div>

        <nav className="space-y-0.5">
          {NAV_ITEMS.map((item) => {
            const Icon = item.icon;
            const active = section === item.id;
            return (
              <button
                key={item.id}
                type="button"
                onClick={() => {
                  setSection(item.id);
                  setMobileOpen(false);
                }}
                className={`w-full flex items-center gap-2.5 px-3 py-2 rounded-lg text-xs font-medium transition-colors duration-150 ${
                  active
                    ? 'bg-white text-[#18181B] border border-[#E4E4E7] shadow-2xs'
                    : 'text-[#71717A] hover:text-[#18181B] hover:bg-[#EFEFEF]'
                }`}
              >
                <Icon className={`w-3.5 h-3.5 ${active ? 'text-[#6C47FF]' : 'text-[#71717A]'}`} />
                <span>{item.label}</span>
              </button>
            );
          })}
        </nav>
      </div>

      <div className="space-y-3 pt-4 mt-4 border-t border-[#E4E4E7]">
        <a
          href={dashboardHref}
          target="_blank"
          rel="noreferrer"
          className="flex items-center justify-between px-3 py-2 rounded-xl border border-[#E4E4E7] bg-white hover:bg-[#EFEFEF]/60 text-xs font-medium text-[#18181B] transition-colors"
        >
          <span className="flex items-center gap-2">
            <AppWindow className="w-3.5 h-3.5 text-[#6C47FF]" />
            <span>Developer Portal (:3002)</span>
          </span>
          <ExternalLink className="w-3 h-3 text-[#71717A]" />
        </a>

        <div className="rounded-xl border border-[#E4E4E7] bg-white p-3 space-y-2.5">
          <div className="flex items-center gap-2.5 min-w-0">
            <div className="w-7 h-7 rounded-full bg-[#6C47FF] text-white text-[11px] font-semibold flex items-center justify-center shrink-0">
              {initials}
            </div>
            <div className="min-w-0 flex-1 leading-tight">
              <p className="text-xs font-semibold text-[#18181B] truncate">
                {currentAdmin.firstName} {currentAdmin.lastName}
              </p>
              <p className="text-[11px] text-[#71717A] truncate">{currentAdmin.email}</p>
            </div>
          </div>

          <div className="flex items-center justify-between gap-2 pt-1 border-t border-[#E4E4E7]">
            <span className="px-2 py-0.5 rounded bg-[#6C47FF]/10 text-[#6C47FF] font-mono text-[10px] font-semibold">
              {currentAdmin.role}
            </span>
            <button
              type="button"
              onClick={handleSignOut}
              className="inline-flex items-center gap-1 text-[11px] font-medium text-[#DC2626] hover:underline"
            >
              <LogOut className="w-3 h-3" />
              <span>Sign out</span>
            </button>
          </div>
        </div>
      </div>
    </div>
  );

  return (
    <div className="min-h-screen bg-[#F6F6F6] text-[#18181B] flex">
      <aside
        aria-hidden={sidebarCollapsed}
        className={`hidden lg:flex shrink-0 bg-[#F6F6F6] sticky top-0 h-screen overflow-hidden transition-[width,opacity] duration-200 ease-out ${
          sidebarCollapsed
            ? 'w-0 opacity-0 border-r-0 pointer-events-none'
            : 'w-[244px] opacity-100 border-r border-[#E4E4E7]'
        }`}
      >
        <div
          className={`w-[244px] h-full shrink-0 transition-transform duration-200 ease-out ${
            sidebarCollapsed ? '-translate-x-4' : 'translate-x-0'
          }`}
        >
          {sidebarContent}
        </div>
      </aside>

      <div
        className={`fixed inset-0 z-40 lg:hidden flex transition-opacity duration-200 ease-out ${
          mobileOpen ? 'opacity-100 pointer-events-auto' : 'opacity-0 pointer-events-none'
        }`}
      >
        <div
          className={`w-[244px] bg-[#F6F6F6] border-r border-[#E4E4E7] h-full shadow-lg transition-transform duration-200 ease-out ${
            mobileOpen ? 'translate-x-0' : '-translate-x-full'
          }`}
        >
          {sidebarContent}
        </div>
        <div className="flex-1 bg-zinc-900/20" onClick={() => setMobileOpen(false)} />
      </div>

      <div className="flex-1 min-w-0 flex flex-col">
        <header className="h-14 border-b border-[#E4E4E7] bg-[#F6F6F6] px-6 sm:px-8 flex items-center justify-between gap-4 sticky top-0 z-20">
          <div className="flex items-center gap-3 min-w-0">
            <button
              type="button"
              onClick={() => setMobileOpen(true)}
              aria-label="Open menu"
              className="lg:hidden p-1.5 rounded-lg border border-[#E4E4E7] bg-white transition-colors"
            >
              <Menu className="w-4 h-4" />
            </button>
            <div
              className={`flex items-center gap-3 overflow-hidden transition-all duration-200 ease-out ${
                sidebarCollapsed
                  ? 'max-w-[300px] opacity-100 translate-x-0'
                  : 'max-w-[260px] opacity-100 lg:max-w-0 lg:opacity-0 lg:-translate-x-2 lg:pointer-events-none'
              }`}
            >
              <button
                type="button"
                onClick={() => setSidebarCollapsed(false)}
                title="Expand sidebar"
                aria-label="Expand sidebar"
                className="hidden lg:inline-flex p-1.5 rounded-lg border border-[#E4E4E7] bg-white hover:bg-[#EFEFEF] text-[#71717A] hover:text-[#18181B] shrink-0 transition-colors"
              >
                <PanelLeftOpen className="w-4 h-4" />
              </button>
              <IdentityHubWordmark className="h-10 w-auto" />
              <span className="text-[#D4D4D8]">/</span>
            </div>
            <h1 className="text-base font-semibold text-[#18181B] truncate">{activeNav.label}</h1>
          </div>

          <div className="flex items-center gap-2">
            <span className="hidden sm:inline-flex items-center px-2.5 py-1 rounded-lg border border-[#E4E4E7] bg-white text-[11px] font-medium text-[#71717A]">
              Role:{' '}
              <strong className="ml-1 font-mono text-[#18181B]">{currentAdmin.role}</strong>
              {!canManageOperations && ' · Read-only'}
            </span>
            <button
              type="button"
              disabled={loadingData}
              onClick={() => loadConsoleData(userSearch, logActionFilter)}
              className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg border border-[#E4E4E7] bg-white hover:bg-[#EFEFEF] text-xs font-medium"
            >
              <RefreshCw className={`w-3.5 h-3.5 ${loadingData ? 'animate-spin' : ''}`} />
              <span>Refresh</span>
            </button>
          </div>
        </header>

        <main className="flex-1 p-6 sm:p-8 max-w-6xl w-full mx-auto space-y-6">
          {section === 'overview' && (
            <>
              <div className="grid grid-cols-2 sm:grid-cols-5 gap-4">
                {[
                  { label: 'Developer users', value: stats?.totalUsers ?? users.length },
                  {
                    label: 'AppServices users',
                    value: stats?.totalAppServiceUsers ?? appUsers.length,
                  },
                  { label: 'Active devs', value: stats?.activeUsers ?? 0 },
                  { label: 'Organizations', value: organizations.length },
                  { label: 'Applications', value: applications.length },
                ].map((m) => (
                  <div
                    key={m.label}
                    className="bg-white border border-[#E4E4E7] rounded-[14px] p-4 space-y-1 shadow-2xs"
                  >
                    <p className="text-[11px] font-medium text-[#71717A]">{m.label}</p>
                    <p className="text-2xl font-semibold text-[#18181B]">{m.value}</p>
                  </div>
                ))}
              </div>

              <div className="grid grid-cols-1 lg:grid-cols-2 gap-4">
                <div className="bg-white border border-[#E4E4E7] rounded-[14px] p-5 space-y-3 shadow-2xs">
                  <div className="flex items-center justify-between">
                    <span className="text-xs font-semibold text-[#18181B]">
                      Dual-Database Resilience
                    </span>
                    <button
                      type="button"
                      onClick={() => setSection('health')}
                      className="text-xs font-medium text-[#6C47FF] hover:underline"
                    >
                      Details
                    </button>
                  </div>
                  <div className="grid grid-cols-2 gap-3 text-xs">
                    <div className="p-3 rounded-xl bg-[#F6F6F6] border border-[#E4E4E7]">
                      <p className="text-[#71717A]">PostgreSQL (Supabase)</p>
                      <p className="font-semibold mt-0.5">
                        {health?.databases.postgres.healthy ? 'Connected' : 'Unavailable'}{' '}
                        {health?.databases.postgres.latencyMs !== null &&
                        health?.databases.postgres.latencyMs !== undefined
                          ? `(${health.databases.postgres.latencyMs}ms)`
                          : ''}
                      </p>
                    </div>
                    <div className="p-3 rounded-xl bg-[#F6F6F6] border border-[#E4E4E7]">
                      <p className="text-[#71717A]">MongoDB Failover</p>
                      <p className="font-semibold mt-0.5">
                        {health?.databases.mongodb.healthy ? 'Connected' : 'Unavailable'}{' '}
                        {health?.databases.mongodb.latencyMs !== null &&
                        health?.databases.mongodb.latencyMs !== undefined
                          ? `(${health.databases.mongodb.latencyMs}ms)`
                          : ''}
                      </p>
                    </div>
                  </div>
                </div>

                <div className="bg-white border border-[#E4E4E7] rounded-[14px] p-5 space-y-3 shadow-2xs">
                  <div className="flex items-center justify-between">
                    <span className="text-xs font-semibold text-[#18181B]">
                      Recent Platform Events
                    </span>
                    <button
                      type="button"
                      onClick={() => setSection('logs')}
                      className="text-xs font-medium text-[#6C47FF] hover:underline"
                    >
                      View logs
                    </button>
                  </div>
                  <div className="divide-y divide-[#E4E4E7] text-xs">
                    {auditLogs.slice(0, 4).map((l) => (
                      <div key={l.id} className="py-2 flex items-center justify-between gap-2">
                        <span className="font-mono font-medium truncate">{l.action}</span>
                        <span className="text-[#71717A] shrink-0">
                          {new Date(l.timestamp).toLocaleTimeString()}
                        </span>
                      </div>
                    ))}
                  </div>
                </div>
              </div>
            </>
          )}

          {section === 'superadmins' && (
            <SuperAdminDirectorySection
              currentAdmin={currentAdmin}
              superAdmins={superAdmins}
              onReload={() => loadConsoleData(userSearch, logActionFilter)}
            />
          )}

          {section === 'account' && (
            <SuperAdminAccountSection
              currentAdmin={currentAdmin}
              onUpdated={async (next) => {
                setCurrentAdmin(next);
                await loadConsoleData(userSearch, logActionFilter);
              }}
            />
          )}

          {section === 'users' && (
            <div className="space-y-4">
              <div className="flex items-center gap-2">
                <div className="relative flex-1 max-w-sm">
                  <Search className="w-3.5 h-3.5 text-[#71717A] absolute left-3 top-1/2 -translate-y-1/2" />
                  <input
                    type="text"
                    value={userSearch}
                    onChange={(e) => setUserSearch(e.target.value)}
                    onKeyDown={(e) => e.key === 'Enter' && loadConsoleData(userSearch, logActionFilter)}
                    placeholder="Search platform users..."
                    className="w-full pl-8 pr-3 py-2 rounded-lg border border-[#E4E4E7] bg-white text-xs"
                  />
                </div>
                <button
                  type="button"
                  onClick={() => loadConsoleData(userSearch, logActionFilter)}
                  className="px-3.5 py-2 rounded-lg border border-[#E4E4E7] bg-white text-xs font-medium"
                >
                  Search
                </button>
              </div>

              <div className="bg-white border border-[#E4E4E7] rounded-[14px] overflow-x-auto shadow-2xs">
                <table className="w-full text-left border-collapse text-xs">
                  <thead>
                    <tr className="border-b border-[#E4E4E7] bg-[#FAFAFA] text-[11px] font-semibold uppercase text-[#71717A]">
                      <th className="py-3 px-4">User</th>
                      <th className="py-3 px-4">Platform Role</th>
                      <th className="py-3 px-4">Status</th>
                      <th className="py-3 px-4">MFA</th>
                      <th className="py-3 px-4 text-right">Actions</th>
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-[#E4E4E7]">
                    {users.map((u) => (
                      <tr key={u.id} className="hover:bg-[#FAFAFA]">
                        <td className="py-3 px-4">
                          <p className="font-semibold text-[#18181B]">
                            {u.firstName} {u.lastName}
                          </p>
                          <p className="text-[11px] text-[#71717A]">{u.email}</p>
                        </td>
                        <td className="py-3 px-4">
                          {canManageOperations ? (
                            <select
                              value={u.role}
                              onChange={async (e) => {
                                try {
                                  await adminApi.updateUserRole(
                                    u.id,
                                    e.target.value as 'USER' | 'ADMIN'
                                  );
                                  notify('User flag updated.', 'success');
                                  await loadConsoleData(userSearch, logActionFilter);
                                } catch (err) {
                                  notify(err instanceof Error ? err.message : 'Failed', 'error');
                                }
                              }}
                              className="px-2 py-1 rounded border border-[#E4E4E7] bg-white text-xs"
                            >
                              <option value="USER">USER</option>
                              <option value="ADMIN">ADMIN</option>
                            </select>
                          ) : (
                            <span className="font-mono text-[#71717A]">{u.role}</span>
                          )}
                        </td>
                        <td className="py-3 px-4">
                          <span
                            className={`px-2 py-0.5 rounded text-[10px] font-semibold border ${
                              u.status === 'ACTIVE'
                                ? 'bg-emerald-50 text-[#16A34A] border-emerald-200'
                                : 'bg-red-50 text-[#DC2626] border-red-200'
                            }`}
                          >
                            {u.status}
                          </span>
                        </td>
                        <td className="py-3 px-4 text-[#71717A]">
                          {u.totpEnabled ? 'TOTP Active' : 'None'}
                        </td>
                        <td className="py-3 px-4 text-right space-x-2">
                          {canManageOperations ? (
                            <>
                              <button
                                type="button"
                                onClick={async () => {
                                  await adminApi.updateUserStatus(
                                    u.id,
                                    u.status === 'ACTIVE' ? 'SUSPENDED' : 'ACTIVE'
                                  );
                                  notify('User status updated.', 'success');
                                  await loadConsoleData(userSearch, logActionFilter);
                                }}
                                className="px-2.5 py-1 rounded border border-[#E4E4E7] bg-white hover:bg-[#EFEFEF] text-[11px] font-medium"
                              >
                                {u.status === 'ACTIVE' ? 'Suspend' : 'Restore'}
                              </button>
                              <button
                                type="button"
                                onClick={async () => {
                                  const r = await adminApi.revokeUserSessions(u.id);
                                  notify(`Revoked ${r.revokedCount} session(s).`, 'success');
                                }}
                                className="px-2.5 py-1 rounded border border-red-200 text-[#DC2626] hover:bg-red-50 text-[11px] font-medium"
                              >
                                Revoke sessions
                              </button>
                            </>
                          ) : (
                            <span className="text-[11px] text-[#71717A]">Read-only</span>
                          )}
                        </td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
            </div>
          )}

          {section === 'app-users' && (
            <div className="space-y-4">
              <div className="flex items-center gap-2">
                <div className="relative flex-1 max-w-sm">
                  <Search className="w-3.5 h-3.5 text-[#71717A] absolute left-3 top-1/2 -translate-y-1/2" />
                  <input
                    type="text"
                    value={appUserSearch}
                    onChange={(e) => setAppUserSearch(e.target.value)}
                    onKeyDown={(e) =>
                      e.key === 'Enter' &&
                      loadConsoleData(userSearch, logActionFilter, appUserSearch)
                    }
                    placeholder="Search AppServices users..."
                    className="w-full pl-8 pr-3 py-2 rounded-lg border border-[#E4E4E7] bg-white text-xs"
                  />
                </div>
                <button
                  type="button"
                  onClick={() => loadConsoleData(userSearch, logActionFilter, appUserSearch)}
                  className="px-3.5 py-2 rounded-lg border border-[#E4E4E7] bg-white text-xs font-medium"
                >
                  Search
                </button>
              </div>

              <div className="bg-white border border-[#E4E4E7] rounded-[14px] overflow-x-auto shadow-2xs">
                <table className="w-full text-left border-collapse text-xs">
                  <thead>
                    <tr className="border-b border-[#E4E4E7] bg-[#FAFAFA] text-[11px] font-semibold uppercase text-[#71717A]">
                      <th className="py-3 px-4">AppServices User</th>
                      <th className="py-3 px-4">Application / Org</th>
                      <th className="py-3 px-4">Allowed Services</th>
                      <th className="py-3 px-4">Status</th>
                      <th className="py-3 px-4 text-right">Actions</th>
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-[#E4E4E7]">
                    {appUsers.length === 0 ? (
                      <tr>
                        <td colSpan={5} className="py-8 text-center text-[#71717A]">
                          No AppServices users found.
                        </td>
                      </tr>
                    ) : (
                      appUsers.map((au) => (
                        <tr key={au.id} className="hover:bg-[#FAFAFA]">
                          <td className="py-3 px-4">
                            <p className="font-semibold text-[#18181B]">
                              {au.firstName} {au.lastName}
                            </p>
                            <p className="text-[11px] text-[#71717A]">{au.email}</p>
                          </td>
                          <td className="py-3 px-4">
                            <p className="font-medium text-[#18181B]">
                              {au.applicationName || au.applicationId}
                            </p>
                            <p className="text-[11px] text-[#71717A]">
                              {au.organizationName
                                ? `${au.organizationName} · ${au.role}`
                                : `Consumer · ${au.role}`}
                            </p>
                          </td>
                          <td className="py-3 px-4">
                            <div className="flex flex-wrap gap-1">
                              {(au.allowedServices || []).length > 0 ? (
                                au.allowedServices.map((srv) => (
                                  <span
                                    key={srv}
                                    className="px-1.5 py-0.5 rounded bg-[#F6F6F6] border border-[#E4E4E7] font-mono text-[10px]"
                                  >
                                    {srv}
                                  </span>
                                ))
                              ) : (
                                <span className="text-[#71717A]">—</span>
                              )}
                            </div>
                          </td>
                          <td className="py-3 px-4">
                            <span
                              className={`px-2 py-0.5 rounded text-[10px] font-semibold border ${
                                au.status === 'ACTIVE'
                                  ? 'bg-emerald-50 text-[#16A34A] border-emerald-200'
                                  : 'bg-red-50 text-[#DC2626] border-red-200'
                              }`}
                            >
                              {au.status}
                            </span>
                          </td>
                          <td className="py-3 px-4 text-right space-x-2 whitespace-nowrap">
                            {canManageOperations ? (
                              <>
                                <button
                                  type="button"
                                  onClick={async () => {
                                    await adminApi.updateAppUserStatus(
                                      au.id,
                                      au.status === 'ACTIVE' ? 'SUSPENDED' : 'ACTIVE'
                                    );
                                    notify('AppServices user status updated.', 'success');
                                    await loadConsoleData(
                                      userSearch,
                                      logActionFilter,
                                      appUserSearch
                                    );
                                  }}
                                  className="px-2.5 py-1 rounded border border-[#E4E4E7] bg-white hover:bg-[#EFEFEF] text-[11px] font-medium"
                                >
                                  {au.status === 'ACTIVE' ? 'Suspend' : 'Restore'}
                                </button>
                                <button
                                  type="button"
                                  onClick={async () => {
                                    const r = await adminApi.revokeAppUserSessions(au.id);
                                    notify(`Revoked ${r.revokedCount} session(s).`, 'success');
                                  }}
                                  className="px-2.5 py-1 rounded border border-[#E4E4E7] bg-white hover:bg-[#EFEFEF] text-[11px] font-medium"
                                >
                                  Revoke sessions
                                </button>
                                <button
                                  type="button"
                                  onClick={async () => {
                                    await adminApi.deleteAppUser(au.id);
                                    notify('AppServices user deleted.', 'success');
                                    await loadConsoleData(
                                      userSearch,
                                      logActionFilter,
                                      appUserSearch
                                    );
                                  }}
                                  className="px-2.5 py-1 rounded border border-red-200 text-[#DC2626] hover:bg-red-50 text-[11px] font-medium"
                                >
                                  Delete
                                </button>
                              </>
                            ) : (
                              <span className="text-[11px] text-[#71717A]">Read-only</span>
                            )}
                          </td>
                        </tr>
                      ))
                    )}
                  </tbody>
                </table>
              </div>
            </div>
          )}

          {section === 'organizations' && (
            <div className="bg-white border border-[#E4E4E7] rounded-[14px] divide-y divide-[#E4E4E7] shadow-2xs text-xs">
              {organizations.map((org) => (
                <div key={org.id} className="p-4 sm:px-5 flex flex-wrap items-center justify-between gap-4">
                  <div>
                    <p className="font-semibold text-sm text-[#18181B]">{org.name}</p>
                    <p className="text-[11px] text-[#71717A] font-mono">
                      slug: {org.slug} · {org.memberCount} member(s) · {org.clientCount} client(s)
                    </p>
                  </div>
                  {canManageOperations ? (
                    <button
                      type="button"
                      onClick={async () => {
                        await adminApi.toggleOrganizationStatus(org.id, !org.isActive);
                        notify('Organization status updated.', 'success');
                        await loadConsoleData(userSearch, logActionFilter);
                      }}
                      className={`px-3 py-1.5 rounded-lg border font-medium ${
                        org.isActive
                          ? 'border-red-200 text-[#DC2626] hover:bg-red-50'
                          : 'border-emerald-200 text-[#16A34A] hover:bg-emerald-50'
                      }`}
                    >
                      {org.isActive ? 'Suspend organization' : 'Restore organization'}
                    </button>
                  ) : (
                    <span className="px-2.5 py-1 rounded bg-[#F6F6F6] border border-[#E4E4E7] text-[11px] text-[#71717A]">
                      {org.isActive ? 'Active' : 'Suspended'}
                    </span>
                  )}
                </div>
              ))}
            </div>
          )}

          {section === 'applications' && (
            <div className="bg-white border border-[#E4E4E7] rounded-[14px] overflow-x-auto shadow-2xs text-xs">
              <table className="w-full text-left border-collapse">
                <thead>
                  <tr className="border-b border-[#E4E4E7] bg-[#FAFAFA] text-[11px] font-semibold uppercase text-[#71717A]">
                    <th className="py-3 px-4">Application</th>
                    <th className="py-3 px-4">Type</th>
                    <th className="py-3 px-4">Clients</th>
                    <th className="py-3 px-4">Status</th>
                    <th className="py-3 px-4">Updated</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-[#E4E4E7]">
                  {applications.map((app) => (
                    <tr key={app.id}>
                      <td className="py-3 px-4">
                        <p className="font-semibold text-[#18181B]">{app.name}</p>
                        <p className="font-mono text-[11px] text-[#71717A]">{app.slug}</p>
                      </td>
                      <td className="py-3 px-4">{app.applicationType}</td>
                      <td className="py-3 px-4">{app.clientCount}</td>
                      <td className="py-3 px-4">{app.isActive ? 'Active' : 'Suspended'}</td>
                      <td className="py-3 px-4 text-[#71717A]">
                        {new Date(app.updatedAt).toLocaleDateString()}
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          )}

          {section === 'clients' && (
            <div className="bg-white border border-[#E4E4E7] rounded-[14px] divide-y divide-[#E4E4E7] shadow-2xs text-xs">
              {clients.map((cl) => (
                <div key={cl.id} className="p-4 sm:px-5 flex flex-wrap items-center justify-between gap-4">
                  <div className="space-y-0.5">
                    <div className="flex items-center gap-2">
                      <p className="font-semibold text-[#18181B]">{cl.name}</p>
                      {cl.appname && (
                        <span className="px-2 py-0.5 rounded bg-[#F6F6F6] border border-[#E4E4E7] font-mono text-[10px]">
                          {cl.appname}
                        </span>
                      )}
                      <span className="px-2 py-0.5 rounded bg-[#F6F6F6] border border-[#E4E4E7] text-[10px]">
                        {cl.clientType}
                      </span>
                    </div>
                    <p className="font-mono text-[11px] text-[#71717A]">{cl.clientId}</p>
                  </div>
                  {canManageOperations ? (
                    <button
                      type="button"
                      onClick={async () => {
                        await adminApi.toggleClientStatus(cl.clientId, !cl.isActive);
                        notify('OAuth client status updated.', 'success');
                        await loadConsoleData(userSearch, logActionFilter);
                      }}
                      className={`px-3 py-1.5 rounded-lg border font-medium ${
                        cl.isActive
                          ? 'border-red-200 text-[#DC2626] hover:bg-red-50'
                          : 'border-emerald-200 text-[#16A34A] hover:bg-emerald-50'
                      }`}
                    >
                      {cl.isActive ? 'Disable client' : 'Enable client'}
                    </button>
                  ) : (
                    <span className="px-2.5 py-1 rounded bg-[#F6F6F6] border border-[#E4E4E7] text-[11px] text-[#71717A]">
                      {cl.isActive ? 'Enabled' : 'Disabled'}
                    </span>
                  )}
                </div>
              ))}
            </div>
          )}

          {section === 'sessions' && (
            <div className="bg-white border border-[#E4E4E7] rounded-[14px] divide-y divide-[#E4E4E7] shadow-2xs text-xs">
              {sessions.length === 0 ? (
                <div className="p-10 text-center text-[#71717A]">No active central sessions.</div>
              ) : (
                sessions.map((s) => (
                  <div key={s.id} className="p-4 sm:px-5 flex flex-wrap items-center justify-between gap-3">
                    <div>
                      <p className="font-semibold text-[#18181B]">
                        {s.userEmail || s.userId} · {s.browser} ({s.os})
                      </p>
                      <p className="text-[11px] text-[#71717A]">
                        IP: {s.ipAddress || '—'} · Last active{' '}
                        {new Date(s.lastActiveAt).toLocaleString()} · Expires{' '}
                        {new Date(s.expiresAt).toLocaleDateString()}
                      </p>
                    </div>
                    {canManageOperations && (
                      <button
                        type="button"
                        onClick={async () => {
                          await adminApi.revokeUserSessions(s.userId);
                          notify('User sessions revoked.', 'success');
                          await loadConsoleData(userSearch, logActionFilter);
                        }}
                        className="px-3 py-1.5 rounded-lg border border-red-200 text-[#DC2626] hover:bg-red-50 font-medium"
                      >
                        Revoke user sessions
                      </button>
                    )}
                  </div>
                ))
              )}
            </div>
          )}

          {section === 'logs' && (
            <div className="space-y-4">
              <div className="flex gap-2">
                <input
                  type="text"
                  value={logActionFilter}
                  onChange={(e) => setLogActionFilter(e.target.value)}
                  placeholder="Filter action (e.g. LOGIN, TOKEN, CONSENT)..."
                  className="px-3 py-2 rounded-lg border border-[#E4E4E7] bg-white text-xs w-72"
                />
                <button
                  type="button"
                  onClick={() => loadConsoleData(userSearch, logActionFilter)}
                  className="px-3.5 py-2 rounded-lg border border-[#E4E4E7] bg-white text-xs font-medium"
                >
                  Apply filter
                </button>
              </div>
              <div className="bg-white border border-[#E4E4E7] rounded-[14px] divide-y divide-[#E4E4E7] shadow-2xs text-xs">
                {auditLogs.map((l) => (
                  <div key={l.id} className="p-4 flex flex-wrap items-center justify-between gap-3">
                    <div className="space-y-0.5">
                      <div className="flex items-center gap-2">
                        <span
                          className={`px-2 py-0.5 rounded text-[10px] font-semibold border ${
                            l.status === 'SUCCESS'
                              ? 'bg-emerald-50 text-[#16A34A] border-emerald-200'
                              : 'bg-red-50 text-[#DC2626] border-red-200'
                          }`}
                        >
                          {l.status}
                        </span>
                        <span className="font-mono font-semibold text-[#18181B]">{l.action}</span>
                      </div>
                      <p className="text-[11px] text-[#71717A]">
                        Actor: {l.actor?.email || l.actorUserId || 'System'} · IP:{' '}
                        {l.ipAddress || '—'}
                      </p>
                    </div>
                    <span className="text-[#71717A]">
                      {new Date(l.timestamp).toLocaleString()}
                    </span>
                  </div>
                ))}
              </div>
            </div>
          )}

          {section === 'security' && (
            <div className="bg-white border border-[#E4E4E7] rounded-[14px] divide-y divide-[#E4E4E7] shadow-2xs text-xs">
              {securityLogs.length === 0 ? (
                <div className="p-10 text-center text-[#71717A]">No recent security alerts.</div>
              ) : (
                securityLogs.map((l) => (
                  <div key={l.id} className="p-4 flex items-center justify-between gap-3">
                    <div className="flex items-center gap-2.5">
                      <Activity className="w-4 h-4 text-[#DC2626]" />
                      <div>
                        <p className="font-mono font-semibold">{l.action}</p>
                        <p className="text-[11px] text-[#71717A]">
                          {l.actor?.email || l.actorUserId || 'System'} · IP: {l.ipAddress || '—'}
                        </p>
                      </div>
                    </div>
                    <span className="text-[#71717A]">{new Date(l.timestamp).toLocaleString()}</span>
                  </div>
                ))
              )}
            </div>
          )}

          {section === 'health' && (
            <div className="space-y-4">
              <div className="bg-white border border-[#E4E4E7] rounded-[14px] overflow-hidden shadow-2xs">
                <div className="px-5 py-3.5 border-b border-[#E4E4E7] flex items-center justify-between">
                  <span className="text-xs font-semibold text-[#18181B]">
                    Dual-Database Health &amp; Synchronization Telemetry
                  </span>
                  {canManageOperations && (
                    <button
                      type="button"
                      disabled={syncingDb}
                      onClick={async () => {
                        setSyncingDb(true);
                        try {
                          const r = await adminApi.triggerSyncReplay();
                          notify(
                            `Sync replay finished: ${r.replayed} replayed, ${r.remaining} remaining.`,
                            'success'
                          );
                          await loadConsoleData(userSearch, logActionFilter);
                        } catch (err) {
                          notify(err instanceof Error ? err.message : 'Sync failed.', 'error');
                        } finally {
                          setSyncingDb(false);
                        }
                      }}
                      className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg bg-[#6C47FF] hover:bg-[#5935E8] text-white text-xs font-semibold"
                    >
                      {syncingDb && <Loader2 className="w-3.5 h-3.5 animate-spin" />}
                      <span>Replay pending sync</span>
                    </button>
                  )}
                </div>

                <table className="w-full text-left border-collapse text-xs">
                  <thead>
                    <tr className="border-b border-[#E4E4E7] bg-[#FAFAFA] text-[11px] font-semibold uppercase text-[#71717A]">
                      <th className="py-3 px-5">Metric</th>
                      <th className="py-3 px-5">Live Status / Measured Value</th>
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-[#E4E4E7]">
                    {[
                      {
                        metric: 'PostgreSQL',
                        val: health?.databases.postgres.healthy ? 'Connected' : 'Unavailable',
                      },
                      {
                        metric: 'MongoDB',
                        val: health?.databases.mongodb.healthy ? 'Connected' : 'Unavailable',
                      },
                      {
                        metric: 'Current primary',
                        val:
                          health?.currentPrimary === 'mongodb' ? 'MongoDB (Failover)' : 'PostgreSQL',
                      },
                      {
                        metric: 'Failover mode',
                        val: health?.failoverMode ? 'Active' : 'Inactive',
                      },
                      {
                        metric: 'Pending synchronization',
                        val: String(health?.pendingSyncCount ?? 0),
                      },
                      {
                        metric: 'Last synchronization',
                        val: health?.lastSyncAt
                          ? new Date(health.lastSyncAt).toLocaleString()
                          : 'No pending recovery replay yet',
                      },
                      {
                        metric: 'PostgreSQL latency',
                        val:
                          health?.databases.postgres.latencyMs !== null &&
                          health?.databases.postgres.latencyMs !== undefined
                            ? `${health.databases.postgres.latencyMs} ms`
                            : 'N/A',
                      },
                      {
                        metric: 'MongoDB latency',
                        val:
                          health?.databases.mongodb.latencyMs !== null &&
                          health?.databases.mongodb.latencyMs !== undefined
                            ? `${health.databases.mongodb.latencyMs} ms`
                            : 'N/A',
                      },
                    ].map((row) => (
                      <tr key={row.metric}>
                        <td className="py-3 px-5 font-medium text-[#18181B]">{row.metric}</td>
                        <td className="py-3 px-5 font-mono text-[#71717A]">{row.val}</td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
            </div>
          )}

          {section === 'settings' && (
            <div className="bg-white border border-[#E4E4E7] rounded-[14px] p-6 space-y-4 shadow-2xs text-xs max-w-2xl">
              <div className="flex items-center gap-2 text-sm font-semibold text-[#18181B]">
                <CheckCircle2 className="w-4 h-4 text-[#16A34A]" />
                <span>Platform Security Invariants</span>
              </div>
              <ul className="space-y-2 text-[#71717A]">
                <li>• Password hashing: Argon2id with parameterized memory &amp; time cost</li>
                <li>• OIDC Token Signing: Asymmetric RS256 with JWKS discovery</li>
                <li>• OAuth Flow: Authorization Code + Mandatory PKCE (S256)</li>
                <li>• Administrator Secret Isolation: Raw passwords, MFA secrets &amp; raw API keys are never displayed</li>
                <li>• Tenant Isolation: Platform ADMINs cannot implicitly bypass private organization service ACLs</li>
              </ul>
            </div>
          )}
        </main>
      </div>
    </div>
  );
}
