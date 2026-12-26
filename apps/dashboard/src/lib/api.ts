import type {
  ConnectedApp,
  OrganizationEmployeeRow,
  SystemRole,
  TenantRole,
  UserAppOrganizationSuite,
  UserAppServiceClient,
  UserAppsOverview,
  UserStatus,
} from '@identityhub/shared-types';

export type {
  ConnectedApp,
  OrganizationEmployeeRow,
  SystemRole,
  TenantRole,
  UserAppOrganizationSuite,
  UserAppServiceClient,
  UserAppsOverview,
  UserStatus,
};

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

export interface OrganizationSummary {
  id: string;
  name: string;
  slug: string;
  role: TenantRole;
  department: string | null;
  allowedServices: string[];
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

export const dashboardApi = {
  auth: {
    getMe: () => request<{ user: User; permissions: string[] }>('/auth/me'),
    logout: () => request<{ message: string }>('/auth/logout', { method: 'POST' }),
    logoutAll: () => request<{ message: string }>('/auth/logout-all', { method: 'POST' }),
    resendVerification: (email: string) =>
      request<{ message: string }>('/auth/resend-verification', {
        method: 'POST',
        body: JSON.stringify({ email }),
      }),
    beginTotpSetup: () => request<TotpSetupPayload>('/auth/totp/setup', { method: 'POST' }),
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
      request<{ message: string }>('/users/me/password', {
        method: 'PATCH',
        body: JSON.stringify(payload),
      }),
    getSessions: () => request<{ sessions: SessionItem[] }>('/users/me/sessions'),
    revokeSession: (sessionId: string) =>
      request<{ message: string }>(`/users/me/sessions/${sessionId}`, { method: 'DELETE' }),
    getOrganizations: () => request<{ organizations: OrganizationSummary[] }>('/organizations'),
    getConnectedApps: () => request<{ apps: ConnectedApp[] }>('/api/user/connected-apps'),
    revokeConnectedApp: (clientId: string) =>
      request<{ message: string }>(`/api/user/connected-apps/${encodeURIComponent(clientId)}`, {
        method: 'DELETE',
      }),
  },
  apps: {
    getOverview: () => request<UserAppsOverview>('/api/user/apps'),
    createOrganizationSuite: (payload: {
      name: string;
      slug?: string;
      logoUrl?: string | null;
      primaryColor: string;
      loginTitle?: string | null;
      requireMfa: boolean;
      services: Array<{
        name: string;
        serviceKey: string;
        redirectUri: string;
        clientType: 'PUBLIC' | 'CONFIDENTIAL';
      }>;
    }) =>
      request<{
        kind: 'ORGANIZATION_SUITE';
        organization: UserAppOrganizationSuite;
        clientSecrets: Record<string, string>;
        oidcDiscoveryUrl: string;
      }>('/api/user/apps', {
        method: 'POST',
        body: JSON.stringify({ kind: 'ORGANIZATION_SUITE', ...payload }),
      }),
    createPersonalApp: (payload: {
      name: string;
      redirectUri: string;
      allowedScopes: Array<'openid' | 'profile' | 'email' | 'offline_access'>;
      clientType: 'PUBLIC' | 'CONFIDENTIAL';
    }) =>
      request<{
        kind: 'PERSONAL_APP';
        app: UserAppServiceClient;
        clientSecret: string;
        oidcDiscoveryUrl: string;
      }>('/api/user/apps', {
        method: 'POST',
        body: JSON.stringify({ kind: 'PERSONAL_APP', ...payload }),
      }),
    addOrganizationService: (payload: {
      organizationId: string;
      name: string;
      serviceKey: string;
      redirectUri: string;
      clientType: 'PUBLIC' | 'CONFIDENTIAL';
    }) =>
      request<{
        kind: 'ORGANIZATION_SERVICE';
        service: UserAppServiceClient;
        clientSecret: string;
        oidcDiscoveryUrl: string;
      }>('/api/user/apps', {
        method: 'POST',
        body: JSON.stringify({ kind: 'ORGANIZATION_SERVICE', ...payload }),
      }),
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
      request<{ organization: UserAppOrganizationSuite }>(`/api/user/apps/${orgId}/branding`, {
        method: 'PATCH',
        body: JSON.stringify(payload),
      }),
    rotateClientSecret: (clientId: string) =>
      request<{ client: UserAppServiceClient; clientSecret: string }>(
        `/api/user/apps/clients/${encodeURIComponent(clientId)}/rotate-secret`,
        { method: 'POST' }
      ),
    addEmployee: (
      orgId: string,
      payload: {
        email: string;
        role: TenantRole;
        department?: string | null;
        allowedServices: string[];
      }
    ) =>
      request<{ employee: OrganizationEmployeeRow }>(`/api/user/orgs/${orgId}/employees`, {
        method: 'POST',
        body: JSON.stringify(payload),
      }),
    updateEmployeeServices: (
      orgId: string,
      userId: string,
      payload: {
        allowedServices: string[];
        department?: string | null;
        role?: TenantRole;
      }
    ) =>
      request<{ membership: { allowedServices: string[]; department: string | null; role: TenantRole } }>(
        `/api/user/orgs/${orgId}/employees/${userId}/services`,
        {
          method: 'PATCH',
          body: JSON.stringify(payload),
        }
      ),
  },
};
