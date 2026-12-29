import { Request, Response, NextFunction } from 'express';
import { SuperAdminRole, UserStatus } from '@prisma/client';
import { SuperAdminService, toSafeSuperAdmin } from '../services/superadmin.service.js';
import { getClientIp, getUserAgent } from '../utils/helpers.js';

export class SuperAdminController {
  public static async login(req: Request, res: Response, next: NextFunction) {
    try {
      const { email, password } = req.body as { email: string; password: string };
      const result = await SuperAdminService.login(
        email,
        password,
        getClientIp(req),
        getUserAgent(req)
      );

      SuperAdminService.setSessionCookie(res, result.rawToken);

      res.status(200).json({
        success: true,
        data: {
          superAdmin: result.superAdmin,
          message: 'Signed in to Superadmin Portal.',
        },
      });
    } catch (err) {
      next(err);
    }
  }

  public static async logout(req: Request, res: Response, next: NextFunction) {
    try {
      await SuperAdminService.logout(
        req.rawSuperAdminSessionToken,
        req.superAdmin!.id,
        getClientIp(req),
        getUserAgent(req)
      );
      SuperAdminService.clearSessionCookie(res);

      res.status(200).json({
        success: true,
        data: { message: 'Signed out from Superadmin Portal.' },
      });
    } catch (err) {
      next(err);
    }
  }

  public static async getMe(req: Request, res: Response) {
    res.status(200).json({
      success: true,
      data: {
        superAdmin: toSafeSuperAdmin(req.superAdmin!),
        permissions: SuperAdminService.getPermissions(req.superAdmin!.role),
      },
    });
  }

  public static async listDirectory(_req: Request, res: Response, next: NextFunction) {
    try {
      const superAdmins = await SuperAdminService.listDirectory();
      res.status(200).json({ success: true, data: { superAdmins } });
    } catch (err) {
      next(err);
    }
  }

  public static async createAccount(req: Request, res: Response, next: NextFunction) {
    try {
      const superAdmin = await SuperAdminService.createAccount(
        req.superAdmin!,
        req.body as {
          email: string;
          firstName: string;
          lastName: string;
          password: string;
          role: SuperAdminRole;
        },
        getClientIp(req),
        getUserAgent(req)
      );

      res.status(201).json({
        success: true,
        data: {
          superAdmin,
          message: `Added ${superAdmin.email} as ${superAdmin.role} in superadmin_users.`,
        },
      });
    } catch (err) {
      next(err);
    }
  }

  public static async updateRole(req: Request, res: Response, next: NextFunction) {
    try {
      const { role } = req.body as { role: SuperAdminRole };
      const superAdmin = await SuperAdminService.updateRole(
        req.superAdmin!,
        req.params.id,
        role,
        getClientIp(req),
        getUserAgent(req)
      );
      res.status(200).json({ success: true, data: { superAdmin } });
    } catch (err) {
      next(err);
    }
  }

  public static async updateStatus(req: Request, res: Response, next: NextFunction) {
    try {
      const { status } = req.body as { status: UserStatus };
      const superAdmin = await SuperAdminService.updateStatus(
        req.superAdmin!,
        req.params.id,
        status,
        getClientIp(req),
        getUserAgent(req)
      );
      res.status(200).json({ success: true, data: { superAdmin } });
    } catch (err) {
      next(err);
    }
  }

  public static async revokeSessions(req: Request, res: Response, next: NextFunction) {
    try {
      const result = await SuperAdminService.revokeSessions(
        req.superAdmin!,
        req.params.id,
        getClientIp(req),
        getUserAgent(req)
      );
      res.status(200).json({ success: true, data: result });
    } catch (err) {
      next(err);
    }
  }

  public static async deleteAccount(req: Request, res: Response, next: NextFunction) {
    try {
      await SuperAdminService.deleteAccount(
        req.superAdmin!,
        req.params.id,
        getClientIp(req),
        getUserAgent(req)
      );
      res.status(200).json({ success: true, data: { deleted: true } });
    } catch (err) {
      next(err);
    }
  }
}
