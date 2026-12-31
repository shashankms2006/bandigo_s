'use client';

import React, { useEffect, useRef } from 'react';
import Link from 'next/link';
import { useParams, useRouter } from 'next/navigation';
import { Icon } from '@/components/Icon';
import { showOrderToast } from '@/components/OrderStatusToast';
import { getOrderStatusBadgeClass, getOrderStatusLabel } from '@/lib/orders';
import { useOrderPaymentStatus } from '@/lib/useOrderPaymentStatus';

function formatMMSS(remainingMs: number): string {
  const totalSecs = Math.max(0, Math.ceil(remainingMs / 1000));
  const mins = Math.floor(totalSecs / 60);
  const secs = totalSecs % 60;
  return `${String(mins).padStart(2, '0')}:${String(secs).padStart(2, '0')}`;
}

export default function CustomerOrderStatusPage() {
  const params = useParams<{ id: string }>();
  const router = useRouter();
  const orderId = params?.id;

  const { order, loading, error, nowMs } = useOrderPaymentStatus(orderId);
  const toastedStatusRef = useRef<string | null>(null);

  // Show a 3-second toast popup when an order confirms as placed or expires/refunds
  useEffect(() => {
    if (!order) return;
    if (toastedStatusRef.current === order.status) return;

    if (order.status === 'placed' && order.orderNumber) {
      toastedStatusRef.current = order.status;
      showOrderToast({
        kind: 'success',
        title: `Order ${order.orderNumber} placed!`,
        subtitle: 'Waiting for the kitchen to start preparing.',
        durationMs: 3000,
      });
    } else if (order.status === 'expired' || order.status === 'expired_refunded') {
      toastedStatusRef.current = order.status;
      showOrderToast({
        kind: 'error',
        title:
          order.status === 'expired_refunded'
            ? 'Payment late — auto-refund initiated'
            : 'Payment time exceeded',
        subtitle: 'Please place a fresh order and complete payment.',
        durationMs: 4000,
      });
    }
  }, [order]);

  const handleReorderItems = () => {
    if (!order) return;
    try {
      const cartMap: Record<string, number> = {};
      for (const item of order.items) {
        if (item.dishId) {
          cartMap[item.dishId] = (cartMap[item.dishId] || 0) + item.quantity;
        }
      }
      window.sessionStorage.setItem(
        `bandigo_reorder_${order.truckCode}`,
        JSON.stringify(cartMap)
      );
    } catch {
      // Ignore storage error
    }
    router.push(`/t/${encodeURIComponent(order.truckCode)}`);
  };

  const remainingMs =
    order?.status === 'payment_pending' && order.expiresAt
      ? Math.max(0, order.expiresAt - nowMs)
      : 0;

  return (
    <div className="min-h-[100dvh] bg-surface-container-low md:bg-warm-hero flex flex-col items-center justify-center p-5">
      <div className="w-full max-w-[420px] bg-white rounded-[20px] shadow-ambient border border-outline-variant p-6 space-y-5">
        {/* Header */}
        <div className="flex items-center justify-between gap-2">
          <Link
            href="/customer"
            className="inline-flex items-center gap-1.5 font-label text-label font-semibold text-on-surface hover:text-primary transition"
          >
            <Icon name="arrow_back" className="text-[20px]" />
            <span>Home</span>
          </Link>
          {order?.truckCode && (
            <Link
              href={`/t/${encodeURIComponent(order.truckCode)}`}
              className="font-caption text-caption font-semibold text-primary hover:underline"
            >
              View Menu
            </Link>
          )}
        </div>

        {loading ? (
          <div className="py-12 text-center">
            <span className="font-body text-label text-secondary">Loading order…</span>
          </div>
        ) : error || !order ? (
          <div className="py-8 text-center space-y-3">
            <Icon name="error_outline" className="text-[36px] text-error mx-auto" />
            <p className="font-body text-label text-error">{error || 'Order not found.'}</p>
            <Link
              href="/customer"
              className="inline-flex min-h-[44px] px-5 rounded-[12px] bg-primary text-white font-label-lg text-label items-center justify-center"
            >
              Back to Home
            </Link>
          </div>
        ) : (
          <>
            {/* Status Banner */}
            {order.status === 'payment_pending' && (
              <div className="rounded-[14px] bg-amber-50 border-2 border-amber-300 p-4 text-center space-y-2">
                <p className="font-caption text-caption font-bold uppercase text-amber-800">
                  Awaiting UPI Payment
                </p>
                <p className="font-display-lg text-[36px] font-extrabold text-amber-900 tabular-nums">
                  {formatMMSS(remainingMs)}
                </p>
                <p className="font-caption text-caption text-amber-800">
                  Complete your UPI payment before 00:00 to send this order to the kitchen.
                </p>
                {order.payment?.provider === 'mock' && order.payment.merchantOrderId && (
                  <Link
                    href={`/pay/mock/${encodeURIComponent(order.payment.merchantOrderId)}`}
                    className="mt-1 inline-flex min-h-[44px] px-4 rounded-[12px] bg-primary hover:bg-primary-pressed text-white font-label-lg text-label items-center justify-center gap-1.5"
                  >
                    <Icon name="payments" className="text-[18px]" />
                    <span>Open Payment Page</span>
                  </Link>
                )}
              </div>
            )}

            {(order.status === 'expired' || order.status === 'expired_refunded') && (
              <div className="rounded-[14px] bg-red-50 border-2 border-red-200 p-4 text-center space-y-2.5">
                <Icon name="timer_off" className="text-[32px] text-red-600 mx-auto" />
                <p className="font-heading text-body-lg font-bold text-red-900">
                  {order.status === 'expired_refunded'
                    ? 'Payment Received Late — Auto-Refunded'
                    : 'Payment Time Exceeded'}
                </p>
                <p className="font-body text-label text-red-800">
                  {order.status === 'expired_refunded'
                    ? 'Your payment arrived after the order deadline, so it was not sent to the kitchen. A 100% refund has been triggered.'
                    : 'Payment time exceeded. Please place a fresh order and complete a new payment.'}
                </p>
                {order.status === 'expired_refunded' && order.payment?.refundId && (
                  <p className="font-caption text-caption text-red-900 font-semibold tabular-nums">
                    Refund ID: {order.payment.refundId}
                  </p>
                )}
                <button
                  type="button"
                  onClick={handleReorderItems}
                  className="w-full min-h-[48px] px-4 rounded-[12px] bg-primary hover:bg-primary-pressed text-white font-label-lg text-label font-semibold transition"
                >
                  Place Fresh Order (Restore Cart)
                </button>
              </div>
            )}

            {order.status !== 'payment_pending' &&
              order.status !== 'expired' &&
              order.status !== 'expired_refunded' && (
                <div className="rounded-[14px] bg-emerald-50 border border-emerald-300 p-4 text-center space-y-1.5">
                  <span
                    className={`inline-flex px-3 py-0.5 rounded-full font-caption text-caption font-semibold ${
                      order.status === 'placed' || order.status === 'new'
                        ? 'bg-blue-50 text-blue-800 border border-blue-200'
                        : getOrderStatusBadgeClass(order.status)
                    }`}
                  >
                    {order.status === 'placed' || order.status === 'new'
                      ? 'Order Placed · Waiting for Kitchen'
                      : getOrderStatusLabel(order.status)}
                  </span>
                  <h1 className="font-display-sm text-display-sm text-emerald-950 tabular-nums">
                    {order.orderNumber || 'Confirmed'}
                  </h1>
                  <p className="font-caption text-caption text-emerald-800">
                    {order.truckName} · Payment confirmed
                  </p>
                </div>
              )}

            {/* Itemized Summary */}
            <div className="border-t border-b border-outline-variant py-3 space-y-2">
              <p className="font-caption text-caption font-semibold uppercase text-secondary">
                Order Items
              </p>
              {order.items.map((item, idx) => (
                <div
                  key={`${item.dishId}-${idx}`}
                  className="flex items-center justify-between gap-2 font-label text-label"
                >
                  <span className="text-on-surface">
                    <span className="font-bold tabular-nums">{item.quantity}x</span> {item.name}
                  </span>
                  <span className="font-semibold tabular-nums">₹{item.price * item.quantity}</span>
                </div>
              ))}
              <div className="flex items-center justify-between pt-2 border-t border-outline-variant/60">
                <span className="font-heading text-body-lg font-bold">Total</span>
                <span className="font-heading text-heading font-bold text-primary tabular-nums">
                  ₹{order.total}
                </span>
              </div>
            </div>

            {/* Payment Receipt Details */}
            {order.payment && (
              <div className="rounded-[12px] bg-surface-container-low border border-outline-variant p-3.5 space-y-1 font-caption text-caption">
                <div className="flex justify-between gap-2">
                  <span className="text-secondary">Payment Method</span>
                  <span className="font-semibold uppercase text-on-surface">
                    {order.payment.method}
                  </span>
                </div>
                <div className="flex justify-between gap-2">
                  <span className="text-secondary">Payment Status</span>
                  <span className="font-semibold uppercase text-on-surface">
                    {order.payment.status.replaceAll('_', ' ')}
                  </span>
                </div>
                {order.payment.utr && (
                  <div className="flex justify-between gap-2">
                    <span className="text-secondary">UTR / Bank Ref</span>
                    <span className="font-medium text-on-surface tabular-nums truncate max-w-[180px]">
                      {order.payment.utr}
                    </span>
                  </div>
                )}
                {order.payment.gatewayPaymentId && (
                  <div className="flex justify-between gap-2">
                    <span className="text-secondary">Payment ID</span>
                    <span className="font-medium text-on-surface tabular-nums truncate max-w-[180px]">
                      {order.payment.gatewayPaymentId}
                    </span>
                  </div>
                )}
              </div>
            )}
          </>
        )}
      </div>
    </div>
  );
}
