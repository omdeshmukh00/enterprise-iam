export interface BaseResponse<T = unknown> {
  success: boolean;
  data?: T;
  error?: {
    code?: string;
    message: string;
    details?: unknown;
  };
}

export type SystemRole = 'USER' | 'ADMIN';
export type SuperAdminRole = 'VIEWER' | 'MANAGER' | 'SUPERADMIN';
export type TenantRole = 'OWNER' | 'ADMIN' | 'MEMBER' | 'VIEWER';
export type UserStatus = 'ACTIVE' | 'SUSPENDED';
export type ApplicationType = 'CONSUMER' | 'B2B';

export interface SuperAdminProfile {
  id: string;
  email: string;
  firstName: string;
  lastName: string;
  role: SuperAdminRole;
  status: UserStatus;
  totpEnabled: boolean;
  totpVerifiedAt: string | null;
  createdById: string | null;
  lastLoginAt: string | null;
  createdAt: string;
  updatedAt: string;
}

export type ApplicationAccessMode = 'OPEN' | 'INVITE_ONLY' | 'WAITLIST';
export type SsoProviderId = 'google';

export interface AccessModeConfig {
  accessMode: ApplicationAccessMode;
  allowlistEnabled: boolean;
  allowlistIdentifiers: string[];
}

export interface WaitlistEntryItem {
  id: string;
  applicationId: string;
  email: string;
  firstName: string | null;
  lastName: string | null;
  status: 'PENDING' | 'APPROVED' | 'INVITED' | string;
  createdAt: string;
  updatedAt: string;
}

export interface SsoConnectionItem {
  id: string;
  applicationId: string;
  provider: SsoProviderId | string;
  type: 'SOCIAL' | 'ENTERPRISE' | string;
  enabled: boolean;
  useCustomCredentials: boolean;
  customClientId: string | null;
  hasCustomClientSecret: boolean;
  customClientSecretMask: string | null;
  customAppName: string | null;
  allowedDomains: string[];
  scopes: string[];
  alwaysSelectAccount: boolean;
  linkEmailToExisting: boolean;
  authorizedRedirectUri: string;
  updatedAt: string;
}

export interface AuthenticationConfiguration {
  identifiers: {
    email: boolean;
    username: boolean;
  };
  methods: {
    password: boolean;
    emailOtp: boolean;
    authenticator: boolean;
    google: boolean;
  };
  mfa: {
    enabled: boolean;
    required: boolean;
  };
}

export interface ApplicationBrandingConfig {
  id?: string | null;
  applicationId?: string | null;
  organizationId?: string | null;
  appName: string;
  orgName: string | null;
  logoUrl: string | null;
  faviconUrl: string | null;
  primaryColor: string;
  buttonColor: string;
  cardTitle: string;
  cardSubtitle: string;
  backgroundColor: string;
  borderRadius: string;
  allowSignup: boolean;
  allowForgotPassword: boolean;
  requireMfa: boolean;
}

export interface OrgBranding {
  organizationId: string | null;
  applicationId?: string | null;
  slug: string | null;
  name: string;
  logoUrl: string | null;
  faviconUrl?: string | null;
  primaryColor: string;
  buttonColor?: string;
  backgroundColor?: string;
  borderRadius?: string;
  loginTitle: string;
  loginSubtitle?: string;
  requireMfa: boolean;
  allowSignup?: boolean;
  allowForgotPassword?: boolean;
  authConfig?: AuthenticationConfiguration;
  accessMode?: ApplicationAccessMode;
  allowlistEnabled?: boolean;
  googleUseCustomCredentials?: boolean;
  clientId?: string | null;
  appname?: string | null;
  clientName?: string | null;
  isDefaultBranding: boolean;
}

export interface ConnectedAppAuditItem {
  id: string;
  action: string;
  status: string;
  timestamp: string;
  ipAddress: string | null;
  userAgent: string | null;
}

export interface ConnectedApp {
  id: string;
  clientId: string;
  clientName: string;
  clientType: string;
  organizationId: string | null;
  isFirstParty: boolean;
  launchUrl: string | null;
  logoUrl?: string | null;
  scopes: string[];
  grantedAt: string;
  updatedAt: string;
  lastUsedAt: string | null;
  activeSessionsCount?: number;
  recentAuditLogs: ConnectedAppAuditItem[];
}

export interface OidcClaims {
  sub: string;
  iss?: string;
  aud?: string | string[];
  exp?: number;
  iat?: number;
  nonce?: string;
  email?: string;
  username?: string | null;
  email_verified?: boolean;
  name?: string;
  given_name?: string;
  family_name?: string;
  picture?: string | null;
  role?: SystemRole | string;
  app_sid?: string;
  client_id?: string;
  appname?: string | null;
  application_id?: string | null;
  org_id?: string | null;
  org_slug?: string | null;
  org_role?: TenantRole | null;
  department?: string | null;
  allowed_services?: string[];
}

export interface ApplicationCredentialItem {
  id: string;
  clientId: string;
  name: string;
  secretPrefix: string;
  secretMask: string;
  isActive: boolean;
  lastUsedAt: string | null;
  rotatedAt: string | null;
  revokedAt: string | null;
  createdAt: string;
}

