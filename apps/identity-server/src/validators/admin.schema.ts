import { z } from 'zod';

export const adminUpdateStatusSchema = z.object({
  status: z.enum(['ACTIVE', 'SUSPENDED'], {
    errorMap: () => ({ message: "Status must be either 'ACTIVE' or 'SUSPENDED'" }),
  }),
});

export const adminUpdateRoleSchema = z.object({
  role: z.enum(['USER', 'ADMIN'], {
    errorMap: () => ({ message: "Role must be either 'USER' or 'ADMIN'" }),
  }),
});
