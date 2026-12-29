import { Router } from 'express';
import { SuperAdminController } from '../controllers/superadmin.controller.js';
import { authenticateSuperAdmin } from '../middleware/superAdminAuth.js';
import { validate } from '../middleware/validate.js';
import { loginRateLimiter } from '../middleware/rateLimiter.js';
import { superAdminLoginSchema } from '../validators/admin.schema.js';

const router: Router = Router();

router.post('/login', loginRateLimiter, validate(superAdminLoginSchema), SuperAdminController.login);
router.post('/logout', authenticateSuperAdmin, SuperAdminController.logout);
router.get('/me', authenticateSuperAdmin, SuperAdminController.getMe);

export default router;
