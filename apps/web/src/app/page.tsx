'use client';

import React, { useState } from 'react';
import Link from 'next/link';
import {
  ArrowRight,
  Building2,
  Check,
  Code2,
  Copy,
  KeyRound,
  Laptop,
  Lock,
  Palette,
  Shield,
  ShieldCheck,
  Terminal,
} from 'lucide-react';
import { AccountDropdown, HostedAuthCard } from '@identityhub/ui';
import { useAuth } from '@/context/AuthContext';

const DASHBOARD_URL = (process.env.NEXT_PUBLIC_DASHBOARD_URL || 'http://localhost:3002/apps').replace(
  /\/$/,
  ''
);
const NEON_MAIN_URL = (process.env.NEXT_PUBLIC_NEON_MAIN_URL || 'http://localhost:5173').replace(
  /\/$/,
  ''
);

const FEATURES = [
  {
    title: 'Authentication',
    description: 'Password, Email OTP, Username identifiers, Authenticator TOTP, and Google OAuth.',
    icon: KeyRound,
  },
  {
    title: 'Single Sign-On',
    description: 'Centralized OAuth 2.0 + OIDC Authorization Code Flow with mandatory PKCE S256.',
    icon: Lock,
  },
  {
    title: 'Organizations',
    description: 'Isolated B2B workspaces supporting employee invitations and tenant roles.',
    icon: Building2,
  },
  {
    title: 'Multi-Factor Authentication',
    description: 'Encrypted TOTP enrollment, replay protection, and 8 hashed recovery codes.',
    icon: ShieldCheck,
  },
  {
    title: 'Session management',
    description: 'Independent per-application sessions with isolated logout and global revocation.',
    icon: Laptop,
  },
  {
    title: 'Role-based access control',
    description: 'Server-enforced platform roles separated cleanly from department service permissions.',
    icon: Shield,
  },
  {
    title: 'White-label authentication',
    description: 'Sanitized per-application colors, logos, subtitles, and method toggles.',
    icon: Palette,
  },
  {
    title: 'Developer SDK',
    description: 'Drop-in @identityhub/node and @identityhub/react packages powered by two env vars.',
    icon: Code2,
  },
];

