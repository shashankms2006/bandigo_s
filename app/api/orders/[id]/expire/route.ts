import { NextRequest, NextResponse } from 'next/server';
import { getAdminDb } from '@/lib/firebase-admin';
import { requireSession } from '@/lib/auth-server';
import { expireOrderIfTimedOut } from '@/lib/payment-confirm';

export const runtime = 'nodejs';

export async function POST(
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
    const snap = await db.collection('orders').doc(orderId).get();
    if (!snap.exists) {
      return NextResponse.json({ error: 'Order not found.' }, { status: 404 });
    }

    const d = snap.data()!;
    if (session.role === 'customer' && d.customerId !== session.userId) {
      return NextResponse.json({ error: 'Forbidden.' }, { status: 403 });
    }
    if (session.role !== 'customer' && d.truckId !== session.truckId) {
      return NextResponse.json({ error: 'Forbidden.' }, { status: 403 });
    }

    const res = await expireOrderIfTimedOut({ db, orderId });
    return NextResponse.json({ ok: true, ...res });
  } catch (err) {
    console.error('[OrderExpire] POST error:', err);
    return NextResponse.json({ error: 'Unable to expire order.' }, { status: 500 });
  }
}
