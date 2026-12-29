'use client';

import React, { useCallback, useEffect, useState } from 'react';
import {
  AppWindow,
  ChevronDown,
  ChevronUp,
  Clock,
  ExternalLink,
  Loader2,
  Trash2,
} from 'lucide-react';
import { ConfirmDialog, useToast } from '@identityhub/ui';
import { DeveloperShell } from '@/components/DeveloperShell';
import { dashboardApi, type ConnectedApp } from '@/lib/api';

export default function ConnectedApplicationsPage() {
  const { notify } = useToast();
  const [apps, setApps] = useState<ConnectedApp[]>([]);
  const [isLoading, setIsLoading] = useState(true);
  const [expandedId, setExpandedId] = useState<string | null>(null);
  const [revokeTarget, setRevokeTarget] = useState<ConnectedApp | null>(null);
  const [revoking, setRevoking] = useState(false);

  const loadConnected = useCallback(async () => {
    setIsLoading(true);
    try {
      const res = await dashboardApi.user.getConnectedApps();
      setApps(res.apps || []);
    } catch (err) {
      notify(err instanceof Error ? err.message : 'Unable to load connected apps.', 'error');
    } finally {
      setIsLoading(false);
    }
  }, [notify]);

  useEffect(() => {
    void loadConnected();
  }, [loadConnected]);

  const handleRevoke = async () => {
    if (!revokeTarget) return;
    setRevoking(true);
    try {
      await dashboardApi.user.revokeConnectedApp(revokeTarget.clientId);
      setApps((prev) => prev.filter((a) => a.clientId !== revokeTarget.clientId));
      notify(`Revoked access and tokens for ${revokeTarget.clientName}.`, 'success');
      setRevokeTarget(null);
    } catch (err) {
      notify(err instanceof Error ? err.message : 'Failed to revoke access.', 'error');
    } finally {
      setRevoking(false);
    }
  };

  return (
    <DeveloperShell title="Connected applications" dotted={false}>
      <div className="max-w-4xl space-y-5">
        <p className="text-xs text-[#71717A]">
          Applications and workspaces where you have signed in using IdentityHub OAuth/OIDC.
          Applications you build and own appear separately under Applications.
        </p>

        {isLoading ? (
          <div className="bg-white border border-[#E4E4E7] rounded-[14px] p-12 flex justify-center">
            <Loader2 className="w-5 h-5 text-[#6C47FF] animate-spin" />
          </div>
        ) : apps.length === 0 ? (
          <div className="bg-white border border-[#E4E4E7] rounded-[14px] p-10 text-center space-y-2 shadow-2xs">
            <AppWindow className="w-7 h-7 text-[#71717A] mx-auto" />
            <h2 className="text-sm font-semibold text-[#18181B]">No connected applications yet</h2>
            <p className="text-xs text-[#71717A] max-w-md mx-auto">
              When you authorize an integrated application through IdentityHub OAuth 2.0 / OIDC, it
              will appear here with granted scopes and revocation controls.
            </p>
          </div>
        ) : (
          <div className="space-y-3">
            {apps.map((app) => {
              const expanded = expandedId === app.clientId;
              const initial = (app.clientName[0] || 'A').toUpperCase();
              return (
                <div
                  key={app.clientId}
                  className="bg-white border border-[#E4E4E7] rounded-[14px] overflow-hidden shadow-2xs"
                >
                  <div className="p-5 flex flex-wrap items-start justify-between gap-4">
                    <div className="flex items-start gap-3.5 min-w-0">
                      <div className="w-10 h-10 rounded-xl bg-[#6C47FF]/10 text-[#6C47FF] text-sm font-bold flex items-center justify-center shrink-0">
                        {initial}
                      </div>
                      <div className="space-y-1.5 min-w-0">
                        <div className="flex flex-wrap items-center gap-2">
                          <h2 className="text-sm font-semibold text-[#18181B]">{app.clientName}</h2>
                          <span className="px-2 py-0.5 rounded bg-[#F6F6F6] border border-[#E4E4E7] font-mono text-[10px] text-[#71717A]">
                            {app.clientId}
                          </span>
                          {typeof app.activeSessionsCount === 'number' && (
                            <span className="px-2 py-0.5 rounded bg-[#F6F6F6] border border-[#E4E4E7] text-[10px] font-medium text-[#18181B]">
                              {app.activeSessionsCount} active session
                              {app.activeSessionsCount === 1 ? '' : 's'}
                            </span>
                          )}
                        </div>
                        <div className="flex flex-wrap items-center gap-1.5">
                          {app.scopes.map((scope) => (
                            <span
                              key={scope}
                              className="px-2 py-0.5 rounded-md bg-[#F6F6F6] border border-[#E4E4E7] font-mono text-[10px] text-[#18181B]"
                            >
                              {scope}
                            </span>
                          ))}
                        </div>
                        <p className="text-[11px] text-[#71717A] flex items-center gap-1.5">
                          <Clock className="w-3 h-3" />
                          <span>
                            First connected {new Date(app.grantedAt).toLocaleDateString()} · Last
                            login{' '}
                            {app.lastUsedAt
                              ? new Date(app.lastUsedAt).toLocaleString()
                              : new Date(app.updatedAt).toLocaleString()}
                          </span>
                        </p>
                      </div>
                    </div>

                    <div className="flex items-center gap-2 shrink-0">
                      {app.launchUrl && (
                        <a
                          href={app.launchUrl}
                          target="_blank"
                          rel="noreferrer"
                          className="inline-flex items-center gap-1 px-3 py-1.5 rounded-lg border border-[#E4E4E7] bg-white hover:bg-[#EFEFEF] text-xs font-medium"
                        >
                          <span>Open</span>
                          <ExternalLink className="w-3 h-3 text-[#71717A]" />
                        </a>
                      )}
                      <button
                        type="button"
                        onClick={() => setExpandedId(expanded ? null : app.clientId)}
                        className="inline-flex items-center gap-1 px-3 py-1.5 rounded-lg border border-[#E4E4E7] bg-white hover:bg-[#EFEFEF] text-xs font-medium"
                      >
                        <span>Activity</span>
                        {expanded ? (
                          <ChevronUp className="w-3.5 h-3.5" />
                        ) : (
                          <ChevronDown className="w-3.5 h-3.5" />
                        )}
                      </button>
                      <button
                        type="button"
                        onClick={() => setRevokeTarget(app)}
                        className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg border border-red-200 text-[#DC2626] hover:bg-red-50 text-xs font-medium"
                      >
                        <Trash2 className="w-3.5 h-3.5" />
                        <span>Revoke access</span>
                      </button>
                    </div>
                  </div>

                  {expanded && (
                    <div className="px-5 py-3.5 bg-[#FAFAFA] border-t border-[#E4E4E7] space-y-2 text-xs">
                      <p className="font-semibold text-[#18181B]">Recent OAuth &amp; login events</p>
                      {app.recentAuditLogs.length === 0 ? (
                        <p className="text-[#71717A]">No recent audit events recorded.</p>
                      ) : (
                        <div className="space-y-1.5">
                          {app.recentAuditLogs.map((log) => (
                            <div
                              key={log.id}
                              className="flex items-center justify-between text-[11px] text-[#71717A]"
                            >
                              <span className="font-mono text-[#18181B]">{log.action}</span>
                              <span>{new Date(log.timestamp).toLocaleString()}</span>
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
      </div>

      <ConfirmDialog
        open={Boolean(revokeTarget)}
        title={`Revoke access for ${revokeTarget?.clientName || 'application'}?`}
        description="Deletes your OAuth consent, revokes active refresh tokens, and ends active application sessions for this service."
        confirmLabel="Revoke access"
        destructive
        loading={revoking}
        onCancel={() => setRevokeTarget(null)}
        onConfirm={handleRevoke}
      />
    </DeveloperShell>
  );
}
