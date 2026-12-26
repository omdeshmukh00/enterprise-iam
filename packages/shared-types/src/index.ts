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
export type TenantRole = 'OWNER' | 'ADMIN' | 'MEMBER' | 'VIEWER';
export type UserStatus = 'ACTIVE' | 'SUSPENDED';

export interface OrgBranding {
  organizationId: string | null;
  slug: string | null;
  name: string;
  logoUrl: string | null;
  primaryColor: string;
  loginTitle: string;
  requireMfa: boolean;
  clientId?: string | null;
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
  scopes: string[];
  grantedAt: string;
  updatedAt: string;
  lastUsedAt: string | null;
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
  email_verified?: boolean;
  name?: string;
  given_name?: string;
  family_name?: string;
  role?: SystemRole | string;
  org_id?: string | null;
  org_slug?: string | null;
  org_role?: TenantRole | null;
  department?: string | null;
  allowed_services?: string[];
}
