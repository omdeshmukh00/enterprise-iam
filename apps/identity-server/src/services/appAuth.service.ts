import crypto from 'crypto';
import { Response } from 'express';
import { AppServiceSession, AppServiceUser, TenantRole } from '@prisma/client';
import { env } from '../config/env.js';
import { ResilientStore } from '../db/resilientStore.js';
import { ReadCache } from '../db/readCache.js';
import { PasswordService } from './password.service.js';
import { AuditService } from './audit.service.js';
import { EmailService } from './email.service.js';
import { AccessPolicyService, ResolvedAppAccessContext } from './accessPolicy.service.js';
import { TotpSetupPayload } from './totp.service.js';
import {
  BadRequestError,
  ConflictError,
  ForbiddenError,
  NotFoundError,
  RateLimitError,
  UnauthorizedError,
} from '../utils/errors.js';
import { generateSecureToken, hashToken } from '../utils/tokens.js';
import {
  createSignedActionToken,
  decryptSecret,
  encryptSecret,
  verifySignedActionToken,
} from '../crypto/encryption.js';
import {
  buildOtpAuthUri,
  generateTotpQrDataUrl,
  generateTotpSecret,
  verifyTotpCode,
} from '../crypto/totp.js';
import { logDevAuthOtp } from '../utils/devOtpLogger.js';

const MAX_OTP_ATTEMPTS = 5;

export interface SafeAppUser {
  id: string;
  applicationId: string;
  organizationId: string | null;
  email: string;
  username: string | null;
  avatarUrl: string | null;
  firstName: string;
  lastName: string;
  role: TenantRole;
  department: string | null;
  allowedServices: string[];
  status: AppServiceUser['status'];
  emailVerified: boolean;
  emailVerifiedAt: Date | null;
  totpEnabled: boolean;
  totpVerifiedAt: Date | null;
  lastLoginAt: Date | null;
  createdAt: Date;
  updatedAt: Date;
  accountType: 'APP_SERVICE_USER';
}

export function toSafeAppUser(u: AppServiceUser): SafeAppUser {
  return {
    id: u.id,
    applicationId: u.applicationId,
    organizationId: u.organizationId ?? null,
    email: u.email,
    username: u.username ?? null,
    avatarUrl: u.avatarUrl ?? null,
    firstName: u.firstName,
    lastName: u.lastName,
    role: u.role,
    department: u.department ?? null,
    allowedServices: u.allowedServices ?? [],
    status: u.status,
    emailVerified: Boolean(u.emailVerified),
    emailVerifiedAt: u.emailVerifiedAt ?? null,
    totpEnabled: Boolean(u.totpEnabled),
    totpVerifiedAt: u.totpVerifiedAt ?? null,
    lastLoginAt: u.lastLoginAt ?? null,
    createdAt: u.createdAt,
    updatedAt: u.updatedAt,
    accountType: 'APP_SERVICE_USER',
  };
}

function appOtpKey(applicationId: string, email: string): string {
  return `app:${applicationId}:${email.toLowerCase().trim()}`;
}

function sanitizeAvatarUrl(raw?: string | null): string | null {
  if (!raw || typeof raw !== 'string') return null;
  const trimmed = raw.trim();
  if (!trimmed || trimmed.length > 1024) return null;
  try {
    const parsed = new URL(trimmed);
    if (parsed.protocol === 'https:' || parsed.protocol === 'http:') {
      return parsed.toString();
    }
  } catch {
    return null;
  }
  return null;
}

function generateRecoveryCodeList(count = 8): string[] {
  const codes: string[] = [];
  for (let i = 0; i < count; i++) {
    const raw = crypto.randomBytes(4).toString('hex').toUpperCase();
    codes.push(`${raw.slice(0, 4)}-${raw.slice(4, 8)}`);
  }
  return codes;
}

function normalizeRecoveryCode(code: string): string {
  const clean = code.replace(/[^A-Za-z0-9]/g, '').toUpperCase();
  return clean.length === 8 ? `${clean.slice(0, 4)}-${rawSliceOrTrim(code, clean)}` : code.trim().toUpperCase();
}

function rawSliceOrTrim(_raw: string, clean: string): string {
  return clean.slice(4, 8);
}

async function resolveTargetAppContext(params: {
  clientId?: string;
  appname?: string;
  appId?: string;
  org?: string;
}): Promise<ResolvedAppAccessContext & { application: NonNullable<ResolvedAppAccessContext['application']> }> {
  const ctx = await AccessPolicyService.resolveAppContext(
    params.clientId || params.appname,
    params.appId,
    params.org
  );
  if (!ctx.application) {
    throw new BadRequestError(
      'Application context (clientId, appname, or appId) is required for AppServices authentication.',
      'APPLICATION_CONTEXT_REQUIRED'
    );
  }
  if (!ctx.application.isActive) {
    throw new ForbiddenError(`Application "${ctx.application.name}" is currently disabled.`, 'APPLICATION_DISABLED');
  }
  if (ctx.organization && !ctx.organization.isActive) {
    throw new ForbiddenError('This organization tenant is currently inactive.', 'TENANT_INACTIVE');
  }
  return ctx as ResolvedAppAccessContext & { application: NonNullable<ResolvedAppAccessContext['application']> };
}

