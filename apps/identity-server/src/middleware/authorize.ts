import { Request, Response, NextFunction } from 'express';
import { Role } from '@prisma/client';
import { AuthorizationService } from '../services/authorization.service.js';
import { AuditService } from '../services/audit.service.js';
import { BadRequestError, ForbiddenError, UnauthorizedError } from '../utils/errors.js';
import { getClientIp, getUserAgent } from '../utils/helpers.js';

/**
 * Role-Based Access Control (RBAC) guard for platform-level routes.
 */
export function authorize(allowedRoles: Role[], requiredPermissions: string[] = []) {
  return async (req: Request, _res: Response, next: NextFunction) => {
    if (!req.user) {
      return next(new UnauthorizedError('Authentication required', 'UNAUTHORIZED'));
    }

    const roleAllowed = allowedRoles.includes(req.user.role);
    const systemPermissions = AuthorizationService.getSystemPermissions(req.user.role);
    const permissionsAllowed = AuthorizationService.hasAllPermissions(systemPermissions, requiredPermissions);

    if (!roleAllowed || !permissionsAllowed) {
      await AuditService.logEvent({
        actorUserId: req.user.id,
        action: 'RBAC_ACCESS_DENIED',
        resourceType: 'SYSTEM',
        status: 'FAILURE',
        ipAddress: getClientIp(req),
        userAgent: getUserAgent(req),
        metadata: {
          userRole: req.user.role,
          allowedRoles,
          requiredPermissions,
          path: req.originalUrl,
        },
      });
      return next(
        new ForbiddenError(
          'You do not have administrative privileges to perform this action.',
          'FORBIDDEN_INSUFFICIENT_PERMISSIONS'
        )
      );
    }

    next();
  };
}

/**
 * Tenant Guard middleware enforcing organization membership and tenant-scoped RBAC permissions.
 * Resolves organizationId from route params (:organizationId or :orgId), X-Tenant-Id header, or query.
 */
export function tenantGuard(requiredPermissions: string[] = []) {
  return async (req: Request, _res: Response, next: NextFunction) => {
    if (!req.user) {
      return next(new UnauthorizedError('Authentication required', 'UNAUTHORIZED'));
    }

    const headerTenantId = req.headers['x-tenant-id'];
    const organizationId =
      req.params.organizationId ||
      req.params.orgId ||
      (typeof headerTenantId === 'string' ? headerTenantId.trim() : undefined) ||
      (typeof req.query.organizationId === 'string' ? req.query.organizationId.trim() : undefined);

    if (!organizationId) {
      return next(
        new BadRequestError(
          'Organization tenant context is required for this resource.',
          'TENANT_CONTEXT_REQUIRED'
        )
      );
    }

    try {
      const { organization, membership, permissions } = await AuthorizationService.assertTenantAccess(
        req.user,
        organizationId,
        requiredPermissions,
        {
          ipAddress: getClientIp(req),
          userAgent: getUserAgent(req),
        }
      );

      req.organization = organization;
      req.membership = membership;
      req.tenantPermissions = permissions;
      next();
    } catch (err) {
      next(err);
    }
  };
}
