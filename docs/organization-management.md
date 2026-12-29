# Organization & Employee Management

## Creating & Extending a B2B Suite

From an application's dashboard (`/apps/[applicationId]/services`), an `OWNER` or `ADMIN` can register additional connected services:

- **Service name & key** (e.g., `Neon HRM` / `hrm`)
- **Service identifier (`appname`)** (e.g., `NEON-HRM`)
- **Application, redirect, and post-logout URLs**
- **Access policy** (`RBAC` for explicit permission matrix vs `ALL_MEMBERS`)
- **Client type** (`CONFIDENTIAL` with `IAM_SECRET_KEY` or `PUBLIC` PKCE-only)

Each service receives an independent `OAuthClient` and isolated credential hashes so no single secret spans unrelated departments.

## Employee Service Access Matrix

At `/apps/[applicationId]/users`:

- Add existing IdentityHub users immediately or create pending `OrganizationInvitation` tokens.
- Assign tenant roles (`OWNER`, `ADMIN`, `MEMBER`, `VIEWER`) and departments.
- Toggle individual service checkboxes per employee (`Main`, `HRM`, `Finance`, etc.).
- Changes atomically persist `Membership.allowedServices` and normalized `ServiceAccess` records across PostgreSQL and MongoDB, and revoke any active `ApplicationSession` or `OAuthRefreshToken` belonging to newly revoked services.
