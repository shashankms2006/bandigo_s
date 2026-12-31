import { NextRequest, NextResponse } from 'next/server';
import { getAdminDb } from '@/lib/firebase-admin';
import { requireReverification, requireSession } from '@/lib/auth-server';
import type {
  OrderItemEntry,
  OrderPaymentInfo,
  OrderRecord,
  OrderStatus,
  PaymentMethod,
} from '@/lib/types';

export const dynamic = 'force-dynamic';
export const runtime = 'nodejs';

export async function GET(request: NextRequest) {
  try {
    const auth = await requireSession(request);
    if (auth.error) return auth.error;
    const { session } = auth;

    if (session.role !== 'customer') {
      return NextResponse.json({ error: 'Customer account required.' }, { status: 403 });
    }

    const reverifyErr = await requireReverification(request, session.userId);
    if (reverifyErr) return reverifyErr;

    const db = getAdminDb();
    const snap = await db
      .collection('orders')
      .where('customerId', '==', session.userId)
      .get();

    const orders: OrderRecord[] = snap.docs
      .map((doc) => {
        const d = doc.data();
        return {
          id: doc.id,
          orderNumber: (d.orderNumber as string | null) ?? null,
          truckId: String(d.truckId || ''),
          truckCode: String(d.truckCode || ''),
          truckName: String(d.truckName || 'BandiGo Truck'),
          customerId: session.userId,
          customerFirstName: String(d.customerFirstName || ''),
          items: Array.isArray(d.items) ? (d.items as OrderItemEntry[]) : [],
          total: Number(d.total || 0),
          status: (d.status as OrderStatus) || 'new',
          note: typeof d.note === 'string' ? d.note : '',
          createdAt: Number(d.createdAt || 0),
          updatedAt: Number(d.updatedAt || 0),
          expiresAt: typeof d.expiresAt === 'number' ? d.expiresAt : null,
          readyAt: typeof d.readyAt === 'number' ? d.readyAt : null,
          collectedAt: typeof d.collectedAt === 'number' ? d.collectedAt : null,
          customerNotifiedAt:
            typeof d.customerNotifiedAt === 'number' ? d.customerNotifiedAt : null,
          paymentMethod: (d.paymentMethod as PaymentMethod | undefined) || 'upi',
          paymentStatus: (d.paymentStatus === 'pending' ? 'pending' : 'paid') as 'paid' | 'pending',
          payment: d.payment as OrderPaymentInfo | undefined,
        };
      })
      .sort((a, b) => b.createdAt - a.createdAt)
      .slice(0, 30);

    return NextResponse.json({ orders });
  } catch (err) {
    console.error('[CustomerOrders] GET error:', err);
    return NextResponse.json(
      { error: 'Unable to load order history right now.' },
      { status: 500 }
    );
  }
}
