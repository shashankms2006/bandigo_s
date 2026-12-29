import { NextRequest, NextResponse } from 'next/server';
import { getAdminDb } from '@/lib/firebase-admin';
import { SESSION_COOKIE_NAME, verifySessionToken } from '@/lib/cookies';
import type { OrderItemEntry } from '@/lib/types';

export const dynamic = 'force-dynamic';
export const runtime = 'nodejs';

export async function GET(request: NextRequest) {
  try {
    const token = request.cookies.get(SESSION_COOKIE_NAME)?.value;
    const session = token ? await verifySessionToken(token) : null;

    if (!session || session.role !== 'customer') {
      return NextResponse.json({ isCustomer: false, orders: [] });
    }

    const db = getAdminDb();
    const snap = await db
      .collection('orders')
      .where('customerId', '==', session.userId)
      .get();

    const readyOrders = snap.docs
      .filter((doc) => doc.data()?.status === 'ready')
      .map((doc) => {
        const d = doc.data();
        return {
          id: doc.id,
          orderNumber: String(d.orderNumber || doc.id.slice(0, 6)),
          truckName: String(d.truckName || 'BandiGo Truck'),
          truckCode: String(d.truckCode || ''),
          items: Array.isArray(d.items) ? (d.items as OrderItemEntry[]) : [],
          total: Number(d.total || 0),
          readyAt: typeof d.readyAt === 'number' ? d.readyAt : null,
          createdAt: Number(d.createdAt || 0),
        };
      })
      .sort((a, b) => (a.readyAt || a.createdAt) - (b.readyAt || b.createdAt));

    return NextResponse.json({ isCustomer: true, orders: readyOrders });
  } catch (err) {
    console.error('[CustomerReadyOrders] GET error:', err);
    return NextResponse.json({ isCustomer: true, orders: [] });
  }
}
