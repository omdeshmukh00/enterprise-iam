import { env } from '../config/env.js';
import { ResilientStore } from '../db/resilientStore.js';
import { generateSecureToken, hashToken } from '../utils/tokens.js';
import { verifyCodeChallenge } from '../crypto/pkce.js';
import { signJwt } from '../crypto/jwt.js';
import { ClientService } from './client.service.js';
import { AuthorizationService } from './authorization.service.js';
import { SessionService } from './session.service.js';
import { AuditService } from './audit.service.js';
import { BadRequestError, UnauthorizedError, ForbiddenError } from '../utils/errors.js';
import { AppServiceUser, OAuthClient, User } from '@prisma/client';

export interface AuthorizeRequestParams {
  clientId: string;
  redirectUri: string;
  responseType: string;
  scope?: string;
  state?: string;
  codeChallenge?: string;
  codeChallengeMethod?: string;
  nonce?: string;
  prompt?: string;
}

export interface TokenExchangeParams {
  grantType: string;
  clientId: string;
  clientSecret?: string;
  code?: string;
  redirectUri?: string;
  codeVerifier?: string;
  refreshToken?: string;
}

export class OAuthService {
  public static async validateAuthorizeRequest(params: AuthorizeRequestParams): Promise<{
    client: OAuthClient;
    scopes: string[];
  }> {
    const { clientId, redirectUri, responseType, scope, codeChallenge, codeChallengeMethod } = params;

    const client = await ClientService.validateClient(clientId);

    if (!ClientService.validateRedirectUri(client, redirectUri)) {
      throw new BadRequestError(
        `Redirect URI '${redirectUri}' is not registered for client '${client.clientId}'.`,
        'invalid_redirect_uri'
      );
    }

    if (responseType !== 'code') {
      throw new BadRequestError(
        `Unsupported response_type '${responseType}'. Only 'code' is supported.`,
        'unsupported_response_type'
      );
    }

    if (!codeChallenge) {
      throw new BadRequestError('code_challenge is required for PKCE.', 'invalid_request');
    }

    if (codeChallengeMethod !== 'S256') {
      throw new BadRequestError(
        `code_challenge_method '${codeChallengeMethod}' is invalid. Only 'S256' is permitted.`,
        'invalid_request'
      );
    }

    const requestedScopes = scope
      ? scope.split(' ').map((s) => s.trim()).filter(Boolean)
      : ['openid', 'profile', 'email'];

    if (!ClientService.validateScopes(client, requestedScopes)) {
      throw new BadRequestError('One or more requested scopes are not allowed for this client.', 'invalid_scope');
    }

    return { client, scopes: requestedScopes };
  }

  public static async createAuthorizationCode(options: {
    clientId: string;
    userId?: string | null;
    appUserId?: string | null;
    redirectUri: string;
    codeChallenge: string;
    codeChallengeMethod: string;
    scopes: string[];
    nonce?: string;
  }): Promise<string> {
    const rawCode = generateSecureToken(32);
    const codeHash = hashToken(rawCode);
    const expiresAt = new Date(Date.now() + 5 * 60 * 1000);

    await ResilientStore.oauthCodes.create({
      codeHash,
      clientId: options.clientId,
      userId: options.appUserId ? null : options.userId ?? null,
      appUserId: options.appUserId ?? null,
      redirectUri: options.redirectUri,
      codeChallenge: options.codeChallenge,
      codeChallengeMethod: options.codeChallengeMethod || 'S256',
      scopes: options.scopes,
      nonce: options.nonce || null,
      expiresAt,
    });

    return rawCode;
  }

