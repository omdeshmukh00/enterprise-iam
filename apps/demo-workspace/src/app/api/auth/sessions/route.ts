import { NextResponse } from 'next/server';
import { readAllDemoSessions } from '@/lib/demoSessions';

export const dynamic = 'force-dynamic';

export async function GET() {
  return NextResponse.json({
    sessions: readAllDemoSessions(),
  });
}
