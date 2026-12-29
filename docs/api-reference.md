# IdentityHub REST & OIDC API Reference

Base URL: `http://localhost:5000` (proxied at `/api/idp/*` from ports `3000`, `3001`, and `3002`).
Mutating endpoints require `X-IdentityHub-Client: true` for CSRF defense unless carrying `Authorization: Bearer <IAM_SECRET_KEY>`.

## Authentication (`/auth/*`)

- `POST /auth/register`: Register with `firstName`, `lastName`, optional `username`, `email`, `password`, `confirmPassword`, optional `setupTotp`.
- `POST /auth/login`: Login with `identifier` (email or username) + `password` (+ optional `totpCode`, `clientId`, `appname`).
- `POST /auth/otp/send` & `POST /auth/otp/verify`: Single-use 6-digit email OTP (5-attempt cap).
- `POST /auth/totp/setup`, `confirm`, `confirm-signup`, `challenge`, `verify`, `recovery-codes`, `disable`.
- `GET /auth/google`, `GET /auth/google/callback`, `POST /auth/google/mock`.
- `GET /auth/me`, `POST /auth/logout`, `POST /auth/logout-all`.
- `POST /auth/verify-email`, `POST /auth/resend-verification`, `POST /auth/forgot-password`, `POST /auth/reset-password`.

## Developer Applications (`/api/applications/*`)

- `GET /api/applications`, `POST /api/applications`
- `GET /api/applications/:id`, `PATCH /api/applications/:id`, `DELETE /api/applications/:id`
- `PUT /api/applications/:id/authentication`, `PUT /api/applications/:id/branding`, `PUT /api/applications/:id/redirects`
- `POST /api/applications/:id/credentials`, `POST /api/applications/:id/credentials/:credId/rotate`, `DELETE /api/applications/:id/credentials/:credId`
- `POST /api/applications/:id/services`, `PATCH /api/applications/:id/services/:serviceId`
- `GET /api/applications/:id/users`, `POST /api/applications/:id/users/invite`, `PUT /api/applications/:id/users/:userId/services`, `DELETE /api/applications/:id/users/:userId`
- `DELETE /api/applications/:id/sessions/:sessionId`

## OAuth 2.0, OIDC & SDK

- `GET /oauth/authorize`, `POST /oauth/consent`, `POST /oauth/token`, `POST /oauth/app-logout`, `POST /oauth/revoke`
- `GET /.well-known/openid-configuration`, `GET /.well-known/jwks.json`, `GET /oidc/userinfo`
- `GET /api/public/branding?org=&client_id=&appname=&app_id=`
- `GET /api/health`
- `GET /api/sdk/client`, `POST /api/sdk/verify`, `POST /api/sdk/logout-app` (Bearer `IAM_SECRET_KEY`)
- `GET /api/user/connected-apps`, `DELETE /api/user/connected-apps/:clientId`

## Administrative (`/admin/*`, `ADMIN` role only)

- `GET /admin/stats`, `GET /admin/users`, `PATCH /admin/users/:id/status`, `PATCH /admin/users/:id/role`, `POST /admin/users/:id/revoke-sessions`
- `GET /admin/organizations`, `PATCH /admin/organizations/:id/status`, `GET /admin/applications`, `GET /admin/clients`, `PATCH /admin/clients/:clientId/status`, `GET /admin/sessions`, `GET /admin/audit-logs`, `POST /admin/database/sync`
