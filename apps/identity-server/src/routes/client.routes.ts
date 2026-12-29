import { Router, Request, Response, NextFunction } from 'express';
import { authenticateSuperAdmin, authorizeSuperAdmin } from '../middleware/superAdminAuth.js';
import { apiRateLimiter } from '../middleware/rateLimiter.js';
import { ClientService } from '../services/client.service.js';
import { AuditService } from '../services/audit.service.js';
import { getClientIp, getUserAgent } from '../utils/helpers.js';

const router: Router = Router();

router.use(apiRateLimiter);
router.use(authenticateSuperAdmin);

/**
 * GET /admin/clients
 * List all registered applications
 */
router.get(
  '/',
  authorizeSuperAdmin(['VIEWER', 'MANAGER', 'SUPERADMIN'], ['admin:clients:read']),
  async (_req: Request, res: Response, next: NextFunction) => {
    try {
      const clients = await ClientService.listClients();
      res.json({ success: true, data: { clients } });
    } catch (err) {
      next(err);
    }
  }
);

/**
 * POST /admin/clients
 * Register a new OAuth application
 */
router.post(
  '/',
  authorizeSuperAdmin(['MANAGER', 'SUPERADMIN'], ['admin:clients:manage']),
  async (req: Request, res: Response, next: NextFunction) => {
    try {
      const client = await ClientService.registerClient(req.body);
      await AuditService.logEvent({
        actorSuperAdminId: req.superAdmin!.id,
        action: 'ADMIN_CLIENT_CREATED',
        resourceType: 'OAUTH_CLIENT',
        resourceId: client.clientId,
        status: 'SUCCESS',
        ipAddress: getClientIp(req),
        userAgent: getUserAgent(req),
      });
      res.status(201).json({ success: true, data: { client } });
    } catch (err) {
      next(err);
    }
  }
);

/**
 * PATCH /admin/clients/:clientId/status
 * Enable or disable a client
 */
router.patch(
  '/:clientId/status',
  authorizeSuperAdmin(['MANAGER', 'SUPERADMIN'], ['admin:clients:manage']),
  async (req: Request, res: Response, next: NextFunction) => {
    try {
      const { isActive } = req.body;
      const client = await ClientService.setClientStatus(req.params.clientId, Boolean(isActive));
      await AuditService.logEvent({
        actorSuperAdminId: req.superAdmin!.id,
        action: client.isActive ? 'ADMIN_CLIENT_ENABLED' : 'ADMIN_CLIENT_DISABLED',
        resourceType: 'OAUTH_CLIENT',
        resourceId: client.clientId,
        status: 'SUCCESS',
        ipAddress: getClientIp(req),
        userAgent: getUserAgent(req),
      });
      res.json({ success: true, data: { client } });
    } catch (err) {
      next(err);
    }
  }
);

export default router;
