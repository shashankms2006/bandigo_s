import { NextRequest, NextResponse } from 'next/server';
import { z } from 'zod';
import { getAdminDb } from '@/lib/firebase-admin';
import { requireSession } from '@/lib/auth-server';
import { confirmOrderPayment } from '@/lib/payment-confirm';

export const runtime = 'nodejs';

const mockConfirmSchema = z.object({
  merchantOrderId: z.string().trim().min(3).max(120),
  simulateLate: z.boolean().optional().default(false),
});

export async function POST(request: NextRequest) {
  if (
    process.env.NODE_ENV === 'production' ||
    (process.env.PAYMENT_PROVIDER || 'mock').trim().toLowerCase() !== 'mock'
  ) {
    return NextResponse.json(
      { error: 'Mock payment endpoint is disabled.' },
      { status: 403 }
    );
  }

  try {
    const auth = await requireSession(request);
    if (auth.error) return auth.error;
    const { session } = auth;

    const raw = await request.json().catch(() => null);
    const parsed = mockConfirmSchema.safeParse(raw);
    if (!parsed.success) {
      return NextResponse.json({ error: 'Invalid merchantOrderId.' }, { status: 400 });
    }

    const db = getAdminDb();
    const snap = await db
      .collection('orders')
      .where('payment.merchantOrderId', '==', parsed.data.merchantOrderId)
      .limit(1)
      .get();

    if (snap.empty) {
      return NextResponse.json({ error: 'Order not found.' }, { status: 404 });
    }

    const orderDoc = snap.docs[0];
    const orderData = orderDoc.data();

    // Ensure caller owns the order (customer) or belongs to the truck (staff)
    if (session.role === 'customer' && orderData.customerId !== session.userId) {
      return NextResponse.json({ error: 'Forbidden.' }, { status: 403 });
    }
    if (session.role !== 'customer' && orderData.truckId !== session.truckId) {
      return NextResponse.json({ error: 'Forbidden.' }, { status: 403 });
    }

    const result = await confirmOrderPayment({
      db,
      orderId: orderDoc.id,
      merchantOrderId: parsed.data.merchantOrderId,
      gatewayPaymentId: `MOCK_PAY_${Date.now()}`,
      utr: `MOCKUTR${Math.floor(100000000000 + Math.random() * 899999999999)}`,
      actorName: session.name,
      actorRole: session.role,
      actorUserId: session.userId,
      forceLateExpiry: parsed.data.simulateLate,
    });

    if (!result.ok) {
      return NextResponse.json(
        { error: result.error || 'Could not confirm payment.' },
        { status: result.httpStatus || 400 }
      );
    }

    return NextResponse.json(result);
  } catch (err) {
    console.error('[MockConfirm] POST error:', err);
    return NextResponse.json({ error: 'Unable to confirm mock payment.' }, { status: 500 });
  }
}
