import { NextRequest, NextResponse } from 'next/server';
import { z } from 'zod';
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
import { getInitials, verifyPin } from '@/lib/pin';
import { checkPinRateLimit } from '@/lib/rate-limit';
import type { DevicePinSlot } from '@/lib/trusted-device';
import { ROLE_DESTINATIONS, type LangCode, type TrustedDeviceKind, type UserRole } from '@/lib/types';

export const runtime = 'nodejs';

const MAX_PIN_ATTEMPTS = 5;
const PIN_LOCK_DURATION_MS = 5 * 60 * 1000;
const GENERIC_PIN_ERROR = 'Incorrect PIN. Please try again.';

const pinLoginSchema = z.object({
  pin: z.string().regex(/^\d{4}$/, 'Enter your 4-digit PIN.'),
  targetUserId: z.string().trim().min(2).max(120).optional(),
});

export async function POST(request: NextRequest) {
  try {
    const deviceToken = request.cookies.get(DEVICE_COOKIE_NAME)?.value;
    const devicePayload = deviceToken ? await verifyDeviceToken(deviceToken) : null;

    if (!devicePayload || devicePayload.kind === 'customer') {
      const res = NextResponse.json(
        { error: 'This device is not set up for quick unlock. Sign in with password.' },
        { status: 401 }
      );
      if (deviceToken) clearDeviceCookie(res);
      return res;
    }

    const raw = await request.json().catch(() => null);
    const parsed = pinLoginSchema.safeParse(raw);
    if (!parsed.success) {
      return NextResponse.json({ error: GENERIC_PIN_ERROR }, { status: 400 });
    }

    const db = getAdminDb();
    const rate = await checkPinRateLimit(db, request, devicePayload.deviceId);
    if (!rate.allowed) {
      return NextResponse.json(
        {
          error: `Too many attempts. Try again in ${rate.waitMinutes} min or use your password.`,
          requiresPassword: true,
        },
        { status: 429 }
      );
    }

    const devRef = db.collection('trustedDevices').doc(devicePayload.deviceId);
    const devSnap = await devRef.get();
    const now = Date.now();

    if (!devSnap.exists) {
      const res = NextResponse.json(
        { error: 'Device is no longer trusted. Sign in with password.' },
        { status: 401 }
      );
      clearDeviceCookie(res);
      return res;
    }

    const dev = devSnap.data()!;
    const kind = dev.kind as TrustedDeviceKind;
    const expiresAt = typeof dev.expiresAt === 'number' ? dev.expiresAt : 0;

    if (
      Boolean(dev.revoked) ||
      kind === 'customer' ||
      (expiresAt > 0 && expiresAt <= now)
    ) {
      const res = NextResponse.json(
        { error: 'Device trust expired or revoked. Sign in with password.' },
        { status: 401 }
      );
      clearDeviceCookie(res);
      return res;
    }

    const targetUserId =
      kind === 'shared_tablet'
        ? parsed.data.targetUserId
        : String(dev.userId || devicePayload.userId);

    if (!targetUserId) {
      return NextResponse.json({ error: 'Select your staff tile first.' }, { status: 400 });
    }

    const userSnap = await db.collection('users').doc(targetUserId).get();
    if (!userSnap.exists || userSnap.data()?.status !== 'active') {
      return NextResponse.json({ error: 'Account unavailable.' }, { status: 401 });
    }

    const userData = userSnap.data()!;
    const userRole = userData.role as UserRole;
    if (userRole === 'customer') {
      return NextResponse.json({ error: 'Invalid staff account.' }, { status: 403 });
    }
    if (dev.truckId && String(userData.truckId || '') !== String(dev.truckId)) {
      return NextResponse.json({ error: 'Forbidden.' }, { status: 403 });
    }

    const staffPins =
      dev.staffPins && typeof dev.staffPins === 'object'
        ? (dev.staffPins as Record<string, DevicePinSlot>)
        : {};

    const slot: DevicePinSlot =
      kind === 'shared_tablet'
        ? staffPins[targetUserId] ?? {
            pinHash: null,
            failedPinAttempts: 0,
            lockedUntil: null,
            requiresPasswordAfterLock: false,
          }
        : {
            pinHash: typeof dev.pinHash === 'string' ? dev.pinHash : null,
            failedPinAttempts: Number(dev.failedPinAttempts || 0),
            lockedUntil: typeof dev.lockedUntil === 'number' ? dev.lockedUntil : null,
            requiresPasswordAfterLock: Boolean(dev.requiresPasswordAfterLock),
          };

    if (slot.lockedUntil && slot.lockedUntil > now) {
      const remainingSeconds = Math.max(1, Math.ceil((slot.lockedUntil - now) / 1000));
      const mins = Math.floor(remainingSeconds / 60);
      const secs = remainingSeconds % 60;
      return NextResponse.json(
        {
          error: `Quick unlock is locked. Try again in ${mins}:${secs
            .toString()
            .padStart(2, '0')} or use your password.`,
          code: 'locked',
          remainingSeconds,
          requiresPassword: true,
        },
        { status: 423 }
      );
    }

    if (slot.requiresPasswordAfterLock) {
      return NextResponse.json(
        {
          error: 'Too many wrong PIN attempts. Sign in with your full password to re-enable PIN.',
          code: 'password_required',
          requiresPassword: true,
        },
        { status: 403 }
      );
    }

    if (!slot.pinHash) {
      return NextResponse.json(
        {
          error: 'Set up your PIN by signing in with your password first.',
          code: 'no_pin',
          requiresPassword: true,
        },
        { status: 400 }
      );
    }

    const matches = await verifyPin(parsed.data.pin, slot.pinHash);
    const updatePrefix = kind === 'shared_tablet' ? `staffPins.${targetUserId}.` : '';

    if (!matches) {
      const baseAttempts =
        slot.lockedUntil && slot.lockedUntil <= now ? 0 : slot.failedPinAttempts;
      const nextAttempts = baseAttempts + 1;

      if (nextAttempts >= MAX_PIN_ATTEMPTS) {
        const nextLockedUntil = now + PIN_LOCK_DURATION_MS;
        await devRef.update({
          [`${updatePrefix}failedPinAttempts`]: nextAttempts,
          [`${updatePrefix}lockedUntil`]: nextLockedUntil,
          [`${updatePrefix}requiresPasswordAfterLock`]: true,
        });

        return NextResponse.json(
          {
            error: 'Too many wrong PIN attempts. Locked for 5:00 — use your full password.',
            code: 'locked',
            remainingSeconds: Math.ceil(PIN_LOCK_DURATION_MS / 1000),
            requiresPassword: true,
          },
          { status: 423 }
        );
      }

      await devRef.update({
        [`${updatePrefix}failedPinAttempts`]: nextAttempts,
        [`${updatePrefix}lockedUntil`]: null,
      });

      const triesLeft = MAX_PIN_ATTEMPTS - nextAttempts;
      return NextResponse.json(
        {
          error: GENERIC_PIN_ERROR,
          triesLeft,
        },
        { status: 401 }
      );
    }

    // Success: reset failure counters and issue a fresh browser-session cookie
    await Promise.all([
      devRef.update({
        [`${updatePrefix}failedPinAttempts`]: 0,
        [`${updatePrefix}lockedUntil`]: null,
        [`${updatePrefix}requiresPasswordAfterLock`]: false,
        lastUsedAt: now,
      }),
      userSnap.ref.update({ lastLoginAt: now }).catch(() => {}),
    ]);

    const name = String(userData.name || '').trim();
    const truckId = String(userData.truckId || dev.truckId || '');
    const preferredLanguage: LangCode = isValidLangCode(userData.preferredLanguage)
      ? userData.preferredLanguage
      : 'en';

    const sessionToken = await signSessionToken({
      userId: userSnap.id,
      role: userRole,
      truckId,
      name,
      preferredLanguage,
    });

    const response = NextResponse.json({
      ok: true,
      redirectTo: ROLE_DESTINATIONS[userRole],
      user: {
        id: userSnap.id,
        name,
        initials: getInitials(name),
        role: userRole,
        truckId,
        preferredLanguage,
      },
    });

    attachSessionCookie(response, sessionToken, { role: userRole });
    attachLangCookie(response, preferredLanguage);
    return response;
  } catch (error) {
    console.error('pin-login error:', {
      message: error instanceof Error ? error.message : 'Unknown error',
    });
    return NextResponse.json(
      { error: 'Unable to unlock right now. Try signing in with your password.' },
      { status: 500 }
    );
  }
}
