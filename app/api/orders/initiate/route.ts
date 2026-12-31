import crypto from 'node:crypto';
import { NextRequest, NextResponse } from 'next/server';
import { z } from 'zod';
import { getAdminDb } from '@/lib/firebase-admin';
import { requireReverification, requireSession } from '@/lib/auth-server';
import { getFirstName } from '@/lib/pin';
import { normalizeIndianPhone } from '@/lib/phone';
import { canCreateStaffOrder } from '@/lib/roles';
import { normalizeTruckCode } from '@/lib/truck-validation';
import { getPaymentProvider, getPaymentTimeoutSeconds } from '@/lib/payment-provider';
import type { OrderItemEntry, OrderPaymentInfo, OrderRecord } from '@/lib/types';

export const runtime = 'nodejs';

const initiateSchema = z.object({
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
  customerName: z.string().trim().max(60).optional(),
  customerPhone: z.string().trim().max(20).optional(),
  customerEmail: z.string().trim().max(120).optional(),
});

export async function POST(request: NextRequest) {
  try {
    const auth = await requireSession(request);
    if (auth.error) return auth.error;
    const { session } = auth;

    // Customers must re-verify (password or OTP) before initiating UPI payment
    if (session.role === 'customer') {
      const reverifyErr = await requireReverification(request, session.userId);
      if (reverifyErr) return reverifyErr;
    } else if (!canCreateStaffOrder(session.role)) {
      return NextResponse.json(
        { error: 'Your role cannot initiate UPI orders.' },
        { status: 403 }
      );
    }

    const raw = await request.json().catch(() => null);
    const parsed = initiateSchema.safeParse(raw);
    if (!parsed.success) {
      return NextResponse.json(
        { error: parsed.error.issues[0]?.message || 'Invalid order items.' },
        { status: 400 }
      );
    }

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

    if (truckData.isOnline === false) {
      return NextResponse.json(
        {
          error: 'Truck is closed. Orders are disabled until the truck opens.',
          code: 'truck_closed',
        },
        { status: 409 }
      );
    }

    const isUpiEnabled = Boolean(truckData.upiEnabled);
    const configuredProvider = (
      process.env.PAYMENT_PROVIDER ||
      (process.env.NODE_ENV === 'production' ? 'cashfree' : 'mock')
    )
      .trim()
      .toLowerCase();

    if (!isUpiEnabled && configuredProvider === 'cashfree') {
      return NextResponse.json(
        { error: 'This truck has not enabled UPI payments yet.' },
        { status: 409 }
      );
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
    const timeoutSeconds = getPaymentTimeoutSeconds();
    const expiresAt = now + timeoutSeconds * 1000;
    const expiresAtIso = new Date(expiresAt).toISOString();
    const amountPaise = Math.round(total * 100);
    const orderRef = db.collection('orders').doc();
    const merchantOrderId = `BG_${orderRef.id.slice(0, 10)}_${crypto.randomBytes(3).toString('hex')}`;

    const rawCustomerName = parsed.data.customerName?.trim() || '';
    const customerFirstName =
      session.role === 'customer'
        ? getFirstName(session.name)
        : rawCustomerName
        ? getFirstName(rawCustomerName)
        : 'Walk-in';
    const customerEmail = parsed.data.customerEmail?.trim() || null;

    // Always return to the exact same origin/host where the user's session cookie lives
    const forwardedProto = request.headers.get('x-forwarded-proto')?.split(',')[0]?.trim();
    const forwardedHost = request.headers.get('x-forwarded-host')?.split(',')[0]?.trim();
    const requestOrigin =
      forwardedProto && forwardedHost
        ? `${forwardedProto}://${forwardedHost}`
        : request.nextUrl.origin;
    const configuredOrigin = process.env.NEXT_PUBLIC_APP_URL?.trim().replace(/\/$/, '') || '';
    const notifyOrigin = configuredOrigin || requestOrigin;

    const returnBasePath =
      session.role === 'customer'
        ? `/customer/orders/${orderRef.id}`
        : `/counter?payment_order_id=${encodeURIComponent(orderRef.id)}`;
    const returnUrl = `${requestOrigin}${returnBasePath}${
      returnBasePath.includes('?') ? '&' : '?'
    }cf_order_id=${encodeURIComponent(merchantOrderId)}`;
    const notifyUrl = `${notifyOrigin}/api/webhooks/cashfree`;

    const provider = getPaymentProvider();
    const initResult = await provider.initiateUpiPayment({
      merchantOrderId,
      amountPaise,
      expiresAtIso,
      customerId: session.role === 'customer' ? session.userId : 'walkin',
      customerName: customerFirstName,
      customerPhone: normalizedPhone,
      customerEmail,
      returnUrl,
      notifyUrl,
    });

    const payment: OrderPaymentInfo = {
      method: 'upi',
      provider: initResult.provider,
      status: 'pending',
      merchantOrderId,
      gatewayOrderId: initResult.gatewayOrderId,
      gatewayPaymentId: null,
      paymentSessionId: initResult.paymentSessionId,
      gatewayTransactionId: null,
      utr: null,
      amountPaise,
      ownerUpiSnapshot: typeof truckData.upiId === 'string' ? truckData.upiId : null,
      collectedByStaffId: session.role === 'customer' ? null : session.userId,
      collectedByStaffName: session.role === 'customer' ? null : session.name,
      paidAt: null,
      merchantRefundId: null,
      refundId: null,
      refundState: null,
      refundedAt: null,
    };

    const truckName = String(truckData.name || 'BandiGo Truck');
    const record: Omit<OrderRecord, 'id'> = {
      orderNumber: null, // Strictly null until payment confirms on time
      truckId,
      truckCode: String(truckData.truckCode || code),
      truckName,
      customerId: session.role === 'customer' ? session.userId : null,
      customerFirstName,
      customerPhone: normalizedPhone,
      customerEmail,
      placedByStaffId: session.role === 'customer' ? null : session.userId,
      items: orderItems,
      total,
      status: 'payment_pending',
      note: parsed.data.note || '',
      createdAt: now,
      updatedAt: now,
      expiresAt,
      readyAt: null,
      collectedAt: null,
      customerNotifiedAt: null,
      placedByName: session.name,
      placedByRole: session.role,
      paymentMethod: 'upi',
      paymentStatus: 'pending',
      payment,
      lastActionByName: session.name,
      lastActionByRole: session.role,
      actionLog: [
        {
          action: 'upi_initiated',
          fromStatus: null,
          toStatus: 'payment_pending',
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
        orderId: orderRef.id,
        merchantOrderId,
        gatewayOrderId: initResult.gatewayOrderId,
        paymentSessionId: initResult.paymentSessionId,
        redirectUrl: initResult.redirectUrl || null,
        expiresAt,
        provider: initResult.provider,
      },
      { status: 201 }
    );
  } catch (err) {
    console.error('[OrdersInitiate] POST error:', err);
    return NextResponse.json(
      { error: 'Unable to initiate UPI payment right now.' },
      { status: 500 }
    );
  }
}
