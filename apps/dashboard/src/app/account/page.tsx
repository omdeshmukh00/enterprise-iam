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

  // OTP-verified email change state
  const [newEmail, setNewEmail] = useState('');
  const [emailPassword, setEmailPassword] = useState('');
  const [emailOtpCode, setEmailOtpCode] = useState('');
  const [emailOtpSentTo, setEmailOtpSentTo] = useState<string | null>(null);
  const [sendingEmailOtp, setSendingEmailOtp] = useState(false);
  const [savingEmail, setSavingEmail] = useState(false);

  useEffect(() => {
    if (user) {
      setFirstName(user.firstName);
      setLastName(user.lastName);
      setUsername(user.username || '');
      setNewEmail(user.email);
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

        {/* OTP-Verified Email Change */}
        <form
          onSubmit={async (e) => {
            e.preventDefault();
            if (!emailOtpSentTo) {
              setSendingEmailOtp(true);
              try {
                const res = await dashboardApi.user.sendEmailOtp({
                  newEmail: newEmail.trim(),
                  currentPassword: emailPassword,
                });
                setEmailOtpSentTo(newEmail.trim());
                setEmailOtpCode('');
                notify(res.message, 'success');
              } catch (err) {
                notify(err instanceof Error ? err.message : 'Unable to send OTP.', 'error');
              } finally {
                setSendingEmailOtp(false);
              }
              return;
            }
            setSavingEmail(true);
            try {
              const res = await dashboardApi.user.changeEmail({
                newEmail: newEmail.trim(),
                currentPassword: emailPassword,
                otpCode: emailOtpCode.trim(),
              });
              setEmailPassword('');
              setEmailOtpCode('');
              setEmailOtpSentTo(null);
              await refreshUser();
              notify(res.message, 'success');
            } catch (err) {
              notify(err instanceof Error ? err.message : 'Unable to verify OTP & update email.', 'error');
            } finally {
              setSavingEmail(false);
            }
          }}
          className="bg-white border border-[#E4E4E7] rounded-[14px] p-6 space-y-4 shadow-2xs"
        >
          <div className="border-b border-[#E4E4E7] pb-3">
            <h2 className="text-sm font-semibold text-[#18181B]">Change email address</h2>
            <p className="text-xs text-[#71717A]">
              Confirm your current password and verify the 6-digit OTP sent to your new email.
            </p>
          </div>

          <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
            <div className="space-y-1.5">
              <label className="text-xs font-medium text-[#18181B]">New email address</label>
              <input
                type="email"
                required
                disabled={Boolean(emailOtpSentTo)}
                value={newEmail}
                onChange={(e) => setNewEmail(e.target.value)}
                className="w-full px-3 py-2 rounded-lg border border-[#E4E4E7] text-xs disabled:bg-[#F6F6F6]"
              />
            </div>
            <div className="space-y-1.5">
              <label className="text-xs font-medium text-[#18181B]">Current password</label>
              <input
                type="password"
                required
                disabled={Boolean(emailOtpSentTo)}
                value={emailPassword}
                onChange={(e) => setEmailPassword(e.target.value)}
                placeholder="Enter current password"
                className="w-full px-3 py-2 rounded-lg border border-[#E4E4E7] text-xs disabled:bg-[#F6F6F6]"
              />
            </div>
          </div>

          {emailOtpSentTo && (
            <div className="p-4 rounded-xl bg-[#F6F6F6] border border-[#E4E4E7] space-y-2.5">
              <div className="flex items-center justify-between text-xs">
                <span className="font-medium text-[#18181B]">
                  Enter 6-digit OTP sent to <strong className="font-mono">{emailOtpSentTo}</strong>
                </span>
                <button
                  type="button"
                  onClick={() => {
                    setEmailOtpSentTo(null);
                    setEmailOtpCode('');
                  }}
                  className="text-[11px] font-medium text-[#71717A] hover:text-[#18181B]"
                >
                  Change target email
                </button>
              </div>
              <input
                type="text"
                inputMode="numeric"
                maxLength={6}
                required
                value={emailOtpCode}
                onChange={(e) => setEmailOtpCode(e.target.value.replace(/\D/g, ''))}
                placeholder="000000"
                className="w-full sm:w-48 px-3 py-2 text-center font-mono text-sm tracking-[0.35em] rounded-lg border border-[#E4E4E7] bg-white"
              />
            </div>
          )}

          <div className="flex justify-end gap-2">
            {emailOtpSentTo && (
              <button
                type="button"
                disabled={sendingEmailOtp}
                onClick={async () => {
                  setSendingEmailOtp(true);
                  try {
                    const res = await dashboardApi.user.sendEmailOtp({
                      newEmail: newEmail.trim(),
                      currentPassword: emailPassword,
                    });
                    notify(res.message, 'success');
                  } catch (err) {
                    notify(err instanceof Error ? err.message : 'Unable to resend OTP.', 'error');
                  } finally {
                    setSendingEmailOtp(false);
                  }
                }}
                className="px-3.5 py-2 rounded-lg border border-[#E4E4E7] bg-white hover:bg-[#EFEFEF] text-xs font-medium text-[#18181B]"
              >
                Resend OTP
              </button>
            )}
            <button
              type="submit"
              disabled={sendingEmailOtp || savingEmail}
              className="px-4 py-2 rounded-lg bg-[#6C47FF] hover:bg-[#5935E8] text-white text-xs font-semibold inline-flex items-center gap-1.5 disabled:opacity-50"
            >
              {(sendingEmailOtp || savingEmail) && <Loader2 className="w-3.5 h-3.5 animate-spin" />}
              <span>
                {emailOtpSentTo
                  ? savingEmail
                    ? 'Verifying...'
                    : 'Verify OTP & Update Email'
                  : sendingEmailOtp
                  ? 'Sending OTP...'
                  : 'Send verification OTP'}
              </span>
            </button>
          </div>
        </form>
      </div>
    </DeveloperShell>
  );
}
