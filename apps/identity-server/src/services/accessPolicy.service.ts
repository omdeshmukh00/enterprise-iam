import {
  AppServiceUser,
  Application,
  ApplicationAuthenticationConfig,
  ApplicationSsoConnection,
  OAuthClient,
  Organization,
  User,
} from '@prisma/client';
import { ResilientStore } from '../db/resilientStore.js';
import { decryptSecret } from '../crypto/encryption.js';
import { env } from '../config/env.js';
import { ForbiddenError } from '../utils/errors.js';

export const DEFAULT_GOOGLE_SCOPES = [
  'openid',
  'https://www.googleapis.com/auth/userinfo.email',
  'https://www.googleapis.com/auth/userinfo.profile',
];

export interface ResolvedAppAccessContext {
  client: OAuthClient | null;
  application: Application | null;
  organization: Organization | null;
  authConfig: ApplicationAuthenticationConfig | null;
  googleConnection: ApplicationSsoConnection | null;
}

export interface ResolvedGoogleOAuthSettings {
  clientId: string;
  clientSecret: string;
  scopes: string[];
  alwaysSelectAccount: boolean;
  usingCustomCredentials: boolean;
  isConfigured: boolean;
  customAppName: string | null;
}

export function normalizeDomain(raw: string): string {
  return raw.trim().toLowerCase().replace(/^@/, '');
}

export function matchesAllowlistIdentifier(email: string, identifiers: string[]): boolean {
  const emailLower = email.toLowerCase().trim();
  const parts = emailLower.split('@');
  const domain = parts.length === 2 ? parts[1] : '';

  for (const raw of identifiers) {
    const entry = raw.trim().toLowerCase();
    if (!entry) continue;
    if (entry.includes('@')) {
      if (entry.startsWith('@')) {
        if (domain && `@${domain}` === entry) return true;
      } else if (emailLower === entry) {
        return true;
      }
    } else if (domain && domain === entry) {
      return true;
    }
  }
  return false;
}

export class AccessPolicyService {
  public static async resolveAppContext(
    clientOrAppname?: string,
    applicationIdParam?: string,
    orgSlugParam?: string
  ): Promise<ResolvedAppAccessContext> {
    const identifier = clientOrAppname?.trim() || '';
    const client = identifier
      ? await ResilientStore.oauthClients.findByClientIdOrAppname(identifier)
      : null;

    const orgBySlug =
      !client?.organizationId && orgSlugParam?.trim()
        ? await ResilientStore.organizations.findBySlug(orgSlugParam.trim().toLowerCase())
        : null;

    const resolvedAppId =
      applicationIdParam?.trim() || client?.applicationId || orgBySlug?.applicationId || null;

    const [application, organization, authConfig, googleConnection] = await Promise.all([
      resolvedAppId ? ResilientStore.applications.findById(resolvedAppId) : Promise.resolve(null),
      client?.organizationId
        ? ResilientStore.organizations.findById(client.organizationId)
        : Promise.resolve(orgBySlug),
      resolvedAppId
        ? ResilientStore.authConfigs.findByApplicationId(resolvedAppId)
        : Promise.resolve(null),
      resolvedAppId
        ? ResilientStore.ssoConnections.findByApplicationAndProvider(resolvedAppId, 'google')
        : Promise.resolve(null),
    ]);

    return { client, application, organization, authConfig, googleConnection };
  }

  public static resolveGoogleOAuthSettings(
    googleConnection: ApplicationSsoConnection | null
  ): ResolvedGoogleOAuthSettings {
    if (
      googleConnection?.useCustomCredentials &&
      googleConnection.customClientId &&
      googleConnection.customClientSecretEncrypted
    ) {
      const secret = decryptSecret(googleConnection.customClientSecretEncrypted);
      return {
        clientId: googleConnection.customClientId,
        clientSecret: secret,
        scopes:
          googleConnection.scopes && googleConnection.scopes.length > 0
            ? googleConnection.scopes
            : DEFAULT_GOOGLE_SCOPES,
        alwaysSelectAccount: Boolean(googleConnection.alwaysSelectAccount),
        usingCustomCredentials: true,
        isConfigured: true,
        customAppName: googleConnection.customAppName ?? null,
      };
    }

    const sharedId = (env.GOOGLE_CLIENT_ID || '').trim();
    const sharedSecret = (env.GOOGLE_CLIENT_SECRET || '').trim();
    return {
      clientId: sharedId,
      clientSecret: sharedSecret,
      scopes:
        googleConnection?.scopes && googleConnection.scopes.length > 0
          ? googleConnection.scopes
          : ['openid', 'email', 'profile'],
      alwaysSelectAccount: googleConnection ? Boolean(googleConnection.alwaysSelectAccount) : true,
      usingCustomCredentials: false,
      isConfigured: Boolean(sharedId && sharedSecret),
      customAppName: null,
    };
  }

