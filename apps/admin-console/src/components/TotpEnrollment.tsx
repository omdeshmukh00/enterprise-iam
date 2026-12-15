'use client';

import React, { useState } from 'react';
import { TotpSetupData } from '../lib/api';
import { Copy, Check, Loader2, ShieldCheck, Smartphone, ArrowRight } from 'lucide-react';

interface TotpEnrollmentProps {
  setupData: TotpSetupData;
  onVerifyCode: (code: string) => Promise<void>;
  onCancel?: () => void;
  cancelLabel?: string;
  submitLabel?: string;
}

export function TotpEnrollment({
  setupData,
  onVerifyCode,
  onCancel,
  cancelLabel = 'Skip for now',
  submitLabel = 'Verify & Enable TOTP',
}: TotpEnrollmentProps) {
  const [code, setCode] = useState('');
  const [copied, setCopied] = useState(false);
  const [isVerifying, setIsVerifying] = useState(false);
  const [error, setError] = useState<string | null>(null);

  const handleCopySecret = async () => {
    try {
      await navigator.clipboard.writeText(setupData.secret);
      setCopied(true);
      setTimeout(() => setCopied(false), 2000);
    } catch {
      // Clipboard fallback ignored if blocked by browser permissions
    }
  };

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    if (code.length !== 6) {
      setError('Please enter the 6-digit code from your authenticator app.');
      return;
    }

    setIsVerifying(true);
    setError(null);
    try {
      await onVerifyCode(code.trim());
    } catch (err: any) {
      setError(err.message || 'Invalid authenticator code. Please try again.');
    } finally {
      setIsVerifying(false);
    }
  };

  return (
    <div className="space-y-4">
      <div className="flex items-start space-x-3 p-3 bg-indigo-50/70 border border-indigo-100 rounded-lg text-left">
        <Smartphone className="w-5 h-5 text-indigo-600 flex-shrink-0 mt-0.5" />
        <div className="text-xs text-slate-700 leading-relaxed">
          <p className="font-semibold text-slate-900">Scan QR Code in Authenticator App</p>
          <p className="text-slate-600 mt-0.5">
            Use Google Authenticator, Authy, 1Password, or Microsoft Authenticator. Codes refresh every{' '}
            {setupData.period} seconds.
          </p>
        </div>
      </div>

      <div className="flex justify-center py-2">
        <div className="p-3 bg-white border border-slate-200 rounded-xl shadow-sm">
          {/* eslint-disable-next-line @next/next/no-img-element */}
          <img
            src={setupData.qrCodeDataUrl}
            alt="TOTP Authenticator QR Code"
            className="w-44 h-44"
          />
        </div>
      </div>

      <div className="p-3 bg-slate-50 border border-slate-200 rounded-lg space-y-1.5 text-left">
        <div className="flex items-center justify-between">
          <span className="text-[11px] font-semibold text-slate-500 uppercase tracking-wider">
            Manual Setup Key (Base32)
          </span>
          <button
            type="button"
            onClick={handleCopySecret}
            className="inline-flex items-center space-x-1 text-[11px] font-semibold text-indigo-600 hover:text-indigo-500"
          >
            {copied ? <Check className="w-3.5 h-3.5 text-emerald-600" /> : <Copy className="w-3.5 h-3.5" />}
            <span>{copied ? 'Copied' : 'Copy key'}</span>
          </button>
        </div>
        <p className="font-mono text-xs font-semibold text-slate-800 break-all select-all">
          {setupData.secret}
        </p>
      </div>

      {error && (
        <div className="p-2.5 bg-red-50 border border-red-200 rounded-md text-xs text-red-700 text-left">
          {error}
        </div>
      )}

      <form onSubmit={handleSubmit} className="space-y-3 text-left">
        <div>
          <label htmlFor="totp-enroll-code" className="block text-xs font-semibold text-slate-700 mb-1.5">
            Enter 6-Digit Verification Code
          </label>
          <input
            id="totp-enroll-code"
            type="text"
            inputMode="numeric"
            autoComplete="one-time-code"
            maxLength={6}
            required
            value={code}
            onChange={(e) => setCode(e.target.value.replace(/\D/g, ''))}
            placeholder="123456"
            className="appearance-none block w-full px-3 py-2.5 text-center tracking-[0.5em] font-mono text-xl font-bold border border-slate-300 rounded-md shadow-sm placeholder-slate-300 focus:outline-none focus:ring-2 focus:ring-indigo-500 focus:border-indigo-500 transition-colors"
          />
        </div>

        <button
          type="submit"
          disabled={isVerifying || code.length !== 6}
          className="w-full flex justify-center items-center py-2.5 px-4 border border-transparent rounded-md shadow-sm text-sm font-semibold text-white bg-indigo-600 hover:bg-indigo-700 focus:outline-none focus:ring-2 focus:ring-offset-2 focus:ring-indigo-500 disabled:opacity-60 transition-colors"
        >
          {isVerifying ? (
            <>
              <Loader2 className="w-4 h-4 mr-2 animate-spin" />
              <span>Verifying...</span>
            </>
          ) : (
            <>
              <ShieldCheck className="w-4 h-4 mr-2" />
              <span>{submitLabel}</span>
              <ArrowRight className="w-4 h-4 ml-2" />
            </>
          )}
        </button>

        {onCancel && (
          <button
            type="button"
            onClick={onCancel}
            className="w-full py-2 text-xs font-medium text-slate-500 hover:text-slate-800 transition-colors"
          >
            {cancelLabel}
          </button>
        )}
      </form>
    </div>
  );
}
