const BASE_URL = process.env.NEXT_PUBLIC_IDENTITY_SERVER_URL || 'http://localhost:5000';

export interface ApiResponse<T = any> {
  success: boolean;
  data?: T;
  error?: {
    code: string;
    message: string;
    details?: any;
  };
}

export interface User {
  id: string;
  email: string;
  firstName: string;
  lastName: string;
  role: 'USER' | 'ADMIN';
  status: 'ACTIVE' | 'SUSPENDED';
  emailVerified: boolean;
  emailVerifiedAt: string | null;
  totpEnabled?: boolean;
  totpVerifiedAt?: string | null;
  lastLoginAt: string | null;
  createdAt: string;
  updatedAt: string;
}

export interface TotpSetupData {
  secret: string;
  otpauthUrl: string;
  qrCodeDataUrl: string;
  issuer: string;
  digits: number;
  period: number;
  setupToken?: string;
}

export interface ConsentItem {
  id: string;
  clientId: string;
  clientName: string;
  clientType?: string;
  launchUrl?: string | null;
  scopes: string[];
  grantedAt: string;
  updatedAt: string;
}

export type TenantRole = 'OWNER' | 'ADMIN' | 'MEMBER' | 'VIEWER';

export interface OrganizationItem {
  id: string;
  name: string;
  slug: string;
  isActive: boolean;
  createdAt: string;
  memberCount?: number;
  role: TenantRole;
  permissions: string[];
}

export interface OrganizationMemberItem {
  id: string;
  userId: string;
  email: string;
  firstName: string;
  lastName: string;
  userStatus: 'ACTIVE' | 'SUSPENDED';
  systemRole: 'USER' | 'ADMIN';
  role: TenantRole;
  permissions: string[];
  joinedAt: string;
}

export interface OrganizationDetails {
  id: string;
  name: string;
  slug: string;
  isActive: boolean;
  createdAt: string;
  members: OrganizationMemberItem[];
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
  metadata?: any;
  actor?: {
    id: string;
    email: string;
    firstName: string;
    lastName: string;
  };
}

async function request<T>(endpoint: string, options: RequestInit = {}): Promise<T> {
  const isLocalAuthRoute =
    endpoint === '/auth/me' ||
    endpoint === '/auth/login' ||
    endpoint === '/auth/logout' ||
    endpoint === '/auth/otp/verify' ||
    endpoint === '/auth/totp/verify' ||
    endpoint === '/auth/totp/challenge';
  const url = isLocalAuthRoute ? `/api${endpoint}` : `${BASE_URL}${endpoint}`;
  const headers = new Headers(options.headers || {});

  if (!headers.has('Content-Type') && options.body && typeof options.body === 'string') {
    headers.set('Content-Type', 'application/json');
  }

  // Required for CSRF protection on state-changing requests
  headers.set('X-IdentityHub-Client', 'true');

  const res = await fetch(url, {
    ...options,
    headers,
    credentials: 'include', // Sends HttpOnly identityhub_session cookie
  });

  let data: any;
  try {
    data = await res.json();
  } catch {
    throw new Error('Invalid JSON response received from identity server');
  }

  if (!res.ok || !data.success) {
    const errorMsg = data?.error?.message || `Request failed with status ${res.status}`;
    const err = new Error(errorMsg) as any;
    err.code = data?.error?.code || 'UNKNOWN_ERROR';
    err.details = data?.error?.details;
    err.status = res.status;
    throw err;
  }

  return data.data;
}

