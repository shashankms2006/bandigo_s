import { NextRequest, NextResponse } from 'next/server';
import { getAdminDb } from '@/lib/firebase-admin';
import {
  clearOtpVerifiedCookie,
  OTP_VERIFIED_COOKIE_NAME,
  verifyOtpVerifiedToken,
} from '@/lib/cookies';
import { hashPassword } from '@/lib/password';
import { resetPasswordSchema } from '@/lib/validation';

export const runtime = 'nodejs';

export async function POST(request: NextRequest) {
  try {
    const otpCookie = request.cookies.get(OTP_VERIFIED_COOKIE_NAME)?.value;
    const otpVerified = otpCookie ? await verifyOtpVerifiedToken(otpCookie) : null;

    if (!otpVerified || otpVerified.purpose !== 'reset') {
      return NextResponse.json(
        { error: 'Please verify your mobile number with OTP first.' },
        { status: 401 }
      );
    }

    const raw = await request.json().catch(() => null);
    const parsed = resetPasswordSchema.safeParse(raw);
    if (!parsed.success) {
      return NextResponse.json(
        { error: parsed.error.issues[0]?.message || 'Invalid password.' },
        { status: 400 }
      );
    }

    const db = getAdminDb();
    const snap = await db
      .collection('users')
      .where('phone', '==', otpVerified.phone)
      .limit(1)
      .get();

    if (snap.empty) {
      return NextResponse.json({ error: 'Account not found.' }, { status: 404 });
    }

    const passwordHash = await hashPassword(parsed.data.password);
    await snap.docs[0].ref.update({
      passwordHash,
      failedLoginAttempts: 0,
      lockedUntil: null,
    });

    const response = NextResponse.json({ ok: true });
    clearOtpVerifiedCookie(response);
    return response;
  } catch (error) {
    console.error('reset-password error:', {
      message: error instanceof Error ? error.message : 'Unknown error',
    });
    return NextResponse.json(
      { error: 'Unable to reset password. Please try again.' },
      { status: 500 }
    );
  }
}
