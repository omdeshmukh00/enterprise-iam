"use strict";
var __importDefault = (this && this.__importDefault) || function (mod) {
    return (mod && mod.__esModule) ? mod : { "default": mod };
};
Object.defineProperty(exports, "__esModule", { value: true });
exports.IdentityHub = exports.IdentityHubError = void 0;
const crypto_1 = __importDefault(require("crypto"));
class IdentityHubError extends Error {
    code;
    status;
    constructor(message, code = 'IDENTITYHUB_ERROR', status = 401) {
        super(message);
        this.name = 'IdentityHubError';
        this.code = code;
        this.status = status;
    }
}
exports.IdentityHubError = IdentityHubError;
function toBase64Url(buf) {
    return buf.toString('base64').replace(/\+/g, '-').replace(/\//g, '_').replace(/=+$/g, '');
}
class IdentityHub {
    secretKey;
    identityUrl;
    baseUrl;
    defaultClientId;
    defaultAppname;
    fetchFn;
    jwksCache = null;
    resolvedClientCache = null;
    constructor(options) {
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
            throw new IdentityHubError('identityUrl must include client_id or appname query parameter.', 'CONFIG_ERROR', 500);
        }
    }
    getIssuerUrl() {
        return this.baseUrl;
    }
    async resolveClientMetadata() {
        if (this.resolvedClientCache)
            return this.resolvedClientCache;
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
                const json = (await res.json());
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
    createAuthorizationUrl(options) {
        const state = options.state || toBase64Url(crypto_1.default.randomBytes(16));
        const nonce = options.nonce || toBase64Url(crypto_1.default.randomBytes(16));
        const codeVerifier = toBase64Url(crypto_1.default.randomBytes(32));
        const codeChallenge = toBase64Url(crypto_1.default.createHash('sha256').update(codeVerifier).digest());
        const authUrl = new URL(`${this.baseUrl}/oauth/authorize`);
        if (this.defaultAppname) {
            authUrl.searchParams.set('appname', this.defaultAppname);
        }
        else if (this.defaultClientId) {
            authUrl.searchParams.set('client_id', this.defaultClientId);
        }
        authUrl.searchParams.set('redirect_uri', options.redirectUri);
        authUrl.searchParams.set('response_type', 'code');
        authUrl.searchParams.set('scope', options.scope || 'openid profile email');
        authUrl.searchParams.set('state', state);
        authUrl.searchParams.set('nonce', nonce);
        authUrl.searchParams.set('code_challenge', codeChallenge);
        authUrl.searchParams.set('code_challenge_method', 'S256');
        if (options.org)
            authUrl.searchParams.set('org', options.org);
        if (options.prompt)
            authUrl.searchParams.set('prompt', options.prompt);
        return { url: authUrl.toString(), state, nonce, codeVerifier };
    }
    async getJwksKeys() {
        const now = Date.now();
        if (this.jwksCache && now - this.jwksCache.fetchedAt < 5 * 60_000) {
            return this.jwksCache.keys;
        }
        const res = await this.fetchFn(`${this.baseUrl}/.well-known/jwks.json`);
        if (!res.ok) {
            throw new IdentityHubError('Failed to fetch JWKS keys from IdentityHub.', 'JWKS_FETCH_FAILED', 502);
        }
        const json = (await res.json());
        const keys = Array.isArray(json.keys) ? json.keys : [];
        this.jwksCache = { fetchedAt: now, keys };
        return keys;
    }
    async verifyToken(token, options) {
        const parts = token.split('.');
        if (parts.length !== 3) {
            throw new IdentityHubError('Malformed JWT token.', 'INVALID_TOKEN', 401);
        }
        const [encodedHeader, encodedPayload, encodedSig] = parts;
        let header;
        let claims;
        try {
            header = JSON.parse(Buffer.from(encodedHeader, 'base64url').toString('utf8'));
            claims = JSON.parse(Buffer.from(encodedPayload, 'base64url').toString('utf8'));
        }
        catch {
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
        const publicKey = crypto_1.default.createPublicKey({ key: jwk, format: 'jwk' });
        const sigValid = crypto_1.default.verify('RSA-SHA256', Buffer.from(`${encodedHeader}.${encodedPayload}`, 'utf8'), publicKey, Buffer.from(encodedSig, 'base64url'));
        if (!sigValid) {
            throw new IdentityHubError('Invalid JWT cryptographic signature.', 'INVALID_SIGNATURE', 401);
        }
        const nowSec = Math.floor(Date.now() / 1000);
        if (typeof claims.exp !== 'number' || claims.exp <= nowSec) {
            throw new IdentityHubError('Token has expired.', 'TOKEN_EXPIRED', 401);
        }
        if (claims.iss !== this.baseUrl) {
            throw new IdentityHubError(`Invalid token issuer: expected ${this.baseUrl}, received ${claims.iss}.`, 'INVALID_ISSUER', 401);
        }
        const expectedAud = options?.expectedAudience;
        if (expectedAud) {
            const audList = Array.isArray(claims.aud) ? claims.aud : [claims.aud];
            if (!audList.includes(expectedAud)) {
                throw new IdentityHubError(`Invalid token audience: expected ${expectedAud}.`, 'INVALID_AUDIENCE', 401);
            }
        }
        if (options?.expectedNonce && claims.nonce !== options.expectedNonce) {
            throw new IdentityHubError('OIDC nonce validation failed.', 'INVALID_NONCE', 401);
        }
        return claims;
    }
    async handleCallback(options) {
        if (options.expectedState !== undefined && options.state !== options.expectedState) {
            throw new IdentityHubError('OAuth state parameter mismatch.', 'STATE_MISMATCH', 400);
        }
        const meta = await this.resolveClientMetadata();
        const headers = {
            'Content-Type': 'application/json',
            Accept: 'application/json',
        };
        if (this.secretKey) {
            headers.Authorization = `Bearer ${this.secretKey}`;
        }
        const bodyPayload = {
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
        const tokenJson = (await res.json().catch(() => null));
        if (!res.ok || !tokenJson?.access_token || !tokenJson?.id_token) {
            throw new IdentityHubError(tokenJson?.error_description || tokenJson?.error || 'OAuth token exchange failed.', tokenJson?.error || 'TOKEN_EXCHANGE_FAILED', res.status || 400);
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
    async verifyLiveAccess(options) {
        if (!this.secretKey) {
            throw new IdentityHubError('IAM_SECRET_KEY is required to perform live server introspection.', 'MISSING_SECRET_KEY', 500);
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
        const json = (await res.json().catch(() => null));
        if (!res.ok || !json?.data) {
            return {
                active: false,
                error: json?.error?.message || `Verification rejected (${res.status})`,
            };
        }
        return json.data;
    }
    async getCurrentUser(accessToken) {
        const claims = await this.verifyToken(accessToken);
        if (!this.secretKey) {
            const uiRes = await this.fetchFn(`${this.baseUrl}/oidc/userinfo`, {
                headers: { Authorization: `Bearer ${accessToken}` },
            });
            if (!uiRes.ok) {
                return { active: false, error: `UserInfo failed with ${uiRes.status}` };
            }
            const ui = (await uiRes.json());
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
    async getSession(req) {
        const authHeader = req.headers?.authorization;
        const rawBearer = Array.isArray(authHeader) ? authHeader[0] : authHeader;
        if (rawBearer && rawBearer.startsWith('Bearer ')) {
            const token = rawBearer.slice(7).trim();
            const verified = await this.getCurrentUser(token);
            return verified.active ? verified : null;
        }
        return null;
    }
    hasPermission(claimsOrResult, permissionOrService) {
        if (!claimsOrResult)
            return false;
        const target = permissionOrService.toLowerCase();
        const services = 'allowedServices' in claimsOrResult && Array.isArray(claimsOrResult.allowedServices)
            ? claimsOrResult.allowedServices
            : 'allowed_services' in claimsOrResult && Array.isArray(claimsOrResult.allowed_services)
                ? claimsOrResult.allowed_services
                : [];
        return services.some((s) => s.toLowerCase() === target);
    }
    requireAuth(options) {
        return async (req, res, next) => {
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
            }
            catch (err) {
                res.status(401).json({
                    success: false,
                    error: err instanceof Error ? err.message : 'Unauthorized',
                });
            }
        };
    }
    async logout(options) {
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
        const json = (await res.json().catch(() => null));
        return { revokedCount: json?.data?.revokedCount ?? 0 };
    }
    async revokeAllSessions(options) {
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
        const json = (await res.json().catch(() => null));
        return { revokedCount: json?.data?.revokedCount ?? 0 };
    }
}
exports.IdentityHub = IdentityHub;
