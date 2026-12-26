'use client';

import React, { useCallback, useEffect, useState } from 'react';
import { PortalShell } from '@/components/PortalShell';
import { useAuth } from '@/context/AuthContext';
import {
  api,
  AuditLogItem,
  OAuthClientItem,
  SystemHealthResponse,
} from '@/lib/api';
import {
  Database,
  RefreshCw,
  Loader2,
  ShieldAlert,
  AppWindow,
  History,
  CheckCircle2,
  XCircle,
} from 'lucide-react';

export default function AdminSystemPage() {
  const { isAdmin } = useAuth();
  const [health, setHealth] = useState<SystemHealthResponse | null>(null);
  const [clients, setClients] = useState<OAuthClientItem[]>([]);
  const [auditLogs, setAuditLogs] = useState<AuditLogItem[]>([]);
  const [stats, setStats] = useState<{
    totalUsers: number;
    activeUsers: number;
    suspendedUsers: number;
  } | null>(null);
  const [isLoading, setIsLoading] = useState(true);

  const loadAll = useCallback(async () => {
    setIsLoading(true);
    try {
      const [h, c, s, a] = await Promise.allSettled([
        api.public.getHealth(),
        api.admin.listClients(),
        api.admin.getStats(),
        api.admin.getAuditLogs(15),
      ]);
      if (h.status === 'fulfilled') setHealth(h.value);
      if (c.status === 'fulfilled') setClients(c.value.clients || []);
      if (s.status === 'fulfilled') setStats(s.value);
      if (a.status === 'fulfilled') setAuditLogs(a.value.logs || []);
    } finally {
      setIsLoading(false);
    }
  }, []);

  useEffect(() => {
    if (isAdmin) {
      void loadAll();
    } else {
      setIsLoading(false);
    }
  }, [isAdmin, loadAll]);

  const handleToggleClient = async (client: OAuthClientItem) => {
    await api.admin.toggleClientStatus(client.clientId, !client.isActive);
    setClients((prev) =>
      prev.map((c) => (c.clientId === client.clientId ? { ...c, isActive: !c.isActive } : c))
    );
  };

  if (!isAdmin) {
    return (
      <PortalShell title="System & Dual-DB Health" subtitle="Platform administration console.">
        <div className="p-8 rounded-xl border border-red-200 bg-red-50/60 text-center space-y-2">
          <ShieldAlert className="w-7 h-7 text-red-600 mx-auto" />
          <p className="text-sm font-semibold text-slate-900">Administrator Role Required</p>
          <p className="text-xs text-slate-600">
            This portal requires system role <code className="font-mono">ADMIN</code>.
          </p>
        </div>
      </PortalShell>
    );
  }

  return (
    <PortalShell
      title="System & Dual-DB Health"
      subtitle="Live PostgreSQL + MongoDB failover telemetry, registered OAuth clients, and audit stream."
    >
      <div className="flex items-center justify-between">
        <div className="flex items-center gap-3 text-xs">
          <span className="px-2.5 py-1 rounded-full bg-slate-100 font-medium text-slate-700">
            Users: {stats?.totalUsers ?? '—'}
          </span>
          <span className="px-2.5 py-1 rounded-full bg-emerald-50 text-emerald-700 border border-emerald-200 font-medium">
            Active: {stats?.activeUsers ?? '—'}
          </span>
          <span className="px-2.5 py-1 rounded-full bg-slate-100 text-slate-700 font-medium">
            Pending Sync: {health?.pendingSyncCount ?? 0}
          </span>
        </div>

        <button
          type="button"
          disabled={isLoading}
          onClick={loadAll}
          className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg bg-slate-900 text-white text-xs font-semibold hover:bg-slate-800 disabled:opacity-50"
        >
          <RefreshCw className={`w-3.5 h-3.5 ${isLoading ? 'animate-spin' : ''}`} />
          <span>Refresh</span>
        </button>
      </div>

      {/* Dual-Database Health Cards */}
      <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
        {[
          { label: 'Supabase PostgreSQL (Primary)', node: health?.databases.postgres },
          { label: 'MongoDB Atlas / Failover Store', node: health?.databases.mongodb },
        ].map(({ label, node }) => (
          <div key={label} className="p-4 rounded-xl border border-slate-200/80 bg-white space-y-2">
            <div className="flex items-center justify-between">
              <div className="flex items-center gap-2">
                <Database className="w-4 h-4 text-slate-700" />
                <span className="text-xs font-semibold text-slate-900">{label}</span>
              </div>
              <span
                className={`px-2 py-0.5 rounded-full text-[10px] font-semibold border ${
                  node?.healthy
                    ? 'bg-emerald-50 text-emerald-700 border-emerald-200'
                    : 'bg-red-50 text-red-700 border-red-200'
                }`}
              >
                {node?.healthy ? 'Healthy' : 'Degraded'}
              </span>
            </div>
            <div className="flex items-center justify-between text-[11px] text-slate-500">
              <span>Latency: {node?.latencyMs !== null && node?.latencyMs !== undefined ? `${node.latencyMs}ms` : '—'}</span>
              <span>Configured: {node?.configured ? 'Yes' : 'No'}</span>
            </div>
            {node?.error && <p className="text-[11px] text-red-600 font-mono truncate">{node.error}</p>}
          </div>
        ))}
      </div>

      {/* Registered OAuth Clients */}
      <div className="rounded-xl border border-slate-200/80 bg-white overflow-hidden">
        <div className="px-4 py-3 border-b border-slate-100 flex items-center justify-between">
          <div className="flex items-center gap-2">
            <AppWindow className="w-4 h-4 text-slate-700" />
            <h2 className="text-xs font-semibold text-slate-900">
              OAuth 2.0 Client Registry ({clients.length})
            </h2>
          </div>
        </div>
        {isLoading ? (
          <div className="py-8 flex justify-center">
            <Loader2 className="w-5 h-5 animate-spin text-slate-400" />
          </div>
        ) : (
          <div className="divide-y divide-slate-100">
            {clients.map((c) => (
              <div key={c.id} className="p-3.5 flex items-center justify-between gap-3 text-xs">
                <div>
                  <div className="flex items-center gap-2">
                    <span className="font-semibold text-slate-900">{c.name}</span>
                    <span className="font-mono text-[11px] text-slate-500">{c.clientId}</span>
                  </div>
                  <p className="text-[11px] text-slate-400 font-mono mt-0.5">
                    {c.redirectUris.join(', ')}
                  </p>
                </div>
                <button
                  type="button"
                  onClick={() => handleToggleClient(c)}
                  className={`px-2.5 py-1 rounded-lg text-[11px] font-semibold border ${
                    c.isActive
                      ? 'bg-emerald-50 text-emerald-700 border-emerald-200'
                      : 'bg-slate-100 text-slate-600 border-slate-200'
                  }`}
                >
                  {c.isActive ? 'Active' : 'Disabled'}
                </button>
              </div>
            ))}
          </div>
        )}
      </div>

      {/* Global Audit Log Stream */}
      <div className="rounded-xl border border-slate-200/80 bg-white overflow-hidden">
        <div className="px-4 py-3 border-b border-slate-100 flex items-center gap-2">
          <History className="w-4 h-4 text-slate-700" />
          <h2 className="text-xs font-semibold text-slate-900">Global Audit Log Stream</h2>
        </div>
        <div className="divide-y divide-slate-100">
          {auditLogs.map((log) => (
            <div key={log.id} className="px-4 py-2.5 flex items-center justify-between text-xs">
              <div className="flex items-center gap-2.5 min-w-0">
                {log.status === 'SUCCESS' ? (
                  <CheckCircle2 className="w-3.5 h-3.5 text-emerald-600 shrink-0" />
                ) : (
                  <XCircle className="w-3.5 h-3.5 text-red-600 shrink-0" />
                )}
                <span className="font-mono font-semibold text-slate-900 text-[11px]">{log.action}</span>
                <span className="text-[11px] text-slate-500 truncate">
                  {log.actor?.email || log.resourceId || 'System'}
                </span>
              </div>
              <span className="text-[11px] text-slate-400 shrink-0">
                {new Date(log.timestamp).toLocaleTimeString()}
              </span>
            </div>
          ))}
        </div>
      </div>
    </PortalShell>
  );
}
