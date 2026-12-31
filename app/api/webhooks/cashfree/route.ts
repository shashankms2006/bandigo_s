import { NextRequest, NextResponse } from 'next/server';
import { getAdminDb } from '@/lib/firebase-admin';
import { confirmOrderPayment } from '@/lib/payment-confirm';
import { verifyCashfreeWebhookSignature } from '@/lib/payment-provider';

export const runtime = 'nodejs';

export async function POST(request: NextRequest) {
  try {
    const rawBody = await request.text();
    const timestamp = request.headers.get('x-webhook-timestamp');
    const signature = request.headers.get('x-webhook-signature');

    if (
      !verifyCashfreeWebhookSignature({
        rawBody,
        timestamp,
        signature,
      })
    ) {
      return NextResponse.json({ error: 'Invalid webhook signature.' }, { status: 401 });
    }

    const body = JSON.parse(rawBody) as {
      type?: string;
      data?: {
        order?: { order_id?: string };
        payment?: {
          cf_payment_id?: string | number;
          bank_reference?: string | null;
          payment_status?: string;
        };
        refund?: {
          cf_refund_id?: string | number;
          refund_id?: string;
          order_id?: string;
          refund_status?: string;
        };
      };
    };

    const eventType = String(body?.type || '').trim().toUpperCase();
    const db = getAdminDb();

    if (eventType === 'PAYMENT_SUCCESS_WEBHOOK') {
      const merchantOrderId = body?.data?.order?.order_id?.trim() || '';
      const gatewayPaymentId = body?.data?.payment?.cf_payment_id
        ? String(body.data.payment.cf_payment_id)
        : null;
      const utr =
        typeof body?.data?.payment?.bank_reference === 'string' &&
        body.data.payment.bank_reference.trim()
          ? body.data.payment.bank_reference.trim()
          : null;

      if (!merchantOrderId) {
        return NextResponse.json(
          { error: 'Missing data.order.order_id.' },
          { status: 400 }
        );
      }

      const snap = await db
        .collection('orders')
        .where('payment.merchantOrderId', '==', merchantOrderId)
        .limit(1)
        .get();

      if (snap.empty) {
        return NextResponse.json({ error: 'Order not found.' }, { status: 404 });
      }

      const result = await confirmOrderPayment({
        db,
        orderId: snap.docs[0].id,
        merchantOrderId,
        gatewayPaymentId,
        utr,
        actorName: 'Cashfree Webhook',
        actorRole: 'customer',
        actorUserId: 'webhook:cashfree',
      });

      return NextResponse.json(result);
    }

    if (eventType === 'REFUND_STATUS_WEBHOOK') {
      const refund = body?.data?.refund;
      const refundStatus = String(refund?.refund_status || '').toUpperCase();
      const merchantOrderId = refund?.order_id?.trim() || '';
      const merchantRefundId = refund?.refund_id?.trim() || '';
      const cfRefundId = refund?.cf_refund_id ? String(refund.cf_refund_id) : null;

      if (!merchantOrderId && !merchantRefundId) {
        return NextResponse.json({ ok: true, ignored: true });
      }

      const snap = merchantOrderId
        ? await db
            .collection('orders')
            .where('payment.merchantOrderId', '==', merchantOrderId)
            .limit(1)
            .get()
        : await db
            .collection('orders')
            .where('payment.merchantRefundId', '==', merchantRefundId)
            .limit(1)
            .get();

      if (!snap.empty && refundStatus === 'SUCCESS') {
        const now = Date.now();
        await snap.docs[0].ref.set(
          {
            updatedAt: now,
            payment: {
              status: 'refunded',
              refundState: 'COMPLETED',
              ...(cfRefundId ? { refundId: cfRefundId } : {}),
              refundedAt: now,
            },
          },
          { merge: true }
        );
      }

      return NextResponse.json({ ok: true, eventType, refundStatus });
    }

    return NextResponse.json({ ok: true, ignored: true });
  } catch (err) {
    console.error('[WebhookCashfree] POST error:', err);
    return NextResponse.json({ error: 'Webhook error.' }, { status: 500 });
  }
}