  private static async buildTokenResponse(options: {
    user?: User | null;
    appUser?: AppServiceUser | null;
    client: OAuthClient;
    scopes: string[];
    nonce?: string | null;
    ipAddress?: string;
    userAgent?: string;
    centralSessionId?: string | null;
    issueRefreshToken?: boolean;
  }) {
    const { user, appUser, client, scopes, nonce, ipAddress, userAgent, centralSessionId } = options;
    const isAppUser = Boolean(appUser);
    const actor = appUser ?? user;
    if (!actor) {
      throw new UnauthorizedError('Actor account is missing.', 'INVALID_GRANT');
    }

    let orgClaims: Record<string, unknown> = {};
    if (appUser) {
      const { organization, allowedServices } = await AuthorizationService.assertAppServiceAccess(
        appUser,
        client,
        { ipAddress, userAgent }
      );
      if (organization) {
        orgClaims = {
          org_id: organization.id,
          org_slug: organization.slug,
          org_role: appUser.role,
          department: appUser.department ?? null,
          allowed_services: allowedServices,
        };
      }
    } else if (user) {
      const { organization, membership, allowedServices } = await AuthorizationService.assertServiceAccess(
        user,
        client,
        { ipAddress, userAgent }
      );
      if (organization && membership) {
        orgClaims = {
          org_id: organization.id,
          org_slug: organization.slug,
          org_role: membership.role,
          department: membership.department ?? null,
          allowed_services: allowedServices,
        };
      }
    }

    const appSession = await SessionService.createApplicationSession({
      userId: isAppUser ? null : actor.id,
      appUserId: isAppUser ? actor.id : null,
      clientId: client.clientId,
      applicationId: client.applicationId,
      centralSessionId: centralSessionId ?? null,
      ipAddress,
      userAgent,
    });

    const scopeString = scopes.join(' ');
    const issuer = process.env.OIDC_ISSUER || env.APP_BASE_URL || 'http://localhost:5000';
    const accessExpiresIn = 900;
    const subjectId = String(actor.id);
    const userEmail = String(actor.email);
    const userNameClaim = actor.username ? String(actor.username) : null;
    const userEmailVerified = Boolean(actor.emailVerified);
    const userFirstName = String(actor.firstName || '');
    const userLastName = String(actor.lastName || '');
    const userRoleClaim = String(actor.role);
    const accountType = isAppUser ? 'APP_SERVICE_USER' : 'USER';

    const accessToken = signJwt(
      {
        sub: subjectId,
        account_type: accountType,
        client_id: client.clientId,
        appname: client.appname ?? null,
        application_id: client.applicationId ?? null,
        app_sid: appSession.id,
        scope: scopeString,
        email: userEmail,
        username: userNameClaim,
        role: userRoleClaim,
        ...orgClaims,
      },
      {
        issuer,
        audience: 'identityhub-api',
        expiresInSeconds: accessExpiresIn,
      }
    );

    const idExpiresIn = 300;
    const idToken = signJwt(
      {
        sub: subjectId,
        account_type: accountType,
        email: userEmail,
        username: userNameClaim,
        email_verified: userEmailVerified,
        name: `${userFirstName} ${userLastName}`.trim(),
        given_name: userFirstName,
        family_name: userLastName,
        picture: actor.avatarUrl ? String(actor.avatarUrl) : null,
        role: userRoleClaim,
        app_sid: appSession.id,
        appname: client.appname ?? null,
        application_id: client.applicationId ?? null,
        ...orgClaims,
      },
      {
        issuer,
        audience: client.clientId,
        expiresInSeconds: idExpiresIn,
        nonce: nonce || undefined,
      }
    );

    let refreshToken: string | undefined;
    if (options.issueRefreshToken !== false) {
      refreshToken = `ih_rt_${generateSecureToken(32)}`;
      await ResilientStore.oauthRefreshTokens.create({
        tokenHash: hashToken(refreshToken),
        clientId: client.clientId,
        userId: isAppUser ? null : actor.id,
        appUserId: isAppUser ? actor.id : null,
        scopes,
        expiresAt: new Date(Date.now() + 30 * 24 * 60 * 60 * 1000),
      });
    }

    await AuditService.logEvent({
      ...(isAppUser ? { actorAppUserId: actor.id } : { actorUserId: actor.id }),
      action: 'OAUTH_TOKEN_ISSUED',
      resourceType: 'OAUTH_CLIENT',
      resourceId: client.clientId,
      status: 'SUCCESS',
      ipAddress,
      userAgent,
      metadata: { clientId: client.clientId, scopes, appSessionId: appSession.id, accountType },
    });

    return {
      access_token: accessToken,
      id_token: idToken,
      ...(refreshToken ? { refresh_token: refreshToken } : {}),
      token_type: 'Bearer',
      expires_in: accessExpiresIn,
      scope: scopeString,
      app_session_id: appSession.id,
    };
  }

