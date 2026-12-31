import { NextRequest, NextResponse } from 'next/server';
import { z } from 'zod';
import { getAdminDb } from '@/lib/firebase-admin';
import { requireSession } from '@/lib/auth-server';
import { getFirstName } from '@/lib/pin';
import { normalizeIndianPhone } from '@/lib/phone';
import { canCreateStaffOrder } from '@/lib/roles';
import { nextSequentialOrderNumberInTx } from '@/lib/payment-confirm';
import type { OrderItemEntry, OrderPaymentInfo, OrderRecord } from '@/lib/types';

export const runtime = 'nodejs';

const cashOrderSchema = z.object({
  items: z
    .array(
      z.object({
        dishId: z.string().trim().min(1).max(120),
        quantity: z.coerce.number().int().min(1).max(20),
      })
    )
    .min(1)
    .max(30),
  note: z.string().trim().max(160).optional(),
  customerName: z.string().trim().max(60).optional(),
  customerPhone: z.string().trim().max(20).optional(),
});

export async function POST(request: NextRequest) {
  try {
    const auth = await requireSession(request);
    if (auth.error) return auth.error;
    const { session } = auth;

    if (!canCreateStaffOrder(session.role) || !session.truckId) {
      return NextResponse.json(
        { error: 'Only Owner, Cashier, or All-in-One staff can place walk-up cash orders.' },
        { status: 403 }
      );
    }

    const raw = await request.json().catch(() => null);
    const parsed = cashOrderSchema.safeParse(raw);
    if (!parsed.success) {
      return NextResponse.json(
        { error: parsed.error.issues[0]?.message || 'Invalid cash order details.' },
        { status: 400 }
      );
    }

    // Optional customer phone validation & normalization
    let normalizedPhone: string | null = null;
    if (parsed.data.customerPhone && parsed.data.customerPhone.trim().length > 0) {
      try {
        normalizedPhone = normalizeIndianPhone(parsed.data.customerPhone.trim());
      } catch {
        return NextResponse.json(
          { error: 'Enter a valid 10-digit Indian mobile number, or leave it blank.' },
          { status: 400 }
        );
      }
    }

    const db = getAdminDb();

    // Verify staff member is active (approved) on this truck
    const [userDoc, truckDoc, menuSnap] = await Promise.all([
      db.collection('users').doc(session.userId).get(),
      db.collection('trucks').doc(session.truckId).get(),
      db.collection('menus').where('truckId', '==', session.truckId).get(),
    ]);

    if (!userDoc.exists || userDoc.data()?.status !== 'active') {
      return NextResponse.json(
        { error: 'Your staff account is not active.' },
        { status: 403 }
      );
    }

    if (!truckDoc.exists) {
      return NextResponse.json({ error: 'Truck not found.' }, { status: 404 });
    }

    const truckData = truckDoc.data()!;
    if (truckData.isOnline === false) {
      return NextResponse.json(
        {
          error: 'Truck is closed. Orders are disabled until the truck opens.',
          code: 'truck_closed',
        },
        { status: 409 }
      );
    }
    const menuById = new Map(menuSnap.docs.map((d) => [d.id, d.data()]));
    const orderItems: OrderItemEntry[] = [];
    let total = 0;

    for (const reqItem of parsed.data.items) {
      const dish = menuById.get(reqItem.dishId);
      if (!dish) {
        return NextResponse.json(
          { error: 'One or more menu items are no longer available.' },
          { status: 400 }
        );
      }
      if (dish.isAvailable === false) {
        return NextResponse.json(
          {
            error: `"${String(dish.name || 'Item')}" is currently unavailable and cannot be ordered.`,
            code: 'item_unavailable',
          },
          { status: 400 }
        );
      }
      const price = Math.max(1, Math.round(Number(dish.price || 0)));
      total += price * reqItem.quantity;
      orderItems.push({
        dishId: reqItem.dishId,
        name: String(dish.name || 'Dish'),
        price,
        quantity: reqItem.quantity,
        isVeg: Boolean(dish.isVeg ?? true),
        status: 'new',
        startedAt: null,
        readyAt: null,
      });
    }

    const now = Date.now();
    const rawCustomerName = parsed.data.customerName?.trim() || '';
    const customerFirstName = rawCustomerName ? getFirstName(rawCustomerName) : 'Walk-in';
    const amountPaise = Math.round(total * 100);

    const payment: OrderPaymentInfo = {
      method: 'cash',
      provider: 'counter_cash',
      status: 'cash_collected',
      merchantOrderId: null,
      gatewayOrderId: null,
      gatewayPaymentId: null,
      paymentSessionId: null,
      gatewayTransactionId: null,
      utr: null,
      amountPaise,
      ownerUpiSnapshot: null,
      collectedByStaffId: session.userId,
      collectedByStaffName: session.name,
      paidAt: now,
      merchantRefundId: null,
      refundId: null,
      refundState: null,
      refundedAt: null,
    };

    const orderRef = db.collection('orders').doc();
    const createdOrder = await db.runTransaction(async (tx) => {
      const orderNumber = await nextSequentialOrderNumberInTx(tx, db, session.truckId!);
      const record: Omit<OrderRecord, 'id'> = {
        orderNumber,
        truckId: session.truckId!,
        truckCode: String(truckData.truckCode || ''),
        truckName: String(truckData.name || 'BandiGo Truck'),
        customerId: null,
        customerFirstName,
        customerPhone: normalizedPhone,
        customerEmail: null,
        placedByStaffId: session.userId,
        items: orderItems,
        total,
        status: 'placed',
        note: parsed.data.note || '',
        createdAt: now,
        updatedAt: now,
        expiresAt: null,
        readyAt: null,
        collectedAt: null,
        customerNotifiedAt: null,
        placedByName: session.name,
        placedByRole: session.role,
        paymentMethod: 'cash',
        paymentStatus: 'paid',
        payment,
        lastActionByName: session.name,
        lastActionByRole: session.role,
        actionLog: [
          {
            action: 'cash_order_placed',
            fromStatus: null,
            toStatus: 'placed',
            performedByUserId: session.userId,
            performedByName: session.name,
            performedByRole: session.role,
            at: now,
          },
        ],
      };

      tx.set(orderRef, record);
      return { id: orderRef.id, ...record } satisfies OrderRecord;
    });

    return NextResponse.json(
      {
        ok: true,
        orderId: createdOrder.id,
        orderNumber: createdOrder.orderNumber,
        order: createdOrder,
      },
      { status: 201 }
    );
  } catch (err) {
    console.error('[CashOrders] POST error:', err);
    return NextResponse.json(
      { error: 'Unable to place cash order right now.' },
      { status: 500 }
    );
  }
}
