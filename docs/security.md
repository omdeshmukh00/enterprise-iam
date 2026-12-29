# Security Architecture & Controls

IdentityHub enforces defense-in-depth authentication and authorization checks strictly on the identity server.

## Applied Controls

- **Password Hashing**: Argon2id with parameterized memory cost, iterations, and parallelism.
- **MFA & Secret Encryption**: TOTP shared secrets are encrypted at rest with AES-256-GCM (`APP_ENCRYPTION_KEY`). Replay protection compares step counters (`totpLastUsedStep`) atomically. Eight single-use backup recovery codes (`XXXX-XXXX`) are SHA-256 hashed.
- **OTP Hardening**: Single-use 6-digit login OTPs use SHA-256 hashes, expire quickly, and enforce a maximum 5-attempt cap before invalidation.
- **Asymmetric OIDC Tokens (`RS256`)**: Access and ID tokens carry short TTLs, `iss`, `aud`, `exp`, and `nonce`, verifiable via `/.well-known/jwks.json`. Decoding a JWT without RS256 signature verification is never treated as sufficient.
- **Mandatory PKCE `S256` & Exact Redirect Matching**: Unregistered redirect URIs reject with `400` without redirecting; plain or missing PKCE challenges are rejected.
- **Credential Hygiene**: Application secrets (`ih_sk_test_...`) are CSPRNG-generated, masked (`secretMask`), SHA-256 hashed before storage, and displayed only at creation or rotation. Secrets are rejected if passed in query parameters and are excluded from log output via logger key redaction.
- **CSRF, XSS & CORS**: Mutating cookie-authenticated requests require `X-IdentityHub-Client: true`; strict origin allowlist governs CORS; white-label branding rejects `<script>` / SVG data URIs and arbitrary CSS injection.
- **Tenant & Admin Separation**: Platform `ADMIN`s cannot read raw passwords, TOTP secrets, or previously generated client secrets, and never gain automatic entry into unrelated private organizations.
