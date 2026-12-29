import { NextRequest, NextResponse } from 'next/server';
import { getAdminDb } from '@/lib/firebase-admin';
import {
  attachLangCookie,
  attachSessionCookie,
  clearDeviceCookie,
  DEVICE_COOKIE_NAME,
  isValidLangCode,
  signSessionToken,
  verifyDeviceToken,
} from '@/lib/cookies';
import type { LangCode } from '@/lib/types';

export const runtime = 'nodejs';

export async function POST(request: NextRequest) {
  try {
    const deviceToken = request.cookies.get(DEVICE_COOKIE_NAME)?.value;
    const devicePayload = deviceToken ? await verifyDeviceToken(deviceToken) : null;

    if (!devicePayload || devicePayload.kind !== 'customer') {
      const res = NextResponse.json(
        { error: 'Please sign in to continue.' },
        { status: 401 }
      );
      if (deviceToken) clearDeviceCookie(res);
      return res;
    }

    const db = getAdminDb();
    const now = Date.now();
    const devDoc = await db.collection('trustedDevices').doc(devicePayload.deviceId).get();
    if (!devDoc.exists) {
      const res = NextResponse.json({ error: 'Device is no longer trusted.' }, { status: 401 });
      clearDeviceCookie(res);
      return res;
    }

    const dev = devDoc.data()!;
    if (
      Boolean(dev.revoked) ||
      dev.kind !== 'customer' ||
      (typeof dev.expiresAt === 'number' && dev.expiresAt <= now)
    ) {
      const res = NextResponse.json({ error: 'Device session expired.' }, { status: 401 });
      clearDeviceCookie(res);
      return res;
    }

    const userDoc = await db.collection('users').doc(String(dev.userId)).get();
    if (!userDoc.exists || userDoc.data()?.status !== 'active' || userDoc.data()?.role !== 'customer') {
      const res = NextResponse.json({ error: 'Account unavailable.' }, { status: 401 });
      clearDeviceCookie(res);
      return res;
    }

    const user = userDoc.data()!;
    const name = String(user.name || '').trim();
    const preferredLanguage: LangCode = isValidLangCode(user.preferredLanguage)
      ? user.preferredLanguage
      : 'en';

    const sessionToken = await signSessionToken({
      userId: userDoc.id,
      role: 'customer',
      truckId: null,
      name,
      preferredLanguage,
      rememberMe: true,
    });

    await devDoc.ref.update({ lastUsedAt: now }).catch(() => {});

    const response = NextResponse.json({
      ok: true,
      redirectTo: '/customer/scan',
    });

    attachSessionCookie(response, sessionToken, { role: 'customer', rememberMe: true });
    attachLangCookie(response, preferredLanguage);
    return response;
  } catch (err) {
    console.error('[CustomerContinue] Error:', err);
    return NextResponse.json(
      { error: 'Unable to continue right now. Please sign in.' },
      { status: 500 }
    );
  }
}
