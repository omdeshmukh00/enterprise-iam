import crypto from 'crypto';

export interface IdentityHubOptions {
  secretKey?: string;
  identityUrl: string;
  clientId?: string;
  appname?: string;
  fetchImpl?: typeof fetch;
}

export interface AuthorizationUrlResult {
  url: string;
  state: string;
  nonce: string;
  codeVerifier: string;
}

export interface VerifiedClaims {
  sub: string;
  iss: string;
  aud: string | string[];
  exp: number;
  iat: number;
  nonce?: string;
  email?: string;
  email_verified?: boolean;
  name?: string;
  given_name?: string;
  family_name?: string;
  picture?: string | null;
  role?: string;
  org_id?: string | null;
  org_slug?: string | null;
  org_role?: string | null;
  department?: string | null;
  allowed_services?: string[];
  appname?: string | null;
  [key: string]: unknown;
}

export interface CallbackResult {
  accessToken: string;
  idToken: string;
  refreshToken?: string;
  tokenType: string;
  expiresIn: number;
  claims: VerifiedClaims;
}

export interface SdkVerifyResult {
  active: boolean;
  userId?: string;
  clientId?: string;
  appname?: string | null;
  organizationId?: string | null;
  orgRole?: string | null;
  allowedServices?: string[];
  user?: {
    id: string;
    email: string;
    username?: string | null;
    avatarUrl?: string | null;
    firstName: string;
    lastName: string;
    role: string;
  };
  error?: string;
}

export class IdentityHubError extends Error {
  public readonly code: string;
  public readonly status: number;

  constructor(message: string, code = 'IDENTITYHUB_ERROR', status = 401) {
    super(message);
    this.name = 'IdentityHubError';
    this.code = code;
    this.status = status;
  }
}

interface JwkEntry {
  kid: string;
  kty: string;
  alg?: string;
  n?: string;
  e?: string;
  [key: string]: unknown;
}

