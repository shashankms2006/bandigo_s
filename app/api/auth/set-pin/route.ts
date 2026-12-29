import { NextRequest, NextResponse } from 'next/server';
import { z } from 'zod';
import { getAdminDb } from '@/lib/firebase-admin';
import { requireSession } from '@/lib/auth-server';
import {
  attachDeviceCookie,
  DEVICE_COOKIE_NAME,
  signDeviceToken,
  verifyDeviceToken,
} from '@/lib/cookies';
import { evaluatePin, hashPin } from '@/lib/pin';
import { upsertTrustedDevice } from '@/lib/trusted-device';

export const runtime = 'nodejs';

const setPinSchema = z.object({
  pin: z.string(),
  confirmPin: z.string(),
});

export async function POST(request: NextRequest) {
  try {
    const auth = await requireSession(request);
    if (auth.error) return auth.error;
    const { session } = auth;

    if (session.role === 'customer') {
      return NextResponse.json(
        { error: 'Customers do not need a quick-unlock PIN.' },
        { status: 400 }
      );
    }

    const raw = await request.json().catch(() => null);
    const parsed = setPinSchema.safeParse(raw);
    if (!parsed.success) {
      return NextResponse.json({ error: 'Enter and confirm your 4-digit PIN.' }, { status: 400 });
    }

    const { pin, confirmPin } = parsed.data;
    const pinEval = evaluatePin(pin);
    if (!pinEval.valid) {
      return NextResponse.json({ error: pinEval.error }, { status: 400 });
    }
    if (pin !== confirmPin) {
      return NextResponse.json({ error: 'PINs do not match.' }, { status: 400 });
    }

    const db = getAdminDb();
    const existingToken = request.cookies.get(DEVICE_COOKIE_NAME)?.value;
    const existingPayload = existingToken ? await verifyDeviceToken(existingToken) : null;

    const upserted = await upsertTrustedDevice({
      db,
      request,
      existingDeviceId: existingPayload?.deviceId,
      userId: session.userId,
      userName: session.name,
      role: session.role,
      truckId: session.truckId,
      kind: 'staff',
    });

    const pinHash = await hashPin(pin);
    const devRef = db.collection('trustedDevices').doc(upserted.deviceId);
    const now = Date.now();

    if (upserted.kind === 'shared_tablet') {
      await devRef.update({
        [`staffPins.${session.userId}`]: {
          pinHash,
          failedPinAttempts: 0,
          lockedUntil: null,
          requiresPasswordAfterLock: false,
        },
        lastUsedAt: now,
      });
    } else {
      await devRef.update({
        pinHash,
        failedPinAttempts: 0,
        lockedUntil: null,
        requiresPasswordAfterLock: false,
        lastUsedAt: now,
      });
    }

    const deviceToken = await signDeviceToken({
      deviceId: upserted.deviceId,
      kind: upserted.kind,
      userId:
        upserted.kind === 'shared_tablet' && existingPayload?.userId
          ? existingPayload.userId
          : session.userId,
      role: session.role,
      name: session.name,
      truckId: session.truckId,
    });

    const response = NextResponse.json({ ok: true });
    attachDeviceCookie(response, deviceToken, upserted.kind);
    return response;
  } catch (error) {
    console.error('set-pin error:', {
      message: error instanceof Error ? error.message : 'Unknown error',
    });
    return NextResponse.json(
      { error: 'Unable to save PIN. Please try again.' },
      { status: 500 }
    );
  }
}
