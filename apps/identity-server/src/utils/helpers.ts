import { Request } from 'express';
import { User } from '@prisma/client';

export function getClientIp(req: Request): string {
  const forwarded = req.headers['x-forwarded-for'];
  if (typeof forwarded === 'string') {
    return forwarded.split(',')[0].trim();
  }
  return req.socket.remoteAddress || req.ip || 'unknown';
}

export function getUserAgent(req: Request): string {
  return req.headers['user-agent'] || 'unknown';
}

export function parseUserAgentMetadata(uaString: string | null | undefined): {
  deviceName: string;
  browser: string;
  os: string;
} {
  const ua = (uaString || '').trim();
  if (!ua || ua === 'unknown') {
    return { deviceName: 'API / Headless Client', browser: 'Unknown', os: 'Unknown' };
  }

  let browser = 'Browser';
  if (ua.includes('Edg/')) browser = 'Microsoft Edge';
  else if (ua.includes('Chrome/') && !ua.includes('Edg/')) browser = 'Google Chrome';
  else if (ua.includes('Firefox/')) browser = 'Mozilla Firefox';
  else if (ua.includes('Safari/') && !ua.includes('Chrome/')) browser = 'Apple Safari';
  else if (ua.includes('curl/') || ua.includes('node')) browser = 'HTTP Client';

  let os = 'Unknown OS';
  if (ua.includes('Windows')) os = 'Windows';
  else if (ua.includes('Mac OS X') || ua.includes('Macintosh')) os = 'macOS';
  else if (ua.includes('Android')) os = 'Android';
  else if (ua.includes('iPhone') || ua.includes('iPad')) os = 'iOS';
  else if (ua.includes('Linux')) os = 'Linux';

  const isMobile = /Mobile|Android|iPhone|iPad/i.test(ua);
  const deviceName = `${browser} on ${os}${isMobile ? ' (Mobile)' : ''}`;

  return { deviceName, browser, os };
}

export interface SafeUser {
  id: string;
  email: string;
  username: string | null;
  hasGoogleAccount: boolean;
  avatarUrl: string | null;
  firstName: string;
  lastName: string;
  role: string;
  status: string;
  emailVerified: boolean;
  emailVerifiedAt: Date | null;
  totpEnabled: boolean;
  totpVerifiedAt: Date | null;
  lastLoginAt: Date | null;
  createdAt: Date;
  updatedAt: Date;
}

export function toSafeUser(user: User): SafeUser {
  return {
    id: user.id,
    email: user.email,
    username: user.username ?? null,
    hasGoogleAccount: Boolean(user.googleId),
    avatarUrl: user.avatarUrl ?? null,
    firstName: user.firstName,
    lastName: user.lastName,
    role: user.role,
    status: user.status,
    emailVerified: user.emailVerified,
    emailVerifiedAt: user.emailVerifiedAt,
    totpEnabled: user.totpEnabled,
    totpVerifiedAt: user.totpVerifiedAt,
    lastLoginAt: user.lastLoginAt,
    createdAt: user.createdAt,
    updatedAt: user.updatedAt,
  };
}
