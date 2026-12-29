import { describe, it, expect } from 'vitest';
import crypto from 'crypto';
// Test compiled @identityhub/node SDK package output directly
import { IdentityHub } from '../../../../packages/identityhub-node/dist/index.js';

function signRs256Jwt(payload: Record<string, unknown>, privateKey: crypto.KeyObject, kid: string): string {
  const header = Buffer.from(JSON.stringify({ alg: 'RS256', typ: 'JWT', kid })).toString('base64url');
  const body = Buffer.from(JSON.stringify(payload)).toString('base64url');
  const sig = crypto.sign('RSA-SHA256', Buffer.from(`${header}.${body}`), privateKey).toString('base64url');
  return `${header}.${body}.${sig}`;
}

describe('@identityhub/node SDK Unit Verification', () => {
  it('generates PKCE S256 authorization URL preserving appname and verifies RS256 JWT + JWKS cleanly', async () => {
    const { publicKey, privateKey } = crypto.generateKeyPairSync('rsa', { modulusLength: 2048 });
    const jwk = { ...(publicKey.export({ format: 'jwk' }) as Record<string, unknown>), kid: 'sdk-test-kid', use: 'sig', alg: 'RS256' };

    const mockFetch: typeof fetch = async (input) => {
      const url = typeof input === 'string' ? input : input.toString();
      if (url.endsWith('/.well-known/jwks.json')) {
        return new Response(JSON.stringify({ keys: [jwk] }), { status: 200 });
      }
      return new Response(JSON.stringify({ success: false }), { status: 404 });
    };

    const sdk = new IdentityHub({
      secretKey: 'ih_sk_test_dummy_for_unit_test',
      identityUrl: 'http://localhost:5000/oauth/authorize?appname=NEON-FINANCE',
      clientId: 'neon-finance',
      fetchImpl: mockFetch,
    });

    const auth = sdk.createAuthorizationUrl({
      redirectUri: 'http://localhost:5175/api/auth/callback',
      org: 'neon',
    });
    const parsedUrl = new URL(auth.url);
    expect(parsedUrl.searchParams.get('appname')).toBe('NEON-FINANCE');
    expect(parsedUrl.searchParams.get('code_challenge_method')).toBe('S256');
    expect(parsedUrl.searchParams.get('state')).toBe(auth.state);
    expect(parsedUrl.searchParams.get('nonce')).toBe(auth.nonce);

    const nowSec = Math.floor(Date.now() / 1000);
    const validJwt = signRs256Jwt(
      {
        sub: 'user-1',
        iss: 'http://localhost:5000',
        aud: 'neon-finance',
        exp: nowSec + 300,
        iat: nowSec,
        nonce: auth.nonce,
        allowed_services: ['main', 'finance'],
      },
      privateKey,
      'sdk-test-kid'
    );

    const verified = await sdk.verifyToken(validJwt, {
      expectedAudience: 'neon-finance',
      expectedNonce: auth.nonce,
    });
    expect(verified.sub).toBe('user-1');
    expect(sdk.hasPermission(verified, 'finance')).toBe(true);
    expect(sdk.hasPermission(verified, 'hrm')).toBe(false);

    await expect(
      sdk.verifyToken(validJwt, { expectedAudience: 'wrong-audience' })
    ).rejects.toThrow(/audience/i);
  });
});
