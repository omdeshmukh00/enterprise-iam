'use client';

import React, { Suspense } from 'react';
import Link from 'next/link';
import { useSearchParams } from 'next/navigation';
import { ArrowLeft, ShieldAlert } from 'lucide-react';
import { IdentityHubMark } from '@identityhub/ui';

const DASHBOARD_URL = (process.env.NEXT_PUBLIC_DASHBOARD_URL || 'http://localhost:3002/apps').replace(
  /\/$/,
  ''
);

function isSafeHttpUrl(url: string | null): url is string {
  if (!url) return false;
  try {
    const parsed = new URL(url);
    return parsed.protocol === 'http:' || parsed.protocol === 'https:';
  } catch {
    return false;
  }
}

function AccessDeniedContent() {
  const searchParams = useSearchParams();
  const appName = searchParams.get('app') || 'this application';
  const orgName = searchParams.get('org');
  const scope = searchParams.get('scope') || '';
  const clientId = searchParams.get('client_id') || '';
  const appname = searchParams.get('appname') || '';
  const orgSlug = searchParams.get('org_slug') || '';
  const appUrl = searchParams.get('app_url');
  const returnTo = searchParams.get('return_to');
  const isAppScoped = scope === 'app' || Boolean(clientId || appname);

  const message =
    searchParams.get('message') ||
    `You don't have permission to access ${appName}. Contact your organization administrator to request access.`;

  const switchAccountHref = (() => {
    if (!isAppScoped) return '/login';
    const q = new URLSearchParams();
    if (clientId) q.set('client_id', clientId);
    if (appname) q.set('appname', appname);
    if (orgSlug) q.set('org', orgSlug);
    q.set('switch_account', '1');
    if (isSafeHttpUrl(returnTo)) q.set('return_to', returnTo);
    return `/sso/login?${q.toString()}`;
  })();

  const returnHref = isAppScoped ? (isSafeHttpUrl(appUrl) ? appUrl : null) : DASHBOARD_URL;

  return (
    <div className="min-h-screen application-grid-background flex items-center justify-center p-4">
      <div className="w-full max-w-md bg-white border border-[#E4E4E7] rounded-[14px] shadow-sm overflow-hidden">
        <div className="p-7 text-center space-y-4">
          <div className="w-12 h-12 rounded-2xl bg-red-50 border border-red-200 text-[#DC2626] flex items-center justify-center mx-auto">
            <ShieldAlert className="w-6 h-6" />
          </div>

          <div className="space-y-1.5">
            {orgName && (
              <p className="text-[11px] font-semibold uppercase tracking-wider text-[#6C47FF]">
                {orgName}
              </p>
            )}
            <h1 className="text-lg font-semibold text-[#18181B]">Access Restricted</h1>
            <p className="text-xs text-[#71717A] leading-relaxed">{message}</p>
          </div>

          <div className="pt-2 flex flex-col sm:flex-row gap-2.5 justify-center">
            {returnHref ? (
              <a
                href={returnHref}
                className="inline-flex items-center justify-center gap-1.5 px-4 py-2.5 rounded-lg bg-[#6C47FF] hover:bg-[#5935E8] text-white text-xs font-semibold transition-colors"
              >
                <ArrowLeft className="w-3.5 h-3.5" />
                <span>{isAppScoped ? `Return to ${appName}` : 'Return to Dashboard'}</span>
              </a>
            ) : (
              <button
                type="button"
                onClick={() => window.history.back()}
                className="inline-flex items-center justify-center gap-1.5 px-4 py-2.5 rounded-lg bg-[#6C47FF] hover:bg-[#5935E8] text-white text-xs font-semibold transition-colors"
              >
                <ArrowLeft className="w-3.5 h-3.5" />
                <span>Go back</span>
              </button>
            )}
            <Link
              href={switchAccountHref}
              className="inline-flex items-center justify-center px-4 py-2.5 rounded-lg border border-[#E4E4E7] bg-white hover:bg-[#EFEFEF] text-xs font-medium text-[#18181B]"
            >
              Sign in with another account
            </Link>
          </div>
        </div>

        <div className="px-6 py-3 border-t border-[#E4E4E7] bg-[#F6F6F6]/70 flex items-center justify-center gap-1.5 text-[11px] text-[#71717A]">
          <span>Secured by</span>
          <IdentityHubMark className="w-3.5 h-3.5" />
          <span className="font-semibold text-[#18181B]">IdentityHub</span>
        </div>
      </div>
    </div>
  );
}

export default function AccessDeniedPage() {
  return (
    <Suspense
      fallback={
        <div className="min-h-screen bg-[#F6F6F6] flex items-center justify-center text-xs text-[#71717A]">
          Loading...
        </div>
      }
    >
      <AccessDeniedContent />
    </Suspense>
  );
}
