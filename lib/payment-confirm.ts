import crypto from 'node:crypto';
import type { Firestore, Transaction } from 'firebase-admin/firestore';
import { getPaymentProvider } from './payment-provider';
import type { OrderActionEntry, OrderPaymentInfo, OrderStatus, UserRole } from './types';

export function generateOrderNumber(): string {
  return `BG-${crypto.randomInt(100, 999)}`;
}

/**
 * Atomically allocates the next sequential order number on `trucks/{truckId}`.
 * Example: BG-101, BG-102, ...
 */
export async function nextSequentialOrderNumberInTx(
  tx: Transaction,
  db: Firestore,
  truckId: string
): Promise<string> {
  const truckRef = db.collection('trucks').doc(truckId);
  const truckSnap = await tx.get(truckRef);
  const currentSeq = truckSnap.exists ? Number(truckSnap.data()?.orderSeq || 100) : 100;
  const nextSeq = Number.isFinite(currentSeq) && currentSeq >= 100 ? currentSeq + 1 : 101;
  tx.set(truckRef, { orderSeq: nextSeq }, { merge: true });
  return `BG-${nextSeq}`;
}

export interface ConfirmPaymentResult {
  ok: boolean;
  orderId: string;
  orderNumber: string | null;
  status: OrderStatus;
  gatewayPaymentId?: string | null;
  utr?: string | null;
  refundId?: string | null;
  refundedAt?: number | null;
  alreadyProcessed?: boolean;
  error?: string;
  httpStatus?: number;
}

/**
 * Atomically confirms a UPI payment inside a Firestore transaction.
 * - If status === 'payment_pending' and now <= expiresAt: assigns sequential orderNumber,
 *   saves gatewayPaymentId & utr, sets status='placed', payment.status='captured'.
 * - If status === 'expired' or now > expiresAt: marks status='expired_refunded',
 *   initiates 100% refund via provider outside tx, stores refundId & refundedAt.
 * - Idempotent if already 'placed' (or later) or 'expired_refunded'.
 */
