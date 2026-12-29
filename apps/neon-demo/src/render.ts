import type { VerifiedClaims } from '@identityhub/node';

export interface DemoAppConfig {
  port: number;
  clientId: string;
  appname: string;
  serviceKey: string;
  title: string;
  subtitle: string;
  kind: 'B2B_SERVICE' | 'CONSUMER';
  sessionCookie: string;
  pkceCookie: string;
  autoSsoOnVisit: boolean;
  secretEnvKey: string;
  identityUrlEnvKey: string;
  defaultIdentityUrl: string;
}

export interface DemoSessionPayload {
  clientId: string;
  accessToken: string;
  claims: VerifiedClaims;
  loggedInAt: string;
}

export const DEMO_APPS: DemoAppConfig[] = [
  {
    port: 5173,
    clientId: 'neon-main',
    appname: 'NEON-MAIN',
    serviceKey: 'main',
    title: 'Neon Employee Portal',
    subtitle: 'Central B2B workspace hub for Neon employees with silent department SSO.',
    kind: 'B2B_SERVICE',
    sessionCookie: 'neon_main_session',
    pkceCookie: 'neon_main_pkce',
    autoSsoOnVisit: false,
    secretEnvKey: 'IAM_SECRET_KEY_MAIN',
    identityUrlEnvKey: 'IAM_IDENTITY_URL_MAIN',
    defaultIdentityUrl: 'http://localhost:5000/oauth/authorize?appname=NEON-MAIN',
  },
  {
    port: 5174,
    clientId: 'neon-hrm',
    appname: 'NEON-HRM',
    serviceKey: 'hrm',
    title: 'Neon HRM',
    subtitle: 'Human resources directory, payroll cycles, and onboarding operations.',
    kind: 'B2B_SERVICE',
    sessionCookie: 'neon_hrm_session',
    pkceCookie: 'neon_hrm_pkce',
    autoSsoOnVisit: true,
    secretEnvKey: 'IAM_SECRET_KEY_HRM',
    identityUrlEnvKey: 'IAM_IDENTITY_URL_HRM',
    defaultIdentityUrl: 'http://localhost:5000/oauth/authorize?appname=NEON-HRM',
  },
  {
    port: 5175,
    clientId: 'neon-finance',
    appname: 'NEON-FINANCE',
    serviceKey: 'finance',
    title: 'Neon Finance',
    subtitle: 'Corporate treasury ledger, payouts, and vendor approvals.',
    kind: 'B2B_SERVICE',
    sessionCookie: 'neon_finance_session',
    pkceCookie: 'neon_finance_pkce',
    autoSsoOnVisit: true,
    secretEnvKey: 'IAM_SECRET_KEY_FINANCE',
    identityUrlEnvKey: 'IAM_IDENTITY_URL_FINANCE',
    defaultIdentityUrl: 'http://localhost:5000/oauth/authorize?appname=NEON-FINANCE',
  },
  {
    port: 5176,
    clientId: 'consumer-notes',
    appname: 'NOTES-APP',
    serviceKey: 'notes',
    title: 'Consumer Demo App',
    subtitle: 'Independent personal SaaS workspace integrated via IdentityHub OAuth 2.0 + PKCE.',
    kind: 'CONSUMER',
    sessionCookie: 'consumer_notes_session',
    pkceCookie: 'consumer_notes_pkce',
    autoSsoOnVisit: false,
    secretEnvKey: 'IAM_SECRET_KEY_CONSUMER',
    identityUrlEnvKey: 'IAM_IDENTITY_URL_CONSUMER',
    defaultIdentityUrl: 'http://localhost:5000/oauth/authorize?appname=NOTES-APP',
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

export function renderPage(params: {
  service: DemoAppConfig;
  session: DemoSessionPayload | null;
  errorMsg?: string;
  accessDeniedReason?: string;
  dashboardUrl: string;
  webUrl: string;
  loggedOut?: boolean;
}): string {
  const { service, session, errorMsg, accessDeniedReason, dashboardUrl, webUrl, loggedOut } = params;
  const claims = session?.claims;
  const allowedServices = claims?.allowed_services || [];

  const mainLinks = DEMO_APPS.filter((a) => a.kind === 'B2B_SERVICE').map(
    (s) => `
      <a href="http://localhost:${s.port}" class="service-link ${s.port === service.port ? 'active' : ''}">
        <div>
          <div class="service-title">${escapeHtml(s.title)}</div>
          <div class="service-meta">:${s.port} · ${escapeHtml(s.appname)}</div>
        </div>
        <span class="chip">${s.port === service.port ? 'Current' : 'Launch'}</span>
      </a>`
  ).join('');

  const bodyContent = accessDeniedReason
    ? `
      <div class="card error-card">
        <div class="badge-danger">Access Restricted</div>
        <h2>You don't have permission to access ${escapeHtml(service.title)}</h2>
        <p class="muted">${escapeHtml(accessDeniedReason)}</p>
        <div class="actions">
          <a href="http://localhost:5173" class="btn-primary">Return to Employee Portal</a>
          <a href="${escapeHtml(dashboardUrl)}/connected" class="btn-secondary">Open IdentityHub Dashboard</a>
        </div>
      </div>`
    : session && claims
    ? `
      <div class="card">
        <div class="card-header">
          <div>
            <div class="status-pill"><span class="dot"></span>Authenticated via @identityhub/node</div>
            <h2>${escapeHtml(claims.name || claims.email || claims.sub)}</h2>
            <p class="muted">${escapeHtml(claims.email || '')}${claims.department ? ` · Department: ${escapeHtml(claims.department)}` : ''}</p>
          </div>
          <div class="actions">
            <form method="POST" action="/api/auth/logout">
              <button type="submit" class="btn-secondary">Sign out (${escapeHtml(service.title)})</button>
            </form>
            <form method="POST" action="/api/auth/logout-all">
              <button type="submit" class="btn-danger">Sign out everywhere</button>
            </form>
          </div>
        </div>

        <div class="grid">
          <div class="panel">
            <p class="label">Local Session Isolation</p>
            <p class="val">${escapeHtml(service.sessionCookie)}</p>
            <p class="muted">Signing out here destroys ONLY ${escapeHtml(service.title)}'s local session and preserves other active portals.</p>
          </div>
          <div class="panel">
            <p class="label">Verified RS256 OIDC Claims</p>
            <p class="val">${service.kind === 'B2B_SERVICE' ? `Org: ${escapeHtml(claims.org_slug || 'neon')} (${escapeHtml(claims.org_role || 'MEMBER')})` : 'Personal Consumer Session'}</p>
            <p class="muted">${
              service.kind === 'B2B_SERVICE'
                ? `Allowed services: ${allowedServices.length > 0 ? escapeHtml(allowedServices.join(', ')) : 'none'}`
                : `Audience: ${escapeHtml(Array.isArray(claims.aud) ? claims.aud.join(', ') : claims.aud)}`
            }</p>
          </div>
        </div>

        ${
          service.kind === 'B2B_SERVICE'
            ? `
          <div class="section">
            <p class="label">Neon Connected Portals (Silent SSO Check)</p>
            <div class="services">${mainLinks}</div>
          </div>`
            : ''
        }
      </div>`
    : `
      <div class="card hero-card">
        ${loggedOut ? '<div class="notice">Signed out locally from ' + escapeHtml(service.title) + '. Other active portals &amp; central SSO stay untouched.</div>' : ''}
        ${errorMsg ? '<div class="notice-err">' + escapeHtml(errorMsg) + '</div>' : ''}
        <h2>${escapeHtml(service.title)}</h2>
        <p class="muted">${escapeHtml(service.subtitle)}</p>
        <div class="actions">
          <a href="/api/auth/login" class="btn-primary">Sign in with IdentityHub</a>
          <a href="http://localhost:5176" class="btn-secondary">Consumer App Demo (:5176)</a>
          <a href="${escapeHtml(webUrl)}" class="btn-secondary">IdentityHub Home (:3001)</a>
        </div>
      </div>`;

  return `<!DOCTYPE html>
<html lang="en">
<head>
  <meta charset="UTF-8" />
  <meta name="viewport" content="width=device-width, initial-scale=1.0" />
  <title>${escapeHtml(service.title)} · IdentityHub</title>
  <style>
    * { box-sizing: border-box; }
    body {
      margin: 0;
      font-family: Inter, -apple-system, BlinkMacSystemFont, "Segoe UI", sans-serif;
      background-color: #F6F6F6;
      background-image: radial-gradient(#D4D4D8 0.85px, transparent 0.85px);
      background-size: 16px 16px;
      color: #18181B;
      min-height: 100vh;
    }
    .topbar {
      background: #FFFFFF;
      border-bottom: 1px solid #E4E4E7;
      padding: 0 24px;
      height: 58px;
      display: flex;
      align-items: center;
      justify-content: space-between;
    }
    .brand { display: flex; align-items: center; gap: 10px; font-weight: 600; font-size: 14px; }
    .mark {
      width: 28px; height: 28px; border-radius: 8px;
      background: #6C47FF; color: #FFFFFF;
      display: flex; align-items: center; justify-content: center; font-size: 12px; font-weight: 700;
    }
    .container { max-width: 920px; margin: 36px auto; padding: 0 20px; }
    .card {
      background: #FFFFFF;
      border: 1px solid #E4E4E7;
      border-radius: 14px;
      padding: 28px;
      box-shadow: 0 1px 2px rgba(0,0,0,0.03);
    }
    .hero-card { text-align: center; padding: 48px 32px; max-width: 560px; margin: 0 auto; }
    .error-card { text-align: center; padding: 42px 28px; max-width: 540px; margin: 0 auto; border-color: #FECACA; }
    h2 { margin: 0 0 8px 0; font-size: 20px; font-weight: 600; }
    .muted { color: #71717A; font-size: 13px; line-height: 1.5; margin: 0; }
    .card-header { display: flex; flex-wrap: wrap; justify-content: space-between; gap: 16px; border-bottom: 1px solid #E4E4E7; padding-bottom: 20px; margin-bottom: 20px; }
    .status-pill { display: inline-flex; align-items: center; gap: 6px; font-size: 11px; font-weight: 600; color: #16A34A; margin-bottom: 6px; }
    .dot { width: 7px; height: 7px; border-radius: 999px; background: #16A34A; }
    .actions { display: flex; flex-wrap: wrap; gap: 10px; justify-content: center; margin-top: 20px; }
    .card-header .actions { margin-top: 0; }
    .btn-primary {
      display: inline-flex; align-items: center; padding: 9px 16px; border-radius: 8px;
      background: #6C47FF; color: #FFFFFF; font-size: 12px; font-weight: 600; text-decoration: none; border: none; cursor: pointer;
    }
    .btn-primary:hover { background: #5935E8; }
    .btn-secondary {
      display: inline-flex; align-items: center; padding: 9px 14px; border-radius: 8px;
      background: #FFFFFF; color: #18181B; border: 1px solid #E4E4E7; font-size: 12px; font-weight: 500; text-decoration: none; cursor: pointer;
    }
    .btn-secondary:hover { background: #EFEFEF; }
    .btn-danger {
      display: inline-flex; align-items: center; padding: 9px 14px; border-radius: 8px;
      background: #FFFFFF; color: #DC2626; border: 1px solid #FECACA; font-size: 12px; font-weight: 600; cursor: pointer;
    }
    .grid { display: grid; grid-template-columns: repeat(auto-fit, minmax(260px, 1fr)); gap: 14px; margin-bottom: 24px; }
    .panel { background: #F6F6F6; border: 1px solid #E4E4E7; border-radius: 10px; padding: 16px; }
    .label { font-size: 11px; font-weight: 600; text-transform: uppercase; letter-spacing: 0.04em; color: #71717A; margin: 0 0 6px 0; }
    .val { font-size: 13px; font-weight: 600; font-family: ui-monospace, monospace; margin: 0 0 6px 0; }
    .services { display: grid; grid-template-columns: repeat(auto-fit, minmax(220px, 1fr)); gap: 12px; margin-top: 10px; }
    .service-link {
      display: flex; align-items: center; justify-content: space-between; gap: 12px;
      padding: 14px 16px; border: 1px solid #E4E4E7; border-radius: 10px; text-decoration: none; color: inherit; background: #FFFFFF;
    }
    .service-link.active { border-color: #6C47FF; background: rgba(108,71,255,0.04); }
    .service-title { font-size: 13px; font-weight: 600; }
    .service-meta { font-size: 11px; color: #71717A; font-family: ui-monospace, monospace; margin-top: 2px; }
    .chip { font-size: 11px; font-weight: 600; color: #6C47FF; }
    .badge-danger { display: inline-block; padding: 4px 10px; border-radius: 999px; background: #FEF2F2; color: #DC2626; border: 1px solid #FECACA; font-size: 11px; font-weight: 600; margin-bottom: 12px; }
    .notice { margin-bottom: 16px; padding: 10px 14px; border-radius: 8px; background: #F6F6F6; border: 1px solid #E4E4E7; font-size: 12px; color: #18181B; }
    .notice-err { margin-bottom: 16px; padding: 10px 14px; border-radius: 8px; background: #FEF2F2; border: 1px solid #FECACA; font-size: 12px; color: #DC2626; }
  </style>
</head>
<body>
  <header class="topbar">
    <div class="brand">
      <div class="mark">N</div>
      <span>${escapeHtml(service.title)}</span>
      <span style="font-size:11px;color:#71717A;font-family:monospace">:${service.port}</span>
    </div>
    <a href="${escapeHtml(dashboardUrl)}/apps" class="btn-secondary">Developer Dashboard</a>
  </header>
  <main class="container">${bodyContent}</main>
</body>
</html>`;
}