  public static async exchangeAuthorizationCode(
    params: TokenExchangeParams,
    ipAddress?: string,
    userAgent?: string,
    centralSessionId?: string | null
  ): Promise<{
    access_token: string;
    id_token: string;
    refresh_token?: string;
    token_type: string;
    expires_in: number;
    scope: string;
    app_session_id: string;
  }> {
    const { grantType, clientId, clientSecret, code, redirectUri, codeVerifier, refreshToken } = params;

    if (grantType === 'refresh_token') {
      return this.refreshAccessToken(
        { clientId, clientSecret, refreshToken: refreshToken || '' },
        ipAddress,
        userAgent
      );
    }

    if (grantType !== 'authorization_code') {
      throw new BadRequestError(`Unsupported grant_type '${grantType}'.`, 'unsupported_grant_type');
    }

    const client = await ClientService.validateClient(clientId);

    if (client.clientType === 'CONFIDENTIAL') {
      const ok = clientSecret ? await ClientService.verifyClientSecret(client, clientSecret) : false;
      if (!ok) {
        throw new UnauthorizedError('Client authentication failed.', 'invalid_client');
      }
    }

    if (!code) {
      throw new BadRequestError('code parameter is required.', 'invalid_request');
    }

    if (!codeVerifier) {
      throw new BadRequestError('code_verifier is required for PKCE validation.', 'invalid_request');
    }

    const codeHash = hashToken(code.trim());
    const authCode = await ResilientStore.oauthCodes.findByCodeHashWithActor(codeHash);

    if (!authCode) {
      throw new BadRequestError('Invalid authorization code.', 'invalid_grant');
    }

    if (authCode.usedAt !== null) {
      await AuditService.logEvent({
        ...(authCode.appUserId ? { actorAppUserId: authCode.appUserId } : { actorUserId: authCode.userId }),
        action: 'OAUTH_CODE_REPLAY_DETECTED',
        resourceType: 'OAUTH_CODE',
        resourceId: authCode.id,
        status: 'FAILURE',
        ipAddress,
        userAgent,
        metadata: { clientId: client.clientId, redirectUri },
      });
      throw new BadRequestError('Authorization code has already been used.', 'invalid_grant');
    }

    if (new Date(authCode.expiresAt) <= new Date()) {
      throw new BadRequestError('Authorization code has expired.', 'invalid_grant');
    }

    if (authCode.clientId !== client.clientId) {
      throw new BadRequestError('Authorization code was not issued to this client.', 'invalid_grant');
    }

    if (authCode.redirectUri !== redirectUri) {
      throw new BadRequestError('Redirect URI does not match the authorization request.', 'invalid_grant');
    }

    const pkceValid = verifyCodeChallenge(
      codeVerifier,
      authCode.codeChallenge,
      authCode.codeChallengeMethod
    );

    if (!pkceValid) {
      throw new BadRequestError('PKCE verification failed: code_verifier does not match challenge.', 'invalid_grant');
    }

    await ResilientStore.oauthCodes.markUsed(authCode.id);

    const actor = authCode.appUser ?? authCode.user;
    if (!actor) {
      throw new BadRequestError('Invalid authorization code subject.', 'invalid_grant');
    }
    if (actor.status === 'SUSPENDED') {
      throw new ForbiddenError('User account has been suspended.', 'user_suspended');
    }

    return this.buildTokenResponse({
      user: authCode.user,
      appUser: authCode.appUser,
      client,
      scopes: authCode.scopes,
      nonce: authCode.nonce,
      ipAddress,
      userAgent,
      centralSessionId,
      issueRefreshToken: authCode.scopes.includes('offline_access') || client.clientType === 'CONFIDENTIAL',
    });
  }

  public static async refreshAccessToken(
    params: { clientId: string; clientSecret?: string; refreshToken: string },
    ipAddress?: string,
    userAgent?: string
  ) {
    if (!params.refreshToken) {
      throw new BadRequestError('refresh_token is required.', 'invalid_request');
    }

    const client = await ClientService.validateClient(params.clientId);
    if (client.clientType === 'CONFIDENTIAL') {
      const ok = params.clientSecret
        ? await ClientService.verifyClientSecret(client, params.clientSecret)
        : false;
      if (!ok) {
        throw new UnauthorizedError('Client authentication failed.', 'invalid_client');
      }
    }

    const tokenHash = hashToken(params.refreshToken.trim());
    const stored = await ResilientStore.oauthRefreshTokens.findByTokenHashWithActor(tokenHash);
    if (!stored || stored.clientId !== client.clientId) {
      throw new BadRequestError('Invalid refresh token.', 'invalid_grant');
    }

    const actor = stored.appUser ?? stored.user;
    if (!actor) {
      throw new BadRequestError('Invalid refresh token subject.', 'invalid_grant');
    }

    if (stored.revokedAt !== null) {
      await ResilientStore.oauthRefreshTokens.revokeForActorAndClient(
        stored.appUserId ? { appUserId: stored.appUserId } : { userId: stored.userId ?? undefined },
        client.clientId
      );
      throw new BadRequestError('Refresh token has been revoked or rotated.', 'invalid_grant');
    }

    if (new Date(stored.expiresAt) <= new Date()) {
      throw new BadRequestError('Refresh token has expired.', 'invalid_grant');
    }

    const nextRaw = `ih_rt_${generateSecureToken(32)}`;
    const nextHash = hashToken(nextRaw);
    await ResilientStore.oauthRefreshTokens.markRotated(stored.id, stored.tokenHash, nextHash);

    await ResilientStore.oauthRefreshTokens.create({
      tokenHash: nextHash,
      clientId: client.clientId,
      userId: stored.appUserId ? null : stored.userId,
      appUserId: stored.appUserId ?? null,
      scopes: stored.scopes,
      expiresAt: new Date(Date.now() + 30 * 24 * 60 * 60 * 1000),
    });

    const tokens = await this.buildTokenResponse({
      user: stored.user,
      appUser: stored.appUser,
      client,
      scopes: stored.scopes,
      ipAddress,
      userAgent,
      issueRefreshToken: false,
    });

    return {
      ...tokens,
      refresh_token: nextRaw,
    };
  }
}
