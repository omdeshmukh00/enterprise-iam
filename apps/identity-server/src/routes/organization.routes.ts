import { Router } from 'express';
import { OrganizationController } from '../controllers/organization.controller.js';
import { authenticate } from '../middleware/authenticate.js';
import { tenantGuard } from '../middleware/authorize.js';
import { apiRateLimiter } from '../middleware/rateLimiter.js';
import { validate } from '../middleware/validate.js';
import {
  createOrganizationSchema,
  updateOrganizationBrandingSchema,
  addOrganizationMemberSchema,
  updateOrganizationMemberRoleSchema,
} from '../validators/organization.schema.js';

const router: Router = Router();

router.use(apiRateLimiter);
router.use(authenticate);

// Self-service tenant list & creation
router.get('/', OrganizationController.listMine);
router.post('/', validate(createOrganizationSchema), OrganizationController.create);

// Tenant-isolated & RBAC-enforced routes
router.get('/:organizationId', tenantGuard(['org:read']), OrganizationController.getDetails);
router.patch(
  '/:organizationId',
  tenantGuard(['org:update']),
  validate(updateOrganizationBrandingSchema),
  OrganizationController.update
);
router.post(
  '/:organizationId/members',
  tenantGuard(['member:invite']),
  validate(addOrganizationMemberSchema),
  OrganizationController.addMember
);
router.patch(
  '/:organizationId/members/:memberUserId',
  tenantGuard(['member:update_role']),
  validate(updateOrganizationMemberRoleSchema),
  OrganizationController.updateMemberRole
);
router.delete(
  '/:organizationId/members/:memberUserId',
  tenantGuard(['member:remove']),
  OrganizationController.removeMember
);

export default router;
