'use client';

import React, { useEffect, useState } from 'react';
import { useRouter } from 'next/navigation';
import { Icon } from './Icon';

interface MockPayClientProps {
  orderId: string;
  merchantOrderId: string;
  truckName: string;
  amountInr: number;
  ownerUpiSnapshot: string | null;
  expiresAt: number;
  status: string;
  isStaffOrder: boolean;
}

function formatCountdown(remainingMs: number): string {
  const totalSecs = Math.max(0, Math.ceil(remainingMs / 1000));
  const mins = Math.floor(totalSecs / 60);
  const secs = totalSecs % 60;
  return `${String(mins).padStart(2, '0')}:${String(secs).padStart(2, '0')}`;
}

export function MockPayClient({
  orderId,
  merchantOrderId,
  truckName,
  amountInr,
  ownerUpiSnapshot,
  expiresAt,
  status: initialStatus,
  isStaffOrder,
}: MockPayClientProps) {
  const router = useRouter();
  const [nowMs, setNowMs] = useState<number>(() => Date.now());
  const [busy, setBusy] = useState<'success' | 'late' | null>(null);
  const [error, setError] = useState<string | null>(null);

  useEffect(() => {
    const timer = window.setInterval(() => setNowMs(Date.now()), 1000);
    return () => window.clearInterval(timer);
  }, []);

  const remainingMs = Math.max(0, expiresAt - nowMs);
  const returnPath = isStaffOrder ? '/counter' : `/customer/orders/${orderId}`;

  const handleSimulate = async (simulateLate: boolean) => {
    if (busy) return;
    setBusy(simulateLate ? 'late' : 'success');
    setError(null);
    try {
      const res = await fetch('/api/orders/mock-confirm', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ merchantOrderId, simulateLate }),
      });
      const data = await res.json().catch(() => ({}));
      if (!res.ok) {
        setError(String(data.error || 'Simulation failed.'));
        setBusy(null);
        return;
      }
      router.replace(returnPath);
    } catch {
      setError('Network error. Please try again.');
      setBusy(null);
    }
  };

  return (
    <div className="min-h-[100dvh] bg-surface-container-low md:bg-warm-hero flex flex-col items-center justify-center p-5">
      <div className="w-full max-w-[420px] bg-white rounded-[20px] shadow-ambient border-2 border-primary/25 p-6 space-y-5">
        <div className="flex items-center justify-between gap-2">
          <span className="inline-flex items-center gap-1.5 px-3 py-1 rounded-full bg-amber-100 text-amber-900 border border-amber-300 font-caption text-caption font-bold uppercase">
            <Icon name="science" className="text-[15px]" />
            Mock UPI Checkout (Dev Only)
          </span>
          <span className="font-heading text-label font-bold text-primary tabular-nums">
            {formatCountdown(remainingMs)}
          </span>
        </div>

        <div className="text-center space-y-1 py-2">
          <p className="font-caption text-caption text-secondary uppercase tracking-wide">
            Paying {truckName}
          </p>
          <p className="font-display-lg text-[38px] font-extrabold text-on-surface tabular-nums">
            ₹{amountInr}
          </p>
          <p className="font-caption text-caption text-secondary break-all">
            UPI: <span className="font-semibold text-on-surface">{ownerUpiSnapshot || 'mock@bandigo'}</span>
          </p>
          <p className="font-caption text-[11px] text-secondary tabular-nums">
            Ref: {merchantOrderId}
          </p>
        </div>

        {initialStatus !== 'payment_pending' && (
          <div className="rounded-[12px] bg-surface-container-low border border-outline-variant p-3 text-center font-label text-label text-secondary">
            Current order status: <strong className="text-on-surface uppercase">{initialStatus}</strong>
          </div>
        )}

        {error && (
          <div
            role="alert"
            className="rounded-[12px] bg-error-tint border border-error/25 px-3.5 py-2.5 font-caption text-caption text-error"
          >
            {error}
          </div>
        )}

        <div className="space-y-3">
          <button
            type="button"
            disabled={busy !== null}
            onClick={() => void handleSimulate(false)}
            className="w-full min-h-[52px] px-4 rounded-[14px] bg-emerald-600 hover:bg-emerald-700 text-white font-label-lg text-label font-semibold flex items-center justify-center gap-2 shadow-sm disabled:opacity-60 transition"
          >
            <Icon name="check_circle" className="text-[20px]" />
            <span>
              {busy === 'success' ? 'Confirming…' : 'Simulate UPI Payment Success'}
            </span>
          </button>

          <button
            type="button"
            disabled={busy !== null}
            onClick={() => void handleSimulate(true)}
            className="w-full min-h-[48px] px-4 rounded-[14px] bg-amber-50 hover:bg-amber-100 border border-amber-300 text-amber-900 font-label text-label font-semibold flex items-center justify-center gap-2 disabled:opacity-60 transition"
          >
            <Icon name="schedule" className="text-[19px]" />
            <span>
              {busy === 'late'
                ? 'Processing auto-refund…'
                : 'Simulate Late Payment (After Expiry → Auto-Refund)'}
            </span>
          </button>

          <button
            type="button"
            disabled={busy !== null}
            onClick={() => router.replace(returnPath)}
            className="w-full min-h-[44px] rounded-[12px] border border-outline-variant text-secondary hover:text-on-surface font-label text-label font-medium transition"
          >
            Back to Order Status
          </button>
        </div>
      </div>
    </div>
  );
}
