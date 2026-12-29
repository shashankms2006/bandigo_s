import { NextRequest, NextResponse } from 'next/server';
import { getAdminDb } from '@/lib/firebase-admin';
import { requireSession } from '@/lib/auth-server';
import type { OrderActionEntry, OrderStatus } from '@/lib/types';

export const runtime = 'nodejs';

export async function POST(
  request: NextRequest,
  context: { params: { id: string } }
) {
  try {
    const auth = await requireSession(request);
    if (auth.error) return auth.error;
    const { session } = auth;

    if (session.role !== 'customer') {
      return NextResponse.json(
        { error: 'Customer account required.' },
        { status: 403 }
      );
    }

    const orderId = context.params.id?.trim();
    if (!orderId) {
      return NextResponse.json({ error: 'Order ID is required.' }, { status: 400 });
    }

    const db = getAdminDb();
    const orderRef = db.collection('orders').doc(orderId);

    const result = await db.runTransaction(async (tx) => {
      const snap = await tx.get(orderRef);
      if (!snap.exists || String(snap.data()?.customerId || '') !== session.userId) {
        return { error: 'Order not found.', httpStatus: 404 as const };
      }

      const d = snap.data()!;
      const currentStatus = (d.status as OrderStatus) || 'new';

      if (currentStatus === 'collected' || currentStatus === 'completed') {
        return { ok: true as const, status: currentStatus, alreadyCollected: true };
      }

      if (currentStatus !== 'ready') {
        return {
          error: 'This order is not ready for pickup yet.',
          httpStatus: 409 as const,
        };
      }

      const now = Date.now();
      const prevLog = Array.isArray(d.actionLog)
        ? (d.actionLog as OrderActionEntry[])
        : [];
      const entry: OrderActionEntry = {
        action: 'customer_collected',
        fromStatus: currentStatus,
        toStatus: 'collected',
        performedByUserId: session.userId,
        performedByName: session.name,
        performedByRole: 'customer',
        at: now,
      };

      tx.update(orderRef, {
        status: 'collected',
        collectedAt: now,
        updatedAt: now,
        lastActionByName: session.name,
        lastActionByRole: 'customer',
        actionLog: [...prevLog.slice(-29), entry],
      });

      return { ok: true as const, status: 'collected' as OrderStatus, collectedAt: now };
    });

    if ('error' in result) {
      return NextResponse.json({ error: result.error }, { status: result.httpStatus });
    }

    return NextResponse.json(result);
  } catch (err) {
    console.error('[CustomerCollect] POST error:', err);
    return NextResponse.json(
      { error: 'Unable to mark order collected right now.' },
      { status: 500 }
    );
  }
}
