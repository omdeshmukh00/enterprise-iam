# Authorization Model

IdentityHub strictly decouples **Superadmin Portal governance** (`:3000`, `superadmin_users`), **regular developer/end-user accounts** (`:3001` / `:3002`, `users`), and **multi-tenant organization permissions** (`memberships` + `service_accesses`).

## Isolated Superadmin Portal (`superadmin_users`, Port `3000`)

Port `3000` authenticates exclusively via its standalone sign-in screen (`/login`) using `superadmin_users`, `superadmin_sessions`, and the isolated `identityhub_superadmin_session` cookie. It never shares sessions with `:3001` or `:3002`.

- `VIEWER`: Read-only access across stats, users, organizations, applications, OAuth clients, sessions, audit logs, database health telemetry, and `superadmin_users`. All mutations return `403`.
- `MANAGER`: Operational platform management (suspend/restore users, revoke user sessions, enable/disable organizations and OAuth clients, replay database sync queue). Cannot modify `superadmin_users`.
- `SUPERADMIN`: Full platform access including adding, promoting/demoting, suspending, revoking sessions for, and removing operators inside `superadmin_users` (with self-protection and last-active-`SUPERADMIN` guards).

Regular `users` (`:3001` / `:3002`) cannot log in to `:3000` or access `/admin/*` endpoints.

## Organization Roles (`TenantRole`)

- `OWNER`: Creator or top administrator of a B2B organization suite.
- `ADMIN`: Authorized to invite employees, manage service matrix permissions, and customize branding.
- `MEMBER` / `VIEWER`: Scoped organization members restricted exclusively to granted services.

## Service-Level Authorization (`ServiceAccess` + `allowedServices`)

Permission checks are enforced server-side (`AuthorizationService.assertServiceAccess`) across every lifecycle stage:

- `/oauth/authorize`
- `/oauth/consent`
- `/oauth/token` (`authorization_code` and `refresh_token`)
- `/oidc/userinfo`
- `/api/sdk/verify` (live introspection called on protected app requests)

Revoking a service checkbox or removing a user immediately revokes `ServiceAccess`, `allowedServices`, refresh tokens, and active `ApplicationSession` records for that client.
