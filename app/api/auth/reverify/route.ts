import { NextRequest, NextResponse } from 'next/server';
import { z } from 'zod';
import { getAdminDb } from '@/lib/firebase-admin';
import { hasRecentReverification, requireSession } from '@/lib/auth-server';
import { attachReverifyCookie, signReverifyToken } from '@/lib/cookies';
import { verifyOtpHmac } from '@/lib/otp';
import { verifyPassword } from '@/lib/password';

export const runtime = 'nodejs';

const reverifySchema = z.discriminatedUnion('method', [
  z.object({
    method: z.literal('password'),
    password: z.string().min(1).max(100),
  }),
  z.object({
    method: z.literal('otp'),
    code: z.string().trim().regex(/^\d{6}$/, 'Enter the 6-digit code.'),
  }),
]);

export async function GET(request: NextRequest) {
  const auth = await requireSession(request);
  if (auth.error) return auth.error;
  const verified = await hasRecentReverification(request, auth.session.userId);
  return NextResponse.json({ verified });
}

export async function POST(request: NextRequest) {
  try {
    const auth = await requireSession(request);
    if (auth.error) return auth.error;
    const { session } = auth;

    const raw = await request.json().catch(() => null);
    const parsed = reverifySchema.safeParse(raw);
    if (!parsed.success) {
      return NextResponse.json(
        { error: 'Verification failed. Please check your entry and try again.' },
        { status: 400 }
      );
    }

    const db = getAdminDb();
    const userDoc = await db.collection('users').doc(session.userId).get();
    if (!userDoc.exists || userDoc.data()?.status !== 'active') {
      return NextResponse.json({ error: 'Verification failed.' }, { status: 401 });
    }

    const userData = userDoc.data()!;

    if (parsed.data.method === 'password') {
      const hash = String(userData.passwordHash || '');
      const ok = hash ? await verifyPassword(parsed.data.password, hash) : false;
      if (!ok) {
        return NextResponse.json(
          { error: 'Verification failed. Password is incorrect.' },
          { status: 401 }
        );
      }
    } else {
      const phone = String(userData.phone || '');
      if (!phone) {
        return NextResponse.json({ error: 'Verification failed.' }, { status: 400 });
      }
      const otpRef = db.collection('otpRequests').doc(phone);
      const otpSnap = await otpRef.get();
      const now = Date.now();
      if (!otpSnap.exists) {
        return NextResponse.json(
          { error: 'Verification code expired. Request a new code.' },
          { status: 400 }
        );
      }
      const otpData = otpSnap.data()!;
      if (now > Number(otpData.expiresAt || 0) || Number(otpData.attempts || 0) >= 5) {
        await otpRef.delete().catch(() => {});
        return NextResponse.json(
          { error: 'Verification code expired. Request a new code.' },
          { status: 400 }
        );
      }
      const ok = verifyOtpHmac(parsed.data.code, phone, String(otpData.codeHash || ''));
      if (!ok) {
        await otpRef.update({ attempts: Number(otpData.attempts || 0) + 1 }).catch(() => {});
        return NextResponse.json(
          { error: 'Verification code is incorrect.' },
          { status: 401 }
        );
      }
      await otpRef.delete().catch(() => {});
    }

    const token = await signReverifyToken({
      userId: session.userId,
      method: parsed.data.method,
    });

    const response = NextResponse.json({ ok: true, method: parsed.data.method });
    attachReverifyCookie(response, token);
    return response;
  } catch (err) {
    console.error('[Reverify] Error:', err);
    return NextResponse.json({ error: 'Verification failed.' }, { status: 500 });
  }
}
