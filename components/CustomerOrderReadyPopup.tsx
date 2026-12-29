'use client';

import React, { useCallback, useEffect, useState } from 'react';
import { usePathname } from 'next/navigation';
import { Icon } from './Icon';
import type { OrderItemEntry } from '@/lib/types';

interface ReadyCustomerOrder {
  id: string;
  orderNumber: string;
  truckName: string;
  truckCode: string;
  items: OrderItemEntry[];
  total: number;
  readyAt: number | null;
  createdAt: number;
}

export function CustomerOrderReadyPopup() {
  const pathname = usePathname();
  const [readyOrders, setReadyOrders] = useState<ReadyCustomerOrder[]>([]);
  const [isCustomer, setIsCustomer] = useState<boolean | null>(null);
  const [busyId, setBusyId] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);

  const checkReadyOrders = useCallback(async () => {
    try {
      const res = await fetch('/api/customer/orders/ready', { cache: 'no-store' });
      if (!res.ok) return;
      const data = (await res.json()) as {
        isCustomer?: boolean;
        orders?: ReadyCustomerOrder[];
      };
      setIsCustomer(Boolean(data.isCustomer));
      if (data.isCustomer && Array.isArray(data.orders)) {
        setReadyOrders(data.orders);
      } else {
        setReadyOrders([]);
      }
    } catch {
      // Silent retry on next poll
    }
  }, []);

  // Re-check whenever the customer navigates to another screen
  useEffect(() => {
    void checkReadyOrders();
  }, [pathname, checkReadyOrders]);

  // Poll every 4 seconds while signed in as a customer so Ready & Cashier Collected sync live
  useEffect(() => {
    if (isCustomer === false) return;

    const interval = window.setInterval(() => {
      if (document.visibilityState === 'visible') {
        void checkReadyOrders();
      }
    }, 4_000);

    const onVisibility = () => {
      if (document.visibilityState === 'visible') {
        void checkReadyOrders();
      }
    };
    document.addEventListener('visibilitychange', onVisibility);

    return () => {
      window.clearInterval(interval);
      document.removeEventListener('visibilitychange', onVisibility);
    };
  }, [isCustomer, checkReadyOrders]);

  const handleMarkCollected = async (orderId: string) => {
    if (busyId) return;
    setBusyId(orderId);
    setError(null);
    try {
      const res = await fetch(`/api/customer/orders/${encodeURIComponent(orderId)}/collect`, {
        method: 'POST',
      });
      const data = await res.json().catch(() => ({}));
      if (!res.ok) {
        setError(String(data.error || 'Could not confirm pickup. Please try again.'));
        await checkReadyOrders();
        return;
      }
      setReadyOrders((prev) => prev.filter((o) => o.id !== orderId));
    } catch {
      setError('Network error. Please try again.');
    } finally {
      setBusyId(null);
    }
  };

  if (readyOrders.length === 0) return null;

  const activeOrder = readyOrders[0];

  // Persistent modal: no close button, no backdrop dismiss.
  // Only closes when the customer clicks "Collected" OR the cashier marks it Collected.
  return (
    <div
      role="alertdialog"
      aria-modal="true"
      aria-labelledby="order-ready-title"
      className="fixed inset-0 z-[90] bg-black/55 backdrop-blur-[2px] flex items-center justify-center p-5"
    >
      <div className="w-full max-w-[380px] rounded-[20px] bg-white border-2 border-emerald-500 shadow-ambient p-6 space-y-5 text-center">
        <div className="w-16 h-16 rounded-full bg-emerald-100 text-emerald-700 flex items-center justify-center mx-auto animate-bounce">
          <Icon name="notifications_active" className="text-[34px]" />
        </div>

        <div className="space-y-1.5">
          <span className="inline-flex items-center gap-1.5 px-3 py-1 rounded-full bg-emerald-50 border border-emerald-200 text-emerald-800 font-caption text-caption font-bold uppercase">
            Order Ready
          </span>
          <h2
            id="order-ready-title"
            className="font-display-sm text-display-sm text-on-surface tabular-nums"
          >
            {activeOrder.orderNumber}
          </h2>
          <p className="font-body text-body text-secondary">
            Your order from <span className="font-semibold text-on-surface">{activeOrder.truckName}</span> is ready! Please pick it up at the counter.
          </p>
        </div>

        <div className="rounded-[12px] bg-surface-container-low border border-outline-variant p-3 text-left space-y-1.5 max-h-40 overflow-y-auto">
          {activeOrder.items.map((item, idx) => (
            <div
              key={`${item.dishId || item.name}-${idx}`}
              className="flex items-center justify-between gap-2 font-label text-label text-on-surface"
            >
              <span className="truncate">
                <span className="font-bold tabular-nums">{item.quantity}x</span> {item.name}
              </span>
              <span className="text-secondary tabular-nums shrink-0">
                ₹{item.price * item.quantity}
              </span>
            </div>
          ))}
        </div>

        {readyOrders.length > 1 && (
          <p className="font-caption text-caption text-secondary">
            + {readyOrders.length - 1} more order{readyOrders.length - 1 === 1 ? '' : 's'} ready for pickup
          </p>
        )}

        {error && (
          <p role="alert" className="font-caption text-caption text-error">
            {error}
          </p>
        )}

        <button
          type="button"
          disabled={busyId === activeOrder.id}
          onClick={() => void handleMarkCollected(activeOrder.id)}
          className="w-full min-h-[54px] px-5 rounded-[16px] bg-emerald-600 hover:bg-emerald-700 text-white font-label-lg text-body-lg font-semibold flex items-center justify-center gap-2 shadow-sm disabled:opacity-60 transition"
        >
          <Icon name="check_circle" className="text-[22px]" />
          <span>{busyId === activeOrder.id ? 'Updating…' : 'Collected'}</span>
        </button>

        <p className="font-caption text-[11px] text-secondary">
          Tap Collected once you receive your order at the counter.
        </p>
      </div>
    </div>
  );
}