export interface ServiceItem {
  id: string;
  organizationId: string;
  applicationId: string | null;
  oauthClientId: string | null;
  name: string;
  serviceKey: string;
  appname: string;
  appUrl: string;
  logoutUrl: string | null;
  logoUrl: string | null;
  accessPolicy: string;
  isActive: boolean;
  redirectUris: string[];
  iamIdentityUrl: string;
  credentials: ApplicationCredentialItem[];
  createdAt: string;
  updatedAt: string;
}

export interface ApplicationEnvironmentItem {
  id: string;
  name: string;
  slug: string;
  domain: string | null;
  isActive: boolean;
}

export interface ApplicationSummary {
  id: string;
  name: string;
  slug: string;
  applicationType: ApplicationType;
  logoUrl: string | null;
  isActive: boolean;
  primaryClientId: string | null;
  primaryAppname: string | null;
  developmentHost: string;
  organizationId: string | null;
  organizationSlug: string | null;
  serviceCount: number;
  memberCount: number;
  hasProductionEnvironment: boolean;
  authConfig: AuthenticationConfiguration;
  accessPolicy: AccessModeConfig;
  ssoConnections: SsoConnectionItem[];
  branding: ApplicationBrandingConfig;
  updatedAt: string;
  createdAt: string;
}

export interface ApplicationDetails extends ApplicationSummary {
  environments: ApplicationEnvironmentItem[];
  clients: UserAppServiceClient[];
  services: ServiceItem[];
  credentials: ApplicationCredentialItem[];
  iamIdentityUrl: string;
  oidcDiscoveryUrl: string;
  redirectUris: string[];
  logoutUris: string[];
  stats: {
    totalUsers: number;
    activeUsers: number;
    successfulLogins: number;
    failedLogins: number;
    activeSessions: number;
  };
  recentActivity: ConnectedAppAuditItem[];
}

export interface UserAppServiceClient {
  id: string;
  clientId: string;
  appname?: string | null;
  name: string;
  clientType: string;
  redirectUris: string[];
  logoutUris?: string[];
  allowedScopes: string[];
  isActive: boolean;
  isFirstParty: boolean;
  organizationId: string | null;
  applicationId?: string | null;
  ownerUserId: string | null;
  hasClientSecret: boolean;
  createdAt: string;
  updatedAt: string;
}

export interface OrganizationEmployeeRow {
  id: string;
  userId: string;
  email: string;
  username?: string | null;
  avatarUrl?: string | null;
  firstName: string;
  lastName: string;
  userStatus: UserStatus;
  systemRole: SystemRole;
  role: TenantRole;
  department: string | null;
  allowedServices: string[];
  joinedAt: string;
}

export interface OrganizationInvitationItem {
  id: string;
  organizationId: string;
  email: string;
  role: TenantRole;
  department: string | null;
  allowedServices: string[];
  status: string;
  expiresAt: string;
  createdAt: string;
}

export interface ApplicationSessionItem {
  id: string;
  type: 'CENTRAL_SSO' | 'APPLICATION';
  userId: string | null;
  appUserId?: string | null;
  clientId?: string | null;
  applicationId?: string | null;
  applicationName?: string | null;
  deviceName: string | null;
  browser: string | null;
  os: string | null;
  ipAddress: string | null;
  userAgent: string | null;
  expiresAt: string;
  lastActiveAt: string;
  createdAt: string;
  isCurrent: boolean;
}

export interface DatabaseHealthSnapshot {
  success: boolean;
  service: string;
  version: string;
  status: 'healthy' | 'degraded' | 'down';
  currentPrimary: 'postgresql' | 'mongodb';
  failoverMode: boolean;
  pendingSyncCount: number;
  lastSyncAt: string | null;
  databases: {
    postgres: {
      healthy: boolean;
      configured: boolean;
      latencyMs: number | null;
      lastCheckedAt: string | null;
      error?: string;
    };
    mongodb: {
      healthy: boolean;
      configured: boolean;
      latencyMs: number | null;
      lastCheckedAt: string | null;
      error?: string;
    };
  };
  timestamp: string;
}

export interface UserAppOrganizationSuite {
  id: string;
  applicationId?: string | null;
  name: string;
  slug: string;
  logoUrl: string | null;
  primaryColor: string;
  loginTitle: string | null;
  requireMfa: boolean;
  isActive: boolean;
  createdAt: string;
  role: TenantRole;
  department: string | null;
  allowedServices: string[];
  services: UserAppServiceClient[];
  members: OrganizationEmployeeRow[];
}

export interface UserAppsOverview {
  organizationSuites: UserAppOrganizationSuite[];
  personalApps: UserAppServiceClient[];
  applications?: ApplicationSummary[];
  oidcDiscoveryUrl: string;
}

export interface AppServiceUserItem {
  id: string;
  applicationId: string;
  applicationName?: string | null;
  applicationSlug?: string | null;
  organizationId: string | null;
  organizationName?: string | null;
  email: string;
  username?: string | null;
  avatarUrl?: string | null;
  firstName: string;
  lastName: string;
  role: TenantRole;
  department: string | null;
  allowedServices: string[];
  status: UserStatus;
  emailVerified: boolean;
  totpEnabled: boolean;
  lastLoginAt: string | null;
  createdAt: string;
  updatedAt: string;
}
