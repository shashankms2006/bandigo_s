import crypto from 'node:crypto';
import type { NextRequest } from 'next/server';
import type { Firestore } from 'firebase-admin/firestore';
import {
  CUSTOMER_DEVICE_MAX_AGE_SECONDS,
  STAFF_DEVICE_MAX_AGE_SECONDS,
} from './cookies';
import type { TrustedDeviceKind, UserRole } from './types';

export interface DevicePinSlot {
  pinHash: string | null;
  failedPinAttempts: number;
  lockedUntil: number | null;
  requiresPasswordAfterLock: boolean;
}

export function getBrowserLabel(request: NextRequest): string {
  const ua = request.headers.get('user-agent') || '';
  if (/iPad/i.test(ua)) return 'iPad Browser';
  if (/Android.*Tablet|SM-T|Tab/i.test(ua)) return 'Android Tablet';
  if (/Android/i.test(ua)) return 'Android Mobile';
  if (/iPhone/i.test(ua)) return 'iPhone Safari';
  if (/Edg\//i.test(ua)) return 'Edge Browser';
  if (/Chrome\//i.test(ua)) return 'Chrome Browser';
  if (/Firefox\//i.test(ua)) return 'Firefox Browser';
  if (/Safari\//i.test(ua)) return 'Safari Browser';
  return 'Trusted Browser';
}

export async function upsertTrustedDevice(params: {
  db: Firestore;
  request: NextRequest;
  existingDeviceId?: string | null;
  userId: string;
  userName: string;
  role: UserRole;
  truckId: string | null;
  kind: TrustedDeviceKind;
}): Promise<{
  deviceId: string;
  kind: TrustedDeviceKind;
  needsPinSetup: boolean;
}> {
  const { db, request, existingDeviceId, userId, userName, role, truckId, kind } = params;
  const now = Date.now();
  const ttlMs =
    (kind === 'customer'
      ? CUSTOMER_DEVICE_MAX_AGE_SECONDS
      : STAFF_DEVICE_MAX_AGE_SECONDS) * 1000;

  if (existingDeviceId) {
    const existingRef = db.collection('trustedDevices').doc(existingDeviceId);
    const snap = await existingRef.get();
    if (snap.exists) {
      const data = snap.data()!;
      const isRevoked = Boolean(data.revoked);
      const isExpired = typeof data.expiresAt === 'number' && data.expiresAt <= now;

      // Preserve shared_tablet mode when an active staff member of the same truck signs in on it
      if (
        !isRevoked &&
        !isExpired &&
        data.kind === 'shared_tablet' &&
        truckId &&
        data.truckId === truckId &&
        role !== 'customer'
      ) {
        const staffPins =
          data.staffPins && typeof data.staffPins === 'object'
            ? (data.staffPins as Record<string, DevicePinSlot>)
            : {};
        const slot = staffPins[userId];
        const hasPin = Boolean(slot?.pinHash);
        await existingRef.update({
          lastUsedAt: now,
          expiresAt: now + ttlMs,
          ...(slot
            ? {
                [`staffPins.${userId}.failedPinAttempts`]: 0,
                [`staffPins.${userId}.lockedUntil`]: null,
                [`staffPins.${userId}.requiresPasswordAfterLock`]: false,
              }
            : {}),
        });
        return {
          deviceId: existingDeviceId,
          kind: 'shared_tablet',
          needsPinSetup: !hasPin,
        };
      }

      // Reuse same device record if same user and same non-customer/customer kind
      if (!isRevoked && !isExpired && data.userId === userId && data.kind === kind) {
        const hasPin = Boolean(data.pinHash);
        await existingRef.update({
          userName,
          role,
          truckId,
          lastUsedAt: now,
          expiresAt: now + ttlMs,
          failedPinAttempts: 0,
          lockedUntil: null,
          requiresPasswordAfterLock: false,
        });
        return {
          deviceId: existingDeviceId,
          kind,
          needsPinSetup: kind !== 'customer' && !hasPin,
        };
      }
    }
  }

  const deviceId = crypto.randomUUID();
  const ref = db.collection('trustedDevices').doc(deviceId);
  await ref.set({
    kind,
    userId,
    userName,
    role,
    truckId,
    label: getBrowserLabel(request),
    pinHash: null,
    failedPinAttempts: 0,
    lockedUntil: null,
    requiresPasswordAfterLock: false,
    staffPins: {},
    revoked: false,
    createdAt: now,
    lastUsedAt: now,
    expiresAt: now + ttlMs,
    createdByUserId: userId,
  });

  return {
    deviceId,
    kind,
    needsPinSetup: kind !== 'customer',
  };
}
