'use client';

import React, { useState } from 'react';
import { Copy, Check, Loader2, ShieldCheck, KeyRound, AlertCircle } from 'lucide-react';
import { toSafeImageSrc } from '@identityhub/ui';
import type { TotpSetupPayload } from '@/lib/api';

interface TotpEnrollmentCardProps {
  setupData: TotpSetupPayload;
  onConfirm: (code: string) => Promise<void>;
  onCancel?: () => void;
  submitLabel?: string;
}

export function TotpEnrollmentCard({
  setupData,
  onConfirm,
  onCancel,
  submitLabel = 'Verify & Enable 2FA',
}: TotpEnrollmentCardProps) {
  const [code, setCode] = useState('');
  const [copied, setCopied] = useState(false);
  const [isSubmitting, setIsSubmitting] = useState(false);
  const [error, setError] = useState<string | null>(null);

  const handleCopySecret = async () => {
    try {
      await navigator.clipboard.writeText(setupData.secret);
      setCopied(true);
      setTimeout(() => setCopied(false), 2000);
    } catch {
      // Ignore clipboard failure
    }
  };

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    if (code.trim().length !== 6) {
      setError('Enter the 6-digit code from your authenticator app.');
      return;
    }

    setError(null);
    setIsSubmitting(true);
    try {
      await onConfirm(code.trim());
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Invalid authenticator code.');
    } finally {
      setIsSubmitting(false);
    }
  };

  return (
    <div className="space-y-4">
      <div className="flex flex-col items-center justify-center p-4 bg-slate-50 border border-slate-200/80 rounded-xl">
        {/* eslint-disable-next-line @next/next/no-img-element */}
        <img
          src={toSafeImageSrc(setupData.qrCodeDataUrl) || ''}
          alt="Authenticator QR Code"
          className="w-40 h-40 rounded-lg bg-white p-2 border border-slate-200 shadow-sm"
        />
        <p className="mt-2.5 text-[11px] text-slate-500 text-center">
          Scan with Google Authenticator, Authy, or 1Password.
        </p>
      </div>

      <div className="p-3 bg-slate-50 border border-slate-200/80 rounded-xl space-y-1.5">
        <div className="flex items-center justify-between">
          <span className="text-[11px] font-medium text-slate-600 flex items-center gap-1.5">
            <KeyRound className="w-3.5 h-3.5 text-slate-500" />
            Manual Setup Secret
          </span>
          <button
            type="button"
            onClick={handleCopySecret}
            className="inline-flex items-center gap-1 px-2 py-0.5 rounded-md text-[11px] font-medium bg-white border border-slate-200 text-slate-700 hover:bg-slate-100"
          >
            {copied ? (
              <>
                <Check className="w-3 h-3 text-emerald-600" />
                <span>Copied</span>
              </>
            ) : (
              <>
                <Copy className="w-3 h-3 text-slate-500" />
                <span>Copy</span>
              </>
            )}
          </button>
        </div>
        <code className="block font-mono text-xs text-slate-900 break-all select-all">
          {setupData.secret}
        </code>
      </div>

      {error && (
        <div className="p-2.5 rounded-xl bg-red-50 border border-red-200 flex items-start gap-2 text-xs text-red-700">
          <AlertCircle className="w-4 h-4 shrink-0 mt-0.5" />
          <span>{error}</span>
        </div>
      )}

      <form onSubmit={handleSubmit} className="space-y-3">
        <div>
          <label className="block text-xs font-medium text-slate-700 mb-1.5">
            6-Digit Verification Code
          </label>
          <input
            type="text"
            inputMode="numeric"
            autoComplete="one-time-code"
            maxLength={6}
            value={code}
            onChange={(e) => setCode(e.target.value.replace(/\D/g, ''))}
            placeholder="000000"
            className="w-full px-3 py-2.5 text-center font-mono text-xl font-semibold tracking-[0.45em] rounded-xl border border-slate-200 focus:outline-none focus:ring-2 focus:ring-slate-900/15"
          />
        </div>

        <div className="flex items-center gap-2">
          {onCancel && (
            <button
              type="button"
              onClick={onCancel}
              className="px-3.5 py-2.5 rounded-xl border border-slate-200 bg-white hover:bg-slate-50 text-xs font-medium text-slate-600"
            >
              Cancel
            </button>
          )}
          <button
            type="submit"
            disabled={isSubmitting || code.trim().length !== 6}
            className="flex-1 flex items-center justify-center gap-2 py-2.5 px-4 rounded-xl bg-slate-900 hover:bg-slate-800 text-white text-xs font-semibold disabled:opacity-50"
          >
            {isSubmitting ? (
              <>
                <Loader2 className="w-4 h-4 animate-spin" />
                <span>Verifying...</span>
              </>
            ) : (
              <>
                <ShieldCheck className="w-4 h-4" />
                <span>{submitLabel}</span>
              </>
            )}
          </button>
        </div>
      </form>
    </div>
  );
}
