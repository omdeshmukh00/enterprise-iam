import { Request, Response, NextFunction } from 'express';
import { prisma } from '../config/database.js';
import { ResilientStore } from '../db/resilientStore.js';
import { UserService } from '../services/user.service.js';
import { AuditService } from '../services/audit.service.js';
import { NotFoundError } from '../utils/errors.js';
import { getClientIp, getUserAgent } from '../utils/helpers.js';
import { UserStatus, Role } from '@prisma/client';

export class AdminController {
  public static async listUsers(req: Request, res: Response, next: NextFunction) {
    try {
      const limit = req.query.limit ? parseInt(req.query.limit as string, 10) : 50;
      const offset = req.query.offset ? parseInt(req.query.offset as string, 10) : 0;
      const search = req.query.search as string | undefined;
      const status = req.query.status as UserStatus | undefined;

      const result = await UserService.listUsers({ limit, offset, search, status });

      res.status(200).json({
        success: true,
        data: result,
      });
    } catch (err) {
      next(err);
    }
  }

  public static async getUserDetails(req: Request, res: Response, next: NextFunction) {
    try {
      const result = await UserService.getUserDetails(req.params.id);

      res.status(200).json({
        success: true,
        data: result,
      });
    } catch (err) {
      next(err);
    }
  }

  public static async updateUserStatus(req: Request, res: Response, next: NextFunction) {
    try {
      const ip = getClientIp(req);
      const ua = getUserAgent(req);
      const { status } = req.body;

      const user = await UserService.updateUserStatus(
        req.params.id,
        status,
        req.user!.id,
        ip,
        ua
      );

      res.status(200).json({
        success: true,
        data: {
          user,
          message: `User status successfully updated to ${status}.`,
        },
      });
    } catch (err) {
      next(err);
    }
  }

  public static async updateUserRole(req: Request, res: Response, next: NextFunction) {
    try {
      const ip = getClientIp(req);
      const ua = getUserAgent(req);
      const { role } = req.body as { role: Role };

      const user = await UserService.updateUserRole(
        req.params.id,
        role,
        req.user!.id,
        ip,
        ua
      );

      res.status(200).json({
        success: true,
        data: {
          user,
          message: `User role successfully updated to ${role}.`,
        },
      });
    } catch (err) {
      next(err);
    }
  }

  public static async revokeUserSessions(req: Request, res: Response, next: NextFunction) {
    try {
      const ip = getClientIp(req);
      const ua = getUserAgent(req);

      const result = await UserService.revokeUserSessionsAdmin(
        req.params.id,
        req.user!.id,
        ip,
        ua
      );

      res.status(200).json({
        success: true,
        data: {
          ...result,
          message: `Successfully revoked ${result.revokedCount} active session(s).`,
        },
      });
    } catch (err) {
      next(err);
    }
  }

  public static async getAuditLogs(req: Request, res: Response, next: NextFunction) {
    try {
      const limit = req.query.limit ? parseInt(req.query.limit as string, 10) : 50;
      const offset = req.query.offset ? parseInt(req.query.offset as string, 10) : 0;
      const action = req.query.action as string | undefined;

      const result = await AuditService.getAdminAuditLogs({ limit, offset, action });

      res.status(200).json({
        success: true,
        data: result,
      });
    } catch (err) {
      next(err);
    }
  }

  public static async getStats(_req: Request, res: Response, next: NextFunction) {
    try {
      const stats = await UserService.getAdminStats();

      res.status(200).json({
        success: true,
        data: stats,
      });
    } catch (err) {
      next(err);
    }
  }

  public static async listOrganizations(_req: Request, res: Response, next: NextFunction) {
    try {
      let organizations;
      try {
        const rows = await prisma.organization.findMany({
          orderBy: { createdAt: 'desc' },
          include: {
            _count: {
              select: {
                memberships: true,
                oauthClients: true,
              },
            },
          },
        });
        organizations = rows.map((org) => ({
          id: org.id,
          name: org.name,
          slug: org.slug,
          logoUrl: org.logoUrl,
          primaryColor: org.primaryColor,
          loginTitle: org.loginTitle,
          requireMfa: org.requireMfa,
          isActive: org.isActive,
          createdAt: org.createdAt,
          memberCount: org._count.memberships,
          clientCount: org._count.oauthClients,
        }));
      } catch {
        const fallback = await ResilientStore.organizations.listAll();
        organizations = fallback.map((org) => ({
          ...org,
          memberCount: 0,
          clientCount: 0,
        }));
      }

      res.status(200).json({
        success: true,
        data: { organizations },
      });
    } catch (err) {
      next(err);
    }
  }

  public static async updateOrganizationStatus(req: Request, res: Response, next: NextFunction) {
    try {
      const current = await ResilientStore.organizations.findById(req.params.id);
      if (!current) {
        throw new NotFoundError('Organization not found.', 'TENANT_NOT_FOUND');
      }
      const nextActive = Boolean(req.body.isActive);
      const updated = await ResilientStore.organizations.upsert({
        ...current,
        isActive: nextActive,
        updatedAt: new Date(),
      });

      await AuditService.logEvent({
        actorUserId: req.user!.id,
        action: nextActive ? 'ADMIN_ORGANIZATION_ENABLED' : 'ADMIN_ORGANIZATION_DISABLED',
        resourceType: 'ORGANIZATION',
        resourceId: current.id,
        status: 'SUCCESS',
        ipAddress: getClientIp(req),
        userAgent: getUserAgent(req),
      });

      res.status(200).json({
        success: true,
        data: { organization: updated },
      });
    } catch (err) {
      next(err);
    }
  }
}
