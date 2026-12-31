import { NextRequest, NextResponse } from 'next/server';
import { getAdminDb } from '@/lib/firebase-admin';
import { requireSession } from '@/lib/auth-server';
import { confirmOrderPayment, expireOrderIfTimedOut } from '@/lib/payment-confirm';
import { getPaymentProvider } from '@/lib/payment-provider';
import type { OrderItemEntry, OrderPaymentInfo, OrderStatus } from '@/lib/types';

export const dynamic = 'force-dynamic';
export const runtime = 'nodejs';

export async function GET(
  request: NextRequest,
  context: { params: { id: string } }
) {
  try {
    const auth = await requireSession(request);
    if (auth.error) return auth.error;
    const { session } = auth;

    const orderId = context.params.id?.trim();
    if (!orderId) {
      return NextResponse.json({ error: 'Order ID required.' }, { status: 400 });
    }

    const db = getAdminDb();
    const ref = db.collection('orders').doc(orderId);
    let snap = await ref.get();

    if (!snap.exists) {
      return NextResponse.json({ error: 'Order not found.' }, { status: 404 });
    }

    let d = snap.data()!;

    // Access control: customer must own the order; staff must match truckId
    if (session.role === 'customer' && d.customerId !== session.userId) {
      return NextResponse.json({ error: 'Forbidden.' }, { status: 403 });
    }
    if (session.role !== 'customer' && d.truckId !== session.truckId) {
      return NextResponse.json({ error: 'Forbidden.' }, { status: 403 });
    }

    const currentStatus = (d.status as OrderStatus) || 'new';
    const payment = d.payment as OrderPaymentInfo | undefined;

    // Real-time Cashfree reconciliation fallback if still payment_pending
    if (currentStatus === 'payment_pending') {
      const merchantOrderId = payment?.merchantOrderId;
      if (merchantOrderId && payment?.provider === 'cashfree') {
        try {
          const provider = getPaymentProvider();
          const gw = await provider.checkPaymentStatus(merchantOrderId);
          if (gw.state === 'COMPLETED') {
            await confirmOrderPayment({
              db,
              orderId,
              merchantOrderId,
              gatewayPaymentId: gw.gatewayPaymentId,
              utr: gw.utr,
              actorName: 'Cashfree Reconciliation',
              actorRole: 'customer',
              actorUserId: 'gateway:cashfree',
            });
            snap = await ref.get();
            d = snap.data()!;
          }
        } catch {
          // Ignore transient gateway lookup error
        }
      }

      if ((d.status as OrderStatus) === 'payment_pending') {
        const exp = await expireOrderIfTimedOut({ db, orderId });
        if (exp.expired) {
          snap = await ref.get();
          d = snap.data()!;
        }
      }
    }

    const finalPayment = (d.payment as OrderPaymentInfo | undefined) ?? null;

    return NextResponse.json({
      id: snap.id,
      orderNumber: (d.orderNumber as string | null) ?? null,
      truckCode: String(d.truckCode || ''),
      truckName: String(d.truckName || 'BandiGo Truck'),
      customerFirstName: String(d.customerFirstName || 'Guest'),
      items: Array.isArray(d.items) ? (d.items as OrderItemEntry[]) : [],
      total: Number(d.total || 0),
      status: (d.status as OrderStatus) || 'new',
      createdAt: Number(d.createdAt || 0),
      updatedAt: Number(d.updatedAt || 0),
      expiresAt: typeof d.expiresAt === 'number' ? d.expiresAt : null,
      readyAt: typeof d.readyAt === 'number' ? d.readyAt : null,
      collectedAt: typeof d.collectedAt === 'number' ? d.collectedAt : null,
      paymentMethod: d.paymentMethod || 'upi',
      payment: finalPayment
        ? {
            method: finalPayment.method,
            provider: finalPayment.provider,
            status: finalPayment.status,
            merchantOrderId: finalPayment.merchantOrderId,
            gatewayOrderId: finalPayment.gatewayOrderId ?? null,
            gatewayPaymentId: finalPayment.gatewayPaymentId ?? null,
            paymentSessionId: finalPayment.paymentSessionId ?? null,
            utr: finalPayment.utr ?? null,
            amountPaise: finalPayment.amountPaise,
            paidAt: finalPayment.paidAt ?? null,
            refundId: finalPayment.refundId ?? null,
            refundState: finalPayment.refundState ?? null,
            refundedAt: finalPayment.refundedAt ?? null,
          }
        : null,
    });
  } catch (err) {
    console.error('[OrderStatus] GET error:', err);
    return NextResponse.json({ error: 'Unable to fetch order status.' }, { status: 500 });
  }
}