function toBase64Url(buf: Buffer): string {
  return buf.toString('base64').replace(/\+/g, '-').replace(/\//g, '_').replace(/=+$/g, '');
}

export class IdentityHub {
  private readonly secretKey: string;
  private readonly identityUrl: string;
  private readonly baseUrl: string;
  private readonly defaultClientId: string | undefined;
  private readonly defaultAppname: string | undefined;
  private readonly fetchFn: typeof fetch;
  private jwksCache: { fetchedAt: number; keys: JwkEntry[] } | null = null;
  private resolvedClientCache: { clientId: string; appname?: string | null } | null = null;

  constructor(options: IdentityHubOptions) {
    if (!options?.identityUrl) {
      throw new IdentityHubError('IAM_IDENTITY_URL / identityUrl is required.', 'CONFIG_ERROR', 500);
    }

    this.secretKey = (options.secretKey || '').trim();
    this.identityUrl = options.identityUrl.trim();
    this.fetchFn = options.fetchImpl || globalThis.fetch.bind(globalThis);

    const parsed = new URL(this.identityUrl);
    this.baseUrl = parsed.origin;
    this.defaultClientId =
      options.clientId || parsed.searchParams.get('client_id') || undefined;
    this.defaultAppname =
      options.appname || parsed.searchParams.get('appname') || undefined;

    if (!this.defaultClientId && !this.defaultAppname) {
      throw new IdentityHubError(
        'identityUrl must include client_id or appname query parameter.',
        'CONFIG_ERROR',
        500
      );
    }
  }

  public getIssuerUrl(): string {
    return this.baseUrl;
  }

  public async resolveClientMetadata(): Promise<{ clientId: string; appname?: string | null }> {
    if (this.resolvedClientCache) return this.resolvedClientCache;
    if (this.defaultClientId) {
      this.resolvedClientCache = {
        clientId: this.defaultClientId,
        appname: this.defaultAppname ?? null,
      };
      return this.resolvedClientCache;
    }

    if (this.secretKey) {
      const res = await this.fetchFn(`${this.baseUrl}/api/sdk/client`, {
        headers: { Authorization: `Bearer ${this.secretKey}` },
      });
      if (res.ok) {
        const json = (await res.json()) as {
          data?: {
            clientId?: string;
            appname?: string | null;
            client?: { clientId: string; appname?: string | null };
          };
        };
        const resolved = json?.data?.client ?? json?.data;
        if (resolved?.clientId) {
          this.resolvedClientCache = {
            clientId: resolved.clientId,
            appname: resolved.appname ?? this.defaultAppname ?? null,
          };
          return this.resolvedClientCache;
        }
      }
    }

    return {
      clientId: this.defaultClientId || this.defaultAppname || '',
      appname: this.defaultAppname ?? null,
    };
  }

  public createAuthorizationUrl(options: {
    redirectUri: string;
    scope?: string;
    org?: string;
    prompt?: 'none' | 'login' | 'consent';
    state?: string;
    nonce?: string;
  }): AuthorizationUrlResult {
    const state = options.state || toBase64Url(crypto.randomBytes(16));
    const nonce = options.nonce || toBase64Url(crypto.randomBytes(16));
    const codeVerifier = toBase64Url(crypto.randomBytes(32));
    const codeChallenge = toBase64Url(crypto.createHash('sha256').update(codeVerifier).digest());

    const authUrl = new URL(`${this.baseUrl}/oauth/authorize`);
    if (this.defaultAppname) {
      authUrl.searchParams.set('appname', this.defaultAppname);
    } else if (this.defaultClientId) {
      authUrl.searchParams.set('client_id', this.defaultClientId);
    }
    authUrl.searchParams.set('redirect_uri', options.redirectUri);
    authUrl.searchParams.set('response_type', 'code');
    authUrl.searchParams.set('scope', options.scope || 'openid profile email');
    authUrl.searchParams.set('state', state);
    authUrl.searchParams.set('nonce', nonce);
    authUrl.searchParams.set('code_challenge', codeChallenge);
    authUrl.searchParams.set('code_challenge_method', 'S256');
    if (options.org) authUrl.searchParams.set('org', options.org);
    if (options.prompt) authUrl.searchParams.set('prompt', options.prompt);

    return { url: authUrl.toString(), state, nonce, codeVerifier };
  }

  private async getJwksKeys(): Promise<JwkEntry[]> {
    const now = Date.now();
    if (this.jwksCache && now - this.jwksCache.fetchedAt < 5 * 60_000) {
      return this.jwksCache.keys;
    }

    const res = await this.fetchFn(`${this.baseUrl}/.well-known/jwks.json`);
    if (!res.ok) {
      throw new IdentityHubError('Failed to fetch JWKS keys from IdentityHub.', 'JWKS_FETCH_FAILED', 502);
    }
    const json = (await res.json()) as { keys?: JwkEntry[] };
    const keys = Array.isArray(json.keys) ? json.keys : [];
    this.jwksCache = { fetchedAt: now, keys };
    return keys;
  }

  public async verifyToken(
    token: string,
    options?: { expectedAudience?: string; expectedNonce?: string }
  ): Promise<VerifiedClaims> {
    const parts = token.split('.');
    if (parts.length !== 3) {
      throw new IdentityHubError('Malformed JWT token.', 'INVALID_TOKEN', 401);
    }

    const [encodedHeader, encodedPayload, encodedSig] = parts;
    let header: { alg?: string; kid?: string };
    let claims: VerifiedClaims;
    try {
      header = JSON.parse(Buffer.from(encodedHeader, 'base64url').toString('utf8'));
      claims = JSON.parse(Buffer.from(encodedPayload, 'base64url').toString('utf8'));
    } catch {
      throw new IdentityHubError('Unable to decode JWT segments.', 'INVALID_TOKEN', 401);
    }

    if (header.alg !== 'RS256') {
      throw new IdentityHubError('Unsupported JWT signing algorithm.', 'INVALID_TOKEN_ALG', 401);
    }

    let keys = await this.getJwksKeys();
    let jwk = header.kid ? keys.find((k) => k.kid === header.kid) : keys[0];
    if (!jwk) {
      // Force JWKS refresh on key rotation miss
      this.jwksCache = null;
      keys = await this.getJwksKeys();
      jwk = header.kid ? keys.find((k) => k.kid === header.kid) : keys[0];
    }

    if (!jwk) {
      throw new IdentityHubError('No matching public signing key found in JWKS.', 'UNKNOWN_KID', 401);
    }

    const publicKey = crypto.createPublicKey({ key: jwk as any, format: 'jwk' });
    const sigValid = crypto.verify(
      'RSA-SHA256',
      Buffer.from(`${encodedHeader}.${encodedPayload}`, 'utf8'),
      publicKey,
      Buffer.from(encodedSig, 'base64url')
    );

    if (!sigValid) {
      throw new IdentityHubError('Invalid JWT cryptographic signature.', 'INVALID_SIGNATURE', 401);
    }

    const nowSec = Math.floor(Date.now() / 1000);
    if (typeof claims.exp !== 'number' || claims.exp <= nowSec) {
      throw new IdentityHubError('Token has expired.', 'TOKEN_EXPIRED', 401);
    }

    if (claims.iss !== this.baseUrl) {
      throw new IdentityHubError(
        `Invalid token issuer: expected ${this.baseUrl}, received ${claims.iss}.`,
        'INVALID_ISSUER',
        401
      );
    }

    const expectedAud = options?.expectedAudience;
    if (expectedAud) {
      const audList = Array.isArray(claims.aud) ? claims.aud : [claims.aud];
      if (!audList.includes(expectedAud)) {
        throw new IdentityHubError(
          `Invalid token audience: expected ${expectedAud}.`,
          'INVALID_AUDIENCE',
          401
        );
      }
    }

    if (options?.expectedNonce && claims.nonce !== options.expectedNonce) {
      throw new IdentityHubError('OIDC nonce validation failed.', 'INVALID_NONCE', 401);
    }

    return claims;
  }

  public async handleCallback(options: {
    code: string;
    codeVerifier: string;
    redirectUri: string;
    state?: string;
    expectedState?: string;
    expectedNonce?: string;
  }): Promise<CallbackResult> {
    if (options.expectedState !== undefined && options.state !== options.expectedState) {
      throw new IdentityHubError('OAuth state parameter mismatch.', 'STATE_MISMATCH', 400);
    }

    const meta = await this.resolveClientMetadata();
    const headers: Record<string, string> = {
      'Content-Type': 'application/json',
      Accept: 'application/json',
    };
    if (this.secretKey) {
      headers.Authorization = `Bearer ${this.secretKey}`;
    }

    const bodyPayload: Record<string, string> = {
      grant_type: 'authorization_code',
      code: options.code,
      redirect_uri: options.redirectUri,
      code_verifier: options.codeVerifier,
      ...(meta.clientId ? { client_id: meta.clientId } : {}),
      ...(this.defaultAppname ? { appname: this.defaultAppname } : {}),
    };

    const res = await this.fetchFn(`${this.baseUrl}/oauth/token`, {
      method: 'POST',
      headers,
      body: JSON.stringify(bodyPayload),
    });

    const tokenJson = (await res.json().catch(() => null)) as {
      access_token?: string;
      id_token?: string;
      refresh_token?: string;
      token_type?: string;
      expires_in?: number;
      error?: string;
      error_description?: string;
    } | null;

    if (!res.ok || !tokenJson?.access_token || !tokenJson?.id_token) {
      throw new IdentityHubError(
        tokenJson?.error_description || tokenJson?.error || 'OAuth token exchange failed.',
        tokenJson?.error || 'TOKEN_EXCHANGE_FAILED',
        res.status || 400
      );
    }

    const claims = await this.verifyToken(tokenJson.id_token, {
      expectedAudience: meta.clientId,
      expectedNonce: options.expectedNonce,
    });

    return {
      accessToken: tokenJson.access_token,
      idToken: tokenJson.id_token,
      refreshToken: tokenJson.refresh_token,
      tokenType: tokenJson.token_type || 'Bearer',
      expiresIn: tokenJson.expires_in ?? 900,
      claims,
    };
  }

  public async verifyLiveAccess(options: {
    accessToken?: string;
    userId?: string;
    serviceKey?: string;
  }): Promise<SdkVerifyResult> {
    if (!this.secretKey) {
      throw new IdentityHubError(
        'IAM_SECRET_KEY is required to perform live server introspection.',
        'MISSING_SECRET_KEY',
        500
      );
    }

    const res = await this.fetchFn(`${this.baseUrl}/api/sdk/verify`, {
      method: 'POST',
      headers: {
        Authorization: `Bearer ${this.secretKey}`,
        'Content-Type': 'application/json',
        Accept: 'application/json',
      },
      body: JSON.stringify({
        ...(options.accessToken ? { accessToken: options.accessToken } : {}),
        ...(options.userId ? { userId: options.userId } : {}),
        ...(options.serviceKey ? { serviceKey: options.serviceKey } : {}),
      }),
    });

    const json = (await res.json().catch(() => null)) as {
      success?: boolean;
      data?: SdkVerifyResult;
      error?: { message?: string; code?: string };
    } | null;

    if (!res.ok || !json?.data) {
      return {
        active: false,
        error: json?.error?.message || `Verification rejected (${res.status})`,
      };
    }
    return json.data;
  }

  public async getCurrentUser(accessToken: string): Promise<SdkVerifyResult> {
    const claims = await this.verifyToken(accessToken);
    if (!this.secretKey) {
      const uiRes = await this.fetchFn(`${this.baseUrl}/oidc/userinfo`, {
        headers: { Authorization: `Bearer ${accessToken}` },
      });
      if (!uiRes.ok) {
        return { active: false, error: `UserInfo failed with ${uiRes.status}` };
      }
      const ui = (await uiRes.json()) as Record<string, any>;
      return {
        active: true,
        userId: ui.sub || claims.sub,
        organizationId: ui.org_id ?? null,
        orgRole: ui.org_role ?? null,
        allowedServices: Array.isArray(ui.allowed_services) ? ui.allowed_services : [],
        user: {
          id: ui.sub || claims.sub,
          email: ui.email || claims.email || '',
          username: ui.preferred_username ?? null,
          avatarUrl: typeof ui.picture === 'string' ? ui.picture : claims.picture ?? null,
          firstName: ui.given_name || '',
          lastName: ui.family_name || '',
          role: ui.role || 'USER',
        },
      };
    }

    return this.verifyLiveAccess({ accessToken });
  }

  public async getSession(req: {
    headers?: Record<string, string | string[] | undefined>;
    cookies?: Record<string, string | undefined>;
  }): Promise<SdkVerifyResult | null> {
    const authHeader = req.headers?.authorization;
    const rawBearer = Array.isArray(authHeader) ? authHeader[0] : authHeader;
    if (rawBearer && rawBearer.startsWith('Bearer ')) {
      const token = rawBearer.slice(7).trim();
      const verified = await this.getCurrentUser(token);
      return verified.active ? verified : null;
    }
    return null;
  }

  public hasPermission(
    claimsOrResult: VerifiedClaims | SdkVerifyResult | null | undefined,
    permissionOrService: string
  ): boolean {
    if (!claimsOrResult) return false;
    const target = permissionOrService.toLowerCase();
    const services =
      'allowedServices' in claimsOrResult && Array.isArray(claimsOrResult.allowedServices)
        ? claimsOrResult.allowedServices
        : 'allowed_services' in claimsOrResult && Array.isArray(claimsOrResult.allowed_services)
        ? (claimsOrResult.allowed_services as string[])
        : [];
    return services.some((s) => s.toLowerCase() === target);
  }

  public requireAuth(options?: { serviceKey?: string }) {
    return async (
      req: { headers: Record<string, string | string[] | undefined>; [k: string]: any },
      res: { status: (code: number) => { json: (body: unknown) => void }; [k: string]: any },
      next: () => void
    ) => {
      try {
        const session = await this.getSession(req);
        if (!session || !session.active) {
          res.status(401).json({ success: false, error: 'Authentication required' });
          return;
        }
        if (options?.serviceKey && !this.hasPermission(session, options.serviceKey)) {
          res.status(403).json({
            success: false,
            error: `Permission required for service "${options.serviceKey}"`,
          });
          return;
        }
        req.identityUser = session;
        next();
      } catch (err) {
        res.status(401).json({
          success: false,
          error: err instanceof Error ? err.message : 'Unauthorized',
        });
      }
    };
  }

  public async logout(options: { userId: string }): Promise<{ revokedCount: number }> {
    if (!this.secretKey) {
      return { revokedCount: 0 };
    }
    const res = await this.fetchFn(`${this.baseUrl}/api/sdk/logout-app`, {
      method: 'POST',
      headers: {
        Authorization: `Bearer ${this.secretKey}`,
        'Content-Type': 'application/json',
        Accept: 'application/json',
      },
      body: JSON.stringify({ userId: options.userId }),
    });
    const json = (await res.json().catch(() => null)) as {
      data?: { revokedCount?: number };
    } | null;
    return { revokedCount: json?.data?.revokedCount ?? 0 };
  }

  public async revokeAllSessions(options: { userId: string }): Promise<{ revokedCount: number }> {
    if (!this.secretKey) {
      return { revokedCount: 0 };
    }
    const res = await this.fetchFn(`${this.baseUrl}/api/sdk/revoke-all`, {
      method: 'POST',
      headers: {
        Authorization: `Bearer ${this.secretKey}`,
        'Content-Type': 'application/json',
        Accept: 'application/json',
      },
      body: JSON.stringify({ userId: options.userId }),
    });
    const json = (await res.json().catch(() => null)) as {
      data?: { revokedCount?: number };
    } | null;
    return { revokedCount: json?.data?.revokedCount ?? 0 };
  }
}
