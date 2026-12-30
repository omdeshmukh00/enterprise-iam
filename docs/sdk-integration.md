# SDK Integration Guide

IdentityHub provides two workspace packages under `packages/`: `@identityhub/node` and `@identityhub/react`.

## Node.js Backend SDK (`@identityhub/node`)

Configure with just two server environment variables:

```env
IAM_SECRET_KEY=ih_sk_test_<your_service_secret>
IAM_IDENTITY_URL=http://localhost:5000/oauth/authorize?appname=TESTING-P1-MAIN
```

```ts
import { IdentityHub } from '@identityhub/node';

const identity = new IdentityHub({
  secretKey: process.env.IAM_SECRET_KEY!,
  identityUrl: process.env.IAM_IDENTITY_URL!,
});

// 1. Start OAuth 2.0 PKCE S256 login flow
const auth = identity.createAuthorizationUrl({
  redirectUri: 'http://localhost:5173/api/auth/callback',
});

// 2. Exchange authorization code, validate state/nonce, and verify RS256 JWKS signature
const result = await identity.handleCallback({
  code,
  codeVerifier: pkce.codeVerifier,
  redirectUri: 'http://localhost:5173/api/auth/callback',
  state,
  expectedState: pkce.state,
  expectedNonce: pkce.nonce,
});

// 3. Enforce live permissions & handle isolated service logout
const allowed = identity.hasPermission(result.claims, 'finance');
await identity.logout({ userId: result.claims.sub });
```

## React Frontend SDK (`@identityhub/react`)

Never place `IAM_SECRET_KEY` in React client code or `NEXT_PUBLIC_*` / `VITE_*` variables.

```tsx
import {
  IdentityHubProvider,
  SignInButton,
  UserButton,
  SignedIn,
  SignedOut,
} from '@identityhub/react';

export function App({ children }: { children: React.ReactNode }) {
  return (
    <IdentityHubProvider>
      <nav>
        <SignedOut><SignInButton /></SignedOut>
        <SignedIn><UserButton /></SignedIn>
      </nav>
      {children}
    </IdentityHubProvider>
  );
}
```