export default function LandingPage() {
  const { user, isLoading, logout } = useAuth();
  const [copiedEnv, setCopiedEnv] = useState(false);

  const dashboardHref = DASHBOARD_URL.endsWith('/apps') ? DASHBOARD_URL : `${DASHBOARD_URL}/apps`;
  const envSample = `IAM_SECRET_KEY=ih_sk_test_<your_service_secret>\nIAM_IDENTITY_URL=http://localhost:5000/oauth/authorize?appname=NEON-MAIN`;

  return (
    <div className="min-h-screen bg-[#F6F6F6] text-[#18181B]">
      {/* Sticky Minimal Navbar */}
      <header className="sticky top-0 z-30 bg-[#F6F6F6]/90 backdrop-blur border-b border-[#E4E4E7]">
        <div className="max-w-6xl mx-auto px-5 sm:px-6 h-16 flex items-center justify-between gap-4">
          <div className="flex items-center gap-7">
            <Link href="/" className="flex items-center gap-2.5">
              <div className="w-7 h-7 rounded-lg bg-[#6C47FF] text-white flex items-center justify-center shadow-2xs">
                <Shield className="w-4 h-4" />
              </div>
              <span className="text-sm font-semibold tracking-tight text-[#18181B]">
                IdentityHub
              </span>
            </Link>

            <nav className="hidden md:flex items-center gap-6 text-xs font-medium text-[#71717A]">
              <a href="#product" className="hover:text-[#18181B] transition-colors">
                Product
              </a>
              <a href="#features" className="hover:text-[#18181B] transition-colors">
                Features
              </a>
              <Link href="/docs" className="hover:text-[#18181B] transition-colors">
                Documentation
              </Link>
              <a href="#developers" className="hover:text-[#18181B] transition-colors">
                Developers
              </a>
            </nav>
          </div>

          <div className="flex items-center gap-2.5">
            {!isLoading && user ? (
              <>
                <a
                  href={dashboardHref}
                  className="inline-flex items-center gap-1.5 px-3.5 py-2 rounded-lg bg-[#6C47FF] hover:bg-[#5935E8] text-white text-xs font-semibold transition-colors"
                >
                  <span>Dashboard</span>
                  <ArrowRight className="w-3.5 h-3.5" />
                </a>
                <div className="w-44">
                  <AccountDropdown
                    user={user}
                    dashboardUrl={dashboardHref}
                    onSignOut={logout}
                  />
                </div>
              </>
            ) : (
              <>
                <Link
                  href="/login"
                  className="px-3.5 py-2 rounded-lg border border-[#E4E4E7] bg-white hover:bg-[#EFEFEF] text-xs font-medium text-[#18181B] transition-colors"
                >
                  Sign in
                </Link>
                <Link
                  href="/signup"
                  className="inline-flex items-center gap-1.5 px-4 py-2 rounded-lg bg-[#6C47FF] hover:bg-[#5935E8] text-white text-xs font-semibold transition-colors"
                >
                  <span>Get started</span>
                  <ArrowRight className="w-3.5 h-3.5" />
                </Link>
              </>
            )}
          </div>
        </div>
      </header>

      {/* Hero Section */}
      <section id="product" className="border-b border-[#E4E4E7]">
        <div className="max-w-6xl mx-auto px-5 sm:px-6 py-14 sm:py-20 grid grid-cols-1 lg:grid-cols-12 gap-10 items-center">
          <div className="lg:col-span-6 space-y-6">
            <div className="inline-flex items-center gap-2 px-3 py-1 rounded-full bg-white border border-[#E4E4E7] text-[11px] font-medium text-[#71717A]">
              <span className="w-1.5 h-1.5 rounded-full bg-[#16A34A]" />
              <span>Multi-tenant OIDC · Dual-DB Resilient · TypeScript SDKs</span>
            </div>

            <h1 className="text-4xl sm:text-5xl font-semibold tracking-tight text-[#18181B] leading-[1.1]">
              Authentication for every application.
            </h1>

            <p className="text-base text-[#71717A] leading-relaxed max-w-xl">
              Build secure authentication, manage users and connect multiple applications with a
              single identity platform.
            </p>

            <div className="flex flex-wrap items-center gap-3 pt-1">
              <a
                href={user ? dashboardHref : '/signup'}
                className="inline-flex items-center gap-2 px-5 py-2.5 rounded-lg bg-[#6C47FF] hover:bg-[#5935E8] text-white text-xs font-semibold transition-colors shadow-2xs"
              >
                <span>Start building</span>
                <ArrowRight className="w-3.5 h-3.5" />
              </a>
              <Link
                href="/docs"
                className="inline-flex items-center gap-2 px-5 py-2.5 rounded-lg border border-[#E4E4E7] bg-white hover:bg-[#EFEFEF] text-xs font-semibold text-[#18181B] transition-colors"
              >
                <span>Read documentation</span>
              </Link>
              <a
                href={NEON_MAIN_URL}
                target="_blank"
                rel="noreferrer"
                className="inline-flex items-center gap-1.5 px-3.5 py-2.5 rounded-lg text-xs font-medium text-[#71717A] hover:text-[#18181B]"
              >
                <span>Explore Neon SSO Demo</span>
                <ArrowRight className="w-3 h-3" />
              </a>
            </div>
          </div>

          {/* Realistic Product Preview */}
          <div className="lg:col-span-6 application-grid-background border border-[#E4E4E7] rounded-2xl p-6 sm:p-8 flex items-center justify-center">
            <HostedAuthCard
              isPreview
              appName="Neon Employee Portal"
              title="Sign in to Neon"
              subtitle="Welcome back! Please sign in to continue."
            />
          </div>
        </div>
      </section>

      {/* Feature Grid */}
      <section id="features" className="max-w-6xl mx-auto px-5 sm:px-6 py-16 space-y-8">
        <div className="space-y-2 max-w-2xl">
          <p className="text-xs font-semibold uppercase tracking-wider text-[#6C47FF]">
            Platform capabilities
          </p>
          <h2 className="text-2xl font-semibold tracking-tight text-[#18181B]">
            Complete identity infrastructure for Consumer &amp; B2B apps
          </h2>
        </div>

        <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-4">
          {FEATURES.map((feat) => {
            const Icon = feat.icon;
            return (
              <div
                key={feat.title}
                className="bg-white border border-[#E4E4E7] rounded-[14px] p-5 space-y-2.5 shadow-2xs"
              >
                <div className="w-8 h-8 rounded-lg bg-[#6C47FF]/10 text-[#6C47FF] flex items-center justify-center">
                  <Icon className="w-4 h-4" />
                </div>
                <h3 className="text-sm font-semibold text-[#18181B]">{feat.title}</h3>
                <p className="text-xs text-[#71717A] leading-relaxed">{feat.description}</p>
              </div>
            );
          })}
        </div>
      </section>

      {/* Developer Two-Var Section */}
      <section id="developers" className="border-t border-[#E4E4E7] bg-white">
        <div className="max-w-6xl mx-auto px-5 sm:px-6 py-16 grid grid-cols-1 lg:grid-cols-12 gap-8 items-center">
          <div className="lg:col-span-5 space-y-3">
            <p className="text-xs font-semibold uppercase tracking-wider text-[#6C47FF]">
              Developers
            </p>
            <h2 className="text-2xl font-semibold tracking-tight text-[#18181B]">
              Two environment variables. Full OIDC security.
            </h2>
            <p className="text-xs text-[#71717A] leading-relaxed">
              Each service receives an isolated credential hash and appname identifier resolved
              against PKCE S256, exact redirect URIs, and tenant service permissions.
            </p>
          </div>

          <div className="lg:col-span-7 space-y-3">
            <div className="rounded-[14px] border border-[#E4E4E7] bg-[#F6F6F6] p-4 space-y-3">
              <div className="flex items-center justify-between text-xs text-[#71717A]">
                <span className="flex items-center gap-1.5 font-mono">
                  <Terminal className="w-3.5 h-3.5" />
                  <span>.env</span>
                </span>
                <button
                  type="button"
                  onClick={async () => {
                    await navigator.clipboard.writeText(envSample);
                    setCopiedEnv(true);
                    setTimeout(() => setCopiedEnv(false), 2000);
                  }}
                  className="inline-flex items-center gap-1 px-2.5 py-1 rounded-md bg-white border border-[#E4E4E7] text-[11px] font-medium text-[#18181B]"
                >
                  {copiedEnv ? (
                    <>
                      <Check className="w-3 h-3 text-[#16A34A]" />
                      <span>Copied</span>
                    </>
                  ) : (
                    <>
                      <Copy className="w-3 h-3" />
                      <span>Copy</span>
                    </>
                  )}
                </button>
              </div>
              <pre className="font-mono text-xs text-[#18181B] overflow-x-auto">{envSample}</pre>
            </div>
          </div>
        </div>
      </section>

      <footer className="border-t border-[#E4E4E7] py-6 text-center text-xs text-[#71717A]">
        IdentityHub Multi-Tenant IAM Platform · OpenID Connect · OAuth 2.0 + PKCE S256
      </footer>
    </div>
  );
}
