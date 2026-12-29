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

export const superAdminLoginSchema = z.object({
  email: z.string().trim().email('Valid superadmin email is required'),
  password: z.string().min(1, 'Password is required'),
});

export const createSuperAdminSchema = z.object({
  email: z.string().trim().email('Valid email is required'),
  firstName: z.string().trim().min(1, 'First name is required').max(60),
  lastName: z.string().trim().min(1, 'Last name is required').max(60),
  password: z
    .string()
    .min(8, 'Password must be at least 8 characters long')
    .regex(/[A-Z]/, 'Password must contain at least one uppercase letter')
    .regex(/[a-z]/, 'Password must contain at least one lowercase letter')
    .regex(/[0-9]/, 'Password must contain at least one number')
    .regex(/[^A-Za-z0-9]/, 'Password must contain at least one symbol'),
  role: z.enum(['VIEWER', 'MANAGER', 'SUPERADMIN'], {
    errorMap: () => ({ message: "Role must be 'VIEWER', 'MANAGER', or 'SUPERADMIN'" }),
  }),
});

export const updateSuperAdminRoleSchema = z.object({
  role: z.enum(['VIEWER', 'MANAGER', 'SUPERADMIN'], {
    errorMap: () => ({ message: "Role must be 'VIEWER', 'MANAGER', or 'SUPERADMIN'" }),
  }),
});

export const updateSuperAdminStatusSchema = z.object({
  status: z.enum(['ACTIVE', 'SUSPENDED'], {
    errorMap: () => ({ message: "Status must be 'ACTIVE' or 'SUSPENDED'" }),
  }),
});
