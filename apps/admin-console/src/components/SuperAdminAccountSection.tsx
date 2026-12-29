'use client';

import React, { useState } from 'react';
import { Check, Copy, KeyRound, Loader2, Mail, ShieldCheck, Smartphone } from 'lucide-react';
import { toSafeImageSrc, useToast } from '@identityhub/ui';
import { adminApi, type SuperAdminProfile } from '@/lib/api';

interface SuperAdminAccountSectionProps {
  currentAdmin: SuperAdminProfile;
  onUpdated: (admin: SuperAdminProfile) => Promise<void>;
}

export function SuperAdminAccountSection({
  currentAdmin,
  onUpdated,
}: SuperAdminAccountSectionProps) {
  const { notify } = useToast();

  // Change Email (OTP verified) state
  const [newEmail, setNewEmail] = useState(currentAdmin.email);
  const [emailPassword, setEmailPassword] = useState('');
  const [emailOtpCode, setEmailOtpCode] = useState('');
  const [emailOtpSentTo, setEmailOtpSentTo] = useState<string | null>(null);
  const [sendingEmailOtp, setSendingEmailOtp] = useState(false);
  const [savingEmail, setSavingEmail] = useState(false);

  // Change Password (OTP verified) state
  const [currentPassword, setCurrentPassword] = useState('');
  const [newPassword, setNewPassword] = useState('');
  const [confirmPassword, setConfirmPassword] = useState('');
  const [pwOtpCode, setPwOtpCode] = useState('');
  const [pwOtpSent, setPwOtpSent] = useState(false);
  const [sendingPwOtp, setSendingPwOtp] = useState(false);
  const [savingPw, setSavingPw] = useState(false);

  // TOTP enrollment state
  const [setupData, setSetupData] = useState<{
    secret: string;
    otpauthUrl: string;
    qrCodeDataUrl: string;
  } | null>(null);
  const [totpConfirmCode, setTotpConfirmCode] = useState('');
  const [recoveryCodes, setRecoveryCodes] = useState<string[] | null>(null);
  const [disableSecretInput, setDisableSecretInput] = useState('');
  const [mfaLoading, setMfaLoading] = useState(false);
  const [copiedSecret, setCopiedSecret] = useState(false);

  const handleSendEmailOtp = async () => {
    setSendingEmailOtp(true);
    try {
      const res = await adminApi.sendOwnEmailOtp({
        newEmail: newEmail.trim(),
        currentPassword: emailPassword,
      });
      setEmailOtpSentTo(newEmail.trim());
      setEmailOtpCode('');
      notify(res.message, 'success');
    } catch (err) {
      notify(err instanceof Error ? err.message : 'Unable to dispatch OTP.', 'error');
    } finally {
      setSendingEmailOtp(false);
    }
  };

  const handleChangeEmail = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!emailOtpSentTo) {
      await handleSendEmailOtp();
      return;
    }
    setSavingEmail(true);
    try {
      const res = await adminApi.changeOwnEmail({
        newEmail: newEmail.trim(),
        currentPassword: emailPassword,
        otpCode: emailOtpCode.trim(),
      });
      setEmailPassword('');
      setEmailOtpCode('');
      setEmailOtpSentTo(null);
      notify(`Email updated to ${res.superAdmin.email}.`, 'success');
      await onUpdated(res.superAdmin);
    } catch (err) {
      notify(err instanceof Error ? err.message : 'Unable to update email.', 'error');
    } finally {
      setSavingEmail(false);
    }
  };

  const handleSendPwOtp = async () => {
    setSendingPwOtp(true);
    try {
      const res = await adminApi.sendOwnPasswordOtp({ currentPassword });
      setPwOtpSent(true);
      setPwOtpCode('');
      notify(res.message, 'success');
    } catch (err) {
      notify(err instanceof Error ? err.message : 'Unable to dispatch OTP.', 'error');
    } finally {
      setSendingPwOtp(false);
    }
  };

  const handleChangePassword = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!pwOtpSent) {
      await handleSendPwOtp();
      return;
    }
    if (newPassword !== confirmPassword) {
      notify('New passwords do not match.', 'error');
      return;
    }
    setSavingPw(true);
    try {
      const res = await adminApi.changeOwnPassword({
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
      setSavingPw(false);
    }
  };

  const handleBeginTotp = async () => {
    setMfaLoading(true);
    try {
      const data = await adminApi.beginTotpSetup();
      setSetupData(data);
      setRecoveryCodes(null);
    } catch (err) {
      notify(err instanceof Error ? err.message : 'Unable to generate authenticator setup.', 'error');
    } finally {
      setMfaLoading(false);
    }
  };

  const handleConfirmTotp = async (e: React.FormEvent) => {
    e.preventDefault();
    setMfaLoading(true);
    try {
      const res = await adminApi.confirmTotpSetup(totpConfirmCode.trim());
      setSetupData(null);
      setTotpConfirmCode('');
      setRecoveryCodes(res.recoveryCodes);
      notify('Authenticator TOTP MFA enabled on your superadmin account.', 'success');
      await onUpdated(res.superAdmin);
    } catch (err) {
      notify(err instanceof Error ? err.message : 'Invalid authenticator code.', 'error');
    } finally {
      setMfaLoading(false);
    }
  };

  const handleDisableTotp = async (e: React.FormEvent) => {
    e.preventDefault();
    setMfaLoading(true);
    try {
      const val = disableSecretInput.trim();
      const payload = /^\d{6}$/.test(val) ? { code: val } : { password: val };
      const res = await adminApi.disableTotp(payload);
      setDisableSecretInput('');
      setRecoveryCodes(null);
      notify('Authenticator TOTP disabled.', 'success');
      await onUpdated(res.superAdmin);
    } catch (err) {
      notify(err instanceof Error ? err.message : 'Verification failed.', 'error');
    } finally {
      setMfaLoading(false);
    }
  };

  return (
    <div className="grid grid-cols-1 lg:grid-cols-2 gap-6 items-start">
      {/* Update Email Address */}
      <form
        onSubmit={handleChangeEmail}
        className="bg-white border border-[#E4E4E7] rounded-[14px] p-6 space-y-4 shadow-2xs"
      >
        <div className="flex items-center gap-2">
          <Mail className="w-4 h-4 text-[#6C47FF]" />
          <h2 className="text-sm font-semibold text-[#18181B]">Change Superadmin Email</h2>
        </div>
        <p className="text-xs text-[#71717A]">
          Update your sign-in email inside <code className="font-mono">superadmin_users</code>.
          Confirm your current password and verify the 6-digit OTP sent to the new address.
        </p>

        <div className="space-y-3 text-xs">
          <div className="space-y-1">
            <label className="block font-medium text-[#18181B]">New email address</label>
            <input
              type="email"
              required
              disabled={Boolean(emailOtpSentTo)}
              value={newEmail}
              onChange={(e) => setNewEmail(e.target.value)}
              className="w-full px-3 py-2 rounded-lg border border-[#E4E4E7] bg-white disabled:bg-[#F6F6F6]"
            />
          </div>
          <div className="space-y-1">
            <label className="block font-medium text-[#18181B]">Current password</label>
            <input
              type="password"
              required
              disabled={Boolean(emailOtpSentTo)}
              value={emailPassword}
              onChange={(e) => setEmailPassword(e.target.value)}
              placeholder="Confirm current password"
              className="w-full px-3 py-2 rounded-lg border border-[#E4E4E7] bg-white disabled:bg-[#F6F6F6]"
            />
          </div>
          {emailOtpSentTo && (
            <div className="p-3 rounded-xl bg-[#F6F6F6] border border-[#E4E4E7] space-y-2">
              <div className="flex items-center justify-between gap-2">
                <span className="font-medium text-[#18181B]">
                  6-digit OTP sent to <strong className="font-mono">{emailOtpSentTo}</strong>
                </span>
                <button
                  type="button"
                  onClick={() => {
                    setEmailOtpSentTo(null);
                    setEmailOtpCode('');
                  }}
                  className="text-[11px] text-[#71717A] hover:text-[#18181B]"
                >
                  Edit email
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
                className="w-full px-3 py-2 text-center font-mono text-sm tracking-[0.35em] rounded-lg border border-[#E4E4E7] bg-white"
              />
            </div>
          )}
        </div>

        <div className="flex items-center gap-2">
          {emailOtpSentTo && (
            <button
              type="button"
              disabled={sendingEmailOtp}
              onClick={handleSendEmailOtp}
              className="px-3 py-2 rounded-lg border border-[#E4E4E7] bg-white hover:bg-[#EFEFEF] text-xs font-medium text-[#18181B]"
            >
              Resend OTP
            </button>
          )}
          <button
            type="submit"
            disabled={sendingEmailOtp || savingEmail}
            className="inline-flex items-center gap-1.5 px-4 py-2 rounded-lg bg-[#6C47FF] hover:bg-[#5935E8] text-white text-xs font-semibold disabled:opacity-50"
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

      {/* Change Superadmin Password (OTP Verified) */}
      <form
        onSubmit={handleChangePassword}
        className="bg-white border border-[#E4E4E7] rounded-[14px] p-6 space-y-4 shadow-2xs"
      >
        <div className="flex items-center gap-2">
          <KeyRound className="w-4 h-4 text-[#6C47FF]" />
          <h2 className="text-sm font-semibold text-[#18181B]">Change Superadmin Password</h2>
        </div>
        <p className="text-xs text-[#71717A]">
          Confirm your current password and verify the 6-digit OTP sent to{' '}
          <strong className="text-[#18181B]">{currentAdmin.email}</strong>.
        </p>

        <div className="space-y-3 text-xs">
          <div className="space-y-1">
            <label className="block font-medium text-[#18181B]">Current password</label>
            <input
              type="password"
              required
              disabled={pwOtpSent}
              value={currentPassword}
              onChange={(e) => setCurrentPassword(e.target.value)}
              placeholder="Enter current password"
              className="w-full px-3 py-2 rounded-lg border border-[#E4E4E7] bg-white disabled:bg-[#F6F6F6]"
            />
          </div>

          {pwOtpSent && (
            <>
              <div className="p-3 rounded-xl bg-[#F6F6F6] border border-[#E4E4E7] space-y-2">
                <div className="flex items-center justify-between gap-2">
                  <span className="font-medium text-[#18181B]">6-digit OTP</span>
                  <button
                    type="button"
                    onClick={() => {
                      setPwOtpSent(false);
                      setPwOtpCode('');
                    }}
                    className="text-[11px] text-[#71717A] hover:text-[#18181B]"
                  >
                    Reset step
                  </button>
                </div>
                <input
                  type="text"
                  inputMode="numeric"
                  maxLength={6}
                  required
                  value={pwOtpCode}
                  onChange={(e) => setPwOtpCode(e.target.value.replace(/\D/g, ''))}
                  placeholder="000000"
                  className="w-full px-3 py-2 text-center font-mono text-sm tracking-[0.35em] rounded-lg border border-[#E4E4E7] bg-white"
                />
              </div>
              <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                <div className="space-y-1">
                  <label className="block font-medium text-[#18181B]">New password</label>
                  <input
                    type="password"
                    required
                    value={newPassword}
                    onChange={(e) => setNewPassword(e.target.value)}
                    placeholder="Min 8 chars, Aa1!"
                    className="w-full px-3 py-2 rounded-lg border border-[#E4E4E7] bg-white"
                  />
                </div>
                <div className="space-y-1">
                  <label className="block font-medium text-[#18181B]">Confirm password</label>
                  <input
                    type="password"
                    required
                    value={confirmPassword}
                    onChange={(e) => setConfirmPassword(e.target.value)}
                    placeholder="Repeat new password"
                    className="w-full px-3 py-2 rounded-lg border border-[#E4E4E7] bg-white"
                  />
                </div>
              </div>
            </>
          )}
        </div>

        <div className="flex items-center gap-2">
          {pwOtpSent && (
            <button
              type="button"
              disabled={sendingPwOtp}
              onClick={handleSendPwOtp}
              className="px-3 py-2 rounded-lg border border-[#E4E4E7] bg-white hover:bg-[#EFEFEF] text-xs font-medium text-[#18181B]"
            >
              Resend OTP
            </button>
          )}
          <button
            type="submit"
            disabled={sendingPwOtp || savingPw}
            className="inline-flex items-center gap-1.5 px-4 py-2 rounded-lg bg-[#6C47FF] hover:bg-[#5935E8] text-white text-xs font-semibold disabled:opacity-50"
          >
            {(sendingPwOtp || savingPw) && <Loader2 className="w-3.5 h-3.5 animate-spin" />}
            <span>
              {pwOtpSent
                ? savingPw
                  ? 'Verifying...'
                  : 'Verify OTP & Update Password'
                : sendingPwOtp
                ? 'Sending OTP...'
                : 'Send verification OTP'}
            </span>
          </button>
        </div>
      </form>

      {/* Authenticator MFA */}
      <div className="bg-white border border-[#E4E4E7] rounded-[14px] p-6 space-y-4 shadow-2xs">
        <div className="flex items-center justify-between gap-2">
          <div className="flex items-center gap-2">
            <Smartphone className="w-4 h-4 text-[#6C47FF]" />
            <h2 className="text-sm font-semibold text-[#18181B]">Authenticator App (TOTP)</h2>
          </div>
          <span
            className={`px-2 py-0.5 rounded text-[10px] font-semibold border ${
              currentAdmin.totpEnabled
                ? 'bg-emerald-50 text-[#16A34A] border-emerald-200'
                : 'bg-[#F6F6F6] text-[#71717A] border-[#E4E4E7]'
            }`}
          >
            {currentAdmin.totpEnabled ? 'Active' : 'Not configured'}
          </span>
        </div>

        {recoveryCodes && (
          <div className="p-4 rounded-xl bg-amber-50 border border-amber-200 space-y-2 text-xs">
            <p className="font-semibold text-amber-900">
              Save your 8 single-use backup recovery codes:
            </p>
            <div className="grid grid-cols-2 gap-1.5 font-mono text-[11px] text-[#18181B]">
              {recoveryCodes.map((c) => (
                <code key={c} className="px-2 py-1 rounded bg-white border border-amber-200">
                  {c}
                </code>
              ))}
            </div>
          </div>
        )}

        {currentAdmin.totpEnabled ? (
          <form onSubmit={handleDisableTotp} className="space-y-3 text-xs">
            <p className="text-[#71717A]">
              Two-factor authentication protects every password and Email OTP sign-in to this account.
            </p>
            <input
              type="text"
              required
              value={disableSecretInput}
              onChange={(e) => setDisableSecretInput(e.target.value)}
              placeholder="Current password or 6-digit TOTP code"
              className="w-full px-3 py-2 rounded-lg border border-[#E4E4E7] bg-white"
            />
            <button
              type="submit"
              disabled={mfaLoading}
              className="inline-flex items-center gap-1.5 px-3.5 py-2 rounded-lg border border-red-200 text-[#DC2626] hover:bg-red-50 font-semibold disabled:opacity-50"
            >
              {mfaLoading && <Loader2 className="w-3.5 h-3.5 animate-spin" />}
              <span>Disable Authenticator MFA</span>
            </button>
          </form>
        ) : setupData ? (
          <form onSubmit={handleConfirmTotp} className="space-y-4 text-xs">
            <div className="flex flex-col sm:flex-row gap-4 items-center">
              {/* eslint-disable-next-line @next/next/no-img-element */}
              <img
                src={toSafeImageSrc(setupData.qrCodeDataUrl) || ''}
                alt="Superadmin TOTP QR Code"
                className="w-36 h-36 rounded-xl border border-[#E4E4E7] bg-white p-1.5 shrink-0"
              />
              <div className="space-y-2 min-w-0 flex-1">
                <p className="text-[#71717A]">
                  Scan with Google Authenticator, 1Password, or Authy, or enter the key manually:
                </p>
                <div className="flex items-center gap-2">
                  <code className="px-2 py-1 rounded bg-[#F6F6F6] border border-[#E4E4E7] font-mono text-[11px] truncate">
                    {setupData.secret}
                  </code>
                  <button
                    type="button"
                    onClick={() => {
                      void navigator.clipboard.writeText(setupData.secret);
                      setCopiedSecret(true);
                      setTimeout(() => setCopiedSecret(false), 1500);
                    }}
                    className="p-1.5 rounded border border-[#E4E4E7] hover:bg-[#EFEFEF]"
                  >
                    {copiedSecret ? <Check className="w-3.5 h-3.5 text-[#16A34A]" /> : <Copy className="w-3.5 h-3.5" />}
                  </button>
                </div>
              </div>
            </div>

            <div className="flex gap-2">
              <input
                type="text"
                inputMode="numeric"
                maxLength={6}
                required
                value={totpConfirmCode}
                onChange={(e) => setTotpConfirmCode(e.target.value.replace(/\D/g, ''))}
                placeholder="Enter 6-digit code"
                className="flex-1 px-3 py-2 font-mono tracking-widest rounded-lg border border-[#E4E4E7]"
              />
              <button
                type="submit"
                disabled={mfaLoading || totpConfirmCode.length !== 6}
                className="inline-flex items-center gap-1.5 px-4 py-2 rounded-lg bg-[#6C47FF] hover:bg-[#5935E8] text-white font-semibold disabled:opacity-50"
              >
                {mfaLoading ? <Loader2 className="w-3.5 h-3.5 animate-spin" /> : <ShieldCheck className="w-3.5 h-3.5" />}
                <span>Verify &amp; Enable</span>
              </button>
            </div>
          </form>
        ) : (
          <div className="space-y-3 text-xs">
            <p className="text-[#71717A]">
              Require an Authenticator 6-digit TOTP code whenever signing in to the Superadmin Console.
            </p>
            <button
              type="button"
              disabled={mfaLoading}
              onClick={handleBeginTotp}
              className="inline-flex items-center gap-1.5 px-4 py-2 rounded-lg bg-[#6C47FF] hover:bg-[#5935E8] text-white font-semibold disabled:opacity-50"
            >
              {mfaLoading && <Loader2 className="w-3.5 h-3.5 animate-spin" />}
              <span>Set up Authenticator App</span>
            </button>
          </div>
        )}
      </div>
    </div>
  );
}
