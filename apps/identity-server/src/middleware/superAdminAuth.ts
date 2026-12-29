import { Request, Response, NextFunction } from 'express';
import { SuperAdminRole } from '@prisma/client';
import { SuperAdminService } from '../services/superadmin.service.js';
import { AuditService } from '../services/audit.service.js';
import { ForbiddenError, UnauthorizedError } from '../utils/errors.js';
import { getClientIp, getUserAgent } from '../utils/helpers.js';

/**
 * Authenticates requests strictly against the isolated `superadmin_users` directory
 * and `superadmin_sessions` store (`identityhub_superadmin_session`).
 * Regular user SSO cookies (`identityhub_sso_session`) are explicitly rejected.
 */
export async function authenticateSuperAdmin(
  req: Request,
  _res: Response,
  next: NextFunction
) {
  try {
    const cookieName = SuperAdminService.getCookieName();
    let token = req.cookies?.[cookieName] as string | undefined;

    if (!token && req.headers.authorization?.startsWith('Bearer ')) {
      token = req.headers.authorization.substring(7).trim();
    }

    if (!token) {
      throw new UnauthorizedError(
        'Superadmin portal authentication required.',
        'SUPERADMIN_SESSION_REQUIRED'
      );
    }

    const sessionContext = await SuperAdminService.validateSession(token);
    if (!sessionContext) {
      throw new UnauthorizedError(
        'Invalid or expired superadmin session. Please sign in at the Superadmin Portal.',
        'SUPERADMIN_SESSION_EXPIRED'
      );
    }

    req.superAdmin = sessionContext.superAdmin;
    req.superAdminSession = sessionContext.session;
    req.rawSuperAdminSessionToken = token;

    next();
  } catch (err) {
    next(err);
  }
}

/**
 * Enforces role-based authorization within `superadmin_users` (VIEWER < MANAGER < SUPERADMIN).
 */
export function authorizeSuperAdmin(
  allowedRoles: SuperAdminRole[],
  requiredPermissions: string[] = []
) {
  return async (req: Request, _res: Response, next: NextFunction) => {
    if (!req.superAdmin) {
      return next(
        new UnauthorizedError(
          'Superadmin portal authentication required.',
          'SUPERADMIN_SESSION_REQUIRED'
        )
      );
    }

    const roleAllowed = allowedRoles.includes(req.superAdmin.role);
    const permissions = SuperAdminService.getPermissions(req.superAdmin.role);
    const permissionsAllowed = SuperAdminService.hasAllPermissions(permissions, requiredPermissions);

    if (!roleAllowed || !permissionsAllowed) {
      await AuditService.logEvent({
        actorSuperAdminId: req.superAdmin.id,
        action: 'SUPERADMIN_RBAC_DENIED',
        resourceType: 'SUPERADMIN_PORTAL',
        status: 'FAILURE',
        ipAddress: getClientIp(req),
        userAgent: getUserAgent(req),
        metadata: {
          superAdminRole: req.superAdmin.role,
          allowedRoles,
          requiredPermissions,
          path: req.originalUrl,
        },
      });
      return next(
        new ForbiddenError(
          'Your superadmin role does not have permission for this action.',
          'FORBIDDEN_INSUFFICIENT_PERMISSIONS'
        )
      );
    }

    next();
  };
}