export const api = {
  auth: {
    getMe: () => request<{ user: User }>('/auth/me'),
    login: (credentials: { email: string; password: string; totpCode?: string }) =>
      request<{ user?: User; requiresTotp?: boolean; mfaToken?: string; message: string }>('/auth/login', {
        method: 'POST',
        body: JSON.stringify(credentials),
      }),
    register: (payload: {
      firstName: string;
      lastName: string;
      email: string;
      password: string;
      confirmPassword: string;
      setupTotp?: boolean;
    }) =>
      request<{ user: User; totpSetup?: TotpSetupData; message: string }>('/auth/register', {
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
    sendOtp: (email: string) =>
      request<{ success: boolean; message: string }>('/auth/otp/send', {
        method: 'POST',
        body: JSON.stringify({ email }),
      }),
    verifyOtp: (payload: { email: string; code: string }) =>
      request<{ user?: User; requiresTotp?: boolean; mfaToken?: string; message: string }>('/auth/otp/verify', {
        method: 'POST',
        body: JSON.stringify(payload),
      }),
    verifyTotp: (payload: { email: string; code: string }) =>
      request<{ user: User; message: string }>('/auth/totp/verify', {
        method: 'POST',
        body: JSON.stringify(payload),
      }),
    verifyTotpChallenge: (payload: { mfaToken: string; code: string }) =>
      request<{ user: User; message: string }>('/auth/totp/challenge', {
        method: 'POST',
        body: JSON.stringify(payload),
      }),
    confirmSignupTotp: (payload: { setupToken: string; code: string }) =>
      request<{ user: User; message: string }>('/auth/totp/confirm-signup', {
        method: 'POST',
        body: JSON.stringify(payload),
      }),
    beginTotpSetup: () =>
      request<TotpSetupData>('/auth/totp/setup', {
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
  },
  user: {
    getProfile: () => request<{ user: User }>('/users/me'),
    updateProfile: (data: { firstName?: string; lastName?: string }) =>
      request<{ user: User; message: string }>('/users/me', {
        method: 'PATCH',
        body: JSON.stringify(data),
      }),
    changePassword: (data: {
      currentPassword: string;
      newPassword: string;
      confirmPassword: string;
    }) =>
      request<{ success: boolean; message: string }>('/users/me/password', {
        method: 'PATCH',
        body: JSON.stringify(data),
      }),
    getActivity: (limit = 25) =>
      request<{ activity: AuditLogItem[] }>(`/users/me/activity?limit=${limit}`),
    getSessions: () => request<{ sessions: SessionItem[] }>('/users/me/sessions'),
    revokeSession: (sessionId: string) =>
      request<{ message: string }>(`/users/me/sessions/${sessionId}`, {
        method: 'DELETE',
      }),
    getConsents: () => request<{ consents: ConsentItem[] }>('/users/consents'),
    revokeConsent: (clientId: string) =>
      request<{ message: string }>(`/users/consents/${encodeURIComponent(clientId)}`, {
        method: 'DELETE',
      }),
  },
  organizations: {
    list: () => request<{ organizations: OrganizationItem[] }>('/organizations'),
    create: (payload: { name: string; slug?: string }) =>
      request<{ organization: OrganizationItem }>('/organizations', {
        method: 'POST',
        body: JSON.stringify(payload),
      }),
    getDetails: (organizationId: string) =>
      request<{
        organization: OrganizationDetails;
        myRole: TenantRole;
        myPermissions: string[];
      }>(`/organizations/${organizationId}`),
    addMember: (organizationId: string, payload: { email: string; role: TenantRole }) =>
      request<{ member: OrganizationMemberItem; message: string }>(
        `/organizations/${organizationId}/members`,
        {
          method: 'POST',
          body: JSON.stringify(payload),
        }
      ),
    updateMemberRole: (organizationId: string, memberUserId: string, role: TenantRole) =>
      request<{ membership: any; message: string }>(
        `/organizations/${organizationId}/members/${memberUserId}`,
        {
          method: 'PATCH',
          body: JSON.stringify({ role }),
        }
      ),
    removeMember: (organizationId: string, memberUserId: string) =>
      request<{ message: string }>(`/organizations/${organizationId}/members/${memberUserId}`, {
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
    getUserDetails: (userId: string) =>
      request<{ user: User; sessions: SessionItem[]; activity: AuditLogItem[] }>(
        `/admin/users/${userId}`
      ),
    updateUserStatus: (userId: string, status: 'ACTIVE' | 'SUSPENDED') =>
      request<{ user: User; message: string }>(`/admin/users/${userId}/status`, {
        method: 'PATCH',
        body: JSON.stringify({ status }),
      }),
    updateUserRole: (userId: string, role: 'USER' | 'ADMIN') =>
      request<{ user: User; message: string }>(`/admin/users/${userId}/role`, {
        method: 'PATCH',
        body: JSON.stringify({ role }),
      }),
    revokeUserSessions: (userId: string) =>
      request<{ revokedCount: number; message: string }>(
        `/admin/users/${userId}/revoke-sessions`,
        {
          method: 'POST',
        }
      ),
    getAuditLogs: (params?: { limit?: number; offset?: number; action?: string }) => {
      const q = new URLSearchParams();
      if (params?.limit) q.set('limit', String(params.limit));
      if (params?.offset) q.set('offset', String(params.offset));
      if (params?.action) q.set('action', params.action);
      return request<{ logs: AuditLogItem[]; total: number; limit: number; offset: number }>(
        `/admin/audit-logs?${q.toString()}`
      );
    },
  },
  health: {
    checkHealth: () => request<any>('/health'),
    checkReady: () => request<any>('/ready'),
    checkEmail: () => request<any>('/health/email'),
  },
};
