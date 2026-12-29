import { NextResponse } from 'next/server';
import { clearReverifyCookie, clearSessionCookie } from '@/lib/cookies';

export const runtime = 'nodejs';

export async function POST() {
  const response = NextResponse.json({ ok: true });
  clearSessionCookie(response);
  clearReverifyCookie(response);
  return response;
}
