import { NextRequest, NextResponse } from 'next/server';
import { z } from 'zod';
import { getAdminDb } from '@/lib/firebase-admin';
import { SESSION_COOKIE_NAME, verifySessionToken } from '@/lib/cookies';
import { isStaffRole } from '@/lib/roles';
import { isHiddenFromStaffStatus } from '@/lib/orders';

export const dynamic = 'force-dynamic';
export const runtime = 'nodejs';

const toggleSchema = z.object({
  isOnline: z.boolean(),
});

export async function GET(request: NextRequest) {
  try {
    const token = request.cookies.get(SESSION_COOKIE_NAME)?.value;
    const session = token ? await verifySessionToken(token) : null;
    if (!session) {
      return NextResponse.json({ error: 'Authentication required.' }, { status: 401 });
    }

    const db = getAdminDb();
    const userDoc = await db.collection('users').doc(session.userId).get();
    const userData = userDoc.exists ? userDoc.data() : undefined;
    const userName =
      typeof userData?.name === 'string' ? userData.name.trim() : session.name;

    if (session.role === 'customer' || !session.truckId) {
      return NextResponse.json({
        truckId: null,
        truckCode: '',
        name: '',
        isOnline: false,
        user: {
          id: session.userId,
          name: userName,
          role: session.role,
          truckId: null,
          preferredLanguage: userData?.preferredLanguage || session.preferredLanguage,
        },
      });
    }

    const [truckDoc, ordersSnap] = await Promise.all([
      db.collection('trucks').doc(session.truckId).get(),
      db.collection('orders').where('truckId', '==', session.truckId).get(),
    ]);
    const truckData = truckDoc.exists ? truckDoc.data() : undefined;

    // Compute live Today's Snapshot + Ready count for staff
    const startOfDay = new Date();
    startOfDay.setHours(0, 0, 0, 0);
    const startMs = startOfDay.getTime();
    let todayOrders = 0;
    let todayItemsSold = 0;
    let readyCount = 0;

    for (const doc of ordersSnap.docs) {
      const d = doc.data();
      if (isHiddenFromStaffStatus(d.status)) continue;
      if (d.status === 'ready') {
        readyCount += 1;
      }
      const createdAt = Number(d.createdAt || 0);
      if (createdAt >= startMs) {
        todayOrders += 1;
        const lines = Array.isArray(d.items) ? d.items : [];
        for (const line of lines) {
          if (line && typeof line === 'object') {
            const qty = Number((line as { quantity?: number }).quantity || 0);
            if (Number.isFinite(qty) && qty > 0) todayItemsSold += qty;
          }
        }
      }
    }

    return NextResponse.json({
      truckId: session.truckId,
      truckCode: String(truckData?.truckCode || ''),
      name: String(truckData?.name || 'BandiGo Truck'),
      isOnline: Boolean(truckData?.isOnline ?? false),
      upiId: typeof truckData?.upiId === 'string' ? truckData.upiId : null,
      upiPayeeName:
        typeof truckData?.upiPayeeName === 'string' ? truckData.upiPayeeName : null,
      upiEnabled: Boolean(truckData?.upiEnabled ?? false),
      stats: {
        todayOrders,
        todayItemsSold,
        readyCount,
      },
      user: {
        id: session.userId,
        name: userName,
        role: (userData?.role as typeof session.role) || session.role,
        truckId: session.truckId,
        preferredLanguage: userData?.preferredLanguage || session.preferredLanguage,
      },
    });
  } catch (error) {
    console.error('truck status GET error:', {
      message: error instanceof Error ? error.message : 'Unknown error',
    });
    return NextResponse.json({ error: 'Failed to load status.' }, { status: 500 });
  }
}

export async function PATCH(request: NextRequest) {
  try {
    const token = request.cookies.get(SESSION_COOKIE_NAME)?.value;
    const session = token ? await verifySessionToken(token) : null;
    if (!session) {
      return NextResponse.json({ error: 'Authentication required.' }, { status: 401 });
    }
    if (!isStaffRole(session.role)) {
      return NextResponse.json({ error: 'Staff access required.' }, { status: 403 });
    }
    if (!session.truckId) {
      return NextResponse.json({ error: 'No truck assigned.' }, { status: 400 });
    }

    const raw = await request.json().catch(() => null);
    const parsed = toggleSchema.safeParse(raw);
    if (!parsed.success) {
      return NextResponse.json({ error: 'isOnline must be a boolean.' }, { status: 400 });
    }

    const db = getAdminDb();
    await db
      .collection('trucks')
      .doc(session.truckId)
      .set(
        {
          isOnline: parsed.data.isOnline,
          updatedAt: Date.now(),
          updatedBy: session.userId,
        },
        { merge: true }
      );

    return NextResponse.json({
      ok: true,
      truckId: session.truckId,
      isOnline: parsed.data.isOnline,
    });
  } catch (error) {
    console.error('truck status PATCH error:', {
      message: error instanceof Error ? error.message : 'Unknown error',
    });
    return NextResponse.json({ error: 'Failed to update truck status.' }, { status: 500 });
  }
}