async function beginAppUserTotpEnrollment(
  appUser: AppServiceUser,
  options?: { includeSetupToken?: boolean; ipAddress?: string; userAgent?: string }
): Promise<TotpSetupPayload> {
  const secret = generateTotpSecret();
  const totpPendingSecretEncrypted = encryptSecret(secret);
  await ResilientStore.appServiceUsers.update(appUser.id, { totpPendingSecretEncrypted });

  const issuer = env.MFA_ISSUER || 'IdentityHub';
  const digits = env.MFA_DIGITS;
  const period = env.MFA_PERIOD;
  const otpauthUrl = buildOtpAuthUri({
    email: appUser.email,
    secret,
    issuer,
    digits,
    period,
  });
  const qrCodeDataUrl = await generateTotpQrDataUrl(otpauthUrl);

  await AuditService.logEvent({
    actorAppUserId: appUser.id,
    action: 'APP_USER_TOTP_SETUP_INITIATED',
    resourceType: 'APP_SERVICE_USER',
    resourceId: appUser.id,
    status: 'SUCCESS',
    ipAddress: options?.ipAddress,
    userAgent: options?.userAgent,
    metadata: { email: appUser.email, applicationId: appUser.applicationId },
  });

  return {
    secret,
    otpauthUrl,
    qrCodeDataUrl,
    issuer,
    digits,
    period,
    ...(options?.includeSetupToken
      ? { setupToken: createSignedActionToken(appUser.id, 'app-totp-signup-setup', 15 * 60) }
      : {}),
  };
}

async function verifyAppUserTotpOrRecovery(
  appUser: AppServiceUser,
  code: string,
  ipAddress?: string,
  userAgent?: string
): Promise<AppServiceUser> {
  if (!appUser.totpEnabled || !appUser.totpSecretEncrypted) {
    throw new UnauthorizedError('Authenticator TOTP is not enabled for this account.', 'TOTP_NOT_ENABLED');
  }

  const clean = code.trim();
  if (/^\d{6}$/.test(clean)) {
    const secret = decryptSecret(appUser.totpSecretEncrypted);
    const { valid, step } = verifyTotpCode(secret, clean);
    if (!valid || step === null) {
      await AuditService.logEvent({
        actorAppUserId: appUser.id,
        action: 'APP_USER_TOTP_FAILED',
        resourceType: 'APP_SERVICE_USER',
        resourceId: appUser.id,
        status: 'FAILURE',
        ipAddress,
        userAgent,
      });
      throw new UnauthorizedError('Invalid authenticator code.', 'INVALID_TOTP');
    }
    if (appUser.totpLastUsedStep !== null && step <= appUser.totpLastUsedStep) {
      throw new UnauthorizedError('Authenticator code was already used. Wait for the next code.', 'TOTP_REPLAY');
    }
    return ResilientStore.appServiceUsers.update(appUser.id, { totpLastUsedStep: step });
  }

  const normalized = normalizeRecoveryCode(clean);
  const hashed = hashToken(normalized);
  const idx = (appUser.recoveryCodeHashes ?? []).indexOf(hashed);
  if (idx === -1) {
    throw new UnauthorizedError('Invalid authenticator or recovery code.', 'INVALID_TOTP');
  }
  const nextHashes = [...appUser.recoveryCodeHashes];
  nextHashes.splice(idx, 1);
  return ResilientStore.appServiceUsers.update(appUser.id, { recoveryCodeHashes: nextHashes });
}

export class AppAuthService {
  public static getCookieName(): string {
    return env.APP_SSO_SESSION_COOKIE_NAME || 'identityhub_app_sso_session';
  }

  public static setSessionCookie(res: Response, rawToken: string): void {
    res.cookie(this.getCookieName(), rawToken, {
      httpOnly: env.COOKIE_HTTP_ONLY,
      secure: env.COOKIE_SECURE,
      sameSite: env.COOKIE_SAME_SITE,
      domain: env.COOKIE_DOMAIN || undefined,
      path: env.COOKIE_PATH,
      maxAge: env.SESSION_TTL_SECONDS * 1000,
    });
  }

  public static clearSessionCookie(res: Response): void {
    res.clearCookie(this.getCookieName(), {
      httpOnly: env.COOKIE_HTTP_ONLY,
      secure: env.COOKIE_SECURE,
      sameSite: env.COOKIE_SAME_SITE,
      domain: env.COOKIE_DOMAIN || undefined,
      path: env.COOKIE_PATH,
    });
  }

