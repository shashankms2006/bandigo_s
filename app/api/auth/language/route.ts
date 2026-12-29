import { NextRequest, NextResponse } from 'next/server';
import { getAdminDb } from '@/lib/firebase-admin';
import {
  attachLangCookie,
  attachSessionCookie,
  SESSION_COOKIE_NAME,
  signSessionToken,
  verifySessionToken,
} from '@/lib/cookies';
import { updateLanguageSchema } from '@/lib/validation';

export const runtime = 'nodejs';

export async function PATCH(request: NextRequest) {
  try {
    const raw = await request.json().catch(() => null);
    const parsed = updateLanguageSchema.safeParse(raw);
    if (!parsed.success) {
      return NextResponse.json({ error: 'Invalid language selection.' }, { status: 400 });
    }

    const { preferredLanguage } = parsed.data;
    const sessionToken = request.cookies.get(SESSION_COOKIE_NAME)?.value;
    const session = sessionToken ? await verifySessionToken(sessionToken) : null;

    const response = NextResponse.json({ ok: true, preferredLanguage });
    attachLangCookie(response, preferredLanguage);

    if (session) {
      const db = getAdminDb();
      await db.collection('users').doc(session.userId).update({
        preferredLanguage,
      });

      const refreshedToken = await signSessionToken({
        ...session,
        preferredLanguage,
      });
      attachSessionCookie(response, refreshedToken, {
        role: session.role,
        rememberMe: session.rememberMe,
      });
    }

    return response;
  } catch (error) {
    console.error('language PATCH error:', {
      message: error instanceof Error ? error.message : 'Unknown error',
    });
    return NextResponse.json({ error: 'Failed to save language preference.' }, { status: 500 });
  }
}
