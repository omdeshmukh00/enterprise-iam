'use client';

import React, { useState } from 'react';
import type { TotpSetupPayload } from '@/lib/api';
import { toSafeImageSrc } from '@identityhub/ui';
import { Check, Copy, Loader2, ShieldCheck, Smartphone, ArrowRight } from 'lucide-react';

export function TotpEnrollmentCard({
  setupData,
  onConfirm,
  onCancel,
  submitLabel = 'Verify & Enable Authenticator',
  cancelLabel = 'Cancel',
}: {
  setupData: TotpSetupPayload;
  onConfirm: (code: string) => Promise<void>;
  onCancel?: () => void;
  submitLabel?: string;
  cancelLabel?: string;
}) {
  const [code, setCode] = useState('');
  const [copied, setCopied] = useState(false);
  const [isSubmitting, setIsSubmitting] = useState(false);
  const [error, setError] = useState<string | null>(null);

  const handleCopy = async () => {
    try {
      await navigator.clipboard.writeText(setupData.secret);
      setCopied(true);
      setTimeout(() => setCopied(false), 1800);
    } catch {
      // Ignore clipboard denial
    }
  };

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    if (code.length !== 6) {
      setError('Enter the 6-digit code from your authenticator app.');
      return;
    }

    setIsSubmitting(true);
    setError(null);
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
      <div className="flex items-start gap-3 p-3 rounded-xl bg-slate-50 border border-slate-200/80">
        <Smartphone className="w-4 h-4 text-slate-700 mt-0.5 shrink-0" />
        <div className="text-xs text-slate-600 leading-relaxed">
          <p className="font-medium text-slate-900">Scan QR Code in Authenticator App</p>
          <p className="mt-0.5">
            Compatible with Google Authenticator, 1Password, Authy, and Microsoft Authenticator ({setupData.period}s interval).
          </p>
        </div>
      </div>

      <div className="flex justify-center">
        <div className="p-3 bg-white rounded-xl border border-slate-200/80 shadow-sm">
          {/* eslint-disable-next-line @next/next/no-img-element */}
          <img
            src={toSafeImageSrc(setupData.qrCodeDataUrl) || ''}
            alt="TOTP QR Code"
            className="w-40 h-40"
          />
        </div>
      </div>

      <div className="p-3 rounded-xl bg-slate-50 border border-slate-200/80 space-y-1.5">
        <div className="flex items-center justify-between">
          <span className="text-[11px] font-medium text-slate-500">Manual Setup Key</span>
          <button
            type="button"
            onClick={handleCopy}
            className="inline-flex items-center gap-1 text-[11px] font-medium text-slate-700 hover:text-slate-900"
          >
            {copied ? <Check className="w-3.5 h-3.5 text-emerald-600" /> : <Copy className="w-3.5 h-3.5" />}
            <span>{copied ? 'Copied' : 'Copy key'}</span>
          </button>
        </div>
        <p className="font-mono text-xs text-slate-900 break-all select-all">{setupData.secret}</p>
      </div>

      {error && (
        <div className="p-2.5 rounded-lg bg-red-50 border border-red-200 text-xs text-red-700">
          {error}
        </div>
      )}

      <form onSubmit={handleSubmit} className="space-y-3">
        <div>
          <label htmlFor="totp-verify-code" className="block text-xs font-medium text-slate-700 mb-1.5">
            6-Digit Verification Code
          </label>
          <input
            id="totp-verify-code"
            type="text"
            inputMode="numeric"
            autoComplete="one-time-code"
            maxLength={6}
            value={code}
            onChange={(e) => setCode(e.target.value.replace(/\D/g, ''))}
            placeholder="000000"
            className="w-full px-3 py-2.5 text-center font-mono text-lg font-semibold tracking-[0.45em] rounded-lg border border-slate-200 focus:outline-none focus:ring-2 focus:ring-slate-900/15 focus:border-slate-400"
          />
        </div>

        <button
          type="submit"
          disabled={isSubmitting || code.length !== 6}
          className="w-full flex items-center justify-center gap-2 py-2.5 px-4 rounded-lg bg-slate-900 hover:bg-slate-800 text-white text-xs font-semibold transition-colors disabled:opacity-50"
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
              <ArrowRight className="w-3.5 h-3.5" />
            </>
          )}
        </button>

        {onCancel && (
          <button
            type="button"
            onClick={onCancel}
            className="w-full py-1.5 text-xs font-medium text-slate-500 hover:text-slate-800 transition-colors"
          >
            {cancelLabel}
          </button>
        )}
      </form>
    </div>
  );
}