  private static async issueSession(
    appUser: AppServiceUser,
    method: string,
    ipAddress?: string,
    userAgent?: string
  ): Promise<{ appUser: SafeAppUser; rawToken: string }> {
    const rawToken = generateSecureToken(32);
    const tokenHash = hashToken(rawToken);
    const expiresAt = new Date(Date.now() + env.SESSION_TTL_SECONDS * 1000);

    const [session, updatedUser] = await Promise.all([
      ResilientStore.appServiceSessions.create({
        appUserId: appUser.id,
        applicationId: appUser.applicationId,
        tokenHash,
        expiresAt,
        ipAddress: ipAddress || null,
        userAgent: userAgent || null,
      }),
      ResilientStore.appServiceUsers.update(appUser.id, { lastLoginAt: new Date() }),
    ]);

    ReadCache.set('app_service_sessions', `token:${session.tokenHash}`, { session, appUser: updatedUser }, 60_000);

    await AuditService.logEvent({
      actorAppUserId: appUser.id,
      action: 'APP_USER_LOGIN_SUCCESS',
      resourceType: 'APP_SERVICE_USER',
      resourceId: appUser.id,
      status: 'SUCCESS',
      ipAddress,
      userAgent,
      metadata: { applicationId: appUser.applicationId, sessionId: session.id, method },
    });

    return { appUser: toSafeAppUser(updatedUser), rawToken };
  }

  public static async validateSession(
    rawToken: string,
    expectedApplicationId?: string
  ): Promise<{ session: AppServiceSession; appUser: AppServiceUser } | null> {
    if (!rawToken) return null;
    const tokenHash = hashToken(rawToken);
    const found = await ResilientStore.appServiceSessions.findByTokenHashWithUser(tokenHash);
    if (!found) return null;

    const { session, appUser } = found;
    const now = new Date();
    if (session.revokedAt !== null) return null;
    if (new Date(session.expiresAt) <= now) return null;
    if (appUser.status === 'SUSPENDED') return null;

    if (expectedApplicationId && session.applicationId !== expectedApplicationId) {
      return null;
    }

    const idleLimit = env.SESSION_IDLE_TIMEOUT_SECONDS * 1000;
    const elapsed = now.getTime() - new Date(session.lastActiveAt).getTime();
    if (elapsed > idleLimit) {
      await ResilientStore.appServiceSessions.updateById(session.id, { revokedAt: now });
      return null;
    }

    if (elapsed > 60_000) {
      void ResilientStore.appServiceSessions.updateById(session.id, { lastActiveAt: now });
    }

    return { session, appUser };
  }

  public static async register(
    data: {
      firstName: string;
      lastName: string;
      email: string;
      username?: string;
      password: string;
      setupTotp?: boolean;
      inviteToken?: string;
      clientId?: string;
      appname?: string;
      appId?: string;
      org?: string;
    },
    ipAddress?: string,
    userAgent?: string
  ): Promise<{ user: SafeAppUser; totpSetup?: TotpSetupPayload }> {
    const appCtx = await resolveTargetAppContext(data);
    const applicationId = appCtx.application.id;
    const emailLower = data.email.toLowerCase().trim();

    const existing = await ResilientStore.appServiceUsers.findByEmail(applicationId, emailLower);
    if (existing) {
      throw new ConflictError('An account with this email already exists for this application.', 'USER_ALREADY_EXISTS');
    }

    if (data.username) {
      const unameLower = data.username.toLowerCase().trim();
      const existingUsername = await ResilientStore.appServiceUsers.findByUsername(applicationId, unameLower);
      if (existingUsername) {
        throw new ConflictError('This username is already taken in this application.', 'USERNAME_EXISTS');
      }
    }

    let validInvite = data.inviteToken
      ? await ResilientStore.invitations.findByTokenHash(hashToken(data.inviteToken))
      : null;
    if (
      validInvite &&
      (validInvite.status !== 'PENDING' ||
        new Date(validInvite.expiresAt) <= new Date() ||
        validInvite.email.toLowerCase() !== emailLower ||
        (appCtx.organization && validInvite.organizationId !== appCtx.organization.id))
    ) {
      validInvite = null;
    }

    await AccessPolicyService.assertApplicationAccessAllowed({
      context: appCtx,
      email: emailLower,
      existingAppUser: null,
      hasValidInviteToken: Boolean(validInvite),
    });

    if (!validInvite && appCtx.organization) {
      const orgInvites = await ResilientStore.invitations.listByOrganization(appCtx.organization.id);
      validInvite =
        orgInvites.find(
          (i) => i.email.toLowerCase() === emailLower && i.status === 'PENDING' && new Date(i.expiresAt) > new Date()
        ) ?? null;
    }

    let defaultAllowedServices: string[] = [];
    let assignedRole: TenantRole = 'MEMBER';
    let assignedDept: string | null = null;

    if (validInvite) {
      assignedRole = validInvite.role;
      assignedDept = validInvite.department ?? null;
      defaultAllowedServices = validInvite.allowedServices ?? [];
    } else if (appCtx.organization && appCtx.client) {
      const entrySvc = await ResilientStore.services.findByClientId(appCtx.client.clientId);
      if (entrySvc) {
        defaultAllowedServices = [entrySvc.serviceKey];
      }
    }

    const passwordHash = await PasswordService.hashPassword(data.password);
    const appUser = await ResilientStore.appServiceUsers.create({
      applicationId,
      organizationId: appCtx.organization?.id ?? null,
      email: emailLower,
      username: data.username?.toLowerCase().trim() ?? null,
      passwordHash,
      firstName: data.firstName.trim(),
      lastName: data.lastName.trim(),
      role: assignedRole,
      department: assignedDept,
      allowedServices: defaultAllowedServices,
      status: 'ACTIVE',
      emailVerified: true,
      emailVerifiedAt: new Date(),
    });

    if (appCtx.organization && defaultAllowedServices.length > 0) {
      const services = await ResilientStore.services.listByOrganization(appCtx.organization.id);
      const now = new Date();
      for (const svc of services) {
        if (defaultAllowedServices.includes(svc.serviceKey)) {
          await ResilientStore.serviceAccesses.upsert({
            id: crypto.randomUUID(),
            serviceId: svc.id,
            userId: null,
            appUserId: appUser.id,
            membershipId: null,
            granted: true,
            grantedByUserId: validInvite?.invitedByUserId ?? null,
            version: 1,
            revokedAt: null,
            createdAt: now,
            updatedAt: now,
          });
        }
      }
    }

    if (validInvite) {
      const now = new Date();
      await ResilientStore.invitations.upsert({
        ...validInvite,
        status: 'ACCEPTED',
        acceptedAt: now,
        updatedAt: now,
      });
    }

    let totpSetup: TotpSetupPayload | undefined;
    if (data.setupTotp) {
      totpSetup = await beginAppUserTotpEnrollment(appUser, {
        includeSetupToken: true,
        ipAddress,
        userAgent,
      });
    }

    await AuditService.logEvent({
      actorAppUserId: appUser.id,
      action: 'APP_USER_REGISTERED',
      resourceType: 'APP_SERVICE_USER',
      resourceId: appUser.id,
      status: 'SUCCESS',
      ipAddress,
      userAgent,
      metadata: { applicationId, email: appUser.email },
    });

    return {
      user: toSafeAppUser(appUser),
      ...(totpSetup ? { totpSetup } : {}),
    };
  }

