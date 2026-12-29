import { NextRequest, NextResponse } from 'next/server';
import { z } from 'zod';
import { getAdminDb } from '@/lib/firebase-admin';
import { requireOwnerSession, requireReverification } from '@/lib/auth-server';
import {
  attachDeviceCookie,
  DEVICE_COOKIE_NAME,
  signDeviceToken,
  verifyDeviceToken,
} from '@/lib/cookies';
import { upsertTrustedDevice } from '@/lib/trusted-device';
import type { TrustedDeviceKind, TrustedDeviceListItem, UserRole } from '@/lib/types';

export const runtime = 'nodejs';

const toggleSharedSchema = z.object({
  mode: z.enum(['shared_tablet', 'staff']),
  label: z.string().trim().max(40).optional(),
});

export async function GET(request: NextRequest) {
  try {
    const auth = await requireOwnerSession(request);
    if (auth.error) return auth.error;
    const { session } = auth;

    const currentToken = request.cookies.get(DEVICE_COOKIE_NAME)?.value;
    const currentDevice = currentToken ? await verifyDeviceToken(currentToken) : null;

    const db = getAdminDb();
    const snap = await db
      .collection('trustedDevices')
      .where('truckId', '==', session.truckId)
      .get();

    const now = Date.now();
    const devices: TrustedDeviceListItem[] = snap.docs
      .map((doc): TrustedDeviceListItem | null => {
        const d = doc.data();
        const revoked = Boolean(d.revoked);
        const expiresAt = Number(d.expiresAt || 0);
        if (revoked || (expiresAt > 0 && expiresAt <= now)) {
          return null;
        }
        const kind = (d.kind as TrustedDeviceKind) || 'staff';
        const staffPins =
          d.staffPins && typeof d.staffPins === 'object'
            ? Object.keys(d.staffPins as Record<string, unknown>).length
            : 0;

        return {
          id: doc.id,
          kind,
          userId: String(d.userId || ''),
          userName: String(d.userName || ''),
          role: (d.role as UserRole) || 'owner',
          truckId: d.truckId ? String(d.truckId) : null,
          label: String(d.label || 'Trusted Browser'),
          hasPin: kind === 'shared_tablet' ? staffPins > 0 : Boolean(d.pinHash),
          revoked: false,
          isCurrentDevice: currentDevice?.deviceId === doc.id,
          lastUsedAt: Number(d.lastUsedAt || 0),
          createdAt: Number(d.createdAt || 0),
          expiresAt,
        };
      })
      .filter((x): x is TrustedDeviceListItem => Boolean(x))
      .sort((a, b) => b.lastUsedAt - a.lastUsedAt);

    return NextResponse.json({
      devices,
      currentDeviceId: currentDevice?.deviceId || null,
    });
  } catch (err) {
    console.error('[StaffDevices] GET error:', err);
    return NextResponse.json({ error: 'Unable to load trusted devices.' }, { status: 500 });
  }
}

export async function POST(request: NextRequest) {
  try {
    const auth = await requireOwnerSession(request);
    if (auth.error) return auth.error;
    const { session } = auth;

    const raw = await request.json().catch(() => null);
    const parsed = toggleSharedSchema.safeParse(raw);
    if (!parsed.success) {
      return NextResponse.json({ error: 'Invalid device mode request.' }, { status: 400 });
    }

    // Switching off shared tablet requires recent password/OTP confirmation
    if (parsed.data.mode === 'staff') {
      const reverifyErr = await requireReverification(request, session.userId);
      if (reverifyErr) return reverifyErr;
    }

    const db = getAdminDb();
    const existingToken = request.cookies.get(DEVICE_COOKIE_NAME)?.value;
    const existing = existingToken ? await verifyDeviceToken(existingToken) : null;

    const upserted = await upsertTrustedDevice({
      db,
      request,
      existingDeviceId: existing?.deviceId,
      userId: session.userId,
      userName: session.name,
      role: session.role,
      truckId: session.truckId,
      kind: 'staff',
    });

    const devRef = db.collection('trustedDevices').doc(upserted.deviceId);
    const devSnap = await devRef.get();
    const devData = devSnap.data() ?? {};

    const updates: Record<string, unknown> = {
      kind: parsed.data.mode,
      truckId: session.truckId,
      lastUsedAt: Date.now(),
    };
    if (parsed.data.label) {
      updates.label = parsed.data.label;
    } else if (parsed.data.mode === 'shared_tablet') {
      updates.label = 'Shared Truck Tablet';
    }

    // If promoting a personal staff device that already has a PIN into shared_tablet, copy owner's PIN into staffPins
    if (
      parsed.data.mode === 'shared_tablet' &&
      typeof devData.pinHash === 'string' &&
      devData.pinHash
    ) {
      updates[`staffPins.${session.userId}`] = {
        pinHash: devData.pinHash,
        failedPinAttempts: 0,
        lockedUntil: null,
        requiresPasswordAfterLock: false,
      };
    }

    await devRef.update(updates);

    const newToken = await signDeviceToken({
      deviceId: upserted.deviceId,
      kind: parsed.data.mode,
      userId: session.userId,
      role: session.role,
      name: session.name,
      truckId: session.truckId,
    });

    const response = NextResponse.json({
      ok: true,
      deviceId: upserted.deviceId,
      mode: parsed.data.mode,
    });
    attachDeviceCookie(response, newToken, parsed.data.mode);
    return response;
  } catch (err) {
    console.error('[StaffDevices] POST error:', err);
    return NextResponse.json({ error: 'Unable to update device setting.' }, { status: 500 });
  }
}
