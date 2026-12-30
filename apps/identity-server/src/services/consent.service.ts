import { ResilientStore } from '../db/resilientStore.js';
import { AuditService } from './audit.service.js';
import { OAuthConsent } from '@prisma/client';

export interface ScopeDescription {
  scope: string;
  name: string;
  description: string;
}

export class ConsentService {
  /**
   * Translates OAuth scopes into user-friendly descriptions for the consent screen.
   */
  public static describeScopes(scopes: string[]): ScopeDescription[] {
    const scopeDictionary: Record<string, { name: string; description: string }> = {
      openid: {
        name: 'OpenID Identity',
        description: 'Verify your identity and authenticate you with OpenID Connect.',
      },
      profile: {
        name: 'Basic Profile',
        description: 'View your name, role, and profile details.',
      },
      email: {
        name: 'Email Address',
        description: 'View your primary email address and verification status.',
      },
      offline_access: {
        name: 'Offline Access',
        description: 'Maintain access and refresh your session in the background.',
      },
      admin: {
        name: 'Administrative Access',
        description: 'Manage users, system health, and IAM configurations.',
      },
    };

    return scopes.map((s) => ({
      scope: s,
      name: scopeDictionary[s]?.name || s,
      description: scopeDictionary[s]?.description || `Access permission for ${s}`,
    }));
  }

  /**
   * Checks if user has already granted active consent covering all requested scopes.
   */
  public static async hasConsent(
    userId: string,
    clientId: string,
    requestedScopes: string[]
  ): Promise<boolean> {
    return this.hasActorConsent({ userId }, clientId, requestedScopes);
  }

  public static async hasActorConsent(
    actor: { userId?: string; appUserId?: string },
    clientId: string,
    requestedScopes: string[]
  ): Promise<boolean> {
    const consent = await ResilientStore.oauthConsents.findByActorAndClient(actor, clientId);

    if (!consent || consent.revokedAt !== null) {
      return false;
    }

    return requestedScopes.every((scope) => consent.scopes.includes(scope));
  }

  /**
   * Persists a user's consent grant for an application.
   */
  public static async grantConsent(
    userId: string,
    clientId: string,
    scopes: string[],
    ipAddress?: string,
    userAgent?: string
  ): Promise<OAuthConsent> {
    return this.grantActorConsent({ userId }, clientId, scopes, ipAddress, userAgent);
  }

  public static async grantActorConsent(
    actor: { userId?: string; appUserId?: string },
    clientId: string,
    scopes: string[],
    ipAddress?: string,
    userAgent?: string
  ): Promise<OAuthConsent> {
    const consent = await ResilientStore.oauthConsents.upsertForActor(actor, clientId, scopes);

    await AuditService.logEvent({
      ...(actor.appUserId ? { actorAppUserId: actor.appUserId } : { actorUserId: actor.userId }),
      action: 'CONSENT_GRANTED',
      resourceType: 'OAUTH_CLIENT',
      resourceId: clientId,
      status: 'SUCCESS',
      ipAddress,
      userAgent,
      metadata: { clientId, scopes },
    });

    return consent;
  }

  /**
   * Revokes a user's consent grant and deletes active refresh tokens for an application.
   * This is separate from application logout.
   */
  public static async revokeConsent(
    userId: string,
    clientId: string,
    ipAddress?: string,
    userAgent?: string
  ): Promise<boolean> {
    return this.revokeActorConsent({ userId }, clientId, ipAddress, userAgent);
  }

  public static async revokeActorConsent(
    actor: { userId?: string; appUserId?: string },
    clientId: string,
    ipAddress?: string,
    userAgent?: string
  ): Promise<boolean> {
    try {
      await ResilientStore.oauthConsents.deleteAndRevokeTokensForActor(actor, clientId);

      await AuditService.logEvent({
        ...(actor.appUserId ? { actorAppUserId: actor.appUserId } : { actorUserId: actor.userId }),
        action: 'CONSENT_REVOKED',
        resourceType: 'OAUTH_CLIENT',
        resourceId: clientId,
        status: 'SUCCESS',
        ipAddress,
        userAgent,
        metadata: { clientId },
      });

      return true;
    } catch {
      return false;
    }
  }

  /**
   * Lists active application consents for a user with last used timestamp and recent audit logs.
   */
  public static async getUserConsents(userId: string) {
    const consents = await ResilientStore.oauthConsents.listWithClientForUser(userId);

    return Promise.all(
      consents.map(async (c) => {
        let launchUrl: string | null = null;
        if (c.client && c.client.redirectUris.length > 0) {
          try {
            launchUrl = new URL(c.client.redirectUris[0]).origin;
          } catch {
            launchUrl = null;
          }
        }

        const recentLogs = await ResilientStore.auditLogs.findRecentForUserAndClient(
          userId,
          c.clientId,
          5
        );

        const lastUsedAt = recentLogs.length > 0 ? recentLogs[0].timestamp : c.updatedAt;

        return {
          id: c.id,
          clientId: c.clientId,
          clientName: c.client?.name || c.clientId,
          clientType: c.client?.clientType || 'PUBLIC',
          organizationId: c.client?.organizationId ?? null,
          isFirstParty: c.client?.isFirstParty ?? false,
          launchUrl,
          scopes: c.scopes,
          grantedAt: c.createdAt,
          updatedAt: c.updatedAt,
          lastUsedAt,
          recentAuditLogs: recentLogs.map((l) => ({
            id: l.id,
            action: l.action,
            status: l.status,
            timestamp: l.timestamp,
            ipAddress: l.ipAddress,
            userAgent: l.userAgent,
          })),
        };
      })
    );
  }
}