export async function confirmOrderPayment(params: {
  db: Firestore;
  orderId: string;
  merchantOrderId?: string;
  gatewayPaymentId?: string | null;
  utr?: string | null;
  actorName?: string;
  actorRole?: UserRole;
  actorUserId?: string;
  forceLateExpiry?: boolean;
}): Promise<ConfirmPaymentResult> {
  const {
    db,
    orderId,
    merchantOrderId,
    gatewayPaymentId = null,
    utr = null,
    actorName = 'Cashfree Gateway',
    actorRole = 'customer',
    actorUserId = 'system',
    forceLateExpiry = false,
  } = params;

  const orderRef = db.collection('orders').doc(orderId);
  const now = Date.now();

  const txResult = await db.runTransaction(async (tx) => {
    const snap = await tx.get(orderRef);
    if (!snap.exists) {
      return { kind: 'not_found' as const };
    }

    const d = snap.data()!;
    const currentStatus = (d.status as OrderStatus) || 'payment_pending';
    const truckId = String(d.truckId || '');
    const payment = (d.payment as OrderPaymentInfo | undefined) ?? {
      method: 'upi' as const,
      provider: 'mock' as const,
      status: 'pending' as const,
      merchantOrderId: merchantOrderId || null,
      gatewayOrderId: null,
      gatewayPaymentId: null,
      paymentSessionId: null,
      gatewayTransactionId: null,
      utr: null,
      amountPaise: Math.round(Number(d.total || 0) * 100),
      ownerUpiSnapshot: null,
      collectedByStaffId: null,
      collectedByStaffName: null,
      paidAt: null,
      merchantRefundId: null,
      refundId: null,
      refundState: null,
      refundedAt: null,
    };

    if (merchantOrderId && payment.merchantOrderId && payment.merchantOrderId !== merchantOrderId) {
      return { kind: 'mismatch' as const };
    }

    // Idempotent handling if already confirmed
    if (
      currentStatus === 'placed' ||
      currentStatus === 'new' ||
      currentStatus === 'preparing' ||
      currentStatus === 'partially_ready' ||
      currentStatus === 'ready' ||
      currentStatus === 'collected' ||
      currentStatus === 'completed'
    ) {
      return {
        kind: 'already' as const,
        status: currentStatus,
        orderNumber: (d.orderNumber as string | null) ?? null,
        gatewayPaymentId: payment.gatewayPaymentId ?? null,
        utr: payment.utr ?? null,
        refundId: payment.refundId ?? null,
        refundedAt: payment.refundedAt ?? null,
      };
    }

    if (currentStatus === 'expired_refunded') {
      const canRetryFailedRefund =
        payment.refundState === 'FAILED' || payment.status === 'refund_failed';
      if (!canRetryFailedRefund) {
        return {
          kind: 'already' as const,
          status: currentStatus,
          orderNumber: null,
          gatewayPaymentId: payment.gatewayPaymentId ?? null,
          utr: payment.utr ?? null,
          refundId: payment.refundId ?? null,
          refundedAt: payment.refundedAt ?? null,
        };
      }
    }

    const expiresAt = typeof d.expiresAt === 'number' ? d.expiresAt : 0;
    const isExpired =
      forceLateExpiry ||
      currentStatus === 'expired' ||
      currentStatus === 'expired_refunded' ||
      (expiresAt > 0 && now > expiresAt);

    const prevLog = Array.isArray(d.actionLog)
      ? (d.actionLog as OrderActionEntry[])
      : [];

    const resolvedPaymentId =
      gatewayPaymentId || payment.gatewayPaymentId || `PAY_${now}`;
    const resolvedUtr = utr ?? payment.utr ?? null;

    if (isExpired) {
      if (
        payment.merchantRefundId &&
        (payment.refundState === 'PENDING' || payment.refundState === 'CONFIRMED')
      ) {
        return {
          kind: 'already' as const,
          status: 'expired_refunded' as OrderStatus,
          orderNumber: null,
          gatewayPaymentId: resolvedPaymentId,
          utr: resolvedUtr,
          refundId: payment.refundId ?? null,
          refundedAt: payment.refundedAt ?? null,
        };
      }

      const merchantRefundId = `REF_${crypto.randomBytes(6).toString('hex')}`;

      const updatedPayment: OrderPaymentInfo = {
        ...payment,
        status: 'refund_initiated',
        gatewayPaymentId: resolvedPaymentId,
        gatewayTransactionId: resolvedPaymentId,
        utr: resolvedUtr,
        merchantRefundId,
        refundState: 'PENDING',
        paidAt: payment.paidAt || now,
      };

      const logEntry: OrderActionEntry = {
        action: 'late_payment_refund_initiated',
        fromStatus: currentStatus,
        toStatus: 'expired_refunded',
        performedByUserId: actorUserId,
        performedByName: actorName,
        performedByRole: actorRole,
        at: now,
      };

      tx.update(orderRef, {
        status: 'expired_refunded',
        orderNumber: null,
        payment: updatedPayment,
        paymentStatus: 'paid',
        updatedAt: now,
        actionLog: [...prevLog.slice(-29), logEntry],
      });

      return {
        kind: 'needs_refund' as const,
        merchantOrderId: payment.merchantOrderId || merchantOrderId || orderId,
        gatewayPaymentId: resolvedPaymentId,
        merchantRefundId,
        amountPaise: payment.amountPaise || Math.round(Number(d.total || 0) * 100),
      };
    }

    // On-time confirmation -> atomically allocate sequential orderNumber & reveal to KDS/Counter
    const orderNumber =
      typeof d.orderNumber === 'string' && d.orderNumber.trim()
        ? d.orderNumber.trim()
        : truckId
        ? await nextSequentialOrderNumberInTx(tx, db, truckId)
        : generateOrderNumber();

    const updatedPayment: OrderPaymentInfo = {
      ...payment,
      status: 'captured',
      gatewayPaymentId: resolvedPaymentId,
      gatewayTransactionId: resolvedPaymentId,
      utr: resolvedUtr,
      paidAt: now,
    };

    const logEntry: OrderActionEntry = {
      action: 'payment_confirmed',
      fromStatus: currentStatus,
      toStatus: 'placed',
      performedByUserId: actorUserId,
      performedByName: actorName,
      performedByRole: actorRole,
      at: now,
    };

    tx.update(orderRef, {
      orderNumber,
      status: 'placed',
      payment: updatedPayment,
      paymentMethod: 'upi',
      paymentStatus: 'paid',
      updatedAt: now,
      lastActionByName: actorName,
      lastActionByRole: actorRole,
      actionLog: [...prevLog.slice(-29), logEntry],
    });

    return {
      kind: 'placed' as const,
      orderNumber,
      gatewayPaymentId: resolvedPaymentId,
      utr: resolvedUtr,
    };
  });

  if (txResult.kind === 'not_found') {
    return {
      ok: false,
      orderId,
      orderNumber: null,
      status: 'expired',
      error: 'Order not found.',
      httpStatus: 404,
    };
  }

  if (txResult.kind === 'mismatch') {
    return {
      ok: false,
      orderId,
      orderNumber: null,
      status: 'payment_pending',
      error: 'Merchant order ID mismatch.',
      httpStatus: 400,
    };
  }

  if (txResult.kind === 'already') {
    return {
      ok: true,
      orderId,
      orderNumber: txResult.orderNumber,
      status: txResult.status,
      gatewayPaymentId: txResult.gatewayPaymentId,
      utr: txResult.utr,
      refundId: txResult.refundId,
      refundedAt: txResult.refundedAt,
      alreadyProcessed: true,
    };
  }

  if (txResult.kind === 'placed') {
    return {
      ok: true,
      orderId,
      orderNumber: txResult.orderNumber,
      status: 'placed',
      gatewayPaymentId: txResult.gatewayPaymentId,
      utr: txResult.utr,
    };
  }

  // Late payment -> trigger 100% refund outside transaction
  let refundId: string | null = null;
  let refundedAt: number | null = null;
  try {
    const provider = getPaymentProvider();
    const refundResult = await provider.refundPayment({
      merchantOrderId: txResult.merchantOrderId,
      merchantRefundId: txResult.merchantRefundId,
      amountPaise: txResult.amountPaise,
    });
    refundId = refundResult.refundId;
    const isCompleted = refundResult.state === 'COMPLETED';
    const isFailed = refundResult.state === 'FAILED';
    refundedAt = isCompleted ? Date.now() : null;

    await orderRef.set(
      {
        status: 'expired_refunded',
        updatedAt: Date.now(),
        payment: {
          status: isCompleted
            ? 'refunded'
            : isFailed
            ? 'refund_failed'
            : 'refund_initiated',
          merchantRefundId: txResult.merchantRefundId,
          refundId,
          refundState: refundResult.state,
          refundedAt,
        },
      },
      { merge: true }
    );
  } catch (err) {
    console.error('[PaymentConfirm] Auto-refund call failed:', err);
    await orderRef
      .set(
        {
          updatedAt: Date.now(),
          payment: {
            status: 'refund_failed',
            refundState: 'FAILED',
          },
        },
        { merge: true }
      )
      .catch(() => {});
  }

  return {
    ok: true,
    orderId,
    orderNumber: null,
    status: 'expired_refunded',
    gatewayPaymentId: txResult.gatewayPaymentId,
    refundId,
    refundedAt,
  };
}

