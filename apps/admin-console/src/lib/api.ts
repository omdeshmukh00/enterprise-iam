import type { SystemRole, UserStatus } from '@identityhub/shared-types';

export interface AdminUser {
  id: string;
  email: string;
  firstName: string;
  lastName: string;
  role: SystemRole;
  status: UserStatus;
  emailVerified: boolean;
  totpEnabled: boolean;
  lastLoginAt: string | null;
  createdAt: string;
}

export interface DbHealthNode {
  healthy: boolean;
  configured: boolean;
  latencyMs: number | null;
  lastCheckedAt: string | null;
  error?: string;
}

export interface SystemHealthResponse {
  success: boolean;
  service: string;
  version: string;
  status: 'healthy' | 'degraded' | 'down';
  databases: {
    postgres: DbHealthNode;
    mongodb: DbHealthNode;
  };
  pendingSyncCount: number;
  timestamp: string;
}

export interface AdminOrganization {
  id: string;
  name: string;
  slug: string;
  logoUrl: string | null;
  primaryColor: string;
  loginTitle: string | null;
  requireMfa: boolean;
  isActive: boolean;
  createdAt: string;
  memberCount: number;
  clientCount: number;
}

export interface AdminOAuthClient {
  id: string;
  clientId: string;
  name: string;
  clientType: string;
  redirectUris: string[];
  allowedScopes: string[];
  isActive: boolean;
  isFirstParty: boolean;
  organizationId: string | null;
  ownerUserId: string | null;
  createdAt: string;
}

export interface AdminAuditLog {
  id: string;
  timestamp: string;
  actorUserId: string | null;
  action: string;
  resourceType: string;
  resourceId: string | null;
  status: string;
  ipAddress: string | null;
  userAgent: string | null;
  metadata?: Record<string, unknown> | null;
  actor?: {
    id: string;
    email: string;
    firstName: string;
    lastName: string;
  } | null;
}

const MUTATING_METHODS = new Set(['POST', 'PUT', 'PATCH', 'DELETE']);

export class ApiError extends Error {
  public readonly status: number;
  public readonly code: string;

  constructor(message: string, status: number, code = 'REQUEST_FAILED') {
    super(message);
    this.status = status;
    this.code = code;
  }
}

async function request<T>(endpoint: string, options: RequestInit = {}): Promise<T> {
  const method = (options.method || 'GET').toUpperCase();
  const headers = new Headers(options.headers || {});
  headers.set('Accept', 'application/json');
  if (options.body && typeof options.body === 'string' && !headers.has('Content-Type')) {
    headers.set('Content-Type', 'application/json');
  }
  if (MUTATING_METHODS.has(method)) {
    headers.set('X-IdentityHub-Client', 'true');
  }

  const res = await fetch(`/api/idp${endpoint}`, {
    ...options,
    method,
    headers,
    credentials: 'include',
    cache: 'no-store',
  });

  const payload = await res.json().catch(() => null);
  if (!payload || !res.ok || payload.success === false) {
    throw new ApiError(
      payload?.error?.message || payload?.message || `HTTP ${res.status}`,
      res.status,
      payload?.error?.code || 'REQUEST_FAILED'
    );
  }

  return (payload.data !== undefined ? payload.data : payload) as T;
}

export const adminApi = {
  getMe: () => request<{ user: AdminUser }>('/auth/me'),
  logout: () => request<{ message: string }>('/auth/logout', { method: 'POST' }),
  getHealth: async (): Promise<SystemHealthResponse> => {
    const res = await fetch('/api/idp/api/health', {
      credentials: 'include',
      cache: 'no-store',
    });
    return (await res.json()) as SystemHealthResponse;
  },
  getStats: () =>
    request<{ totalUsers: number; activeUsers: number; suspendedUsers: number }>('/admin/stats'),
  listOrganizations: () =>
    request<{ organizations: AdminOrganization[] }>('/admin/organizations'),
  toggleOrganizationStatus: (orgId: string, isActive: boolean) =>
    request<{ organization: AdminOrganization }>(`/admin/organizations/${orgId}/status`, {
      method: 'PATCH',
      body: JSON.stringify({ isActive }),
    }),
  listClients: () => request<{ clients: AdminOAuthClient[] }>('/admin/clients'),
  toggleClientStatus: (clientId: string, isActive: boolean) =>
    request<{ client: AdminOAuthClient }>(
      `/admin/clients/${encodeURIComponent(clientId)}/status`,
      {
        method: 'PATCH',
        body: JSON.stringify({ isActive }),
      }
    ),
  listUsers: (search = '') =>
    request<{ users: AdminUser[]; total: number }>(
      `/admin/users?limit=50${search ? `&search=${encodeURIComponent(search)}` : ''}`
    ),
  updateUserStatus: (userId: string, status: UserStatus) =>
    request<{ user: AdminUser }>(`/admin/users/${userId}/status`, {
      method: 'PATCH',
      body: JSON.stringify({ status }),
    }),
  updateUserRole: (userId: string, role: SystemRole) =>
    request<{ user: AdminUser }>(`/admin/users/${userId}/role`, {
      method: 'PATCH',
      body: JSON.stringify({ role }),
    }),
  revokeUserSessions: (userId: string) =>
    request<{ revokedCount: number }>(`/admin/users/${userId}/revoke-sessions`, {
      method: 'POST',
    }),
  getAuditLogs: (action = '') =>
    request<{ logs: AdminAuditLog[]; total: number }>(
      `/admin/audit-logs?limit=50${action ? `&action=${encodeURIComponent(action)}` : ''}`
    ),
};
