'use client';

import React, { useEffect, useState } from 'react';
import Link from 'next/link';
import {
  Activity,
  Check,
  CheckCircle2,
  Copy,
  ExternalLink,
  KeyRound,
  ShieldCheck,
  Terminal,
  Users,
  X,
} from 'lucide-react';
import { useToast } from '@identityhub/ui';
import { useApplication } from '@/context/ApplicationContext';

type FrameworkId = 'nextjs' | 'react' | 'nodejs' | 'javascript' | 'express';

const FRAMEWORKS: Array<{
  id: FrameworkId;
  label: string;
  tag: string;
  installCmd: string;
  isPublicClient?: boolean;
}> = [
  { id: 'nextjs', label: 'Next.js', tag: 'N', installCmd: 'pnpm add @identityhub/node @identityhub/react' },
  { id: 'react', label: 'React', tag: 'R', installCmd: 'pnpm add @identityhub/react', isPublicClient: true },
  { id: 'nodejs', label: 'Node.js', tag: 'JS', installCmd: 'pnpm add @identityhub/node' },
  { id: 'javascript', label: 'JavaScript', tag: 'TS', installCmd: 'pnpm add @identityhub/react', isPublicClient: true },
  { id: 'express', label: 'Express.js', tag: 'EX', installCmd: 'pnpm add @identityhub/node cookie-parser' },
];

