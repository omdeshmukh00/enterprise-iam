# Database Schema Reference

Prisma schema (`apps/identity-server/prisma/schema.prisma`) models all entities across PostgreSQL (Supabase) and mirrors identical documents/indexes into MongoDB collections.

## Isolated Superadmin Directory Models

- `SuperAdminUser` (`superadmin_users`): Dedicated portal directory (`email`, `Argon2id` hash, `role`: `VIEWER | MANAGER | SUPERADMIN`, `status`, `createdById`, `version`). Seeded with only 1 bootstrap `SUPERADMIN`; additional operators are added inside the `:3000` Superadmin Portal.
- `SuperAdminSession` (`superadmin_sessions`): Isolated portal sessions backing `identityhub_superadmin_session`.

## Core Identity & Authentication Models

- `User`: Account identity (`email`, optional `username`, optional `googleId`, `Argon2id` hash, `role`, `status`, `totpEnabled`, `version`).
- `Session`: Central SSO session (`tokenHash`, expiry, last active, `revokedAt`).
- `MfaEnrollment`: Encrypted TOTP secrets, step replay tracking, and 8 single-use hashed recovery codes.
- `LoginOtp`, `EmailVerificationToken`, `PasswordResetToken`: Single-use hashed security tokens.

## Developer Platform & B2B Models

- `Application`: Owner application container (`CONSUMER` or `B2B`, `slug`, active flag).
- `ApplicationEnvironment`: `Development` and `Production` environments per application.
- `ApplicationAuthenticationConfig`: Independent toggles for identifiers, methods, and MFA enforcement.
- `ApplicationBranding`: White-label configuration (colors, logos, card titles, signup/forgot flags).
- `Organization`: Tenant workspace linked optionally to a B2B `Application`.
- `Membership` & `OrganizationInvitation`: User tenant role, department, and `allowedServices`.
- `Service`: Registered department/service (`serviceKey`, unique `appname`, URLs, access policy).
- `ServiceAccess`: Granular normalized grant/revocation table per `(serviceId, userId)`.
- `OAuthClient` & `ApplicationCredential`: Registered clients with `appname` alias, redirect/logout URIs, and SHA-256 hashed `ih_sk_test_*` credentials.
- `OAuthAuthorizationCode`, `OAuthConsent`, `OAuthRefreshToken`: PKCE authorization codes, user consent grants, and rotating single-use refresh tokens.
- `ApplicationSession`: Per-client session isolation with UA metadata (`deviceName`, `browser`, `os`).
- `DatabaseSyncQueue` & `AuditLog`: Durable synchronization tracking and immutable audit events.

## Non-Destructive Migrations

Apply schema extensions safely without dropping user tables via:

```bash
pnpm db:generate
pnpm db:migrate
```
