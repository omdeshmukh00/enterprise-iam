# Authentication Flow

## Supported Authentication Factors

1. **Password Authentication (`Argon2id`)**: Supports sign-in with email address or normalized username (`identifier`). Always respects per-application `ApplicationAuthenticationConfig`.
2. **Email OTP**: 6-digit hashed single-use login code with 5-attempt cap and short TTL. Enforces MFA if the user has TOTP enabled or the application/organization requires MFA.
3. **Authenticator Application (TOTP)**: Encrypted AES-256-GCM secret enrollment, step-based replay protection (`totpLastUsedStep`), and 8 single-use hashed recovery codes (`ABCD-EF12`).
4. **Google OAuth Upstream Sign-In**: Redirects to Google and verifies identity callbacks. Never bypasses required MFA—if `totpEnabled` or app MFA requirement applies, prompts for `/auth/totp/challenge` or enrollment before issuing a central session.

## Central SSO & OAuth 2.0 + PKCE (`S256`) Flow

1. Client app calls `IdentityHub.createAuthorizationUrl()` redirecting to `/oauth/authorize` (`client_id` or `appname`, `code_challenge`, `code_challenge_method=S256`, exact `redirect_uri`, `state`, `nonce`).
2. Identity Server validates the active `identityhub_sso_session` cookie:
   - Unauthenticated users redirect cleanly to `http://localhost:3001/sso/login`.
   - Unauthorized B2B organization/service users redirect cleanly to `http://localhost:3001/access-denied` when requested via browser `text/html`.
   - Authorized first-party / consented users receive a single-use `code` redirect back to `redirect_uri`.
3. Client backend exchanges `code` + `code_verifier` + `Authorization: Bearer <IAM_SECRET_KEY>` at `/oauth/token` and verifies the RS256 `id_token` signature via `/.well-known/jwks.json`.

## Session Isolation vs Global Logout

- Signing out of an integrated service (`POST /oauth/app-logout` or `POST /api/sdk/logout-app`) revokes ONLY that client's `ApplicationSession` and local cookie while keeping `identityhub_sso_session` and sibling service sessions intact.
- Signing out globally (`POST /auth/logout-all`) revokes the central SSO session, every `ApplicationSession`, and active refresh tokens.