/**
 * Marks a payment_pending order as 'expired' if its deadline has passed.
 */
export async function expireOrderIfTimedOut(params: {
  db: Firestore;
  orderId: string;
  force?: boolean;
}): Promise<{ expired: boolean; status: OrderStatus }> {
  const { db, orderId, force = false } = params;
  const orderRef = db.collection('orders').doc(orderId);
  const now = Date.now();

  return db.runTransaction(async (tx) => {
    const snap = await tx.get(orderRef);
    if (!snap.exists) {
      return { expired: false, status: 'expired' as OrderStatus };
    }
    const d = snap.data()!;
    const currentStatus = (d.status as OrderStatus) || 'payment_pending';
    if (currentStatus !== 'payment_pending') {
      return { expired: currentStatus === 'expired', status: currentStatus };
    }

    const expiresAt = typeof d.expiresAt === 'number' ? d.expiresAt : 0;
    if (!force && expiresAt > 0 && now <= expiresAt) {
      return { expired: false, status: currentStatus };
    }

    const prevLog = Array.isArray(d.actionLog)
      ? (d.actionLog as OrderActionEntry[])
      : [];
    const logEntry: OrderActionEntry = {
      action: 'payment_expired',
      fromStatus: currentStatus,
      toStatus: 'expired',
      performedByUserId: 'system',
      performedByName: 'System',
      performedByRole: 'customer',
      at: now,
    };

    tx.update(orderRef, {
      status: 'expired',
      updatedAt: now,
      paymentStatus: 'pending',
      'payment.status': 'failed',
      actionLog: [...prevLog.slice(-29), logEntry],
    });

    return { expired: true, status: 'expired' as OrderStatus };
  });
}