  public static async login(
    data: {
      identifier?: string;
      email?: string;
      password: string;
      totpCode?: string;
      clientId?: string;
      appname?: string;
      appId?: string;
      org?: string;
    },
    ipAddress?: string,
    userAgent?: string
  ): Promise<
    | { requiresTotp: false; requiresMfaSetup?: false; user: SafeAppUser; rawToken: string }
    | { requiresTotp: true; requiresMfaSetup?: false; mfaToken: string; user: SafeAppUser }
    | { requiresTotp: false; requiresMfaSetup: true; totpSetup: TotpSetupPayload; user: SafeAppUser }
  > {
    const appCtx = await resolveTargetAppContext(data);
    const applicationId = appCtx.application.id;
    const authConfig = appCtx.authConfig;
    const orgRequireMfa = Boolean(appCtx.organization?.requireMfa || authConfig?.mfaRequired);

    const rawIdentifier = (data.identifier || data.email || '').trim().toLowerCase();
    if (authConfig) {
      if (!authConfig.methodPassword) {
        throw new ForbiddenError('Password authentication is disabled for this application.', 'AUTH_METHOD_DISABLED');
      }
      const looksLikeEmail = rawIdentifier.includes('@');
      if (looksLikeEmail && !authConfig.identifiersEmail) {
        throw new ForbiddenError('Email identifier login is disabled; sign in with your username.', 'IDENTIFIER_DISABLED');
      }
      if (!looksLikeEmail && !authConfig.identifiersUsername) {
        throw new ForbiddenError('Username login is disabled; use your email address.', 'IDENTIFIER_DISABLED');
      }
    }

    const appUser = rawIdentifier.includes('@')
      ? await ResilientStore.appServiceUsers.findByEmail(applicationId, rawIdentifier)
      : await ResilientStore.appServiceUsers.findByIdentifier(applicationId, rawIdentifier);

    if (!appUser) {
      await AuditService.logEvent({
        action: 'APP_USER_LOGIN_FAILED',
        resourceType: 'APP_SERVICE_USER',
        status: 'FAILURE',
        ipAddress,
        userAgent,
        metadata: { applicationId, identifier: rawIdentifier, reason: 'ACCOUNT_NOT_FOUND' },
      });
      throw new UnauthorizedError('Unable to sign in with the provided credentials.', 'INVALID_CREDENTIALS');
    }

    if (appUser.status === 'SUSPENDED') {
      throw new ForbiddenError('Your application account has been suspended.', 'ACCOUNT_SUSPENDED');
    }

    const isPasswordValid = await PasswordService.verifyPassword(appUser.passwordHash, data.password);
    if (!isPasswordValid) {
      await AuditService.logEvent({
        actorAppUserId: appUser.id,
        action: 'APP_USER_LOGIN_FAILED',
        resourceType: 'APP_SERVICE_USER',
        resourceId: appUser.id,
        status: 'FAILURE',
        ipAddress,
        userAgent,
        metadata: { applicationId, reason: 'INVALID_PASSWORD' },
      });
      throw new UnauthorizedError('Unable to sign in with the provided credentials.', 'INVALID_CREDENTIALS');
    }

    let verifiedUser = appUser;
    let authMethod = 'PASSWORD';

    if (appUser.totpEnabled && appUser.totpSecretEncrypted) {
      if (!data.totpCode) {
        const mfaToken = createSignedActionToken(appUser.id, 'app-totp-login-mfa', 5 * 60);
        return { requiresTotp: true, mfaToken, user: toSafeAppUser(appUser) };
      }
      verifiedUser = await verifyAppUserTotpOrRecovery(appUser, data.totpCode, ipAddress, userAgent);
      authMethod = 'PASSWORD_TOTP';
    } else if (orgRequireMfa) {
      const totpSetup = await beginAppUserTotpEnrollment(appUser, {
        includeSetupToken: true,
        ipAddress,
        userAgent,
      });
      return {
        requiresTotp: false,
        requiresMfaSetup: true,
        totpSetup,
        user: toSafeAppUser(appUser),
      };
    }

    const { appUser: safe, rawToken } = await this.issueSession(verifiedUser, authMethod, ipAddress, userAgent);
    return { requiresTotp: false, user: safe, rawToken };
  }

