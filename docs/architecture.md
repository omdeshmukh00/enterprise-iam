# IdentityHub System Architecture

IdentityHub is a multi-tenant Identity-as-a-Service (IDaaS) monorepo modeled around a centralized OpenID Connect / OAuth 2.0 Identity Provider coordinated across multiple portals and client applications.

## Monorepo Layout

```text
enterprise-iam/
├── apps/
│   ├── identity-server/    # Port 5000: Express, Prisma, Dual-DB, RS256 OIDC & OAuth 2.0 engine
│   ├── admin-console/      # Port 3000: Restricted Super-Admin Platform Governance Console
│   ├── web/                # Port 3001: Public SaaS Landing, Hosted White-Label SSO & Consent
│   ├── dashboard/          # Port 3002: Developer & User Self-Serve Portal
│   ├── portal-1/           # Port 5173: Testing Portal 1 (TESTING-P1-MAIN)
│   └── portal-2/           # Port 5174: Testing Portal 2 (TESTING-P2-C)
├── packages/
│   ├── shared-types/       # Shared TypeScript interfaces (@identityhub/shared-types)
│   ├── ui/                 # Shared light-mode design system & HostedAuthCard (@identityhub/ui)
│   ├── identityhub-node/   # Node.js server SDK (@identityhub/node)
│   └── identityhub-react/  # React client SDK (@identityhub/react)
├── scripts/                # Schema migration & idempotent dual-DB seed scripts
└── docs/                   # Architectural, security, SDK, and operations guides
```

## Port Topology & Reverse Proxy Cookie Model

- Next.js applications (`3000`, `3001`, `3002`) proxy `/api/idp/:path*` to `http://localhost:5000/:path*` via `next.config.mjs` `rewrites()`.
- The central SSO cookie (`identityhub_sso_session`, `HttpOnly`, `SameSite=Lax`, `Path=/`) lives strictly at the Identity Server without duplicating session stores inside Next.js.
- Downstream portal apps (`5173` Testing Portal 1, `5174` Testing Portal 2) maintain isolated local application session cookies (`portal1_session`, `portal2_session`) paired with `ApplicationSession` records in IdentityHub.
