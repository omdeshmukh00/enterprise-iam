'use client';

import React, { useEffect, useState } from 'react';
import { DashboardShell } from '@/components/DashboardShell';
import { useAuth } from '@/context/AuthContext';
import { dashboardApi, type OrganizationSummary } from '@/lib/api';
import { AlertCircle, Building2, CheckCircle2, Loader2, MailCheck } from 'lucide-react';

export default function ProfilePage() {
  const { user, refreshUser } = useAuth();
  const [firstName, setFirstName] = useState(user?.firstName || '');
  const [lastName, setLastName] = useState(user?.lastName || '');
  const [orgs, setOrgs] = useState<OrganizationSummary[]>([]);
  const [isSaving, setIsSaving] = useState(false);
  const [isSendingVerify, setIsSendingVerify] = useState(false);
  const [feedback, setFeedback] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);

  useEffect(() => {
    if (user) {
      setFirstName(user.firstName);
      setLastName(user.lastName);
    }
  }, [user]);

  useEffect(() => {
    dashboardApi.user
      .getOrganizations()
      .then((res) => setOrgs(res.organizations || []))
      .catch(() => {});
  }, []);

  const handleSave = async (e: React.FormEvent) => {
    e.preventDefault();
    setIsSaving(true);
    setFeedback(null);
    setError(null);
    try {
      const res = await dashboardApi.user.updateProfile({ firstName, lastName });
      await refreshUser();
      setFeedback(res.message || 'Profile updated.');
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Unable to save profile.');
    } finally {
      setIsSaving(false);
    }
  };

  const handleResendVerification = async () => {
    if (!user) return;
    setIsSendingVerify(true);
    setFeedback(null);
    setError(null);
    try {
      const res = await dashboardApi.auth.resendVerification(user.email);
      setFeedback(res.message || 'Verification email sent.');
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Failed to send verification email.');
    } finally {
      setIsSendingVerify(false);
    }
  };

  return (
    <DashboardShell
      title="Profile & Memberships"
      subtitle="Manage your personal EnterpriseIAM identity and inspect organization service assignments."
      workspaceLabel="Profile Settings"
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

      <div className="p-4 rounded-xl bg-slate-50 border border-slate-200/80 flex flex-wrap items-center justify-between gap-3 text-xs">
        <div>
          <p className="font-semibold text-slate-900">{user?.email}</p>
          <p className="text-slate-500">
            System Role: <span className="font-mono font-semibold">{user?.role}</span>
          </p>
        </div>
        {user?.emailVerified ? (
          <span className="inline-flex items-center gap-1.5 px-2.5 py-1 rounded-full bg-emerald-50 text-emerald-700 border border-emerald-200 font-semibold">
            <MailCheck className="w-3.5 h-3.5" />
            <span>Email Verified</span>
          </span>
        ) : (
          <button
            type="button"
            disabled={isSendingVerify}
            onClick={handleResendVerification}
            className="px-3 py-1.5 rounded-lg bg-amber-100 text-amber-900 font-semibold hover:bg-amber-200 disabled:opacity-50"
          >
            {isSendingVerify ? 'Sending...' : 'Resend Verification Email'}
          </button>
        )}
      </div>

      <form onSubmit={handleSave} className="space-y-4 max-w-md">
        <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
          <div>
            <label className="block text-xs font-medium text-slate-700 mb-1">First Name</label>
            <input
              type="text"
              required
              value={firstName}
              onChange={(e) => setFirstName(e.target.value)}
              className="w-full px-3 py-2 text-sm rounded-xl border border-slate-200"
            />
          </div>
          <div>
            <label className="block text-xs font-medium text-slate-700 mb-1">Last Name</label>
            <input
              type="text"
              required
              value={lastName}
              onChange={(e) => setLastName(e.target.value)}
              className="w-full px-3 py-2 text-sm rounded-xl border border-slate-200"
            />
          </div>
        </div>
        <button
          type="submit"
          disabled={isSaving}
          className="inline-flex items-center gap-2 px-4 py-2 rounded-xl bg-slate-900 hover:bg-slate-800 text-white text-xs font-semibold disabled:opacity-50"
        >
          {isSaving && <Loader2 className="w-3.5 h-3.5 animate-spin" />}
          <span>Save Profile</span>
        </button>
      </form>

      <div className="pt-4 border-t border-slate-100 space-y-3">
        <h2 className="text-sm font-semibold text-slate-900 flex items-center gap-2">
          <Building2 className="w-4 h-4 text-slate-600" />
          <span>Organization Memberships ({orgs.length})</span>
        </h2>

        {orgs.length === 0 ? (
          <p className="text-xs text-slate-500">You are not a member of any organization yet.</p>
        ) : (
          <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
            {orgs.map((o) => (
              <div key={o.id} className="p-4 rounded-xl border border-slate-200 bg-white space-y-2">
                <div className="flex items-center justify-between">
                  <span className="text-sm font-semibold text-slate-900">{o.name}</span>
                  <span className="px-2 py-0.5 rounded-full text-[10px] font-semibold bg-cyan-50 text-cyan-800 border border-cyan-200">
                    {o.role}
                  </span>
                </div>
                <p className="text-xs text-slate-500">
                  Department: <span className="font-medium text-slate-700">{o.department || '—'}</span>
                </p>
                <div className="flex flex-wrap gap-1.5">
                  {o.allowedServices.map((svc) => (
                    <span
                      key={svc}
                      className="px-2 py-0.5 rounded-md bg-slate-100 text-slate-700 font-mono text-[10px]"
                    >
                      {svc}
                    </span>
                  ))}
                </div>
              </div>
            ))}
          </div>
        )}
      </div>
    </DashboardShell>
  );
}
