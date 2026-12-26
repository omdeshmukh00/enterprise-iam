import { Router, Request, Response, NextFunction } from 'express';
import { ResilientStore } from '../db/resilientStore.js';

const router: Router = Router();

/**
 * GET /api/public/branding?org=<slug>&client_id=<id>
 * Returns white-label branding configuration for login & consent screens.
 */
router.get('/branding', async (req: Request, res: Response, next: NextFunction) => {
  try {
    const orgSlug = typeof req.query.org === 'string' ? req.query.org.trim().toLowerCase() : '';
    const clientId = typeof req.query.client_id === 'string' ? req.query.client_id.trim() : '';

    const client = clientId ? await ResilientStore.oauthClients.findByClientId(clientId) : null;

    let organization = orgSlug ? await ResilientStore.organizations.findBySlug(orgSlug) : null;
    if (!organization && client?.organizationId) {
      organization = await ResilientStore.organizations.findById(client.organizationId);
    }

    if (organization && organization.isActive) {
      return res.status(200).json({
        success: true,
        data: {
          branding: {
            organizationId: organization.id,
            slug: organization.slug,
            name: organization.name,
            logoUrl: organization.logoUrl ?? null,
            primaryColor: organization.primaryColor || '#0F172A',
            loginTitle: organization.loginTitle || `Sign in to ${organization.name}`,
            requireMfa: organization.requireMfa,
            clientId: client?.clientId ?? null,
            clientName: client?.name ?? null,
            isDefaultBranding: false,
          },
        },
      });
    }

    return res.status(200).json({
      success: true,
      data: {
        branding: {
          organizationId: null,
          slug: null,
          name: 'IdentityHub',
          logoUrl: null,
          primaryColor: '#0F172A',
          loginTitle: client ? `Sign in to ${client.name}` : 'Sign in to IdentityHub',
          requireMfa: false,
          clientId: client?.clientId ?? null,
          clientName: client?.name ?? null,
          isDefaultBranding: true,
        },
      },
    });
  } catch (err) {
    next(err);
  }
});

export default router;
