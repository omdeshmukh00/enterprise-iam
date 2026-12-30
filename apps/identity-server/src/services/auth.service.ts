import crypto from 'crypto';
import { ApplicationAuthenticationConfig, User } from '@prisma/client';
import { env } from '../config/env.js';
import { ResilientStore } from '../db/resilientStore.js';
import { ReadCache } from '../db/readCache.js';
import { PasswordService } from './password.service.js';
import { SessionService } from './session.service.js';
import { VerificationService } from './verification.service.js';
import { AuditService } from './audit.service.js';
import { EmailService } from './email.service.js';
import { TotpService, TotpSetupPayload } from './totp.service.js';
import { AccessPolicyService } from './accessPolicy.service.js';
import {
  BadRequestError,
  ConflictError,
  ForbiddenError,
  RateLimitError,
  UnauthorizedError,
} from '../utils/errors.js';
import { toSafeUser, SafeUser } from '../utils/helpers.js';
import { hashToken, generateSecureToken } from '../utils/tokens.js';
import { createSignedActionToken, verifySignedActionToken } from '../crypto/encryption.js';
import { logDevAuthOtp } from '../utils/devOtpLogger.js';
import { RegisterDTO, LoginDTO } from '../types/auth.types.js';

const MAX_OTP_ATTEMPTS = 5;

async function resolveAppAuthConfig(clientOrAppname?: string): Promise<{
  authConfig: ApplicationAuthenticationConfig | null;
  orgRequireMfa: boolean;
}> {
  if (!clientOrAppname) return { authConfig: null, orgRequireMfa: false };
  const client = await ResilientStore.oauthClients.findByClientIdOrAppname(clientOrAppname);
  if (!client) return { authConfig: null, orgRequireMfa: false };

  const [authConfig, org] = await Promise.all([
    client.applicationId
      ? ResilientStore.authConfigs.findByApplicationId(client.applicationId)
      : Promise.resolve(null),
    client.organizationId
      ? ResilientStore.organizations.findById(client.organizationId)
      : Promise.resolve(null),
  ]);

  return {
    authConfig,
    orgRequireMfa: Boolean(org?.requireMfa || authConfig?.mfaRequired),
  };
}

