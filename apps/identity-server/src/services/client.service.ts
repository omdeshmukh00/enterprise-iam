import { OAuthClient } from '@prisma/client';
import { ResilientStore } from '../db/resilientStore.js';
import { hashToken } from '../utils/tokens.js';
import { BadRequestError, ForbiddenError, NotFoundError, UnauthorizedError } from '../utils/errors.js';

export interface CreateClientDTO {
  clientId: string;
  appname?: string | null;
  name: string;
  clientSecret?: string;
  clientType?: 'PUBLIC' | 'CONFIDENTIAL';
  redirectUris: string[];
  logoutUris?: string[];
  allowedScopes: string[];
  isActive?: boolean;
  isFirstParty?: boolean;
  organizationId?: string | null;
  applicationId?: string | null;
  environmentId?: string | null;
  ownerUserId?: string | null;
}

export class ClientService {
  public static async registerClient(data: CreateClientDTO): Promise<OAuthClient> {
    const existing = await ResilientStore.oauthClients.findByClientId(data.clientId);
    if (existing) {
      throw new BadRequestError(`Client with ID ${data.clientId} already exists.`, 'CLIENT_EXISTS');
    }

    const clientSecretHash = data.clientSecret ? hashToken(data.clientSecret) : null;
    const now = new Date();

    return ResilientStore.oauthClients.upsert({
      id: data.clientId,
      clientId: data.clientId,
      appname: data.appname ?? null,
      name: data.name,
      clientSecretHash,
      clientType: data.clientType || 'PUBLIC',
      redirectUris: data.redirectUris,
      logoutUris: data.logoutUris ?? [],
      allowedScopes: data.allowedScopes,
      isActive: data.isActive !== undefined ? data.isActive : true,
      isFirstParty: data.isFirstParty ?? false,
      organizationId: data.organizationId ?? null,
      applicationId: data.applicationId ?? null,
      environmentId: data.environmentId ?? null,
      ownerUserId: data.ownerUserId ?? null,
      version: 1,
      createdAt: now,
      updatedAt: now,
    });
  }

  public static async getClientByIdentifier(identifier: string): Promise<OAuthClient | null> {
    return ResilientStore.oauthClients.findByClientIdOrAppname(identifier);
  }

  public static async validateClient(identifier: string): Promise<OAuthClient> {
    if (!identifier) {
      throw new BadRequestError('client_id or appname is required.', 'INVALID_CLIENT');
    }

    const client = await this.getClientByIdentifier(identifier);
    if (!client) {
      throw new UnauthorizedError(`Unknown client: ${identifier}`, 'INVALID_CLIENT');
    }

    if (!client.isActive) {
      throw new ForbiddenError(`Client ${client.clientId} is currently disabled.`, 'CLIENT_DISABLED');
    }

    return client;
  }

  public static validateRedirectUri(client: OAuthClient, redirectUri: string): boolean {
    if (!redirectUri) return false;
    return client.redirectUris.includes(redirectUri);
  }

  public static validateScopes(client: OAuthClient, requestedScopes: string[]): boolean {
    if (!requestedScopes || requestedScopes.length === 0) return true;
    return requestedScopes.every((scope) => client.allowedScopes.includes(scope));
  }

  public static async verifyClientSecret(client: OAuthClient, clientSecret: string): Promise<boolean> {
    if (!clientSecret) return false;
    const computedHash = hashToken(clientSecret);

    if (client.clientSecretHash && client.clientSecretHash === computedHash) {
      return true;
    }

    const cred = await ResilientStore.credentials.findBySecretHash(computedHash);
    if (cred && cred.clientId === client.clientId && cred.isActive && cred.revokedAt === null) {
      void ResilientStore.credentials.upsert({
        ...cred,
        lastUsedAt: new Date(),
        updatedAt: new Date(),
      });
      return true;
    }

    return false;
  }

  public static async setClientStatus(clientId: string, isActive: boolean): Promise<OAuthClient> {
    const client = await ResilientStore.oauthClients.findByClientId(clientId);
    if (!client) {
      throw new NotFoundError(`Client ${clientId} not found.`, 'CLIENT_NOT_FOUND');
    }

    return ResilientStore.oauthClients.upsert({
      ...client,
      isActive,
      version: (client.version ?? 1) + 1,
      updatedAt: new Date(),
    });
  }

  public static async listClients() {
    const clients = await ResilientStore.oauthClients.listAll();
    return clients.map((c) => ({
      id: c.id,
      clientId: c.clientId,
      appname: c.appname,
      name: c.name,
      clientType: c.clientType,
      isFirstParty: c.isFirstParty,
      organizationId: c.organizationId,
      applicationId: c.applicationId,
      ownerUserId: c.ownerUserId,
      redirectUris: c.redirectUris,
      logoutUris: c.logoutUris,
      allowedScopes: c.allowedScopes,
      isActive: c.isActive,
      createdAt: c.createdAt,
      updatedAt: c.updatedAt,
    }));
  }

  public static async ensureDefaultDevelopmentClients(): Promise<void> {
    const clients: CreateClientDTO[] = [
      {
        clientId: 'identityhub-web',
        name: 'IdentityHub Console',
        clientType: 'PUBLIC',
        redirectUris: [
          'http://localhost:3000/api/auth/callback',
          'http://localhost:3001/api/auth/callback',
          'http://localhost:3002/api/auth/callback',
        ],
        allowedScopes: ['openid', 'profile', 'email', 'admin'],
        isActive: true,
        isFirstParty: true,
      },
      {
        clientId: 'identityhub-crm',
        name: 'IdentityHub CRM',
        clientType: 'PUBLIC',
        redirectUris: ['http://localhost:3001/api/auth/callback'],
        allowedScopes: ['openid', 'profile', 'email'],
        isActive: true,
        isFirstParty: false,
      },
      {
        clientId: 'identityhub-analytics',
        name: 'IdentityHub Analytics',
        clientType: 'PUBLIC',
        redirectUris: ['http://localhost:3002/api/auth/callback'],
        allowedScopes: ['openid', 'profile', 'email'],
        isActive: true,
        isFirstParty: false,
      },
    ];

    for (const c of clients) {
      await ResilientStore.oauthClients.upsert({
        id: c.clientId,
        clientId: c.clientId,
        appname: c.appname ?? null,
        name: c.name,
        clientSecretHash: null,
        clientType: c.clientType || 'PUBLIC',
        redirectUris: c.redirectUris,
        logoutUris: c.logoutUris ?? [],
        allowedScopes: c.allowedScopes,
        isActive: c.isActive ?? true,
        isFirstParty: c.isFirstParty ?? false,
        organizationId: c.organizationId ?? null,
        applicationId: c.applicationId ?? null,
        environmentId: c.environmentId ?? null,
        ownerUserId: c.ownerUserId ?? null,
        version: 1,
        createdAt: new Date(),
        updatedAt: new Date(),
      });
    }
  }
}
