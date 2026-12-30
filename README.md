# IdentityHub — Multi-Tenant Enterprise IAM & SSO Platform

IdentityHub is an enterprise-grade, white-label Identity-as-a-Service (IDaaS) monorepo featuring Clerk-inspired developer onboarding, multi-tenant B2B service access control, isolated SSO sessions, TypeScript SDKs (`@identityhub/node` and `@identityhub/react`), and dual-database PostgreSQL + MongoDB failover resilience.

## Applications & Ports

| Application | Port | Purpose |
|-------------|------|---------|
| Administrative Console (`apps/admin-console`) | `3000` | Restricted platform owner governance & Dual-DB telemetry |
| IdentityHub Web (`apps/web`) | `3001` | SaaS landing page, developer docs & hosted white-label SSO |
| Developer Dashboard (`apps/dashboard`) | `3002` | Clerk-style application builder, service matrix & connected apps |
| Central Identity Server (`apps/identity-server`) | `5000` | Express OAuth 2.0, RS256 OIDC, Argon2id & Dual-DB engine |
| Testing Portal 1 (`apps/portal-1`) | `5173` | Primary workspace portal (`TESTING-P1-MAIN`) |
| Testing Portal 2 (`apps/portal-2`) | `5174` | Connected secondary portal (`TESTING-P2-C`) |

## Workspace SDKs & Packages

- `@identityhub/shared-types` (`packages/shared-types`): Shared TypeScript contracts across backend, portals, and SDKs.
- `@identityhub/ui` (`packages/ui`): Shared light-mode design system (`#F6F6F6`, `#FFFFFF`, `#6C47FF`), `HostedAuthCard`, and UI primitives.
- `@identityhub/node` (`packages/identityhub-node`): Server SDK for `IAM_SECRET_KEY` + `IAM_IDENTITY_URL` PKCE OAuth 2.0 / OIDC verification & isolated app logout.
- `@identityhub/react` (`packages/identityhub-react`): Browser React hooks & UI primitives (`<IdentityHubProvider>`, `<SignInButton>`, `<UserButton>`, `<SignedIn>`, `<SignedOut>`, `useUser()`, `useAuth()`).

## Quick Start

### 1. Install dependencies & configure `.env`

Copy `.env.example` into `.env` files inside `apps/identity-server`, `apps/admin-console`, `apps/web`, `apps/dashboard`, `apps/portal-1`, and `apps/portal-2`:

```bash
pnpm install
```

### 2. Generate Prisma client, apply non-destructive schema migration & seed Dual-DB

```bash
pnpm db:generate
pnpm db:migrate
pnpm seed
```

Seeded development accounts (see `scripts/seed-database.ts`):
- Platform Admin & Neon Owner (`ADMIN` + `OWNER`): `admin@example.com` (password from `INITIAL_ADMIN_PASSWORD`)
- Neon Employee X (`Finance` department — `main`, `finance`): `finance@neon.example.com` / `NeonUser123!`
- Neon Employee Y (`HR` department — `main`, `hrm`): `hrm@neon.example.com` / `NeonUser123!`

### 3. Typecheck, Build, Test & Run

```bash
pnpm typecheck
pnpm build
pnpm test
pnpm dev
```

## Documentation Index

Comprehensive architectural and security guides live inside [`docs/`](./docs/architecture.md):

- [Architecture](./docs/architecture.md)
- [Authentication Flow](./docs/authentication-flow.md)
- [Authorization Model](./docs/authorization-model.md)
- [Database Schema](./docs/database-schema.md)
- [Database Failover](./docs/database-failover.md)
- [Application Onboarding](./docs/application-onboarding.md)
- [Organization Management](./docs/organization-management.md)
- [SSO Integration](./docs/sso-integration.md)
- [SDK Integration](./docs/sdk-integration.md)
- [API Reference](./docs/api-reference.md)
- [Environment Variables](./docs/environment-variables.md)
- [Security Controls](./docs/security.md)
- [Testing Guide](./docs/testing.md)
- [Deployment Guide](./docs/deployment.md)