export class AuthService {
  public static async register(
    data: RegisterDTO,
    ipAddress?: string,
    userAgent?: string
  ): Promise<{ user: SafeUser; verificationToken: string; totpSetup?: TotpSetupPayload }> {
    const emailLower = data.email.toLowerCase().trim();
    const existing = await ResilientStore.users.findByEmail(emailLower);

    if (existing) {
      throw new ConflictError('An account with this email address already exists.', 'USER_ALREADY_EXISTS');
    }

    if (data.username) {
      const unameLower = data.username.toLowerCase().trim();
      const existingUsername = await ResilientStore.users.findByUsername(unameLower);
      if (existingUsername) {
        throw new ConflictError('This username is already taken.', 'USERNAME_EXISTS');
      }
    }

    let validInvite = data.inviteToken
      ? await ResilientStore.invitations.findByTokenHash(hashToken(data.inviteToken))
      : null;
    if (
      validInvite &&
      (validInvite.status !== 'PENDING' ||
        new Date(validInvite.expiresAt) <= new Date() ||
        validInvite.email.toLowerCase() !== emailLower)
    ) {
      validInvite = null;
    }

    if (data.clientId || data.appname || data.appId) {
      const appCtx = await AccessPolicyService.resolveAppContext(
        data.clientId || data.appname,
        data.appId
      );
      await AccessPolicyService.assertApplicationAccessAllowed({
        context: appCtx,
        email: emailLower,
        existingUser: null,
        hasValidInviteToken: Boolean(
          validInvite &&
            (!appCtx.organization || validInvite.organizationId === appCtx.organization.id)
        ),
      });
    }

    const passwordHash = await PasswordService.hashPassword(data.password);

    const user = await ResilientStore.users.create({
      email: emailLower,
      username: data.username?.toLowerCase().trim() ?? null,
      passwordHash,
      firstName: data.firstName.trim(),
      lastName: data.lastName.trim(),
      role: 'USER',
      status: 'ACTIVE',
      emailVerified: false,
    });

    // Auto-accept pending org invitation if supplied
    if (validInvite) {
      const inv = validInvite;
      if (inv) {
        const now = new Date();
        const mem = await ResilientStore.memberships.upsert({
          id: crypto.randomUUID(),
          userId: user.id,
          organizationId: inv.organizationId,
          role: inv.role,
          permissions: [],
          department: inv.department ?? null,
          allowedServices: inv.allowedServices ?? [],
          version: 1,
          createdAt: now,
          updatedAt: now,
        });
        const services = await ResilientStore.services.listByOrganization(inv.organizationId);
        for (const svc of services) {
          if (inv.allowedServices.includes(svc.serviceKey)) {
            await ResilientStore.serviceAccesses.upsert({
              id: crypto.randomUUID(),
              serviceId: svc.id,
              userId: user.id,
              membershipId: mem.id,
              granted: true,
              grantedByUserId: inv.invitedByUserId,
              version: 1,
              revokedAt: null,
              createdAt: now,
              updatedAt: now,
            });
          }
        }
        await ResilientStore.invitations.upsert({
          ...inv,
          status: 'ACCEPTED',
          acceptedAt: now,
          updatedAt: now,
        });
      }
    }

    const { rawToken, otpCode } = await VerificationService.createVerificationToken(user.id);
    const verificationUrl = `${env.EMAIL_VERIFICATION_URL}?token=${rawToken}`;

    logDevAuthOtp({
      purpose: 'EMAIL_VERIFICATION',
      email: user.email,
      code: otpCode,
      expiresAt: new Date(Date.now() + 24 * 60 * 60 * 1000),
    });

    void EmailService.sendVerificationEmail(
      user.email,
      `${user.firstName} ${user.lastName}`,
      verificationUrl,
      otpCode
    ).catch(() => {});

    let totpSetup: TotpSetupPayload | undefined;
    if (data.setupTotp) {
      totpSetup = await TotpService.beginEnrollment(user.id, {
        includeSetupToken: true,
        ipAddress,
        userAgent,
      });
    }

    await AuditService.logEvent({
      actorUserId: user.id,
      action: 'USER_REGISTERED',
      resourceType: 'USER',
      resourceId: user.id,
      status: 'SUCCESS',
      ipAddress,
      userAgent,
      metadata: { email: user.email, username: user.username, setupTotp: Boolean(data.setupTotp) },
    });

    return {
      user: toSafeUser(user),
      verificationToken: rawToken,
      ...(totpSetup ? { totpSetup } : {}),
    };
  }

