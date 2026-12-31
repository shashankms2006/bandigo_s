import { NextRequest, NextResponse } from 'next/server';
import { getAdminDb } from '@/lib/firebase-admin';
import { requireStaffSession } from '@/lib/auth-server';
import { getEffectiveItemStatus, isCollectedStatus, isHiddenFromStaffStatus } from '@/lib/orders';
import type {
  OrderItemEntry,
  OrderPaymentInfo,
  OrderRecord,
  OrderStatus,
  PaymentMethod,
  UserRole,
} from '@/lib/types';

export const dynamic = 'force-dynamic';
export const runtime = 'nodejs';

export async function GET(request: NextRequest) {
  try {
    const auth = await requireStaffSession(request);
    if (auth.error) return auth.error;
    const { session } = auth;

    const db = getAdminDb();
    const snap = await db
      .collection('orders')
      .where('truckId', '==', session.truckId)
      .get();

    const allOrders: OrderRecord[] = snap.docs
      .filter((doc) => {
        const status = (doc.data()?.status as OrderStatus) || 'new';
        return !isHiddenFromStaffStatus(status);
      })
      .map((doc) => {
        const d = doc.data();
        const status = (d.status as OrderStatus) || 'new';
        const rawItems = Array.isArray(d.items) ? (d.items as OrderItemEntry[]) : [];
        const items: OrderItemEntry[] = rawItems.map((item) => ({
          ...item,
          status: getEffectiveItemStatus(item, status),
        }));

        return {
          id: doc.id,
          orderNumber: (d.orderNumber as string | null) ?? doc.id.slice(0, 6),
          truckId: String(d.truckId || session.truckId),
          truckCode: String(d.truckCode || ''),
          truckName: String(d.truckName || ''),
          customerId: null,
          customerFirstName: String(d.customerFirstName || 'Walk-in'),
          customerPhone: typeof d.customerPhone === 'string' ? d.customerPhone : null,
          placedByStaffId: typeof d.placedByStaffId === 'string' ? d.placedByStaffId : null,
          items,
          total: Number(d.total || 0),
          status,
          note: typeof d.note === 'string' ? d.note : '',
          createdAt: Number(d.createdAt || 0),
          updatedAt: Number(d.updatedAt || 0),
          expiresAt: typeof d.expiresAt === 'number' ? d.expiresAt : null,
          readyAt: typeof d.readyAt === 'number' ? d.readyAt : null,
          collectedAt: typeof d.collectedAt === 'number' ? d.collectedAt : null,
          customerNotifiedAt:
            typeof d.customerNotifiedAt === 'number' ? d.customerNotifiedAt : null,
          placedByName:
            typeof d.placedByName === 'string'
              ? d.placedByName
              : typeof d.customerFirstName === 'string'
              ? d.customerFirstName
              : undefined,
          placedByRole: d.placedByRole as UserRole | undefined,
          paymentMethod: (d.paymentMethod as PaymentMethod | undefined) || 'cash',
          paymentStatus: (d.paymentStatus === 'pending' ? 'pending' : 'paid') as 'paid' | 'pending',
          payment: d.payment as OrderPaymentInfo | undefined,
          lastActionByName:
            typeof d.lastActionByName === 'string' ? d.lastActionByName : undefined,
          lastActionByRole: d.lastActionByRole as UserRole | undefined,
        };
      })
      .sort((a, b) => b.createdAt - a.createdAt);

    // Always include every active/uncollected order, plus up to 200 most recent historical orders
    const activeOrders = allOrders.filter((o) => !isCollectedStatus(o.status));
    const historyOrders = allOrders.filter((o) => isCollectedStatus(o.status)).slice(0, 200);
    const orders = [...activeOrders, ...historyOrders].sort(
      (a, b) => b.createdAt - a.createdAt
    );

    return NextResponse.json({ orders });
  } catch (err) {
    console.error('[StaffOrders] GET error:', err);
    return NextResponse.json({ error: 'Unable to load orders.' }, { status: 500 });
  }
}
