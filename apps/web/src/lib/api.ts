import type {
  OrgBranding,
  ConnectedApp,
  OidcClaims,
  SystemRole,
  TenantRole,
  UserStatus,
} from '@identityhub/shared-types';

export type { OrgBranding, ConnectedApp, OidcClaims, SystemRole, TenantRole, UserStatus };

export interface User {
  id: string;
  email: string;
  firstName: string;
  lastName: string;
  role: SystemRole;
  status: UserStatus;
  emailVerified: boolean;
  emailVerifiedAt: string | null;
  totpEnabled: boolean;
  totpVerifiedAt: string | null;
  lastLoginAt: string | null;
  createdAt: string;
  updatedAt: string;
}

export interface TotpSetupPayload {
  secret: string;
  otpauthUrl: string;
  qrCodeDataUrl: string;
  issuer: string;
  digits: number;
  period: number;
  setupToken?: string;
}

export interface SessionItem {
  id: string;
  userId: string;
  expiresAt: string;
  lastActiveAt: string;
  createdAt: string;
  ipAddress: string | null;
  userAgent: string | null;
  isCurrent?: boolean;
}

export interface AuditLogItem {
  id: string;
  timestamp: string;
  actorUserId?: string | null;
  action: string;
  resourceType: string;
  resourceId?: string | null;
  status: string;
  ipAddress?: string | null;
  userAgent?: string | null;
  metadata?: Record<string, unknown> | null;
  actor?: {
    id: string;
    email: string;
    firstName: string;
    lastName: string;
  } | null;
}

export interface OrganizationSummary {
  id: string;
  name: string;
  slug: string;
  logoUrl: string | null;
  primaryColor: string;
  loginTitle: string | null;
  requireMfa: boolean;
  isActive: boolean;
  createdAt: string;
  memberCount?: number;
  role: TenantRole;
  department: string | null;
  allowedServices: string[];
  permissions: string[];
}

export interface OrganizationMember {
  id: string;
  userId: string;
  email: string;
  firstName: string;
  lastName: string;
  userStatus: UserStatus;
  systemRole: SystemRole;
  role: TenantRole;
  department: string | null;
  allowedServices: string[];
  permissions: string[];
  joinedAt: string;
}

export interface OrganizationDetails {
  id: string;
  name: string;
  slug: string;
  logoUrl: string | null;
  primaryColor: string;
  loginTitle: string | null;
  requireMfa: boolean;
  isActive: boolean;
  createdAt: string;
  members: OrganizationMember[];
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

export interface OAuthClientItem {
  id: string;
  clientId: string;
  name: string;
  clientType: string;
  redirectUris: string[];
  allowedScopes: string[];
  isActive: boolean;
  isFirstParty?: boolean;
  organizationId?: string | null;
  createdAt: string;
  updatedAt: string;
}

export interface AuthResponse {
  user?: User;
  requiresTotp?: boolean;
  mfaToken?: string;
  message: string;
}

const MUTATING_METHODS = new Set(['POST', 'PUT', 'PATCH', 'DELETE']);

export class ApiError extends Error {
  public readonly code: string;
  public readonly status: number;
  public readonly details?: unknown;

