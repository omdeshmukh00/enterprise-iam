'use client';

import React, { useCallback, useEffect, useState } from 'react';
import {
  AlertCircle,
  AppWindow,
  CheckCircle2,
  ChevronDown,
  ChevronUp,
  Clock,
  ExternalLink,
  Loader2,
  ShieldAlert,
  Trash2,
} from 'lucide-react';
import { DashboardShell } from '@/components/DashboardShell';
import { dashboardApi, type ConnectedApp } from '@/lib/api';

const NEON_MAIN_URL = (process.env.NEXT_PUBLIC_NEON_MAIN_URL || 'http://localhost:5173').replace(
  /\/$/,
  ''
);

export default function ConnectedApplicationsPage() {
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
      const res = await dashboardApi.user.getConnectedApps();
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
      await dashboardApi.user.revokeConnectedApp(confirmRevokeApp.clientId);
      setApps((prev) => prev.filter((a) => a.clientId !== confirmRevokeApp.clientId));
      setFeedback(
        `Revoked all permissions and refresh tokens for ${confirmRevokeApp.clientName}.`
      );
      setConfirmRevokeApp(null);
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Failed to revoke access.');
    } finally {
      setIsRevoking(false);
    }
  };

  return (
    <DashboardShell
      title="Connected Applications"
      subtitle="External third-party services (GitHub, Eraser.io, Whisperflow, Vercel) you authorized via EnterpriseIAM SSO."
      workspaceLabel="Connected Applications"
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
        <div className="p-8 rounded-2xl border border-dashed border-slate-200 bg-slate-50/50 text-center space-y-3">
          <AppWindow className="w-7 h-7 text-slate-400 mx-auto" />
          <p className="text-sm font-semibold text-slate-800">No applications connected yet</p>
          <p className="text-xs text-slate-500 max-w-md mx-auto">
            Apps appear here once you sign in via OAuth 2.0 consent (e.g., GitHub, Eraser.io, or
            Whisperflow from the live demo launcher on port 5173).
          </p>
          <a
            href={`${NEON_MAIN_URL}/external`}
            target="_blank"
            rel="noreferrer"
            className="inline-flex items-center gap-1.5 px-3.5 py-2 rounded-xl bg-slate-900 text-white text-xs font-semibold hover:bg-slate-800"
          >
            <span>Test Third-Party SSO Apps (:5173)</span>
            <ExternalLink className="w-3.5 h-3.5" />
          </a>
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
                              ? 'bg-cyan-50 text-cyan-800 border-cyan-200'
                              : 'bg-slate-100 text-slate-700 border-slate-200'
                          }`}
                        >
                          {app.isFirstParty ? 'B2B Suite App' : 'Third-Party OAuth App'}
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
                      <span>Activity Logs ({app.recentAuditLogs.length})</span>
                      {isExpanded ? (
                        <ChevronUp className="w-3.5 h-3.5" />
                      ) : (
                        <ChevronDown className="w-3.5 h-3.5" />
                      )}
                    </button>

                    <button
                      type="button"
                      onClick={() => setConfirmRevokeApp(app)}
                      className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg border border-red-200 bg-red-50/70 hover:bg-red-100 text-xs font-medium text-red-700 transition"
                    >
                      <Trash2 className="w-3.5 h-3.5" />
                      <span>Revoke Access &amp; Delete Data Sharing</span>
                    </button>
                  </div>
                </div>

                {isExpanded && (
                  <div className="border-t border-slate-100 bg-slate-50/60 px-5 py-3.5 space-y-2">
                    <p className="text-[11px] font-semibold uppercase tracking-wider text-slate-400">
                      Recent OAuth Activity Logs
                    </p>
                    {app.recentAuditLogs.length === 0 ? (
                      <p className="text-xs text-slate-500">No recent audit events recorded.</p>
                    ) : (
                      <div className="divide-y divide-slate-200/70">
                        {app.recentAuditLogs.map((log) => (
                          <div
                            key={log.id}
                            className="py-2 flex items-center justify-between gap-2 text-xs"
                          >
                            <div className="flex items-center gap-2">
                              <span
                                className={`px-1.5 py-0.5 rounded font-mono text-[10px] font-medium ${
                                  log.status === 'SUCCESS'
                                    ? 'bg-emerald-50 text-emerald-700 border border-emerald-200'
                                    : 'bg-red-50 text-red-700 border border-red-200'
                                }`}
                              >
                                {log.action}
                              </span>
                              <span className="text-slate-500">{log.ipAddress || 'localhost'}</span>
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

      {confirmRevokeApp && (
        <div className="fixed inset-0 z-50 bg-slate-950/40 backdrop-blur-[2px] flex items-center justify-center p-4">
          <div className="w-full max-w-md bg-white rounded-2xl border border-slate-200 shadow-card p-6 space-y-4">
            <div className="flex items-start gap-3">
              <div className="w-9 h-9 rounded-full bg-red-50 border border-red-200 text-red-600 flex items-center justify-center shrink-0">
                <ShieldAlert className="w-4 h-4" />
              </div>
              <div>
                <h3 className="text-sm font-semibold text-slate-900">
                  Revoke access for {confirmRevokeApp.clientName}?
                </h3>
                <p className="text-xs text-slate-500 mt-1">
                  This immediately revokes all OAuth refresh tokens, deletes consent data sharing,
                  and requires re-authorization next time you sign in.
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
                <span>Revoke &amp; Delete Data Sharing</span>
              </button>
            </div>
          </div>
        </div>
      )}
    </DashboardShell>
  );
}
