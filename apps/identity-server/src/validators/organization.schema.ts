import { z } from 'zod';

export const createOrganizationSchema = z.object({
  name: z.string().trim().min(2, 'Organization name must be at least 2 characters').max(80),
  slug: z
    .string()
    .trim()
    .toLowerCase()
    .regex(/^[a-z0-9]+(?:-[a-z0-9]+)*$/, 'Slug must contain lowercase letters, numbers, and hyphens only')
    .min(2)
    .max(50)
    .optional(),
  logoUrl: z.string().url('Invalid logo URL').optional().nullable(),
  primaryColor: z
    .string()
    .regex(/^#[0-9A-Fa-f]{6}$/, 'Primary color must be a 6-digit hex code')
    .optional(),
  loginTitle: z.string().trim().max(100).optional().nullable(),
  requireMfa: z.boolean().optional(),
});

export const updateOrganizationBrandingSchema = z.object({
  name: z.string().trim().min(2).max(80).optional(),
  logoUrl: z.string().url('Invalid logo URL').optional().nullable(),
  primaryColor: z
    .string()
    .regex(/^#[0-9A-Fa-f]{6}$/, 'Primary color must be a 6-digit hex code')
    .optional(),
  loginTitle: z.string().trim().max(100).optional().nullable(),
  requireMfa: z.boolean().optional(),
});

export const addOrganizationMemberSchema = z.object({
  email: z.string().trim().email('Invalid email address').toLowerCase(),
  role: z.enum(['OWNER', 'ADMIN', 'MEMBER', 'VIEWER']).default('MEMBER'),
  department: z.string().trim().max(60).optional().nullable(),
  allowedServices: z.array(z.string().trim().min(1).max(40)).optional().default([]),
});

export const updateOrganizationMemberRoleSchema = z.object({
  role: z.enum(['OWNER', 'ADMIN', 'MEMBER', 'VIEWER']),
  department: z.string().trim().max(60).optional().nullable(),
  allowedServices: z.array(z.string().trim().min(1).max(40)).optional(),
});
