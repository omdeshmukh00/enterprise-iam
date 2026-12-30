# Single Sign-On (SSO) Integration & Session Isolation

IdentityHub separates central IdP SSO state from individual client application sessions.

## Multi-Portal Bidirectional SSO Behavior

Suppose two portals belong to the same IdentityHub B2B application (`TESTING-P1-MAIN` on `:5173` and `TESTING-P2-C` on `:5174`):

1. Opening `http://localhost:5173` (**Testing Portal 1**) performs a silent `prompt=none` OIDC check and opens the portal's Login Modal if no central session exists.
2. Signing in via IdentityHub validates organization membership and `ServiceAccess`, sets `identityhub_sso_session` (`HttpOnly`, `SameSite=Lax`), and establishes `portal1_session` (`:5173`).
3. Opening `http://localhost:5174` (**Testing Portal 2**) performs a silent `prompt=none` check, detects `identityhub_sso_session`, checks permissions, and auto-logs in immediately without showing credentials again (establishing `portal2_session`). The exact reverse flow works identically if you sign into Portal 2 first.
4. Any unauthorized employee receives a friendly UI denial page at `http://localhost:3001/access-denied` or the portal's 403 view.

## Application Logout vs Global Logout

- **Application logout** (`POST /oauth/app-logout` or `sdk.logout()`): Destroys only that portal's local session cookie and `ApplicationSession`. The sibling portal and central `identityhub_sso_session` stay untouched.
- **Global logout** (`POST /auth/logout-all`): Revokes central `identityhub_sso_session`, every `ApplicationSession`, and active `OAuthRefreshToken` rows across all portals.
