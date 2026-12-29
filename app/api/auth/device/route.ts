import { NextRequest, NextResponse } from 'next/server';
import { getAdminDb } from '@/lib/firebase-admin';
import {
  clearDeviceCookie,
  clearReverifyCookie,
  clearSessionCookie,
  DEVICE_COOKIE_NAME,
  verifyDeviceToken,
} from '@/lib/cookies';
import { getFirstName, getInitials } from '@/lib/pin';
import type { DevicePinSlot } from '@/lib/trusted-device';
import { isStaffRole } from '@/lib/roles';
import type { SharedTabletTile, StaffRole, TrustedDeviceKind } from '@/lib/types';

export const runtime = 'nodejs';

export async function GET(request: NextRequest) {
  try {
    const deviceToken = request.cookies.get(DEVICE_COOKIE_NAME)?.value;
    if (!deviceToken) {
      return NextResponse.json({ hasDevice: false });
    }

    const tokenPayload = await verifyDeviceToken(deviceToken);
    if (!tokenPayload) {
      const res = NextResponse.json({ hasDevice: false });
      clearDeviceCookie(res);
      return res;
    }

    const db = getAdminDb();
    const deviceRef = db.collection('trustedDevices').doc(tokenPayload.deviceId);
    const deviceDoc = await deviceRef.get();
    const now = Date.now();

    if (!deviceDoc.exists) {
      const res = NextResponse.json({ hasDevice: false });
      clearDeviceCookie(res);
      return res;
    }

    const dev = deviceDoc.data()!;
    const expiresAt = typeof dev.expiresAt === 'number' ? dev.expiresAt : 0;
    if (Boolean(dev.revoked) || (expiresAt > 0 && expiresAt <= now)) {
      const res = NextResponse.json({ hasDevice: false });
      clearDeviceCookie(res);
      return res;
    }

    const kind = (dev.kind as TrustedDeviceKind) || tokenPayload.kind;

    if (kind === 'shared_tablet' && dev.truckId) {
      const truckId = String(dev.truckId);
      const [truckSnap, staffSnap] = await Promise.all([
        db.collection('trucks').doc(truckId).get(),
        db
          .collection('users')
          .where('truckId', '==', truckId)
          .where('status', '==', 'active')
          .get(),
      ]);

      if (!truckSnap.exists) {
        const res = NextResponse.json({ hasDevice: false });
        clearDeviceCookie(res);
        return res;
      }

      const staffPins =
        dev.staffPins && typeof dev.staffPins === 'object'
          ? (dev.staffPins as Record<string, DevicePinSlot>)
          : {};

      const tiles: SharedTabletTile[] = staffSnap.docs
        .map((doc) => {
          const d = doc.data();
          const role = d.role as StaffRole;
          if (!isStaffRole(role)) {
            return null;
          }
          const name = String(d.name || '').trim() || role;
          const slot = staffPins[doc.id];
          const lockedUntil =
            slot && typeof slot.lockedUntil === 'number' && slot.lockedUntil > now
              ? slot.lockedUntil
              : null;
          return {
            userId: doc.id,
            name,
            initials: getInitials(name),
            role,
            hasPin: Boolean(slot?.pinHash),
            lockedUntil,
            requiresPasswordAfterLock: Boolean(slot?.requiresPasswordAfterLock),
          } satisfies SharedTabletTile;
        })
        .filter((x): x is SharedTabletTile => Boolean(x))
        .sort((a, b) => a.name.localeCompare(b.name));

      return NextResponse.json({
        hasDevice: true,
        kind: 'shared_tablet',
        deviceId: deviceDoc.id,
        truckId,
        truckName: String(truckSnap.data()?.name || 'BandiGo Truck'),
        tiles,
      });
    }

    const userId = String(dev.userId || tokenPayload.userId);
    const userDoc = await db.collection('users').doc(userId).get();
    if (!userDoc.exists || userDoc.data()?.status !== 'active') {
      const res = NextResponse.json({ hasDevice: false });
      clearDeviceCookie(res);
      return res;
    }

    const u = userDoc.data()!;
    const name = String(u.name || '').trim();
    const role = u.role as TrustedDeviceKind | string;

    if (kind === 'customer' || role === 'customer') {
      return NextResponse.json({
        hasDevice: true,
        kind: 'customer',
        deviceId: deviceDoc.id,
        customer: {
          userId: userDoc.id,
          name,
          firstName: getFirstName(name),
        },
      });
    }

    const lockedUntil = typeof dev.lockedUntil === 'number' ? dev.lockedUntil : null;
    const lockedRemainingSeconds =
      lockedUntil && lockedUntil > now
        ? Math.max(1, Math.ceil((lockedUntil - now) / 1000))
        : 0;

    return NextResponse.json({
      hasDevice: true,
      kind: 'staff',
      deviceId: deviceDoc.id,
      staff: {
        userId: userDoc.id,
        name,
        firstName: getFirstName(name),
        initials: getInitials(name),
        role: u.role,
        truckId: String(u.truckId || dev.truckId || ''),
        hasPin: Boolean(dev.pinHash),
        lockedRemainingSeconds,
        requiresPasswordAfterLock: Boolean(dev.requiresPasswordAfterLock),
      },
    });
  } catch (error) {
    console.error('device GET error:', {
      message: error instanceof Error ? error.message : 'Unknown error',
    });
    return NextResponse.json({ hasDevice: false });
  }
}

export async function DELETE(request: NextRequest) {
  try {
    const deviceToken = request.cookies.get(DEVICE_COOKIE_NAME)?.value;
    if (deviceToken) {
      const payload = await verifyDeviceToken(deviceToken);
      if (payload?.deviceId) {
        const db = getAdminDb();
        await db
          .collection('trustedDevices')
          .doc(payload.deviceId)
          .update({
            revoked: true,
            revokedAt: Date.now(),
          })
          .catch(() => {});
      }
    }
  } catch {
    // Ignore revoke errors during cookie clear
  }

  const response = NextResponse.json({ ok: true });
  clearDeviceCookie(response);
  clearSessionCookie(response);
  clearReverifyCookie(response);
  return response;
}
