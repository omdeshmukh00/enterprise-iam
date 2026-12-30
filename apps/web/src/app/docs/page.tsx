import React from 'react';
import Link from 'next/link';
import { ArrowLeft, Code2, KeyRound, Layers, ShieldCheck } from 'lucide-react';
import { IdentityHubWordmark } from '@identityhub/ui';

export default function DocsOverviewPage() {
  return (
    <div className="min-h-screen bg-[#F6F6F6] text-[#18181B]">
      <header className="border-b border-[#E4E4E7] bg-white">
        <div className="max-w-5xl mx-auto px-6 h-14 flex items-center justify-between">
          <Link href="/" className="flex items-center gap-2.5 text-sm font-semibold">
            <IdentityHubWordmark className="h-9 w-auto" />
            <span className="px-2 py-0.5 rounded bg-[#F6F6F6] border border-[#E4E4E7] text-[11px] font-medium text-[#71717A]">
              Docs
            </span>
          </Link>
          <Link
            href="/"
            className="inline-flex items-center gap-1.5 text-xs font-medium text-[#71717A] hover:text-[#18181B]"
          >
            <ArrowLeft className="w-3.5 h-3.5" />
            <span>Home</span>
          </Link>
        </div>
      </header>

      <main className="max-w-5xl mx-auto px-6 py-12 space-y-10">
        <div className="space-y-2 max-w-2xl">
          <h1 className="text-3xl font-semibold tracking-tight">Developer Documentation</h1>
          <p className="text-sm text-[#71717A] leading-relaxed">
            Integrate enterprise Single Sign-On, PKCE OAuth 2.0, multi-tenant service
            authorization, and authenticator MFA in minutes using two environment variables.
          </p>
        </div>

        <section className="bg-white border border-[#E4E4E7] rounded-[14px] p-6 space-y-4">
          <div className="flex items-center gap-2 text-sm font-semibold">
            <KeyRound className="w-4 h-4 text-[#6C47FF]" />
            <span>1. Two-Variable Integration</span>
          </div>
          <pre className="p-4 rounded-xl bg-[#F6F6F6] border border-[#E4E4E7] font-mono text-xs overflow-x-auto">
{`IAM_SECRET_KEY=ih_sk_test_<your_service_secret>
IAM_IDENTITY_URL=http://localhost:5000/oauth/authorize?appname=TESTING-P1-MAIN`}
          </pre>
          <p className="text-xs text-[#71717A]">
            <code className="font-mono text-[#18181B]">appname</code> is a client alias resolved
            server-side alongside exact redirect URIs, PKCE (<code className="font-mono">S256</code>
            ), and department service access policies.
          </p>
        </section>

        <section className="grid grid-cols-1 md:grid-cols-2 gap-5">
          <div className="bg-white border border-[#E4E4E7] rounded-[14px] p-6 space-y-3">
            <div className="flex items-center gap-2 text-sm font-semibold">
              <Code2 className="w-4 h-4 text-[#6C47FF]" />
              <span>@identityhub/node SDK</span>
            </div>
            <pre className="p-3.5 rounded-xl bg-[#F6F6F6] border border-[#E4E4E7] font-mono text-[11px] overflow-x-auto">
{`import { IdentityHub } from '@identityhub/node';

const identity = new IdentityHub({
  secretKey: process.env.IAM_SECRET_KEY!,
  identityUrl: process.env.IAM_IDENTITY_URL!,
});

const auth = await identity.createAuthorizationUrl({
  redirectUri: 'http://localhost:5173/api/auth/callback',
});`}
            </pre>
          </div>

          <div className="bg-white border border-[#E4E4E7] rounded-[14px] p-6 space-y-3">
            <div className="flex items-center gap-2 text-sm font-semibold">
              <Layers className="w-4 h-4 text-[#6C47FF]" />
              <span>@identityhub/react SDK</span>
            </div>
            <pre className="p-3.5 rounded-xl bg-[#F6F6F6] border border-[#E4E4E7] font-mono text-[11px] overflow-x-auto">
{`import {
  IdentityHubProvider,
  SignInButton,
  UserButton,
  SignedIn,
  SignedOut,
} from '@identityhub/react';

export function Navbar() {
  return (
    <IdentityHubProvider>
      <SignedOut><SignInButton /></SignedOut>
      <SignedIn><UserButton /></SignedIn>
    </IdentityHubProvider>
  );
}`}
            </pre>
          </div>
        </section>

        <section className="bg-white border border-[#E4E4E7] rounded-[14px] p-6 space-y-3">
          <div className="flex items-center gap-2 text-sm font-semibold">
            <ShieldCheck className="w-4 h-4 text-[#6C47FF]" />
            <span>B2B Multi-Service SSO &amp; Session Isolation</span>
          </div>
          <p className="text-xs text-[#71717A] leading-relaxed">
            Each service maintains an isolated local application session while sharing a central
            IdentityHub SSO session cookie (<code className="font-mono">identityhub_sso_session</code>
            ). Signing out of Finance destroys only Finance&apos;s session; global logout revokes the
            central SSO cookie, refresh tokens, and every linked service session.
          </p>
        </section>
      </main>
    </div>
  );
}
