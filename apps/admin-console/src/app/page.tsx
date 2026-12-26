'use client';

import React, { useCallback, useEffect, useState } from 'react';
import {
  Activity,
  AlertTriangle,
  AppWindow,
  ArrowRight,
  Building2,
  CheckCircle2,
  Database,
  History,
  KeyRound,
  Loader2,
  LogOut,
  RefreshCw,
  Search,
  Shield,
  ShieldAlert,
  Users,
  XCircle,
} from 'lucide-react';
import {
  adminApi,
  type AdminAuditLog,
  type AdminOAuthClient,
  type AdminOrganization,
  type AdminUser,
  type SystemHealthResponse,
} from '@/lib/api';

type RegistryTab = 'organizations' | 'clients' | 'users' | 'audit';

const WEB_URL = (process.env.NEXT_PUBLIC_WEB_URL || 'http://localhost:3001').replace(/\/$/, '');
const DASHBOARD_URL = (process.env.NEXT_PUBLIC_DASHBOARD_URL || 'http://localhost:3002').replace(
  /\/$/,
  ''
);

export default function AdminConsolePage() {
  const [currentUser, setCurrentUser] = useState<AdminUser | null>(null);
  const [authChecked, setAuthChecked] = useState(false);

  const [tab, setTab] = useState<RegistryTab>('organizations');
  const [health, setHealth] = useState<SystemHealthResponse | null>(null);
  const [stats, setStats] = useState<{
    totalUsers: number;
    activeUsers: number;
    suspendedUsers: number;
  } | null>(null);
  const [organizations, setOrganizations] = useState<AdminOrganization[]>([]);
  const [clients, setClients] = useState<AdminOAuthClient[]>([]);
  const [users, setUsers] = useState<AdminUser[]>([]);
  const [auditLogs, setAuditLogs] = useState<AdminAuditLog[]>([]);
  const [userSearch, setUserSearch] = useState('');
  const [auditActionFilter, setAuditActionFilter] = useState('');

  const [isLoadingData, setIsLoadingData] = useState(false);
  const [banner, setBanner] = useState<{ type: 'ok' | 'err'; text: string } | null>(null);

  const loadConsoleData = useCallback(async (search = '', action = '') => {
    setIsLoadingData(true);
    try {
      const [hRes, sRes, oRes, cRes, uRes, aRes] = await Promise.allSettled([
        adminApi.getHealth(),
        adminApi.getStats(),
        adminApi.listOrganizations(),
        adminApi.listClients(),
        adminApi.listUsers(search),
        adminApi.getAuditLogs(action),
      ]);

      if (hRes.status === 'fulfilled') setHealth(hRes.value);
      if (sRes.status === 'fulfilled') setStats(sRes.value);
      if (oRes.status === 'fulfilled') setOrganizations(oRes.value.organizations || []);
      if (cRes.status === 'fulfilled') setClients(cRes.value.clients || []);
      if (uRes.status === 'fulfilled') setUsers(uRes.value.users || []);
      if (aRes.status === 'fulfilled') setAuditLogs(aRes.value.logs || []);
    } finally {
      setIsLoadingData(false);
    }
  }, []);

  useEffect(() => {
    let cancelled = false;
    adminApi
      .getMe()
      .then((res) => {
        if (cancelled) return;
        setCurrentUser(res.user);
        setAuthChecked(true);
        if (res.user.role === 'ADMIN') {
          void loadConsoleData();
        }
      })
      .catch(() => {
        if (cancelled) return;
        const returnTo =
          typeof window !== 'undefined' ? window.location.origin : 'http://localhost:3000';
        window.location.href = `${WEB_URL}/login?return_to=${encodeURIComponent(returnTo)}`;
      });

    return () => {
      cancelled = true;
    };
  }, [loadConsoleData]);

  const handleLogout = async () => {
    await adminApi.logout().catch(() => {});
    window.location.href = `${WEB_URL}/login`;
  };

  const handleToggleOrg = async (org: AdminOrganization) => {
    try {
      await adminApi.toggleOrganizationStatus(org.id, !org.isActive);
      setOrganizations((prev) =>
        prev.map((o) => (o.id === org.id ? { ...o, isActive: !org.isActive } : o))
      );
      setBanner({
        type: 'ok',
        text: `${org.name} is now ${!org.isActive ? 'active' : 'disabled'}.`,
      });
    } catch (err) {
      setBanner({ type: 'err', text: err instanceof Error ? err.message : 'Update failed' });
    }
  };

  const handleToggleClient = async (client: AdminOAuthClient) => {
    try {
      await adminApi.toggleClientStatus(client.clientId, !client.isActive);
      setClients((prev) =>
        prev.map((c) => (c.clientId === client.clientId ? { ...c, isActive: !c.isActive } : c))
      );
      setBanner({
        type: 'ok',
        text: `Client ${client.clientId} is now ${!client.isActive ? 'active' : 'disabled'}.`,
      });
    } catch (err) {
      setBanner({ type: 'err', text: err instanceof Error ? err.message : 'Update failed' });
    }
  };

  const handleToggleUserStatus = async (user: AdminUser) => {
    const nextStatus = user.status === 'ACTIVE' ? 'SUSPENDED' : 'ACTIVE';
    try {
      await adminApi.updateUserStatus(user.id, nextStatus);
      setUsers((prev) => prev.map((u) => (u.id === user.id ? { ...u, status: nextStatus } : u)));
      setBanner({ type: 'ok', text: `${user.email} status updated to ${nextStatus}.` });
    } catch (err) {
      setBanner({ type: 'err', text: err instanceof Error ? err.message : 'Update failed' });
    }
  };

  const handleToggleUserRole = async (user: AdminUser) => {
    const nextRole = user.role === 'ADMIN' ? 'USER' : 'ADMIN';
    try {
      await adminApi.updateUserRole(user.id, nextRole);
      setUsers((prev) => prev.map((u) => (u.id === user.id ? { ...u, role: nextRole } : u)));
      setBanner({ type: 'ok', text: `${user.email} system role updated to ${nextRole}.` });
    } catch (err) {
      setBanner({ type: 'err', text: err instanceof Error ? err.message : 'Role update failed' });
    }
  };

  const handleRevokeSessions = async (user: AdminUser) => {
    try {
      const res = await adminApi.revokeUserSessions(user.id);
      setBanner({
        type: 'ok',
        text: `Revoked ${res.revokedCount} active session(s) for ${user.email}.`,
      });
    } catch (err) {
      setBanner({ type: 'err', text: err instanceof Error ? err.message : 'Failed to revoke' });
    }
  };

  if (!authChecked || !currentUser) {
    return (
      <div className="min-h-screen flex flex-col items-center justify-center gap-3 bg-[#F8FAFC]">
        <Loader2 className="w-6 h-6 animate-spin text-slate-900" />
        <p className="text-xs font-medium text-slate-500">
          Checking Super-Admin authorization on IdentityHub...
        </p>
      </div>
    );
  }

  if (currentUser.role !== 'ADMIN') {
    return (
      <div className="min-h-screen flex items-center justify-center px-4 bg-[#F8FAFC]">
        <div className="max-w-md w-full bg-white border border-red-200 rounded-2xl shadow-card p-8 text-center space-y-4">
          <div className="mx-auto w-12 h-12 rounded-2xl bg-red-50 text-red-600 flex items-center justify-center border border-red-200">
            <ShieldAlert className="w-6 h-6" />
          </div>
          <div className="space-y-1.5">
            <h1 className="text-lg font-semibold text-slate-900">
              Access Denied: Super-Admin Only
            </h1>
            <p className="text-xs text-slate-600 leading-relaxed">
              Signed in as <span className="font-mono font-medium">{currentUser.email}</span> (role:{' '}
              <span className="font-mono">{currentUser.role}</span>). Platform registry and database
              controls require <span className="font-mono font-semibold">ADMIN</span> privileges.
            </p>
          </div>
          <div className="pt-2 flex flex-col sm:flex-row gap-2 justify-center">
            <a
              href={DASHBOARD_URL}
              className="inline-flex items-center justify-center gap-1.5 px-4 py-2 rounded-xl bg-slate-900 hover:bg-slate-800 text-white text-xs font-semibold transition"
            >
              <span>Go to Developer Dashboard</span>
              <ArrowRight className="w-3.5 h-3.5" />
            </a>
            <button
              type="button"
              onClick={handleLogout}
              className="inline-flex items-center justify-center gap-1.5 px-4 py-2 rounded-xl border border-slate-200 bg-white hover:bg-slate-50 text-slate-700 text-xs font-medium"
            >
              <LogOut className="w-3.5 h-3.5" />
              <span>Sign Out</span>
            </button>
          </div>
        </div>
      </div>
    );
  }

  return (
    <div className="min-h-screen bg-[#F8FAFC] text-slate-900">
      <header className="sticky top-0 z-20 bg-white/90 backdrop-blur border-b border-slate-200/80">
        <div className="max-w-7xl mx-auto px-4 sm:px-6 h-14 flex items-center justify-between gap-4">
          <div className="flex items-center gap-3">
            <div className="w-8 h-8 rounded-lg bg-slate-900 text-white flex items-center justify-center shadow-sm">
              <Shield className="w-4 h-4" />
            </div>
            <div>
              <div className="flex items-center gap-2">
                <span className="text-sm font-semibold tracking-tight text-slate-900">
                  EnterpriseIAM Admin Console
                </span>
                <span className="px-2 py-0.5 rounded-full text-[10px] font-semibold bg-amber-50 text-amber-800 border border-amber-200">
                  Super-Admin · Port 3000
                </span>
              </div>
              <p className="text-[11px] text-slate-500">
                Global dual-database telemetry, tenants, OAuth registry &amp; audit stream
              </p>
            </div>
          </div>

          <div className="flex items-center gap-2">
            <a
              href={DASHBOARD_URL}
              className="hidden sm:inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg border border-slate-200 bg-white hover:bg-slate-50 text-xs font-medium text-slate-700"
            >
              <span>Developer Dashboard</span>
              <ArrowRight className="w-3 h-3 text-slate-400" />
            </a>
            <button
              type="button"
              disabled={isLoadingData}
              onClick={() => void loadConsoleData(userSearch, auditActionFilter)}
              className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg bg-slate-900 text-white text-xs font-semibold hover:bg-slate-800 disabled:opacity-50"
            >
              <RefreshCw className={`w-3.5 h-3.5 ${isLoadingData ? 'animate-spin' : ''}`} />
              <span>Refresh</span>
            </button>
            <button
              type="button"
              onClick={handleLogout}
              title="Sign out"
              className="p-2 rounded-lg text-slate-500 hover:text-red-600 hover:bg-red-50 transition"
            >
              <LogOut className="w-4 h-4" />
            </button>
          </div>
        </div>
      </header>

      <main className="max-w-7xl mx-auto px-4 sm:px-6 py-7 space-y-6">
        {banner && (
          <div
            className={`p-3 rounded-xl border flex items-center justify-between text-xs ${
              banner.type === 'ok'
                ? 'bg-emerald-50 border-emerald-200 text-emerald-800'
                : 'bg-red-50 border-red-200 text-red-800'
            }`}
          >
            <div className="flex items-center gap-2">
              {banner.type === 'ok' ? (
                <CheckCircle2 className="w-4 h-4 shrink-0" />
              ) : (
                <AlertTriangle className="w-4 h-4 shrink-0" />
              )}
              <span>{banner.text}</span>
            </div>
            <button
              type="button"
              onClick={() => setBanner(null)}
              className="text-[11px] font-medium underline"
            >
              Dismiss
            </button>
          </div>
        )}

        {/* Dual-Database Health Monitor */}
        <section className="grid grid-cols-1 md:grid-cols-4 gap-4">
          {[
            { label: 'Supabase PostgreSQL (Primary)', node: health?.databases.postgres },
            { label: 'MongoDB Failover Store', node: health?.databases.mongodb },
          ].map(({ label, node }) => (
            <div
              key={label}
              className="p-4 rounded-xl border border-slate-200/80 bg-white shadow-sm space-y-2"
            >
              <div className="flex items-center justify-between gap-2">
                <div className="flex items-center gap-2 min-w-0">
                  <Database className="w-4 h-4 text-slate-700 shrink-0" />
                  <span className="text-xs font-semibold text-slate-900 truncate">{label}</span>
                </div>
                <span
                  className={`px-2 py-0.5 rounded-full text-[10px] font-semibold border shrink-0 ${
                    node?.healthy
                      ? 'bg-emerald-50 text-emerald-700 border-emerald-200'
                      : 'bg-red-50 text-red-700 border-red-200'
                  }`}
                >
                  {node?.healthy ? 'Healthy' : 'Degraded'}
                </span>
              </div>
              <div className="flex items-center justify-between text-[11px] text-slate-500">
                <span>
                  Latency:{' '}
                  <strong className="font-mono text-slate-800">
                    {node?.latencyMs !== null && node?.latencyMs !== undefined
                      ? `${node.latencyMs}ms`
                      : '—'}
                  </strong>
                </span>
                <span>{node?.configured ? 'Configured' : 'Not Configured'}</span>
              </div>
              {node?.error && (
                <p className="text-[10px] text-red-600 font-mono truncate">{node.error}</p>
              )}
            </div>
          ))}

          <div className="p-4 rounded-xl border border-slate-200/80 bg-white shadow-sm space-y-1.5">
            <div className="flex items-center justify-between">
              <span className="text-xs font-semibold text-slate-900">Failover Sync Queue</span>
              <Activity className="w-4 h-4 text-slate-500" />
            </div>
            <p className="text-2xl font-bold text-slate-900">{health?.pendingSyncCount ?? 0}</p>
            <p className="text-[11px] text-slate-500">
              Pending background Postgres reconciliation writes
            </p>
          </div>

          <div className="p-4 rounded-xl border border-slate-200/80 bg-white shadow-sm space-y-1.5">
            <div className="flex items-center justify-between">
              <span className="text-xs font-semibold text-slate-900">Platform Totals</span>
              <Users className="w-4 h-4 text-slate-500" />
            </div>
            <p className="text-2xl font-bold text-slate-900">{stats?.totalUsers ?? '—'}</p>
            <p className="text-[11px] text-slate-500">
              {organizations.length} orgs · {clients.length} OAuth clients ·{' '}
              {stats?.suspendedUsers ?? 0} suspended
            </p>
          </div>
        </section>

        {/* Global Registry */}
        <section className="rounded-2xl border border-slate-200/80 bg-white shadow-card overflow-hidden">
          <div className="px-5 pt-4 border-b border-slate-200/80 flex flex-wrap items-center justify-between gap-3">
            <div className="flex items-center gap-1">
              {(
                [
                  { id: 'organizations', label: `Organizations (${organizations.length})`, icon: Building2 },
                  { id: 'clients', label: `OAuth Clients (${clients.length})`, icon: AppWindow },
                  { id: 'users', label: `Users (${users.length})`, icon: Users },
                  { id: 'audit', label: `Audit Logs (${auditLogs.length})`, icon: History },
                ] as const
              ).map(({ id, label, icon: Icon }) => (
                <button
                  key={id}
                  type="button"
                  onClick={() => setTab(id)}
                  className={`inline-flex items-center gap-1.5 px-3.5 py-2.5 text-xs font-semibold border-b-2 transition-colors ${
                    tab === id
                      ? 'border-slate-900 text-slate-900'
                      : 'border-transparent text-slate-500 hover:text-slate-800'
                  }`}
                >
                  <Icon className="w-3.5 h-3.5" />
                  <span>{label}</span>
                </button>
              ))}
            </div>
          </div>

          {tab === 'organizations' && (
            <div className="divide-y divide-slate-100">
              {organizations.map((org) => (
                <div
                  key={org.id}
                  className="px-5 py-4 flex flex-col sm:flex-row sm:items-center justify-between gap-4"
                >
                  <div className="flex items-center gap-3">
                    <span
                      className="w-9 h-9 rounded-lg text-white text-xs font-bold flex items-center justify-center shrink-0"
                      style={{ backgroundColor: org.primaryColor || '#0F172A' }}
                    >
                      {org.name.slice(0, 2).toUpperCase()}
                    </span>
                    <div>
                      <div className="flex items-center gap-2">
                        <span className="text-sm font-semibold text-slate-900">{org.name}</span>
                        <span className="font-mono text-[11px] text-slate-500">/{org.slug}</span>
                        {org.requireMfa && (
                          <span className="px-2 py-0.5 rounded-full text-[10px] font-semibold bg-amber-50 text-amber-700 border border-amber-200">
                            MFA Enforced
                          </span>
                        )}
                      </div>
                      <p className="text-xs text-slate-500 mt-0.5">
                        {org.memberCount} member(s) · {org.clientCount} linked service(s) · Created{' '}
                        {new Date(org.createdAt).toLocaleDateString()}
                      </p>
                    </div>
                  </div>

                  <button
                    type="button"
                    onClick={() => handleToggleOrg(org)}
                    className={`px-3 py-1.5 rounded-lg text-xs font-semibold border ${
                      org.isActive
                        ? 'bg-emerald-50 text-emerald-700 border-emerald-200 hover:bg-emerald-100'
                        : 'bg-slate-100 text-slate-600 border-slate-200 hover:bg-slate-200'
                    }`}
                  >
                    {org.isActive ? 'Active' : 'Disabled'}
                  </button>
                </div>
              ))}
              {organizations.length === 0 && (
                <div className="p-8 text-center text-xs text-slate-500">
                  No organizations registered yet.
                </div>
              )}
            </div>
          )}

          {tab === 'clients' && (
            <div className="divide-y divide-slate-100">
              {clients.map((c) => (
                <div
                  key={c.clientId}
                  className="px-5 py-4 flex flex-col sm:flex-row sm:items-center justify-between gap-4"
                >
                  <div className="space-y-1">
                    <div className="flex flex-wrap items-center gap-2">
                      <span className="text-sm font-semibold text-slate-900">{c.name}</span>
                      <span className="px-2 py-0.5 rounded bg-slate-100 font-mono text-[11px] text-slate-700">
                        {c.clientId}
                      </span>
                      <span
                        className={`px-2 py-0.5 rounded-full text-[10px] font-semibold border ${
                          c.isFirstParty
                            ? 'bg-cyan-50 text-cyan-800 border-cyan-200'
                            : 'bg-slate-100 text-slate-600 border-slate-200'
                        }`}
                      >
                        {c.isFirstParty ? 'B2B / First-Party' : 'Third-Party / Personal'}
                      </span>
                      <span className="px-2 py-0.5 rounded text-[10px] font-mono bg-slate-50 border border-slate-200 text-slate-600">
                        {c.clientType}
                      </span>
                    </div>
                    <p className="text-[11px] font-mono text-slate-500">
                      Redirects: {c.redirectUris.join(', ')}
                    </p>
                    <p className="text-[11px] text-slate-400">
                      Scopes: {c.allowedScopes.join(' ')}
                    </p>
                  </div>

                  <button
                    type="button"
                    onClick={() => handleToggleClient(c)}
                    className={`px-3 py-1.5 rounded-lg text-xs font-semibold border shrink-0 ${
                      c.isActive
                        ? 'bg-emerald-50 text-emerald-700 border-emerald-200 hover:bg-emerald-100'
                        : 'bg-slate-100 text-slate-600 border-slate-200 hover:bg-slate-200'
                    }`}
                  >
                    {c.isActive ? 'Active' : 'Disabled'}
                  </button>
                </div>
              ))}
            </div>
          )}

          {tab === 'users' && (
            <div>
              <div className="p-4 border-b border-slate-100 flex items-center gap-2">
                <Search className="w-4 h-4 text-slate-400" />
                <input
                  type="text"
                  value={userSearch}
                  onChange={(e) => setUserSearch(e.target.value)}
                  onKeyDown={(e) => {
                    if (e.key === 'Enter') void loadConsoleData(userSearch, auditActionFilter);
                  }}
                  placeholder="Search user email or name and press Enter..."
                  className="flex-1 text-xs bg-transparent focus:outline-none text-slate-800"
                />
                <button
                  type="button"
                  onClick={() => void loadConsoleData(userSearch, auditActionFilter)}
                  className="px-3 py-1.5 rounded-lg bg-slate-100 hover:bg-slate-200 text-xs font-medium text-slate-700"
                >
                  Search
                </button>
              </div>
              <div className="divide-y divide-slate-100">
                {users.map((u) => (
                  <div
                    key={u.id}
                    className="px-5 py-3.5 flex flex-col md:flex-row md:items-center justify-between gap-3 text-xs"
                  >
                    <div>
                      <div className="flex flex-wrap items-center gap-2">
                        <span className="font-semibold text-slate-900">
                          {u.firstName} {u.lastName}
                        </span>
                        <span className="font-mono text-slate-500">{u.email}</span>
                        <span
                          className={`px-2 py-0.5 rounded-full text-[10px] font-semibold border ${
                            u.role === 'ADMIN'
                              ? 'bg-amber-50 text-amber-800 border-amber-200'
                              : 'bg-slate-100 text-slate-700 border-slate-200'
                          }`}
                        >
                          {u.role}
                        </span>
                        <span
                          className={`px-2 py-0.5 rounded-full text-[10px] font-semibold border ${
                            u.status === 'ACTIVE'
                              ? 'bg-emerald-50 text-emerald-700 border-emerald-200'
                              : 'bg-red-50 text-red-700 border-red-200'
                          }`}
                        >
                          {u.status}
                        </span>
                        {u.totpEnabled && (
                          <span className="inline-flex items-center gap-1 px-2 py-0.5 rounded-full text-[10px] bg-indigo-50 text-indigo-700 border border-indigo-200">
                            <KeyRound className="w-2.5 h-2.5" /> TOTP
                          </span>
                        )}
                      </div>
                      <p className="text-[11px] text-slate-400 mt-0.5">
                        Joined {new Date(u.createdAt).toLocaleDateString()} · Last login:{' '}
                        {u.lastLoginAt ? new Date(u.lastLoginAt).toLocaleString() : 'Never'}
                      </p>
                    </div>

                    <div className="flex flex-wrap items-center gap-2 shrink-0">
                      <button
                        type="button"
                        onClick={() => handleToggleUserRole(u)}
                        className="px-2.5 py-1.5 rounded-lg border border-slate-200 bg-white hover:bg-slate-50 text-[11px] font-medium text-slate-700"
                      >
                        {u.role === 'ADMIN' ? 'Demote to USER' : 'Make ADMIN'}
                      </button>
                      <button
                        type="button"
                        onClick={() => handleRevokeSessions(u)}
                        className="px-2.5 py-1.5 rounded-lg border border-slate-200 bg-white hover:bg-slate-50 text-[11px] font-medium text-slate-700"
                      >
                        Revoke Sessions
                      </button>
                      <button
                        type="button"
                        onClick={() => handleToggleUserStatus(u)}
                        className={`px-2.5 py-1.5 rounded-lg text-[11px] font-semibold border ${
                          u.status === 'ACTIVE'
                            ? 'border-red-200 text-red-700 hover:bg-red-50'
                            : 'border-emerald-200 text-emerald-700 hover:bg-emerald-50'
                        }`}
                      >
                        {u.status === 'ACTIVE' ? 'Suspend' : 'Activate'}
                      </button>
                    </div>
                  </div>
                ))}
              </div>
            </div>
          )}

          {tab === 'audit' && (
            <div>
              <div className="p-4 border-b border-slate-100 flex items-center gap-2">
                <Search className="w-4 h-4 text-slate-400" />
                <input
                  type="text"
                  value={auditActionFilter}
                  onChange={(e) => setAuditActionFilter(e.target.value)}
                  onKeyDown={(e) => {
                    if (e.key === 'Enter') void loadConsoleData(userSearch, auditActionFilter);
                  }}
                  placeholder="Filter by exact action (e.g. LOGIN_SUCCESS, CONSENT_REVOKED)..."
                  className="flex-1 text-xs bg-transparent focus:outline-none text-slate-800"
                />
                <button
                  type="button"
                  onClick={() => void loadConsoleData(userSearch, auditActionFilter)}
                  className="px-3 py-1.5 rounded-lg bg-slate-100 hover:bg-slate-200 text-xs font-medium text-slate-700"
                >
                  Filter
                </button>
              </div>
              <div className="divide-y divide-slate-100 max-h-[520px] overflow-auto">
                {auditLogs.map((log) => (
                  <div
                    key={log.id}
                    className="px-5 py-3 flex items-center justify-between gap-3 text-xs"
                  >
                    <div className="flex items-center gap-2.5 min-w-0">
                      {log.status === 'SUCCESS' ? (
                        <CheckCircle2 className="w-4 h-4 text-emerald-500 shrink-0" />
                      ) : (
                        <XCircle className="w-4 h-4 text-red-500 shrink-0" />
                      )}
                      <div className="min-w-0">
                        <div className="flex flex-wrap items-center gap-2">
                          <span className="font-mono font-semibold text-slate-800">
                            {log.action}
                          </span>
                          <span className="text-slate-500">
                            {log.resourceType}
                            {log.resourceId ? `:${log.resourceId}` : ''}
                          </span>
                        </div>
                        <p className="text-[11px] text-slate-400 truncate">
                          Actor: {log.actor?.email || log.actorUserId || 'System'} · IP:{' '}
                          {log.ipAddress || '—'}
                        </p>
                      </div>
                    </div>
                    <span className="text-[11px] text-slate-400 whitespace-nowrap">
                      {new Date(log.timestamp).toLocaleString()}
                    </span>
                  </div>
                ))}
              </div>
            </div>
          )}
        </section>
      </main>
    </div>
  );
}
