import {
  User,
  Session,
  Organization,
  Membership,
  SuperAdminUser,
  SuperAdminSession,
} from '@prisma/client';

declare global {
  namespace Express {
    interface Request {
      user?: User;
      session?: Session;
      rawSessionToken?: string;
      superAdmin?: SuperAdminUser;
      superAdminSession?: SuperAdminSession;
      rawSuperAdminSessionToken?: string;
      organization?: Organization;
      membership?: Membership;
      tenantPermissions?: string[];
    }
  }
}
