import { Request, Response, NextFunction } from 'express';
import { OrganizationService } from '../services/organization.service.js';
import { getClientIp, getUserAgent } from '../utils/helpers.js';

export class OrganizationController {
  public static async create(req: Request, res: Response, next: NextFunction) {
    try {
      const org = await OrganizationService.createOrganization(
        req.user!.id,
        req.body,
        getClientIp(req),
        getUserAgent(req)
      );

      res.status(201).json({
        success: true,
        data: { organization: org },
      });
    } catch (err) {
      next(err);
    }
  }

  public static async listMine(req: Request, res: Response, next: NextFunction) {
    try {
      const organizations = await OrganizationService.listUserOrganizations(req.user!.id);

      res.status(200).json({
        success: true,
        data: { organizations },
      });
    } catch (err) {
      next(err);
    }
  }

  public static async getDetails(req: Request, res: Response, next: NextFunction) {
    try {
      const organization = await OrganizationService.getOrganizationDetails(req.organization!.id);

      res.status(200).json({
        success: true,
        data: {
          organization,
          myRole: req.membership!.role,
          myPermissions: req.tenantPermissions ?? [],
        },
      });
    } catch (err) {
      next(err);
    }
  }

  public static async update(req: Request, res: Response, next: NextFunction) {
    try {
      const organization = await OrganizationService.updateOrganization(
        req.organization!.id,
        req.user!.id,
        req.body,
        getClientIp(req),
        getUserAgent(req)
      );

      res.status(200).json({
        success: true,
        data: { organization, message: 'Organization branding updated successfully.' },
      });
    } catch (err) {
      next(err);
    }
  }

  public static async addMember(req: Request, res: Response, next: NextFunction) {
    try {
      const member = await OrganizationService.addMember(
        req.organization!.id,
        req.user!.id,
        req.body.email,
        req.body.role,
        getClientIp(req),
        getUserAgent(req),
        {
          department: req.body.department,
          allowedServices: req.body.allowedServices,
        }
      );

      res.status(201).json({
        success: true,
        data: { member, message: 'Organization member added successfully.' },
      });
    } catch (err) {
      next(err);
    }
  }

  public static async updateMemberRole(req: Request, res: Response, next: NextFunction) {
    try {
      const membership = await OrganizationService.updateMemberRole(
        req.organization!.id,
        req.user!.id,
        req.params.memberUserId,
        req.body.role,
        getClientIp(req),
        getUserAgent(req),
        {
          department: req.body.department,
          allowedServices: req.body.allowedServices,
        }
      );

      res.status(200).json({
        success: true,
        data: { membership, message: 'Member updated successfully.' },
      });
    } catch (err) {
      next(err);
    }
  }

  public static async removeMember(req: Request, res: Response, next: NextFunction) {
    try {
      await OrganizationService.removeMember(
        req.organization!.id,
        req.user!.id,
        req.params.memberUserId,
        getClientIp(req),
        getUserAgent(req)
      );

      res.status(200).json({
        success: true,
        data: { message: 'Member removed from organization.' },
      });
    } catch (err) {
      next(err);
    }
  }
}
