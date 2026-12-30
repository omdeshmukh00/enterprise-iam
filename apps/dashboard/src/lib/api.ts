import type {
  ApplicationBrandingConfig,
  ApplicationCredentialItem,
  ApplicationDetails,
  ApplicationSessionItem,
  ApplicationSummary,
  ApplicationType,
  AuthenticationConfiguration,
  ConnectedApp,
  OrganizationEmployeeRow,
  OrganizationInvitationItem,
  ServiceItem,
  SystemRole,
  TenantRole,
  UserAppOrganizationSuite,
  UserAppServiceClient,
  UserAppsOverview,
  UserStatus,
} from '@identityhub/shared-types';

export type {
  ApplicationBrandingConfig,
  ApplicationCredentialItem,
  ApplicationDetails,
  ApplicationSessionItem,
  ApplicationSummary,
  ApplicationType,
  AuthenticationConfiguration,
  ConnectedApp,
  OrganizationEmployeeRow,
  OrganizationInvitationItem,
  ServiceItem,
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
  username?: string | null;
  avatarUrl?: string | null;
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
  deviceName?: string | null;
  browser?: string | null;
  os?: string | null;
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
      request<{ user: User; recoveryCodes?: string[]; message: string }>('/auth/totp/confirm', {
        method: 'POST',
        body: JSON.stringify({ code }),
      }),
    regenerateRecoveryCodes: (password: string) =>
      request<{ recoveryCodes: string[]; message: string }>('/auth/totp/recovery-codes', {
        method: 'POST',
        body: JSON.stringify({ password }),
      }),
    disableTotp: (payload: { password: string; code?: string }) =>
      request<{ user: User; message: string }>('/auth/totp/disable', {
        method: 'POST',
        body: JSON.stringify(payload),
      }),
  },

  user: {
    updateProfile: (payload: { firstName?: string; lastName?: string; username?: string }) =>
      request<{ user: User; message: string }>('/users/me', {
        method: 'PATCH',
        body: JSON.stringify(payload),
      }),
    sendEmailOtp: (payload: { newEmail: string; currentPassword: string }) =>
      request<{ success: boolean; message: string }>('/users/me/email/otp', {
        method: 'POST',
        body: JSON.stringify(payload),
      }),
    changeEmail: (payload: { newEmail: string; currentPassword: string; otpCode: string }) =>
      request<{ user: User; message: string }>('/users/me/email', {
        method: 'PATCH',
        body: JSON.stringify(payload),
      }),
    sendPasswordOtp: (payload: { currentPassword: string }) =>
      request<{ success: boolean; message: string }>('/users/me/password/otp', {
        method: 'POST',
        body: JSON.stringify(payload),
      }),
    changePassword: (payload: {
      currentPassword: string;
      newPassword: string;
      confirmPassword: string;
      otpCode: string;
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

  applications: {
    list: () => request<{ applications: ApplicationSummary[] }>('/api/applications'),
    create: (payload: {
      name: string;
      slug?: string;
      applicationType: ApplicationType;
      logoUrl?: string | null;
      redirectUri?: string;
      authConfig?: AuthenticationConfiguration;
      organization?: {
        name: string;
        slug?: string;
        logoUrl?: string | null;
        primaryServiceName?: string;
        primaryServiceKey?: string;
        primaryServiceAppUrl?: string;
        primaryServiceRedirectUri?: string;
      };
    }) =>
      request<{
        application: ApplicationDetails;
        initialSecrets: Record<string, string>;
        iamSecretKey: string | null;
        iamIdentityUrl: string;
      }>('/api/applications', {
        method: 'POST',
        body: JSON.stringify(payload),
      }),
    get: (applicationId: string) =>
      request<{ application: ApplicationDetails }>(`/api/applications/${encodeURIComponent(applicationId)}`),
    update: (
      applicationId: string,
      payload: { name?: string; logoUrl?: string | null; isActive?: boolean }
    ) =>
      request<{ application: ApplicationSummary }>(`/api/applications/${encodeURIComponent(applicationId)}`, {
        method: 'PATCH',
        body: JSON.stringify(payload),
      }),
    remove: (applicationId: string) =>
      request<{ message: string }>(`/api/applications/${encodeURIComponent(applicationId)}`, {
        method: 'DELETE',
      }),
    updateAuthConfig: (applicationId: string, config: AuthenticationConfiguration) =>
      request<{ authConfig: AuthenticationConfiguration }>(
        `/api/applications/${encodeURIComponent(applicationId)}/authentication`,
        {
          method: 'PUT',
          body: JSON.stringify(config),
        }
      ),
    updateBranding: (
      applicationId: string,
      payload: Partial<{
        appName: string | null;
        orgName: string | null;
        logoUrl: string | null;
        faviconUrl: string | null;
        primaryColor: string;
        buttonColor: string;
        cardTitle: string | null;
        cardSubtitle: string | null;
        backgroundColor: string;
        borderRadius: string;
        allowSignup: boolean;
        allowForgotPassword: boolean;
        requireMfa: boolean;
      }>
    ) =>
      request<{ branding: ApplicationBrandingConfig }>(
        `/api/applications/${encodeURIComponent(applicationId)}/branding`,
        {
          method: 'PUT',
          body: JSON.stringify(payload),
        }
      ),
    updateRedirects: (
      applicationId: string,
      payload: { clientId?: string; redirectUris: string[]; logoutUris?: string[] }
    ) =>
      request<{ client: UserAppServiceClient }>(
        `/api/applications/${encodeURIComponent(applicationId)}/redirects`,
        {
          method: 'PUT',
          body: JSON.stringify(payload),
        }
      ),
    createCredential: (applicationId: string, payload: { clientId?: string; name?: string }) =>
      request<{ credential: ApplicationCredentialItem; rawSecret: string }>(
        `/api/applications/${encodeURIComponent(applicationId)}/credentials`,
        {
          method: 'POST',
          body: JSON.stringify(payload),
        }
      ),
    rotateCredential: (applicationId: string, credId: string) =>
      request<{ credential: ApplicationCredentialItem; rawSecret: string }>(
        `/api/applications/${encodeURIComponent(applicationId)}/credentials/${encodeURIComponent(credId)}/rotate`,
        { method: 'POST' }
      ),
    revokeCredential: (applicationId: string, credId: string) =>
      request<{ message: string }>(
        `/api/applications/${encodeURIComponent(applicationId)}/credentials/${encodeURIComponent(credId)}`,
        { method: 'DELETE' }
      ),
    createService: (
      applicationId: string,
      payload: {
        name: string;
        serviceKey: string;
        appname: string;
        appUrl: string;
        redirectUri: string;
        logoutUrl?: string | null;
        logoUrl?: string | null;
        accessPolicy?: 'RBAC' | 'ALL_MEMBERS';
        clientType?: 'CONFIDENTIAL' | 'PUBLIC';
      }
    ) =>
      request<{
        service: ServiceItem;
        credential: ApplicationCredentialItem | null;
        iamSecretKey: string | null;
        iamIdentityUrl: string;
      }>(`/api/applications/${encodeURIComponent(applicationId)}/services`, {
        method: 'POST',
        body: JSON.stringify(payload),
      }),
    updateService: (
      applicationId: string,
      serviceId: string,
      payload: { name?: string; appUrl?: string; isActive?: boolean; redirectUris?: string[]; logoutUris?: string[] }
    ) =>
      request<{ service: ServiceItem }>(
        `/api/applications/${encodeURIComponent(applicationId)}/services/${encodeURIComponent(serviceId)}`,
        {
          method: 'PATCH',
          body: JSON.stringify(payload),
        }
      ),
    getUsers: (applicationId: string) =>
      request<{
        mode: ApplicationType;
        services: ServiceItem[];
        employees: OrganizationEmployeeRow[];
        invitations: OrganizationInvitationItem[];
        activeSessions: ApplicationSessionItem[];
      }>(`/api/applications/${encodeURIComponent(applicationId)}/users`),
    inviteUser: (
      applicationId: string,
      payload: {
        email: string;
        firstName?: string;
        lastName?: string;
        username?: string;
        password?: string;
        role: TenantRole;
        department?: string | null;
        allowedServices: string[];
      }
    ) =>
      request<{
        status: 'CREATED' | 'ADDED' | 'INVITED';
        appUser?: import('@identityhub/shared-types').AppServiceUserItem;
        invitation?: OrganizationInvitationItem;
      }>(`/api/applications/${encodeURIComponent(applicationId)}/users/invite`, {
        method: 'POST',
        body: JSON.stringify(payload),
      }),
    updateUserServices: (
      applicationId: string,
      userId: string,
      payload: { role?: TenantRole; department?: string | null; allowedServices: string[] }
    ) =>
      request<{ membership: unknown }>(
        `/api/applications/${encodeURIComponent(applicationId)}/users/${encodeURIComponent(userId)}/services`,
        {
          method: 'PUT',
          body: JSON.stringify(payload),
        }
      ),
    updateUserStatus: (applicationId: string, userId: string, status: 'ACTIVE' | 'SUSPENDED') =>
      request<{ appUser: import('@identityhub/shared-types').AppServiceUserItem }>(
        `/api/applications/${encodeURIComponent(applicationId)}/users/${encodeURIComponent(userId)}/status`,
        {
          method: 'PATCH',
          body: JSON.stringify({ status }),
        }
      ),
    revokeAppUserSessions: (applicationId: string, userId: string) =>
      request<{ revokedCount: number }>(
        `/api/applications/${encodeURIComponent(applicationId)}/users/${encodeURIComponent(userId)}/revoke-sessions`,
        { method: 'POST' }
      ),
    removeUser: (applicationId: string, userId: string) =>
      request<{ message: string }>(
        `/api/applications/${encodeURIComponent(applicationId)}/users/${encodeURIComponent(userId)}`,
        { method: 'DELETE' }
      ),
  revokeAppSession: (applicationId: string, sessionId: string) =>
      request<{ message: string }>(
        `/api/applications/${encodeURIComponent(applicationId)}/sessions/${encodeURIComponent(sessionId)}`,
        { method: 'DELETE' }
      ),
    getAccessMode: (applicationId: string) =>
      request<{
        accessPolicy: import('@identityhub/shared-types').AccessModeConfig;
        waitlistEntries: import('@identityhub/shared-types').WaitlistEntryItem[];
      }>(`/api/applications/${encodeURIComponent(applicationId)}/access-mode`),
    updateAccessMode: (
      applicationId: string,
      payload: import('@identityhub/shared-types').AccessModeConfig
    ) =>
      request<{ accessPolicy: import('@identityhub/shared-types').AccessModeConfig }>(
        `/api/applications/${encodeURIComponent(applicationId)}/access-mode`,
        {
          method: 'PUT',
          body: JSON.stringify(payload),
        }
      ),
    approveWaitlistEntry: (applicationId: string, entryId: string) =>
      request<{ entry: import('@identityhub/shared-types').WaitlistEntryItem }>(
        `/api/applications/${encodeURIComponent(applicationId)}/waitlist/${encodeURIComponent(entryId)}/approve`,
        { method: 'POST' }
      ),
    deleteWaitlistEntry: (applicationId: string, entryId: string) =>
      request<{ deleted: boolean }>(
        `/api/applications/${encodeURIComponent(applicationId)}/waitlist/${encodeURIComponent(entryId)}`,
        { method: 'DELETE' }
      ),
    getSsoConnections: (applicationId: string) =>
      request<{
        ssoConnections: import('@identityhub/shared-types').SsoConnectionItem[];
        authorizedRedirectUri: string;
      }>(`/api/applications/${encodeURIComponent(applicationId)}/sso-connections`),
    updateGoogleSso: (
      applicationId: string,
      payload: {
        enabled: boolean;
        useCustomCredentials: boolean;
        customClientId?: string | null;
        customClientSecret?: string | null;
        customAppName?: string | null;
        allowedDomains?: string[];
        scopes?: string[];
        alwaysSelectAccount?: boolean;
        linkEmailToExisting?: boolean;
      }
    ) =>
      request<{ connection: import('@identityhub/shared-types').SsoConnectionItem }>(
        `/api/applications/${encodeURIComponent(applicationId)}/sso-connections/google`,
        {
          method: 'PUT',
          body: JSON.stringify(payload),
        }
      ),
  },

  apps: {
    getOverview: () => request<UserAppsOverview>('/api/user/apps'),
  },
};
