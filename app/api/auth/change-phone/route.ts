import { NextRequest, NextResponse } from 'next/server';
import { z } from 'zod';
import { getAdminDb } from '@/lib/firebase-admin';
import { requireReverification, requireSession } from '@/lib/auth-server';
import { verifyOtpHmac } from '@/lib/otp';
import { phoneStringSchema } from '@/lib/validation';

export const runtime = 'nodejs';

const changePhoneSchema = z.object({
  newPhone: phoneStringSchema,
  code: z.string().trim().regex(/^\d{6}$/, 'Enter the 6-digit code sent to your new number.'),
});

export async function PATCH(request: NextRequest) {
  try {
    const auth = await requireSession(request);
    if (auth.error) return auth.error;
    const { session } = auth;

    const reverifyErr = await requireReverification(request, session.userId);
    if (reverifyErr) return reverifyErr;

    const raw = await request.json().catch(() => null);
    const parsed = changePhoneSchema.safeParse(raw);
    if (!parsed.success) {
      return NextResponse.json(
        { error: parsed.error.issues[0]?.message || 'Invalid phone details.' },
        { status: 400 }
      );
    }

    const { newPhone, code } = parsed.data;
    const db = getAdminDb();

    const otpRef = db.collection('otpRequests').doc(newPhone);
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

    const matches = verifyOtpHmac(code, newPhone, String(otpData.codeHash || ''));
    if (!matches) {
      await otpRef.update({ attempts: Number(otpData.attempts || 0) + 1 }).catch(() => {});
      return NextResponse.json({ error: 'That code is incorrect.' }, { status: 401 });
    }

    const existing = await db
      .collection('users')
      .where('phone', '==', newPhone)
      .limit(1)
      .get();

    if (!existing.empty && existing.docs[0].id !== session.userId) {
      return NextResponse.json(
        { error: 'This number already belongs to another account.' },
        { status: 409 }
      );
    }

    await Promise.all([
      db.collection('users').doc(session.userId).update({ phone: newPhone }),
      otpRef.delete().catch(() => {}),
    ]);

    return NextResponse.json({ ok: true, phone: newPhone });
  } catch (err) {
    console.error('[ChangePhone] Error:', err);
    return NextResponse.json({ error: 'Could not update phone number.' }, { status: 500 });
  }
}