  public static async login(
    data: LoginDTO,
    ipAddress?: string,
    userAgent?: string
  ): Promise<
    | { requiresTotp: false; requiresMfaSetup?: false; user: SafeUser; rawToken: string }
    | { requiresTotp: true; requiresMfaSetup?: false; mfaToken: string; user: SafeUser }
    | { requiresTotp: false; requiresMfaSetup: true; totpSetup: TotpSetupPayload; user: SafeUser }
  > {
    const rawIdentifier = (data.identifier || data.email || '').trim().toLowerCase();
    const { authConfig, orgRequireMfa } = await resolveAppAuthConfig(data.clientId || data.appname);

    if (authConfig) {
      if (!authConfig.methodPassword) {
        throw new ForbiddenError('Password authentication is disabled for this application.', 'AUTH_METHOD_DISABLED');
      }
      const looksLikeEmail = rawIdentifier.includes('@');
      if (looksLikeEmail && !authConfig.identifiersEmail) {
        throw new ForbiddenError('Email identifier login is disabled; sign in with your username.', 'IDENTIFIER_DISABLED');
      }
      if (!looksLikeEmail && !authConfig.identifiersUsername) {
        throw new ForbiddenError('Username login is disabled for this application; use your email address.', 'IDENTIFIER_DISABLED');
      }
    }

    const user = rawIdentifier.includes('@')
      ? await ResilientStore.users.findByEmail(rawIdentifier)
      : await ResilientStore.users.findByIdentifier(rawIdentifier);

    if (!user) {
      await AuditService.logEvent({
        action: 'LOGIN_FAILED',
        resourceType: 'AUTH',
        status: 'FAILURE',
        ipAddress,
        userAgent,
        metadata: { identifier: rawIdentifier, reason: 'ACCOUNT_NOT_FOUND' },
      });
      throw new UnauthorizedError('Unable to sign in with the provided credentials.', 'INVALID_CREDENTIALS');
    }

    if (user.status === 'SUSPENDED') {
      await AuditService.logEvent({
        actorUserId: user.id,
        action: 'LOGIN_FAILED',
        resourceType: 'AUTH',
        resourceId: user.id,
        status: 'FAILURE',
        ipAddress,
        userAgent,
        metadata: { email: user.email, reason: 'ACCOUNT_SUSPENDED' },
      });
      throw new ForbiddenError(
        'Your account has been suspended. Please contact your system administrator.',
        'ACCOUNT_SUSPENDED'
      );
    }

    const isPasswordValid = await PasswordService.verifyPassword(user.passwordHash, data.password);
    if (!isPasswordValid) {
      await AuditService.logEvent({
        actorUserId: user.id,
        action: 'LOGIN_FAILED',
        resourceType: 'AUTH',
        resourceId: user.id,
        status: 'FAILURE',
        ipAddress,
        userAgent,
        metadata: { email: user.email, reason: 'INVALID_PASSWORD' },
      });
      throw new UnauthorizedError('Unable to sign in with the provided credentials.', 'INVALID_CREDENTIALS');
    }

    let authenticatedUser = user;
    let authMethod = 'PASSWORD';

    if (user.totpEnabled && user.totpSecretEncrypted) {
      if (!data.totpCode) {
        const mfaToken = createSignedActionToken(user.id, 'totp-login-mfa', 5 * 60);
        await AuditService.logEvent({
          actorUserId: user.id,
          action: 'LOGIN_TOTP_CHALLENGE',
          resourceType: 'AUTH',
          resourceId: user.id,
          status: 'SUCCESS',
          ipAddress,
          userAgent,
          metadata: { email: user.email },
        });

        return {
          requiresTotp: true,
          mfaToken,
          user: toSafeUser(user),
        };
      }

      authenticatedUser = await TotpService.verifyUserTotp(user, data.totpCode, ipAddress, userAgent);
      authMethod = 'PASSWORD_TOTP';
    } else if (orgRequireMfa) {
      const totpSetup = await TotpService.beginEnrollment(user.id, {
        includeSetupToken: true,
        ipAddress,
        userAgent,
      });
      return {
        requiresTotp: false,
        requiresMfaSetup: true,
        totpSetup,
        user: toSafeUser(user),
      };
    }

    const [{ rawToken, session }, updatedUser] = await Promise.all([
      SessionService.createSession(authenticatedUser.id, ipAddress, userAgent),
      ResilientStore.users.update(authenticatedUser.id, { lastLoginAt: new Date() }),
    ]);
    ReadCache.set('sessions', `token:${session.tokenHash}`, { session, user: updatedUser }, 10_000);

    await AuditService.logEvent({
      actorUserId: authenticatedUser.id,
      action: 'LOGIN_SUCCESS',
      resourceType: 'AUTH',
      resourceId: session.id,
      status: 'SUCCESS',
      ipAddress,
      userAgent,
      metadata: { sessionId: session.id, method: authMethod },
    });

    return {
      requiresTotp: false,
      user: toSafeUser(updatedUser),
      rawToken,
    };
  }

  public static async logout(
    rawToken: string,
    userId?: string,
    ipAddress?: string,
    userAgent?: string
  ): Promise<boolean> {
    const success = await SessionService.revokeSessionByToken(rawToken);

    if (userId) {
      await AuditService.logEvent({
        actorUserId: userId,
        action: 'LOGOUT',
        resourceType: 'AUTH',
        status: 'SUCCESS',
        ipAddress,
        userAgent,
      });
    }

    return success;
  }

