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
  username?: string | null;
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

export interface AuthResponse {
  user?: User;
  requiresTotp?: boolean;
  mfaToken?: string;
  requiresMfaSetup?: boolean;
  totpSetup?: TotpSetupPayload;
  recoveryCodes?: string[];
  message: string;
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
    getBranding: (params?: {
      org?: string;
      clientId?: string;
      appname?: string;
      appId?: string;
    }) => {
      const q = new URLSearchParams();
      if (params?.org) q.set('org', params.org);
      if (params?.clientId) q.set('client_id', params.clientId);
      if (params?.appname) q.set('appname', params.appname);
      if (params?.appId) q.set('app_id', params.appId);
      const qs = q.toString();
      return request<{ branding: OrgBranding }>(`/api/public/branding${qs ? `?${qs}` : ''}`);
    },
  },
  auth: {
    getMe: () => request<{ user: User; permissions: string[] }>('/auth/me'),
    login: (payload: {
      identifier?: string;
      email?: string;
      password: string;
      totpCode?: string;
      clientId?: string;
      appname?: string;
    }) =>
      request<AuthResponse>('/auth/login', {
        method: 'POST',
        body: JSON.stringify(payload),
      }),
    register: (payload: {
      firstName: string;
      lastName: string;
      username?: string;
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
    sendOtp: (email: string, clientId?: string) =>
      request<{ success: boolean; message: string }>('/auth/otp/send', {
        method: 'POST',
        body: JSON.stringify({ email, ...(clientId ? { clientId } : {}) }),
      }),
    verifyOtp: (payload: { email: string; code: string; clientId?: string }) =>
      request<AuthResponse>('/auth/otp/verify', {
        method: 'POST',
        body: JSON.stringify(payload),
      }),
    verifyTotpLogin: (payload: {
      identifier?: string;
      email?: string;
      code: string;
      clientId?: string;
    }) =>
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
      request<{ user: User; recoveryCodes?: string[]; message: string }>('/auth/totp/confirm-signup', {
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
};
