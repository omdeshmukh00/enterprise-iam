import {
  User,
  Session,
  Organization,
  Membership,
  SuperAdminUser,
  SuperAdminSession,
  AppServiceUser,
  AppServiceSession,
} from '@prisma/client';

declare global {
  namespace Express {
    interface Request {
      user?: User;
      session?: Session;
      rawSessionToken?: string;
      appUser?: AppServiceUser;
      appUserSession?: AppServiceSession;
      rawAppSessionToken?: string;
      superAdmin?: SuperAdminUser;
      superAdminSession?: SuperAdminSession;
      rawSuperAdminSessionToken?: string;
      organization?: Organization;
      membership?: Membership;
      tenantPermissions?: string[];
    }
  }
}
