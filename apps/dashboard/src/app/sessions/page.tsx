'use client';

import React, { useCallback, useEffect, useState } from 'react';
import { DashboardShell } from '@/components/DashboardShell';
import { useAuth } from '@/context/AuthContext';
import { dashboardApi, type SessionItem } from '@/lib/api';
import { AlertCircle, CheckCircle2, Laptop, Loader2, LogOut, Trash2 } from 'lucide-react';

export default function ActiveSessionsPage() {
  const { logout } = useAuth();
  const [sessions, setSessions] = useState<SessionItem[]>([]);
  const [isLoading, setIsLoading] = useState(true);
  const [revokingId, setRevokingId] = useState<string | null>(null);
  const [feedback, setFeedback] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);

  const loadSessions = useCallback(async () => {
    setIsLoading(true);
    try {
      const res = await dashboardApi.user.getSessions();
      setSessions(res.sessions || []);
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Failed to load sessions.');
    } finally {
      setIsLoading(false);
    }
  }, []);

  useEffect(() => {
    void loadSessions();
  }, [loadSessions]);

  const handleRevoke = async (sessionId: string) => {
    setRevokingId(sessionId);
    setError(null);
    setFeedback(null);
    try {
      const res = await dashboardApi.user.revokeSession(sessionId);
      setSessions((prev) => prev.filter((s) => s.id !== sessionId));
      setFeedback(res.message || 'Session revoked.');
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Failed to revoke session.');
    } finally {
      setRevokingId(null);
    }
  };

  const handleLogoutAll = async () => {
    await dashboardApi.auth.logoutAll();
    await logout();
  };

  return (
    <DashboardShell
      title="Active SSO Sessions"
      subtitle="Inspect and revoke central EnterpriseIAM sessions across browsers and devices."
      workspaceLabel="Active Sessions"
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

      <div className="flex items-center justify-between">
        <p className="text-xs text-slate-500">
          {sessions.length} active session{sessions.length === 1 ? '' : 's'}
        </p>
        <button
          type="button"
          onClick={handleLogoutAll}
          className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg border border-red-200 text-red-700 hover:bg-red-50 text-xs font-medium"
        >
          <LogOut className="w-3.5 h-3.5" />
          <span>Revoke All Sessions</span>
        </button>
      </div>

      {isLoading ? (
        <div className="py-12 flex justify-center">
          <Loader2 className="w-6 h-6 text-slate-400 animate-spin" />
        </div>
      ) : (
        <div className="divide-y divide-slate-200/80 border border-slate-200/80 rounded-xl overflow-hidden bg-white">
          {sessions.map((s) => (
            <div key={s.id} className="p-4 flex items-center justify-between gap-4">
              <div className="flex items-start gap-3 min-w-0">
                <div className="w-9 h-9 rounded-lg bg-slate-100 text-slate-700 flex items-center justify-center shrink-0">
                  <Laptop className="w-4 h-4" />
                </div>
                <div className="min-w-0 space-y-0.5">
                  <div className="flex items-center gap-2">
                    <span className="text-xs font-semibold text-slate-900">
                      {s.ipAddress || 'Unknown IP'}
                    </span>
                    {s.isCurrent && (
                      <span className="px-2 py-0.5 rounded-full text-[10px] font-semibold bg-emerald-50 text-emerald-700 border border-emerald-200">
                        Current Browser
                      </span>
                    )}
                  </div>
                  <p className="text-[11px] font-mono text-slate-500 truncate max-w-md">
                    {s.userAgent || 'Unknown device'}
                  </p>
                  <p className="text-[11px] text-slate-400">
                    Last active {new Date(s.lastActiveAt).toLocaleString()} • Expires{' '}
                    {new Date(s.expiresAt).toLocaleDateString()}
                  </p>
                </div>
              </div>

              {!s.isCurrent && (
                <button
                  type="button"
                  disabled={revokingId === s.id}
                  onClick={() => handleRevoke(s.id)}
                  className="inline-flex items-center gap-1 px-2.5 py-1.5 rounded-lg border border-slate-200 hover:border-red-200 hover:bg-red-50 hover:text-red-700 text-xs font-medium text-slate-600 transition-colors disabled:opacity-50 shrink-0"
                >
                  {revokingId === s.id ? (
                    <Loader2 className="w-3.5 h-3.5 animate-spin" />
                  ) : (
                    <Trash2 className="w-3.5 h-3.5" />
                  )}
                  <span>Revoke</span>
                </button>
              )}
            </div>
          ))}
        </div>
      )}
    </DashboardShell>
  );
}
