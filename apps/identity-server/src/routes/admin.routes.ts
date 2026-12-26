import { Router } from 'express';
import { AdminController } from '../controllers/admin.controller.js';
import { authenticate } from '../middleware/authenticate.js';
import { authorize } from '../middleware/authorize.js';
import { validate } from '../middleware/validate.js';
import { adminUpdateStatusSchema, adminUpdateRoleSchema } from '../validators/admin.schema.js';

const router: Router = Router();

// All admin routes require authentication and ADMIN role + RBAC permissions
router.use(authenticate, authorize(['ADMIN'], ['admin:users:read']));

router.get('/stats', authorize(['ADMIN'], ['admin:stats:read']), AdminController.getStats);
router.get('/users', AdminController.listUsers);
router.get('/users/:id', AdminController.getUserDetails);
router.patch(
  '/users/:id/status',
  authorize(['ADMIN'], ['admin:users:manage']),
  validate(adminUpdateStatusSchema),
  AdminController.updateUserStatus
);
router.patch(
  '/users/:id/role',
  authorize(['ADMIN'], ['admin:users:manage']),
  validate(adminUpdateRoleSchema),
  AdminController.updateUserRole
);
router.post(
  '/users/:id/revoke-sessions',
  authorize(['ADMIN'], ['admin:users:manage']),
  AdminController.revokeUserSessions
);
router.get('/audit-logs', authorize(['ADMIN'], ['admin:audit:read']), AdminController.getAuditLogs);
router.get('/organizations', AdminController.listOrganizations);
router.patch('/organizations/:id/status', AdminController.updateOrganizationStatus);

export default router;
