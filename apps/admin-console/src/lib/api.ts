import type {
  AppServiceUserItem,
  ApplicationType,
  DatabaseHealthSnapshot,
  SuperAdminProfile,
  SuperAdminRole,
  SystemRole,
  UserStatus,
} from '@identityhub/shared-types';

export type {
  AppServiceUserItem,
  ApplicationType,
  DatabaseHealthSnapshot,
  SuperAdminProfile,
  SuperAdminRole,
  SystemRole,
  UserStatus,
};

export type AdminAppServiceUser = AppServiceUserItem;

export interface AdminUser {
  id: string;
  email: string;
  username?: string | null;
  firstName: string;
  lastName: string;
  role: SystemRole;
  status: UserStatus;
  emailVerified: boolean;
  totpEnabled: boolean;
  lastLoginAt: string | null;
  createdAt: string;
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

export interface AdminApplicationItem {
  id: string;
  name: string;
  slug: string;
  applicationType: ApplicationType;
  ownerUserId: string;
  isActive: boolean;
  clientCount: number;
  createdAt: string;
  updatedAt: string;
}

export interface AdminOAuthClient {
  id: string;
  clientId: string;
  appname?: string | null;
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

export interface AdminSessionItem {
  id: string;
  userId: string;
  userEmail: string | null;
  deviceName: string;
  browser: string;
  os: string;
  ipAddress: string | null;
  lastActiveAt: string;
  expiresAt: string;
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
let cachedCsrfToken: string | null = null;
let csrfPromise: Promise<string | null> | null = null;

async function getCsrfToken(forceRefresh = false): Promise<string | null> {
  if (cachedCsrfToken && !forceRefresh) return cachedCsrfToken;
  if (!forceRefresh && csrfPromise) return csrfPromise;
  if (forceRefresh) cachedCsrfToken = null;
  csrfPromise = fetch(`/api/idp/api/public/csrf-token${forceRefresh ? '?refresh=1' : ''}`, {
    method: 'GET',
    credentials: 'include',
    cache: 'no-store',
  })
    .then(async (res) => {
      if (!res.ok) {
        cachedCsrfToken = null;
        return null;
      }
      const body = await res.json().catch(() => null);
      const token = (body?.data?.csrfToken as string) || null;
      cachedCsrfToken = token;
      return token;
    })
    .catch(() => {
      cachedCsrfToken = null;
      return null;
    })
    .finally(() => {
      csrfPromise = null;
    });
  return csrfPromise;
}

export class ApiError extends Error {
  public readonly status: number;
  public readonly code: string;

