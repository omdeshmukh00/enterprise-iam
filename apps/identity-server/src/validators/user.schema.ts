import { z } from 'zod';
import { passwordSchema } from './auth.schema.js';

export const updateProfileSchema = z.object({
  firstName: z.string().trim().min(1, 'First name cannot be empty').max(50, 'First name is too long').optional(),
  lastName: z.string().trim().min(1, 'Last name cannot be empty').max(50, 'Last name is too long').optional(),
  username: z
    .string()
    .trim()
    .toLowerCase()
    .regex(/^[a-z0-9_.-]{3,32}$/, 'Username must be 3-32 characters (letters, numbers, _, ., -)')
    .nullable()
    .optional(),
});

export const otpCodeSchema = z
  .string()
  .trim()
  .regex(/^\d{6}$/, 'Verification OTP code must be 6 digits');

export const sendUserEmailOtpSchema = z.object({
  newEmail: z.string().trim().email('Valid new email address is required'),
  currentPassword: z.string().min(1, 'Current password is required'),
});

export const changeUserEmailSchema = z.object({
  newEmail: z.string().trim().email('Valid new email address is required'),
  currentPassword: z.string().min(1, 'Current password is required'),
  otpCode: otpCodeSchema,
});

export const sendUserPasswordOtpSchema = z.object({
  currentPassword: z.string().min(1, 'Current password is required'),
});

export const changePasswordSchema = z
  .object({
    currentPassword: z.string().min(1, 'Current password is required'),
    newPassword: passwordSchema,
    confirmPassword: z.string(),
    otpCode: otpCodeSchema,
  })
  .refine((data) => data.newPassword === data.confirmPassword, {
    message: 'New passwords do not match',
    path: ['confirmPassword'],
  });
