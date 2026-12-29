import crypto from 'node:crypto';
import { NextRequest, NextResponse } from 'next/server';
import { z } from 'zod';
import { getAdminDb } from '@/lib/firebase-admin';
import { requireReverification, requireSession } from '@/lib/auth-server';
import { getFirstName } from '@/lib/pin';
import { canCreateStaffOrder } from '@/lib/roles';
import { normalizeTruckCode } from '@/lib/truck-validation';
import type { OrderItemEntry, OrderRecord } from '@/lib/types';

export const runtime = 'nodejs';

const createOrderSchema = z.object({
  truckCode: z.string().trim().min(3).max(20),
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
  paymentMethod: z.enum(['cash', 'upi', 'card', 'online']).optional(),
});

export async function POST(request: NextRequest) {
  try {
    const auth = await requireSession(request);
    if (auth.error) return auth.error;
    const { session } = auth;

    // Customers must re-verify (password or OTP) before payment/checkout
    if (session.role === 'customer') {
      const reverifyErr = await requireReverification(request, session.userId);
      if (reverifyErr) return reverifyErr;
    } else if (!canCreateStaffOrder(session.role)) {
      return NextResponse.json(
        { error: 'Your role cannot create counter orders.' },
        { status: 403 }
      );
    }

    const raw = await request.json().catch(() => null);
    const parsed = createOrderSchema.safeParse(raw);
    if (!parsed.success) {
      return NextResponse.json(
        { error: parsed.error.issues[0]?.message || 'Invalid order items.' },
        { status: 400 }
      );
    }

    const code = normalizeTruckCode(parsed.data.truckCode);
    const db = getAdminDb();

    const truckSnap = await db
      .collection('trucks')
      .where('truckCode', '==', code)
      .limit(1)
      .get();

    if (truckSnap.empty) {
      return NextResponse.json({ error: 'Truck not found.' }, { status: 404 });
    }

    const truckDoc = truckSnap.docs[0];
    const truckData = truckDoc.data();
    const truckId = truckDoc.id;

    if (session.role !== 'customer' && session.truckId !== truckId) {
      return NextResponse.json({ error: 'Forbidden.' }, { status: 403 });
    }

    const menuSnap = await db
      .collection('menus')
      .where('truckId', '==', truckId)
      .get();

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
      const lineTotal = price * reqItem.quantity;
      total += lineTotal;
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
    const orderNumber = `BG-${crypto.randomInt(100, 999)}`;
    const customerFirstName =
      session.role === 'customer'
        ? getFirstName(session.name)
        : parsed.data.note?.trim() || 'Walk-in';

    const resolvedPaymentMethod =
      parsed.data.paymentMethod || (session.role === 'customer' ? 'online' : 'cash');

    const orderRef = db.collection('orders').doc();
    const record: Omit<OrderRecord, 'id'> = {
      orderNumber,
      truckId,
      truckCode: String(truckData.truckCode || code),
      truckName: String(truckData.name || 'BandiGo Truck'),
      customerId: session.role === 'customer' ? session.userId : null,
      customerFirstName,
      items: orderItems,
      total,
      status: 'new',
      note: parsed.data.note || '',
      createdAt: now,
      updatedAt: now,
      readyAt: null,
      collectedAt: null,
      customerNotifiedAt: null,
      placedByName: session.name,
      placedByRole: session.role,
      paymentMethod: resolvedPaymentMethod,
      paymentStatus: 'paid',
      lastActionByName: session.name,
      lastActionByRole: session.role,
      actionLog: [
        {
          action: 'created',
          fromStatus: null,
          toStatus: 'new',
          performedByUserId: session.userId,
          performedByName: session.name,
          performedByRole: session.role,
          at: now,
        },
      ],
    };

    await orderRef.set(record);

    return NextResponse.json(
      {
        ok: true,
        order: { id: orderRef.id, ...record } satisfies OrderRecord,
      },
      { status: 201 }
    );
  } catch (err) {
    console.error('[Orders] POST error:', err);
    return NextResponse.json(
      { error: 'Unable to place order right now. Please try again.' },
      { status: 500 }
    );
  }
}
