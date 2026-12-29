'use client';

import React, { useState } from 'react';
import Link from 'next/link';
import { AlertCircle, CheckCircle2, Loader2, Shield } from 'lucide-react';
import { api } from '@/lib/api';

export default function ForgotPasswordPage() {
  const [email, setEmail] = useState('');
  const [isLoading, setIsLoading] = useState(false);
  const [sentMessage, setSentMessage] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    setIsLoading(true);
    setError(null);
    try {
      const res = await api.auth.forgotPassword(email);
      setSentMessage(res.message);
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Unable to send reset email.');
    } finally {
      setIsLoading(false);
    }
  };

  return (
    <div className="min-h-screen application-grid-background flex items-center justify-center p-4">
      <div className="w-full max-w-[400px] bg-white border border-[#E4E4E7] rounded-[14px] shadow-sm overflow-hidden">
        <div className="p-7 space-y-5">
          <div className="text-center space-y-1.5">
            <div className="w-10 h-10 rounded-xl bg-[#6C47FF] text-white mx-auto flex items-center justify-center">
              <Shield className="w-5 h-5" />
            </div>
            <h1 className="text-lg font-semibold text-[#18181B]">Reset your password</h1>
            <p className="text-xs text-[#71717A]">
              We&apos;ll send a single-use reset link to your email address.
            </p>
          </div>

          {sentMessage ? (
            <div className="p-3.5 rounded-xl bg-emerald-50 border border-emerald-200 text-xs text-[#16A34A] flex items-start gap-2">
              <CheckCircle2 className="w-4 h-4 shrink-0 mt-0.5" />
              <span>{sentMessage}</span>
            </div>
          ) : (
            <form onSubmit={handleSubmit} className="space-y-4">
              {error && (
                <div className="p-2.5 rounded-lg bg-red-50 border border-red-200 text-xs text-[#DC2626] flex items-center gap-2">
                  <AlertCircle className="w-4 h-4 shrink-0" />
                  <span>{error}</span>
                </div>
              )}
              <div className="space-y-1.5">
                <label htmlFor="fp-email" className="block text-xs font-medium text-[#18181B]">
                  Email address
                </label>
                <input
                  id="fp-email"
                  type="email"
                  required
                  value={email}
                  onChange={(e) => setEmail(e.target.value)}
                  placeholder="name@company.com"
                  className="w-full px-3 py-2 rounded-lg border border-[#E4E4E7] text-xs"
                />
              </div>
              <button
                type="submit"
                disabled={isLoading}
                className="w-full py-2.5 px-4 rounded-lg bg-[#6C47FF] hover:bg-[#5935E8] text-white text-xs font-semibold inline-flex items-center justify-center gap-1.5 disabled:opacity-60"
              >
                {isLoading && <Loader2 className="w-3.5 h-3.5 animate-spin" />}
                <span>{isLoading ? 'Sending...' : 'Send reset link'}</span>
              </button>
            </form>
          )}
        </div>

        <div className="px-6 py-3 border-t border-[#E4E4E7] bg-[#FAFAFA] text-center text-xs text-[#71717A]">
          Remembered your password?{' '}
          <Link href="/login" className="font-semibold text-[#6C47FF] hover:underline">
            Back to Sign in
          </Link>
        </div>
      </div>
    </div>
  );
}
