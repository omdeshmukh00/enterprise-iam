import crypto from 'crypto';
import { Response } from 'express';
import { env } from '../config/env.js';
import { ResilientStore } from '../db/resilientStore.js';
import { generateSecureToken, hashToken } from '../utils/tokens.js';
import { parseUserAgentMetadata } from '../utils/helpers.js';
import { logger } from '../utils/logger.js';
import { ApplicationSession, Session, User } from '@prisma/client';

export class SessionService {
  public static async createSession(
    userId: string,
    ipAddress?: string,
    userAgent?: string
  ): Promise<{ rawToken: string; session: Session }> {
    const rawToken = generateSecureToken(32);
    const tokenHash = hashToken(rawToken);
    const expiresAt = new Date(Date.now() + env.SESSION_TTL_SECONDS * 1000);

    const session = await ResilientStore.sessions.create({
      userId,
      tokenHash,
      expiresAt,
      ipAddress: ipAddress || null,
      userAgent: userAgent || null,
    });

    return { rawToken, session };
  }

  public static async createApplicationSession(options: {
    userId?: string | null;
    appUserId?: string | null;
    clientId: string;
    applicationId?: string | null;
    centralSessionId?: string | null;
    ipAddress?: string | null;
    userAgent?: string | null;
  }): Promise<ApplicationSession> {
    const now = new Date();
    const { deviceName, browser, os } = parseUserAgentMetadata(options.userAgent);
    const doc: ApplicationSession = {
      id: crypto.randomUUID(),
      userId: options.appUserId ? null : options.userId ?? null,
      appUserId: options.appUserId ?? null,
      clientId: options.clientId,
      applicationId: options.applicationId ?? null,
      centralSessionId: options.centralSessionId ?? null,
      deviceName,
      browser,
      os,
      ipAddress: options.ipAddress ?? null,
      userAgent: options.userAgent ?? null,
      expiresAt: new Date(Date.now() + env.SESSION_TTL_SECONDS * 1000),
      lastActiveAt: now,
      revokedAt: null,
      createdAt: now,
    };

    return ResilientStore.applicationSessions.create(doc);
  }

  public static async validateSession(
    rawToken: string
  ): Promise<{ session: Session; user: User } | null> {
    if (!rawToken) return null;

    const tokenHash = hashToken(rawToken);
    const now = new Date();

    const found = await ResilientStore.sessions.findByTokenHashWithUser(tokenHash);
    if (!found) return null;

    const { session, user } = found;

    if (session.revokedAt !== null) return null;
    if (new Date(session.expiresAt) <= now) return null;

    const idleLimit = env.SESSION_IDLE_TIMEOUT_SECONDS * 1000;
    const timeSinceLastActive = now.getTime() - new Date(session.lastActiveAt).getTime();
    if (timeSinceLastActive > idleLimit) {
      await ResilientStore.sessions.updateById(session.id, { revokedAt: now });
      return null;
    }

    if (user.status === 'SUSPENDED') {
      return null;
    }

    if (timeSinceLastActive > 60 * 1000) {
      void ResilientStore.sessions.updateById(session.id, { lastActiveAt: now });
    }

    return { session, user };
  }

  public static async revokeSessionByToken(rawToken: string): Promise<boolean> {
    if (!rawToken) return false;
    const tokenHash = hashToken(rawToken);

    try {
      return await ResilientStore.sessions.revokeByTokenHash(tokenHash);
    } catch (err) {
      logger.error('Failed to revoke session by token', err);
      return false;
    }
  }

  public static async revokeSessionById(sessionId: string, userId?: string): Promise<boolean> {
    try {
      await Promise.all([
        ResilientStore.sessions.revokeById(sessionId, userId),
        ResilientStore.applicationSessions.revokeById(sessionId, userId),
      ]);
      return true;
    } catch (err) {
      logger.error('Failed to revoke session by id', err);
      return false;
    }
  }