  public static async logoutAll(
    userId: string,
    ipAddress?: string,
    userAgent?: string
  ): Promise<number> {
    const count = await SessionService.revokeAllUserSessions(userId);

    await AuditService.logEvent({
      actorUserId: userId,
      action: 'GLOBAL_LOGOUT',
      resourceType: 'USER',
      resourceId: userId,
      status: 'SUCCESS',
      ipAddress,
      userAgent,
      metadata: { revokedAllCount: count },
    });

    return count;
  }

  public static async sendLoginOtp(
    email: string,
    ipAddress?: string,
    userAgent?: string,
    clientId?: string,
    appname?: string,
    appId?: string
  ): Promise<{ success: boolean; message: string }> {
    const appCtx =
      clientId || appname || appId
        ? await AccessPolicyService.resolveAppContext(clientId || appname, appId)
        : null;
    const authConfig = appCtx?.authConfig ?? null;
    if (authConfig && (!authConfig.methodEmailOtp || !authConfig.identifiersEmail)) {
      throw new ForbiddenError('Email OTP login is disabled for this application.', 'AUTH_METHOD_DISABLED');
    }

    const normalizedEmail = email.toLowerCase().trim();
    const user = await ResilientStore.users.findByEmail(normalizedEmail);

    if (user && user.status === 'SUSPENDED') {
      await AuditService.logEvent({
        actorUserId: user.id,
        action: 'LOGIN_OTP_FAILED',
        resourceType: 'AUTH',
        resourceId: user.id,
        status: 'FAILURE',
        ipAddress,
        userAgent,
        metadata: { email: normalizedEmail, reason: 'ACCOUNT_SUSPENDED' },
      });
      throw new ForbiddenError(
        'Your account has been suspended. Please contact your system administrator.',
        'ACCOUNT_SUSPENDED'
      );
    }

    const code = Math.floor(100000 + Math.random() * 900000).toString();
    const codeHash = hashToken(code);
    const expiresAt = new Date(Date.now() + 10 * 60 * 1000);

    await ResilientStore.loginOtps.invalidateAndCreate(normalizedEmail, codeHash, expiresAt);

    logDevAuthOtp({
      purpose: 'LOGIN_OTP',
      email: normalizedEmail,
      code,
      expiresAt,
    });

    const recipientName = user
      ? `${user.firstName} ${user.lastName}`
      : normalizedEmail.split('@')[0] || 'User';
    void EmailService.sendOtpLoginEmail(normalizedEmail, recipientName, code).catch(() => {});

    await AuditService.logEvent({
      actorUserId: user?.id,
      action: 'LOGIN_OTP_REQUESTED',
      resourceType: 'AUTH',
      resourceId: user?.id,
      status: 'SUCCESS',
      ipAddress,
      userAgent,
      metadata: { email: normalizedEmail },
    });

    return {
      success: true,
      message: `A 6-digit login code has been sent to ${normalizedEmail}.`,
    };
  }

