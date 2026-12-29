'use client';

import React, { useCallback, useEffect, useState } from 'react';
import { Laptop, Loader2, Trash2 } from 'lucide-react';
import { useToast } from '@identityhub/ui';
import { useApplication } from '@/context/ApplicationContext';
import { dashboardApi, type ApplicationSessionItem } from '@/lib/api';

export default function ApplicationSessionsPage() {
  const { applicationId, application } = useApplication();
  const { notify } = useToast();

  const [sessions, setSessions] = useState<ApplicationSessionItem[]>([]);
  const [isLoading, setIsLoading] = useState(true);
  const [revokingId, setRevokingId] = useState<string | null>(null);

  const loadSessions = useCallback(async () => {
    setIsLoading(true);
    try {
      const res = await dashboardApi.applications.getUsers(applicationId);
      setSessions(res.activeSessions || []);
    } catch (err) {
      notify(err instanceof Error ? err.message : 'Unable to load active sessions.', 'error');
    } finally {
      setIsLoading(false);
    }
  }, [applicationId, notify]);

  useEffect(() => {
    void loadSessions();
  }, [loadSessions]);

  const handleRevoke = async (sessionId: string) => {
    setRevokingId(sessionId);
    try {
      await dashboardApi.applications.revokeAppSession(applicationId, sessionId);
      setSessions((prev) => prev.filter((s) => s.id !== sessionId));
      notify('Application session revoked cleanly.', 'success');
    } catch (err) {
      notify(err instanceof Error ? err.message : 'Failed to revoke session.', 'error');
    } finally {
      setRevokingId(null);
    }
  };

  if (!application) return null;

  return (
    <div className="space-y-6">
      <div>
        <h1 className="text-xl font-semibold text-[#18181B]">Active sessions</h1>
        <p className="text-xs text-[#71717A] mt-0.5">
          Isolated application sessions issued specifically for {application.name} services.
        </p>
      </div>

      {isLoading ? (
        <div className="bg-white border border-[#E4E4E7] rounded-[14px] p-12 flex justify-center">
          <Loader2 className="w-5 h-5 text-[#6C47FF] animate-spin" />
        </div>
      ) : sessions.length === 0 ? (
        <div className="bg-white border border-[#E4E4E7] rounded-[14px] p-10 text-center space-y-2">
          <Laptop className="w-7 h-7 text-[#71717A] mx-auto" />
          <p className="text-sm font-semibold text-[#18181B]">No active application sessions</p>
          <p className="text-xs text-[#71717A]">
            Sessions are created only when a user completes authorization into a specific service.
          </p>
        </div>
      ) : (
        <div className="bg-white border border-[#E4E4E7] rounded-[14px] divide-y divide-[#E4E4E7] shadow-2xs">
          {sessions.map((sess) => (
            <div
              key={sess.id}
              className="p-4 sm:px-5 flex flex-wrap items-center justify-between gap-4 text-xs"
            >
              <div className="space-y-1">
                <div className="flex items-center gap-2">
                  <Laptop className="w-4 h-4 text-[#6C47FF]" />
                  <span className="font-semibold text-[#18181B]">
                    {sess.deviceName || 'Browser'} · {sess.browser || 'Unknown'} on{' '}
                    {sess.os || 'OS'}
                  </span>
                  {sess.applicationName && (
                    <span className="px-2 py-0.5 rounded bg-[#F6F6F6] border border-[#E4E4E7] text-[10px] font-medium">
                      {sess.applicationName}
                    </span>
                  )}
                </div>
                <p className="text-[11px] text-[#71717A]">
                  User: <span className="font-mono text-[#18181B]">{sess.userId}</span> · IP:{' '}
                  {sess.ipAddress || '—'} · Created{' '}
                  {new Date(sess.createdAt).toLocaleString()} · Expires{' '}
                  {new Date(sess.expiresAt).toLocaleDateString()}
                </p>
              </div>
              <button
                type="button"
                disabled={revokingId === sess.id}
                onClick={() => handleRevoke(sess.id)}
                className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg border border-red-200 text-[#DC2626] hover:bg-red-50 font-medium"
              >
                <Trash2 className="w-3.5 h-3.5" />
                <span>Revoke session</span>
              </button>
            </div>
          ))}
        </div>
      )}
    </div>
  );
}
