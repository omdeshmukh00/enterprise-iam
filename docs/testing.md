# Testing Strategy & Verification

## Automated Backend Suite (`Vitest` + `Supertest`)

Run full backend verification:

```bash
pnpm test
```

Coverage across `apps/identity-server/tests/`:

- **Authentication**: Registration, duplicate email guard, username & password login, Email OTP lifecycle (valid, invalid, expired, 5-attempt lockout), TOTP enrollment/challenge/replay protection, recovery codes, Google OAuth mock w/ MFA non-bypass, email verification, and password reset.
- **Dual-Role & RBAC**: Platform `ADMIN` acting as developer while strictly isolated from unrelated private tenants; non-admin denied platform admin routes.
- **Application & Service Management**: Consumer & B2B creation, auth config persistence & anti-lockout rules, multi-service registration, credential rotation/revocation, redirect URI checks, and branding sanitization.
- **SSO & Session Isolation**: Neon Employee -> silent Neon Finance SSO, Neon HRM denied cleanly, mid-session service permission revocation, isolated app logout vs global logout.
- **Dual-Database Resilience**: Simulated PostgreSQL failure/timeouts, MongoDB failover auth & writes, persistent queue hydration, recovery replay (`lastSyncAt`), tombstone preservation, and single-use authorization code replay protection across failovers.

## Browser Verification (`Playwright`)

Playwright verifies multi-port UI flows across ports `3000`, `3001`, `3002`, `5173`, and `5174`:

- Light SaaS design parity (`#F6F6F6` background, `#FFFFFF` cards, `.application-grid-background`, `#6C47FF` accents)
- Dedicated `/apps/new` onboarding with live `HostedAuthCard` preview & B2B organization setup
- Application dashboard (`Ctrl+K`, framework snippet copy, Employee permission checkboxes, credentials)
- Real B2B bidirectional SSO across Testing Portal 1 (`:5173`) and Testing Portal 2 (`:5174`), with zero uncaught console errors.