export default function ApplicationOverviewPage() {
  const { application } = useApplication();
  const { notify } = useToast();

  const [framework, setFramework] = useState<FrameworkId>('nextjs');
  const [copiedId, setCopiedId] = useState<string | null>(null);
  const [flashSecret, setFlashSecret] = useState<{
    iamSecretKey: string;
    iamIdentityUrl: string;
  } | null>(null);

  useEffect(() => {
    if (!application) return;
    try {
      const raw = window.sessionStorage.getItem(`ih_flash_secret_${application.id}`);
      if (raw) {
        setFlashSecret(JSON.parse(raw));
      }
    } catch {
      // Ignore storage failures
    }
  }, [application]);

  const dismissFlash = () => {
    if (!application) return;
    try {
      window.sessionStorage.removeItem(`ih_flash_secret_${application.id}`);
    } catch {
      // Ignore
    }
    setFlashSecret(null);
  };

  const copyText = async (id: string, value: string) => {
    try {
      await navigator.clipboard.writeText(value);
      setCopiedId(id);
      notify('Copied to clipboard.', 'success');
      setTimeout(() => setCopiedId((p) => (p === id ? null : p)), 2000);
    } catch {
      notify('Failed to copy to clipboard.', 'error');
    }
  };

  if (!application) return null;

  const selectedFw = FRAMEWORKS.find((f) => f.id === framework)!;
  const activeMask =
    application.credentials.find((c) => c.isActive && !c.revokedAt)?.secretMask ||
    'ih_sk_test_••••••••••••••••';

  const envSnippet = selectedFw.isPublicClient
    ? `NEXT_PUBLIC_IDENTITY_SERVER_URL=http://localhost:5000\nNEXT_PUBLIC_CLIENT_ID=${application.primaryClientId || application.slug}\n# Public browser apps use PKCE (S256) without confidential secrets.`
    : `IAM_SECRET_KEY=${flashSecret?.iamSecretKey || activeMask}\nIAM_IDENTITY_URL=${flashSecret?.iamIdentityUrl || application.iamIdentityUrl}`;

  const initSnippet = (() => {
    if (framework === 'react' || framework === 'javascript') {
      return `import { IdentityHubProvider, SignInButton, UserButton, SignedIn, SignedOut } from '@identityhub/react';

export function App() {
  return (
    <IdentityHubProvider
      identityUrl="${application.iamIdentityUrl}"
      redirectUri="${application.redirectUris[0] || 'http://localhost:3000/api/auth/callback'}"
    >
      <nav>
        <SignedOut><SignInButton /></SignedOut>
        <SignedIn><UserButton /></SignedIn>
      </nav>
    </IdentityHubProvider>
  );
}`;
    }
    if (framework === 'nextjs') {
      return `// lib/identity.ts (Server-only module)
import { IdentityHub } from '@identityhub/node';

export const identity = new IdentityHub({
  secretKey: process.env.IAM_SECRET_KEY!,
  identityUrl: process.env.IAM_IDENTITY_URL!,
});

// In App Router Route Handler (/api/auth/login):
export async function GET() {
  const { url, state, codeVerifier } = await identity.createAuthorizationUrl({
    redirectUri: '${application.redirectUris[0] || 'http://localhost:3000/api/auth/callback'}',
  });
  return Response.redirect(url);
}`;
    }
    if (framework === 'express') {
      return `import express from 'express';
import { IdentityHub } from '@identityhub/node';

const app = express();
const identity = new IdentityHub({
  secretKey: process.env.IAM_SECRET_KEY!,
  identityUrl: process.env.IAM_IDENTITY_URL!,
});

app.get('/api/auth/login', async (req, res) => {
  const auth = await identity.createAuthorizationUrl({
    redirectUri: '${application.redirectUris[0] || 'http://localhost:4000/api/auth/callback'}',
  });
  res.cookie('ih_pkce', JSON.stringify(auth), { httpOnly: true, sameSite: 'lax' });
  res.redirect(auth.url);
});

app.get('/protected', identity.requireAuth(), (req, res) => {
  res.json({ user: (req as any).identityUser });
});`;
    }
    return `import { IdentityHub } from '@identityhub/node';

const identity = new IdentityHub({
  secretKey: process.env.IAM_SECRET_KEY!,
  identityUrl: process.env.IAM_IDENTITY_URL!,
});

const auth = await identity.createAuthorizationUrl({
  redirectUri: '${application.redirectUris[0] || 'http://localhost:4000/api/auth/callback'}',
});`;
  })();

  const protectSnippet = selectedFw.isPublicClient
    ? `import { useAuth, useUser } from '@identityhub/react';

export function ProfilePanel() {
  const { isLoaded, isSignedIn, hasPermission } = useAuth();
  const { user } = useUser();
  if (!isLoaded || !isSignedIn) return null;
  return <div>Signed in as {user?.email}</div>;
}`
    : `// Exchange callback code + validate RS256 ID token & service permission
const session = await identity.handleCallback({
  code: req.query.code as string,
  codeVerifier: pkce.codeVerifier,
  redirectUri: '${application.redirectUris[0] || 'http://localhost:3000/api/auth/callback'}',
  expectedState: pkce.state,
});
const activeUser = await identity.verifyToken(session.accessToken);`;

  const waitingForUsers = application.stats.totalUsers === 0;

  return (
    <div className="space-y-8">
      {/* One-time initial secret banner after onboarding creation */}
      {flashSecret && (
        <div className="bg-white border border-[#6C47FF]/30 rounded-[14px] p-5 shadow-xs space-y-3">
          <div className="flex items-start justify-between gap-4">
            <div className="flex items-center gap-2.5">
              <div className="w-8 h-8 rounded-lg bg-[#6C47FF]/10 text-[#6C47FF] flex items-center justify-center">
                <KeyRound className="w-4 h-4" />
              </div>
              <div>
                <h3 className="text-sm font-semibold text-[#18181B]">
                  Your secret key is ready — copy it now
                </h3>
                <p className="text-xs text-[#71717A]">
                  Raw secrets are displayed once and stored hashed. You can rotate keys anytime in
                  API credentials.
                </p>
              </div>
            </div>
            <button
              type="button"
              onClick={dismissFlash}
              aria-label="Dismiss secret notice"
              className="p-1 text-[#71717A] hover:text-[#18181B]"
            >
              <X className="w-4 h-4" />
            </button>
          </div>
          <div className="flex items-center justify-between gap-3 px-3.5 py-2.5 rounded-lg bg-[#F6F6F6] border border-[#E4E4E7] font-mono text-xs text-[#18181B]">
            <span className="truncate">{flashSecret.iamSecretKey}</span>
            <button
              type="button"
              onClick={() => copyText('flash-secret', flashSecret.iamSecretKey)}
              className="inline-flex items-center gap-1 px-2.5 py-1 rounded-md bg-white border border-[#E4E4E7] text-[11px] font-sans font-medium hover:bg-[#EFEFEF] shrink-0"
            >
              {copiedId === 'flash-secret' ? (
                <>
                  <Check className="w-3 h-3 text-[#16A34A]" />
                  <span>Copied</span>
                </>
              ) : (
                <>
                  <Copy className="w-3 h-3" />
                  <span>Copy key</span>
                </>
              )}
            </button>
          </div>
        </div>
      )}

      {/* Status + Heading matching Screenshot 5 */}
      <div className="space-y-2">
        <div className="inline-flex items-center gap-2 text-xs font-medium text-[#6C47FF]">
          <span
            className={`w-2 h-2 rounded-full ${
              waitingForUsers ? 'bg-[#6C47FF] animate-pulse' : 'bg-[#16A34A]'
            }`}
          />
          <span>
            {waitingForUsers ? 'Waiting for your first user' : `${application.stats.totalUsers} active user(s)`}
          </span>
        </div>
        <h1 className="text-2xl font-semibold tracking-tight text-[#18181B]">
          Add authentication to your app
        </h1>
        <p className="text-sm text-[#71717A]">
          Select a framework and follow the integration guide to connect your application with
          IdentityHub.
        </p>
      </div>

      {/* Framework Selector Cards */}
      <div className="grid grid-cols-2 sm:grid-cols-5 gap-3">
        {FRAMEWORKS.map((fw) => {
          const selected = fw.id === framework;
          return (
            <button
              key={fw.id}
              type="button"
              onClick={() => setFramework(fw.id)}
              className={`p-4 rounded-[12px] border text-center transition-all duration-150 flex flex-col items-center justify-center gap-2.5 ${
                selected
                  ? 'bg-white border-[#6C47FF] ring-1 ring-[#6C47FF]/20 shadow-xs'
                  : 'bg-white border-[#E4E4E7] hover:border-[#D4D4D8]'
              }`}
            >
              <div
                className={`w-8 h-8 rounded-full flex items-center justify-center text-xs font-bold ${
                  selected
                    ? 'bg-[#6C47FF] text-white'
                    : 'bg-[#F6F6F6] text-[#18181B] border border-[#E4E4E7]'
                }`}
              >
                {fw.tag}
              </div>
              <span className="text-xs font-semibold text-[#18181B]">{fw.label}</span>
            </button>
          );
        })}
      </div>

      {/* 7-Step Integration Guide */}
      <div className="bg-white border border-[#E4E4E7] rounded-[14px] p-6 space-y-6 shadow-2xs">
        {/* Step 1 */}
        <div className="space-y-2.5">
          <div className="flex items-center gap-2.5">
            <span className="w-5 h-5 rounded-full bg-[#F6F6F6] border border-[#E4E4E7] text-[11px] font-semibold flex items-center justify-center">
              1
            </span>
            <h2 className="text-sm font-semibold text-[#18181B]">Install dependencies</h2>
          </div>
          <div className="pl-7">
            <div className="flex items-center justify-between gap-3 px-4 py-2.5 rounded-xl bg-[#F6F6F6] border border-[#E4E4E7] font-mono text-xs text-[#18181B]">
              <span className="flex items-center gap-2 truncate">
                <Terminal className="w-3.5 h-3.5 text-[#71717A] shrink-0" />
                <span>{selectedFw.installCmd}</span>
              </span>
              <button
                type="button"
                onClick={() => copyText('step-1', selectedFw.installCmd)}
                className="p-1.5 rounded-md hover:bg-white border border-transparent hover:border-[#E4E4E7]"
                aria-label="Copy install command"
              >
                {copiedId === 'step-1' ? (
                  <Check className="w-3.5 h-3.5 text-[#16A34A]" />
                ) : (
                  <Copy className="w-3.5 h-3.5 text-[#71717A]" />
                )}
              </button>
            </div>
          </div>
        </div>

        {/* Step 2 */}
        <div className="space-y-2.5">
          <div className="flex items-center gap-2.5">
            <span className="w-5 h-5 rounded-full bg-[#F6F6F6] border border-[#E4E4E7] text-[11px] font-semibold flex items-center justify-center">
              2
            </span>
            <h2 className="text-sm font-semibold text-[#18181B]">
              Configure environment variables
            </h2>
          </div>
          <div className="pl-7 space-y-2">
            <p className="text-xs text-[#71717A]">
              Keep <code className="font-mono text-[#18181B]">IAM_SECRET_KEY</code> strictly on the
              server (never in <code className="font-mono">NEXT_PUBLIC_</code> or{' '}
              <code className="font-mono">VITE_</code> variables).
            </p>
            <div className="relative rounded-xl bg-[#F6F6F6] border border-[#E4E4E7] p-4 font-mono text-xs text-[#18181B] overflow-x-auto">
              <button
                type="button"
                onClick={() => copyText('step-2', envSnippet)}
                aria-label="Copy environment variables"
                className="absolute top-3 right-3 p-1.5 rounded-md bg-white border border-[#E4E4E7] hover:bg-[#EFEFEF]"
              >
                {copiedId === 'step-2' ? (
                  <Check className="w-3.5 h-3.5 text-[#16A34A]" />
                ) : (
                  <Copy className="w-3.5 h-3.5 text-[#71717A]" />
                )}
              </button>
              <pre className="pr-10 whitespace-pre-wrap break-all">{envSnippet}</pre>
            </div>
          </div>
        </div>

        {/* Step 3 */}
        <div className="space-y-2">
          <div className="flex items-center gap-2.5">
            <span className="w-5 h-5 rounded-full bg-[#F6F6F6] border border-[#E4E4E7] text-[11px] font-semibold flex items-center justify-center">
              3
            </span>
            <h2 className="text-sm font-semibold text-[#18181B]">Register callback URLs</h2>
          </div>
          <div className="pl-7 flex flex-wrap items-center justify-between gap-2 text-xs text-[#71717A]">
            <span>
              Registered redirect:{' '}
              <code className="font-mono text-[#18181B]">
                {application.redirectUris[0] || 'None registered'}
              </code>
            </span>
            <Link
              href={`/apps/${application.id}/redirects`}
              className="text-[#6C47FF] hover:underline font-medium"
            >
              Manage redirect URLs
            </Link>
          </div>
        </div>

        {/* Step 4 & 5 */}
        <div className="space-y-2.5">
          <div className="flex items-center gap-2.5">
            <span className="w-5 h-5 rounded-full bg-[#F6F6F6] border border-[#E4E4E7] text-[11px] font-semibold flex items-center justify-center">
              4
            </span>
            <h2 className="text-sm font-semibold text-[#18181B]">
              Initialize IdentityHub &amp; add sign-in functionality
            </h2>
          </div>
          <div className="pl-7">
            <div className="relative rounded-xl bg-[#F6F6F6] border border-[#E4E4E7] p-4 font-mono text-xs text-[#18181B] overflow-x-auto">
              <button
                type="button"
                onClick={() => copyText('step-4', initSnippet)}
                aria-label="Copy initialization code"
                className="absolute top-3 right-3 p-1.5 rounded-md bg-white border border-[#E4E4E7] hover:bg-[#EFEFEF]"
              >
                {copiedId === 'step-4' ? (
                  <Check className="w-3.5 h-3.5 text-[#16A34A]" />
                ) : (
                  <Copy className="w-3.5 h-3.5 text-[#71717A]" />
                )}
              </button>
              <pre className="pr-10">{initSnippet}</pre>
            </div>
          </div>
        </div>

        {/* Step 6 */}
        <div className="space-y-2.5">
          <div className="flex items-center gap-2.5">
            <span className="w-5 h-5 rounded-full bg-[#F6F6F6] border border-[#E4E4E7] text-[11px] font-semibold flex items-center justify-center">
              6
            </span>
            <h2 className="text-sm font-semibold text-[#18181B]">Protect application routes</h2>
          </div>
          <div className="pl-7">
            <div className="relative rounded-xl bg-[#F6F6F6] border border-[#E4E4E7] p-4 font-mono text-xs text-[#18181B] overflow-x-auto">
              <button
                type="button"
                onClick={() => copyText('step-6', protectSnippet)}
                aria-label="Copy protection code"
                className="absolute top-3 right-3 p-1.5 rounded-md bg-white border border-[#E4E4E7] hover:bg-[#EFEFEF]"
              >
                {copiedId === 'step-6' ? (
                  <Check className="w-3.5 h-3.5 text-[#16A34A]" />
                ) : (
                  <Copy className="w-3.5 h-3.5 text-[#71717A]" />
                )}
              </button>
              <pre className="pr-10">{protectSnippet}</pre>
            </div>
          </div>
        </div>

        {/* Step 7 */}
        <div className="space-y-2">
          <div className="flex items-center gap-2.5">
            <span className="w-5 h-5 rounded-full bg-[#F6F6F6] border border-[#E4E4E7] text-[11px] font-semibold flex items-center justify-center">
              7
            </span>
            <h2 className="text-sm font-semibold text-[#18181B]">Test authentication</h2>
          </div>
          <div className="pl-7 flex flex-wrap items-center gap-3 text-xs text-[#71717A]">
            <Link
              href={`/apps/${application.id}/customization`}
              className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg border border-[#E4E4E7] bg-white hover:bg-[#EFEFEF] text-[#18181B] font-medium"
            >
              <span>Customize login appearance</span>
            </Link>
            <Link
              href={`/apps/${application.id}/credentials`}
              className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg border border-[#E4E4E7] bg-white hover:bg-[#EFEFEF] text-[#18181B] font-medium"
            >
              <span>Manage API credentials</span>
            </Link>
            <a
              href={`http://localhost:3001/sso/login?${
                application.organizationSlug
                  ? `org=${encodeURIComponent(application.organizationSlug)}&`
                  : ''
              }client_id=${encodeURIComponent(application.primaryClientId || '')}`}
              target="_blank"
              rel="noreferrer"
              className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg bg-[#6C47FF] hover:bg-[#5935E8] text-white font-semibold"
            >
              <span>Open Hosted Sign-In</span>
              <ExternalLink className="w-3 h-3" />
            </a>
          </div>
        </div>
      </div>

      {/* Real Application Statistics & Recent Activity */}
      <div className="space-y-4">
        <h2 className="text-sm font-semibold text-[#18181B]">Application activity</h2>
        <div className="grid grid-cols-2 sm:grid-cols-5 gap-3">
          {[
            { label: 'Total users', value: application.stats.totalUsers, icon: Users },
            { label: 'Active users', value: application.stats.activeUsers, icon: CheckCircle2 },
            { label: 'Successful logins', value: application.stats.successfulLogins, icon: ShieldCheck },
            { label: 'Failed logins', value: application.stats.failedLogins, icon: Activity },
            { label: 'Active sessions', value: application.stats.activeSessions, icon: Activity },
          ].map((stat) => (
            <div
              key={stat.label}
              className="bg-white border border-[#E4E4E7] rounded-[12px] p-4 space-y-1"
            >
              <p className="text-[11px] font-medium text-[#71717A]">{stat.label}</p>
              <p className="text-xl font-semibold text-[#18181B]">{stat.value}</p>
            </div>
          ))}
        </div>

        <div className="bg-white border border-[#E4E4E7] rounded-[14px] overflow-hidden">
          <div className="px-5 py-3.5 border-b border-[#E4E4E7] flex items-center justify-between">
            <span className="text-xs font-semibold text-[#18181B]">Recent authentication activity</span>
            <Link
              href={`/apps/${application.id}/logs`}
              className="text-xs font-medium text-[#6C47FF] hover:underline"
            >
              View all logs
            </Link>
          </div>
          {application.recentActivity.length === 0 ? (
            <div className="p-8 text-center text-xs text-[#71717A]">
              Waiting for your first user authentication event.
            </div>
          ) : (
            <div className="divide-y divide-[#E4E4E7]">
              {application.recentActivity.slice(0, 6).map((evt) => (
                <div
                  key={evt.id}
                  className="px-5 py-3 flex items-center justify-between gap-4 text-xs"
                >
                  <div className="flex items-center gap-3 min-w-0">
                    <span
                      className={`px-2 py-0.5 rounded-md text-[10px] font-semibold border ${
                        evt.status === 'SUCCESS'
                          ? 'bg-emerald-50 text-[#16A34A] border-emerald-200'
                          : 'bg-red-50 text-[#DC2626] border-red-200'
                      }`}
                    >
                      {evt.status}
                    </span>
                    <span className="font-mono font-medium text-[#18181B] truncate">
                      {evt.action}
                    </span>
                  </div>
                  <span className="text-[#71717A] shrink-0">
                    {new Date(evt.timestamp).toLocaleString()}
                  </span>
                </div>
              ))}
            </div>
          )}
        </div>
      </div>
    </div>
  );
}
