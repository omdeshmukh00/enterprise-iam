# Application Onboarding Guide

The Developer Dashboard (`http://localhost:3002/apps/new`) provides a two-column interactive onboarding workflow inspired by Clerk.

## Onboarding Flow

### Consumer Applications

1. Select **Consumer** and customize the **Application Name** (updates live right-hand card preview).
2. Configure **Sign-in identifiers** (`Email address`, `Username`), **Authentication methods** (`Password`, `Email OTP`, `Authenticator TOTP`, `Continue with Google`), and MFA enforcement policies. Client-side and server-side Zod anti-lockout rules prevent unusable combinations.
3. Submit to mint an isolated `OAuthClient`, `ApplicationEnvironment`, `ApplicationAuthenticationConfig`, and initial `IAM_SECRET_KEY`.
4. Redirect directly to `/apps/[applicationId]/overview` with framework quickstart code (`Next.js`, `React`, `Node.js`, `JavaScript`, `Express.js`).

### B2B Organization Suites

1. Select **B2B** (`Organizations` multi-tenancy enabled automatically).
2. Customize sign-in identifiers and authentication options.
3. Configure **Organization Setup** (logo upload, organization name, auto-generated slug, primary portal service key) with live preview.
4. Creator automatically becomes the `OWNER` of the generated `Organization`, receives the main service (`Service` + `ServiceAccess`), and can add additional services (HRM, Finance, Inventory) from `/apps/[id]/services`.
