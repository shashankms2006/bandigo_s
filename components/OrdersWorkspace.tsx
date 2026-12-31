'use client';

import React, { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { useRouter } from 'next/navigation';
import { Icon } from '@/components/Icon';
import { LanguageSwitcher } from '@/components/LanguageSwitcher';
import { StaffIdleGuard } from '@/components/StaffIdleGuard';
import { StaffNavTabs } from '@/components/StaffNavTabs';
import { showOrderToast } from '@/components/OrderStatusToast';
import { useI18n } from '@/lib/i18n';
import {
  getEffectiveItemStatus,
  getGraceRemainingLabel,
  getOrderStatusBadgeClass,
  getOrderStatusLabel,
  getOrderTimeStyle,
  groupOrdersByItemFIFO,
  isCollectedStatus,
  isItemVisibleOnKds,
  isOrderVisibleOnCashierPickup,
  isOrderVisibleOnKds,
} from '@/lib/orders';
import { canCompleteOrder, isStaffRole } from '@/lib/roles';
import type { OrderItemStatus, OrderRecord, StaffRole } from '@/lib/types';

type OrdersViewMode = 'list' | 'item';
type CashierSubTab = 'pickup' | 'history';
type HistoryStatusFilter = 'all' | 'pending' | 'ready' | 'collected';

interface OrdersWorkspaceProps {
  station: 'counter' | 'kitchen';
}

function formatClockTime(ts: number | null | undefined): string {
  if (!ts || !Number.isFinite(ts) || ts <= 0) return '—';
  try {
    return new Date(ts).toLocaleTimeString([], {
      hour: '2-digit',
      minute: '2-digit',
      hour12: false,
    });
  } catch {
    return '—';
  }
}

function formatFullTimestamp(ts: number | null | undefined): string {
  if (!ts || !Number.isFinite(ts) || ts <= 0) return '—';
  try {
    return new Date(ts).toLocaleString([], {
      day: '2-digit',
      month: 'short',
      year: 'numeric',
      hour: '2-digit',
      minute: '2-digit',
      second: '2-digit',
      hour12: false,
    });
  } catch {
    return '—';
  }
}

function toDateInputValue(ts: number): string {
  if (!ts || !Number.isFinite(ts) || ts <= 0) return '';
  const d = new Date(ts);
  const year = d.getFullYear();
  const month = String(d.getMonth() + 1).padStart(2, '0');
  const day = String(d.getDate()).padStart(2, '0');
  return `${year}-${month}-${day}`;
}

export function OrdersWorkspace({ station }: OrdersWorkspaceProps) {
  const router = useRouter();
  const { t } = useI18n();

  const defaultRole: StaffRole = station === 'kitchen' ? 'cook' : 'cashier';
  const [role, setRole] = useState<StaffRole>(defaultRole);
  const [staffName, setStaffName] = useState('');
  const [truckName, setTruckName] = useState('');
  const [truckCode, setTruckCode] = useState('');
  const [orders, setOrders] = useState<OrderRecord[]>([]);
  const [loading, setLoading] = useState(true);
  const [viewMode, setViewMode] = useState<OrdersViewMode>(
    station === 'kitchen' ? 'item' : 'list'
  );
  const [busyKeys, setBusyKeys] = useState<Set<string>>(() => new Set());
  const [actionError, setActionError] = useState<string | null>(null);
  const [editingNoteId, setEditingNoteId] = useState<string | null>(null);
  const [noteInput, setNoteInput] = useState('');
  const [signingOut, setSigningOut] = useState(false);
  const [nowMs, setNowMs] = useState<number>(() => Date.now());

  // Cashier sub-tab, visual alert toast, newly-ready card highlight, and history filters
  const [cashierTab, setCashierTab] = useState<CashierSubTab>('pickup');
  const [toastMessages, setToastMessages] = useState<
    Array<{ id: string; orderNumber: string; text: string }>
  >([]);
  const [highlightedOrderIds, setHighlightedOrderIds] = useState<Set<string>>(() => new Set());
  const prevReadyIdsRef = useRef<Set<string> | null>(null);

  const [historySearch, setHistorySearch] = useState('');
  const [historyStatus, setHistoryStatus] = useState<HistoryStatusFilter>('all');
  const [historyDate, setHistoryDate] = useState('');
  const [selectedOrder, setSelectedOrder] = useState<OrderRecord | null>(null);

  const loadData = useCallback(async () => {
    try {
      const [statusRes, ordersRes] = await Promise.all([
        fetch('/api/truck/status', { cache: 'no-store' }),
        fetch('/api/staff/orders', { cache: 'no-store' }),
      ]);
      if (statusRes.ok) {
        const s = await statusRes.json();
        setTruckName(String(s.name || ''));
        setTruckCode(String(s.truckCode || ''));
        setStaffName(String(s.user?.name || ''));
        if (isStaffRole(s.user?.role)) {
          setRole(s.user.role);
        }
      }
      if (ordersRes.ok) {
        const o = await ordersRes.json();
        if (Array.isArray(o.orders)) {
          const nextOrders = o.orders as OrderRecord[];
          setOrders(nextOrders);

          // Track newly-arrived Ready orders for Cashier visual alerts & toast
          if (station === 'counter') {
            const currentReadyIds = new Set(
              nextOrders.filter((ord) => ord.status === 'ready').map((ord) => ord.id)
            );
            if (prevReadyIdsRef.current !== null) {
              const newlyReady = nextOrders.filter(
                (ord) => ord.status === 'ready' && !prevReadyIdsRef.current!.has(ord.id)
              );
              if (newlyReady.length > 0) {
                setHighlightedOrderIds((prev) => {
                  const copy = new Set(prev);
                  newlyReady.forEach((ord) => copy.add(ord.id));
                  return copy;
                });
                setToastMessages((prev) => {
                  const nextToasts = [
                    ...newlyReady.map((ord) => {
                      const label = ord.orderNumber || ord.id.slice(0, 6).toUpperCase();
                      return {
                        id: `${ord.id}-${Date.now()}`,
                        orderNumber: label,
                        text: `Order ${label} is ready for pickup`,
                      };
                    }),
                    ...prev,
                  ];
                  return nextToasts.slice(0, 3);
                });
              }
            }
            prevReadyIdsRef.current = currentReadyIds;
          }
        }
      }
    } finally {
      setLoading(false);
      setNowMs(Date.now());
    }
  }, [station]);

  // Poll every 5s for live cross-device sync + refresh immediately when tab refocuses
  useEffect(() => {
    void loadData();
    const pollTimer = window.setInterval(() => {
      if (document.visibilityState === 'visible') {
        void loadData();
      }
    }, 5_000);
    const onVisibility = () => {
      if (document.visibilityState === 'visible') {
        void loadData();
      }
    };
    document.addEventListener('visibilitychange', onVisibility);
    return () => {
      window.clearInterval(pollTimer);
      document.removeEventListener('visibilitychange', onVisibility);
    };
  }, [loadData]);

  // Tick every 1s when there are active grace timers, otherwise every 10s
  useEffect(() => {
    const tick = window.setInterval(() => setNowMs(Date.now()), 5_000);
    return () => window.clearInterval(tick);
  }, []);

  // Auto-dismiss cashier toast banners after 6 seconds
  useEffect(() => {
    if (toastMessages.length === 0) return;
    const timer = window.setTimeout(() => {
      setToastMessages((prev) => prev.slice(0, -1));
    }, 6_000);
    return () => window.clearTimeout(timer);
  }, [toastMessages]);

  // Check if staff just returned from Cashfree payment gateway -> pop Placed / Rejected toast
  useEffect(() => {
    if (station !== 'counter' || typeof window === 'undefined') return;
    const params = new URLSearchParams(window.location.search);
    const paymentOrderId = params.get('payment_order_id')?.trim();
    if (!paymentOrderId) return;

    const cleanUrl = () => {
      params.delete('payment_order_id');
      params.delete('cf_order_id');
      const nextQuery = params.toString();
      const target = `${window.location.pathname}${nextQuery ? `?${nextQuery}` : ''}`;
      window.history.replaceState({}, '', target);
    };

    fetch(`/api/orders/${encodeURIComponent(paymentOrderId)}/status`, {
      cache: 'no-store',
    })
      .then((res) => (res.ok ? res.json() : null))
      .then((data: { status?: string; orderNumber?: string | null; payment?: { refundId?: string | null } } | null) => {
        if (!data?.status) return;
        if (
          data.status === 'placed' ||
          data.status === 'new' ||
          data.status === 'preparing' ||
          data.status === 'partially_ready' ||
          data.status === 'ready'
        ) {
          showOrderToast({
            kind: 'success',
            title: `Order ${data.orderNumber || ''} placed!`,
            subtitle: 'UPI payment confirmed and sent to kitchen.',
            durationMs: 3000,
          });
          void loadData();
        } else if (data.status === 'expired' || data.status === 'expired_refunded') {
          showOrderToast({
            kind: 'error',
            title:
              data.status === 'expired_refunded'
                ? 'Order rejected — auto-refund initiated'
                : 'Order payment expired / rejected',
            subtitle: data.payment?.refundId
              ? `Refund ID: ${data.payment.refundId}`
              : 'Please place a fresh order.',
            durationMs: 4000,
          });
        } else {
          showOrderToast({
            kind: 'info',
            title: 'Payment still pending',
            subtitle: 'Waiting for UPI confirmation.',
            durationMs: 3000,
          });
        }
      })
      .finally(cleanUrl);
  }, [station, loadData]);

  const clearHighlight = (orderId: string) => {
    setHighlightedOrderIds((prev) => {
      if (!prev.has(orderId)) return prev;
      const copy = new Set(prev);
      copy.delete(orderId);
      return copy;
    });
  };

  const setKeyBusy = (key: string, busy: boolean) => {
    setBusyKeys((prev) => {
      const next = new Set(prev);
      if (busy) next.add(key);
      else next.delete(key);
      return next;
    });
  };

  const performOrderAction = async (
    orderId: string,
    payload: {
      action:
        | 'start'
        | 'ready'
        | 'collect'
        | 'complete'
        | 'undo'
        | 'edit'
        | 'item_start'
        | 'item_ready'
        | 'item_undo';
      note?: string;
      itemIndex?: number;
      dishId?: string;
    },
    busyKey: string
  ) => {
    if (busyKeys.has(busyKey)) return;
    setActionError(null);
    setKeyBusy(busyKey, true);
    clearHighlight(orderId);
    try {
      const res = await fetch(`/api/staff/orders/${orderId}`, {
        method: 'PATCH',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify(payload),
      });
      const data = await res.json().catch(() => ({}));
      if (!res.ok) {
        setActionError(String(data.error || 'Unable to update order.'));
        await loadData();
        return;
      }
      if (payload.action === 'edit') {
        setEditingNoteId(null);
      }
      await loadData();
    } catch {
      setActionError(t('errors.network'));
    } finally {
      setKeyBusy(busyKey, false);
    }
  };

  const handleSignOut = async () => {
    if (signingOut) return;
    setSigningOut(true);
    try {
      window.sessionStorage.removeItem('bandigo_staff_idle_locked');
    } catch {
      // Ignore
    }
    await fetch('/api/auth/logout', { method: 'POST' }).catch(() => {});
    router.replace('/login?choose=1');
  };

  const handleReprintReceipt = (order: OrderRecord) => {
    if (typeof window === 'undefined') return;
    const win = window.open('', '_blank', 'width=380,height=600');
    if (!win) {
      window.print();
      return;
    }
    const itemsHtml = order.items
      .map(
        (item) => `
        <tr>
          <td style="padding:4px 0;">${item.quantity}x ${item.name}</td>
          <td style="padding:4px 0;text-align:right;">₹${item.price * item.quantity}</td>
        </tr>`
      )
      .join('');

    win.document.write(`
      <!doctype html>
      <html>
        <head>
          <title>Receipt ${order.orderNumber}</title>
          <style>
            body { font-family: monospace; padding: 16px; color: #111; max-width: 300px; margin: 0 auto; }
            h2 { margin: 0 0 4px; font-size: 18px; text-align: center; }
            .sub { text-align: center; font-size: 12px; color: #555; margin-bottom: 12px; }
            hr { border: none; border-top: 1px dashed #999; margin: 10px 0; }
            table { width: 100%; border-collapse: collapse; font-size: 13px; }
            .meta { font-size: 12px; line-height: 1.5; }
            .total { font-size: 15px; font-weight: bold; }
          </style>
        </head>
        <body>
          <h2>${truckName || 'BandiGo'}</h2>
          <div class="sub">${truckCode ? `${truckCode} · ` : ''}Duplicate Receipt</div>
          <hr />
          <div class="meta">
            <div><strong>Order:</strong> ${order.orderNumber}</div>
            <div><strong>Customer / Note:</strong> ${order.customerFirstName || 'Walk-in'}</div>
            <div><strong>Ordered:</strong> ${formatFullTimestamp(order.createdAt)}</div>
            ${order.readyAt ? `<div><strong>Ready:</strong> ${formatFullTimestamp(order.readyAt)}</div>` : ''}
            ${order.collectedAt ? `<div><strong>Collected:</strong> ${formatFullTimestamp(order.collectedAt)}</div>` : ''}
            <div><strong>Payment:</strong> ${(order.paymentMethod || 'cash').toUpperCase()} (${order.paymentStatus || 'paid'})</div>
          </div>
          <hr />
          <table>${itemsHtml}</table>
          <hr />
          <table>
            <tr class="total">
              <td>TOTAL</td>
              <td style="text-align:right;">₹${order.total}</td>
            </tr>
          </table>
          <script>window.onload = function() { window.print(); };</script>
        </body>
      </html>
    `);
    win.document.close();
  };

  // --- Computed views ---
  const readyForPickupCount = useMemo(
    () => orders.filter((o) => o.status === 'ready').length,
    [orders]
  );

  // Cook (KDS) uses 5-minute auto-hide after readyAt (no Collected orders)
  const kdsItemGroups = useMemo(
    () => groupOrdersByItemFIFO(orders, nowMs),
    [orders, nowMs]
  );

  // Queue blocking lookup (runs under the hood, never shows the word "FIFO")
  const queueEntryLookup = useMemo(() => {
    const map = new Map<
      string,
      {
        isNext: boolean;
        readyBlockedByOrderNumber: string | null;
      }
    >();
    for (const group of kdsItemGroups) {
      for (const entry of group.entries) {
        map.set(`${entry.orderId}:${entry.itemIndex}`, {
          isNext: entry.isNextFifo,
          readyBlockedByOrderNumber: entry.readyBlockedByOrderNumber,
        });
      }
    }
    return map;
  }, [kdsItemGroups]);

  const kdsVisibleOrders = useMemo(() => {
    const visible = orders.filter((o) => isOrderVisibleOnKds(o, nowMs));
    // Active pending/preparing orders oldest-first at the top, recently-ready at the bottom
    return visible.sort((a, b) => {
      const aReady = a.status === 'ready';
      const bReady = b.status === 'ready';
      if (aReady !== bReady) return aReady ? 1 : -1;
      if (aReady) return (b.readyAt || b.updatedAt) - (a.readyAt || a.updatedAt);
      return a.createdAt - b.createdAt;
    });
  }, [orders, nowMs]);

  // Cashier "Ready for Pickup" view: Ready orders + Collected within 5-min grace period
  const cashierPickupOrders = useMemo(() => {
    return orders
      .filter((o) => isOrderVisibleOnCashierPickup(o, nowMs))
      .sort((a, b) => {
        const aCol = isCollectedStatus(a.status);
        const bCol = isCollectedStatus(b.status);
        if (aCol !== bCol) return aCol ? 1 : -1;
        if (aCol) return (b.collectedAt || b.updatedAt) - (a.collectedAt || a.updatedAt);
        return (a.readyAt || a.createdAt) - (b.readyAt || b.createdAt);
      });
  }, [orders, nowMs]);

  // Cashier "Order History" view: All orders permanently with search & filters
  const cashierHistoryOrders = useMemo(() => {
    const q = historySearch.trim().toLowerCase();
    return orders.filter((ord) => {
      if (historyStatus === 'pending') {
        if (
          ord.status !== 'new' &&
          ord.status !== 'placed' &&
          ord.status !== 'preparing' &&
          ord.status !== 'partially_ready'
        ) {
          return false;
        }
      } else if (historyStatus === 'ready') {
        if (ord.status !== 'ready') return false;
      } else if (historyStatus === 'collected') {
        if (!isCollectedStatus(ord.status)) return false;
      }

      if (historyDate) {
        if (toDateInputValue(ord.createdAt) !== historyDate) return false;
      }

      if (q) {
        const haystack = [
          ord.orderNumber,
          ord.customerFirstName,
          ord.placedByName || '',
          ord.lastActionByName || '',
          ord.note || '',
          ...ord.items.map((it) => it.name),
        ]
          .join(' ')
          .toLowerCase();
        if (!haystack.includes(q)) return false;
      }

      return true;
    });
  }, [orders, historySearch, historyStatus, historyDate]);

  const showCompleteBtn = canCompleteOrder(role);
  const lockMode = station === 'kitchen' ? 'readonly' : 'block';

  return (
    <StaffIdleGuard
      role={role}
      lockMode={lockMode}
      onUserSwitched={(u) => {
        setStaffName(u.name);
        setRole(u.role);
        void loadData();
      }}
    >
      {({ isReadOnlyLocked, guardAction, triggerLockNow }) => (
        <div className="min-h-[100dvh] bg-surface-container-low flex flex-col">
          {/* Header */}
          <header className="w-full bg-white border-b border-outline-variant px-5 py-3 flex items-center justify-between gap-3 flex-wrap">
            <div className="flex items-center gap-3 min-w-0">
              <img
                src="/images/logo.png"
                alt="BandiGo Logo"
                className="w-9 h-9 rounded-[10px] object-cover shrink-0"
              />
              <div className="min-w-0">
                <p className="font-heading text-heading text-on-surface leading-tight truncate">
                  {truckName || t('common.brand')}
                </p>
                <p className="font-caption text-caption text-secondary truncate tabular-nums">
                  {truckCode ? `${truckCode} · ` : ''}
                  {t(`roles.${role}`)}
                  {staffName ? ` · ${staffName}` : ''}
                </p>
              </div>
            </div>

            <div className="flex items-center gap-2 shrink-0">
              <LanguageSwitcher variant="light" />
              {!isReadOnlyLocked && (
                <button
                  type="button"
                  onClick={triggerLockNow}
                  aria-label={t('pin.lockBtn')}
                  className="min-h-[44px] px-3 rounded-full border border-outline-variant bg-white hover:bg-surface-container-low text-on-surface font-label-lg text-label flex items-center gap-1.5 transition"
                >
                  <Icon name="lock" className="text-[18px] text-secondary" />
                  <span className="hidden sm:inline">{t('pin.lockBtn')}</span>
                </button>
              )}
              <button
                type="button"
                disabled={signingOut}
                onClick={() => void handleSignOut()}
                className="min-h-[44px] px-4 rounded-full border border-outline-variant bg-white hover:bg-surface-container-low text-on-surface font-label-lg text-label flex items-center gap-1.5 transition"
              >
                <Icon name="logout" className="text-[18px] text-primary" />
                <span>{t('common.signOut')}</span>
              </button>
            </div>
          </header>

          <StaffNavTabs role={role} active={station} readyCount={readyForPickupCount} />

          {/* Cashier Toast Notification Banner for Newly Ready Orders */}
          {station === 'counter' && toastMessages.length > 0 && (
            <div className="fixed top-4 right-4 left-4 sm:left-auto sm:w-[340px] z-50 space-y-2 pointer-events-none">
              {toastMessages.map((toast) => (
                <div
                  key={toast.id}
                  role="status"
                  className="pointer-events-auto rounded-[14px] bg-emerald-700 text-white shadow-ambient px-4 py-3 flex items-center justify-between gap-2"
                >
                  <div className="flex items-center gap-2 min-w-0">
                    <Icon name="notifications_active" className="text-[20px] shrink-0" />
                    <span className="font-label text-label font-semibold truncate">
                      {toast.text}
                    </span>
                  </div>
                  <button
                    type="button"
                    onClick={() =>
                      setToastMessages((prev) => prev.filter((item) => item.id !== toast.id))
                    }
                    aria-label="Dismiss notification"
                    className="text-white/80 hover:text-white shrink-0"
                  >
                    <Icon name="close" className="text-[18px]" />
                  </button>
                </div>
              ))}
            </div>
          )}

          <main className="flex-1 max-w-[920px] w-full mx-auto px-5 py-6 space-y-5">
            {/* Title + Refresh */}
            <div className="flex items-start sm:items-center justify-between gap-3 flex-wrap">
              <div>
                <h1 className="font-display-sm text-display-sm text-on-surface">
                  {station === 'kitchen'
                    ? t('staffDash.kitchenTitle')
                    : t('staffDash.counterTitle')}
                </h1>
                <p className="font-body text-label text-secondary">
                  {station === 'kitchen'
                    ? 'Active kitchen tickets — mark items ready in order.'
                    : 'Hand over ready orders and view full order history.'}
                </p>
              </div>
              <button
                type="button"
                onClick={() => void loadData()}
                className="min-h-[44px] px-3.5 rounded-[12px] bg-white border border-outline-variant hover:bg-surface-container-low font-label text-label flex items-center gap-1.5 transition shrink-0"
              >
                <Icon name="refresh" className="text-[18px] text-primary" />
                <span>{t('staffDash.refreshOrders')}</span>
              </button>
            </div>

            {actionError && (
              <div
                role="alert"
                className="rounded-[12px] bg-error-tint border border-error/30 px-4 py-3 flex items-center justify-between gap-3 text-error font-label text-label"
              >
                <div className="flex items-center gap-2 min-w-0">
                  <Icon name="warning" className="text-[18px] shrink-0" />
                  <span>{actionError}</span>
                </div>
                <button
                  type="button"
                  onClick={() => setActionError(null)}
                  aria-label="Dismiss error"
                  className="text-error/80 hover:text-error shrink-0"
                >
                  <Icon name="close" className="text-[18px]" />
                </button>
              </div>
            )}

            {/* ===================== KITCHEN (KDS) VIEW ===================== */}
            {station === 'kitchen' && (
              <>
                <div className="flex items-center justify-between gap-3 flex-wrap">
                  <div
                    role="tablist"
                    aria-label="Kitchen view mode"
                    className="inline-flex rounded-[12px] bg-white border border-outline-variant p-1 gap-1"
                  >
                    <button
                      type="button"
                      role="tab"
                      aria-selected={viewMode === 'item'}
                      onClick={() => setViewMode('item')}
                      className={`min-h-[40px] px-4 rounded-[9px] font-label text-label font-semibold flex items-center gap-1.5 transition ${
                        viewMode === 'item'
                          ? 'bg-primary text-white shadow-sm'
                          : 'text-secondary hover:text-on-surface hover:bg-surface-container-low'
                      }`}
                    >
                      <Icon name="grid_view" className="text-[18px]" />
                      <span>{t('staffDash.itemWiseBtn')}</span>
                    </button>
                    <button
                      type="button"
                      role="tab"
                      aria-selected={viewMode === 'list'}
                      onClick={() => setViewMode('list')}
                      className={`min-h-[40px] px-4 rounded-[9px] font-label text-label font-semibold flex items-center gap-1.5 transition ${
                        viewMode === 'list'
                          ? 'bg-primary text-white shadow-sm'
                          : 'text-secondary hover:text-on-surface hover:bg-surface-container-low'
                      }`}
                    >
                      <Icon name="format_list_bulleted" className="text-[18px]" />
                      <span>{t('staffDash.listViewBtn')}</span>
                    </button>
                  </div>

                  <div className="flex items-center gap-2 flex-wrap font-caption text-caption">
                    <span className="inline-flex items-center gap-1.5 px-2.5 py-1 rounded-full bg-emerald-100 text-emerald-800 border border-emerald-200 font-semibold">
                      <span className="w-2 h-2 rounded-full bg-emerald-500" />
                      0–5 min
                    </span>
                    <span className="inline-flex items-center gap-1.5 px-2.5 py-1 rounded-full bg-orange-100 text-orange-800 border border-orange-200 font-semibold">
                      <span className="w-2 h-2 rounded-full bg-orange-500" />
                      5–8 min
                    </span>
                    <span className="inline-flex items-center gap-1.5 px-2.5 py-1 rounded-full bg-red-100 text-red-800 border border-red-200 font-semibold">
                      <span className="w-2 h-2 rounded-full bg-red-500" />
                      &gt;8 min
                    </span>
                  </div>
                </div>

                {loading ? (
                  <div className="bg-white rounded-[16px] border border-outline-variant p-8 text-center">
                    <span className="font-body text-label text-secondary">
                      {t('common.loading')}
                    </span>
                  </div>
                ) : viewMode === 'item' ? (
                  /* ---------- KDS ITEM-WISE VIEW ---------- */
                  kdsItemGroups.length === 0 ? (
                    <div className="bg-white rounded-[16px] border border-outline-variant p-8 text-center space-y-2">
                      <Icon name="check_circle" className="text-[32px] text-emerald-600" />
                      <p className="font-body text-body text-secondary">
                        {t('staffDash.noActiveItems')}
                      </p>
                    </div>
                  ) : (
                    <div className="space-y-4">
                      {kdsItemGroups.map((group) => (
                        <section
                          key={group.key}
                          className="bg-white rounded-[16px] border border-outline-variant shadow-sm p-4 space-y-3"
                        >
                          {/* Dish Category Header */}
                          <div className="flex items-center justify-between gap-3 flex-wrap border-b border-outline-variant pb-3">
                            <div className="flex items-center gap-2.5 min-w-0 flex-wrap">
                              <span
                                className={`inline-flex items-center px-2 py-0.5 rounded-full font-caption text-[11px] font-semibold ${
                                  group.isVeg
                                    ? 'bg-emerald-50 text-emerald-700'
                                    : 'bg-primary-tint text-primary'
                                }`}
                              >
                                {group.isVeg ? t('customer.veg') : t('customer.nonVeg')}
                              </span>
                              <h2 className="font-heading text-heading font-bold text-on-surface break-words">
                                {group.name}
                              </h2>
                            </div>

                            <div className="flex items-center gap-2 shrink-0 flex-wrap">
                              {group.pendingQty > 0 && (
                                <span className="px-3 py-1 rounded-full bg-primary-tint text-primary font-heading text-label font-bold tabular-nums">
                                  {group.pendingQty} to make
                                </span>
                              )}
                              {group.readyQty > 0 && (
                                <span className="px-2.5 py-1 rounded-full bg-emerald-50 text-emerald-700 border border-emerald-200 font-caption text-caption font-semibold tabular-nums">
                                  {group.readyQty} ready
                                </span>
                              )}
                            </div>
                          </div>

                          {/* Active Pending Orders First */}
                          {group.pendingEntries.length > 0 && (
                            <div className="space-y-2">
                              {group.pendingEntries.map((entry) => {
                                const timeStyle = getOrderTimeStyle(entry.createdAt, nowMs);
                                const itemKey = `${entry.orderId}:${entry.itemIndex}`;
                                const itemBusy = busyKeys.has(itemKey);
                                const isBlocked = Boolean(entry.readyBlockedByOrderNumber);
                                const isNext = entry.isNextFifo && !isBlocked;

                                return (
                                  <div
                                    key={itemKey}
                                    className={`rounded-[12px] border p-3.5 flex flex-col sm:flex-row sm:items-center justify-between gap-3 transition ${
                                      isNext
                                        ? `bg-white border-outline-variant shadow-sm ${timeStyle.borderClass}`
                                        : 'bg-surface-container-low/70 border-outline-variant/80'
                                    }`}
                                  >
                                    <div className="min-w-0 space-y-1">
                                      {/* Prominent Order ID + Quantity */}
                                      <div className="flex items-center gap-2 flex-wrap">
                                        <span
                                          className={`inline-flex items-center gap-1.5 px-2.5 py-0.5 rounded-[8px] font-heading text-body-lg font-bold tabular-nums ${timeStyle.badgeClass}`}
                                        >
                                          <span
                                            className={`w-2 h-2 rounded-full ${timeStyle.dotClass}`}
                                          />
                                          <span>
                                            {entry.orderNumber} • {entry.quantity}x
                                          </span>
                                        </span>
                                      </div>

                                      {/* Muted Metadata: elapsed timer · staff/customer name · HH:MM */}
                                      <p className="font-caption text-caption text-secondary tabular-nums">
                                        {timeStyle.elapsedLabel}
                                        {entry.placedByName ? ` · ${entry.placedByName}` : ''}
                                        {entry.createdAt > 0
                                          ? ` · ${formatClockTime(entry.createdAt)}`
                                          : ''}
                                      </p>
                                    </div>

                                    <div className="flex items-center gap-2 shrink-0">
                                      {isBlocked ? (
                                        <span className="inline-flex items-center gap-1.5 font-caption text-caption text-secondary font-medium px-2.5 py-1.5 rounded-[8px] bg-white border border-outline-variant">
                                          <Icon name="lock" className="text-[15px] text-secondary" />
                                          <span>
                                            Up next after {entry.readyBlockedByOrderNumber}
                                          </span>
                                        </span>
                                      ) : (
                                        <button
                                          type="button"
                                          disabled={itemBusy}
                                          onClick={() =>
                                            guardAction(() =>
                                              performOrderAction(
                                                entry.orderId,
                                                {
                                                  action: 'item_ready',
                                                  itemIndex: entry.itemIndex,
                                                  dishId: entry.dishId,
                                                },
                                                itemKey
                                              )
                                            )
                                          }
                                          className="min-h-[44px] px-5 rounded-[12px] bg-primary hover:bg-primary-pressed text-white font-label-lg text-label font-semibold shadow-sm disabled:opacity-50 transition"
                                        >
                                          {itemBusy ? 'Saving…' : 'Mark Ready'}
                                        </button>
                                      )}
                                    </div>
                                  </div>
                                );
                              })}
                            </div>
                          )}

                          {/* Recently Ready Sub-section (auto-hides 5 min after readyAt) */}
                          {group.readyEntries.length > 0 && (
                            <div className="pt-2 border-t border-outline-variant/60 space-y-2">
                              <p className="font-caption text-[11px] font-semibold uppercase tracking-wide text-secondary">
                                Recently Ready
                              </p>
                              <div className="space-y-1.5">
                                {group.readyEntries.map((entry) => {
                                  const itemKey = `${entry.orderId}:${entry.itemIndex}`;
                                  const itemBusy = busyKeys.has(itemKey);
                                  const graceLeft = getGraceRemainingLabel(entry.readyAt, nowMs);

                                  return (
                                    <div
                                      key={itemKey}
                                      className="rounded-[10px] bg-emerald-50/70 border border-emerald-200 px-3 py-2 flex items-center justify-between gap-2 flex-wrap"
                                    >
                                      <div className="flex items-center gap-2 min-w-0 flex-wrap">
                                        <Icon
                                          name="check_circle"
                                          className="text-[16px] text-emerald-700 shrink-0"
                                        />
                                        <span className="font-heading text-label font-bold text-emerald-900 tabular-nums">
                                          {entry.orderNumber} • {entry.quantity}x
                                        </span>
                                        <span className="font-caption text-caption text-emerald-800/80 tabular-nums">
                                          {entry.placedByName ? `${entry.placedByName} · ` : ''}
                                          Ready {formatClockTime(entry.readyAt)}
                                          {graceLeft ? ` · hides in ${graceLeft}` : ''}
                                        </span>
                                      </div>

                                      <button
                                        type="button"
                                        disabled={itemBusy}
                                        onClick={() =>
                                          guardAction(() =>
                                            performOrderAction(
                                              entry.orderId,
                                              {
                                                action: 'item_undo',
                                                itemIndex: entry.itemIndex,
                                                dishId: entry.dishId,
                                              },
                                              itemKey
                                            )
                                          )
                                        }
                                        className="min-h-[34px] px-3 rounded-[8px] border border-emerald-300 bg-white hover:bg-emerald-50 text-emerald-900 font-caption text-caption font-semibold transition"
                                      >
                                        Undo
                                      </button>
                                    </div>
                                  );
                                })}
                              </div>
                            </div>
                          )}
                        </section>
                      ))}
                    </div>
                  )
                ) : (
                  /* ---------- KDS LIST VIEW ---------- */
                  kdsVisibleOrders.length === 0 ? (
                    <div className="bg-white rounded-[16px] border border-outline-variant p-8 text-center space-y-2">
                      <Icon name="restaurant" className="text-[32px] text-primary" />
                      <p className="font-body text-body text-secondary">{t('staffDash.noOrders')}</p>
                    </div>
                  ) : (
                    <div className="space-y-3">
                      {kdsVisibleOrders.map((order) => {
                        const timeStyle = getOrderTimeStyle(order.createdAt, nowMs);
                        const isReady = order.status === 'ready';
                        const orderBusy = busyKeys.has(`order:${order.id}`);
                        const graceLeft = isReady
                          ? getGraceRemainingLabel(order.readyAt || order.updatedAt, nowMs)
                          : '';

                        return (
                          <div
                            key={order.id}
                            className={`rounded-[16px] border shadow-sm p-4 space-y-3 ${
                              isReady
                                ? 'bg-emerald-50/50 border-emerald-200 opacity-90'
                                : `bg-white border-outline-variant ${timeStyle.borderClass}`
                            }`}
                          >
                            <div className="flex items-start justify-between gap-3">
                              <div className="min-w-0">
                                <div className="flex items-center gap-2 flex-wrap">
                                  <span
                                    className={`inline-flex items-center gap-1.5 px-2.5 py-0.5 rounded-[10px] font-heading text-body-lg font-bold tabular-nums ${
                                      isReady
                                        ? 'bg-emerald-100 text-emerald-800 border border-emerald-300'
                                        : timeStyle.badgeClass
                                    }`}
                                  >
                                    {!isReady && (
                                      <span
                                        className={`w-2 h-2 rounded-full ${timeStyle.dotClass}`}
                                      />
                                    )}
                                    <span>{order.orderNumber}</span>
                                  </span>
                                  {order.status !== 'new' && order.status !== 'placed' && (
                                    <span
                                      className={`px-2.5 py-0.5 rounded-full font-caption text-caption font-semibold ${getOrderStatusBadgeClass(
                                        order.status
                                      )}`}
                                    >
                                      {getOrderStatusLabel(order.status)}
                                    </span>
                                  )}
                                </div>
                                <p className="font-caption text-caption text-secondary mt-1 tabular-nums">
                                  {timeStyle.elapsedLabel}
                                  {order.placedByName ? ` · ${order.placedByName}` : ''}
                                  {order.createdAt > 0
                                    ? ` · ${formatClockTime(order.createdAt)}`
                                    : ''}
                                  {isReady && graceLeft ? ` · hides in ${graceLeft}` : ''}
                                </p>
                              </div>
                            </div>

                            <ul className="space-y-2">
                              {order.items.map((item, idx) => {
                                const itemStatus: OrderItemStatus = getEffectiveItemStatus(
                                  item,
                                  order.status
                                );
                                if (
                                  !isItemVisibleOnKds({
                                    itemStatus,
                                    itemReadyAt: item.readyAt ?? order.readyAt,
                                    orderStatus: order.status,
                                    orderReadyAt: order.readyAt,
                                    orderUpdatedAt: order.updatedAt,
                                    nowMs,
                                  })
                                ) {
                                  return null;
                                }

                                const itemKey = `${order.id}:${idx}`;
                                const itemBusy = busyKeys.has(itemKey);
                                const queueInfo = queueEntryLookup.get(itemKey);
                                const isBlocked = Boolean(queueInfo?.readyBlockedByOrderNumber);

                                return (
                                  <li
                                    key={`${item.dishId || item.name}-${idx}`}
                                    className="rounded-[12px] bg-surface-container-low border border-outline-variant px-3 py-2.5 flex flex-col sm:flex-row sm:items-center justify-between gap-2"
                                  >
                                    <div className="flex items-center gap-2 min-w-0 flex-wrap">
                                      <span className="font-heading text-body font-bold text-on-surface tabular-nums shrink-0">
                                        {item.quantity}x
                                      </span>
                                      <span
                                        className={`font-body text-body break-words ${
                                          itemStatus === 'ready'
                                            ? 'text-emerald-800 line-through'
                                            : 'text-on-surface'
                                        }`}
                                      >
                                        {item.name}
                                      </span>
                                      {itemStatus === 'ready' && (
                                        <span className="px-2 py-0.5 rounded-full bg-emerald-100 text-emerald-800 font-caption text-[11px] font-semibold">
                                          Ready
                                        </span>
                                      )}
                                    </div>

                                    <div className="flex items-center gap-2 shrink-0">
                                      {itemStatus === 'ready' ? (
                                        <button
                                          type="button"
                                          disabled={itemBusy}
                                          onClick={() =>
                                            guardAction(() =>
                                              performOrderAction(
                                                order.id,
                                                {
                                                  action: 'item_undo',
                                                  itemIndex: idx,
                                                  dishId: item.dishId,
                                                },
                                                itemKey
                                              )
                                            )
                                          }
                                          className="min-h-[34px] px-3 rounded-[8px] border border-outline-variant bg-white hover:bg-surface-container text-secondary font-caption text-caption font-semibold"
                                        >
                                          Undo
                                        </button>
                                      ) : isBlocked ? (
                                        <span className="inline-flex items-center gap-1 font-caption text-caption text-secondary px-2 py-1 rounded-[8px] bg-white border border-outline-variant">
                                          <Icon name="lock" className="text-[14px]" />
                                          <span>
                                            Up next after {queueInfo?.readyBlockedByOrderNumber}
                                          </span>
                                        </span>
                                      ) : (
                                        <button
                                          type="button"
                                          disabled={itemBusy}
                                          onClick={() =>
                                            guardAction(() =>
                                              performOrderAction(
                                                order.id,
                                                {
                                                  action: 'item_ready',
                                                  itemIndex: idx,
                                                  dishId: item.dishId,
                                                },
                                                itemKey
                                              )
                                            )
                                          }
                                          className="min-h-[36px] px-3.5 rounded-[9px] bg-primary hover:bg-primary-pressed text-white font-caption text-caption font-semibold disabled:opacity-50"
                                        >
                                          Mark Ready
                                        </button>
                                      )}
                                    </div>
                                  </li>
                                );
                              })}
                            </ul>

                            {order.note && (
                              <p className="font-caption text-caption text-secondary bg-warm-hero px-3 py-1.5 rounded-[8px]">
                                {order.note}
                              </p>
                            )}

                            {editingNoteId === order.id && (
                              <div className="flex items-center gap-2">
                                <input
                                  type="text"
                                  maxLength={160}
                                  value={noteInput}
                                  onChange={(e) => setNoteInput(e.target.value)}
                                  placeholder={t('staffDash.notePlaceholder')}
                                  className="flex-1 h-11 px-3 rounded-[10px] border border-outline-variant font-body text-label"
                                />
                                <button
                                  type="button"
                                  onClick={() =>
                                    guardAction(() =>
                                      performOrderAction(
                                        order.id,
                                        { action: 'edit', note: noteInput },
                                        `order:${order.id}`
                                      )
                                    )
                                  }
                                  className="h-11 px-4 rounded-[10px] bg-primary text-white font-label text-label font-semibold"
                                >
                                  {t('common.save')}
                                </button>
                              </div>
                            )}

                            <div className="flex items-center gap-2 flex-wrap pt-1">
                              {!isReady && (
                                <button
                                  type="button"
                                  disabled={orderBusy}
                                  onClick={() =>
                                    guardAction(() =>
                                      performOrderAction(
                                        order.id,
                                        { action: 'ready' },
                                        `order:${order.id}`
                                      )
                                    )
                                  }
                                  className="min-h-[42px] px-4 rounded-[12px] bg-primary hover:bg-primary-pressed text-white font-label-lg text-label disabled:opacity-50 transition"
                                >
                                  Mark Ready (All)
                                </button>
                              )}
                              {isReady && (
                                <button
                                  type="button"
                                  disabled={orderBusy}
                                  onClick={() =>
                                    guardAction(() =>
                                      performOrderAction(
                                        order.id,
                                        { action: 'undo' },
                                        `order:${order.id}`
                                      )
                                    )
                                  }
                                  className="min-h-[40px] px-4 rounded-[10px] border border-emerald-300 bg-white hover:bg-emerald-50 text-emerald-900 font-label text-label font-semibold"
                                >
                                  Undo
                                </button>
                              )}
                              <button
                                type="button"
                                onClick={() =>
                                  guardAction(() => {
                                    setEditingNoteId(order.id);
                                    setNoteInput(order.note || '');
                                  })
                                }
                                className="min-h-[40px] px-3.5 rounded-[10px] border border-outline-variant bg-white hover:bg-surface-container-low font-label text-label"
                              >
                                {t('common.edit')}
                              </button>
                            </div>
                          </div>
                        );
                      })}
                    </div>
                  )
                )}
              </>
            )}

            {/* ===================== CASHIER (COUNTER) VIEW ===================== */}
            {station === 'counter' && (
              <>
                {/* Cashier Sub-Tabs: Ready for Pickup | Order History */}
                <div className="flex items-center justify-between gap-3 flex-wrap">
                  <div
                    role="tablist"
                    aria-label="Cashier orders sub-tabs"
                    className="inline-flex rounded-[12px] bg-white border border-outline-variant p-1 gap-1"
                  >
                    <button
                      type="button"
                      role="tab"
                      aria-selected={cashierTab === 'pickup'}
                      onClick={() => setCashierTab('pickup')}
                      className={`min-h-[42px] px-4 rounded-[9px] font-label text-label font-semibold flex items-center gap-2 transition ${
                        cashierTab === 'pickup'
                          ? 'bg-primary text-white shadow-sm'
                          : 'text-secondary hover:text-on-surface hover:bg-surface-container-low'
                      }`}
                    >
                      <Icon name="shopping_bag" className="text-[18px]" />
                      <span>
                        Ready for Pickup
                        {readyForPickupCount > 0 ? ` (${readyForPickupCount})` : ''}
                      </span>
                    </button>

                    <button
                      type="button"
                      role="tab"
                      aria-selected={cashierTab === 'history'}
                      onClick={() => setCashierTab('history')}
                      className={`min-h-[42px] px-4 rounded-[9px] font-label text-label font-semibold flex items-center gap-2 transition ${
                        cashierTab === 'history'
                          ? 'bg-primary text-white shadow-sm'
                          : 'text-secondary hover:text-on-surface hover:bg-surface-container-low'
                      }`}
                    >
                      <Icon name="history" className="text-[18px]" />
                      <span>Order History</span>
                    </button>
                  </div>
                </div>

                {loading ? (
                  <div className="bg-white rounded-[16px] border border-outline-variant p-8 text-center">
                    <span className="font-body text-label text-secondary">
                      {t('common.loading')}
                    </span>
                  </div>
                ) : cashierTab === 'pickup' ? (
                  /* ---------- SUB-TAB 1: READY FOR PICKUP ---------- */
                  cashierPickupOrders.length === 0 ? (
                    <div className="bg-white rounded-[16px] border border-outline-variant p-8 text-center space-y-2">
                      <Icon name="shopping_bag" className="text-[32px] text-primary" />
                      <p className="font-heading text-body-lg font-bold text-on-surface">
                        No orders ready for pickup yet
                      </p>
                      <p className="font-body text-label text-secondary">
                        Orders marked Ready by the kitchen will appear here automatically.
                      </p>
                    </div>
                  ) : (
                    <div className="space-y-3">
                      {cashierPickupOrders.map((order) => {
                        const isCollected = isCollectedStatus(order.status);
                        const isHighlighted = highlightedOrderIds.has(order.id);
                        const orderBusy = busyKeys.has(`order:${order.id}`);
                        const graceLeft = isCollected
                          ? getGraceRemainingLabel(order.collectedAt || order.updatedAt, nowMs)
                          : '';

                        return (
                          <div
                            key={order.id}
                            onClick={() => clearHighlight(order.id)}
                            className={`rounded-[16px] border shadow-sm p-4 space-y-3 transition ${
                              isCollected
                                ? 'bg-surface-container-low border-outline-variant opacity-80'
                                : isHighlighted
                                ? 'bg-emerald-50/70 border-2 border-emerald-500 animate-pulse'
                                : 'bg-white border-emerald-300 border-l-4 border-l-emerald-500'
                            }`}
                          >
                            <div className="flex items-start justify-between gap-3">
                              <div className="min-w-0">
                                <div className="flex items-center gap-2 flex-wrap">
                                  <span className="font-heading text-title font-bold text-on-surface tabular-nums">
                                    {order.orderNumber}
                                  </span>
                                  <span
                                    className={`px-2 py-0.5 rounded-full font-caption text-[11px] font-bold uppercase ${
                                      (order.paymentMethod || 'cash') === 'upi'
                                        ? 'bg-indigo-100 text-indigo-800 border border-indigo-200'
                                        : 'bg-amber-100 text-amber-900 border border-amber-200'
                                    }`}
                                  >
                                    {(order.paymentMethod || 'cash').toUpperCase()}
                                  </span>
                                  <span
                                    className={`px-2.5 py-0.5 rounded-full font-caption text-caption font-semibold ${
                                      isCollected
                                        ? 'bg-white text-secondary border border-outline-variant'
                                        : 'bg-emerald-100 text-emerald-800 border border-emerald-300'
                                    }`}
                                  >
                                    {isCollected ? 'Collected' : 'Ready for Pickup'}
                                  </span>
                                </div>
                                <p className="font-caption text-caption text-secondary mt-1 tabular-nums">
                                  {order.customerFirstName}
                                  {order.readyAt ? ` · Ready ${formatClockTime(order.readyAt)}` : ''}
                                  {isCollected && graceLeft
                                    ? ` · Moves to History in ${graceLeft}`
                                    : ''}
                                </p>
                              </div>

                              <span className="font-heading text-heading font-bold text-on-surface tabular-nums shrink-0">
                                ₹{order.total}
                              </span>
                            </div>

                            <ul className="space-y-1">
                              {order.items.map((item, idx) => (
                                <li
                                  key={`${item.dishId}-${idx}`}
                                  className="font-body text-label text-on-surface flex items-center justify-between gap-2"
                                >
                                  <span>
                                    <span className="font-bold tabular-nums">
                                      {item.quantity}x
                                    </span>{' '}
                                    {item.name}
                                  </span>
                                  <span className="font-caption text-caption text-secondary tabular-nums">
                                    ₹{item.price * item.quantity}
                                  </span>
                                </li>
                              ))}
                            </ul>

                            <div className="flex items-center gap-2 flex-wrap pt-1">
                              {!isCollected && showCompleteBtn && (
                                <button
                                  type="button"
                                  disabled={orderBusy}
                                  onClick={(e) => {
                                    e.stopPropagation();
                                    void performOrderAction(
                                      order.id,
                                      { action: 'collect' },
                                      `order:${order.id}`
                                    );
                                  }}
                                  className="min-h-[46px] px-5 rounded-[12px] bg-emerald-600 hover:bg-emerald-700 text-white font-label-lg text-label font-semibold shadow-sm disabled:opacity-50 transition"
                                >
                                  {orderBusy ? 'Saving…' : 'Mark Collected'}
                                </button>
                              )}
                              {isCollected && showCompleteBtn && (
                                <button
                                  type="button"
                                  disabled={orderBusy}
                                  onClick={(e) => {
                                    e.stopPropagation();
                                    void performOrderAction(
                                      order.id,
                                      { action: 'undo' },
                                      `order:${order.id}`
                                    );
                                  }}
                                  className="min-h-[40px] px-4 rounded-[10px] border border-outline-variant bg-white hover:bg-surface-container text-on-surface font-label text-label font-semibold"
                                >
                                  Undo
                                </button>
                              )}
                              <button
                                type="button"
                                onClick={(e) => {
                                  e.stopPropagation();
                                  setSelectedOrder(order);
                                }}
                                className="min-h-[40px] px-3.5 rounded-[10px] border border-outline-variant bg-white hover:bg-surface-container-low text-secondary font-label text-label"
                              >
                                Details
                              </button>
                            </div>
                          </div>
                        );
                      })}
                    </div>
                  )
                ) : (
                  /* ---------- SUB-TAB 2: ORDER HISTORY & DETAILS ---------- */
                  <div className="space-y-4">
                    {/* Search & Filters */}
                    <div className="bg-white rounded-[16px] border border-outline-variant p-4 grid grid-cols-1 sm:grid-cols-3 gap-3">
                      <div className="relative">
                        <Icon
                          name="search"
                          className="text-[18px] text-secondary absolute left-3 top-1/2 -translate-y-1/2 pointer-events-none"
                        />
                        <input
                          type="text"
                          value={historySearch}
                          onChange={(e) => setHistorySearch(e.target.value)}
                          placeholder="Search order ID or name…"
                          className="w-full h-11 pl-9 pr-3 rounded-[10px] bg-surface-container-low border border-outline-variant font-body text-label focus:outline-none focus:ring-2 focus:ring-primary"
                        />
                      </div>

                      <select
                        value={historyStatus}
                        onChange={(e) => setHistoryStatus(e.target.value as HistoryStatusFilter)}
                        aria-label="Filter by status"
                        className="h-11 px-3 rounded-[10px] bg-surface-container-low border border-outline-variant font-label text-label focus:outline-none focus:ring-2 focus:ring-primary"
                      >
                        <option value="all">All statuses</option>
                        <option value="pending">Pending</option>
                        <option value="ready">Ready</option>
                        <option value="collected">Collected</option>
                      </select>

                      <input
                        type="date"
                        value={historyDate}
                        onChange={(e) => setHistoryDate(e.target.value)}
                        aria-label="Filter by date"
                        className="h-11 px-3 rounded-[10px] bg-surface-container-low border border-outline-variant font-label text-label focus:outline-none focus:ring-2 focus:ring-primary"
                      />
                    </div>

                    {cashierHistoryOrders.length === 0 ? (
                      <div className="bg-white rounded-[16px] border border-outline-variant p-8 text-center">
                        <p className="font-body text-label text-secondary">
                          No matching orders found.
                        </p>
                      </div>
                    ) : (
                      <div className="space-y-2.5">
                        {cashierHistoryOrders.map((order) => {
                          const timeStyle = getOrderTimeStyle(order.createdAt, nowMs);
                          const isCollected = isCollectedStatus(order.status);

                          return (
                            <button
                              key={order.id}
                              type="button"
                              onClick={() => setSelectedOrder(order)}
                              className="w-full text-left bg-white rounded-[14px] border border-outline-variant hover:border-primary/40 shadow-sm p-4 transition"
                            >
                              <div className="flex items-start justify-between gap-3">
                                <div className="min-w-0 space-y-1">
                                  <div className="flex items-center gap-2 flex-wrap">
                                    <span
                                      className={`inline-flex items-center gap-1.5 px-2.5 py-0.5 rounded-[8px] font-heading text-label-lg font-bold tabular-nums ${
                                        isCollected
                                          ? 'bg-surface-container-low text-on-surface border border-outline-variant'
                                          : timeStyle.badgeClass
                                      }`}
                                    >
                                      {order.orderNumber}
                                    </span>
                                    <span
                                      className={`px-2 py-0.5 rounded-full font-caption text-[11px] font-bold uppercase ${
                                        (order.paymentMethod || 'cash') === 'upi'
                                          ? 'bg-indigo-100 text-indigo-800 border border-indigo-200'
                                          : 'bg-amber-100 text-amber-900 border border-amber-200'
                                      }`}
                                    >
                                      {(order.paymentMethod || 'cash').toUpperCase()}
                                    </span>
                                    <span
                                      className={`px-2.5 py-0.5 rounded-full font-caption text-caption font-semibold ${getOrderStatusBadgeClass(
                                        order.status
                                      )}`}
                                    >
                                      {getOrderStatusLabel(order.status)}
                                    </span>
                                  </div>
                                  <p className="font-body text-label text-on-surface truncate">
                                    {order.items.map((i) => `${i.quantity}x ${i.name}`).join(', ')}
                                  </p>
                                  <p className="font-caption text-caption text-secondary tabular-nums">
                                    {order.customerFirstName}
                                    {order.placedByName && order.placedByName !== order.customerFirstName
                                      ? ` · ${order.placedByName}`
                                      : ''}
                                    {order.createdAt > 0
                                      ? ` · ${formatFullTimestamp(order.createdAt)}`
                                      : ''}
                                  </p>
                                </div>

                                <div className="text-right shrink-0 space-y-1">
                                  <span className="block font-heading text-heading font-bold text-on-surface tabular-nums">
                                    ₹{order.total}
                                  </span>
                                  <span className="inline-block font-caption text-[11px] uppercase text-secondary font-semibold">
                                    {order.paymentMethod || 'cash'}
                                  </span>
                                </div>
                              </div>
                            </button>
                          );
                        })}
                      </div>
                    )}
                  </div>
                )}
              </>
            )}
          </main>

          {/* Order Details Drawer/Modal */}
          {selectedOrder && (
            <div
              role="dialog"
              aria-modal="true"
              className="fixed inset-0 z-50 bg-black/45 flex items-center justify-center p-5"
              onClick={() => setSelectedOrder(null)}
            >
              <div
                onClick={(e) => e.stopPropagation()}
                className="w-full max-w-[480px] bg-white rounded-[16px] shadow-ambient border border-outline-variant p-6 space-y-4 max-h-[90dvh] overflow-y-auto"
              >
                <div className="flex items-start justify-between gap-2">
                  <div>
                    <div className="flex items-center gap-2 flex-wrap">
                      <h2 className="font-heading text-title font-bold text-on-surface tabular-nums">
                        Order {selectedOrder.orderNumber}
                      </h2>
                      <span
                        className={`px-2.5 py-0.5 rounded-full font-caption text-caption font-semibold ${getOrderStatusBadgeClass(
                          selectedOrder.status
                        )}`}
                      >
                        {getOrderStatusLabel(selectedOrder.status)}
                      </span>
                    </div>
                    <p className="font-caption text-caption text-secondary mt-0.5">
                      {selectedOrder.customerFirstName || 'Walk-in'}
                      {selectedOrder.customerPhone
                        ? ` · ${selectedOrder.customerPhone}`
                        : ''}
                      {selectedOrder.placedByName
                        ? ` · Placed by ${selectedOrder.placedByName}`
                        : ''}
                    </p>
                  </div>
                  <button
                    type="button"
                    onClick={() => setSelectedOrder(null)}
                    aria-label="Close order details"
                    className="w-9 h-9 rounded-full hover:bg-surface-container-low text-secondary flex items-center justify-center shrink-0"
                  >
                    <Icon name="close" />
                  </button>
                </div>

                {/* Itemized Items */}
                <div className="border-t border-b border-outline-variant py-3 space-y-2">
                  <p className="font-caption text-caption font-semibold uppercase text-secondary">
                    Items
                  </p>
                  {selectedOrder.items.map((item, idx) => (
                    <div
                      key={`${item.dishId}-${idx}`}
                      className="flex items-center justify-between gap-3"
                    >
                      <div className="min-w-0">
                        <p className="font-label-lg text-label text-on-surface">
                          {item.quantity}x {item.name}
                        </p>
                        <p className="font-caption text-caption text-secondary tabular-nums">
                          ₹{item.price} each
                        </p>
                      </div>
                      <span className="font-heading text-label-lg font-bold tabular-nums shrink-0">
                        ₹{item.price * item.quantity}
                      </span>
                    </div>
                  ))}
                  <div className="flex items-center justify-between pt-2 border-t border-outline-variant/60">
                    <span className="font-heading text-body-lg font-bold">Total</span>
                    <span className="font-heading text-heading font-bold text-primary tabular-nums">
                      ₹{selectedOrder.total}
                    </span>
                  </div>
                </div>

                {/* Full Timestamps */}
                <div className="space-y-1.5 font-caption text-caption">
                  <p className="font-semibold uppercase text-secondary">Timeline</p>
                  <div className="flex justify-between gap-2">
                    <span className="text-secondary">Ordered At</span>
                    <span className="text-on-surface font-medium tabular-nums">
                      {formatFullTimestamp(selectedOrder.createdAt)}
                    </span>
                  </div>
                  <div className="flex justify-between gap-2">
                    <span className="text-secondary">Marked Ready At</span>
                    <span className="text-on-surface font-medium tabular-nums">
                      {formatFullTimestamp(selectedOrder.readyAt)}
                    </span>
                  </div>
                  <div className="flex justify-between gap-2">
                    <span className="text-secondary">Collected At</span>
                    <span className="text-on-surface font-medium tabular-nums">
                      {formatFullTimestamp(selectedOrder.collectedAt)}
                    </span>
                  </div>
                </div>

                {/* Payment Details (Cash + full UPI details) */}
                <div className="rounded-[12px] bg-surface-container-low border border-outline-variant p-3.5 space-y-2">
                  <div className="flex items-center justify-between gap-2">
                    <div>
                      <p className="font-caption text-[11px] uppercase text-secondary font-semibold">
                        Payment Details
                      </p>
                      <p className="font-label text-label font-semibold text-on-surface uppercase">
                        {selectedOrder.paymentMethod || 'cash'}
                        {selectedOrder.payment?.provider
                          ? ` · ${selectedOrder.payment.provider.replaceAll('_', ' ')}`
                          : ''}
                      </p>
                    </div>
                    <span className="px-2.5 py-0.5 rounded-full bg-emerald-100 text-emerald-800 font-caption text-caption font-semibold uppercase">
                      {(
                        selectedOrder.payment?.status ||
                        selectedOrder.paymentStatus ||
                        'paid'
                      ).replaceAll('_', ' ')}
                    </span>
                  </div>

                  {(selectedOrder.paymentMethod === 'upi' ||
                    selectedOrder.payment?.method === 'upi') &&
                    selectedOrder.payment && (
                      <div className="pt-2 border-t border-outline-variant/60 space-y-1 font-caption text-caption">
                        {selectedOrder.payment.ownerUpiSnapshot && (
                          <div className="flex justify-between gap-2">
                            <span className="text-secondary">Merchant UPI ID</span>
                            <span className="text-on-surface font-medium break-all text-right">
                              {selectedOrder.payment.ownerUpiSnapshot}
                            </span>
                          </div>
                        )}
                        {selectedOrder.payment.utr && (
                          <div className="flex justify-between gap-2">
                            <span className="text-secondary">UTR / Bank Ref</span>
                            <span className="text-on-surface font-medium tabular-nums">
                              {selectedOrder.payment.utr}
                            </span>
                          </div>
                        )}
                        {selectedOrder.payment.gatewayPaymentId && (
                          <div className="flex justify-between gap-2">
                            <span className="text-secondary">Payment ID</span>
                            <span className="text-on-surface font-medium tabular-nums">
                              {selectedOrder.payment.gatewayPaymentId}
                            </span>
                          </div>
                        )}
                        {selectedOrder.payment.gatewayOrderId && (
                          <div className="flex justify-between gap-2">
                            <span className="text-secondary">Gateway Order ID</span>
                            <span className="text-on-surface font-medium tabular-nums">
                              {selectedOrder.payment.gatewayOrderId}
                            </span>
                          </div>
                        )}
                        {selectedOrder.payment.merchantOrderId && (
                          <div className="flex justify-between gap-2">
                            <span className="text-secondary">Merchant Order ID</span>
                            <span className="text-on-surface font-medium tabular-nums truncate max-w-[200px]">
                              {selectedOrder.payment.merchantOrderId}
                            </span>
                          </div>
                        )}
                        {selectedOrder.payment.paidAt && (
                          <div className="flex justify-between gap-2">
                            <span className="text-secondary">Paid At</span>
                            <span className="text-on-surface font-medium tabular-nums">
                              {formatFullTimestamp(selectedOrder.payment.paidAt)}
                            </span>
                          </div>
                        )}
                        {selectedOrder.payment.refundId && (
                          <div className="flex justify-between gap-2">
                            <span className="text-secondary">Refund ID</span>
                            <span className="text-red-700 font-semibold tabular-nums">
                              {selectedOrder.payment.refundId}
                            </span>
                          </div>
                        )}
                        {selectedOrder.payment.refundedAt && (
                          <div className="flex justify-between gap-2">
                            <span className="text-secondary">Refunded At</span>
                            <span className="text-red-700 font-medium tabular-nums">
                              {formatFullTimestamp(selectedOrder.payment.refundedAt)}
                            </span>
                          </div>
                        )}
                      </div>
                    )}
                </div>

                {selectedOrder.note && (
                  <p className="font-caption text-caption text-secondary bg-warm-hero px-3 py-2 rounded-[8px]">
                    Note: {selectedOrder.note}
                  </p>
                )}

                <div className="flex items-center gap-2 pt-1">
                  <button
                    type="button"
                    onClick={() => handleReprintReceipt(selectedOrder)}
                    className="flex-1 min-h-[46px] px-4 rounded-[12px] bg-primary hover:bg-primary-pressed text-white font-label-lg text-label font-semibold flex items-center justify-center gap-1.5 transition"
                  >
                    <Icon name="print" className="text-[18px]" />
                    <span>Reprint Receipt</span>
                  </button>
                  <button
                    type="button"
                    onClick={() => setSelectedOrder(null)}
                    className="min-h-[46px] px-4 rounded-[12px] border border-outline-variant font-label text-label font-semibold"
                  >
                    Close
                  </button>
                </div>
              </div>
            </div>
          )}
        </div>
      )}
    </StaffIdleGuard>
  );
}
