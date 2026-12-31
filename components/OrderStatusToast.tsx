'use client';

import React, { useEffect, useState } from 'react';
import { Icon } from './Icon';

export interface OrderToastDetail {
  kind: 'success' | 'error' | 'info';
  title: string;
  subtitle?: string;
  durationMs?: number;
}

const ORDER_TOAST_EVENT = 'bandigo:order-toast';

export function showOrderToast(detail: OrderToastDetail) {
  if (typeof window === 'undefined' || !detail.title) return;
  window.dispatchEvent(new CustomEvent<OrderToastDetail>(ORDER_TOAST_EVENT, { detail }));
}

export function OrderStatusToast() {
  const [toast, setToast] = useState<OrderToastDetail | null>(null);

  useEffect(() => {
    let timer: number | null = null;

    const handler = (event: Event) => {
      const custom = event as CustomEvent<OrderToastDetail>;
      if (!custom.detail?.title) return;
      setToast(custom.detail);
      if (timer) window.clearTimeout(timer);
      const duration =
        typeof custom.detail.durationMs === 'number' && custom.detail.durationMs > 0
          ? custom.detail.durationMs
          : 3000;
      timer = window.setTimeout(() => {
        setToast(null);
      }, duration);
    };

    window.addEventListener(ORDER_TOAST_EVENT, handler);
    return () => {
      window.removeEventListener(ORDER_TOAST_EVENT, handler);
      if (timer) window.clearTimeout(timer);
    };
  }, []);

  if (!toast) return null;

  const isError = toast.kind === 'error';
  const isSuccess = toast.kind === 'success';

  return (
    <div
      role="status"
      aria-live="polite"
      className={`fixed top-4 left-1/2 -translate-x-1/2 z-[110] w-[calc(100%-2rem)] max-w-[380px] rounded-[14px] shadow-ambient px-4 py-3 flex items-center gap-3 border ${
        isError
          ? 'bg-red-700 border-red-800 text-white'
          : isSuccess
          ? 'bg-emerald-700 border-emerald-800 text-white'
          : 'bg-[#1C1C1C] border-black text-white'
      }`}
    >
      <Icon
        name={isError ? 'error' : isSuccess ? 'check_circle' : 'info'}
        className="text-[22px] shrink-0"
      />
      <div className="min-w-0 flex-1">
        <p className="font-heading text-label-lg font-bold leading-tight truncate">
          {toast.title}
        </p>
        {toast.subtitle && (
          <p className="font-caption text-caption text-white/85 truncate mt-0.5">
            {toast.subtitle}
          </p>
        )}
      </div>
      <button
        type="button"
        onClick={() => setToast(null)}
        aria-label="Dismiss message"
        className="text-white/80 hover:text-white shrink-0"
      >
        <Icon name="close" className="text-[18px]" />
      </button>
    </div>
  );
}
