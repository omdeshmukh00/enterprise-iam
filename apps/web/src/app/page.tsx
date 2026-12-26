'use client';

import React from 'react';
import Link from 'next/link';
import { useAuth } from '@/context/AuthContext';
import {
  ArrowRight,
  Building2,
  Database,
  ExternalLink,
  KeyRound,
  Layers,
  Lock,
  Shield,
  ShieldCheck,
  Sparkles,
} from 'lucide-react';

const DASHBOARD_URL = (process.env.NEXT_PUBLIC_DASHBOARD_URL || 'http://localhost:3002').replace(
  /\/$/,
  ''
);
const ADMIN_URL = (process.env.NEXT_PUBLIC_ADMIN_URL || 'http://localhost:3000').replace(
  /\/$/,
  ''
);
const NEON_MAIN_URL = (process.env.NEXT_PUBLIC_NEON_MAIN_URL || 'http://localhost:5173').replace(
  /\/$/,
  ''
);

export default function LandingPage() {
  const { user, isLoading, isAdmin, logout } = useAuth();

  return (
    <div className="min-h-screen bg-[#F8FAFC] text-slate-900">
      {/* Header */}
      <header className="sticky top-0 z-20 bg-white/90 backdrop-blur border-b border-slate-200/80">
        <div className="max-w-6xl mx-auto px-4 sm:px-6 h-16 flex items-center justify-between gap-4">
          <Link href="/" className="flex items-center gap-2.5">
            <div className="w-8 h-8 rounded-lg bg-slate-900 text-white flex items-center justify-center shadow-sm">
              <Shield className="w-4 h-4" />
            </div>
            <div>
              <span className="text-sm font-semibold tracking-tight text-slate-900">
                EnterpriseIAM
              </span>
              <span className="ml-2 px-2 py-0.5 rounded-full text-[10px] font-medium bg-slate-100 text-slate-600 border border-slate-200">
                Port 3001
              </span>
            </div>
          </Link>

          <div className="flex items-center gap-2.5">
            <a
              href={NEON_MAIN_URL}
              target="_blank"
              rel="noreferrer"
              className="hidden md:inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg border border-slate-200 bg-white hover:bg-slate-50 text-xs font-medium text-slate-700"
            >
              <span>NEON-ORG Live Demo (:5173)</span>
              <ExternalLink className="w-3 h-3 text-slate-400" />
            </a>

            {!isLoading && user ? (
              <>
                {isAdmin && (
                  <a
                    href={ADMIN_URL}
                    className="hidden sm:inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg border border-amber-200 bg-amber-50 hover:bg-amber-100 text-xs font-semibold text-amber-800"
                  >
                    <span>Admin Console</span>
                  </a>
                )}
                <a
                  href={DASHBOARD_URL}
                  className="inline-flex items-center gap-1.5 px-4 py-2 rounded-xl bg-slate-900 hover:bg-slate-800 text-white text-xs font-semibold shadow-sm transition"
                >
                  <span>Open Dashboard</span>
                  <ArrowRight className="w-3.5 h-3.5" />
                </a>
                <button
                  type="button"
                  onClick={logout}
                  className="px-3 py-2 rounded-xl border border-slate-200 bg-white hover:bg-slate-50 text-xs font-medium text-slate-600"
                >
                  Sign Out
                </button>
              </>
            ) : (
              <>
                <Link
                  href="/login"
                  className="px-3.5 py-2 rounded-xl border border-slate-200 bg-white hover:bg-slate-50 text-xs font-semibold text-slate-700"
                >
                  Sign In
                </Link>
                <Link
                  href="/signup"
                  className="inline-flex items-center gap-1.5 px-4 py-2 rounded-xl bg-slate-900 hover:bg-slate-800 text-white text-xs font-semibold shadow-sm transition"
                >
                  <span>Get Started</span>
                  <ArrowRight className="w-3.5 h-3.5" />
                </Link>
              </>
            )}
          </div>
        </div>
      </header>

      {/* Hero */}
      <main className="max-w-6xl mx-auto px-4 sm:px-6 py-16 space-y-16">
        <section className="text-center max-w-3xl mx-auto space-y-6">
          <div className="inline-flex items-center gap-2 px-3 py-1 rounded-full bg-cyan-50 border border-cyan-200 text-cyan-800 text-xs font-medium">
            <Sparkles className="w-3.5 h-3.5" />
            <span>OAuth 2.0 + OIDC · White-Label B2B SSO · Dual-DB Failover</span>
          </div>

          <h1 className="text-4xl sm:text-5xl font-bold tracking-tight text-slate-900 leading-[1.1]">
            Central Identity Engine for Multi-Tenant Suites &amp; OAuth Apps
          </h1>

          <p className="text-base text-slate-600 leading-relaxed max-w-2xl mx-auto">
            Launch white-labeled B2B organization suites with service-scoped auto-SSO, issue
            self-serve OAuth 2.0 + PKCE credentials for personal apps, and stay resilient with
            Supabase PostgreSQL + MongoDB live failover.
          </p>

          <div className="flex flex-wrap items-center justify-center gap-3 pt-2">
            {user ? (
              <a
                href={DASHBOARD_URL}
                className="inline-flex items-center gap-2 px-5 py-3 rounded-xl bg-slate-900 hover:bg-slate-800 text-white text-sm font-semibold shadow-sm transition"
              >
                <span>Open Developer Dashboard</span>
                <ArrowRight className="w-4 h-4" />
              </a>
            ) : (
              <Link
                href="/signup"
                className="inline-flex items-center gap-2 px-5 py-3 rounded-xl bg-slate-900 hover:bg-slate-800 text-white text-sm font-semibold shadow-sm transition"
              >
                <span>Get Started Free</span>
                <ArrowRight className="w-4 h-4" />
              </Link>
            )}

            <Link
              href="/sso/login?org=neon-org"
              className="inline-flex items-center gap-2 px-5 py-3 rounded-xl border border-slate-200 bg-white hover:bg-slate-50 text-slate-800 text-sm font-semibold transition"
            >
              <span>Preview NEON-ORG White-Label Login</span>
            </Link>

            <a
              href={NEON_MAIN_URL}
              target="_blank"
              rel="noreferrer"
              className="inline-flex items-center gap-2 px-4 py-3 rounded-xl border border-cyan-200 bg-cyan-50/70 hover:bg-cyan-100/70 text-cyan-900 text-sm font-semibold transition"
            >
              <span>Launch NEON-ORG Suite (:5173)</span>
              <ExternalLink className="w-4 h-4" />
            </a>
          </div>

          {user && (
            <p className="text-xs text-emerald-700 font-medium">
              Signed in via central SSO as <span className="font-mono">{user.email}</span> (
              {user.role})
            </p>
          )}
        </section>

        {/* Architecture Pillars */}
        <section className="grid grid-cols-1 md:grid-cols-3 gap-5">
          <div className="p-6 rounded-2xl border border-slate-200/80 bg-white shadow-card space-y-3">
            <div className="w-10 h-10 rounded-xl bg-cyan-50 text-cyan-700 border border-cyan-200 flex items-center justify-center">
              <Building2 className="w-5 h-5" />
            </div>
            <h2 className="text-base font-semibold text-slate-900">
              1. B2B Organization Suites
            </h2>
            <p className="text-xs text-slate-600 leading-relaxed">
              Create an org like <strong>NEON-ORG</strong>, customize its hosted{' '}
              <code className="font-mono">/sso/login</code> theme, connect Main (:5173), HRM
              (:5174), and Finance (:5175), and grant per-employee service checkboxes with zero
              password re-prompts.
            </p>
          </div>

          <div className="p-6 rounded-2xl border border-slate-200/80 bg-white shadow-card space-y-3">
            <div className="w-10 h-10 rounded-xl bg-slate-900 text-white flex items-center justify-center">
              <KeyRound className="w-5 h-5" />
            </div>
            <h2 className="text-base font-semibold text-slate-900">
              2. Self-Serve OAuth &amp; Consent
            </h2>
            <p className="text-xs text-slate-600 leading-relaxed">
              Register standalone personal projects in <strong>Dashboard (:3002)</strong> to get
              Client ID, one-time Client Secret, and <code className="font-mono">.env</code>{' '}
              quickstart, plus full Consent &amp; Connected Applications revocation.
            </p>
          </div>

          <div className="p-6 rounded-2xl border border-slate-200/80 bg-white shadow-card space-y-3">
            <div className="w-10 h-10 rounded-xl bg-emerald-50 text-emerald-700 border border-emerald-200 flex items-center justify-center">
              <Database className="w-5 h-5" />
            </div>
            <h2 className="text-base font-semibold text-slate-900">
              3. Dual-DB Failover &amp; MFA
            </h2>
            <p className="text-xs text-slate-600 leading-relaxed">
              Password, Email OTP, and RFC 6238 TOTP work consistently across all login paths,
              backed by PostgreSQL + automatic MongoDB failover and non-blocking audit logs.
            </p>
          </div>
        </section>

        {/* System Port Topology */}
        <section className="p-6 rounded-2xl border border-slate-200/80 bg-white shadow-card space-y-4">
          <div className="flex items-center gap-2">
            <Layers className="w-4 h-4 text-slate-700" />
            <h3 className="text-sm font-semibold text-slate-900">
              Live Multi-Port Platform Topology
            </h3>
          </div>
          <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-5 gap-3 text-xs">
            {[
              {
                port: 'Port 5000',
                name: 'Identity Server',
                desc: 'JSON OAuth 2.0 / OIDC + Dual-DB Engine',
                href: 'http://localhost:5000/api/health',
              },
              {
                port: 'Port 3001',
                name: 'Web & Hosted SSO',
                desc: 'Landing, Login, Signup, /sso/login, /sso/consent',
                href: '/',
              },
              {
                port: 'Port 3002',
                name: 'User & Dev Dashboard',
                desc: 'Create Apps, White-Label Studio, Connected Apps',
                href: DASHBOARD_URL,
              },
              {
                port: 'Port 3000',
                name: 'Super-Admin Console',
                desc: 'Restricted ADMIN registry & Dual-DB health',
                href: ADMIN_URL,
              },
              {
                port: 'Ports 5173–5175',
                name: 'NEON-ORG Suite',
                desc: 'Main (:5173), HRM (:5174), Finance (:5175)',
                href: NEON_MAIN_URL,
              },
            ].map((node) => (
              <a
                key={node.port}
                href={node.href}
                className="p-3.5 rounded-xl border border-slate-200/80 hover:border-slate-300 bg-slate-50/60 transition block space-y-1"
              >
                <span className="font-mono text-[11px] font-semibold text-cyan-700">
                  {node.port}
                </span>
                <p className="font-semibold text-slate-900">{node.name}</p>
                <p className="text-[11px] text-slate-500">{node.desc}</p>
              </a>
            ))}
          </div>
          <div className="pt-1 flex items-center gap-2 text-[11px] text-slate-500">
            <ShieldCheck className="w-3.5 h-3.5 text-emerald-600" />
            <span>
              Shared <code className="font-mono">identityhub_sso_session</code> HttpOnly cookie
              proxied via <code className="font-mono">/api/idp/*</code> rewrites — zero duplicate
              session stores.
            </span>
          </div>
        </section>
      </main>

      <footer className="border-t border-slate-200/80 py-6 text-center text-xs text-slate-400">
        <div className="inline-flex items-center gap-1.5">
          <Lock className="w-3.5 h-3.5" />
          <span>EnterpriseIAM · Central OIDC Identity Server</span>
        </div>
      </footer>
    </div>
  );
}