  public static assertGoogleDomainAllowed(
    email: string,
    googleConnection: ApplicationSsoConnection | null
  ): void {
    const allowedDomains = googleConnection?.allowedDomains ?? [];
    if (allowedDomains.length === 0) return;

    const emailLower = email.toLowerCase().trim();
    const domain = emailLower.split('@')[1] || '';
    const allowed = allowedDomains.some((d) => normalizeDomain(d) === domain);
    if (!allowed) {
      throw new ForbiddenError(
        `Google sign-in for this application is restricted to verified emails at: ${allowedDomains.join(', ')}.`,
        'GOOGLE_DOMAIN_NOT_ALLOWED'
      );
    }
  }

  /**
   * Enforces application Access Mode (OPEN | INVITE_ONLY | WAITLIST) and Allowlist before admitting or creating a user.
   */
  public static async assertApplicationAccessAllowed(params: {
    context: ResolvedAppAccessContext;
    email: string;
    existingUser?: User | null;
    existingAppUser?: AppServiceUser | null;
    hasValidInviteToken?: boolean;
  }): Promise<void> {
    const { context, email, existingUser, existingAppUser, hasValidInviteToken } = params;
    const { application, authConfig, client } = context;

    if (!application || !authConfig) return;

    const mode = (authConfig.accessMode || 'OPEN').toUpperCase();
    const allowlistEnabled = Boolean(authConfig.allowlistEnabled);

    if (mode === 'OPEN' && !allowlistEnabled) {
      return;
    }

    if (existingAppUser && existingAppUser.applicationId === application.id) {
      return;
    }

    if (existingUser && existingUser.id === application.ownerUserId) {
      return;
    }

    if (hasValidInviteToken) {
      return;
    }

    const emailLower = email.toLowerCase().trim();

    if (existingUser && client) {
      if (client.organizationId) {
        const mem = await ResilientStore.memberships.findByUserAndOrg(
          existingUser.id,
          client.organizationId
        );
        if (mem) return;
      } else {
        const [consent, sessions] = await Promise.all([
          ResilientStore.oauthConsents.findByUserAndClient(existingUser.id, client.clientId),
          ResilientStore.applicationSessions.listActiveForClientIds([client.clientId]),
        ]);
        if (
          (consent && !consent.revokedAt) ||
          sessions.some((s) => s.userId === existingUser.id)
        ) {
          return;
        }
      }
    }

    if (context.organization) {
      const invitations = await ResilientStore.invitations.listByOrganization(
        context.organization.id
      );
      const pendingInvite = invitations.find(
        (i) =>
          i.email.toLowerCase() === emailLower &&
          i.status === 'PENDING' &&
          new Date(i.expiresAt) > new Date()
      );
      if (pendingInvite) {
        return;
      }
    }

    const waitlistEntry = await ResilientStore.waitlistEntries.findByApplicationAndEmail(
      application.id,
      emailLower
    );
    if (waitlistEntry && (waitlistEntry.status === 'APPROVED' || waitlistEntry.status === 'INVITED')) {
      return;
    }

    const allowlistHit = matchesAllowlistIdentifier(
      emailLower,
      authConfig.allowlistIdentifiers ?? []
    );

    if (allowlistEnabled && !allowlistHit) {
      throw new ForbiddenError(
        'Access is restricted by this application allowlist. Contact an administrator to approve your email or domain.',
        'ALLOWLIST_RESTRICTED'
      );
    }

    if (mode === 'INVITE_ONLY' && !allowlistHit) {
      throw new ForbiddenError(
        `Sign-ups are disabled for ${application.name}. Only invited users can join.`,
        'INVITE_ONLY'
      );
    }

    if (mode === 'WAITLIST' && !allowlistHit) {
      throw new ForbiddenError(
        `Sign-ups are currently in waitlist mode for ${application.name}. Please join the waitlist first.`,
        'WAITLIST_REQUIRED'
      );
    }
  }
}
