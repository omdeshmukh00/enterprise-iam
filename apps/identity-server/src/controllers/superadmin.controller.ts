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

      if (result.requiresTotp) {
        return res.status(200).json({
          success: true,
          data: {
            requiresTotp: true,
            mfaToken: result.mfaToken,
            superAdmin: result.superAdmin,
            message: 'Enter your authenticator code to finish Superadmin sign-in.',
          },
        });
      }

      SuperAdminService.setSessionCookie(res, result.rawToken);

      res.status(200).json({
        success: true,
        data: {
          requiresTotp: false,
          superAdmin: result.superAdmin,
          message: 'Signed in to Superadmin Portal.',
        },
      });
    } catch (err) {
      next(err);
    }
  }

  public static async sendOtp(req: Request, res: Response, next: NextFunction) {
    try {
      const { email } = req.body as { email: string };
      const result = await SuperAdminService.sendLoginOtp(
        email,
        getClientIp(req),
        getUserAgent(req)
      );
      res.status(200).json({ success: true, data: result });
    } catch (err) {
      next(err);
    }
  }

  public static async verifyOtp(req: Request, res: Response, next: NextFunction) {
    try {
      const { email, code } = req.body as { email: string; code: string };
      const result = await SuperAdminService.verifyLoginOtp(
        email,
        code,
        getClientIp(req),
        getUserAgent(req)
      );

      if (result.requiresTotp) {
        return res.status(200).json({
          success: true,
          data: {
            requiresTotp: true,
            mfaToken: result.mfaToken,
            superAdmin: result.superAdmin,
            message: 'Enter your authenticator code to finish sign-in.',
          },
        });
      }

      SuperAdminService.setSessionCookie(res, result.rawToken);
      res.status(200).json({
        success: true,
        data: {
          requiresTotp: false,
          superAdmin: result.superAdmin,
          message: 'Signed in via Superadmin Email OTP.',
        },
      });
    } catch (err) {
      next(err);
    }
  }

  public static async verifyTotp(req: Request, res: Response, next: NextFunction) {
    try {
      const { email, code } = req.body as { email: string; code: string };
      const result = await SuperAdminService.verifyTotpLogin(
        email,
        code,
        getClientIp(req),
        getUserAgent(req)
      );
      SuperAdminService.setSessionCookie(res, result.rawToken);
      res.status(200).json({
        success: true,
        data: {
          superAdmin: result.superAdmin,
          message: 'Signed in via Authenticator app.',
        },
      });
    } catch (err) {
      next(err);
    }
  }

  public static async verifyTotpChallenge(req: Request, res: Response, next: NextFunction) {
    try {
      const { mfaToken, code } = req.body as { mfaToken: string; code: string };
      const result = await SuperAdminService.completeTotpChallenge(
        mfaToken,
        code,
        getClientIp(req),
        getUserAgent(req)
      );
      SuperAdminService.setSessionCookie(res, result.rawToken);
      res.status(200).json({
        success: true,
        data: {
          superAdmin: result.superAdmin,
          message: 'MFA verification complete.',
        },
      });
    } catch (err) {
      next(err);
    }
  }

  public static async beginTotpSetup(req: Request, res: Response, next: NextFunction) {
    try {
      const data = await SuperAdminService.beginTotpSetup(
        req.superAdmin!.id,
        getClientIp(req),
        getUserAgent(req)
      );
      res.status(200).json({ success: true, data });
    } catch (err) {
      next(err);
    }
  }

  public static async confirmTotpSetup(req: Request, res: Response, next: NextFunction) {
    try {
      const { code } = req.body as { code: string };
      const data = await SuperAdminService.confirmTotpSetup(
        req.superAdmin!.id,
        code,
        getClientIp(req),
        getUserAgent(req)
      );
      res.status(200).json({ success: true, data });
    } catch (err) {
      next(err);
    }
  }

  public static async disableTotp(req: Request, res: Response, next: NextFunction) {
    try {
      const superAdmin = await SuperAdminService.disableTotp(
        req.superAdmin!.id,
        req.body as { password?: string; code?: string },
        getClientIp(req),
        getUserAgent(req)
      );
      res.status(200).json({ success: true, data: { superAdmin } });
    } catch (err) {
      next(err);
    }
  }

  public static async forgotPassword(req: Request, res: Response, next: NextFunction) {
    try {
      const { email } = req.body as { email: string };
      const result = await SuperAdminService.requestPasswordReset(
        email,
        getClientIp(req),
        getUserAgent(req)
      );
      res.status(200).json({ success: true, data: result });
    } catch (err) {
      next(err);
    }
  }

  public static async resetPassword(req: Request, res: Response, next: NextFunction) {
    try {
      const { token, newPassword } = req.body as { token: string; newPassword: string };
      const result = await SuperAdminService.resetPassword(
        token,
        newPassword,
        getClientIp(req),
        getUserAgent(req)
      );
      res.status(200).json({ success: true, data: result });
    } catch (err) {
      next(err);
    }
  }

  public static async sendOwnEmailOtp(req: Request, res: Response, next: NextFunction) {
    try {
      const { newEmail, currentPassword } = req.body as {
        newEmail: string;
        currentPassword: string;
      };
      const result = await SuperAdminService.sendOwnEmailChangeOtp(
        req.superAdmin!.id,
        newEmail,
        currentPassword,
        getClientIp(req),
        getUserAgent(req)
      );
      res.status(200).json({ success: true, data: result });
    } catch (err) {
      next(err);
    }
  }

  public static async changeOwnEmail(req: Request, res: Response, next: NextFunction) {
    try {
      const { newEmail, currentPassword, otpCode } = req.body as {
        newEmail: string;
        currentPassword: string;
        otpCode: string;
      };
      const superAdmin = await SuperAdminService.changeOwnEmail(
        req.superAdmin!.id,
        newEmail,
        currentPassword,
        otpCode,
        getClientIp(req),
        getUserAgent(req)
      );
      res.status(200).json({ success: true, data: { superAdmin } });
    } catch (err) {
      next(err);
    }
  }

  public static async sendOwnPasswordOtp(req: Request, res: Response, next: NextFunction) {
    try {
      const { currentPassword } = req.body as { currentPassword: string };
      const result = await SuperAdminService.sendOwnPasswordChangeOtp(
        req.superAdmin!.id,
        currentPassword,
        getClientIp(req),
        getUserAgent(req)
      );
      res.status(200).json({ success: true, data: result });
    } catch (err) {
      next(err);
    }
  }

  public static async changeOwnPassword(req: Request, res: Response, next: NextFunction) {
    try {
      const { currentPassword, newPassword, otpCode } = req.body as {
        currentPassword: string;
        newPassword: string;
        otpCode: string;
      };
      const result = await SuperAdminService.changeOwnPassword(
        req.superAdmin!.id,
        currentPassword,
        newPassword,
        otpCode,
        req.superAdminSession?.id,
        getClientIp(req),
        getUserAgent(req)
      );
      res.status(200).json({ success: true, data: result });
    } catch (err) {
      next(err);
    }
  }

  public static async updateEmail(req: Request, res: Response, next: NextFunction) {
    try {
      const { email } = req.body as { email: string };
      const superAdmin = await SuperAdminService.updateEmailBySuperAdmin(
        req.superAdmin!,
        req.params.id,
        email,
        getClientIp(req),
        getUserAgent(req)
      );
      res.status(200).json({ success: true, data: { superAdmin } });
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
