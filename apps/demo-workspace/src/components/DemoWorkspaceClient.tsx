'use client';

import { useState } from 'react';
import { useRouter } from 'next/navigation';
import {
  AlertTriangle,
  ArrowRight,
  Building2,
  CheckCircle2,
  ExternalLink,
  GitBranch,
  KeyRound,
  Landmark,
  LogOut,
  RefreshCw,
  ShieldAlert,
  ShieldCheck,
  Terminal,
  Users,
  X,
} from 'lucide-react';
import { DEMO_CLIENTS, type DemoClientConfig } from '@/lib/clients';
import type { DemoAppSession } from '@/lib/demoSessions';

interface DemoWorkspaceClientProps {
  initialSessions: Record<string, DemoAppSession>;
  initialActiveClientId: string;
  initialError?: string;
  webPortalUrl: string;
  identityServerUrl: string;
}

const CLIENT_ICONS: Record<string, React.ComponentType<{ className?: string }>> = {
  'org-a-finance': Landmark,
  'org-a-hr': Users,
  'github-demo': GitBranch,
  'vercel-demo': Terminal,
};

export function DemoWorkspaceClient({
  initialSessions,
  initialActiveClientId,
  initialError,
  webPortalUrl,
  identityServerUrl,
}: DemoWorkspaceClientProps) {
  const router = useRouter();
  const [sessions, setSessions] = useState<Record<string, DemoAppSession>>(initialSessions);
  const [activeClientId, setActiveClientId] = useState<string>(initialActiveClientId);
  const [errorBanner, setErrorBanner] = useState<string | null>(initialError || null);
  const [busyClientId, setBusyClientId] = useState<string | null>(null);

  const type1Clients = DEMO_CLIENTS.filter((c) => c.type === 'type1');
  const type2Clients = DEMO_CLIENTS.filter((c) => c.type === 'type2');

  const activeClient =
    DEMO_CLIENTS.find((c) => c.clientId === activeClientId) || DEMO_CLIENTS[0];
  const activeSession = sessions[activeClient.clientId] || null;

  const startPkceLogin = (clientId: string, forcePrompt = false) => {
    setBusyClientId(clientId);
    const params = new URLSearchParams({ client_id: clientId });
    if (forcePrompt) {
      params.set('prompt', 'login');
    }
    window.location.href = `/api/auth/login?${params.toString()}`;
  };

  const handleLocalLogout = async (clientId?: string) => {
    await fetch('/api/auth/logout', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify(clientId ? { clientId } : {}),
    });

    if (clientId) {
      setSessions((prev) => {
        const next = { ...prev };
        delete next[clientId];
        return next;
      });
    } else {
      setSessions({});
    }
    router.refresh();
  };

  const renderClientCard = (client: DemoClientConfig) => {
    const Icon = CLIENT_ICONS[client.clientId] || Building2;
    const session = sessions[client.clientId];
    const isSelected = activeClient.clientId === client.clientId;
    const allowedServices = session?.claims.allowed_services || [];
    const hasServiceAccess =
      !client.requiredService || allowedServices.includes(client.requiredService);

    return (
      <div
        key={client.clientId}
        onClick={() => setActiveClientId(client.clientId)}
        className={`group cursor-pointer rounded-xl border bg-white p-5 transition-all ${
          isSelected
            ? 'border-slate-900 shadow-sm ring-1 ring-slate-900/5'
            : 'border-slate-200/80 hover:border-slate-300'
        }`}
      >
        <div className="flex items-start justify-between gap-3">
          <div className="flex items-center gap-3">
            <div
              className="flex h-10 w-10 items-center justify-center rounded-lg text-white shadow-sm"
              style={{ backgroundColor: client.accentColor }}
            >
              <Icon className="h-5 w-5" />
            </div>
            <div>
              <div className="flex items-center gap-2">
                <h3 className="text-sm font-semibold text-slate-900">{client.name}</h3>
                {session ? (
                  <span
                    className={`inline-flex items-center gap-1 rounded-full px-2 py-0.5 text-[11px] font-medium ${
                      hasServiceAccess
                        ? 'bg-emerald-50 text-emerald-700 ring-1 ring-emerald-600/20'
                        : 'bg-amber-50 text-amber-700 ring-1 ring-amber-600/20'
                    }`}
                  >
                    <span
                      className={`h-1.5 w-1.5 rounded-full ${
                        hasServiceAccess ? 'bg-emerald-500' : 'bg-amber-500'
                      }`}
                    />
                    {hasServiceAccess ? 'Signed in' : 'Restricted'}
                  </span>
                ) : (
                  <span className="inline-flex items-center rounded-full bg-slate-100 px-2 py-0.5 text-[11px] font-medium text-slate-600">
                    Signed out
                  </span>
                )}
              </div>
              <p className="text-xs text-slate-500">{client.badge}</p>
            </div>
          </div>
        </div>

        <p className="mt-3 text-xs leading-relaxed text-slate-600">{client.description}</p>

        {session ? (
          <div className="mt-4 rounded-lg border border-slate-100 bg-slate-50/80 px-3 py-2 text-xs text-slate-600">
            <div className="flex items-center justify-between gap-2">
              <span className="truncate font-medium text-slate-800">
                {session.claims.name || session.claims.email}
              </span>
              <span className="font-mono text-[11px] text-slate-500">
                {session.claims.org_role || session.claims.role || 'USER'}
              </span>
            </div>
            <div className="mt-1 truncate text-[11px] text-slate-500">
              {session.claims.email}
              {session.claims.department ? ` · ${session.claims.department}` : ''}
            </div>
          </div>
        ) : null}

        <div
          className="mt-4 flex flex-wrap items-center gap-2"
          onClick={(e) => e.stopPropagation()}
        >
          {client.type === 'type1' ? (
            <>
              <button
                type="button"
                disabled={busyClientId === client.clientId}
                onClick={() => startPkceLogin(client.clientId)}
                className="inline-flex flex-1 items-center justify-center gap-1.5 rounded-lg px-3 py-2 text-xs font-medium text-white shadow-sm transition hover:opacity-95 disabled:opacity-60"
                style={{ backgroundColor: client.accentColor }}
              >
                {busyClientId === client.clientId ? (
                  <RefreshCw className="h-3.5 w-3.5 animate-spin" />
                ) : (
                  <ArrowRight className="h-3.5 w-3.5" />
                )}
                {session
                  ? `Re-verify ${client.shortName} SSO`
                  : sessions[
                      client.clientId === 'org-a-finance' ? 'org-a-hr' : 'org-a-finance'
                    ]
                  ? `Switch to ${client.name}`
                  : `Sign in to ${client.shortName}`}
              </button>
              {session ? (
                <button
                  type="button"
                  onClick={() => void handleLocalLogout(client.clientId)}
                  className="inline-flex items-center gap-1 rounded-lg border border-slate-200 bg-white px-2.5 py-2 text-xs font-medium text-slate-600 transition hover:bg-slate-50"
                  title="Clear local client session cookie only"
                >
                  <LogOut className="h-3.5 w-3.5" />
                  Clear
                </button>
              ) : null}
            </>
          ) : (
            <>
              <button
                type="button"
                disabled={busyClientId === client.clientId}
                onClick={() => startPkceLogin(client.clientId)}
                className="inline-flex flex-1 items-center justify-center gap-1.5 rounded-lg bg-slate-900 px-3 py-2 text-xs font-medium text-white shadow-sm transition hover:bg-slate-800 disabled:opacity-60"
              >
                {busyClientId === client.clientId ? (
                  <RefreshCw className="h-3.5 w-3.5 animate-spin" />
                ) : (
                  <KeyRound className="h-3.5 w-3.5" />
                )}
                {session ? 'Re-authorize IdentityHub SSO' : 'Continue with IdentityHub SSO'}
              </button>
              {session ? (
                <button
                  type="button"
                  onClick={() => void handleLocalLogout(client.clientId)}
                  className="inline-flex items-center gap-1 rounded-lg border border-slate-200 bg-white px-2.5 py-2 text-xs font-medium text-slate-600 transition hover:bg-slate-50"
                >
                  <LogOut className="h-3.5 w-3.5" />
                  Sign out
                </button>
              ) : null}
            </>
          )}
        </div>
      </div>
    );
  };

  const renderActiveInspector = () => {
    const allowedServices = activeSession?.claims.allowed_services || [];
    const requiredService = activeClient.requiredService;
    const isAllowed = !requiredService || allowedServices.includes(requiredService);

    return (
      <div className="rounded-xl border border-slate-200/80 bg-white p-6 shadow-sm">
        <div className="flex flex-wrap items-center justify-between gap-4 border-b border-slate-100 pb-4">
          <div>
            <div className="flex items-center gap-2">
              <span className="text-xs font-semibold uppercase tracking-wider text-slate-400">
                Active Client Inspector
              </span>
              <span className="rounded-md bg-slate-100 px-2 py-0.5 font-mono text-[11px] text-slate-700">
                {activeClient.clientId}
              </span>
            </div>
            <h2 className="mt-1 text-lg font-semibold text-slate-900">{activeClient.name}</h2>
          </div>

          <div className="flex items-center gap-2">
            {activeClient.type === 'type1' ? (
              <button
                type="button"
                onClick={() =>
                  startPkceLogin(
                    activeClient.clientId === 'org-a-finance' ? 'org-a-hr' : 'org-a-finance'
                  )
                }
                className="inline-flex items-center gap-1.5 rounded-lg border border-blue-200 bg-blue-50 px-3 py-1.5 text-xs font-medium text-blue-700 transition hover:bg-blue-100"
              >
                <ArrowRight className="h-3.5 w-3.5" />
                Switch to{' '}
                {activeClient.clientId === 'org-a-finance'
                  ? 'Org A HR Portal'
                  : 'Org A Finance Portal'}
              </button>
            ) : (
              <a
                href={`${webPortalUrl}/account/apps`}
                target="_blank"
                rel="noreferrer"
                className="inline-flex items-center gap-1.5 rounded-lg border border-slate-200 bg-white px-3 py-1.5 text-xs font-medium text-slate-700 transition hover:bg-slate-50"
              >
                Manage in Connected Apps
                <ExternalLink className="h-3.5 w-3.5" />
              </a>
            )}
          </div>
        </div>

        {!activeSession ? (
          <div className="py-10 text-center">
            <div className="mx-auto flex h-12 w-12 items-center justify-center rounded-full bg-slate-100 text-slate-500">
              <KeyRound className="h-5 w-5" />
            </div>
            <h3 className="mt-3 text-sm font-medium text-slate-900">
              No active PKCE session for {activeClient.name}
            </h3>
            <p className="mx-auto mt-1 max-w-md text-xs text-slate-500">
              Launch OAuth 2.0 Authorization Code + PKCE (S256) against{' '}
              <code className="rounded bg-slate-100 px-1 py-0.5 font-mono text-[11px]">
                {identityServerUrl}/oauth/authorize
              </code>{' '}
              to inspect decoded <code className="font-mono">id_token</code> claims and access
              enforcement.
            </p>
            <div className="mt-4 flex justify-center gap-2">
              <button
                type="button"
                onClick={() => startPkceLogin(activeClient.clientId)}
                className="inline-flex items-center gap-1.5 rounded-lg px-4 py-2 text-xs font-medium text-white shadow-sm transition hover:opacity-95"
                style={{ backgroundColor: activeClient.accentColor }}
              >
                <ArrowRight className="h-3.5 w-3.5" />
                Launch {activeClient.shortName} PKCE Login
              </button>
              <button
                type="button"
                onClick={() => startPkceLogin(activeClient.clientId, true)}
                className="inline-flex items-center gap-1.5 rounded-lg border border-slate-200 bg-white px-3 py-2 text-xs font-medium text-slate-700 transition hover:bg-slate-50"
              >
                Switch IdentityHub Account
              </button>
            </div>
          </div>
        ) : (
          <div className="mt-5 space-y-5">
            {requiredService ? (
              <div
                className={`flex items-start gap-3 rounded-xl border p-4 ${
                  isAllowed
                    ? 'border-emerald-200 bg-emerald-50/70 text-emerald-900'
                    : 'border-amber-300 bg-amber-50/80 text-amber-950'
                }`}
              >
                {isAllowed ? (
                  <ShieldCheck className="mt-0.5 h-5 w-5 shrink-0 text-emerald-600" />
                ) : (
                  <ShieldAlert className="mt-0.5 h-5 w-5 shrink-0 text-amber-600" />
                )}
                <div className="text-xs">
                  <div className="font-semibold">
                    {isAllowed
                      ? `Access Granted — "${requiredService}" service authorized`
                      : `Restricted Department — "${requiredService}" permission missing`}
                  </div>
                  <p className="mt-1 opacity-90">
                    {isAllowed
                      ? `Auto-SSO succeeded via IdentityHub and the decoded id_token confirms "${requiredService}" is included in allowed_services.`
                      : `Silent SSO identified your Org A membership, so authentication succeeded without prompting, but your account only holds [${
                          allowedServices.join(', ') || 'none'
                        }] and is blocked from the "${requiredService}" module.`}
                  </p>
                </div>
              </div>
            ) : (
              <div className="flex items-start gap-3 rounded-xl border border-slate-200 bg-slate-50 p-4 text-xs text-slate-700">
                <CheckCircle2 className="mt-0.5 h-5 w-5 shrink-0 text-emerald-600" />
                <div>
                  <div className="font-semibold text-slate-900">
                    Connected via &ldquo;Sign in with IdentityHub&rdquo;
                  </div>
                  <p className="mt-1">
                    Consent was approved on{' '}
                    <code className="font-mono text-[11px]">{webPortalUrl}/sso/consent</code>. Open{' '}
                    <a
                      href={`${webPortalUrl}/account/apps`}
                      target="_blank"
                      rel="noreferrer"
                      className="font-medium text-blue-600 underline"
                    >
                      Connected Apps
                    </a>{' '}
                    to inspect live audit logs or test instant consent/token revocation.
                  </p>
                </div>
              </div>
            )}

            <div className="grid gap-3 sm:grid-cols-3">
              <div className="rounded-lg border border-slate-200/80 bg-slate-50/50 p-3">
                <div className="text-[11px] font-medium text-slate-500">Organization Role</div>
                <div className="mt-1 font-mono text-sm font-semibold text-slate-900">
                  {activeSession.claims.org_role || activeSession.claims.role || 'MEMBER'}
                </div>
                <div className="mt-0.5 text-[11px] text-slate-500">
                  org_slug: {activeSession.claims.org_slug || 'none'}
                </div>
              </div>

              <div className="rounded-lg border border-slate-200/80 bg-slate-50/50 p-3">
                <div className="text-[11px] font-medium text-slate-500">Department</div>
                <div className="mt-1 text-sm font-semibold text-slate-900">
                  {activeSession.claims.department || 'Unassigned'}
                </div>
                <div className="mt-0.5 text-[11px] text-slate-500">
                  Granted: {activeSession.scope}
                </div>
              </div>

              <div className="rounded-lg border border-slate-200/80 bg-slate-50/50 p-3">
                <div className="text-[11px] font-medium text-slate-500">allowed_services</div>
                <div className="mt-1.5 flex flex-wrap gap-1.5">
                  {allowedServices.length > 0 ? (
                    allowedServices.map((svc) => (
                      <span
                        key={svc}
                        className={`rounded-md px-2 py-0.5 font-mono text-[11px] font-medium ${
                          svc === requiredService
                            ? 'bg-emerald-100 text-emerald-800'
                            : 'bg-slate-200/80 text-slate-700'
                        }`}
                      >
                        {svc}
                      </span>
                    ))
                  ) : (
                    <span className="text-xs text-slate-400">[] (external scope only)</span>
                  )}
                </div>
              </div>
            </div>

            <div>
              <div className="mb-2 flex items-center justify-between">
                <span className="text-xs font-medium text-slate-700">
                  Decoded OIDC id_token Claims
                </span>
                <span className="text-[11px] text-slate-400">
                  Authenticated {new Date(activeSession.loggedInAt).toLocaleTimeString()}
                </span>
              </div>
              <pre className="max-h-64 overflow-auto rounded-lg border border-slate-200 bg-slate-950 p-4 font-mono text-xs leading-relaxed text-slate-100">
                {JSON.stringify(activeSession.claims, null, 2)}
              </pre>
            </div>
          </div>
        )}
      </div>
    );
  };

  return (
    <div className="min-h-screen bg-slate-50">
      <header className="sticky top-0 z-10 border-b border-slate-200/80 bg-white/90 backdrop-blur">
        <div className="mx-auto flex max-w-6xl flex-wrap items-center justify-between gap-4 px-6 py-4">
          <div className="flex items-center gap-3">
            <div className="flex h-9 w-9 items-center justify-center rounded-lg bg-slate-900 text-white">
              <Building2 className="h-4 w-4" />
            </div>
            <div>
              <div className="flex items-center gap-2">
                <h1 className="text-sm font-semibold text-slate-900">
                  IdentityHub Demo Workspace
                </h1>
                <span className="rounded-full bg-blue-50 px-2 py-0.5 text-[11px] font-medium text-blue-700 ring-1 ring-blue-600/20">
                  Port 3001 · OAuth 2.0 + PKCE
                </span>
              </div>
              <p className="text-xs text-slate-500">
                Live testbed for Org A White-Label Auto-SSO and Third-Party Consent flows
              </p>
            </div>
          </div>

          <div className="flex flex-wrap items-center gap-2">
            {Object.keys(sessions).length > 0 ? (
              <button
                type="button"
                onClick={() => void handleLocalLogout()}
                className="inline-flex items-center gap-1.5 rounded-lg border border-slate-200 bg-white px-3 py-1.5 text-xs font-medium text-slate-600 transition hover:bg-slate-50"
              >
                <LogOut className="h-3.5 w-3.5" />
                Clear Local Client Cookies
              </button>
            ) : null}
            <a
              href={`${webPortalUrl}/account`}
              target="_blank"
              rel="noreferrer"
              className="inline-flex items-center gap-1.5 rounded-lg bg-slate-900 px-3 py-1.5 text-xs font-medium text-white shadow-sm transition hover:bg-slate-800"
            >
              Open IdentityHub Portal
              <ExternalLink className="h-3.5 w-3.5" />
            </a>
          </div>
        </div>
      </header>

      <main className="mx-auto max-w-6xl space-y-8 px-6 py-8">
        {errorBanner ? (
          <div className="flex items-start justify-between gap-3 rounded-xl border border-red-200 bg-red-50 p-4 text-xs text-red-800">
            <div className="flex items-start gap-2.5">
              <AlertTriangle className="mt-0.5 h-4 w-4 shrink-0 text-red-600" />
              <div>
                <div className="font-semibold">OAuth Flow Returned an Error</div>
                <p className="mt-0.5">{errorBanner}</p>
              </div>
            </div>
            <button
              type="button"
              onClick={() => setErrorBanner(null)}
              className="rounded p-1 text-red-500 hover:bg-red-100"
              aria-label="Dismiss error"
            >
              <X className="h-4 w-4" />
            </button>
          </div>
        ) : null}

        <div className="rounded-xl border border-slate-200/80 bg-white p-4 text-xs text-slate-600">
          <div className="flex flex-wrap items-center justify-between gap-2">
            <div>
              <span className="font-semibold text-slate-900">Seeded Org A Test Accounts:</span>{' '}
              <code className="rounded bg-slate-100 px-1.5 py-0.5 font-mono text-slate-800">
                finance@orga.example.com
              </code>{' '}
              (finance only),{' '}
              <code className="rounded bg-slate-100 px-1.5 py-0.5 font-mono text-slate-800">
                hr@orga.example.com
              </code>{' '}
              (hr only), password{' '}
              <code className="rounded bg-slate-100 px-1.5 py-0.5 font-mono text-slate-800">
                OrgMember123!
              </code>{' '}
              · or{' '}
              <code className="rounded bg-slate-100 px-1.5 py-0.5 font-mono text-slate-800">
                admin@example.com
              </code>{' '}
              (all Org A services).
            </div>
            <a
              href={`${webPortalUrl}/org`}
              target="_blank"
              rel="noreferrer"
              className="font-medium text-blue-600 hover:underline"
            >
              Customize Org A White-Label Theme →
            </a>
          </div>
        </div>

        <section className="space-y-3">
          <div className="flex items-center justify-between">
            <div>
              <h2 className="text-base font-semibold text-slate-900">
                1. Org A Internal Suite (Type 1 White-Label Auto-SSO)
              </h2>
              <p className="text-xs text-slate-500">
                Both apps belong to Org A (`isFirstParty: true`), display Org A&apos;s theme at{' '}
                <code className="font-mono">/sso/login</code>, and switch silently once signed in.
              </p>
            </div>
          </div>
          <div className="grid gap-4 md:grid-cols-2">
            {type1Clients.map(renderClientCard)}
          </div>
        </section>

        <section className="space-y-3">
          <div>
            <h2 className="text-base font-semibold text-slate-900">
              2. External Third-Party Apps (Type 2 &ldquo;Sign in with IdentityHub&rdquo;)
            </h2>
            <p className="text-xs text-slate-500">
              Public external clients (`isFirstParty: false`) require explicit{' '}
              <code className="font-mono">/sso/consent</code> approval and appear in{' '}
              <a
                href={`${webPortalUrl}/account/apps`}
                target="_blank"
                rel="noreferrer"
                className="text-blue-600 hover:underline"
              >
                Connected Apps
              </a>{' '}
              with audit logs and revocation.
            </p>
          </div>
          <div className="grid gap-4 md:grid-cols-2">
            {type2Clients.map(renderClientCard)}
          </div>
        </section>

        <section>{renderActiveInspector()}</section>
      </main>
    </div>
  );
}
