'use client';

import { useCallback, useEffect, useRef, useState } from 'react';
import type { OrderItemEntry, OrderPaymentInfo, OrderStatus } from './types';

export interface OrderStatusResponse {
  id: string;
  orderNumber: string | null;
  truckCode: string;
  truckName: string;
  customerFirstName: string;
  customerPhone?: string | null;
  items: OrderItemEntry[];
  total: number;
  status: OrderStatus;
  createdAt: number;
  updatedAt: number;
  expiresAt: number | null;
  readyAt: number | null;
  collectedAt: number | null;
  paymentMethod: string;
  payment: OrderPaymentInfo | null;
}

export function useOrderPaymentStatus(orderId: string | undefined) {
  const [order, setOrder] = useState<OrderStatusResponse | null>(null);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const [nowMs, setNowMs] = useState<number>(() => Date.now());

  const expiredTriggeredRef = useRef(false);

  const loadStatus = useCallback(async () => {
    if (!orderId) return null;
    try {
      const res = await fetch(`/api/orders/${encodeURIComponent(orderId)}/status`, {
        cache: 'no-store',
      });
      const data = await res.json().catch(() => ({}));
      if (!res.ok) {
        setError(String(data.error || 'Unable to load order status.'));
        return null;
      }
      const parsed = data as OrderStatusResponse;
      setOrder(parsed);
      setError(null);
      return parsed;
    } catch {
      setError('Network error while checking order status.');
      return null;
    } finally {
      setLoading(false);
      setNowMs(Date.now());
    }
  }, [orderId]);

  useEffect(() => {
    void loadStatus();
  }, [loadStatus]);

  // Live 1s countdown clock
  useEffect(() => {
    const tick = window.setInterval(() => setNowMs(Date.now()), 1_000);
    return () => window.clearInterval(tick);
  }, []);

  // Poll every 2.5s while payment_pending, every 5s once placed
  useEffect(() => {
    if (!order || !orderId) return;

    const isTerminal =
      order.status === 'expired' ||
      (order.status === 'expired_refunded' &&
        order.payment?.status !== 'refund_initiated') ||
      order.status === 'collected' ||
      order.status === 'completed';

    if (isTerminal) return;

    const delayMs = order.status === 'payment_pending' ? 2_500 : 5_000;
    const timer = window.setInterval(() => {
      if (document.visibilityState === 'visible') {
        void loadStatus();
      }
    }, delayMs);

    return () => window.clearInterval(timer);
  }, [order, orderId, loadStatus]);

  // Explicitly trigger expire API once countdown hits 00:00
  useEffect(() => {
    if (
      order &&
      order.status === 'payment_pending' &&
      order.expiresAt &&
      nowMs > order.expiresAt &&
      !expiredTriggeredRef.current
    ) {
      expiredTriggeredRef.current = true;
      fetch(`/api/orders/${encodeURIComponent(order.id)}/expire`, {
        method: 'POST',
      })
        .then(() => void loadStatus())
        .catch(() => {});
    }
  }, [order, nowMs, loadStatus]);

  return { order, loading, error, nowMs, refresh: loadStatus };
}