  constructor(message: string, code: string, status: number, details?: unknown) {
    super(message);
    this.name = 'ApiError';
    this.code = code;
    this.status = status;
    this.details = details;
  }
}

async function request<T>(endpoint: string, options: RequestInit = {}): Promise<T> {
  const method = (options.method || 'GET').toUpperCase();
  const headers = new Headers(options.headers || {});

  if (!headers.has('Accept')) {
    headers.set('Accept', 'application/json');
  }
  if (!headers.has('Content-Type') && options.body && typeof options.body === 'string') {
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
    const msg =
      payload?.error?.message ||
      payload?.error_description ||
      payload?.message ||
      `Request failed with status ${res.status}`;
    const code = payload?.error?.code || payload?.error || 'REQUEST_FAILED';
    throw new ApiError(msg, code, res.status, payload?.error?.details);
  }

  return (payload.data !== undefined ? payload.data : payload) as T;
}

export const api = {
  public: {
    getBranding: (params?: { org?: string; clientId?: string }) => {
      const q = new URLSearchParams();
      if (params?.org) q.set('org', params.org);
      if (params?.clientId) q.set('client_id', params.clientId);
      const qs = q.toString();
      return request<{ branding: OrgBranding }>(`/api/public/branding${qs ? `?${qs}` : ''}`);
    },
    getHealth: async (): Promise<SystemHealthResponse> => {
      const res = await fetch('/api/idp/api/health', {
        credentials: 'include',
        cache: 'no-store',
      });
      const json = await res.json();
      return json as SystemHealthResponse;
    },
  },
  auth: {
    getMe: () => request<{ user: User; permissions: string[] }>('/auth/me'),
    login: (payload: { email: string; password: string; totpCode?: string }) =>
      request<AuthResponse>('/auth/login', {
        method: 'POST',
        body: JSON.stringify(payload),
      }),
    register: (payload: {
      firstName: string;
      lastName: string;
      email: string;
      password: string;
      confirmPassword: string;
      setupTotp?: boolean;
    }) =>
      request<{ user: User; totpSetup?: TotpSetupPayload; message: string }>('/auth/register', {
        method: 'POST',
        body: JSON.stringify(payload),
      }),
    logout: () =>
      request<{ message: string }>('/auth/logout', {
        method: 'POST',
      }),
    logoutAll: () =>
      request<{ message: string }>('/auth/logout-all', {
        method: 'POST',
      }),
    sendOtp: (email: string) =>
      request<{ success: boolean; message: string }>('/auth/otp/send', {
        method: 'POST',
        body: JSON.stringify({ email }),
      }),
    verifyOtp: (payload: { email: string; code: string }) =>
      request<AuthResponse>('/auth/otp/verify', {
        method: 'POST',
        body: JSON.stringify(payload),
      }),
    verifyTotpLogin: (payload: { email: string; code: string }) =>
      request<AuthResponse>('/auth/totp/verify', {
        method: 'POST',
        body: JSON.stringify(payload),
      }),
    verifyTotpChallenge: (payload: { mfaToken: string; code: string }) =>
      request<AuthResponse>('/auth/totp/challenge', {
        method: 'POST',
        body: JSON.stringify(payload),
      }),
    confirmSignupTotp: (payload: { setupToken: string; code: string }) =>
      request<{ user: User; message: string }>('/auth/totp/confirm-signup', {
        method: 'POST',
        body: JSON.stringify(payload),
      }),
    beginTotpSetup: () =>
      request<TotpSetupPayload>('/auth/totp/setup', {
        method: 'POST',
      }),
    confirmTotpSetup: (code: string) =>
      request<{ user: User; message: string }>('/auth/totp/confirm', {
        method: 'POST',
        body: JSON.stringify({ code }),
      }),
    disableTotp: (payload: { password: string; code?: string }) =>
      request<{ user: User; message: string }>('/auth/totp/disable', {
        method: 'POST',
        body: JSON.stringify(payload),
      }),
    verifyEmail: (token: string) =>
      request<{ success: boolean; message: string }>('/auth/verify-email', {
        method: 'POST',
        body: JSON.stringify({ token }),
      }),
    resendVerification: (email: string) =>
      request<{ success: boolean; message: string }>('/auth/resend-verification', {
        method: 'POST',
        body: JSON.stringify({ email }),
      }),
    forgotPassword: (email: string) =>
      request<{ success: boolean; message: string }>('/auth/forgot-password', {
        method: 'POST',
        body: JSON.stringify({ email }),
      }),
    resetPassword: (payload: { token: string; password: string; confirmPassword: string }) =>
      request<{ success: boolean; message: string }>('/auth/reset-password', {
        method: 'POST',
        body: JSON.stringify(payload),
      }),
  },
  oauth: {
    submitConsent: (payload: {
      action: 'allow' | 'deny';
      client_id: string;
      redirect_uri: string;
      scope: string;
      state: string;
      code_challenge: string;
      code_challenge_method: string;
      nonce?: string;
    }) =>
      request<{ redirectTo: string; code?: string }>('/oauth/consent', {
        method: 'POST',
        body: JSON.stringify(payload),
      }),
  },
  user: {
    updateProfile: (payload: { firstName?: string; lastName?: string }) =>
      request<{ user: User; message: string }>('/users/me', {
        method: 'PATCH',
        body: JSON.stringify(payload),
      }),
    changePassword: (payload: {
      currentPassword: string;
      newPassword: string;
      confirmPassword: string;
    }) =>
      request<{ success: boolean; message: string }>('/users/me/password', {
        method: 'PATCH',
        body: JSON.stringify(payload),
      }),
    getSessions: () => request<{ sessions: SessionItem[] }>('/users/me/sessions'),
    revokeSession: (sessionId: string) =>
      request<{ message: string }>(`/users/me/sessions/${sessionId}`, {
        method: 'DELETE',
      }),
    getActivity: (limit = 25) =>
      request<{ activity: AuditLogItem[] }>(`/users/me/activity?limit=${limit}`),
    getConnectedApps: () => request<{ apps: ConnectedApp[] }>('/api/user/connected-apps'),
    revokeConnectedApp: (clientId: string) =>
      request<{ message: string }>(`/api/user/connected-apps/${encodeURIComponent(clientId)}`, {
        method: 'DELETE',
      }),
  },
  organizations: {
    list: () => request<{ organizations: OrganizationSummary[] }>('/organizations'),
    create: (payload: {
      name: string;
      slug?: string;
      logoUrl?: string | null;
      primaryColor?: string;
      loginTitle?: string | null;
      requireMfa?: boolean;
    }) =>
      request<{ organization: OrganizationSummary }>('/organizations', {
        method: 'POST',
        body: JSON.stringify(payload),
      }),
    getDetails: (orgId: string) =>
      request<{
        organization: OrganizationDetails;
        myRole: TenantRole;
        myPermissions: string[];
      }>(`/organizations/${orgId}`),
    updateBranding: (
      orgId: string,
      payload: {
        name?: string;
        logoUrl?: string | null;
        primaryColor?: string;
        loginTitle?: string | null;
        requireMfa?: boolean;
      }
    ) =>
      request<{ organization: OrganizationDetails; message: string }>(`/organizations/${orgId}`, {
        method: 'PATCH',
        body: JSON.stringify(payload),
      }),
    addMember: (
      orgId: string,
      payload: {
        email: string;
        role: TenantRole;
        department?: string | null;
        allowedServices?: string[];
      }
    ) =>
      request<{ member: OrganizationMember; message: string }>(`/organizations/${orgId}/members`, {
        method: 'POST',
        body: JSON.stringify(payload),
      }),
    updateMember: (
      orgId: string,
      memberUserId: string,
      payload: {
        role: TenantRole;
        department?: string | null;
        allowedServices?: string[];
      }
    ) =>
      request<{ membership: OrganizationMember; message: string }>(
        `/organizations/${orgId}/members/${memberUserId}`,
        {
          method: 'PATCH',
          body: JSON.stringify(payload),
        }
      ),
    removeMember: (orgId: string, memberUserId: string) =>
      request<{ message: string }>(`/organizations/${orgId}/members/${memberUserId}`, {
        method: 'DELETE',
      }),
  },
  admin: {
    getStats: () =>
      request<{
        totalUsers: number;
        activeUsers: number;
        suspendedUsers: number;
        recentAuditLogs: AuditLogItem[];
      }>('/admin/stats'),
    listUsers: (params?: { limit?: number; offset?: number; search?: string; status?: string }) => {
      const q = new URLSearchParams();
      if (params?.limit) q.set('limit', String(params.limit));
      if (params?.offset) q.set('offset', String(params.offset));
      if (params?.search) q.set('search', params.search);
      if (params?.status) q.set('status', params.status);
      return request<{ users: User[]; total: number; limit: number; offset: number }>(
        `/admin/users?${q.toString()}`
      );
    },
    getAuditLogs: (limit = 25) =>
      request<{ logs: AuditLogItem[]; total: number }>(`/admin/audit-logs?limit=${limit}`),
    listClients: () => request<{ clients: OAuthClientItem[] }>('/admin/clients'),
    toggleClientStatus: (clientId: string, isActive: boolean) =>
      request<{ client: OAuthClientItem }>(`/admin/clients/${encodeURIComponent(clientId)}/status`, {
        method: 'PATCH',
        body: JSON.stringify({ isActive }),
      }),
  },
};