  public static async sendOtp(
    data: { email: string; clientId?: string; appname?: string; appId?: string; org?: string },
    ipAddress?: string,
    userAgent?: string
  ): Promise<{ success: boolean; message: string }> {
    const appCtx = await resolveTargetAppContext(data);
    if (appCtx.authConfig && (!appCtx.authConfig.methodEmailOtp || !appCtx.authConfig.identifiersEmail)) {
      throw new ForbiddenError('Email OTP login is disabled for this application.', 'AUTH_METHOD_DISABLED');
    }

    const normalizedEmail = data.email.toLowerCase().trim();
    const existing = await ResilientStore.appServiceUsers.findByEmail(appCtx.application.id, normalizedEmail);
    if (existing && existing.status === 'SUSPENDED') {
      throw new ForbiddenError('Your application account has been suspended.', 'ACCOUNT_SUSPENDED');
    }

    const code = Math.floor(100000 + Math.random() * 900000).toString();
    const codeHash = hashToken(code);
    const expiresAt = new Date(Date.now() + 10 * 60 * 1000);

    await ResilientStore.loginOtps.invalidateAndCreate(
      appOtpKey(appCtx.application.id, normalizedEmail),
      codeHash,
      expiresAt
    );

    logDevAuthOtp({
      purpose: 'LOGIN_OTP',
      email: normalizedEmail,
      code,
      expiresAt,
    });

    const recipientName = existing
      ? `${existing.firstName} ${existing.lastName}`
      : normalizedEmail.split('@')[0] || 'User';
    void EmailService.sendOtpLoginEmail(normalizedEmail, recipientName, code).catch(() => {});

    return {
      success: true,
      message: `A 6-digit login code has been sent to ${normalizedEmail}.`,
    };
  }

  public static async verifyOtp(
    data: { email: string; code: string; clientId?: string; appname?: string; appId?: string; org?: string },
    ipAddress?: string,
    userAgent?: string
  ): Promise<
    | { requiresTotp: false; requiresMfaSetup?: false; user: SafeAppUser; rawToken: string }
    | { requiresTotp: true; requiresMfaSetup?: false; mfaToken: string; user: SafeAppUser }
    | { requiresTotp: false; requiresMfaSetup: true; totpSetup: TotpSetupPayload; user: SafeAppUser }
  > {
    const appCtx = await resolveTargetAppContext(data);
    const applicationId = appCtx.application.id;
    if (appCtx.authConfig && !appCtx.authConfig.methodEmailOtp) {
      throw new ForbiddenError('Email OTP authentication is disabled for this application.', 'AUTH_METHOD_DISABLED');
    }

    const normalizedEmail = data.email.toLowerCase().trim();
    const scopedKey = appOtpKey(applicationId, normalizedEmail);
    const otpRecord = await ResilientStore.loginOtps.findLatestUnusedForEmail(scopedKey);
    if (!otpRecord) {
      throw new UnauthorizedError('Invalid or unrecognized login code.', 'INVALID_OTP');
    }
    if (new Date(otpRecord.expiresAt) <= new Date()) {
      throw new UnauthorizedError('Login code has expired. Please request a new code.', 'OTP_EXPIRED');
    }
    if ((otpRecord.attempts ?? 0) >= MAX_OTP_ATTEMPTS) {
      await ResilientStore.loginOtps.markUsed(otpRecord.id);
      throw new RateLimitError('Maximum OTP attempts exceeded. Please request a new code.', 'OTP_ATTEMPTS_EXCEEDED');
    }
    if (otpRecord.codeHash !== hashToken(data.code.trim())) {
      const nextAttempts = (otpRecord.attempts ?? 0) + 1;
      await ResilientStore.loginOtps.incrementAttempts(otpRecord.id, nextAttempts, nextAttempts >= MAX_OTP_ATTEMPTS);
      if (nextAttempts >= MAX_OTP_ATTEMPTS) {
        throw new RateLimitError('Maximum OTP attempts exceeded. Please request a new code.', 'OTP_ATTEMPTS_EXCEEDED');
      }
      throw new UnauthorizedError('Invalid or unrecognized login code.', 'INVALID_OTP');
    }

    await ResilientStore.loginOtps.markUsed(otpRecord.id);

    let appUser = await ResilientStore.appServiceUsers.findByEmail(applicationId, normalizedEmail);
    if (appUser && appUser.status === 'SUSPENDED') {
      throw new ForbiddenError('Your application account has been suspended.', 'ACCOUNT_SUSPENDED');
    }

    await AccessPolicyService.assertApplicationAccessAllowed({
      context: appCtx,
      email: normalizedEmail,
      existingAppUser: appUser,
    });

    if (!appUser) {
      const rawSecret = generateSecureToken(32);
      const passwordHash = await PasswordService.hashPassword(rawSecret);
      const parts = normalizedEmail.split('@')[0].split(/[._-]/);
      const firstName = parts[0] ? parts[0].charAt(0).toUpperCase() + parts[0].slice(1) : 'User';
      const lastName = parts[1] ? parts[1].charAt(0).toUpperCase() + parts[1].slice(1) : '';
      const entrySvc = appCtx.client ? await ResilientStore.services.findByClientId(appCtx.client.clientId) : null;

      appUser = await ResilientStore.appServiceUsers.create({
        applicationId,
        organizationId: appCtx.organization?.id ?? null,
        email: normalizedEmail,
        passwordHash,
        firstName,
        lastName,
        role: 'MEMBER',
        allowedServices: entrySvc ? [entrySvc.serviceKey] : [],
        status: 'ACTIVE',
        emailVerified: true,
        emailVerifiedAt: new Date(),
      });
    }

    const orgRequireMfa = Boolean(appCtx.organization?.requireMfa || appCtx.authConfig?.mfaRequired);
    if (appUser.totpEnabled && appUser.totpSecretEncrypted) {
      const mfaToken = createSignedActionToken(appUser.id, 'app-totp-login-mfa', 5 * 60);
      return { requiresTotp: true, mfaToken, user: toSafeAppUser(appUser) };
    }
    if (orgRequireMfa) {
      const totpSetup = await beginAppUserTotpEnrollment(appUser, {
        includeSetupToken: true,
        ipAddress,
        userAgent,
      });
      return {
        requiresTotp: false,
        requiresMfaSetup: true,
        totpSetup,
        user: toSafeAppUser(appUser),
      };
    }

    const { appUser: safe, rawToken } = await this.issueSession(appUser, 'EMAIL_OTP', ipAddress, userAgent);
    return { requiresTotp: false, user: safe, rawToken };
  }

