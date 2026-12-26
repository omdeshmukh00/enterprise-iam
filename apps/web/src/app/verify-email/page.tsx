'use client';

import React, { useEffect, useState, Suspense } from 'react';
import Link from 'next/link';
import { useSearchParams } from 'next/navigation';
import { api } from '@/lib/api';
import { Shield, CheckCircle2, AlertCircle, Loader2, ArrowRight } from 'lucide-react';

function VerifyEmailContent() {
  const searchParams = useSearchParams();
  const token = searchParams.get('token');

  const [isLoading, setIsLoading] = useState(Boolean(token));
  const [verified, setVerified] = useState(false);
  const [message, setMessage] = useState('');
  const [code, setCode] = useState('');
  const [error, setError] = useState<string | null>(null);

  useEffect(() => {
    if (!token) return;
    api.auth
      .verifyEmail(token)
      .then((res) => {
        setVerified(true);
        setMessage(res.message || 'Email verified.');
      })
      .catch((err) => {
        setError(err instanceof Error ? err.message : 'Verification failed.');
      })
      .finally(() => setIsLoading(false));
  }, [token]);

  const handleVerifyCode = async (e: React.FormEvent) => {
    e.preventDefault();
    setIsLoading(true);
    setError(null);
    try {
      const res = await api.auth.verifyEmail(code.trim());
      setVerified(true);
      setMessage(res.message || 'Email verified.');
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Invalid verification code.');
    } finally {
      setIsLoading(false);
    }
  };

  return (
    <div className="min-h-screen flex items-center justify-center px-4 py-12 bg-[#F8FAFC]">
      <div className="w-full max-w-[400px] bg-white border border-slate-200/80 rounded-2xl shadow-card p-7 space-y-5 text-center">
        <div className="w-10 h-10 rounded-xl bg-slate-900 text-white mx-auto flex items-center justify-center">
          <Shield className="w-5 h-5" />
        </div>

        {isLoading ? (
          <div className="py-6 flex flex-col items-center gap-2">
            <Loader2 className="w-6 h-6 text-slate-900 animate-spin" />
            <p className="text-xs text-slate-500">Verifying your email...</p>
          </div>
        ) : verified ? (
          <div className="space-y-4">
            <div className="w-10 h-10 rounded-full bg-emerald-50 text-emerald-600 mx-auto flex items-center justify-center border border-emerald-200">
              <CheckCircle2 className="w-5 h-5" />
            </div>
            <h1 className="text-lg font-semibold text-slate-900">Email Verified</h1>
            <p className="text-xs text-slate-500">{message}</p>
            <Link
              href="/login"
              className="w-full inline-flex items-center justify-center gap-2 py-2.5 px-4 rounded-xl bg-slate-900 text-white text-xs font-semibold hover:bg-slate-800"
            >
              <span>Continue to Sign In</span>
              <ArrowRight className="w-3.5 h-3.5" />
            </Link>
          </div>
        ) : (
          <form onSubmit={handleVerifyCode} className="space-y-4 text-left">
            <div className="text-center">
              <h1 className="text-lg font-semibold text-slate-900">Verify your email</h1>
              <p className="text-xs text-slate-500 mt-1">Enter the 6-digit code sent to your email.</p>
            </div>
            {error && (
              <div className="p-2.5 rounded-xl bg-red-50 border border-red-200 flex items-center gap-2 text-xs text-red-700">
                <AlertCircle className="w-4 h-4 shrink-0" />
                <span>{error}</span>
              </div>
            )}
            <input
              type="text"
              inputMode="numeric"
              maxLength={6}
              required
              value={code}
              onChange={(e) => setCode(e.target.value.replace(/\D/g, ''))}
              placeholder="000000"
              className="w-full px-3 py-2.5 text-center font-mono text-xl font-semibold tracking-[0.45em] rounded-xl border border-slate-200 focus:outline-none focus:ring-2 focus:ring-slate-900/15"
            />
            <button
              type="submit"
              disabled={code.length !== 6}
              className="w-full py-2.5 px-4 rounded-xl bg-slate-900 text-white text-xs font-semibold hover:bg-slate-800 disabled:opacity-50"
            >
              Verify Email
            </button>
          </form>
        )}
      </div>
    </div>
  );
}

export default function VerifyEmailPage() {
  return (
    <Suspense
      fallback={
        <div className="min-h-screen flex items-center justify-center bg-[#F8FAFC]">
          <Loader2 className="w-6 h-6 text-slate-900 animate-spin" />
        </div>
      }
    >
      <VerifyEmailContent />
    </Suspense>
  );
}