  public static async verifyLoginOtp(
    email: string,
    code: string,
    ipAddress?: string,
    userAgent?: string,
    clientId?: string,
    appname?: string,
    appId?: string
  ): Promise<
    | { requiresTotp: false; requiresMfaSetup?: false; user: SafeUser; rawToken: string }
    | { requiresTotp: true; requiresMfaSetup?: false; mfaToken: string; user: SafeUser }
    | { requiresTotp: false; requiresMfaSetup: true; totpSetup: TotpSetupPayload; user: SafeUser }
  > {
    const appCtx =
      clientId || appname || appId
        ? await AccessPolicyService.resolveAppContext(clientId || appname, appId)
        : null;
    const authConfig = appCtx?.authConfig ?? null;
    const orgRequireMfa = Boolean(appCtx?.organization?.requireMfa || authConfig?.mfaRequired);
    if (authConfig && !authConfig.methodEmailOtp) {
      throw new ForbiddenError('Email OTP authentication is disabled for this application.', 'AUTH_METHOD_DISABLED');
    }

    const normalizedEmail = email.toLowerCase().trim();
    const codeHash = hashToken(code.trim());

    const otpRecord = await ResilientStore.loginOtps.findLatestUnusedForEmail(normalizedEmail);

    if (!otpRecord) {
      await AuditService.logEvent({
        action: 'LOGIN_OTP_FAILED',
        resourceType: 'AUTH',
        status: 'FAILURE',
        ipAddress,
        userAgent,
        metadata: { email: normalizedEmail, reason: 'INVALID_CODE' },
      });
      throw new UnauthorizedError('Invalid or unrecognized login code.', 'INVALID_OTP');
    }

    if (new Date(otpRecord.expiresAt) <= new Date()) {
      await AuditService.logEvent({
        action: 'LOGIN_OTP_FAILED',
        resourceType: 'AUTH',
        status: 'FAILURE',
        ipAddress,
        userAgent,
        metadata: { email: normalizedEmail, reason: 'EXPIRED_CODE' },
      });
      throw new UnauthorizedError('Login code has expired. Please request a new code.', 'OTP_EXPIRED');
    }

    if ((otpRecord.attempts ?? 0) >= MAX_OTP_ATTEMPTS) {
      await ResilientStore.loginOtps.markUsed(otpRecord.id);
      throw new RateLimitError('Maximum OTP attempts exceeded. Please request a new login code.', 'OTP_ATTEMPTS_EXCEEDED');
    }

    if (otpRecord.codeHash !== codeHash) {
      const nextAttempts = (otpRecord.attempts ?? 0) + 1;
      await ResilientStore.loginOtps.incrementAttempts(otpRecord.id, nextAttempts, nextAttempts >= MAX_OTP_ATTEMPTS);
      await AuditService.logEvent({
        action: 'LOGIN_OTP_FAILED',
        resourceType: 'AUTH',
        status: 'FAILURE',
        ipAddress,
        userAgent,
        metadata: { email: normalizedEmail, reason: 'INVALID_CODE', attempts: nextAttempts },
      });
      if (nextAttempts >= MAX_OTP_ATTEMPTS) {
        throw new RateLimitError('Maximum OTP attempts exceeded. Please request a new login code.', 'OTP_ATTEMPTS_EXCEEDED');
      }
      throw new UnauthorizedError('Invalid or unrecognized login code.', 'INVALID_OTP');
    }

    await ResilientStore.loginOtps.markUsed(otpRecord.id);

    let user = await ResilientStore.users.findByEmail(normalizedEmail);

    if (user && user.status === 'SUSPENDED') {
      throw new ForbiddenError(
        'Your account has been suspended. Please contact your system administrator.',
        'ACCOUNT_SUSPENDED'
      );
    }

    if (appCtx) {
      await AccessPolicyService.assertApplicationAccessAllowed({
        context: appCtx,
        email: normalizedEmail,
        existingUser: user,
      });
    }

    if (!user) {
      const rawSecret = generateSecureToken(32);
      const passwordHash = await PasswordService.hashPassword(rawSecret);
      const nameParts = normalizedEmail.split('@')[0].split(/[._-]/);
      const firstName = nameParts[0] ? nameParts[0].charAt(0).toUpperCase() + nameParts[0].slice(1) : 'User';
      const lastName = nameParts[1] ? nameParts[1].charAt(0).toUpperCase() + nameParts[1].slice(1) : '';

      user = await ResilientStore.users.create({
        email: normalizedEmail,
        passwordHash,
        firstName,
        lastName,
        role: 'USER',
        status: 'ACTIVE',
        emailVerified: true,
        emailVerifiedAt: new Date(),
      });
    } else if (!user.emailVerified) {
      user = await ResilientStore.users.update(user.id, {
        emailVerified: true,
        emailVerifiedAt: new Date(),
      });

      await AuditService.logEvent({
        actorUserId: user.id,
        action: 'EMAIL_VERIFIED',
        resourceType: 'USER',
        resourceId: user.id,
        status: 'SUCCESS',
        ipAddress,
        userAgent,
        metadata: { email: normalizedEmail, method: 'EMAIL_OTP' },
      });
    }

    if (user.totpEnabled && user.totpSecretEncrypted) {
      const mfaToken = createSignedActionToken(user.id, 'totp-login-mfa', 5 * 60);
      await AuditService.logEvent({
        actorUserId: user.id,
        action: 'LOGIN_TOTP_CHALLENGE',
        resourceType: 'AUTH',
        resourceId: user.id,
        status: 'SUCCESS',
        ipAddress,
        userAgent,
        metadata: { email: normalizedEmail, method: 'OTP' },
      });

      return {
        requiresTotp: true,
        mfaToken,
        user: toSafeUser(user),
      };
    }

    if (orgRequireMfa) {
      const totpSetup = await TotpService.beginEnrollment(user.id, {
        includeSetupToken: true,
        ipAddress,
        userAgent,
      });
      return {
        requiresTotp: false,
        requiresMfaSetup: true,
        totpSetup,
        user: toSafeUser(user),
      };
    }

    const [{ rawToken, session }, updatedUser] = await Promise.all([
      SessionService.createSession(user.id, ipAddress, userAgent),
      ResilientStore.users.update(user.id, { lastLoginAt: new Date() }),
    ]);
    user = updatedUser;
    ReadCache.set('sessions', `token:${session.tokenHash}`, { session, user }, 10_000);

    await AuditService.logEvent({
      actorUserId: user.id,
      action: 'LOGIN_SUCCESS',
      resourceType: 'AUTH',
      resourceId: session.id,
      status: 'SUCCESS',
      ipAddress,
      userAgent,
      metadata: { sessionId: session.id, method: 'OTP' },
    });

    return {
      requiresTotp: false,
      user: toSafeUser(user),
      rawToken,
    };
  }