  public static async verifyTotpLogin(
    data: { identifier?: string; email?: string; code: string; clientId?: string; appname?: string; appId?: string; org?: string },
    ipAddress?: string,
    userAgent?: string
  ): Promise<{ user: SafeAppUser; rawToken: string }> {
    const appCtx = await resolveTargetAppContext(data);
    if (appCtx.authConfig && !appCtx.authConfig.methodAuthenticator) {
      throw new ForbiddenError('Authenticator login is disabled for this application.', 'AUTH_METHOD_DISABLED');
    }
    const clean = (data.identifier || data.email || '').toLowerCase().trim();
    const appUser = clean.includes('@')
      ? await ResilientStore.appServiceUsers.findByEmail(appCtx.application.id, clean)
      : await ResilientStore.appServiceUsers.findByIdentifier(appCtx.application.id, clean);
    if (!appUser) {
      throw new UnauthorizedError('Invalid authenticator code or account not found.', 'INVALID_TOTP');
    }
    if (appUser.status === 'SUSPENDED') {
      throw new ForbiddenError('Your application account has been suspended.', 'ACCOUNT_SUSPENDED');
    }
    const verified = await verifyAppUserTotpOrRecovery(appUser, data.code, ipAddress, userAgent);
    const { appUser: safe, rawToken } = await this.issueSession(verified, 'TOTP', ipAddress, userAgent);
    return { user: safe, rawToken };
  }

  public static async completeTotpChallenge(
    mfaToken: string,
    code: string,
    ipAddress?: string,
    userAgent?: string
  ): Promise<{ user: SafeAppUser; rawToken: string }> {
    const payload = verifySignedActionToken(mfaToken, 'app-totp-login-mfa');
    if (!payload) {
      throw new UnauthorizedError('MFA challenge expired. Please sign in again.', 'INVALID_MFA_TOKEN');
    }
    const appUser = await ResilientStore.appServiceUsers.findById(payload.userId);
    if (!appUser || appUser.status === 'SUSPENDED') {
      throw new UnauthorizedError('Invalid or suspended account.', 'INVALID_MFA_TOKEN');
    }
    const verified = await verifyAppUserTotpOrRecovery(appUser, code, ipAddress, userAgent);
    const { appUser: safe, rawToken } = await this.issueSession(verified, 'MFA_CHALLENGE', ipAddress, userAgent);
    return { user: safe, rawToken };
  }

