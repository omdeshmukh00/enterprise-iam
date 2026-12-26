'use client';

import React, { useCallback, useEffect, useState } from 'react';
import { PortalShell } from '@/components/PortalShell';
import { api, ConnectedApp } from '@/lib/api';
import {
  AppWindow,
  ChevronDown,
  ChevronUp,
  ExternalLink,
  Loader2,
  ShieldAlert,
  Trash2,
  CheckCircle2,
  AlertCircle,
  Clock,
} from 'lucide-react';

export default function ConnectedAppsPage() {
  const [apps, setApps] = useState<ConnectedApp[]>([]);
  const [isLoading, setIsLoading] = useState(true);
  const [expandedAppId, setExpandedAppId] = useState<string | null>(null);
  const [confirmRevokeApp, setConfirmRevokeApp] = useState<ConnectedApp | null>(null);
  const [isRevoking, setIsRevoking] = useState(false);
  const [feedback, setFeedback] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);

  const loadApps = useCallback(async () => {
    setIsLoading(true);
    try {
      const res = await api.user.getConnectedApps();
      setApps(res.apps || []);
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Failed to load connected applications.');
    } finally {
      setIsLoading(false);
    }
  }, []);

  useEffect(() => {
    void loadApps();
  }, [loadApps]);

  const handleRevoke = async () => {
    if (!confirmRevokeApp) return;
    setIsRevoking(true);
    setError(null);
    setFeedback(null);
    try {
      await api.user.revokeConnectedApp(confirmRevokeApp.clientId);
      setApps((prev) => prev.filter((a) => a.clientId !== confirmRevokeApp.clientId));
      setFeedback(`Revoked all permissions and refresh tokens for ${confirmRevokeApp.clientName}.`);
      setConfirmRevokeApp(null);
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Failed to revoke access.');
    } finally {
      setIsRevoking(false);
    }
  };

  return (
    <PortalShell
      title="Connected Applications"
      subtitle="Review external and workspace OAuth applications you authorized, inspect access logs, or revoke data sharing."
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

      {isLoading ? (
        <div className="py-12 flex justify-center">
          <Loader2 className="w-6 h-6 text-slate-400 animate-spin" />
        </div>
      ) : apps.length === 0 ? (
        <div className="p-8 rounded-xl border border-dashed border-slate-200 bg-slate-50/50 text-center space-y-2">
          <AppWindow className="w-7 h-7 text-slate-400 mx-auto" />
          <p className="text-sm font-semibold text-slate-800">No applications connected yet</p>
          <p className="text-xs text-slate-500 max-w-md mx-auto">
            Apps appear here only after you sign in with IdentityHub SSO and grant consent. Launch Demo Workspace on port 3001 to connect GitHub Demo or Vercel Demo.
          </p>
        </div>
      ) : (
        <div className="space-y-3">
          {apps.map((app) => {
            const isExpanded = expandedAppId === app.clientId;
            return (
              <div
                key={app.id}
                className="rounded-xl border border-slate-200/80 bg-white overflow-hidden transition-shadow hover:shadow-sm"
              >
                <div className="p-4 sm:p-5 flex flex-col sm:flex-row sm:items-center justify-between gap-4">
                  <div className="flex items-start gap-3.5">
                    <div className="w-10 h-10 rounded-xl bg-slate-900 text-white flex items-center justify-center font-semibold text-sm shrink-0">
                      {app.clientName[0]?.toUpperCase() || 'A'}
                    </div>
                    <div className="space-y-1.5">
                      <div className="flex flex-wrap items-center gap-2">
                        <h3 className="text-sm font-semibold text-slate-900">{app.clientName}</h3>
                        <span
                          className={`px-2 py-0.5 rounded-full text-[10px] font-semibold border ${
                            app.isFirstParty
                              ? 'bg-slate-100 text-slate-700 border-slate-200'
                              : 'bg-sky-50 text-sky-700 border-sky-200'
                          }`}
                        >
                          {app.isFirstParty ? 'Workspace App' : 'External OAuth App'}
                        </span>
                      </div>

                      <div className="flex flex-wrap items-center gap-3 text-[11px] text-slate-500">
                        <span className="font-mono">{app.clientId}</span>
                        <span>•</span>
                        <span>Authorized {new Date(app.grantedAt).toLocaleDateString()}</span>
                        {app.lastUsedAt && (
                          <>
                            <span>•</span>
                            <span className="inline-flex items-center gap-1">
                              <Clock className="w-3 h-3" />
                              Last used {new Date(app.lastUsedAt).toLocaleString()}
                            </span>
                          </>
                        )}
                      </div>

                      <div className="flex flex-wrap gap-1.5 pt-0.5">
                        {app.scopes.map((scope) => (
                          <span
                            key={scope}
                            className="px-2 py-0.5 rounded-md bg-slate-100 text-slate-700 font-mono text-[10px] font-medium"
                          >
                            {scope}
                          </span>
                        ))}
                      </div>
                    </div>
                  </div>

                  <div className="flex flex-wrap items-center gap-2 shrink-0">
                    {app.launchUrl && (
                      <a
                        href={app.launchUrl}
                        target="_blank"
                        rel="noopener noreferrer"
                        className="inline-flex items-center gap-1 px-2.5 py-1.5 rounded-lg border border-slate-200 bg-white hover:bg-slate-50 text-xs font-medium text-slate-700"
                      >
                        <span>Open</span>
                        <ExternalLink className="w-3 h-3 text-slate-400" />
                      </a>
                    )}

                    <button
                      type="button"
                      onClick={() => setExpandedAppId(isExpanded ? null : app.clientId)}
                      className="inline-flex items-center gap-1 px-2.5 py-1.5 rounded-lg border border-slate-200 bg-white hover:bg-slate-50 text-xs font-medium text-slate-700"
                    >
                      <span>Activity &amp; Access Logs</span>
                      {isExpanded ? <ChevronUp className="w-3.5 h-3.5" /> : <ChevronDown className="w-3.5 h-3.5" />}
                    </button>

                    <button
                      type="button"
                      onClick={() => setConfirmRevokeApp(app)}
                      className="inline-flex items-center gap-1.5 px-2.5 py-1.5 rounded-lg border border-red-200 bg-red-50/50 hover:bg-red-50 text-xs font-medium text-red-700 transition-colors"
                    >
                      <Trash2 className="w-3.5 h-3.5" />
                      <span>Revoke Access &amp; Delete Data Sharing</span>
                    </button>
                  </div>
                </div>

                {/* Expandable Activity & Access Logs Drawer */}
                {isExpanded && (
                  <div className="px-5 py-4 bg-slate-50/70 border-t border-slate-200/80 space-y-2.5">
                    <p className="text-[11px] font-semibold uppercase tracking-wider text-slate-500">
                      Recent Audit Events for {app.clientName}
                    </p>
                    {!app.recentAuditLogs || app.recentAuditLogs.length === 0 ? (
                      <p className="text-xs text-slate-500">No recent OAuth events logged for this application.</p>
                    ) : (
                      <div className="divide-y divide-slate-200/70 bg-white rounded-lg border border-slate-200/80">
                        {app.recentAuditLogs.map((log) => (
                          <div key={log.id} className="px-3.5 py-2.5 flex items-center justify-between text-xs">
                            <div className="flex items-center gap-2.5">
                              <span className="font-mono font-semibold text-slate-800 text-[11px]">
                                {log.action}
                              </span>
                              <span
                                className={`px-1.5 py-0.5 rounded text-[10px] font-medium ${
                                  log.status === 'SUCCESS'
                                    ? 'bg-emerald-50 text-emerald-700'
                                    : 'bg-red-50 text-red-700'
                                }`}
                              >
                                {log.status}
                              </span>
                            </div>
                            <span className="text-[11px] text-slate-400">
                              {new Date(log.timestamp).toLocaleString()}
                            </span>
                          </div>
                        ))}
                      </div>
                    )}
                  </div>
                )}
              </div>
            );
          })}
        </div>
      )}

      {/* Revoke Confirmation Modal */}
      {confirmRevokeApp && (
        <div className="fixed inset-0 z-50 bg-slate-900/40 backdrop-blur-[1px] flex items-center justify-center p-4">
          <div className="w-full max-w-md bg-white border border-slate-200 rounded-2xl shadow-xl p-6 space-y-4">
            <div className="flex items-start gap-3">
              <div className="w-9 h-9 rounded-full bg-red-50 text-red-600 flex items-center justify-center shrink-0">
                <ShieldAlert className="w-5 h-5" />
              </div>
              <div>
                <h3 className="text-sm font-semibold text-slate-900">
                  Revoke {confirmRevokeApp.clientName}?
                </h3>
                <p className="text-xs text-slate-500 mt-1 leading-relaxed">
                  This deletes your OAuth consent across PostgreSQL and MongoDB, revokes all active refresh tokens for this app, and logs a <code className="font-mono">CONSENT_REVOKED</code> event.
                </p>
              </div>
            </div>

            <div className="flex items-center justify-end gap-2 pt-2">
              <button
                type="button"
                disabled={isRevoking}
                onClick={() => setConfirmRevokeApp(null)}
                className="px-3.5 py-2 rounded-lg border border-slate-200 text-xs font-medium text-slate-700 hover:bg-slate-50"
              >
                Cancel
              </button>
              <button
                type="button"
                disabled={isRevoking}
                onClick={handleRevoke}
                className="inline-flex items-center gap-1.5 px-3.5 py-2 rounded-lg bg-red-600 hover:bg-red-700 text-white text-xs font-semibold disabled:opacity-50"
              >
                {isRevoking && <Loader2 className="w-3.5 h-3.5 animate-spin" />}
                <span>Confirm Revoke</span>
              </button>
            </div>
          </div>
        </div>
      )}
    </PortalShell>
  );
}
