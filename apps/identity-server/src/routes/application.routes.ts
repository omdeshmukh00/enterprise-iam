import { Router, Request, Response, NextFunction } from 'express';
import { authenticate } from '../middleware/authenticate.js';
import { apiRateLimiter } from '../middleware/rateLimiter.js';
import { validate } from '../middleware/validate.js';
import { ApplicationService } from '../services/application.service.js';
import { ResilientStore } from '../db/resilientStore.js';
import { SessionService } from '../services/session.service.js';
import {
  authConfigSchema,
  createApplicationSchema,
  createServiceSchema,
  inviteEmployeeSchema,
  updateAccessModeSchema,
  updateApplicationSchema,
  updateBrandingSchema,
  updateEmployeePermissionsSchema,
  updateGoogleSsoSchema,
  updateRedirectsSchema,
} from '../validators/application.schema.js';
import { getClientIp, getUserAgent } from '../utils/helpers.js';

const router: Router = Router();
router.use(apiRateLimiter);
router.use(authenticate);

router.get('/', async (req: Request, res: Response, next: NextFunction) => {
  try {
    const applications = await ApplicationService.listApplicationsForUser(req.user!);
    res.status(200).json({ success: true, data: { applications } });
  } catch (err) {
    next(err);
  }
});

router.post('/', validate(createApplicationSchema), async (req: Request, res: Response, next: NextFunction) => {
  try {
    const result = await ApplicationService.createApplication(
      req.user!,
      req.body,
      getClientIp(req),
      getUserAgent(req)
    );
    res.status(201).json({ success: true, data: result });
  } catch (err) {
    next(err);
  }
});

router.get('/:id', async (req: Request, res: Response, next: NextFunction) => {
  try {
    const application = await ApplicationService.getApplicationDetails(req.user!, req.params.id);
    res.status(200).json({ success: true, data: { application } });
  } catch (err) {
    next(err);
  }
});

router.patch('/:id', validate(updateApplicationSchema), async (req: Request, res: Response, next: NextFunction) => {
  try {
    const application = await ApplicationService.updateApplication(
      req.user!,
      req.params.id,
      req.body,
      getClientIp(req),
      getUserAgent(req)
    );
    res.status(200).json({ success: true, data: { application } });
  } catch (err) {
    next(err);
  }
});

router.delete('/:id', async (req: Request, res: Response, next: NextFunction) => {
  try {
    const result = await ApplicationService.deleteApplication(
      req.user!,
      req.params.id,
      getClientIp(req),
      getUserAgent(req)
    );
    res.status(200).json({ success: true, data: result });
  } catch (err) {
    next(err);
  }
});

router.put('/:id/authentication', validate(authConfigSchema), async (req: Request, res: Response, next: NextFunction) => {
  try {
    const authConfig = await ApplicationService.updateAuthenticationConfig(
      req.user!,
      req.params.id,
      req.body,
      getClientIp(req),
      getUserAgent(req)
    );
    res.status(200).json({ success: true, data: { authConfig } });
  } catch (err) {
    next(err);
  }
});

router.put('/:id/branding', validate(updateBrandingSchema), async (req: Request, res: Response, next: NextFunction) => {
  try {
    const branding = await ApplicationService.updateBranding(
      req.user!,
      req.params.id,
      req.body,
      getClientIp(req),
      getUserAgent(req)
    );
    res.status(200).json({ success: true, data: { branding } });
  } catch (err) {
    next(err);
  }
});

router.put('/:id/redirects', validate(updateRedirectsSchema), async (req: Request, res: Response, next: NextFunction) => {
  try {
    const client = await ApplicationService.updateRedirects(
      req.user!,
      req.params.id,
      req.body,
      getClientIp(req),
      getUserAgent(req)
    );
    res.status(200).json({ success: true, data: { client } });
  } catch (err) {
    next(err);
  }
});

router.post('/:id/credentials', async (req: Request, res: Response, next: NextFunction) => {
  try {
    const result = await ApplicationService.createCredential(
      req.user!,
      req.params.id,
      req.body || {},
      getClientIp(req),
      getUserAgent(req)
    );
    res.status(201).json({ success: true, data: result });
  } catch (err) {
    next(err);
  }
});

router.post('/:id/credentials/:credId/rotate', async (req: Request, res: Response, next: NextFunction) => {
  try {
    const result = await ApplicationService.rotateCredential(
      req.user!,
      req.params.id,
      req.params.credId,
      getClientIp(req),
      getUserAgent(req)
    );
    res.status(200).json({ success: true, data: result });
  } catch (err) {
    next(err);
  }
});

router.delete('/:id/credentials/:credId', async (req: Request, res: Response, next: NextFunction) => {
  try {
    const credential = await ApplicationService.revokeCredential(
      req.user!,
      req.params.id,
      req.params.credId,
      getClientIp(req),
      getUserAgent(req)
    );
    res.status(200).json({ success: true, data: { credential } });
  } catch (err) {
    next(err);
  }
});

router.post('/:id/services', validate(createServiceSchema), async (req: Request, res: Response, next: NextFunction) => {
  try {
    const result = await ApplicationService.addServiceToB2BApp(
      req.user!,
      req.params.id,
      req.body,
      getClientIp(req),
      getUserAgent(req)
    );
    res.status(201).json({ success: true, data: result });
  } catch (err) {
    next(err);
  }
});