  public static async confirmSignupTotp(
    setupToken: string,
    code: string,
    ipAddress?: string,
    userAgent?: string
  ): Promise<{ user: SafeAppUser; recoveryCodes: string[]; rawToken: string }> {
    const payload = verifySignedActionToken(setupToken, 'app-totp-signup-setup');
    if (!payload) {
      throw new UnauthorizedError('MFA setup session expired. Please sign in again.', 'INVALID_SETUP_TOKEN');
    }
    const appUser = await ResilientStore.appServiceUsers.findById(payload.userId);
    if (!appUser || !appUser.totpPendingSecretEncrypted) {
      throw new BadRequestError('No pending authenticator setup found.', 'TOTP_SETUP_NOT_PENDING');
    }

    const secret = decryptSecret(appUser.totpPendingSecretEncrypted);
    const { valid, step } = verifyTotpCode(secret, code.trim());
    if (!valid || step === null) {
      throw new UnauthorizedError('Invalid 6-digit authenticator code.', 'INVALID_TOTP');
    }

    const recoveryCodes = generateRecoveryCodeList(8);
    const recoveryCodeHashes = recoveryCodes.map((c) => hashToken(normalizeRecoveryCode(c)));
    const updated = await ResilientStore.appServiceUsers.update(appUser.id, {
      totpEnabled: true,
      totpSecretEncrypted: appUser.totpPendingSecretEncrypted,
      totpPendingSecretEncrypted: null,
      totpVerifiedAt: new Date(),
      totpLastUsedStep: step,
      recoveryCodeHashes,
    });

    const { appUser: safe, rawToken } = await this.issueSession(updated, 'MFA_ENROLLMENT', ipAddress, userAgent);
    return { user: safe, recoveryCodes, rawToken };
  }

  public static async authenticateWithGoogle(
    profile: {
      googleId: string;
      email: string;
      firstName: string;
      lastName: string;
      avatarUrl?: string | null;
      emailVerified?: boolean;
      clientId?: string;
      appname?: string;
      applicationId?: string;
    },
    ipAddress?: string,
    userAgent?: string
  ): Promise<
    | { requiresTotp: false; requiresMfaSetup?: false; user: SafeAppUser; rawToken: string }
    | { requiresTotp: true; requiresMfaSetup?: false; mfaToken: string; user: SafeAppUser }
    | { requiresTotp: false; requiresMfaSetup: true; totpSetup: TotpSetupPayload; user: SafeAppUser }
  > {
    const appCtx = await resolveTargetAppContext({
      clientId: profile.clientId,
      appname: profile.appname,
      appId: profile.applicationId,
    });
    const applicationId = appCtx.application.id;
    const authConfig = appCtx.authConfig;
    const googleConn = appCtx.googleConnection;
    const orgRequireMfa = Boolean(appCtx.organization?.requireMfa || authConfig?.mfaRequired);

    if ((authConfig && !authConfig.methodGoogle) || (googleConn && !googleConn.enabled)) {
      throw new ForbiddenError('Google authentication is disabled for this application.', 'AUTH_METHOD_DISABLED');
    }

    const email = profile.email.toLowerCase().trim();
    const safeAvatarUrl = sanitizeAvatarUrl(profile.avatarUrl);
    AccessPolicyService.assertGoogleDomainAllowed(email, googleConn);

    let appUser = await ResilientStore.appServiceUsers.findByGoogleId(applicationId, profile.googleId);
    if (!appUser) {
      appUser = await ResilientStore.appServiceUsers.findByEmail(applicationId, email);
    }

    if (appUser && appUser.status === 'SUSPENDED') {
      throw new ForbiddenError('Your application account has been suspended.', 'ACCOUNT_SUSPENDED');
    }

    await AccessPolicyService.assertApplicationAccessAllowed({
      context: appCtx,
      email,
      existingAppUser: appUser,
    });

    if (!appUser) {
      const randomPw = generateSecureToken(32);
      const passwordHash = await PasswordService.hashPassword(randomPw);
      const entrySvc = appCtx.client ? await ResilientStore.services.findByClientId(appCtx.client.clientId) : null;

      appUser = await ResilientStore.appServiceUsers.create({
        applicationId,
        organizationId: appCtx.organization?.id ?? null,
        email,
        googleId: profile.googleId,
        avatarUrl: safeAvatarUrl,
        passwordHash,
        firstName: profile.firstName || 'Google',
        lastName: profile.lastName || 'User',
        role: 'MEMBER',
        allowedServices: entrySvc ? [entrySvc.serviceKey] : [],
        status: 'ACTIVE',
        emailVerified: Boolean(profile.emailVerified ?? true),
        emailVerifiedAt: new Date(),
      });
    } else if (
      !appUser.googleId ||
      (!appUser.emailVerified && profile.emailVerified) ||
      (safeAvatarUrl && appUser.avatarUrl !== safeAvatarUrl)
    ) {
      appUser = await ResilientStore.appServiceUsers.update(appUser.id, {
        googleId: appUser.googleId || profile.googleId,
        ...(safeAvatarUrl ? { avatarUrl: safeAvatarUrl } : {}),
        emailVerified: appUser.emailVerified || Boolean(profile.emailVerified),
        emailVerifiedAt: appUser.emailVerifiedAt || new Date(),
      });
    }

    if (appUser.totpEnabled && appUser.totpSecretEncrypted) {
      const mfaToken = createSignedActionToken(appUser.id, 'app-totp-login-mfa', 5 * 60);
      return { requiresTotp: true, mfaToken, user: toSafeAppUser(appUser) };
    }

    if (orgRequireMfa) {
      const totpSetup = await beginAppUserTotpEnrollment(appUser, {
        includeSetupToken: true,
        ipAddress,
        userAgent,
      });
      return {
        requiresTotp: false,
        requiresMfaSetup: true,
        totpSetup,
        user: toSafeAppUser(appUser),
      };
    }

    const { appUser: safe, rawToken } = await this.issueSession(appUser, 'GOOGLE', ipAddress, userAgent);
    return { requiresTotp: false, user: safe, rawToken };
  }