  public static async verifyTotpLogin(
    identifier: string,
    code: string,
    ipAddress?: string,
    userAgent?: string,
    clientId?: string
  ): Promise<{ user: SafeUser; rawToken: string }> {
    const { authConfig } = await resolveAppAuthConfig(clientId);
    if (authConfig && !authConfig.methodAuthenticator) {
      throw new ForbiddenError('Authenticator app login is disabled for this application.', 'AUTH_METHOD_DISABLED');
    }

    const clean = identifier.toLowerCase().trim();
    const user = clean.includes('@')
      ? await ResilientStore.users.findByEmail(clean)
      : await ResilientStore.users.findByIdentifier(clean);

    if (!user) {
      await AuditService.logEvent({
        action: 'LOGIN_TOTP_FAILED',
        resourceType: 'AUTH',
        status: 'FAILURE',
        ipAddress,
        userAgent,
        metadata: { identifier: clean, reason: 'ACCOUNT_NOT_FOUND' },
      });
      throw new UnauthorizedError(
        'Invalid authenticator code or TOTP is not configured for this account.',
        'INVALID_TOTP'
      );
    }

    if (user.status === 'SUSPENDED') {
      throw new ForbiddenError(
        'Your account has been suspended. Please contact your system administrator.',
        'ACCOUNT_SUSPENDED'
      );
    }

    const verifiedUser = await TotpService.verifyUserTotp(user, code, ipAddress, userAgent);
    const { rawToken, session } = await SessionService.createSession(verifiedUser.id, ipAddress, userAgent);

    await AuditService.logEvent({
      actorUserId: verifiedUser.id,
      action: 'LOGIN_SUCCESS',
      resourceType: 'AUTH',
      resourceId: session.id,
      status: 'SUCCESS',
      ipAddress,
      userAgent,
      metadata: { sessionId: session.id, method: 'TOTP' },
    });

    return {
      user: toSafeUser(verifiedUser),
      rawToken,
    };
  }