router.patch('/:id/services/:serviceId', async (req: Request, res: Response, next: NextFunction) => {
  try {
    const details = await ApplicationService.getApplicationDetails(req.user!, req.params.id);
    const svcItem = details.services.find((s) => s.id === req.params.serviceId);
    if (!svcItem) {
      return res.status(404).json({ success: false, error: { code: 'NOT_FOUND', message: 'Service not found' } });
    }
    const existing = await ResilientStore.services.findByAppname(svcItem.appname);
    if (!existing) {
      return res.status(404).json({ success: false, error: { code: 'NOT_FOUND', message: 'Service not found' } });
    }
    const updated = await ResilientStore.services.upsert({
      ...existing,
      ...(typeof req.body.isActive === 'boolean' ? { isActive: req.body.isActive } : {}),
      ...(typeof req.body.accessPolicy === 'string' ? { accessPolicy: req.body.accessPolicy } : {}),
      ...(typeof req.body.name === 'string' ? { name: req.body.name.trim() } : {}),
      version: (existing.version ?? 1) + 1,
      updatedAt: new Date(),
    });
    res.status(200).json({ success: true, data: { service: updated } });
  } catch (err) {
    next(err);
  }
});

router.get('/:id/users', async (req: Request, res: Response, next: NextFunction) => {
  try {
    const matrix = await ApplicationService.getApplicationUsersAndMatrix(req.user!, req.params.id);
    res.status(200).json({ success: true, data: matrix });
  } catch (err) {
    next(err);
  }
});

router.post('/:id/users/invite', validate(inviteEmployeeSchema), async (req: Request, res: Response, next: NextFunction) => {
  try {
    const result = await ApplicationService.inviteEmployeeToApp(
      req.user!,
      req.params.id,
      req.body,
      getClientIp(req),
      getUserAgent(req)
    );
    res.status(201).json({ success: true, data: result });
  } catch (err) {
    next(err);
  }
});

router.put(
  '/:id/users/:userId/services',
  validate(updateEmployeePermissionsSchema),
  async (req: Request, res: Response, next: NextFunction) => {
    try {
      const membership = await ApplicationService.updateEmployeeServices(
        req.user!,
        req.params.id,
        req.params.userId,
        req.body,
        getClientIp(req),
        getUserAgent(req)
      );
      res.status(200).json({ success: true, data: { membership } });
    } catch (err) {
      next(err);
    }
  }
);

router.patch('/:id/users/:userId/status', async (req: Request, res: Response, next: NextFunction) => {
  try {
    const status = req.body?.status === 'SUSPENDED' ? 'SUSPENDED' : 'ACTIVE';
    const appUser = await ApplicationService.updateAppUserStatus(
      req.user!,
      req.params.id,
      req.params.userId,
      status,
      getClientIp(req),
      getUserAgent(req)
    );
    res.status(200).json({ success: true, data: { appUser } });
  } catch (err) {
    next(err);
  }
});

router.post('/:id/users/:userId/revoke-sessions', async (req: Request, res: Response, next: NextFunction) => {
  try {
    const result = await ApplicationService.revokeAppUserSessions(
      req.user!,
      req.params.id,
      req.params.userId,
      getClientIp(req),
      getUserAgent(req)
    );
    res.status(200).json({ success: true, data: result });
  } catch (err) {
    next(err);
  }
});

router.delete('/:id/users/:userId', async (req: Request, res: Response, next: NextFunction) => {
  try {
    const result = await ApplicationService.removeEmployee(
      req.user!,
      req.params.id,
      req.params.userId,
      getClientIp(req),
      getUserAgent(req)
    );
    res.status(200).json({ success: true, data: result });
  } catch (err) {
    next(err);
  }
});

router.delete('/:id/sessions/:sessionId', async (req: Request, res: Response, next: NextFunction) => {
  try {
    await ApplicationService.getApplicationDetails(req.user!, req.params.id);
    await SessionService.revokeSessionById(req.params.sessionId);
    res.status(200).json({ success: true, data: { revoked: true } });
  } catch (err) {
    next(err);
  }
});

router.get('/:id/access-mode', async (req: Request, res: Response, next: NextFunction) => {
  try {
    const data = await ApplicationService.getAccessMode(req.user!, req.params.id);
    res.status(200).json({ success: true, data });
  } catch (err) {
    next(err);
  }
});

router.put('/:id/access-mode', validate(updateAccessModeSchema), async (req: Request, res: Response, next: NextFunction) => {
  try {
    const data = await ApplicationService.updateAccessMode(
      req.user!,
      req.params.id,
      req.body,
      getClientIp(req),
      getUserAgent(req)
    );
    res.status(200).json({ success: true, data });
  } catch (err) {
    next(err);
  }
});

router.post('/:id/waitlist/:entryId/approve', async (req: Request, res: Response, next: NextFunction) => {
  try {
    const data = await ApplicationService.approveWaitlistEntry(
      req.user!,
      req.params.id,
      req.params.entryId,
      getClientIp(req),
      getUserAgent(req)
    );
    res.status(200).json({ success: true, data });
  } catch (err) {
    next(err);
  }
});

router.delete('/:id/waitlist/:entryId', async (req: Request, res: Response, next: NextFunction) => {
  try {
    const data = await ApplicationService.deleteWaitlistEntry(req.user!, req.params.id, req.params.entryId);
    res.status(200).json({ success: true, data });
  } catch (err) {
    next(err);
  }
});

router.get('/:id/sso-connections', async (req: Request, res: Response, next: NextFunction) => {
  try {
    const data = await ApplicationService.getSsoConnections(req.user!, req.params.id);
    res.status(200).json({ success: true, data });
  } catch (err) {
    next(err);
  }
});

router.put('/:id/sso-connections/google', validate(updateGoogleSsoSchema), async (req: Request, res: Response, next: NextFunction) => {
  try {
    const data = await ApplicationService.updateGoogleSsoConnection(
      req.user!,
      req.params.id,
      req.body,
      getClientIp(req),
      getUserAgent(req)
    );
    res.status(200).json({ success: true, data });
  } catch (err) {
    next(err);
  }
});

export default router;
