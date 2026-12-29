# Single Sign-On (SSO) Integration & Session Isolation

IdentityHub separates central IdP SSO state from individual client application sessions.

## Genuine B2B Multi-Portal SSO Behavior

Suppose Employee X belongs to `Neon` with `allowedServices: ['main', 'finance']` (not `hrm`):

1. Opening `http://localhost:5173` (Neon Employee Portal) redirects to IdentityHub (`/oauth/authorize?appname=NEON-MAIN`), prompting Neon-branded login at `http://localhost:3001/sso/login`.
2. IdentityHub verifies organization membership and `ServiceAccess`, sets `identityhub_sso_session` (`HttpOnly`, `SameSite=Lax`), and returns an authorization code to `:5173` to establish local session cookie `neon_main_session`.
3. Opening `http://localhost:5175` (Neon Finance) initiates OAuth PKCE `/oauth/authorize?appname=NEON-FINANCE`. IdentityHub sees the valid central session and grants `finance` silently without credential prompts, creating `neon_finance_session`.
4. Opening `http://localhost:5174` (Neon HRM) checks `ServiceAccess` server-side and denies access cleanly via `http://localhost:3001/access-denied?app=Neon+HRM` (no raw JSON error shown to browsers).

## Application Logout vs Global Logout

- **Application logout** (`POST /oauth/app-logout` or `sdk.logout()`): Destroys `neon_finance_session` and revokes the Finance `ApplicationSession` ONLY. Employee Portal (`neon_main_session`) and central `identityhub_sso_session` stay untouched.
- **Global logout** (`POST /auth/logout-all`): Revokes central `identityhub_sso_session`, every `ApplicationSession`, and active `OAuthRefreshToken` rows across all portals.
