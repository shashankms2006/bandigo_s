import { NextRequest, NextResponse } from 'next/server';
import { getAdminDb } from '@/lib/firebase-admin';
import { attachOtpVerifiedCookie, signOtpVerifiedToken } from '@/lib/cookies';
import { verifyOtpHmac } from '@/lib/otp';
import { verifyOtpSchema } from '@/lib/validation';

export const runtime = 'nodejs';

const MAX_OTP_ATTEMPTS = 5;

export async function POST(request: NextRequest) {
  try {
    const raw = await request.json().catch(() => null);
    const parsed = verifyOtpSchema.safeParse(raw);
    if (!parsed.success) {
      return NextResponse.json(
        { error: parsed.error.issues[0]?.message || 'Invalid verification code.' },
        { status: 400 }
      );
    }

    const { phone: normalizedPhone, code, purpose } = parsed.data;
    const db = getAdminDb();
    const otpRequestRef = db.collection('otpRequests').doc(normalizedPhone);
    const now = Date.now();

    const checkResult = await db.runTransaction(async (tx) => {
      const snap = await tx.get(otpRequestRef);
      if (!snap.exists) {
        return { status: 'missing' as const };
      }

      const data = snap.data()!;
      const expiresAt = typeof data.expiresAt === 'number' ? data.expiresAt : 0;
      const attempts = typeof data.attempts === 'number' ? data.attempts : 0;
      const codeHash = typeof data.codeHash === 'string' ? data.codeHash : '';

      if (now > expiresAt) {
        tx.delete(otpRequestRef);
        return { status: 'expired' as const };
      }

      if (attempts >= MAX_OTP_ATTEMPTS) {
        tx.delete(otpRequestRef);
        return { status: 'too_many_attempts' as const };
      }

      const nextAttempts = attempts + 1;
      tx.update(otpRequestRef, { attempts: nextAttempts });

      return {
        status: 'ok' as const,
        codeHash,
        nextAttempts,
      };
    });

    if (checkResult.status === 'missing' || checkResult.status === 'expired') {
      return NextResponse.json(
        {
          error: 'This code has expired. Tap Resend code to get a new one.',
          code: 'expired',
        },
        { status: 400 }
      );
    }

    if (checkResult.status === 'too_many_attempts') {
      return NextResponse.json(
        {
          error: 'Too many wrong codes. Please request a new code.',
          code: 'too_many_attempts',
          triesLeft: 0,
        },
        { status: 429 }
      );
    }

    const matches = verifyOtpHmac(code, normalizedPhone, checkResult.codeHash);
    if (!matches) {
      const triesLeft = Math.max(0, MAX_OTP_ATTEMPTS - checkResult.nextAttempts);
      if (triesLeft === 0) {
        await otpRequestRef.delete().catch(() => {});
        return NextResponse.json(
          {
            error: 'Too many wrong codes. Please request a new code.',
            code: 'too_many_attempts',
            triesLeft: 0,
          },
          { status: 401 }
        );
      }

      return NextResponse.json(
        {
          error:
            triesLeft === 1
              ? 'That code is incorrect. 1 try left.'
              : `That code is incorrect. ${triesLeft} tries left.`,
          code: 'invalid_code',
          triesLeft,
        },
        { status: 401 }
      );
    }

    await otpRequestRef.delete().catch(() => {});

    const verifiedToken = await signOtpVerifiedToken({
      phone: normalizedPhone,
      purpose,
    });

    const response = NextResponse.json({ ok: true });
    attachOtpVerifiedCookie(response, verifiedToken);
    return response;
  } catch (error) {
    console.error('verify-otp error:', {
      message: error instanceof Error ? error.message : 'Unknown error',
    });
    return NextResponse.json(
      { error: 'Could not verify your code. Please try again.' },
      { status: 500 }
    );
  }
}
