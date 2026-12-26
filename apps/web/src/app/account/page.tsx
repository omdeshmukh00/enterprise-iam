'use client';

import React, { useEffect, useState } from 'react';
import Link from 'next/link';
import { PortalShell } from '@/components/PortalShell';
import { useAuth } from '@/context/AuthContext';
import { api, OrganizationSummary } from '@/lib/api';
import {
  CheckCircle2,
  AlertTriangle,
  Building2,
  Loader2,
  AlertCircle,
  Send,
  ArrowRight,
} from 'lucide-react';

export default function AccountProfilePage() {
  const { user, refreshUser } = useAuth();
  const [firstName, setFirstName] = useState(user?.firstName || '');
  const [lastName, setLastName] = useState(user?.lastName || '');
  const [orgs, setOrgs] = useState<OrganizationSummary[]>([]);
  const [isLoadingOrgs, setIsLoadingOrgs] = useState(true);
  const [isSaving, setIsSaving] = useState(false);
  const [isResending, setIsResending] = useState(false);
  const [success, setSuccess] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);

  useEffect(() => {
    if (user) {
      setFirstName(user.firstName);
      setLastName(user.lastName);
      api.organizations
        .list()
        .then((res) => setOrgs(res.organizations || []))
        .catch(() => setOrgs([]))
        .finally(() => setIsLoadingOrgs(false));
    }
  }, [user]);

  const handleSaveProfile = async (e: React.FormEvent) => {
    e.preventDefault();
    setIsSaving(true);
    setSuccess(null);
    setError(null);
    try {
      await api.user.updateProfile({ firstName, lastName });
      await refreshUser();
      setSuccess('Profile details updated.');
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Failed to update profile.');
    } finally {
      setIsSaving(false);
    }
  };

  const handleResendVerification = async () => {
    if (!user) return;
    setIsResending(true);
    setError(null);
    try {
      const res = await api.auth.resendVerification(user.email);
      setSuccess(res.message);
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Failed to resend verification email.');
    } finally {
      setIsResending(false);
    }
  };

  return (
    <PortalShell
      title="Profile & Identity"
      subtitle="Manage your personal identity, verification status, and organization memberships."
    >
      {success && (
        <div className="p-3 rounded-xl bg-emerald-50 border border-emerald-200 flex items-center gap-2 text-xs text-emerald-700">
          <CheckCircle2 className="w-4 h-4 shrink-0" />
          <span>{success}</span>
        </div>
      )}

      {error && (
        <div className="p-3 rounded-xl bg-red-50 border border-red-200 flex items-center gap-2 text-xs text-red-700">
          <AlertCircle className="w-4 h-4 shrink-0" />
          <span>{error}</span>
        </div>
      )}

      {/* Email Verification Status */}
      {user && (
        <div className="p-4 rounded-xl border border-slate-200/80 bg-slate-50/70 flex flex-col sm:flex-row sm:items-center justify-between gap-3">
          <div className="flex items-center gap-3">
            <div
              className={`w-9 h-9 rounded-lg flex items-center justify-center border ${
                user.emailVerified
                  ? 'bg-emerald-50 border-emerald-200 text-emerald-600'
                  : 'bg-amber-50 border-amber-200 text-amber-600'
              }`}
            >
              {user.emailVerified ? (
                <CheckCircle2 className="w-4 h-4" />
              ) : (
                <AlertTriangle className="w-4 h-4" />
              )}
            </div>
            <div>
              <div className="flex items-center gap-2">
                <p className="text-xs font-semibold text-slate-900">{user.email}</p>
                <span
                  className={`px-2 py-0.5 rounded-full text-[10px] font-semibold border ${
                    user.emailVerified
                      ? 'bg-emerald-50 text-emerald-700 border-emerald-200'
                      : 'bg-amber-50 text-amber-700 border-amber-200'
                  }`}
                >
                  {user.emailVerified ? 'Verified' : 'Pending Verification'}
                </span>
              </div>
              <p className="text-[11px] text-slate-500 mt-0.5">
                {user.emailVerified && user.emailVerifiedAt
                  ? `Confirmed on ${new Date(user.emailVerifiedAt).toLocaleDateString()}`
                  : 'Verify your email to unlock full workspace trust.'}
              </p>
            </div>
          </div>

          {!user.emailVerified && (
            <button
              type="button"
              disabled={isResending}
              onClick={handleResendVerification}
              className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg bg-white border border-slate-200 hover:bg-slate-50 text-xs font-medium text-slate-700 transition-colors disabled:opacity-50"
            >
              {isResending ? <Loader2 className="w-3.5 h-3.5 animate-spin" /> : <Send className="w-3.5 h-3.5" />}
              <span>Resend Verification</span>
            </button>
          )}
        </div>
      )}

      {/* Personal Details Form */}
      <form onSubmit={handleSaveProfile} className="space-y-4 max-w-xl">
        <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
          <div>
            <label htmlFor="acc-fn" className="block text-xs font-medium text-slate-700 mb-1.5">
              First Name
            </label>
            <input
              id="acc-fn"
              type="text"
              required
              value={firstName}
              onChange={(e) => setFirstName(e.target.value)}
              className="w-full px-3 py-2 text-sm rounded-xl border border-slate-200 focus:outline-none focus:ring-2 focus:ring-slate-900/15"
            />
          </div>
          <div>
            <label htmlFor="acc-ln" className="block text-xs font-medium text-slate-700 mb-1.5">
              Last Name
            </label>
            <input
              id="acc-ln"
              type="text"
              required
              value={lastName}
              onChange={(e) => setLastName(e.target.value)}
              className="w-full px-3 py-2 text-sm rounded-xl border border-slate-200 focus:outline-none focus:ring-2 focus:ring-slate-900/15"
            />
          </div>
        </div>

        <button
          type="submit"
          disabled={isSaving}
          className="inline-flex items-center gap-2 px-4 py-2 rounded-xl bg-slate-900 hover:bg-slate-800 text-white text-xs font-semibold transition-colors disabled:opacity-50"
        >
          {isSaving && <Loader2 className="w-3.5 h-3.5 animate-spin" />}
          <span>Save Changes</span>
        </button>
      </form>

      {/* Organization Memberships & Department Scopes */}
      <div className="pt-4 border-t border-slate-200/80 space-y-3">
        <div className="flex items-center justify-between">
          <div>
            <h2 className="text-sm font-semibold text-slate-900">Organization Memberships</h2>
            <p className="text-xs text-slate-500">
              Tenant roles, departments, and allowed service claims injected into OIDC tokens.
            </p>
          </div>
          <Link
            href="/org"
            className="inline-flex items-center gap-1 text-xs font-medium text-slate-700 hover:text-slate-900"
          >
            <span>Open Org Studio</span>
            <ArrowRight className="w-3.5 h-3.5" />
          </Link>
        </div>

        {isLoadingOrgs ? (
          <div className="py-6 flex justify-center">
            <Loader2 className="w-5 h-5 text-slate-400 animate-spin" />
          </div>
        ) : orgs.length === 0 ? (
          <div className="p-5 rounded-xl border border-dashed border-slate-200 text-center text-xs text-slate-500">
            Not a member of any organization yet. Visit <Link href="/org" className="underline text-slate-800">Org Branding &amp; Team</Link> to create one.
          </div>
        ) : (
          <div className="grid grid-cols-1 md:grid-cols-2 gap-3">
            {orgs.map((org) => (
              <div
                key={org.id}
                className="p-4 rounded-xl border border-slate-200/80 bg-white space-y-3"
              >
                <div className="flex items-start justify-between gap-2">
                  <div className="flex items-center gap-2.5">
                    <div
                      className="w-8 h-8 rounded-lg text-white flex items-center justify-center text-xs font-bold"
                      style={{ backgroundColor: org.primaryColor || '#0F172A' }}
                    >
                      <Building2 className="w-4 h-4" />
                    </div>
                    <div>
                      <p className="text-xs font-semibold text-slate-900">{org.name}</p>
                      <p className="text-[11px] font-mono text-slate-400">{org.slug}</p>
                    </div>
                  </div>
                  <span className="px-2 py-0.5 rounded-full text-[10px] font-semibold bg-slate-100 text-slate-700 border border-slate-200/80">
                    {org.role}
                  </span>
                </div>

                <div className="flex flex-wrap items-center gap-1.5 text-[11px]">
                  {org.department && (
                    <span className="px-2 py-0.5 rounded-md bg-slate-100 text-slate-700 font-medium">
                      Dept: {org.department}
                    </span>
                  )}
                  {(org.allowedServices || []).map((svc) => (
                    <span
                      key={svc}
                      className="px-2 py-0.5 rounded-md bg-emerald-50 text-emerald-700 border border-emerald-200 font-mono text-[10px]"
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
    </PortalShell>
  );
}
