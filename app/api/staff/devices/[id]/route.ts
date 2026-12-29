import { NextRequest, NextResponse } from 'next/server';
import { getAdminDb } from '@/lib/firebase-admin';
import { requireOwnerSession, requireReverification } from '@/lib/auth-server';
import { clearDeviceCookie, DEVICE_COOKIE_NAME, verifyDeviceToken } from '@/lib/cookies';

export const runtime = 'nodejs';

export async function DELETE(
  request: NextRequest,
  context: { params: { id: string } }
) {
  try {
    const auth = await requireOwnerSession(request);
    if (auth.error) return auth.error;
    const { session } = auth;

    const reverifyErr = await requireReverification(request, session.userId);
    if (reverifyErr) return reverifyErr;

    const deviceId = context.params.id?.trim();
    if (!deviceId) {
      return NextResponse.json({ error: 'Device ID is required.' }, { status: 400 });
    }

    const db = getAdminDb();
    const ref = db.collection('trustedDevices').doc(deviceId);
    const snap = await ref.get();

    if (!snap.exists || String(snap.data()?.truckId || '') !== session.truckId) {
      return NextResponse.json({ error: 'Device not found.' }, { status: 404 });
    }

    await ref.update({
      revoked: true,
      revokedAt: Date.now(),
      revokedByUserId: session.userId,
    });

    const currentToken = request.cookies.get(DEVICE_COOKIE_NAME)?.value;
    const current = currentToken ? await verifyDeviceToken(currentToken) : null;

    const response = NextResponse.json({ ok: true });
    if (current?.deviceId === deviceId) {
      clearDeviceCookie(response);
    }
    return response;
  } catch (err) {
    console.error('[StaffDevices] DELETE error:', err);
    return NextResponse.json({ error: 'Unable to revoke device.' }, { status: 500 });
  }
}
