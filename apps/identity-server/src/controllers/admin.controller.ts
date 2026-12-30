import { Request, Response, NextFunction } from 'express';
import { ResilientStore } from '../db/resilientStore.js';
import { UserService } from '../services/user.service.js';
import { toSafeAppUser } from '../services/appAuth.service.js';
import { AuditService } from '../services/audit.service.js';
import { NotFoundError } from '../utils/errors.js';
import { getClientIp, getUserAgent, parseUserAgentMetadata } from '../utils/helpers.js';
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
        req.superAdmin!.id,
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
        req.superAdmin!.id,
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
        req.superAdmin!.id,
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
      const [userStats, appUsers, orgs, apps, clients, activeSessions] = await Promise.all([
        UserService.getAdminStats(),
        ResilientStore.appServiceUsers.listAll({ limit: 500 }),
        ResilientStore.organizations.listAll(),
        ResilientStore.applications.listAll(),
        ResilientStore.oauthClients.listAll(),
        ResilientStore.sessions.listAllActive(100),
      ]);

      res.status(200).json({
        success: true,
        data: {
          ...userStats,
          totalAppServiceUsers: appUsers.length,
          totalOrganizations: orgs.length,
          totalApplications: apps.length,
          totalClients: clients.length,
          activeSessionsCount: activeSessions.length,
        },
      });
    } catch (err) {
      next(err);
    }
  }

  public static async listAppUsers(req: Request, res: Response, next: NextFunction) {
    try {
      const search = typeof req.query.search === 'string' ? req.query.search : undefined;
      const applicationId = typeof req.query.applicationId === 'string' ? req.query.applicationId : undefined;
      const [appUsers, apps, orgs] = await Promise.all([
        ResilientStore.appServiceUsers.listAll({ search, applicationId, limit: 200 }),
        ResilientStore.applications.listAll(),
        ResilientStore.organizations.listAll(),
      ]);

      const appMap = new Map(apps.map((a) => [a.id, a]));
      const orgMap = new Map(orgs.map((o) => [o.id, o]));

      res.status(200).json({
        success: true,
        data: {
          appUsers: appUsers.map((u) => {
            const app = appMap.get(u.applicationId);
            const org = u.organizationId ? orgMap.get(u.organizationId) : undefined;
            return {
              ...toSafeAppUser(u),
              applicationName: app?.name ?? null,
              applicationSlug: app?.slug ?? null,
              organizationName: org?.name ?? null,
            };
          }),
        },
      });
    } catch (err) {
      next(err);
    }
  }

  public static async updateAppUserStatus(req: Request, res: Response, next: NextFunction) {
    try {
      const existing = await ResilientStore.appServiceUsers.findById(req.params.id);
      if (!existing) {
        throw new NotFoundError('AppServices user not found.', 'APP_USER_NOT_FOUND');
      }
      const nextStatus: UserStatus = req.body.status === 'SUSPENDED' ? 'SUSPENDED' : 'ACTIVE';
      const updated = await ResilientStore.appServiceUsers.update(existing.id, { status: nextStatus });

      if (nextStatus === 'SUSPENDED') {
        await Promise.all([
          ResilientStore.appServiceSessions.revokeAllForUser(existing.id),
          ResilientStore.applicationSessions.revokeAllForActor({ appUserId: existing.id }),
          ResilientStore.oauthRefreshTokens.revokeForActorAndClient({ appUserId: existing.id }),
        ]);
      }

      await AuditService.logEvent({
        actorSuperAdminId: req.superAdmin!.id,
        action: nextStatus === 'SUSPENDED' ? 'ADMIN_APP_USER_SUSPENDED' : 'ADMIN_APP_USER_RESTORED',
        resourceType: 'APP_SERVICE_USER',
        resourceId: existing.id,
        status: 'SUCCESS',
        ipAddress: getClientIp(req),
        userAgent: getUserAgent(req),
        metadata: { email: existing.email, applicationId: existing.applicationId },
      });

      res.status(200).json({
        success: true,
        data: { appUser: toSafeAppUser(updated) },
      });
    } catch (err) {
      next(err);
    }
  }

  public static async revokeAppUserSessions(req: Request, res: Response, next: NextFunction) {
    try {
      const existing = await ResilientStore.appServiceUsers.findById(req.params.id);
      if (!existing) {
        throw new NotFoundError('AppServices user not found.', 'APP_USER_NOT_FOUND');
      }

      const [centralCount, appSessCount] = await Promise.all([
        ResilientStore.appServiceSessions.revokeAllForUser(existing.id),
        ResilientStore.applicationSessions.revokeAllForActor({ appUserId: existing.id }),
        ResilientStore.oauthRefreshTokens.revokeForActorAndClient({ appUserId: existing.id }),
      ]);

      await AuditService.logEvent({
        actorSuperAdminId: req.superAdmin!.id,
        action: 'ADMIN_APP_USER_SESSIONS_REVOKED',
        resourceType: 'APP_SERVICE_USER',
        resourceId: existing.id,
        status: 'SUCCESS',
        ipAddress: getClientIp(req),
        userAgent: getUserAgent(req),
      });

      res.status(200).json({
        success: true,
        data: { revokedCount: centralCount + appSessCount },
      });
    } catch (err) {
      next(err);
    }
  }

  public static async deleteAppUser(req: Request, res: Response, next: NextFunction) {
    try {
      const existing = await ResilientStore.appServiceUsers.findById(req.params.id);
      if (!existing) {
        throw new NotFoundError('AppServices user not found.', 'APP_USER_NOT_FOUND');
      }

      await Promise.all([
        ResilientStore.appServiceSessions.revokeAllForUser(existing.id),
        ResilientStore.applicationSessions.revokeAllForActor({ appUserId: existing.id }),
        ResilientStore.oauthRefreshTokens.revokeForActorAndClient({ appUserId: existing.id }),
      ]);
      await ResilientStore.appServiceUsers.delete(existing.id);

      await AuditService.logEvent({
        actorSuperAdminId: req.superAdmin!.id,
        action: 'ADMIN_APP_USER_DELETED',
        resourceType: 'APP_SERVICE_USER',
        resourceId: existing.id,
        status: 'SUCCESS',
        ipAddress: getClientIp(req),
        userAgent: getUserAgent(req),
        metadata: { email: existing.email, applicationId: existing.applicationId },
      });

      res.status(200).json({ success: true, data: { deleted: true } });
    } catch (err) {
      next(err);
    }
  }

  public static async listOrganizations(_req: Request, res: Response, next: NextFunction) {
    try {
      const [orgs, clients] = await Promise.all([
        ResilientStore.organizations.listAll(),
        ResilientStore.oauthClients.listAll(),
      ]);

      const organizations = await Promise.all(
        orgs.map(async (org) => {
          const members = await ResilientStore.memberships.listByOrganization(org.id);
          return {
            id: org.id,
            applicationId: org.applicationId,
            name: org.name,
            slug: org.slug,
            logoUrl: org.logoUrl,
            primaryColor: org.primaryColor,
            loginTitle: org.loginTitle,
            requireMfa: org.requireMfa,
            isActive: org.isActive,
            createdAt: org.createdAt,
            memberCount: members.length,
            clientCount: clients.filter((c) => c.organizationId === org.id).length,
          };
        })
      );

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
        version: (current.version ?? 1) + 1,
        updatedAt: new Date(),
      });

      await AuditService.logEvent({
        actorSuperAdminId: req.superAdmin!.id,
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

  public static async listApplications(_req: Request, res: Response, next: NextFunction) {
    try {
      const [apps, clients] = await Promise.all([
        ResilientStore.applications.listAll(),
        ResilientStore.oauthClients.listAll(),
      ]);

      const applications = apps.map((app) => ({
        id: app.id,
        name: app.name,
        slug: app.slug,
        applicationType: app.applicationType,
        ownerUserId: app.ownerUserId,
        isActive: app.isActive,
        clientCount: clients.filter((c) => c.applicationId === app.id).length,
        createdAt: app.createdAt,
        updatedAt: app.updatedAt,
      }));

      res.status(200).json({ success: true, data: { applications } });
    } catch (err) {
      next(err);
    }
  }

  public static async listSessions(_req: Request, res: Response, next: NextFunction) {
    try {
      const sessions = await ResilientStore.sessions.listAllActive(50);
      const mapped = sessions.map((s) => {
        const parsed = parseUserAgentMetadata(s.userAgent);
        return {
          id: s.id,
          userId: s.userId,
          userEmail: s.user?.email || null,
          deviceName: parsed.deviceName,
          browser: parsed.browser,
          os: parsed.os,
          ipAddress: s.ipAddress,
          lastActiveAt: s.lastActiveAt,
          expiresAt: s.expiresAt,
          createdAt: s.createdAt,
        };
      });

      res.status(200).json({ success: true, data: { sessions: mapped } });
    } catch (err) {
      next(err);
    }
  }

  public static async triggerDatabaseSync(_req: Request, res: Response, next: NextFunction) {
    try {
      const result = await ResilientStore.sync.replayPending();
      res.status(200).json({ success: true, data: result });
    } catch (err) {
      next(err);
    }
  }
}
