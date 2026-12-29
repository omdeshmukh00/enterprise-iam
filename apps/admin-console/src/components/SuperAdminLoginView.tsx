'use client';

import React, { useState } from 'react';
import { AlertCircle, Eye, EyeOff, Loader2, Lock, Shield } from 'lucide-react';
import { adminApi, type SuperAdminProfile } from '@/lib/api';

interface SuperAdminLoginViewProps {
  onSuccess: (superAdmin: SuperAdminProfile) => void;
}

export function SuperAdminLoginView({ onSuccess }: SuperAdminLoginViewProps) {
  const [email, setEmail] = useState('');
  const [password, setPassword] = useState('');
  const [showPassword, setShowPassword] = useState(false);
  const [submitting, setSubmitting] = useState(false);
  const [error, setError] = useState<string | null>(null);

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    setSubmitting(true);
    setError(null);
    try {
      const res = await adminApi.login({ email: email.trim(), password });
      onSuccess(res.superAdmin);
    } catch (err) {
      setError(
        err instanceof Error ? err.message : 'Unable to authenticate with superadmin directory.'
      );
    } finally {
      setSubmitting(false);
    }
  };

  return (
    <div className="min-h-screen application-grid-background flex items-center justify-center p-4">
      <div className="w-full max-w-[400px] bg-white border border-[#E4E4E7] rounded-[14px] shadow-card overflow-hidden">
        <div className="h-1 w-full bg-[#6C47FF]" />
        <div className="p-7 space-y-6">
          <div className="text-center space-y-2">
            <div className="w-10 h-10 rounded-xl bg-[#6C47FF] text-white flex items-center justify-center mx-auto shadow-xs">
              <Shield className="w-5 h-5" />
            </div>
            <h1 className="text-lg font-semibold text-[#18181B]">
              Superadmin Console
            </h1>
            <p className="text-xs text-[#71717A] leading-relaxed">
              Sign in with your isolated <code className="font-mono text-[#18181B]">superadmin_users</code>{' '}
              directory credentials.
            </p>
          </div>

          {error && (
            <div className="p-3 rounded-lg bg-red-50 border border-red-200 text-xs text-[#DC2626] flex items-start gap-2">
              <AlertCircle className="w-4 h-4 shrink-0 mt-0.5" />
              <span>{error}</span>
            </div>
          )}

          <form onSubmit={handleSubmit} className="space-y-4">
            <div className="space-y-1.5">
              <label
                htmlFor="superadmin-email"
                className="block text-xs font-medium text-[#18181B]"
              >
                Superadmin email
              </label>
              <input
                id="superadmin-email"
                type="email"
                required
                autoComplete="email"
                value={email}
                onChange={(e) => setEmail(e.target.value)}
                placeholder="admin@example.com"
                className="w-full px-3 py-2 text-xs rounded-lg border border-[#E4E4E7] bg-white text-[#18181B] placeholder:text-[#71717A]/70 focus:outline-none focus:ring-2 focus:ring-[#6C47FF]/25 focus:border-[#6C47FF]"
              />
            </div>

            <div className="space-y-1.5">
              <label
                htmlFor="superadmin-password"
                className="block text-xs font-medium text-[#18181B]"
              >
                Password
              </label>
              <div className="relative">
                <input
                  id="superadmin-password"
                  type={showPassword ? 'text' : 'password'}
                  required
                  autoComplete="current-password"
                  value={password}
                  onChange={(e) => setPassword(e.target.value)}
                  placeholder="Enter superadmin password"
                  className="w-full px-3 py-2 pr-9 text-xs rounded-lg border border-[#E4E4E7] bg-white text-[#18181B] placeholder:text-[#71717A]/70 focus:outline-none focus:ring-2 focus:ring-[#6C47FF]/25 focus:border-[#6C47FF]"
                />
                <button
                  type="button"
                  onClick={() => setShowPassword((prev) => !prev)}
                  aria-label={showPassword ? 'Hide password' : 'Show password'}
                  className="absolute right-2.5 top-1/2 -translate-y-1/2 text-[#71717A] hover:text-[#18181B]"
                >
                  {showPassword ? <EyeOff className="w-3.5 h-3.5" /> : <Eye className="w-3.5 h-3.5" />}
                </button>
              </div>
            </div>

            <button
              type="submit"
              disabled={submitting}
              className="w-full py-2.5 px-4 rounded-lg bg-[#6C47FF] hover:bg-[#5935E8] text-white text-xs font-semibold inline-flex items-center justify-center gap-2 transition-colors disabled:opacity-50"
            >
              {submitting ? (
                <Loader2 className="w-3.5 h-3.5 animate-spin" />
              ) : (
                <Lock className="w-3.5 h-3.5" />
              )}
              <span>{submitting ? 'Signing in...' : 'Sign in to Superadmin Portal'}</span>
            </button>
          </form>
        </div>

        <div className="px-7 py-3 bg-[#FAFAFA] border-t border-[#E4E4E7] text-center">
          <p className="text-[11px] text-[#71717A]">
            Isolated session scope · Strictly separated from public Developer &amp; SSO logins
          </p>
        </div>
      </div>
    </div>
  );
}
