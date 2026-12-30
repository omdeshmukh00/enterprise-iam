import { Router } from 'express';
import { AdminController } from '../controllers/admin.controller.js';
import { SuperAdminController } from '../controllers/superadmin.controller.js';
import { authenticateSuperAdmin, authorizeSuperAdmin } from '../middleware/superAdminAuth.js';
import { apiRateLimiter } from '../middleware/rateLimiter.js';
import { validate } from '../middleware/validate.js';
import {
  adminUpdateStatusSchema,
  adminUpdateRoleSchema,
  createSuperAdminSchema,
  updateSuperAdminRoleSchema,
  updateSuperAdminStatusSchema,
  updateSuperAdminEmailSchema,
} from '../validators/admin.schema.js';

const router: Router = Router();

router.use(apiRateLimiter);
router.use(authenticateSuperAdmin, authorizeSuperAdmin(['VIEWER', 'MANAGER', 'SUPERADMIN']));

// Read-only observability & directory views (VIEWER, MANAGER, SUPERADMIN)
router.get(
  '/stats',
  authorizeSuperAdmin(['VIEWER', 'MANAGER', 'SUPERADMIN'], ['admin:stats:read']),
  AdminController.getStats
);
router.get(
  '/users',
  authorizeSuperAdmin(['VIEWER', 'MANAGER', 'SUPERADMIN'], ['admin:users:read']),
  AdminController.listUsers
);
router.get(
  '/users/:id',
  authorizeSuperAdmin(['VIEWER', 'MANAGER', 'SUPERADMIN'], ['admin:users:read']),
  AdminController.getUserDetails
);
router.get(
  '/app-users',
  authorizeSuperAdmin(['VIEWER', 'MANAGER', 'SUPERADMIN'], ['admin:users:read']),
  AdminController.listAppUsers
);
router.get(
  '/audit-logs',
  authorizeSuperAdmin(['VIEWER', 'MANAGER', 'SUPERADMIN'], ['admin:audit:read']),
  AdminController.getAuditLogs
);
router.get(
  '/organizations',
  authorizeSuperAdmin(['VIEWER', 'MANAGER', 'SUPERADMIN'], ['admin:orgs:read']),
  AdminController.listOrganizations
);
router.get(
  '/applications',
  authorizeSuperAdmin(['VIEWER', 'MANAGER', 'SUPERADMIN'], ['admin:apps:read']),
  AdminController.listApplications
);
router.get(
  '/sessions',
  authorizeSuperAdmin(['VIEWER', 'MANAGER', 'SUPERADMIN'], ['admin:sessions:read']),
  AdminController.listSessions
);
router.get(
  '/superadmins',
  authorizeSuperAdmin(['VIEWER', 'MANAGER', 'SUPERADMIN'], ['admin:superadmins:read']),
  SuperAdminController.listDirectory
);

// Operational management actions (MANAGER & SUPERADMIN only; denied for VIEWER)
router.patch(
  '/users/:id/status',
  authorizeSuperAdmin(['MANAGER', 'SUPERADMIN'], ['admin:users:manage']),
  validate(adminUpdateStatusSchema),
  AdminController.updateUserStatus
);
router.patch(
  '/users/:id/role',
  authorizeSuperAdmin(['MANAGER', 'SUPERADMIN'], ['admin:users:manage']),
  validate(adminUpdateRoleSchema),
  AdminController.updateUserRole
);
router.post(
  '/users/:id/revoke-sessions',
  authorizeSuperAdmin(['MANAGER', 'SUPERADMIN'], ['admin:users:manage']),
  AdminController.revokeUserSessions
);
router.patch(
  '/app-users/:id/status',
  authorizeSuperAdmin(['MANAGER', 'SUPERADMIN'], ['admin:users:manage']),
  validate(adminUpdateStatusSchema),
  AdminController.updateAppUserStatus
);
router.post(
  '/app-users/:id/revoke-sessions',
  authorizeSuperAdmin(['MANAGER', 'SUPERADMIN'], ['admin:users:manage']),
  AdminController.revokeAppUserSessions
);
router.delete(
  '/app-users/:id',
  authorizeSuperAdmin(['MANAGER', 'SUPERADMIN'], ['admin:users:manage']),
  AdminController.deleteAppUser
);
router.patch(
  '/organizations/:id/status',
  authorizeSuperAdmin(['MANAGER', 'SUPERADMIN'], ['admin:orgs:manage']),
  AdminController.updateOrganizationStatus
);
router.post(
  '/database/sync',
  authorizeSuperAdmin(['MANAGER', 'SUPERADMIN'], ['admin:db:sync']),
  AdminController.triggerDatabaseSync
);

// Isolated Superadmin Directory governance (SUPERADMIN full-access only)
router.post(
  '/superadmins',
  authorizeSuperAdmin(['SUPERADMIN'], ['admin:superadmins:manage']),
  validate(createSuperAdminSchema),
  SuperAdminController.createAccount
);
router.patch(
  '/superadmins/:id/email',
  authorizeSuperAdmin(['SUPERADMIN'], ['admin:superadmins:manage']),
  validate(updateSuperAdminEmailSchema),
  SuperAdminController.updateEmail
);
router.patch(
  '/superadmins/:id/role',
  authorizeSuperAdmin(['SUPERADMIN'], ['admin:superadmins:manage']),
  validate(updateSuperAdminRoleSchema),
  SuperAdminController.updateRole
);
router.patch(
  '/superadmins/:id/status',
  authorizeSuperAdmin(['SUPERADMIN'], ['admin:superadmins:manage']),
  validate(updateSuperAdminStatusSchema),
  SuperAdminController.updateStatus
);
router.post(
  '/superadmins/:id/revoke-sessions',
  authorizeSuperAdmin(['SUPERADMIN'], ['admin:superadmins:manage']),
  SuperAdminController.revokeSessions
);
router.delete(
  '/superadmins/:id',
  authorizeSuperAdmin(['SUPERADMIN'], ['admin:superadmins:manage']),
  SuperAdminController.deleteAccount
);

export default router;