  public static async forgotPassword(
    data: { email: string; clientId?: string; appname?: string; appId?: string; org?: string },
    ipAddress?: string,
    userAgent?: string
  ): Promise<{ message: string }> {
    const appCtx = await resolveTargetAppContext(data);
    const normalizedEmail = data.email.toLowerCase().trim();
    const appUser = await ResilientStore.appServiceUsers.findByEmail(appCtx.application.id, normalizedEmail);

    if (appUser && appUser.status !== 'SUSPENDED') {
      const rawToken = generateSecureToken(32);
      const tokenHash = hashToken(rawToken);
      const expiresAt = new Date(Date.now() + 60 * 60 * 1000);
      await ResilientStore.appServicePasswordResetTokens.createForUser(appUser.id, tokenHash, expiresAt);

      const q = new URLSearchParams({ token: rawToken, app_id: appCtx.application.id });
      const resetUrl = `${env.PASSWORD_RESET_URL}?${q.toString()}`;
      void EmailService.sendPasswordResetEmail(
        appUser.email,
        `${appUser.firstName} ${appUser.lastName}`,
        resetUrl
      ).catch(() => {});

      await AuditService.logEvent({
        actorAppUserId: appUser.id,
        action: 'APP_USER_PASSWORD_RESET_REQUESTED',
        resourceType: 'APP_SERVICE_USER',
        resourceId: appUser.id,
        status: 'SUCCESS',
        ipAddress,
        userAgent,
      });
    }

    return {
      message: 'If an account with that email exists for this application, a password reset link has been sent.',
    };
  }

  public static async resetPassword(
    data: { token: string; password: string },
    ipAddress?: string,
    userAgent?: string
  ): Promise<{ message: string }> {
    const record = await ResilientStore.appServicePasswordResetTokens.findByTokenHash(hashToken(data.token));
    if (!record || record.usedAt !== null || new Date(record.expiresAt) <= new Date()) {
      throw new BadRequestError('Reset token is invalid or has expired.', 'INVALID_RESET_TOKEN');
    }

    const passwordHash = await PasswordService.hashPassword(data.password);
    await Promise.all([
      ResilientStore.appServiceUsers.update(record.appUserId, { passwordHash }),
      ResilientStore.appServicePasswordResetTokens.markUsed(record.id),
      ResilientStore.appServiceSessions.revokeAllForUser(record.appUserId),
      ResilientStore.applicationSessions.revokeAllForActor({ appUserId: record.appUserId }),
      ResilientStore.oauthRefreshTokens.revokeForActorAndClient({ appUserId: record.appUserId }),
    ]);

    await AuditService.logEvent({
      actorAppUserId: record.appUserId,
      action: 'APP_USER_PASSWORD_RESET',
      resourceType: 'APP_SERVICE_USER',
      resourceId: record.appUserId,
      status: 'SUCCESS',
      ipAddress,
      userAgent,
    });

    return { message: 'Password updated cleanly. You may now sign in with your new password.' };
  }

  public static async logout(rawToken?: string, ipAddress?: string, userAgent?: string): Promise<void> {
    if (!rawToken) return;
    const ctx = await this.validateSession(rawToken);
    await ResilientStore.appServiceSessions.revokeByTokenHash(hashToken(rawToken));
    if (ctx) {
      await AuditService.logEvent({
        actorAppUserId: ctx.appUser.id,
        action: 'APP_USER_LOGOUT',
        resourceType: 'APP_SERVICE_USER',
        resourceId: ctx.appUser.id,
        status: 'SUCCESS',
        ipAddress,
        userAgent,
      });
    }
  }

  public static async logoutAll(rawToken?: string, ipAddress?: string, userAgent?: string): Promise<number> {
    if (!rawToken) return 0;
    const ctx = await this.validateSession(rawToken);
    if (!ctx) {
      await ResilientStore.appServiceSessions.revokeByTokenHash(hashToken(rawToken));
      return 0;
    }

    const [revoked] = await Promise.all([
      ResilientStore.appServiceSessions.revokeAllForUser(ctx.appUser.id),
      ResilientStore.applicationSessions.revokeAllForActor({ appUserId: ctx.appUser.id }),
      ResilientStore.oauthRefreshTokens.revokeForActorAndClient({ appUserId: ctx.appUser.id }),
    ]);

    await AuditService.logEvent({
      actorAppUserId: ctx.appUser.id,
      action: 'APP_USER_GLOBAL_LOGOUT',
      resourceType: 'APP_SERVICE_USER',
      resourceId: ctx.appUser.id,
      status: 'SUCCESS',
      ipAddress,
      userAgent,
      metadata: { applicationId: ctx.appUser.applicationId, revoked },
    });

    return revoked;
  }
}
