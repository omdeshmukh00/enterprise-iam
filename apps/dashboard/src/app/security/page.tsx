'use client';

import React, { useState } from 'react';
import { Check, Copy, KeyRound, Loader2, RefreshCw, ShieldCheck, Smartphone } from 'lucide-react';
import { useToast } from '@identityhub/ui';
import { DeveloperShell } from '@/components/DeveloperShell';
import { TotpEnrollmentCard } from '@/components/TotpEnrollmentCard';
import { useAuth } from '@/context/AuthContext';
import { dashboardApi, type TotpSetupPayload } from '@/lib/api';

export default function SecurityPage() {
  const { user, refreshUser } = useAuth();
  const { notify } = useToast();

  const [totpSetup, setTotpSetup] = useState<TotpSetupPayload | null>(null);
  const [recoveryCodes, setRecoveryCodes] = useState<string[] | null>(null);
  const [startingTotp, setStartingTotp] = useState(false);

  const [showDisable, setShowDisable] = useState(false);
  const [disablePassword, setDisablePassword] = useState('');
  const [disableCode, setDisableCode] = useState('');
  const [disabling, setDisabling] = useState(false);

  const [regenPassword, setRegenPassword] = useState('');
  const [regenerating, setRegenerating] = useState(false);
  const [copiedRecovery, setCopiedRecovery] = useState(false);

  const [currentPassword, setCurrentPassword] = useState('');
  const [newPassword, setNewPassword] = useState('');
  const [confirmPassword, setConfirmPassword] = useState('');
  const [pwOtpCode, setPwOtpCode] = useState('');
  const [pwOtpSent, setPwOtpSent] = useState(false);
  const [sendingPwOtp, setSendingPwOtp] = useState(false);
  const [changingPw, setChangingPw] = useState(false);

  const handleStartTotp = async () => {
    setStartingTotp(true);
    try {
      const setup = await dashboardApi.auth.beginTotpSetup();
      setTotpSetup(setup);
    } catch (err) {
      notify(err instanceof Error ? err.message : 'Unable to start MFA setup.', 'error');
    } finally {
      setStartingTotp(false);
    }
  };

  const handleConfirmTotp = async (code: string) => {
    const res = await dashboardApi.auth.confirmTotpSetup(code);
    setTotpSetup(null);
    if (res.recoveryCodes) setRecoveryCodes(res.recoveryCodes);
    notify(res.message || 'Authenticator MFA enabled.', 'success');
    await refreshUser();
  };

  const handleRegenRecovery = async (e: React.FormEvent) => {
    e.preventDefault();
    setRegenerating(true);
    try {
      const res = await dashboardApi.auth.regenerateRecoveryCodes(regenPassword);
      setRecoveryCodes(res.recoveryCodes);
      setRegenPassword('');
      notify(res.message, 'success');
    } catch (err) {
      notify(err instanceof Error ? err.message : 'Unable to regenerate codes.', 'error');
    } finally {
      setRegenerating(false);
    }
  };

  const handleDisable = async (e: React.FormEvent) => {
    e.preventDefault();
    setDisabling(true);
    try {
      const res = await dashboardApi.auth.disableTotp({
        password: disablePassword,
        ...(disableCode.trim() ? { code: disableCode.trim() } : {}),
      });
      setShowDisable(false);
      setDisablePassword('');
      setDisableCode('');
      setRecoveryCodes(null);
      notify(res.message, 'success');
      await refreshUser();
    } catch (err) {
      notify(err instanceof Error ? err.message : 'Unable to disable MFA.', 'error');
    } finally {
      setDisabling(false);
    }
  };

  const handleSendPwOtp = async (e: React.FormEvent) => {
    e.preventDefault();
    setSendingPwOtp(true);
    try {
      const res = await dashboardApi.user.sendPasswordOtp({ currentPassword });
      setPwOtpSent(true);
      setPwOtpCode('');
      notify(res.message, 'success');
    } catch (err) {
      notify(err instanceof Error ? err.message : 'Unable to send OTP.', 'error');
    } finally {
      setSendingPwOtp(false);
    }
  };

  const handleChangePw = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!pwOtpSent) {
      await handleSendPwOtp(e);
      return;
    }
    if (newPassword !== confirmPassword) {
      notify('New passwords do not match.', 'error');
      return;
    }
    setChangingPw(true);
    try {
      const res = await dashboardApi.user.changePassword({
        currentPassword,
        newPassword,
        confirmPassword,
        otpCode: pwOtpCode.trim(),
      });
      setCurrentPassword('');
      setNewPassword('');
      setConfirmPassword('');
      setPwOtpCode('');
      setPwOtpSent(false);
      notify(res.message, 'success');
    } catch (err) {
      notify(err instanceof Error ? err.message : 'Unable to update password.', 'error');
    } finally {
      setChangingPw(false);
    }
  };

  return (
    <DeveloperShell title="Security & MFA" dotted={false}>
      <div className="max-w-3xl space-y-6">
        {/* TOTP Card */}
        <div className="bg-white border border-[#E4E4E7] rounded-[14px] p-6 space-y-4 shadow-2xs">
          <div className="flex flex-wrap items-center justify-between gap-3">
            <div className="flex items-center gap-3">
              <div className="w-9 h-9 rounded-xl bg-[#6C47FF]/10 text-[#6C47FF] flex items-center justify-center">
                <Smartphone className="w-4 h-4" />
              </div>
              <div>
                <h2 className="text-sm font-semibold text-[#18181B]">
                  Authenticator App (TOTP)
                </h2>
                <p className="text-xs text-[#71717A]">
                  Protect logins and OAuth sessions with a 6-digit authenticator code and backup
                  recovery codes.
                </p>
              </div>
            </div>
            <span
              className={`px-2.5 py-0.5 rounded-md text-[10px] font-semibold border ${
                user?.totpEnabled
                  ? 'bg-emerald-50 text-[#16A34A] border-emerald-200'
                  : 'bg-[#F6F6F6] text-[#71717A] border-[#E4E4E7]'
              }`}
            >
              {user?.totpEnabled ? 'Enabled' : 'Not configured'}
            </span>
          </div>

          {totpSetup ? (
            <TotpEnrollmentCard
              setupData={totpSetup}
              onConfirm={handleConfirmTotp}
              onCancel={() => setTotpSetup(null)}
            />
          ) : user?.totpEnabled ? (
            <div className="space-y-4 pt-2 border-t border-[#E4E4E7]">
              {!showDisable ? (
                <div className="flex flex-wrap items-center justify-between gap-3">
                  <form onSubmit={handleRegenRecovery} className="flex items-center gap-2">
                    <input
                      type="password"
                      required
                      value={regenPassword}
                      onChange={(e) => setRegenPassword(e.target.value)}
                      placeholder="Current password"
                      className="px-3 py-1.5 rounded-lg border border-[#E4E4E7] text-xs"
                    />
                    <button
                      type="submit"
                      disabled={regenerating}
                      className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg border border-[#E4E4E7] bg-white hover:bg-[#EFEFEF] text-xs font-medium"
                    >
                      <RefreshCw className={`w-3.5 h-3.5 ${regenerating ? 'animate-spin' : ''}`} />
                      <span>Regenerate recovery codes</span>
                    </button>
                  </form>

                  <button
                    type="button"
                    onClick={() => setShowDisable(true)}
                    className="px-3.5 py-1.5 rounded-lg border border-red-200 text-[#DC2626] hover:bg-red-50 text-xs font-semibold"
                  >
                    Disable 2FA
                  </button>
                </div>
              ) : (
                <form onSubmit={handleDisable} className="grid grid-cols-1 sm:grid-cols-3 gap-3">
                  <input
                    type="password"
                    required
                    value={disablePassword}
                    onChange={(e) => setDisablePassword(e.target.value)}
                    placeholder="Current password"
                    className="px-3 py-2 rounded-lg border border-[#E4E4E7] text-xs"
                  />
                  <input
                    type="text"
                    maxLength={6}
                    value={disableCode}
                    onChange={(e) => setDisableCode(e.target.value)}
                    placeholder="6-digit code (optional)"
                    className="px-3 py-2 rounded-lg border border-[#E4E4E7] text-xs font-mono"
                  />
                  <div className="flex gap-2">
                    <button
                      type="button"
                      onClick={() => setShowDisable(false)}
                      className="px-3 py-2 rounded-lg border border-[#E4E4E7] text-xs"
                    >
                      Cancel
                    </button>
                    <button
                      type="submit"
                      disabled={disabling}
                      className="px-3.5 py-2 rounded-lg bg-[#DC2626] text-white text-xs font-semibold"
                    >
                      {disabling ? 'Disabling...' : 'Confirm'}
                    </button>
                  </div>
                </form>
              )}
            </div>
          ) : (
            <button
              type="button"
              disabled={startingTotp}
              onClick={handleStartTotp}
              className="px-4 py-2 rounded-lg bg-[#6C47FF] hover:bg-[#5935E8] text-white text-xs font-semibold inline-flex items-center gap-1.5"
            >
              {startingTotp && <Loader2 className="w-3.5 h-3.5 animate-spin" />}
              <span>Set up authenticator</span>
            </button>
          )}

          {recoveryCodes && (
            <div className="p-4 rounded-xl bg-[#F6F6F6] border border-[#E4E4E7] space-y-3">
              <div className="flex items-center justify-between">
                <div className="flex items-center gap-2 text-xs font-semibold text-[#18181B]">
                  <ShieldCheck className="w-4 h-4 text-[#16A34A]" />
                  <span>Single-use MFA recovery codes — save these safely</span>
                </div>
                <button
                  type="button"
                  onClick={async () => {
                    await navigator.clipboard.writeText(recoveryCodes.join('\n'));
                    setCopiedRecovery(true);
                    setTimeout(() => setCopiedRecovery(false), 2000);
                  }}
                  className="inline-flex items-center gap-1 px-2.5 py-1 rounded bg-white border border-[#E4E4E7] text-[11px]"
                >
                  {copiedRecovery ? <Check className="w-3 h-3 text-[#16A34A]" /> : <Copy className="w-3 h-3" />}
                  <span>{copiedRecovery ? 'Copied' : 'Copy all'}</span>
                </button>
              </div>
              <div className="grid grid-cols-2 sm:grid-cols-4 gap-2 font-mono text-xs text-[#18181B]">
                {recoveryCodes.map((c) => (
                  <div
                    key={c}
                    className="px-2.5 py-1.5 rounded bg-white border border-[#E4E4E7] text-center"
                  >
                    {c}
                  </div>
                ))}
              </div>
            </div>
          )}
        </div>

        {/* Password Update Card (OTP Verified) */}
        <form
          onSubmit={handleChangePw}
          className="bg-white border border-[#E4E4E7] rounded-[14px] p-6 space-y-4 shadow-2xs"
        >
          <div>
            <div className="flex items-center gap-2 text-sm font-semibold text-[#18181B]">
              <KeyRound className="w-4 h-4 text-[#6C47FF]" />
              <span>Change password</span>
            </div>
            <p className="text-xs text-[#71717A] mt-0.5">
              Verify your current password and enter the 6-digit OTP sent to {user?.email || 'your email'}.
            </p>
          </div>
          <div className="grid grid-cols-1 sm:grid-cols-3 gap-3">
            <input
              type="password"
              required
              disabled={pwOtpSent}
              value={currentPassword}
              onChange={(e) => setCurrentPassword(e.target.value)}
              placeholder="Current password"
              className="px-3 py-2 rounded-lg border border-[#E4E4E7] text-xs disabled:bg-[#F6F6F6]"
            />
            <input
              type="password"
              required={pwOtpSent}
              disabled={!pwOtpSent}
              value={newPassword}
              onChange={(e) => setNewPassword(e.target.value)}
              placeholder="New password"
              className="px-3 py-2 rounded-lg border border-[#E4E4E7] text-xs disabled:bg-[#F6F6F6]"
            />
            <input
              type="password"
              required={pwOtpSent}
              disabled={!pwOtpSent}
              value={confirmPassword}
              onChange={(e) => setConfirmPassword(e.target.value)}
              placeholder="Confirm new password"
              className="px-3 py-2 rounded-lg border border-[#E4E4E7] text-xs disabled:bg-[#F6F6F6]"
            />
          </div>

          {pwOtpSent && (
            <div className="p-4 rounded-xl bg-[#F6F6F6] border border-[#E4E4E7] flex flex-wrap items-center justify-between gap-3">
              <div className="space-y-1">
                <label className="block text-xs font-medium text-[#18181B]">
                  6-digit Email OTP (sent to {user?.email})
                </label>
                <input
                  type="text"
                  inputMode="numeric"
                  maxLength={6}
                  required
                  value={pwOtpCode}
                  onChange={(e) => setPwOtpCode(e.target.value.replace(/\D/g, ''))}
                  placeholder="000000"
                  className="w-44 px-3 py-2 text-center font-mono text-sm tracking-[0.35em] rounded-lg border border-[#E4E4E7] bg-white"
                />
              </div>
              <div className="flex items-center gap-2">
                <button
                  type="button"
                  onClick={() => {
                    setPwOtpSent(false);
                    setPwOtpCode('');
                  }}
                  className="px-3 py-1.5 rounded-lg border border-[#E4E4E7] bg-white text-xs text-[#71717A] hover:text-[#18181B]"
                >
                  Reset step
                </button>
                <button
                  type="button"
                  disabled={sendingPwOtp}
                  onClick={handleSendPwOtp}
                  className="px-3 py-1.5 rounded-lg border border-[#E4E4E7] bg-white text-xs font-medium text-[#18181B]"
                >
                  Resend OTP
                </button>
              </div>
            </div>
          )}

          <div className="flex justify-end">
            <button
              type="submit"
              disabled={sendingPwOtp || changingPw}
              className="px-4 py-2 rounded-lg bg-[#6C47FF] hover:bg-[#5935E8] text-white text-xs font-semibold inline-flex items-center gap-1.5 disabled:opacity-50"
            >
              {(sendingPwOtp || changingPw) && <Loader2 className="w-3.5 h-3.5 animate-spin" />}
              <span>
                {pwOtpSent
                  ? changingPw
                    ? 'Verifying & Updating...'
                    : 'Verify OTP & Update Password'
                  : sendingPwOtp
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
