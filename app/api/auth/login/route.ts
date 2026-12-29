import { NextRequest, NextResponse } from 'next/server';
import { getAdminDb } from '@/lib/firebase-admin';
import {
  attachDeviceCookie,
  attachLangCookie,
  attachSessionCookie,
  clearDeviceCookie,
  clearReverifyCookie,
  DEVICE_COOKIE_NAME,
  isValidLangCode,
  signDeviceToken,
  signSessionToken,
  verifyDeviceToken,
} from '@/lib/cookies';
import { verifyPassword } from '@/lib/password';
import { checkLoginIpRateLimit } from '@/lib/rate-limit';
import { upsertTrustedDevice } from '@/lib/trusted-device';
import { loginSchema } from '@/lib/validation';
import { ROLE_DESTINATIONS, type LangCode, type UserRole } from '@/lib/types';

export const runtime = 'nodejs';

const MAX_FAILED_ATTEMPTS = 5;
const LOCK_DURATION_MS = 5 * 60 * 1000; // 5 minutes
const GENERIC_LOGIN_ERROR = 'Phone number or password is incorrect';

export async function POST(request: NextRequest) {
  try {
    const raw = await request.json().catch(() => null);
    const parsed = loginSchema.safeParse(raw);
    if (!parsed.success) {
      return NextResponse.json({ error: GENERIC_LOGIN_ERROR }, { status: 400 });
    }

    const { phone, password, role, rememberMe } = parsed.data;
    const db = getAdminDb();

    const ipRate = await checkLoginIpRateLimit(db, request);
    if (!ipRate.allowed) {
      return NextResponse.json(
        {
          error: `Too many sign-in attempts from this network. Try again in ${ipRate.waitMinutes} min.`,
        },
        { status: 429 }
      );
    }

    const snap = await db
      .collection('users')
      .where('phone', '==', phone)
      .limit(1)
      .get();

    if (snap.empty) {
      return NextResponse.json({ error: GENERIC_LOGIN_ERROR }, { status: 401 });
    }

    const userDoc = snap.docs[0];
    const data = userDoc.data();
    const userRole = data.role as UserRole;
    const now = Date.now();

    // Never reveal whether the phone exists under another role or is disabled
    if (userRole !== role || data.status === 'disabled' || !data.passwordHash) {
      return NextResponse.json({ error: GENERIC_LOGIN_ERROR }, { status: 401 });
    }

    const lockedUntil = typeof data.lockedUntil === 'number' ? data.lockedUntil : null;
    if (lockedUntil && lockedUntil > now) {
      const remainingSeconds = Math.max(1, Math.ceil((lockedUntil - now) / 1000));
      const mins = Math.floor(remainingSeconds / 60);
      const secs = remainingSeconds % 60;
      const formatted = `${mins}:${secs.toString().padStart(2, '0')}`;
      return NextResponse.json(
        {
          error: `Too many failed attempts. Try again in ${formatted}.`,
          code: 'locked',
          remainingSeconds,
        },
        { status: 423 }
      );
    }

    const passwordMatches = await verifyPassword(password, String(data.passwordHash));
    if (!passwordMatches) {
      const baseAttempts =
        lockedUntil && lockedUntil <= now ? 0 : Number(data.failedLoginAttempts || 0);
      const nextAttempts = baseAttempts + 1;

      if (nextAttempts >= MAX_FAILED_ATTEMPTS) {
        const nextLockedUntil = now + LOCK_DURATION_MS;
        await userDoc.ref.update({
          failedLoginAttempts: nextAttempts,
          lockedUntil: nextLockedUntil,
        });
        return NextResponse.json(
          {
            error: 'Too many failed attempts. Try again in 5:00.',
            code: 'locked',
            remainingSeconds: Math.ceil(LOCK_DURATION_MS / 1000),
          },
          { status: 423 }
        );
      }

      await userDoc.ref.update({
        failedLoginAttempts: nextAttempts,
        lockedUntil: null,
      });

      return NextResponse.json({ error: GENERIC_LOGIN_ERROR }, { status: 401 });
    }

    // Valid password! Clear failure counters and update lastLoginAt.
    await userDoc.ref.update({
      failedLoginAttempts: 0,
      lockedUntil: null,
      lastLoginAt: now,
    });

    // If Cashier / Cook is still pending owner approval, do not issue an active dashboard session
    if (data.status === 'pending') {
      return NextResponse.json({
        ok: true,
        pendingApproval: true,
        redirectTo: '/pending',
      });
    }

    const name = String(data.name || '').trim();
    const truckId = userRole === 'customer' ? null : String(data.truckId || '');
    const preferredLanguage: LangCode = isValidLangCode(data.preferredLanguage)
      ? data.preferredLanguage
      : 'en';

    const existingDeviceToken = request.cookies.get(DEVICE_COOKIE_NAME)?.value;
    const existingDevice = existingDeviceToken
      ? await verifyDeviceToken(existingDeviceToken)
      : null;

    const shouldRememberCustomer = userRole === 'customer' ? Boolean(rememberMe) : false;

    const sessionPayload = {
      userId: userDoc.id,
      role: userRole,
      truckId,
      name,
      preferredLanguage,
      rememberMe: shouldRememberCustomer,
    };

    const sessionToken = await signSessionToken(sessionPayload);

    let needsPinSetup = false;
    let deviceToken: string | null = null;
    let deviceKind: 'customer' | 'staff' | 'shared_tablet' = 'staff';

    if (userRole === 'customer') {
      if (shouldRememberCustomer) {
        const upserted = await upsertTrustedDevice({
          db,
          request,
          existingDeviceId: existingDevice?.deviceId,
          userId: userDoc.id,
          userName: name,
          role: 'customer',
          truckId: null,
          kind: 'customer',
        });
        deviceKind = upserted.kind;
        deviceToken = await signDeviceToken({
          deviceId: upserted.deviceId,
          kind: upserted.kind,
          userId: userDoc.id,
          role: 'customer',
          name,
          truckId: null,
        });
      }
    } else {
      const upserted = await upsertTrustedDevice({
        db,
        request,
        existingDeviceId: existingDevice?.deviceId,
        userId: userDoc.id,
        userName: name,
        role: userRole,
        truckId,
        kind: 'staff',
      });
      needsPinSetup = upserted.needsPinSetup;
      deviceKind = upserted.kind;
      deviceToken = await signDeviceToken({
        deviceId: upserted.deviceId,
        kind: upserted.kind,
        userId:
          upserted.kind === 'shared_tablet' && existingDevice?.userId
            ? existingDevice.userId
            : userDoc.id,
        role: userRole,
        name,
        truckId,
      });
    }

    const response = NextResponse.json({
      ok: true,
      pendingApproval: false,
      needsPinSetup,
      redirectTo: ROLE_DESTINATIONS[userRole],
      user: {
        id: userDoc.id,
        name,
        role: userRole,
        truckId,
        preferredLanguage,
      },
    });

    attachSessionCookie(response, sessionToken, {
      role: userRole,
      rememberMe: shouldRememberCustomer,
    });
    clearReverifyCookie(response);
    if (deviceToken) {
      attachDeviceCookie(response, deviceToken, deviceKind);
    } else if (userRole === 'customer') {
      clearDeviceCookie(response);
    }
    attachLangCookie(response, preferredLanguage);

    return response;
  } catch (error) {
    console.error('login error:', {
      message: error instanceof Error ? error.message : 'Unknown error',
    });
    return NextResponse.json(
      { error: 'Unable to sign in. Please try again.' },
      { status: 500 }
    );
  }
}
