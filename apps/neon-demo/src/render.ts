import type { OidcClaims } from '@identityhub/shared-types';

export interface NeonServiceConfig {
  port: number;
  clientId: string;
  serviceKey: 'main' | 'hrm' | 'finance';
  title: string;
  subtitle: string;
  accentColor: string;
  sessionCookie: string;
  pkceCookie: string;
  autoSsoOnVisit: boolean;
}

export interface NeonSessionPayload {
  clientId: string;
  claims: OidcClaims;
  scope: string;
  loggedInAt: string;
}

export const NEON_SERVICES: NeonServiceConfig[] = [
  {
    port: 5173,
    clientId: 'neon-main',
    serviceKey: 'main',
    title: 'NEON-ORG Main Dashboard',
    subtitle: 'Central workspace launcher for NEON-ORG employees & third-party SSO tests',
    accentColor: '#06B6D4',
    sessionCookie: 'neon_main_session',
    pkceCookie: 'neon_main_pkce',
    autoSsoOnVisit: false,
  },
  {
    port: 5174,
    clientId: 'neon-hrm',
    serviceKey: 'hrm',
    title: 'NEON-ORG HRM App',
    subtitle: 'People directory, onboarding & payroll administration',
    accentColor: '#0284C7',
    sessionCookie: 'neon_hrm_session',
    pkceCookie: 'neon_hrm_pkce',
    autoSsoOnVisit: true,
  },
  {
    port: 5175,
    clientId: 'neon-finance',
    serviceKey: 'finance',
    title: 'NEON-ORG Finance App',
    subtitle: 'Corporate treasury, ledgers, payouts & vendor approvals',
    accentColor: '#059669',
    sessionCookie: 'neon_finance_session',
    pkceCookie: 'neon_finance_pkce',
    autoSsoOnVisit: true,
  },
];

export const EXTERNAL_DEMO_APPS = [
  {
    clientId: 'github-demo',
    name: 'GitHub',
    description: 'Code repositories & pull requests (requires Consent Screen)',
    scopes: 'openid profile email offline_access',
    accent: '#0F172A',
  },
  {
    clientId: 'eraser-demo',
    name: 'Eraser.io',
    description: 'Architecture diagramming workspace (requires Consent Screen)',
    scopes: 'openid profile email',
    accent: '#4F46E5',
  },
  {
    clientId: 'whisperflow-demo',
    name: 'Whisperflow',
    description: 'Voice-to-text productivity assistant (requires Consent Screen)',
    scopes: 'openid profile email',
    accent: '#7C3AED',
  },
];

