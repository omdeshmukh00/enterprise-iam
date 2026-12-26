import { NextRequest, NextResponse } from 'next/server';
import { DEMO_CLIENTS } from '@/lib/clients';
import { clearDemoSessionCookie } from '@/lib/demoSessions';

export const dynamic = 'force-dynamic';

export async function POST(req: NextRequest) {
  let clientId: string | undefined;
  try {
    const body = (await req.json()) as { clientId?: string };
    clientId = body.clientId;
  } catch {
    // Optional body
  }

  const res = NextResponse.json({ success: true });
  if (clientId) {
    clearDemoSessionCookie(res, clientId);
  } else {
    for (const client of DEMO_CLIENTS) {
      clearDemoSessionCookie(res, client.clientId);
    }
  }
  return res;
}