  public static async completeTotpChallenge(
    mfaToken: string,
    code: string,
    ipAddress?: string,
    userAgent?: string
  ): Promise<{ user: SafeUser; rawToken: string }> {
    const payload = verifySignedActionToken(mfaToken, 'totp-login-mfa');
    if (!payload) {
      throw new UnauthorizedError(
        'Your verification session expired. Please enter your credentials again.',
        'INVALID_MFA_TOKEN'
      );
    }

    const user = await ResilientStore.users.findById(payload.userId);
    if (!user) {
      throw new UnauthorizedError('Invalid verification session.', 'INVALID_MFA_TOKEN');
    }

    if (user.status === 'SUSPENDED') {
      throw new ForbiddenError(
        'Your account has been suspended. Please contact your system administrator.',
        'ACCOUNT_SUSPENDED'
      );
    }

    const verifiedUser = await TotpService.verifyUserTotp(user, code, ipAddress, userAgent);
    const { rawToken, session } = await SessionService.createSession(verifiedUser.id, ipAddress, userAgent);

    await AuditService.logEvent({
      actorUserId: verifiedUser.id,
      action: 'LOGIN_SUCCESS',
      resourceType: 'AUTH',
      resourceId: session.id,
      status: 'SUCCESS',
      ipAddress,
      userAgent,
      metadata: { sessionId: session.id, method: 'MFA_CHALLENGE' },
    });

    return {
      user: toSafeUser(verifiedUser),
      rawToken,
    };
  }