  constructor(message: string, status: number, code = 'REQUEST_FAILED') {
    super(message);
    this.status = status;
    this.code = code;
  }
}

async function request<T>(endpoint: string, options: RequestInit = {}, retriedCsrf = false): Promise<T> {
  const method = (options.method || 'GET').toUpperCase();
  const headers = new Headers(options.headers || {});
  headers.set('Accept', 'application/json');
  if (options.body && typeof options.body === 'string' && !headers.has('Content-Type')) {
    headers.set('Content-Type', 'application/json');
  }
  if (MUTATING_METHODS.has(method)) {
    headers.set('X-IdentityHub-Client', 'true');
    if (!headers.has('X-CSRF-Token')) {
      const csrf = await getCsrfToken(false);
      if (csrf) headers.set('X-CSRF-Token', csrf);
    }
  }

  const res = await fetch(`/api/idp${endpoint}`, {
    ...options,
    method,
    headers,
    credentials: 'include',
    cache: 'no-store',
  });

  const payload = await res.json().catch(() => null);
  if (res.status === 403 && payload?.error?.code === 'CSRF_INVALID_TOKEN' && !retriedCsrf) {
    const fresh = await getCsrfToken(true);
    if (fresh) {
      headers.set('X-CSRF-Token', fresh);
      return request<T>(endpoint, { ...options, headers }, true);
    }
  }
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
  getMe: () =>
    request<{ superAdmin: SuperAdminProfile; permissions: string[] }>('/admin/auth/me'),
  login: (payload: { email: string; password: string }) =>
    request<{
      requiresTotp?: boolean;
      mfaToken?: string;
      superAdmin: SuperAdminProfile;
      message: string;
    }>('/admin/auth/login', {
      method: 'POST',
      body: JSON.stringify(payload),
    }),
  sendOtp: (email: string) =>
    request<{ success: boolean; message: string }>('/admin/auth/otp/send', {
      method: 'POST',
      body: JSON.stringify({ email }),
    }),
  verifyOtp: (payload: { email: string; code: string }) =>
    request<{
      requiresTotp?: boolean;
      mfaToken?: string;
      superAdmin: SuperAdminProfile;
      message: string;
    }>('/admin/auth/otp/verify', {
      method: 'POST',
      body: JSON.stringify(payload),
    }),
  verifyTotp: (payload: { email: string; code: string }) =>
    request<{ superAdmin: SuperAdminProfile; message: string }>('/admin/auth/totp/verify', {
      method: 'POST',
      body: JSON.stringify(payload),
    }),
  verifyTotpChallenge: (payload: { mfaToken: string; code: string }) =>
    request<{ superAdmin: SuperAdminProfile; message: string }>('/admin/auth/totp/challenge', {
      method: 'POST',
      body: JSON.stringify(payload),
    }),
  beginTotpSetup: () =>
    request<{
      secret: string;
      otpauthUrl: string;
      qrCodeDataUrl: string;
      issuer: string;
      digits: number;
      period: number;
    }>('/admin/auth/totp/setup', { method: 'POST' }),
  confirmTotpSetup: (code: string) =>
    request<{ superAdmin: SuperAdminProfile; recoveryCodes: string[] }>('/admin/auth/totp/confirm', {
      method: 'POST',
      body: JSON.stringify({ code }),
    }),
  disableTotp: (payload: { password?: string; code?: string }) =>
    request<{ superAdmin: SuperAdminProfile }>('/admin/auth/totp/disable', {
      method: 'POST',
      body: JSON.stringify(payload),
    }),
  forgotPassword: (email: string) =>
    request<{ success: boolean; message: string }>('/admin/auth/forgot-password', {
      method: 'POST',
      body: JSON.stringify({ email }),
    }),
  resetPassword: (payload: { token: string; newPassword: string; confirmPassword: string }) =>
    request<{ success: boolean; message: string }>('/admin/auth/reset-password', {
      method: 'POST',
      body: JSON.stringify(payload),
    }),
  sendOwnEmailOtp: (payload: { newEmail: string; currentPassword: string }) =>
    request<{ success: boolean; message: string }>('/admin/auth/email/otp', {
      method: 'POST',
      body: JSON.stringify(payload),
    }),
  changeOwnEmail: (payload: { newEmail: string; currentPassword: string; otpCode: string }) =>
    request<{ superAdmin: SuperAdminProfile }>('/admin/auth/email', {
      method: 'PATCH',
      body: JSON.stringify(payload),
    }),
  sendOwnPasswordOtp: (payload: { currentPassword: string }) =>
    request<{ success: boolean; message: string }>('/admin/auth/password/otp', {
      method: 'POST',
      body: JSON.stringify(payload),
    }),
  changeOwnPassword: (payload: {
    currentPassword: string;
    newPassword: string;
    confirmPassword: string;
    otpCode: string;
  }) =>
    request<{ success: boolean; message: string }>('/admin/auth/password', {
      method: 'PATCH',
      body: JSON.stringify(payload),
    }),
  logout: () => request<{ message: string }>('/admin/auth/logout', { method: 'POST' }),
  listSuperAdmins: () =>
    request<{ superAdmins: SuperAdminProfile[] }>('/admin/superadmins'),
  createSuperAdmin: (payload: {
    email: string;
    firstName: string;
    lastName: string;
    password: string;
    role: SuperAdminRole;
  }) =>
    request<{ superAdmin: SuperAdminProfile; message: string }>('/admin/superadmins', {
      method: 'POST',
      body: JSON.stringify(payload),
    }),
  updateSuperAdminEmail: (id: string, email: string) =>
    request<{ superAdmin: SuperAdminProfile }>(
      `/admin/superadmins/${encodeURIComponent(id)}/email`,
      {
        method: 'PATCH',
        body: JSON.stringify({ email }),
      }
    ),
  updateSuperAdminRole: (id: string, role: SuperAdminRole) =>
    request<{ superAdmin: SuperAdminProfile }>(`/admin/superadmins/${encodeURIComponent(id)}/role`, {
      method: 'PATCH',
      body: JSON.stringify({ role }),
    }),
  updateSuperAdminStatus: (id: string, status: UserStatus) =>
    request<{ superAdmin: SuperAdminProfile }>(
      `/admin/superadmins/${encodeURIComponent(id)}/status`,
      {
        method: 'PATCH',
        body: JSON.stringify({ status }),
      }
    ),
  revokeSuperAdminSessions: (id: string) =>
    request<{ revokedCount: number }>(
      `/admin/superadmins/${encodeURIComponent(id)}/revoke-sessions`,
      { method: 'POST' }
    ),
  deleteSuperAdmin: (id: string) =>
    request<{ deleted: boolean }>(`/admin/superadmins/${encodeURIComponent(id)}`, {
      method: 'DELETE',
    }),
  getHealth: async (): Promise<DatabaseHealthSnapshot> => {
    const res = await fetch('/api/idp/api/health', {
      credentials: 'include',
      cache: 'no-store',
    });
    return (await res.json()) as DatabaseHealthSnapshot;
  },
  triggerSyncReplay: () =>
    request<{ replayed: number; failed: number; remaining: number }>('/admin/database/sync', {
      method: 'POST',
    }),
  getStats: () =>
    request<{
      totalUsers: number;
      activeUsers: number;
      suspendedUsers: number;
      totalAppServiceUsers?: number;
      totalOrganizations?: number;
      totalApplications?: number;
    }>('/admin/stats'),
  listAppUsers: (search = '') =>
    request<{ appUsers: AdminAppServiceUser[] }>(
      `/admin/app-users${search ? `?search=${encodeURIComponent(search)}` : ''}`
    ),
  updateAppUserStatus: (id: string, status: UserStatus) =>
    request<{ appUser: AdminAppServiceUser }>(`/admin/app-users/${encodeURIComponent(id)}/status`, {
      method: 'PATCH',
      body: JSON.stringify({ status }),
    }),
  revokeAppUserSessions: (id: string) =>
    request<{ revokedCount: number }>(
      `/admin/app-users/${encodeURIComponent(id)}/revoke-sessions`,
      { method: 'POST' }
    ),
  deleteAppUser: (id: string) =>
    request<{ deleted: boolean }>(`/admin/app-users/${encodeURIComponent(id)}`, {
      method: 'DELETE',
    }),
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
  listOrganizations: () =>
    request<{ organizations: AdminOrganization[] }>('/admin/organizations'),
  toggleOrganizationStatus: (orgId: string, isActive: boolean) =>
    request<{ organization: AdminOrganization }>(`/admin/organizations/${orgId}/status`, {
      method: 'PATCH',
      body: JSON.stringify({ isActive }),
    }),
  listApplications: () =>
    request<{ applications: AdminApplicationItem[] }>('/admin/applications'),
  listClients: () => request<{ clients: AdminOAuthClient[] }>('/admin/clients'),
  toggleClientStatus: (clientId: string, isActive: boolean) =>
    request<{ client: AdminOAuthClient }>(
      `/admin/clients/${encodeURIComponent(clientId)}/status`,
      {
        method: 'PATCH',
        body: JSON.stringify({ isActive }),
      }
    ),
  listSessions: () => request<{ sessions: AdminSessionItem[] }>('/admin/sessions'),
  getAuditLogs: (action = '') =>
    request<{ logs: AdminAuditLog[]; total: number }>(
      `/admin/audit-logs?limit=60${action ? `&action=${encodeURIComponent(action)}` : ''}`
    ),
};
