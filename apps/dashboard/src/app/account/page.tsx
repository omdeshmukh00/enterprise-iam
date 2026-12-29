'use client';

import React, { useEffect, useState } from 'react';
import { CheckCircle2, Loader2, Mail, ShieldAlert } from 'lucide-react';
import { useToast } from '@identityhub/ui';
import { DeveloperShell } from '@/components/DeveloperShell';
import { useAuth } from '@/context/AuthContext';
import { dashboardApi } from '@/lib/api';

export default function AccountProfilePage() {
  const { user, refreshUser } = useAuth();
  const { notify } = useToast();

  const [firstName, setFirstName] = useState('');
  const [lastName, setLastName] = useState('');
  const [username, setUsername] = useState('');
  const [saving, setSaving] = useState(false);
  const [resending, setResending] = useState(false);

  useEffect(() => {
    if (user) {
      setFirstName(user.firstName);
      setLastName(user.lastName);
      setUsername(user.username || '');
    }
  }, [user]);

  const handleSave = async (e: React.FormEvent) => {
    e.preventDefault();
    setSaving(true);
    try {
      await dashboardApi.user.updateProfile({
        firstName: firstName.trim(),
        lastName: lastName.trim(),
        ...(username.trim() ? { username: username.trim().toLowerCase() } : {}),
      });
      await refreshUser();
      notify('Account profile updated.', 'success');
    } catch (err) {
      notify(err instanceof Error ? err.message : 'Unable to save profile.', 'error');
    } finally {
      setSaving(false);
    }
  };

  const handleResend = async () => {
    if (!user) return;
    setResending(true);
    try {
      const res = await dashboardApi.auth.resendVerification(user.email);
      notify(res.message || 'Verification email dispatched.', 'success');
    } catch (err) {
      notify(err instanceof Error ? err.message : 'Unable to send verification.', 'error');
    } finally {
      setResending(false);
    }
  };

  return (
    <DeveloperShell title="My Account" dotted={false}>
      <div className="max-w-2xl space-y-5">
        {user && !user.emailVerified && (
          <div className="bg-amber-50 border border-amber-200 rounded-[14px] p-4 flex flex-wrap items-center justify-between gap-3 text-xs text-amber-900">
            <div className="flex items-center gap-2">
              <ShieldAlert className="w-4 h-4 shrink-0" />
              <span>Your email address ({user.email}) is pending verification.</span>
            </div>
            <button
              type="button"
              disabled={resending}
              onClick={handleResend}
              className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg bg-white border border-amber-300 font-semibold"
            >
              <Mail className="w-3.5 h-3.5" />
              <span>{resending ? 'Sending...' : 'Resend link'}</span>
            </button>
          </div>
        )}

        <form
          onSubmit={handleSave}
          className="bg-white border border-[#E4E4E7] rounded-[14px] p-6 space-y-5 shadow-2xs"
        >
          <div className="flex items-center justify-between border-b border-[#E4E4E7] pb-4">
            <div>
              <h2 className="text-sm font-semibold text-[#18181B]">Identity details</h2>
              <p className="text-xs text-[#71717A]">{user?.email}</p>
            </div>
            {user?.emailVerified && (
              <span className="inline-flex items-center gap-1 px-2.5 py-1 rounded-md bg-emerald-50 border border-emerald-200 text-[11px] font-semibold text-[#16A34A]">
                <CheckCircle2 className="w-3 h-3" />
                <span>Verified</span>
              </span>
            )}
          </div>

          <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
            <div className="space-y-1.5">
              <label className="text-xs font-medium text-[#18181B]">First name</label>
              <input
                type="text"
                required
                value={firstName}
                onChange={(e) => setFirstName(e.target.value)}
                className="w-full px-3 py-2 rounded-lg border border-[#E4E4E7] text-xs"
              />
            </div>
            <div className="space-y-1.5">
              <label className="text-xs font-medium text-[#18181B]">Last name</label>
              <input
                type="text"
                required
                value={lastName}
                onChange={(e) => setLastName(e.target.value)}
                className="w-full px-3 py-2 rounded-lg border border-[#E4E4E7] text-xs"
              />
            </div>
            <div className="sm:col-span-2 space-y-1.5">
              <label className="text-xs font-medium text-[#18181B]">Username</label>
              <input
                type="text"
                value={username}
                onChange={(e) => setUsername(e.target.value.toLowerCase().replace(/[^a-z0-9._-]/g, ''))}
                placeholder="username"
                className="w-full px-3 py-2 rounded-lg border border-[#E4E4E7] text-xs font-mono"
              />
            </div>
          </div>

          <div className="flex justify-end">
            <button
              type="submit"
              disabled={saving}
              className="px-4 py-2 rounded-lg bg-[#6C47FF] hover:bg-[#5935E8] text-white text-xs font-semibold inline-flex items-center gap-1.5"
            >
              {saving && <Loader2 className="w-3.5 h-3.5 animate-spin" />}
              <span>{saving ? 'Saving...' : 'Save profile'}</span>
            </button>
          </div>
        </form>
      </div>
    </DeveloperShell>
  );
}
