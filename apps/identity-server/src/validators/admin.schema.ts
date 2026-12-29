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

const strongPassword = z
  .string()
  .min(8, 'Password must be at least 8 characters long')
  .regex(/[A-Z]/, 'Password must contain at least one uppercase letter')
  .regex(/[a-z]/, 'Password must contain at least one lowercase letter')
  .regex(/[0-9]/, 'Password must contain at least one number')
  .regex(/[^A-Za-z0-9]/, 'Password must contain at least one symbol');

export const superAdminOtpSendSchema = z.object({
  email: z.string().trim().email('Valid superadmin email is required'),
});

export const superAdminOtpVerifySchema = z.object({
  email: z.string().trim().email('Valid superadmin email is required'),
  code: z.string().trim().regex(/^\d{6}$/, 'OTP code must be 6 digits'),
});

export const superAdminTotpVerifySchema = z.object({
  email: z.string().trim().email('Valid superadmin email is required'),
  code: z.string().trim().min(6, 'Authenticator or recovery code is required').max(16),
});

export const superAdminTotpChallengeSchema = z.object({
  mfaToken: z.string().min(10, 'MFA verification token is required'),
  code: z.string().trim().min(6, 'Authenticator or recovery code is required').max(16),
});

export const superAdminTotpConfirmSchema = z.object({
  code: z.string().trim().regex(/^\d{6}$/, 'Authenticator code must be 6 digits'),
});

export const superAdminTotpDisableSchema = z
  .object({
    password: z.string().optional(),
    code: z.string().trim().optional(),
  })
  .refine((d) => Boolean(d.password || d.code), {
    message: 'Current password or authenticator code is required to disable TOTP.',
  });

export const superAdminForgotPasswordSchema = z.object({
  email: z.string().trim().email('Valid email is required'),
});

export const superAdminResetPasswordSchema = z
  .object({
    token: z.string().min(10, 'Reset token is required'),
    newPassword: strongPassword,
    confirmPassword: z.string().min(1, 'Confirm password is required'),
  })
  .refine((d) => d.newPassword === d.confirmPassword, {
    message: 'Passwords do not match',
    path: ['confirmPassword'],
  });

export const sendOwnSuperAdminEmailOtpSchema = z.object({
  newEmail: z.string().trim().email('Valid new email address is required'),
  currentPassword: z.string().min(1, 'Current password is required'),
});

export const changeOwnSuperAdminEmailSchema = z.object({
  newEmail: z.string().trim().email('Valid new email address is required'),
  currentPassword: z.string().min(1, 'Current password is required'),
  otpCode: z.string().trim().regex(/^\d{6}$/, 'Verification OTP code must be 6 digits'),
});

export const sendOwnSuperAdminPasswordOtpSchema = z.object({
  currentPassword: z.string().min(1, 'Current password is required'),
});

export const changeOwnSuperAdminPasswordSchema = z
  .object({
    currentPassword: z.string().min(1, 'Current password is required'),
    newPassword: strongPassword,
    confirmPassword: z.string().min(1, 'Confirm password is required'),
    otpCode: z.string().trim().regex(/^\d{6}$/, 'Verification OTP code must be 6 digits'),
  })
  .refine((d) => d.newPassword === d.confirmPassword, {
    message: 'Passwords do not match',
    path: ['confirmPassword'],
  });

export const updateSuperAdminEmailSchema = z.object({
  email: z.string().trim().email('Valid email address is required'),
});
