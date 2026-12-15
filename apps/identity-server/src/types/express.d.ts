import { User, Session, Organization, Membership } from '@prisma/client';

declare global {
  namespace Express {
    interface Request {
      user?: User;
      session?: Session;
      rawSessionToken?: string;
      organization?: Organization;
      membership?: Membership;
      tenantPermissions?: string[];
    }
  }
}
