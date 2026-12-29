'use client';

import React, { useCallback, useEffect, useState } from 'react';
import { Laptop, Loader2, LogOut, Trash2 } from 'lucide-react';
import { useToast } from '@identityhub/ui';
import { DeveloperShell } from '@/components/DeveloperShell';
import { useAuth } from '@/context/AuthContext';
import { dashboardApi, type SessionItem } from '@/lib/api';

export default function ActiveSessionsPage() {
  const { logout } = useAuth();
  const { notify } = useToast();

  const [sessions, setSessions] = useState<SessionItem[]>([]);
  const [loading, setLoading] = useState(true);
  const [revokingId, setRevokingId] = useState<string | null>(null);

  const loadSessions = useCallback(async () => {
    setLoading(true);
    try {
      const res = await dashboardApi.user.getSessions();
      setSessions(res.sessions || []);
    } catch (err) {
      notify(err instanceof Error ? err.message : 'Unable to load sessions.', 'error');
    } finally {
      setLoading(false);
    }
  }, [notify]);

  useEffect(() => {
    void loadSessions();
  }, [loadSessions]);

  const handleRevoke = async (id: string) => {
    setRevokingId(id);
    try {
      await dashboardApi.user.revokeSession(id);
      setSessions((prev) => prev.filter((s) => s.id !== id));
      notify('Session revoked.', 'success');
    } catch (err) {
      notify(err instanceof Error ? err.message : 'Unable to revoke session.', 'error');
    } finally {
      setRevokingId(null);
    }
  };

  const handleSignOutEverywhere = async () => {
    await dashboardApi.auth.logoutAll();
    notify('Signed out from every active session.', 'success');
    await logout();
  };

  return (
    <DeveloperShell
      title="Active SSO Sessions"
      dotted={false}
      action={
        <button
          type="button"
          onClick={handleSignOutEverywhere}
          className="inline-flex items-center gap-1.5 px-3.5 py-2 rounded-lg border border-red-200 bg-white text-[#DC2626] hover:bg-red-50 text-xs font-semibold"
        >
          <LogOut className="w-3.5 h-3.5" />
          <span>Sign out everywhere</span>
        </button>
      }
    >
      <div className="max-w-4xl space-y-4">
        <p className="text-xs text-[#71717A]">
          Central IdentityHub sessions across devices. Signing out of an individual application
          leaves your central SSO session active; revoking all sessions signs out everywhere.
        </p>

        {loading ? (
          <div className="bg-white border border-[#E4E4E7] rounded-[14px] p-12 flex justify-center">
            <Loader2 className="w-5 h-5 text-[#6C47FF] animate-spin" />
          </div>
        ) : (
          <div className="bg-white border border-[#E4E4E7] rounded-[14px] divide-y divide-[#E4E4E7] shadow-2xs">
            {sessions.map((s) => (
              <div
                key={s.id}
                className="p-4 sm:px-5 flex flex-wrap items-center justify-between gap-4 text-xs"
              >
                <div className="flex items-start gap-3">
                  <div className="w-9 h-9 rounded-xl bg-[#F6F6F6] border border-[#E4E4E7] flex items-center justify-center shrink-0">
                    <Laptop className="w-4 h-4 text-[#6C47FF]" />
                  </div>
                  <div className="space-y-1">
                    <div className="flex items-center gap-2">
                      <span className="font-semibold text-[#18181B]">
                        {s.deviceName || 'Web Browser'} · {s.browser || 'Browser'} ({s.os || 'OS'})
                      </span>
                      {s.isCurrent && (
                        <span className="px-2 py-0.5 rounded bg-emerald-50 border border-emerald-200 text-[10px] font-semibold text-[#16A34A]">
                          Current session
                        </span>
                      )}
                    </div>
                    <p className="text-[11px] text-[#71717A]">
                      IP: {s.ipAddress || '—'} · Created {new Date(s.createdAt).toLocaleString()} ·
                      Last active {new Date(s.lastActiveAt).toLocaleString()} · Expires{' '}
                      {new Date(s.expiresAt).toLocaleDateString()}
                    </p>
                  </div>
                </div>

                {!s.isCurrent && (
                  <button
                    type="button"
                    disabled={revokingId === s.id}
                    onClick={() => handleRevoke(s.id)}
                    className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg border border-red-200 text-[#DC2626] hover:bg-red-50 font-medium"
                  >
                    <Trash2 className="w-3.5 h-3.5" />
                    <span>Revoke</span>
                  </button>
                )}
              </div>
            ))}
          </div>
        )}
      </div>
    </DeveloperShell>
  );
}
