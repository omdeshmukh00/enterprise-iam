'use client';

import React, { useState } from 'react';
import Link from 'next/link';
import { AlertCircle, ArrowLeft, CheckCircle2, Loader2, Mail, Shield } from 'lucide-react';
import { adminApi } from '@/lib/api';

export default function SuperAdminForgotPasswordPage() {
  const [email, setEmail] = useState('');
  const [submitting, setSubmitting] = useState(false);
  const [done, setDone] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    setSubmitting(true);
    setError(null);
    try {
      const res = await adminApi.forgotPassword(email.trim());
      setDone(res.message);
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Unable to process request.');
    } finally {
      setSubmitting(false);
    }
  };

  return (
    <div className="min-h-screen application-grid-background flex items-center justify-center p-4">
      <div className="w-full max-w-[400px] bg-white border border-[#E4E4E7] rounded-[14px] shadow-card overflow-hidden">
        <div className="h-1 w-full bg-[#6C47FF]" />
        <div className="p-7 space-y-5">
          <div className="text-center space-y-2">
            <div className="w-10 h-10 rounded-xl bg-[#6C47FF] text-white flex items-center justify-center mx-auto">
              <Shield className="w-5 h-5" />
            </div>
            <h1 className="text-lg font-semibold text-[#18181B]">Reset Superadmin Password</h1>
            <p className="text-xs text-[#71717A]">
              Enter your <code className="font-mono text-[#18181B]">superadmin_users</code> email to
              receive a single-use reset link.
            </p>
          </div>

          {error && (
            <div className="p-3 rounded-lg bg-red-50 border border-red-200 text-xs text-[#DC2626] flex items-start gap-2">
              <AlertCircle className="w-4 h-4 shrink-0 mt-0.5" />
              <span>{error}</span>
            </div>
          )}

          {done ? (
            <div className="space-y-4">
              <div className="p-3.5 rounded-lg bg-emerald-50 border border-emerald-200 text-xs text-[#16A34A] flex items-start gap-2">
                <CheckCircle2 className="w-4 h-4 shrink-0 mt-0.5" />
                <span>{done}</span>
              </div>
              <Link
                href="/login"
                className="w-full py-2.5 px-4 rounded-lg bg-[#6C47FF] hover:bg-[#5935E8] text-white text-xs font-semibold inline-flex items-center justify-center gap-1.5"
              >
                <ArrowLeft className="w-3.5 h-3.5" />
                <span>Return to Superadmin sign in</span>
              </Link>
            </div>
          ) : (
            <form onSubmit={handleSubmit} className="space-y-4">
              <div className="space-y-1.5">
                <label className="block text-xs font-medium text-[#18181B]">Superadmin email</label>
                <input
                  type="email"
                  required
                  value={email}
                  onChange={(e) => setEmail(e.target.value)}
                  placeholder="admin@example.com"
                  className="w-full px-3 py-2 text-xs rounded-lg border border-[#E4E4E7] bg-white focus:outline-none focus:ring-2 focus:ring-[#6C47FF]/25 focus:border-[#6C47FF]"
                />
              </div>

              <button
                type="submit"
                disabled={submitting}
                className="w-full py-2.5 px-4 rounded-lg bg-[#6C47FF] hover:bg-[#5935E8] text-white text-xs font-semibold inline-flex items-center justify-center gap-2 disabled:opacity-50"
              >
                {submitting ? <Loader2 className="w-3.5 h-3.5 animate-spin" /> : <Mail className="w-3.5 h-3.5" />}
                <span>{submitting ? 'Sending...' : 'Send Reset Link'}</span>
              </button>

              <Link
                href="/login"
                className="block text-center text-xs text-[#71717A] hover:text-[#18181B]"
              >
                Back to sign in
              </Link>
            </form>
          )}
        </div>
      </div>
    </div>
  );
}
