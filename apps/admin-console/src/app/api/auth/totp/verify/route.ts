import { NextRequest } from 'next/server';
import { proxyAuthWithSession } from '../../../../../lib/adminAuthProxy';

export async function POST(request: NextRequest) {
  return proxyAuthWithSession(request, '/auth/totp/verify', 'Authenticated successfully via TOTP.');
}
