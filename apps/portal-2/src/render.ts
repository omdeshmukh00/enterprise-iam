import type { VerifiedClaims } from '@identityhub/node';

export interface PortalSessionPayload {
  clientId: string;
  accessToken: string;
  claims: VerifiedClaims;
  loggedInAt: string;
}

export interface PortalViewModel {
  port: number;
  portalName: string;
  portalSubtitle: string;
  appname: string;
  accentColor: string;
  sessionCookieName: string;
  peerPortalName: string;
  peerPortalUrl: string;
  idpOrigin: string;
  dashboardUrl: string;
  webUrl: string;
  session: PortalSessionPayload | null;
  errorMsg?: string;
  accessDeniedReason?: string;
  loggedOut?: boolean;
  revoked?: boolean;
}

function escapeHtml(value: unknown): string {
  return String(value ?? '')
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;')
    .replace(/'/g, '&#39;');
}

function toSafeAvatarUrl(value: unknown): string | null {
  if (typeof value !== 'string') return null;
  const trimmed = value.trim();
  if (!trimmed || trimmed.length > 1024) return null;
  try {
    const parsed = new URL(trimmed);
    return parsed.protocol === 'https:' || parsed.protocol === 'http:' ? parsed.toString() : null;
  } catch {
    return null;
  }
}

function computeInitials(name?: string, email?: string): string {
  const parts = String(name || '').trim().split(/\s+/).filter(Boolean);
  if (parts.length >= 2) {
    return `${parts[0][0]}${parts[1][0]}`.toUpperCase();
  }
  if (parts.length === 1 && parts[0].length > 0) {
    return parts[0].slice(0, 2).toUpperCase();
  }
  return String(email || 'U').slice(0, 2).toUpperCase();
}

export function renderPortalPage(vm: PortalViewModel): string {
  const claims = vm.session?.claims;
  const allowedServices = Array.isArray(claims?.allowed_services) ? claims.allowed_services : [];
  const accent = /^#[0-9a-fA-F]{6}$/.test(vm.accentColor) ? vm.accentColor : '#0D9488';
  const showLoginModal = !vm.session && !vm.accessDeniedReason;
  const avatarUrl = toSafeAvatarUrl(claims?.picture);
  const displayName = String(claims?.name || claims?.email || claims?.sub || 'User');
  const initials = computeInitials(claims?.name, claims?.email);

  const renderAvatarNode = (sizeClass: string) =>
    avatarUrl
      ? `<span class="avatar-wrap ${sizeClass}"><img src="${escapeHtml(avatarUrl)}" alt="${escapeHtml(displayName)}" referrerpolicy="no-referrer" class="avatar-img" onerror="this.style.display='none';this.nextElementSibling.style.display='inline-flex';" /><span class="avatar-fallback" style="display:none">${escapeHtml(initials)}</span></span>`
      : `<span class="avatar-wrap ${sizeClass}"><span class="avatar-fallback">${escapeHtml(initials)}</span></span>`;

  const topbarAccount =
    vm.session && claims
      ? `
      <div class="account-menu" id="account-menu">
        <button type="button" class="account-trigger btn-top" id="account-trigger" aria-haspopup="menu" aria-expanded="false" title="${escapeHtml(claims.email || displayName)}">
          ${renderAvatarNode('avatar-sm')}
          <span class="account-name">${escapeHtml(displayName)}</span>
          <span class="caret">&#9662;</span>
        </button>
        <div class="account-dropdown" id="account-dropdown" role="menu" hidden>
          <div class="account-dropdown-head">
            ${renderAvatarNode('avatar-md')}
            <div style="min-width:0">
              <p class="dd-name">${escapeHtml(displayName)}</p>
              <p class="dd-email">${escapeHtml(claims.email || '')}</p>
            </div>
          </div>
          <div class="account-dropdown-actions">
            <form method="POST" action="/api/auth/logout">
              <button type="submit" class="dd-item">Sign out (${escapeHtml(vm.portalName)})</button>
            </form>
            <form method="POST" action="/api/auth/revoke-session">
              <button type="submit" class="dd-item dd-danger">Revoke session</button>
            </form>
          </div>
        </div>
      </div>`
      : '';

  const servicePills =
    allowedServices.length > 0
      ? allowedServices.map((s) => `<span class="perm-pill">${escapeHtml(s)}</span>`).join('')
      : '<span class="muted">No explicit service claims</span>';

  const mainContent = vm.accessDeniedReason
    ? `
      <div class="card error-card">
        <div class="badge-danger">Access Denied</div>
        <h2>${escapeHtml(vm.portalName)} access restricted</h2>
        <p class="muted">${escapeHtml(vm.accessDeniedReason)}</p>
        <div class="actions" style="justify-content:center;margin-top:20px">
          <a href="/api/auth/login?prompt=login" class="btn-primary">Sign in with another account</a>
          <a href="${escapeHtml(vm.peerPortalUrl)}" class="btn-secondary">Return to ${escapeHtml(vm.peerPortalName)}</a>
        </div>
      </div>`
    : vm.session && claims
    ? `
      <div class="layout-grid">
        <aside class="card side-summary">
          <div class="status-pill"><span class="dot"></span>Connected via IdentityHub</div>
          <h2 style="font-size:18px">${escapeHtml(claims.name || claims.email || claims.sub)}</h2>
          <p class="muted" style="margin-bottom:16px">${escapeHtml(claims.email || '')}</p>

          <div class="meta-row">
            <span class="meta-k">Service</span>
            <span class="meta-v">${escapeHtml(vm.appname)}</span>
          </div>
          <div class="meta-row">
            <span class="meta-k">Organization</span>
            <span class="meta-v">${escapeHtml(claims.org_slug || 'personal')}</span>
          </div>
          <div class="meta-row">
            <span class="meta-k">Org Role</span>
            <span class="meta-v">${escapeHtml(claims.org_role || claims.role || 'MEMBER')}</span>
          </div>
          <div class="meta-row">
            <span class="meta-k">Session Cookie</span>
            <span class="meta-v">${escapeHtml(vm.sessionCookieName)}</span>
          </div>

          <div class="stack-actions">
            <form method="POST" action="/api/auth/logout">
              <button type="submit" class="btn-secondary btn-full">Sign out (${escapeHtml(vm.portalName)})</button>
            </form>
            <form method="POST" action="/api/auth/revoke-session">
              <button type="submit" class="btn-danger btn-full">Revoke session</button>
            </form>
          </div>
        </aside>

        <section class="stack-col">
          <div class="card">
            <p class="label">Automatic Same-App SSO Active</p>
            <h3>Verified Operations Session (:${vm.port})</h3>
            <p class="muted" style="margin-bottom:16px">
              This independent portal (${escapeHtml(vm.appname)}) automatically authenticated you using the shared IdentityHub application SSO session while maintaining its own isolated cookie (<code>${escapeHtml(vm.sessionCookieName)}</code>).
            </p>
            <div class="perms-wrap">
              <p class="label" style="margin-bottom:8px">Granted Service Permissions</p>
              <div class="pills">${servicePills}</div>
            </div>
          </div>

          <div class="card peer-card">
            <div>
              <p class="label">Sibling Portal</p>
              <h3 style="margin-bottom:4px">${escapeHtml(vm.peerPortalName)} (:5173)</h3>
              <p class="muted">Switch back to Portal 1 at any time—your isolated local sessions operate independently until you revoke the session.</p>
            </div>
            <a href="${escapeHtml(vm.peerPortalUrl)}" class="btn-primary" style="white-space:nowrap">Open ${escapeHtml(vm.peerPortalName)} &rarr;</a>
          </div>
        </section>
      </div>`
    : `
      <div aria-hidden="true" style="opacity:0.45;pointer-events:none">
        <div class="layout-grid">
          <aside class="card">
            <p class="label">Connected Operations</p>
            <h3>${escapeHtml(vm.portalName)}</h3>
            <p class="muted">Port :${vm.port} · ${escapeHtml(vm.appname)}</p>
          </aside>
          <section class="card">
            <p class="label">Access Boundary</p>
            <h3>Independent Service Runtime</h3>
            <p class="muted">Waiting for IdentityHub OAuth 2.0 + PKCE authentication.</p>
          </section>
        </div>
      </div>

      <div class="modal-overlay">
        <div class="modal-card" role="dialog" aria-modal="true" aria-labelledby="portal2-login-title">
          <div class="modal-top">
            <span class="port-pill">${escapeHtml(vm.appname)} · PORT :${vm.port}</span>
            <div class="mark">P2</div>
          </div>

          ${vm.revoked ? '<div class="notice">Session revoked across connected portals. Sign in again to continue.</div>' : vm.loggedOut ? '<div class="notice">Signed out locally from ' + escapeHtml(vm.portalName) + '. Portal 1 stays signed in unless you revoke session.</div>' : ''}
          ${vm.errorMsg ? '<div class="notice-err">' + escapeHtml(vm.errorMsg) + '</div>' : ''}

          <h2 id="portal2-login-title">Sign in to ${escapeHtml(vm.portalName)}</h2>
          <p class="muted" style="margin-bottom:20px">
            ${escapeHtml(vm.portalSubtitle)} Logging into either portal establishes an SSO session across both portals.
          </p>

          <a href="/api/auth/login" class="btn-primary btn-full">Sign in with IdentityHub</a>

          <div class="modal-links">
            <a href="${escapeHtml(vm.peerPortalUrl)}" class="btn-secondary">Open ${escapeHtml(vm.peerPortalName)}</a>
            <a href="/api/auth/login?prompt=login" class="btn-secondary">Switch account</a>
          </div>

          <p class="modal-footer">Powered by @identityhub/node · Separate Credentials (.env)</p>
        </div>
      </div>`;

  const clientScript = showLoginModal
    ? `<script>
(function () {
  if (window.location.search.indexOf('signin=1') !== -1) {
    window.history.replaceState(null, '', '/');
  }
  var suppressAutoSso = ${vm.loggedOut || vm.revoked ? 'true' : 'false'};
  var idpOrigin = document.body.getAttribute('data-idp-origin');
  var appname = ${JSON.stringify(vm.appname)};
  if (!suppressAutoSso && idpOrigin) {
    window.addEventListener('focus', function () {
      fetch(idpOrigin + '/api/app-auth/me?appname=' + encodeURIComponent(appname), { credentials: 'include' })
        .then(function (r) { return r.ok ? r.json() : null; })
        .then(function (d) {
          if (d && d.success) {
            window.location.replace('/api/auth/login?prompt=none');
          }
        })
        .catch(function () {});
    });
  }
})();
</script>`
    : `<script>
(function () {
  var trigger = document.getElementById('account-trigger');
  var menu = document.getElementById('account-dropdown');
  if (trigger && menu) {
    trigger.addEventListener('click', function (e) {
      e.stopPropagation();
      var open = menu.hasAttribute('hidden');
      if (open) {
        menu.removeAttribute('hidden');
        trigger.setAttribute('aria-expanded', 'true');
      } else {
        menu.setAttribute('hidden', '');
        trigger.setAttribute('aria-expanded', 'false');
      }
    });
    document.addEventListener('click', function (e) {
      if (!menu.contains(e.target) && !trigger.contains(e.target)) {
        menu.setAttribute('hidden', '');
        trigger.setAttribute('aria-expanded', 'false');
      }
    });
    document.addEventListener('keydown', function (e) {
      if (e.key === 'Escape') {
        menu.setAttribute('hidden', '');
        trigger.setAttribute('aria-expanded', 'false');
      }
    });
  }
  function checkSessionStatus() {
    fetch('/api/auth/status', { credentials: 'same-origin' })
      .then(function (r) { return r.ok ? r.json() : null; })
      .then(function (d) {
        if (d && d.authenticated === false) {
          window.location.replace('/?signin=1&revoked=1');
        }
      })
      .catch(function () {});
  }
  window.addEventListener('focus', checkSessionStatus);
})();
</script>`;

  return `<!DOCTYPE html>
<html lang="en">
<head>
  <meta charset="UTF-8" />
  <meta name="viewport" content="width=device-width, initial-scale=1.0" />
  <title>${escapeHtml(vm.portalName)} · IdentityHub</title>
  <style>
    :root { --accent: ${accent}; }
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
      background: #18181B;
      color: #FFFFFF;
      padding: 0 24px;
      height: 58px;
      display: flex;
      align-items: center;
      justify-content: space-between;
    }
    .brand { display: flex; align-items: center; gap: 10px; font-weight: 600; font-size: 14px; }
    .mark {
      width: 28px; height: 28px; border-radius: 8px;
      background: var(--accent); color: #FFFFFF;
      display: inline-flex; align-items: center; justify-content: center; font-size: 11px; font-weight: 700;
    }
    .container { max-width: 960px; margin: 36px auto; padding: 0 20px; }
    .layout-grid { display: grid; grid-template-columns: 300px 1fr; gap: 18px; align-items: start; }
    @media (max-width: 760px) { .layout-grid { grid-template-columns: 1fr; } }
    .stack-col { display: flex; flex-direction: column; gap: 18px; }
    .card {
      background: #FFFFFF;
      border: 1px solid #E4E4E7;
      border-top: 3px solid var(--accent);
      border-radius: 14px;
      padding: 24px;
      box-shadow: 0 1px 2px rgba(0,0,0,0.03);
    }
    .error-card { text-align: center; padding: 42px 28px; max-width: 560px; margin: 0 auto; border-top-color: #DC2626; }
    h2 { margin: 0 0 8px 0; font-size: 20px; font-weight: 600; }
    h3 { margin: 0 0 8px 0; font-size: 16px; font-weight: 600; }
    .muted { color: #71717A; font-size: 13px; line-height: 1.5; margin: 0; }
    .status-pill { display: inline-flex; align-items: center; gap: 6px; font-size: 11px; font-weight: 600; color: var(--accent); margin-bottom: 8px; }
    .dot { width: 7px; height: 7px; border-radius: 999px; background: var(--accent); }
    .meta-row { display: flex; justify-content: space-between; gap: 8px; padding: 8px 0; border-top: 1px solid #F4F4F5; font-size: 12px; }
    .meta-k { color: #71717A; }
    .meta-v { font-family: ui-monospace, monospace; font-weight: 600; color: #18181B; }
    .stack-actions { display: flex; flex-direction: column; gap: 8px; margin-top: 18px; }
    .actions { display: flex; flex-wrap: wrap; gap: 10px; align-items: center; }
    .btn-primary {
      display: inline-flex; align-items: center; justify-content: center; padding: 10px 16px; border-radius: 8px;
      background: var(--accent); color: #FFFFFF; font-size: 12px; font-weight: 600; text-decoration: none; border: none; cursor: pointer;
    }
    .btn-primary:hover { filter: brightness(0.92); }
    .btn-secondary {
      display: inline-flex; align-items: center; justify-content: center; padding: 9px 14px; border-radius: 8px;
      background: #FFFFFF; color: #18181B; border: 1px solid #E4E4E7; font-size: 12px; font-weight: 500; text-decoration: none; cursor: pointer;
    }
    .btn-secondary:hover { background: #EFEFEF; }
    .btn-top { background: #27272A; color: #FFFFFF; border-color: #3F3F46; }
    .btn-top:hover { background: #3F3F46; }
    .btn-danger {
      display: inline-flex; align-items: center; justify-content: center; padding: 9px 14px; border-radius: 8px;
      background: #FFFFFF; color: #DC2626; border: 1px solid #FECACA; font-size: 12px; font-weight: 600; cursor: pointer;
    }
    .btn-full { width: 100%; font-size: 12px; }
    .label { font-size: 11px; font-weight: 600; text-transform: uppercase; letter-spacing: 0.04em; color: #71717A; margin: 0 0 4px 0; }
    .perms-wrap { background: #F6F6F6; border: 1px solid #E4E4E7; border-radius: 10px; padding: 14px; }
    .pills { display: flex; flex-wrap: wrap; gap: 6px; }
    .perm-pill { font-size: 11px; font-family: ui-monospace, monospace; padding: 4px 9px; border-radius: 6px; background: #FFFFFF; border: 1px solid #E4E4E7; color: #18181B; }
    .peer-card { display: flex; flex-wrap: wrap; align-items: center; justify-content: space-between; gap: 16px; border-top-width: 1px; border-top-color: #E4E4E7; }
    .modal-overlay {
      position: fixed; inset: 0; background: rgba(24, 24, 27, 0.34); backdrop-filter: blur(3px);
      display: flex; align-items: center; justify-content: center; padding: 20px; z-index: 40;
    }
    .modal-card {
      width: 100%; max-width: 420px; background: #FFFFFF; border: 1px solid #E4E4E7;
      border-top: 3px solid var(--accent); border-radius: 16px; padding: 28px;
      box-shadow: 0 18px 40px rgba(24,24,27,0.14); text-align: center;
    }
    .modal-top { display: flex; align-items: center; justify-content: space-between; margin-bottom: 18px; }
    .port-pill { font-size: 11px; font-family: ui-monospace, monospace; padding: 4px 8px; border-radius: 6px; background: #F6F6F6; border: 1px solid #E4E4E7; color: #71717A; }
    .modal-links { display: grid; grid-template-columns: 1fr 1fr; gap: 8px; margin-top: 10px; }
    .modal-footer { margin: 18px 0 0 0; font-size: 11px; color: #71717A; }
    .badge-danger { display: inline-block; padding: 4px 10px; border-radius: 999px; background: #FEF2F2; color: #DC2626; border: 1px solid #FECACA; font-size: 11px; font-weight: 600; margin-bottom: 12px; }
    .notice { margin-bottom: 14px; padding: 10px 12px; border-radius: 8px; background: #F6F6F6; border: 1px solid #E4E4E7; font-size: 12px; color: #18181B; text-align: left; }
    .notice-err { margin-bottom: 14px; padding: 10px 12px; border-radius: 8px; background: #FEF2F2; border: 1px solid #FECACA; font-size: 12px; color: #DC2626; text-align: left; }
    .account-menu { position: relative; }
    .account-trigger {
      display: inline-flex; align-items: center; gap: 8px;
      padding: 4px 10px 4px 4px; border-radius: 999px;
      border: 1px solid #3F3F46; cursor: pointer; font-size: 12px; font-weight: 500;
    }
    .account-name { max-width: 140px; overflow: hidden; text-overflow: ellipsis; white-space: nowrap; }
    .caret { font-size: 10px; opacity: 0.75; }
    .avatar-wrap { display: inline-flex; align-items: center; justify-content: center; border-radius: 999px; overflow: hidden; flex-shrink: 0; }
    .avatar-sm { width: 28px; height: 28px; font-size: 11px; }
    .avatar-md { width: 36px; height: 36px; font-size: 13px; }
    .avatar-img { width: 100%; height: 100%; object-fit: cover; display: block; border-radius: 999px; }
    .avatar-fallback {
      width: 100%; height: 100%; border-radius: 999px;
      background: var(--accent); color: #FFFFFF;
      display: inline-flex; align-items: center; justify-content: center; font-weight: 700;
    }
    .account-dropdown {
      position: absolute; right: 0; top: calc(100% + 8px); width: 248px;
      background: #FFFFFF; border: 1px solid #E4E4E7; border-radius: 12px;
      box-shadow: 0 12px 28px rgba(24,24,27,0.18); z-index: 50; overflow: hidden;
    }
    .account-dropdown-head {
      display: flex; align-items: center; gap: 10px; padding: 12px 14px;
      border-bottom: 1px solid #E4E4E7; background: #FAFAFA;
    }
    .dd-name { margin: 0; font-size: 12px; font-weight: 600; color: #18181B; overflow: hidden; text-overflow: ellipsis; white-space: nowrap; }
    .dd-email { margin: 2px 0 0 0; font-size: 11px; color: #71717A; overflow: hidden; text-overflow: ellipsis; white-space: nowrap; }
    .account-dropdown-actions { padding: 6px; display: flex; flex-direction: column; gap: 2px; }
    .dd-item {
      width: 100%; text-align: left; padding: 8px 10px; border: none; border-radius: 8px;
      background: transparent; color: #18181B; font-size: 12px; font-weight: 500; cursor: pointer;
    }
    .dd-item:hover { background: #F4F4F5; }
    .dd-danger { color: #DC2626; }
    .dd-danger:hover { background: #FEF2F2; }
  </style>
</head>
<body data-idp-origin="${escapeHtml(vm.idpOrigin)}">
  <header class="topbar">
    <div class="brand">
      <div class="mark">P2</div>
      <span>${escapeHtml(vm.portalName)}</span>
      <span style="font-size:11px;color:#A1A1AA;font-family:monospace">:${vm.port}</span>
    </div>
    <div class="actions">
      <a href="${escapeHtml(vm.peerPortalUrl)}" class="btn-secondary btn-top">${escapeHtml(vm.peerPortalName)}</a>
      ${topbarAccount}
    </div>
  </header>
  <main class="container">${mainContent}</main>
  ${clientScript}
</body>
</html>`;
}
