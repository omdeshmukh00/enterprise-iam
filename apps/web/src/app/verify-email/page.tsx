'use client';

import React, { useEffect, useState, Suspense } from 'react';
import Link from 'next/link';
import { useSearchParams } from 'next/navigation';
import { AlertCircle, CheckCircle2, Loader2, Shield } from 'lucide-react';
import { api } from '@/lib/api';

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
        setMessage(res.message || 'Email verified successfully.');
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
      setMessage(res.message || 'Email verified successfully.');
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Invalid verification code.');
    } finally {
      setIsLoading(false);
    }
  };

  return (
    <div className="min-h-screen application-grid-background flex items-center justify-center p-4">
      <div className="w-full max-w-[400px] bg-white border border-[#E4E4E7] rounded-[14px] shadow-sm overflow-hidden">
        <div className="p-7 space-y-5 text-center">
          <div className="w-10 h-10 rounded-xl bg-[#6C47FF] text-white mx-auto flex items-center justify-center">
            <Shield className="w-5 h-5" />
          </div>

          {isLoading ? (
            <div className="py-6 flex flex-col items-center gap-2">
              <Loader2 className="w-6 h-6 text-[#6C47FF] animate-spin" />
              <p className="text-xs text-[#71717A]">Verifying your email address...</p>
            </div>
          ) : verified ? (
            <div className="space-y-4">
              <div className="w-10 h-10 rounded-full bg-emerald-50 text-[#16A34A] mx-auto flex items-center justify-center border border-emerald-200">
                <CheckCircle2 className="w-5 h-5" />
              </div>
              <h1 className="text-lg font-semibold text-[#18181B]">Email Verified</h1>
              <p className="text-xs text-[#71717A]">{message}</p>
              <Link
                href="/login"
                className="w-full py-2.5 rounded-lg bg-[#6C47FF] hover:bg-[#5935E8] text-white text-xs font-semibold inline-flex items-center justify-center"
              >
                Continue to Sign in
              </Link>
            </div>
          ) : (
            <form onSubmit={handleVerifyCode} className="space-y-4 text-left">
              <div className="text-center space-y-1">
                <h1 className="text-lg font-semibold text-[#18181B]">Verify your email</h1>
                <p className="text-xs text-[#71717A]">
                  Enter the verification token or 6-digit code sent to your inbox.
                </p>
              </div>
              {error && (
                <div className="p-3 rounded-lg bg-red-50 border border-red-200 flex items-start gap-2 text-xs text-[#DC2626]">
                  <AlertCircle className="w-4 h-4 shrink-0 mt-0.5" />
                  <span>{error}</span>
                </div>
              )}
              <input
                type="text"
                required
                value={code}
                onChange={(e) => setCode(e.target.value)}
                placeholder="Paste verification code or token"
                className="w-full px-3 py-2 rounded-lg border border-[#E4E4E7] text-xs font-mono"
              />
              <button
                type="submit"
                className="w-full py-2.5 rounded-lg bg-[#6C47FF] hover:bg-[#5935E8] text-white text-xs font-semibold"
              >
                Verify Email
              </button>
            </form>
          )}
        </div>

        <div className="px-6 py-3 border-t border-[#E4E4E7] bg-[#F6F6F6]/70 text-center text-[11px] text-[#71717A]">
          Secured by <span className="font-semibold text-[#18181B]">IdentityHub</span>
        </div>
      </div>
    </div>
  );
}

export default function VerifyEmailPage() {
  return (
    <Suspense
      fallback={
        <div className="min-h-screen bg-[#F6F6F6] flex items-center justify-center">
          <Loader2 className="w-6 h-6 text-[#6C47FF] animate-spin" />
        </div>
      }
    >
      <VerifyEmailContent />
    </Suspense>
  );
}
