import { NextRequest, NextResponse } from 'next/server';
import { getAdminDb } from '@/lib/firebase-admin';
import { requireOwnerSession, requireReverification } from '@/lib/auth-server';
import { getInitials } from '@/lib/pin';
import { updateStaffSchema } from '@/lib/validation';
import type { StaffRole, UserStatus } from '@/lib/types';

export const runtime = 'nodejs';

export async function PATCH(
  request: NextRequest,
  context: { params: { id: string } }
) {
  try {
    const auth = await requireOwnerSession(request);
    if (auth.error) return auth.error;
    const { session } = auth;

    const userId = context.params.id;
    const db = getAdminDb();
    const userRef = db.collection('users').doc(userId);
    const userDoc = await userRef.get();

    if (!userDoc.exists) {
      return NextResponse.json({ error: 'Staff member not found.' }, { status: 404 });
    }

    const currentData = userDoc.data()!;
    if (String(currentData.truckId || '') !== session.truckId) {
      return NextResponse.json({ error: 'Forbidden.' }, { status: 403 });
    }

    const raw = await request.json().catch(() => null);
    const parsed = updateStaffSchema.safeParse(raw);
    if (!parsed.success) {
      return NextResponse.json(
        { error: parsed.error.issues[0]?.message || 'Invalid update fields.' },
        { status: 400 }
      );
    }

    const isSelf = userId === session.userId;
    const updates: Record<string, unknown> = {};

    if (parsed.data.status !== undefined) {
      if (isSelf && parsed.data.status === 'disabled') {
        return NextResponse.json(
          { error: 'You cannot disable your own account.' },
          { status: 400 }
        );
      }
      updates.status = parsed.data.status;
    }

    if (parsed.data.role !== undefined) {
      if (isSelf) {
        return NextResponse.json(
          { error: 'You cannot change your own owner role.' },
          { status: 400 }
        );
      }
      updates.role = parsed.data.role;
    }

    if (parsed.data.name !== undefined) {
      updates.name = parsed.data.name;
    }

    if (Object.keys(updates).length === 0) {
      return NextResponse.json({ error: 'No valid fields to update.' }, { status: 400 });
    }

    await userRef.update(updates);
    const updatedDoc = await userRef.get();
    const data = updatedDoc.data()!;
    const name = typeof data.name === 'string' ? data.name.trim() : '';

    return NextResponse.json({
      ok: true,
      staff: {
        id: updatedDoc.id,
        name,
        initials: getInitials(name),
        phone: String(data.phone || ''),
        role: (data.role as StaffRole) || 'cashier',
        truckId: String(data.truckId || session.truckId),
        status: (data.status as UserStatus) || 'active',
        hasPassword: Boolean(data.passwordHash),
        isSelf,
      },
    });
  } catch (error) {
    console.error('PATCH /api/staff/[id] error:', {
      message: error instanceof Error ? error.message : 'Unknown error',
    });
    return NextResponse.json({ error: 'Failed to update staff member.' }, { status: 500 });
  }
}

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

    const userId = context.params.id;
    if (userId === session.userId) {
      return NextResponse.json(
        { error: 'You cannot delete your own owner account.' },
        { status: 400 }
      );
    }

    const db = getAdminDb();
    const userRef = db.collection('users').doc(userId);
    const userDoc = await userRef.get();
    if (!userDoc.exists || String(userDoc.data()?.truckId || '') !== session.truckId) {
      return NextResponse.json({ error: 'Staff member not found.' }, { status: 404 });
    }

    // Delete user & revoke any personal trusted devices for this user
    const devSnap = await db
      .collection('trustedDevices')
      .where('userId', '==', userId)
      .get();

    const batch = db.batch();
    batch.delete(userRef);
    const now = Date.now();
    for (const doc of devSnap.docs) {
      if (doc.data()?.kind !== 'shared_tablet') {
        batch.update(doc.ref, {
          revoked: true,
          revokedAt: now,
          revokedByUserId: session.userId,
        });
      }
    }
    await batch.commit();

    return NextResponse.json({ ok: true });
  } catch (error) {
    console.error('DELETE /api/staff/[id] error:', {
      message: error instanceof Error ? error.message : 'Unknown error',
    });
    return NextResponse.json({ error: 'Failed to delete staff member.' }, { status: 500 });
  }
}