  /**
   * Google OAuth login/signup handler. Enforces app methodGoogle, allowedDomains, accessMode, allowlist,
   * and never bypasses TOTP/required MFA.
   */
  public static async authenticateWithGoogle(
    profile: {
      googleId: string;
      email: string;
      firstName: string;
      lastName: string;
      avatarUrl?: string | null;
      emailVerified?: boolean;
      clientId?: string;
      applicationId?: string;
    },
    ipAddress?: string,
    userAgent?: string
  ): Promise<
    | { requiresTotp: false; requiresMfaSetup?: false; user: SafeUser; rawToken: string }
    | { requiresTotp: true; requiresMfaSetup?: false; mfaToken: string; user: SafeUser }
    | { requiresTotp: false; requiresMfaSetup: true; totpSetup: TotpSetupPayload; user: SafeUser }
  > {
    const appCtx =
      profile.clientId || profile.applicationId
        ? await AccessPolicyService.resolveAppContext(profile.clientId, profile.applicationId)
        : null;
    const authConfig = appCtx?.authConfig ?? null;
    const googleConn = appCtx?.googleConnection ?? null;
    const orgRequireMfa = Boolean(appCtx?.organization?.requireMfa || authConfig?.mfaRequired);

    if ((authConfig && !authConfig.methodGoogle) || (googleConn && !googleConn.enabled)) {
      throw new ForbiddenError('Google authentication is disabled for this application.', 'AUTH_METHOD_DISABLED');
    }

    const email = profile.email.toLowerCase().trim();
    const safeAvatarUrl = (() => {
      const raw = profile.avatarUrl?.trim();
      if (!raw || raw.length > 1024) return null;
      try {
        const parsed = new URL(raw);
        return parsed.protocol === 'https:' || parsed.protocol === 'http:' ? parsed.toString() : null;
      } catch {
        return null;
      }
    })();
    AccessPolicyService.assertGoogleDomainAllowed(email, googleConn);

    let user: User | null = await ResilientStore.users.findByGoogleId(profile.googleId);
    if (!user) {
      user = await ResilientStore.users.findByEmail(email);
    }

    if (user && user.status === 'SUSPENDED') {
      throw new ForbiddenError('Your account has been suspended.', 'ACCOUNT_SUSPENDED');
    }

    if (appCtx) {
      await AccessPolicyService.assertApplicationAccessAllowed({
        context: appCtx,
        email,
        existingUser: user,
      });
    }

    if (!user) {
      const randomPw = generateSecureToken(32);
      const passwordHash = await PasswordService.hashPassword(randomPw);
      user = await ResilientStore.users.create({
        email,
        googleId: profile.googleId,
        avatarUrl: safeAvatarUrl,
        passwordHash,
        firstName: profile.firstName || 'Google',
        lastName: profile.lastName || 'User',
        role: 'USER',
        status: 'ACTIVE',
        emailVerified: Boolean(profile.emailVerified ?? true),
        emailVerifiedAt: new Date(),
      });
    } else if (
      !user.googleId ||
      (!user.emailVerified && profile.emailVerified) ||
      (safeAvatarUrl && user.avatarUrl !== safeAvatarUrl)
    ) {
      user = await ResilientStore.users.update(user.id, {
        googleId: user.googleId || profile.googleId,
        ...(safeAvatarUrl ? { avatarUrl: safeAvatarUrl } : {}),
        emailVerified: user.emailVerified || Boolean(profile.emailVerified),
        emailVerifiedAt: user.emailVerifiedAt || new Date(),
      });
    }

    // If user had a pending org invitation matching their Google email, accept it cleanly
    if (appCtx?.organization) {
      const invitations = await ResilientStore.invitations.listByOrganization(appCtx.organization.id);
      const inv = invitations.find(
        (i) => i.email.toLowerCase() === email && i.status === 'PENDING' && new Date(i.expiresAt) > new Date()
      );
      if (inv) {
        const now = new Date();
        const mem = await ResilientStore.memberships.upsert({
          id: crypto.randomUUID(),
          userId: user.id,
          organizationId: inv.organizationId,
          role: inv.role,
          permissions: [],
          department: inv.department ?? null,
          allowedServices: inv.allowedServices ?? [],
          version: 1,
          createdAt: now,
          updatedAt: now,
        });
        const services = await ResilientStore.services.listByOrganization(inv.organizationId);
        for (const svc of services) {
          if (inv.allowedServices.includes(svc.serviceKey)) {
            await ResilientStore.serviceAccesses.upsert({
              id: crypto.randomUUID(),
              serviceId: svc.id,
              userId: user.id,
              membershipId: mem.id,
              granted: true,
              grantedByUserId: inv.invitedByUserId,
              version: 1,
              revokedAt: null,
              createdAt: now,
              updatedAt: now,
            });
          }
        }
        await ResilientStore.invitations.upsert({
          ...inv,
          status: 'ACCEPTED',
          acceptedAt: now,
          updatedAt: now,
        });
      }
    }

    // Social login MUST NEVER bypass TOTP or required MFA
    if (user.totpEnabled && user.totpSecretEncrypted) {
      const mfaToken = createSignedActionToken(user.id, 'totp-login-mfa', 5 * 60);
      await AuditService.logEvent({
        actorUserId: user.id,
        action: 'LOGIN_TOTP_CHALLENGE',
        resourceType: 'AUTH',
        resourceId: user.id,
        status: 'SUCCESS',
        ipAddress,
        userAgent,
        metadata: { email: user.email, method: 'GOOGLE' },
      });

      return {
        requiresTotp: true,
        mfaToken,
        user: toSafeUser(user),
      };
    }

    if (orgRequireMfa) {
      const totpSetup = await TotpService.beginEnrollment(user.id, {
        includeSetupToken: true,
        ipAddress,
        userAgent,
      });
      return {
        requiresTotp: false,
        requiresMfaSetup: true,
        totpSetup,
        user: toSafeUser(user),
      };
    }

    const [{ rawToken, session }, updatedUser] = await Promise.all([
      SessionService.createSession(user.id, ipAddress, userAgent),
      ResilientStore.users.update(user.id, { lastLoginAt: new Date() }),
    ]);
    user = updatedUser;
    ReadCache.set('sessions', `token:${session.tokenHash}`, { session, user }, 10_000);

    await AuditService.logEvent({
      actorUserId: user.id,
      action: 'LOGIN_SUCCESS',
      resourceType: 'AUTH',
      resourceId: session.id,
      status: 'SUCCESS',
      ipAddress,
      userAgent,
      metadata: { sessionId: session.id, method: 'GOOGLE' },
    });

    return {
      requiresTotp: false,
      user: toSafeUser(user),
      rawToken,
    };
  }
}