  public static async revokeApplicationSession(options: {
    userId?: string;
    appUserId?: string;
    clientId: string;
    appSessionId?: string;
  }): Promise<number> {
    if (options.appSessionId) {
      await ResilientStore.applicationSessions.revokeById(options.appSessionId);
      return 1;
    }
    if (options.appUserId) {
      return ResilientStore.applicationSessions.revokeByActorAndClient(
        { appUserId: options.appUserId },
        options.clientId
      );
    }
    if (options.userId) {
      const [uCount, auCount] = await Promise.all([
        ResilientStore.applicationSessions.revokeByActorAndClient({ userId: options.userId }, options.clientId),
        ResilientStore.applicationSessions.revokeByActorAndClient({ appUserId: options.userId }, options.clientId),
      ]);
      return Math.max(uCount, auCount);
    }
    return 0;
  }

  /**
   * Global logout: revokes central SSO sessions, all per-application sessions, and all OAuth refresh tokens.
   */
  public static async revokeAllUserSessions(
    userId: string,
    exceptSessionId?: string
  ): Promise<number> {
    const [centralCount] = await Promise.all([
      ResilientStore.sessions.revokeAllForUser(userId, exceptSessionId),
      ResilientStore.applicationSessions.revokeAllForUser(userId),
      ResilientStore.oauthRefreshTokens.revokeForUserAndClient(userId),
    ]);
    return centralCount;
  }

  public static async getUserSessions(userId: string, currentSessionId?: string) {
    const [centralSessions, appSessions, clients] = await Promise.all([
      ResilientStore.sessions.listActiveForUser(userId),
      ResilientStore.applicationSessions.listActiveForUser(userId),
      ResilientStore.oauthClients.listAll(),
    ]);

    const clientMap = new Map(clients.map((c) => [c.clientId, c]));

    const mappedCentral = centralSessions.map((s) => {
      const parsed = parseUserAgentMetadata(s.userAgent);
      return {
        id: s.id,
        type: 'CENTRAL_SSO' as const,
        userId: s.userId,
        clientId: null,
        applicationId: null,
        applicationName: 'IdentityHub Central SSO',
        deviceName: parsed.deviceName,
        browser: parsed.browser,
        os: parsed.os,
        ipAddress: s.ipAddress,
        userAgent: s.userAgent,
        expiresAt: s.expiresAt,
        lastActiveAt: s.lastActiveAt,
        createdAt: s.createdAt,
        isCurrent: Boolean(currentSessionId && s.id === currentSessionId),
      };
    });

    const mappedApps = appSessions.map((s) => ({
      id: s.id,
      type: 'APPLICATION' as const,
      userId: s.userId,
      clientId: s.clientId,
      applicationId: s.applicationId,
      applicationName: clientMap.get(s.clientId)?.name || s.clientId,
      deviceName: s.deviceName || parseUserAgentMetadata(s.userAgent).deviceName,
      browser: s.browser || parseUserAgentMetadata(s.userAgent).browser,
      os: s.os || parseUserAgentMetadata(s.userAgent).os,
      ipAddress: s.ipAddress,
      userAgent: s.userAgent,
      expiresAt: s.expiresAt,
      lastActiveAt: s.lastActiveAt,
      createdAt: s.createdAt,
      isCurrent: false,
    }));

    return [...mappedCentral, ...mappedApps];
  }

  public static setSessionCookie(res: Response, rawToken: string) {
    const cookieName = env.SSO_SESSION_COOKIE_NAME || env.SESSION_COOKIE_NAME || 'identityhub_sso_session';
    res.cookie(cookieName, rawToken, {
      httpOnly: env.COOKIE_HTTP_ONLY,
      secure: env.COOKIE_SECURE,
      sameSite: env.COOKIE_SAME_SITE,
      domain: env.COOKIE_DOMAIN || undefined,
      path: env.COOKIE_PATH,
      maxAge: env.SESSION_TTL_SECONDS * 1000,
    });
  }

  public static clearSessionCookie(res: Response) {
    const cookieName = env.SSO_SESSION_COOKIE_NAME || env.SESSION_COOKIE_NAME || 'identityhub_sso_session';
    res.clearCookie(cookieName, {
      httpOnly: env.COOKIE_HTTP_ONLY,
      secure: env.COOKIE_SECURE,
      sameSite: env.COOKIE_SAME_SITE,
      domain: env.COOKIE_DOMAIN || undefined,
      path: env.COOKIE_PATH,
    });
  }
}