function escapeHtml(value: unknown): string {
  return String(value ?? '')
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;')
    .replace(/'/g, '&#39;');
}

export function renderPage(options: {
  service: NeonServiceConfig;
  session: NeonSessionPayload | null;
  externalSessions: Record<string, NeonSessionPayload>;
  error?: string;
  signedOut?: boolean;
  dashboardUrl: string;
  webUrl: string;
  idpPublicUrl: string;
}): string {
  const {
    service,
    session,
    externalSessions,
    error,
    signedOut,
    dashboardUrl,
    webUrl,
    idpPublicUrl,
  } = options;

  const claims = session?.claims ?? null;
  const allowedServices = Array.isArray(claims?.allowed_services) ? claims.allowed_services : [];
  const hasPermission = claims ? allowedServices.includes(service.serviceKey) : false;

  const errorBanner = error
    ? `<div class="mb-6 rounded-xl border border-red-200 bg-red-50 px-4 py-3 text-xs text-red-800">
        <strong>OAuth / Access Notice:</strong> ${escapeHtml(error)}
      </div>`
    : '';

  const header = `
    <header class="sticky top-0 z-20 border-b border-slate-200/80 bg-white/95 backdrop-blur">
      <div class="mx-auto flex max-w-5xl flex-wrap items-center justify-between gap-4 px-6 py-4">
        <div class="flex items-center gap-3">
          <div class="flex h-9 w-9 items-center justify-center rounded-xl text-xs font-bold text-white shadow-sm" style="background-color:${service.accentColor}">
            NEON
          </div>
          <div>
            <div class="flex items-center gap-2">
              <h1 class="text-sm font-semibold text-slate-900">${escapeHtml(service.title)}</h1>
              <span class="rounded-full bg-slate-100 px-2 py-0.5 font-mono text-[11px] text-slate-700 border border-slate-200">Port ${service.port}</span>
            </div>
            <p class="text-xs text-slate-500">${escapeHtml(service.subtitle)}</p>
          </div>
        </div>
        <div class="flex items-center gap-2 text-xs">
          <a href="http://localhost:5173" class="rounded-lg border border-slate-200 bg-white px-3 py-1.5 font-medium text-slate-700 hover:bg-slate-50">Main (:5173)</a>
          <a href="http://localhost:5174/api/auth/login" class="rounded-lg border border-slate-200 bg-white px-3 py-1.5 font-medium text-slate-700 hover:bg-slate-50">HRM (:5174)</a>
          <a href="http://localhost:5175/api/auth/login" class="rounded-lg border border-slate-200 bg-white px-3 py-1.5 font-medium text-slate-700 hover:bg-slate-50">Finance (:5175)</a>
          <a href="${escapeHtml(dashboardUrl)}" target="_blank" rel="noreferrer" class="rounded-lg bg-slate-900 px-3 py-1.5 font-semibold text-white hover:bg-slate-800">Dev Dashboard (:3002)</a>
        </div>
      </div>
    </header>`;

  let mainBody = '';

  if (!session) {
    mainBody = `
      <div class="rounded-2xl border border-slate-200/80 bg-white p-8 shadow-sm text-center space-y-5 max-w-xl mx-auto">
        <div class="mx-auto flex h-12 w-12 items-center justify-center rounded-2xl text-white font-bold text-sm" style="background-color:${service.accentColor}">
          NEON
        </div>
        <div class="space-y-2">
          <h2 class="text-lg font-semibold text-slate-900">${escapeHtml(service.title)}</h2>
          <p class="text-xs text-slate-500 leading-relaxed">
            ${
              signedOut
                ? 'Signed out of this local client session. Re-authenticate cleanly via NEON-ORG white-labeled EnterpriseIAM SSO.'
                : `Sign in via NEON-ORG white-labeled SSO (${escapeHtml(webUrl)}/sso/login?org=neon-org) using OAuth 2.0 + PKCE (S256).`
            }
          </p>
        </div>

        <div class="rounded-xl border border-slate-200/80 bg-slate-50 p-3.5 text-left text-[11px] text-slate-600 space-y-1">
          <div class="font-semibold text-slate-800">Pre-seeded NEON-ORG Accounts:</div>
          <div>• <code class="font-mono">neon.admin@neon.example.com</code> / <code class="font-mono">NeonAdmin123!</code> (main, hrm, finance)</div>
          <div>• <code class="font-mono">hrm@neon.example.com</code> / <code class="font-mono">NeonUser123!</code> (main, hrm only)</div>
          <div>• <code class="font-mono">finance@neon.example.com</code> / <code class="font-mono">NeonUser123!</code> (main, finance only)</div>
        </div>

        <div class="flex flex-wrap items-center justify-center gap-3">
          <a href="/api/auth/login" class="inline-flex items-center justify-center rounded-xl px-5 py-2.5 text-xs font-semibold text-white shadow-sm" style="background-color:${service.accentColor}">
            Sign in with NEON-ORG SSO
          </a>
          <a href="/api/auth/login?prompt=login" class="inline-flex items-center justify-center rounded-xl border border-slate-200 bg-white px-4 py-2.5 text-xs font-semibold text-slate-700 hover:bg-slate-50">
            Switch Account (Prompt Login)
          </a>
        </div>
      </div>`;
  } else if (!hasPermission) {
    const labelMap: Record<string, string> = {
      main: 'Main Dashboard',
      hrm: 'HRM',
      finance: 'Finance',
    };
    const svcLabel = labelMap[service.serviceKey] || service.serviceKey.toUpperCase();
    mainBody = `
      <div class="rounded-2xl border border-red-200 bg-white p-8 shadow-sm max-w-2xl mx-auto space-y-5">
        <div class="flex items-start gap-4">
          <div class="flex h-11 w-11 shrink-0 items-center justify-center rounded-xl bg-red-50 text-red-600 border border-red-200 font-bold text-lg">
            !
          </div>
          <div class="space-y-1.5">
            <span class="inline-block rounded-full bg-red-50 px-2.5 py-0.5 text-[11px] font-semibold text-red-700 border border-red-200">
              Silent Auto-SSO Completed · Service Access Denied
            </span>
            <h2 class="text-lg font-semibold text-slate-900">
              Access Restricted: ${escapeHtml(svcLabel)} permission not granted by NEON-ORG Admin
            </h2>
            <p class="text-xs text-slate-600 leading-relaxed">
              Your central <code class="font-mono">identityhub_sso_session</code> silently authenticated you as
              <strong>${escapeHtml(claims?.email)}</strong> (${escapeHtml(claims?.department || 'Employee')}),
              but your OIDC <code class="font-mono">allowed_services</code> claim is
              <code class="rounded bg-slate-100 px-1.5 py-0.5 font-mono text-slate-800">[${escapeHtml(allowedServices.join(', ') || 'none')}]</code>
              which excludes <code class="font-mono font-semibold">${escapeHtml(service.serviceKey)}</code>.
            </p>
          </div>
        </div>

        <div class="flex flex-wrap items-center gap-2.5 pt-2">
          <a href="http://localhost:5173" class="rounded-xl bg-slate-900 px-4 py-2 text-xs font-semibold text-white hover:bg-slate-800">
            Back to NEON-ORG Main Dashboard (:5173)
          </a>
          <a href="/api/auth/login" class="rounded-xl border border-slate-200 bg-white px-4 py-2 text-xs font-semibold text-slate-700 hover:bg-slate-50">
            Re-verify Permissions via SSO
          </a>
          <a href="${escapeHtml(dashboardUrl)}" target="_blank" rel="noreferrer" class="rounded-xl border border-cyan-200 bg-cyan-50 px-4 py-2 text-xs font-semibold text-cyan-800 hover:bg-cyan-100">
            Grant Access in Dev Dashboard (:3002)
          </a>
        </div>

        <div class="pt-2">
          <div class="mb-1.5 text-[11px] font-semibold uppercase tracking-wider text-slate-400">Decoded OIDC id_token Claims</div>
          <pre class="overflow-auto rounded-xl bg-slate-950 p-4 font-mono text-xs text-slate-100">${escapeHtml(JSON.stringify(claims, null, 2))}</pre>
        </div>
      </div>`;
  } else {
    const quickLaunchSection =
      service.serviceKey === 'main'
        ? `
          <div class="grid grid-cols-1 md:grid-cols-2 gap-4">
            <div class="rounded-2xl border border-slate-200/80 bg-white p-5 shadow-sm flex flex-col justify-between gap-4">
              <div>
                <div class="flex items-center justify-between">
                  <span class="text-sm font-semibold text-slate-900">NEON-ORG HRM App</span>
                  <span class="rounded-full bg-sky-50 px-2 py-0.5 font-mono text-[10px] font-semibold text-sky-700 border border-sky-200">Port 5174 · auto-SSO</span>
                </div>
                <p class="mt-1.5 text-xs text-slate-500">
                  Launches HRM with zero password prompt. Permitted only if <code>hrm</code> is enabled in your NEON-ORG employee matrix.
                </p>
              </div>
              <a href="http://localhost:5174/api/auth/login" class="inline-flex items-center justify-center rounded-xl bg-sky-600 px-4 py-2 text-xs font-semibold text-white hover:bg-sky-700">
                Launch HRM App (:5174) →
              </a>
            </div>

            <div class="rounded-2xl border border-slate-200/80 bg-white p-5 shadow-sm flex flex-col justify-between gap-4">
              <div>
                <div class="flex items-center justify-between">
                  <span class="text-sm font-semibold text-slate-900">NEON-ORG Finance App</span>
                  <span class="rounded-full bg-emerald-50 px-2 py-0.5 font-mono text-[10px] font-semibold text-emerald-700 border border-emerald-200">Port 5175 · auto-SSO</span>
                </div>
                <p class="mt-1.5 text-xs text-slate-500">
                  Launches Finance treasury &amp; payouts silently. Permitted only if <code>finance</code> is enabled for your account.
                </p>
              </div>
              <a href="http://localhost:5175/api/auth/login" class="inline-flex items-center justify-center rounded-xl bg-emerald-600 px-4 py-2 text-xs font-semibold text-white hover:bg-emerald-700">
                Launch Finance App (:5175) →
              </a>
            </div>
          </div>

          <div class="rounded-2xl border border-slate-200/80 bg-white p-6 shadow-sm space-y-4">
            <div class="flex flex-wrap items-center justify-between gap-2">
              <div>
                <h3 class="text-sm font-semibold text-slate-900">External Third-Party Apps (Type 2 &ldquo;Sign in with EnterpriseIAM&rdquo;)</h3>
                <p class="text-xs text-slate-500">Test OAuth consent flows that populate Connected Applications on Port 3002.</p>
              </div>
              <a href="${escapeHtml(dashboardUrl)}/connected" target="_blank" rel="noreferrer" class="text-xs font-semibold text-cyan-700 hover:underline">
                View Connected Applications →
              </a>
            </div>
            <div class="grid grid-cols-1 md:grid-cols-3 gap-3">
              ${EXTERNAL_DEMO_APPS.map((ext) => {
                const extSess = externalSessions[ext.clientId];
                return `
                  <div class="rounded-xl border border-slate-200/80 bg-slate-50/70 p-4 flex flex-col justify-between gap-3">
                    <div>
                      <div class="flex items-center justify-between gap-2">
                        <span class="text-xs font-semibold text-slate-900">${escapeHtml(ext.name)}</span>
                        <span class="rounded-full px-2 py-0.5 text-[10px] font-semibold ${
                          extSess
                            ? 'bg-emerald-50 text-emerald-700 border border-emerald-200'
                            : 'bg-slate-200/80 text-slate-600'
                        }">${extSess ? 'Connected' : 'Not Connected'}</span>
                      </div>
                      <p class="mt-1 text-[11px] text-slate-500">${escapeHtml(ext.description)}</p>
                    </div>
                    <a href="/api/auth/login?client_id=${encodeURIComponent(ext.clientId)}" class="inline-flex items-center justify-center rounded-lg px-3 py-1.5 text-xs font-semibold text-white" style="background-color:${ext.accent}">
                      ${extSess ? 'Re-verify Consent SSO' : 'Sign in with EnterpriseIAM'}
                    </a>
                  </div>`;
              }).join('')}
            </div>
          </div>`
        : service.serviceKey === 'hrm'
        ? `
          <div class="grid grid-cols-1 sm:grid-cols-3 gap-4">
            <div class="rounded-xl border border-slate-200/80 bg-white p-4">
              <div class="text-[11px] text-slate-500">Active Employees</div>
              <div class="mt-1 text-2xl font-bold text-slate-900">148</div>
              <div class="text-[11px] text-emerald-600 mt-0.5">Synced with Org Directory</div>
            </div>
            <div class="rounded-xl border border-slate-200/80 bg-white p-4">
              <div class="text-[11px] text-slate-500">Pending Leave Approvals</div>
              <div class="mt-1 text-2xl font-bold text-slate-900">6</div>
              <div class="text-[11px] text-slate-500 mt-0.5">Payroll cycle closes Friday</div>
            </div>
            <div class="rounded-xl border border-slate-200/80 bg-white p-4">
              <div class="text-[11px] text-slate-500">SSO Module Claim</div>
              <div class="mt-1 font-mono text-lg font-bold text-sky-700">hrm ✓</div>
              <div class="text-[11px] text-slate-500 mt-0.5">Authorized via id_token</div>
            </div>
          </div>`
        : `
          <div class="grid grid-cols-1 sm:grid-cols-3 gap-4">
            <div class="rounded-xl border border-slate-200/80 bg-white p-4">
              <div class="text-[11px] text-slate-500">Operating Treasury</div>
              <div class="mt-1 text-2xl font-bold text-slate-900">$4,820,400</div>
              <div class="text-[11px] text-emerald-600 mt-0.5">Reconciled Q4</div>
            </div>
            <div class="rounded-xl border border-slate-200/80 bg-white p-4">
              <div class="text-[11px] text-slate-500">Pending Vendor Payouts</div>
              <div class="mt-1 text-2xl font-bold text-slate-900">11</div>
              <div class="text-[11px] text-slate-500 mt-0.5">Requires dual approval</div>
            </div>
            <div class="rounded-xl border border-slate-200/80 bg-white p-4">
              <div class="text-[11px] text-slate-500">SSO Module Claim</div>
              <div class="mt-1 font-mono text-lg font-bold text-emerald-700">finance ✓</div>
              <div class="text-[11px] text-slate-500 mt-0.5">Authorized via id_token</div>
            </div>
          </div>`;

    mainBody = `
      <div class="space-y-6">
        <div class="rounded-2xl border border-emerald-200 bg-emerald-50/70 p-5 flex flex-wrap items-center justify-between gap-4">
          <div>
            <span class="inline-block rounded-full bg-emerald-100 px-2.5 py-0.5 text-[11px] font-semibold text-emerald-800 border border-emerald-200">
              Access Granted · ${service.autoSsoOnVisit ? 'Silent Auto-SSO Succeeded' : 'NEON-ORG White-Label SSO Active'}
            </span>
            <h2 class="mt-2 text-lg font-semibold text-slate-900">
              Welcome, ${escapeHtml(claims?.name || claims?.email)}
            </h2>
            <p class="text-xs text-slate-600">
              ${escapeHtml(claims?.email)} · Role: <code class="font-mono font-semibold">${escapeHtml(claims?.org_role || claims?.role)}</code> ·
              Department: <strong>${escapeHtml(claims?.department || 'General')}</strong>
            </p>
          </div>

          <div class="flex flex-wrap items-center gap-2">
            <a href="/api/auth/login" class="rounded-xl border border-slate-200 bg-white px-3 py-1.5 text-xs font-semibold text-slate-700 hover:bg-slate-50">
              Refresh Claims
            </a>
            <a href="/api/auth/login?prompt=login" class="rounded-xl border border-slate-200 bg-white px-3 py-1.5 text-xs font-semibold text-slate-700 hover:bg-slate-50">
              Switch User
            </a>
            <form method="POST" action="/api/auth/logout">
              <button type="submit" class="rounded-xl border border-red-200 bg-white px-3 py-1.5 text-xs font-semibold text-red-700 hover:bg-red-50">
                Sign Out App
              </button>
            </form>
          </div>
        </div>

        ${quickLaunchSection}

        <div class="rounded-2xl border border-slate-200/80 bg-white p-6 shadow-sm space-y-3">
          <div class="flex flex-wrap items-center justify-between gap-2">
            <span class="text-xs font-semibold text-slate-900">Decoded OIDC id_token Claims (${escapeHtml(service.clientId)})</span>
            <div class="flex flex-wrap gap-1.5">
              ${allowedServices
                .map(
                  (svc) =>
                    `<span class="rounded-md bg-slate-100 px-2 py-0.5 font-mono text-[11px] font-medium text-slate-700">${escapeHtml(svc)}</span>`
                )
                .join('')}
            </div>
          </div>
          <pre class="overflow-auto rounded-xl bg-slate-950 p-4 font-mono text-xs text-slate-100">${escapeHtml(JSON.stringify(claims, null, 2))}</pre>
          <p class="text-[11px] text-slate-400">Issued by ${escapeHtml(idpPublicUrl)} · Logged in at ${escapeHtml(new Date(session.loggedInAt).toLocaleTimeString())}</p>
        </div>
      </div>`;
  }

  return `<!DOCTYPE html>
<html lang="en">
<head>
  <meta charset="UTF-8" />
  <meta name="viewport" content="width=device-width, initial-scale=1.0" />
  <title>${escapeHtml(service.title)}</title>
  <script src="https://cdn.tailwindcss.com"></script>
</head>
<body class="min-h-screen bg-slate-50 text-slate-900 antialiased">
  ${header}
  <main class="mx-auto max-w-5xl px-6 py-8">
    ${errorBanner}
    ${mainBody}
  </main>
</body>
</html>`;
}
