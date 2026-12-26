'use client';

import React, { useState } from 'react';
import { PortalShell } from '@/components/PortalShell';
import { TotpEnrollmentCard } from '@/components/TotpEnrollmentCard';
import { useAuth } from '@/context/AuthContext';
import { api, TotpSetupPayload } from '@/lib/api';
import {
  Smartphone,
  KeyRound,
  CheckCircle2,
  AlertCircle,
  Loader2,
} from 'lucide-react';

export default function SecurityPage() {
  const { user, refreshUser } = useAuth();

  // TOTP State
  const [totpSetup, setTotpSetup] = useState<TotpSetupPayload | null>(null);
  const [isStartingTotp, setIsStartingTotp] = useState(false);
  const [showDisableTotp, setShowDisableTotp] = useState(false);
  const [disablePassword, setDisablePassword] = useState('');
  const [disableCode, setDisableCode] = useState('');
  const [isDisablingTotp, setIsDisablingTotp] = useState(false);

  // Password State
  const [currentPassword, setCurrentPassword] = useState('');
  const [newPassword, setNewPassword] = useState('');
  const [confirmPassword, setConfirmPassword] = useState('');
  const [isChangingPw, setIsChangingPw] = useState(false);

  const [success, setSuccess] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);

  const handleStartTotp = async () => {
    setIsStartingTotp(true);
    setError(null);
    setSuccess(null);
    try {
      const setup = await api.auth.beginTotpSetup();
      setTotpSetup(setup);
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Unable to start TOTP setup.');
    } finally {
      setIsStartingTotp(false);
    }
  };

  const handleConfirmTotp = async (code: string) => {
    const res = await api.auth.confirmTotpSetup(code);
    setTotpSetup(null);
    setSuccess(res.message);
    await refreshUser();
  };

  const handleDisableTotp = async (e: React.FormEvent) => {
    e.preventDefault();
    setIsDisablingTotp(true);
    setError(null);
    setSuccess(null);
    try {
      const res = await api.auth.disableTotp({
        password: disablePassword,
        ...(disableCode.trim().length === 6 ? { code: disableCode.trim() } : {}),
      });
      setShowDisableTotp(false);
      setDisablePassword('');
      setDisableCode('');
      setSuccess(res.message);
      await refreshUser();
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Failed to disable TOTP.');
    } finally {
      setIsDisablingTotp(false);
    }
  };

  const handleChangePassword = async (e: React.FormEvent) => {
    e.preventDefault();
    if (newPassword !== confirmPassword) {
      setError('New passwords do not match.');
      return;
    }
    setIsChangingPw(true);
    setError(null);
    setSuccess(null);
    try {
      const res = await api.user.changePassword({ currentPassword, newPassword, confirmPassword });
      setCurrentPassword('');
      setNewPassword('');
      setConfirmPassword('');
      setSuccess(res.message);
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Failed to update password.');
    } finally {
      setIsChangingPw(false);
    }
  };

  return (
    <PortalShell
      title="Security & MFA"
      subtitle="Configure time-based authenticator codes (TOTP) and update your account password."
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

      {/* Authenticator App (TOTP) Section */}
      <div className="p-5 rounded-xl border border-slate-200/80 bg-white space-y-4">
        <div className="flex items-center justify-between">
          <div className="flex items-center gap-3">
            <div className="w-9 h-9 rounded-lg bg-slate-100 text-slate-900 flex items-center justify-center">
              <Smartphone className="w-4 h-4" />
            </div>
            <div>
              <h2 className="text-sm font-semibold text-slate-900">Authenticator App (TOTP)</h2>
              <p className="text-xs text-slate-500">
                RFC 6238 6-digit codes verified across Password, Email OTP, and OAuth SSO logins.
              </p>
            </div>
          </div>
          <span
            className={`px-2.5 py-0.5 rounded-full text-[11px] font-semibold border ${
              user?.totpEnabled
                ? 'bg-emerald-50 text-emerald-700 border-emerald-200'
                : 'bg-slate-100 text-slate-600 border-slate-200'
            }`}
          >
            {user?.totpEnabled ? 'Enabled' : 'Not Configured'}
          </span>
        </div>

        {!user?.totpEnabled && !totpSetup && (
          <div className="pt-2 flex flex-col sm:flex-row sm:items-center justify-between gap-3 border-t border-slate-100">
            <p className="text-xs text-slate-500">
              Generate a secret QR code to link Google Authenticator, 1Password, or Authy.
            </p>
            <button
              type="button"
              disabled={isStartingTotp}
              onClick={handleStartTotp}
              className="inline-flex items-center gap-2 px-3.5 py-2 rounded-lg bg-slate-900 hover:bg-slate-800 text-white text-xs font-semibold transition-colors disabled:opacity-50 shrink-0"
            >
              {isStartingTotp && <Loader2 className="w-3.5 h-3.5 animate-spin" />}
              <span>Set up Authenticator</span>
            </button>
          </div>
        )}

        {!user?.totpEnabled && totpSetup && (
          <div className="pt-4 border-t border-slate-100 max-w-sm">
            <TotpEnrollmentCard
              setupData={totpSetup}
              onConfirm={handleConfirmTotp}
              onCancel={() => setTotpSetup(null)}
            />
          </div>
        )}

        {user?.totpEnabled && !showDisableTotp && (
          <div className="pt-3 border-t border-slate-100 flex items-center justify-between">
            <p className="text-xs text-slate-600">
              Active since{' '}
              {user.totpVerifiedAt ? new Date(user.totpVerifiedAt).toLocaleDateString() : 'enrollment'}.
            </p>
            <button
              type="button"
              onClick={() => setShowDisableTotp(true)}
              className="px-3 py-1.5 rounded-lg border border-red-200 text-red-700 hover:bg-red-50 text-xs font-medium"
            >
              Disable TOTP
            </button>
          </div>
        )}

        {user?.totpEnabled && showDisableTotp && (
          <form onSubmit={handleDisableTotp} className="pt-3 border-t border-slate-100 space-y-3 max-w-sm">
            <div>
              <label className="block text-xs font-medium text-slate-700 mb-1">Current Password</label>
              <input
                type="password"
                required
                value={disablePassword}
                onChange={(e) => setDisablePassword(e.target.value)}
                className="w-full px-3 py-2 text-sm rounded-lg border border-slate-200"
              />
            </div>
            <div>
              <label className="block text-xs font-medium text-slate-700 mb-1">
                6-Digit TOTP Code (optional)
              </label>
              <input
                type="text"
                inputMode="numeric"
                maxLength={6}
                value={disableCode}
                onChange={(e) => setDisableCode(e.target.value.replace(/\D/g, ''))}
                className="w-full px-3 py-2 font-mono text-sm rounded-lg border border-slate-200"
              />
            </div>
            <div className="flex items-center gap-2">
              <button
                type="submit"
                disabled={isDisablingTotp}
                className="px-3.5 py-2 rounded-lg bg-red-600 hover:bg-red-700 text-white text-xs font-semibold disabled:opacity-50"
              >
                {isDisablingTotp ? 'Disabling...' : 'Confirm Disable'}
              </button>
              <button
                type="button"
                onClick={() => setShowDisableTotp(false)}
                className="px-3 py-2 text-xs text-slate-600 hover:text-slate-900"
              >
                Cancel
              </button>
            </div>
          </form>
        )}
      </div>

      {/* Password Change Section */}
      <div className="p-5 rounded-xl border border-slate-200/80 bg-white space-y-4">
        <div className="flex items-center gap-3 pb-3 border-b border-slate-100">
          <div className="w-9 h-9 rounded-lg bg-slate-100 text-slate-900 flex items-center justify-center">
            <KeyRound className="w-4 h-4" />
          </div>
          <div>
            <h2 className="text-sm font-semibold text-slate-900">Change Password</h2>
            <p className="text-xs text-slate-500">
              Updating your password revokes all other active browser sessions.
            </p>
          </div>
        </div>

        <form onSubmit={handleChangePassword} className="space-y-3 max-w-md">
          <div>
            <label htmlFor="sec-cur-pw" className="block text-xs font-medium text-slate-700 mb-1">
              Current Password
            </label>
            <input
              id="sec-cur-pw"
              type="password"
              required
              value={currentPassword}
              onChange={(e) => setCurrentPassword(e.target.value)}
              className="w-full px-3 py-2 text-sm rounded-xl border border-slate-200"
            />
          </div>
          <div>
            <label htmlFor="sec-new-pw" className="block text-xs font-medium text-slate-700 mb-1">
              New Password
            </label>
            <input
              id="sec-new-pw"
              type="password"
              required
              value={newPassword}
              onChange={(e) => setNewPassword(e.target.value)}
              className="w-full px-3 py-2 text-sm rounded-xl border border-slate-200"
            />
          </div>
          <div>
            <label htmlFor="sec-con-pw" className="block text-xs font-medium text-slate-700 mb-1">
              Confirm New Password
            </label>
            <input
              id="sec-con-pw"
              type="password"
              required
              value={confirmPassword}
              onChange={(e) => setConfirmPassword(e.target.value)}
              className="w-full px-3 py-2 text-sm rounded-xl border border-slate-200"
            />
          </div>
          <button
            type="submit"
            disabled={isChangingPw}
            className="inline-flex items-center gap-2 px-4 py-2 rounded-xl bg-slate-900 hover:bg-slate-800 text-white text-xs font-semibold disabled:opacity-50"
          >
            {isChangingPw && <Loader2 className="w-3.5 h-3.5 animate-spin" />}
            <span>Update Password</span>
          </button>
        </form>
      </div>
    </PortalShell>
  );
}
