import { Router, Request, Response, NextFunction } from 'express';
import { authenticate } from '../middleware/authenticate.js';
import { apiRateLimiter } from '../middleware/rateLimiter.js';
import { ConsentService } from '../services/consent.service.js';
import { getClientIp, getUserAgent } from '../utils/helpers.js';

const router: Router = Router();

router.use(apiRateLimiter);
router.use(authenticate);

/**
 * GET /api/user/connected-apps (and legacy /users/consents)
 * List all active OAuth consents with scopes, lastUsedAt, and recent audit logs.
 */
router.get('/', async (req: Request, res: Response, next: NextFunction) => {
  try {
    const apps = await ConsentService.getUserConsents(req.user!.id);
    res.json({
      success: true,
      data: {
        apps,
        consents: apps,
      },
    });
  } catch (err) {
    next(err);
  }
});

/**
 * DELETE /api/user/connected-apps/:clientId (and legacy /users/consents/:clientId)
 * Revokes all OAuthRefreshTokens, deletes the OAuthConsent record in both DBs, and logs CONSENT_REVOKED.
 */
router.delete('/:clientId', async (req: Request, res: Response, next: NextFunction) => {
  try {
    const success = await ConsentService.revokeConsent(
      req.user!.id,
      req.params.clientId,
      getClientIp(req),
      getUserAgent(req)
    );
    res.json({
      success,
      data: { message: 'Application access and refresh tokens revoked successfully.' },
      message: 'Application access and refresh tokens revoked successfully.',
    });
  } catch (err) {
    next(err);
  }
});

export default router;
