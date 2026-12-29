import { NextRequest, NextResponse } from 'next/server';
import { getAdminDb } from '@/lib/firebase-admin';
import { requireOwnerSession } from '@/lib/auth-server';
import { getInitials } from '@/lib/pin';
import { createStaffSchema } from '@/lib/validation';
import type { JoinRequestItem, StaffListItem, StaffRole, UserStatus } from '@/lib/types';

export const runtime = 'nodejs';

function serializeUserAsStaff(
  doc: FirebaseFirestore.QueryDocumentSnapshot | FirebaseFirestore.DocumentSnapshot,
  selfUserId: string
): StaffListItem {
  const data = doc.data() ?? {};
  const name = typeof data.name === 'string' ? data.name.trim() : '';
  return {
    id: doc.id,
    name,
    initials: getInitials(name),
    phone: String(data.phone || ''),
    role: (data.role as StaffRole) || 'cashier',
    truckId: String(data.truckId || ''),
    status: (data.status as UserStatus) || 'active',
    hasPassword: Boolean(data.passwordHash),
    isSelf: doc.id === selfUserId,
  };
}

export async function GET(request: NextRequest) {
  try {
    const auth = await requireOwnerSession(request);
    if (auth.error) return auth.error;
    const { session } = auth;

    const db = getAdminDb();
    const [usersSnap, requestsSnap, truckDoc] = await Promise.all([
      db.collection('users').where('truckId', '==', session.truckId).get(),
      db
        .collection('joinRequests')
        .where('truckId', '==', session.truckId)
        .where('status', '==', 'pending')
        .get(),
      db.collection('trucks').doc(session.truckId!).get(),
    ]);

    const userMap = new Map<string, FirebaseFirestore.QueryDocumentSnapshot>();
    for (const d of usersSnap.docs) {
      userMap.set(d.id, d);
    }

    const staff = usersSnap.docs
      .filter((doc) => doc.data().status !== 'pending')
      .map((doc) => serializeUserAsStaff(doc, session.userId))
      .sort((a, b) => {
        if (a.isSelf !== b.isSelf) return a.isSelf ? -1 : 1;
        if (a.status !== b.status) return a.status === 'active' ? -1 : 1;
        return (a.name || a.phone).localeCompare(b.name || b.phone);
      });

    const joinRequests: JoinRequestItem[] = requestsSnap.docs
      .map((doc) => {
        const data = doc.data();
        const userDoc = userMap.get(String(data.userId || ''));
        const uData = userDoc?.data();
        return {
          id: doc.id,
          userId: String(data.userId || ''),
          userName: String(uData?.name || '').trim(),
          userPhone: String(uData?.phone || ''),
          truckId: String(data.truckId || ''),
          role: (
            data.role === 'cook' || data.role === 'all_in_one' ? data.role : 'cashier'
          ) as 'cashier' | 'cook' | 'all_in_one',
          status: 'pending' as const,
          createdAt: Number(data.createdAt || 0),
        };
      })
      .sort((a, b) => b.createdAt - a.createdAt);

    const truckData = truckDoc.exists ? truckDoc.data() : undefined;

    return NextResponse.json({
      staff,
      joinRequests,
      truckId: session.truckId,
      truckCode: String(truckData?.truckCode || ''),
      truckName: String(truckData?.name || ''),
    });
  } catch (error) {
    console.error('GET /api/staff error:', {
      message: error instanceof Error ? error.message : 'Unknown error',
    });
    return NextResponse.json({ error: 'Failed to load staff list.' }, { status: 500 });
  }
}

export async function POST(request: NextRequest) {
  try {
    const auth = await requireOwnerSession(request);
    if (auth.error) return auth.error;
    const { session } = auth;

    const raw = await request.json().catch(() => null);
    const parsed = createStaffSchema.safeParse(raw);
    if (!parsed.success) {
      return NextResponse.json(
        { error: parsed.error.issues[0]?.message || 'Invalid staff details.' },
        { status: 400 }
      );
    }

    const { name, phone, role } = parsed.data;
    const db = getAdminDb();

    const existing = await db
      .collection('users')
      .where('phone', '==', phone)
      .limit(1)
      .get();

    if (!existing.empty) {
      return NextResponse.json(
        { error: 'This number is already added.' },
        { status: 409 }
      );
    }

    const now = Date.now();
    const createdRef = await db.collection('users').add({
      phone,
      name,
      role,
      passwordHash: null,
      truckId: session.truckId,
      status: 'active',
      preferredLanguage: 'en',
      invitedByOwner: true,
      createdAt: now,
      lastLoginAt: null,
      failedLoginAttempts: 0,
      lockedUntil: null,
    });

    const createdDoc = await createdRef.get();
    return NextResponse.json(
      { ok: true, staff: serializeUserAsStaff(createdDoc, session.userId) },
      { status: 201 }
    );
  } catch (error) {
    console.error('POST /api/staff error:', {
      message: error instanceof Error ? error.message : 'Unknown error',
    });
    return NextResponse.json({ error: 'Failed to add staff member.' }, { status: 500 });
  }
}
