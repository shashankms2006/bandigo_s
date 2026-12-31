'use client';

import React, { useEffect, useState } from 'react';
import Link from 'next/link';
import { useRouter } from 'next/navigation';
import { LanguageSwitcher } from '@/components/LanguageSwitcher';
import { ReverifyModal } from '@/components/ReverifyModal';
import { openCashfreeUpiCheckout } from '@/lib/cashfree-checkout';
import { showOrderToast } from '@/components/OrderStatusToast';
import { useI18n } from '@/lib/i18n';
import { canCreateStaffOrder } from '@/lib/roles';
import {
  SUPPORTED_LANGUAGES,
  type LangCode,
  type MenuItemRecord,
  type UserRole,
} from '@/lib/types';

interface TruckMenuViewProps {
  truckName: string;
  truckCode: string;
  isOnline: boolean;
  upiEnabled?: boolean;
  upiPayeeName?: string | null;
  viewerName: string | null;
  viewerRole?: UserRole | null;
  isAuthenticated: boolean;
  isCustomerSession?: boolean;
  backHref: string;
  isCustomerOrGuest: boolean;
  initialItems: MenuItemRecord[];
}

export function TruckMenuView({
  truckName,
  truckCode,
  isOnline,
  upiEnabled = false,
  upiPayeeName = null,
  viewerName,
  viewerRole = null,
  isAuthenticated,
  isCustomerSession = false,
  backHref,
  isCustomerOrGuest,
  initialItems,
}: TruckMenuViewProps) {
  const router = useRouter();
  const { locale, t } = useI18n();

  const [menuItems, setMenuItems] = useState<MenuItemRecord[]>(initialItems);
  const [liveIsOnline, setLiveIsOnline] = useState<boolean>(isOnline);

  const [translating, setTranslating] = useState(false);
  const [translateError, setTranslateError] = useState<string | null>(null);
  const [showOriginal, setShowOriginal] = useState(false);
  const [batchTranslated, setBatchTranslated] = useState<
    Record<string, { name: string; description: string }>
  >({});

  // Keep Customer QR menu in sync with live availability & edits across devices
  useEffect(() => {
    const refreshMenu = async () => {
      try {
        const res = await fetch(`/api/truck/${encodeURIComponent(truckCode)}/menu`, {
          cache: 'no-store',
        });
        if (!res.ok) return;
        const data = await res.json();
        if (typeof data.isOnline === 'boolean') {
          setLiveIsOnline(data.isOnline);
          if (!data.isOnline) {
            setCart({});
          }
        }
        if (Array.isArray(data.items)) {
          const nextItems = data.items as MenuItemRecord[];
          setMenuItems(nextItems);
          // Automatically remove items from cart if marked unavailable
          setCart((prev) => {
            const availIds = new Set(
              nextItems.filter((it) => it.isAvailable !== false).map((it) => it.id)
            );
            let changed = false;
            const copy = { ...prev };
            for (const key of Object.keys(copy)) {
              if (!availIds.has(key)) {
                delete copy[key];
                changed = true;
              }
            }
            return changed ? copy : prev;
          });
        }
      } catch {
        // Silent retry next interval
      }
    };

    const timer = window.setInterval(() => {
      if (document.visibilityState === 'visible') {
        void refreshMenu();
      }
    }, 10_000);
    const onVis = () => {
      if (document.visibilityState === 'visible') {
        void refreshMenu();
      }
    };
    document.addEventListener('visibilitychange', onVis);
    return () => {
      window.clearInterval(timer);
      document.removeEventListener('visibilitychange', onVis);
    };
  }, [truckCode]);

  // Cart & Checkout state (browsing requires no account; customer UPI checkout requires auth + reverify)
  const [cart, setCart] = useState<Record<string, number>>({});
  const [showReverify, setShowReverify] = useState(false);
  const [placingOrder, setPlacingOrder] = useState(false);
  const [checkoutError, setCheckoutError] = useState<string | null>(null);
  const [placedOrderNumber, setPlacedOrderNumber] = useState<string | null>(null);
  const [staffPayMethod, setStaffPayMethod] = useState<'cash' | 'upi'>('cash');
  const [showStaffCashModal, setShowStaffCashModal] = useState(false);
  const [walkInName, setWalkInName] = useState('');
  const [walkInPhone, setWalkInPhone] = useState('');

  // Restore cart if redirected from "Place Fresh Order" on an expired/refunded order
  useEffect(() => {
    try {
      const key = `bandigo_reorder_${truckCode}`;
      const raw = window.sessionStorage.getItem(key);
      if (raw) {
        const parsed = JSON.parse(raw) as Record<string, number>;
        if (parsed && typeof parsed === 'object') {
          setCart(parsed);
        }
        window.sessionStorage.removeItem(key);
      }
    } catch {
      // Ignore storage error
    }
  }, [truckCode]);

  const [chatInput, setChatInput] = useState('');
  const [chatLoading, setChatLoading] = useState(false);
  const [chatError, setChatError] = useState<string | null>(null);
  const [chatMessages, setChatMessages] = useState<
    Array<{ role: 'user' | 'assistant'; text: string }>
  >([]);

  const langNative =
    SUPPORTED_LANGUAGES.find((l) => l.code === locale)?.nativeLabel || 'English';

  const hasItems = menuItems.length > 0;
  const hasAnyTranslation =
    !showOriginal &&
    locale !== 'en' &&
    menuItems.some(
      (item) =>
        Boolean(batchTranslated[`${item.id}_${locale}`]) ||
        Boolean(item.translations?.[locale]?.name)
    );

  const cartEntries = menuItems
    .filter((item) => item.isAvailable !== false)
    .map((item) => ({ item, qty: cart[item.id] || 0 }))
    .filter((entry) => entry.qty > 0);
  const totalQty = cartEntries.reduce((sum, e) => sum + e.qty, 0);
  const totalPrice = cartEntries.reduce((sum, e) => sum + e.item.price * e.qty, 0);

  const adjustCart = (dishId: string, delta: number) => {
    if (delta > 0 && !liveIsOnline) {
      setCheckoutError('Truck is closed. Adding items is disabled until the truck opens.');
      return;
    }
    const target = menuItems.find((m) => m.id === dishId);
    if (delta > 0 && target && target.isAvailable === false) {
      setCheckoutError(`"${target.name}" is currently unavailable.`);
      return;
    }
    setPlacedOrderNumber(null);
    setCheckoutError(null);
    setCart((prev) => {
      const nextQty = Math.max(0, Math.min(20, (prev[dishId] || 0) + delta));
      if (nextQty === 0) {
        const copy = { ...prev };
        delete copy[dishId];
        return copy;
      }
      return { ...prev, [dishId]: nextQty };
    });
  };

  const initiateUpiOrder = async () => {
    if (cartEntries.length === 0 || placingOrder) return;
    if (!liveIsOnline) {
      setCheckoutError('Truck is closed. Orders are disabled until the truck opens.');
      return;
    }
    setPlacingOrder(true);
    setCheckoutError(null);
    try {
      const res = await fetch('/api/orders/initiate', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          truckCode,
          items: cartEntries.map((e) => ({ dishId: e.item.id, quantity: e.qty })),
        }),
      });
      const data = await res.json().catch(() => ({}));
      if (res.status === 401) {
        router.push(`/auth?role=customer&next=${encodeURIComponent(`/t/${truckCode}`)}`);
        return;
      }
      if (res.status === 403 && data.code === 'reverify_required') {
        setShowReverify(true);
        return;
      }
      if (!res.ok) {
        setCheckoutError(String(data.error || 'Could not initiate UPI payment.'));
        return;
      }
      setCart({});
      if (data.provider === 'cashfree' && typeof data.paymentSessionId === 'string' && data.paymentSessionId) {
        await openCashfreeUpiCheckout({
          paymentSessionId: data.paymentSessionId,
          redirectTarget: '_self',
          onError: (msg) => setCheckoutError(msg),
        });
      } else if (typeof data.redirectUrl === 'string' && data.redirectUrl) {
        router.push(data.redirectUrl);
      } else if (data.orderId) {
        router.push(`/customer/orders/${data.orderId}`);
      }
    } catch {
      setCheckoutError(t('errors.network'));
    } finally {
      setPlacingOrder(false);
    }
  };

  const submitStaffCashOrder = async (skipDetails: boolean) => {
    if (cartEntries.length === 0 || placingOrder) return;
    if (!liveIsOnline) {
      setCheckoutError('Truck is closed. Orders are disabled until the truck opens.');
      return;
    }
    setPlacingOrder(true);
    setCheckoutError(null);
    try {
      const res = await fetch('/api/orders/cash', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          items: cartEntries.map((e) => ({ dishId: e.item.id, quantity: e.qty })),
          ...(skipDetails
            ? {}
            : {
                customerName: walkInName.trim() || undefined,
                customerPhone: walkInPhone.trim() || undefined,
              }),
        }),
      });
      const data = await res.json().catch(() => ({}));
      if (!res.ok) {
        setCheckoutError(String(data.error || 'Could not place cash order.'));
        return;
      }
      setCart({});
      setWalkInName('');
      setWalkInPhone('');
      setShowStaffCashModal(false);
      const num = String(data.order?.orderNumber || 'OK');
      setPlacedOrderNumber(num);
      showOrderToast({
        kind: 'success',
        title: `Order ${num} placed!`,
        subtitle: 'Cash order sent to kitchen.',
        durationMs: 3000,
      });
    } catch {
      setCheckoutError(t('errors.network'));
    } finally {
      setPlacingOrder(false);
    }
  };

  const handleCheckoutClick = () => {
    if (totalQty === 0) return;
    if (!liveIsOnline) {
      setCheckoutError('Truck is closed. Orders are disabled until the truck opens.');
      return;
    }
    setCheckoutError(null);
    if (canCreateStaffOrder(viewerRole)) {
      if (staffPayMethod === 'cash') {
        setShowStaffCashModal(true);
      } else {
        void initiateUpiOrder();
      }
      return;
    }
    if (!isCustomerSession && !isAuthenticated) {
      router.push(`/auth?role=customer&next=${encodeURIComponent(`/t/${truckCode}`)}`);
      return;
    }
    if (!isCustomerSession) {
      setCheckoutError('Sign in as a Customer or Cashier to place orders.');
      return;
    }
    setShowReverify(true);
  };

  const handleTranslatePage = async () => {
    if (!hasItems || locale === 'en') return;
    if (!isAuthenticated) {
      setTranslateError('Sign in to translate live menu items on demand.');
      return;
    }

    setTranslating(true);
    setTranslateError(null);
    setShowOriginal(false);

    try {
      const texts: string[] = [];
      const mapping: Array<{ itemId: string; field: 'name' | 'description' }> = [];

      for (const item of menuItems) {
        texts.push(item.name);
        mapping.push({ itemId: item.id, field: 'name' });
        if (item.description.trim()) {
          texts.push(item.description);
          mapping.push({ itemId: item.id, field: 'description' });
        }
      }

      const res = await fetch('/api/ai/translate', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ texts, targetLang: locale }),
      });

      const data = await res.json();
      if (!res.ok) {
        setTranslateError(data.error || 'Could not translate menu right now.');
        return;
      }

      const translatedArr = Array.isArray(data.translations)
        ? (data.translations as string[])
        : [];
      const nextMap: Record<string, { name: string; description: string }> = {
        ...batchTranslated,
      };

      for (const item of menuItems) {
        nextMap[`${item.id}_${locale}`] = {
          name: item.name,
          description: item.description,
        };
      }

      mapping.forEach((m, idx) => {
        const key = `${m.itemId}_${locale}`;
        const value = translatedArr[idx];
        if (value) {
          nextMap[key][m.field] = value;
        }
      });

      setBatchTranslated(nextMap);
    } catch {
      setTranslateError(t('errors.network'));
    } finally {
      setTranslating(false);
    }
  };

  const handleAskAssistant = async (e: React.FormEvent) => {
    e.preventDefault();
    const q = chatInput.trim();
    if (q.length < 2 || chatLoading) return;

    if (!isAuthenticated) {
      setChatError('Sign in to ask the menu assistant.');
      return;
    }

    setChatLoading(true);
    setChatError(null);
    setChatInput('');
    setChatMessages((prev) => [...prev, { role: 'user', text: q }]);

    try {
      const res = await fetch('/api/ai/menu-chat', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          truckCode,
          question: q,
          lang: locale,
        }),
      });
      const data = await res.json();
      if (!res.ok) {
        setChatError(data.error || 'Menu assistant is unavailable right now.');
        return;
      }
      setChatMessages((prev) => [
        ...prev,
        { role: 'assistant', text: String(data.answer || '') },
      ]);
    } catch {
      setChatError(t('errors.network'));
    } finally {
      setChatLoading(false);
    }
  };

  return (
    <div className="min-h-[100dvh] bg-surface-container-low md:bg-warm-hero flex flex-col items-center justify-center p-5 pb-24">
      <div className="w-full max-w-[390px] bg-white rounded-[16px] shadow-ambient border border-outline-variant p-6 space-y-5">
        {/* Header with Back / Home exit */}
        <div className="flex items-center justify-between gap-2 flex-wrap">
          <div className="flex items-center gap-2 min-w-0">
            <Link
              href={isCustomerSession ? '/customer' : backHref}
              aria-label={isCustomerSession ? 'Back to Home' : t('common.back')}
              className="w-10 h-10 rounded-full bg-surface-container-low border border-outline-variant hover:bg-surface-container flex items-center justify-center text-on-surface shrink-0 transition"
            >
              <span aria-hidden="true" className="material-symbols-outlined text-[20px]">
                arrow_back
              </span>
            </Link>
            <img
              src="/images/logo.png"
              alt="BandiGo Logo"
              className="w-9 h-9 rounded-[10px] object-cover shrink-0"
            />
            <span className="font-heading text-heading font-bold text-primary tracking-tight">
              {t('common.brand')}
            </span>
          </div>

          <LanguageSwitcher />
        </div>

        {/* Quick Navigation Bar (Home / Scan) */}
        <div className="flex items-center gap-2">
          <Link
            href={isCustomerSession ? '/customer' : backHref}
            className="flex-1 min-h-[42px] px-3 rounded-[12px] bg-surface-container-low hover:bg-surface-container border border-outline-variant text-on-surface font-label text-label font-semibold flex items-center justify-center gap-1.5 transition"
          >
            <span aria-hidden="true" className="material-symbols-outlined text-[18px] text-primary">
              home
            </span>
            <span>{isCustomerSession ? 'Home' : 'Back'}</span>
          </Link>
          {isCustomerOrGuest && (
            <Link
              href="/customer/scan"
              className="flex-1 min-h-[42px] px-3 rounded-[12px] bg-surface-container-low hover:bg-surface-container border border-outline-variant text-on-surface font-label text-label font-semibold flex items-center justify-center gap-1.5 transition"
            >
              <span aria-hidden="true" className="material-symbols-outlined text-[18px] text-primary">
                qr_code_scanner
              </span>
              <span>Scan QR</span>
            </Link>
          )}
        </div>

        {/* Small greeting if customer is remembered */}
        {viewerName && (
          <div className="rounded-[10px] bg-warm-hero border border-outline-variant px-3 py-2 flex items-center justify-between gap-2">
            <span className="font-label text-label text-on-surface font-medium truncate">
              {t('pin.welcomeBack', { name: viewerName })}
            </span>
            {!isAuthenticated && (
              <Link
                href={`/auth?role=customer&next=${encodeURIComponent(`/t/${truckCode}`)}`}
                className="font-caption text-caption font-semibold text-primary hover:underline shrink-0"
              >
                {t('auth.signInTab')}
              </Link>
            )}
          </div>
        )}

        {/* Truck header (name always kept as written by owner) */}
        <div className="space-y-2">
          <div className="flex items-center justify-between gap-2 flex-wrap">
            <span className="inline-flex items-center gap-1.5 px-3 py-1 rounded-full bg-surface-container-low border border-outline-variant font-caption text-caption font-semibold text-on-surface tabular-nums">
              <span aria-hidden="true" className="material-symbols-outlined text-[15px] text-primary">
                local_shipping
              </span>
              <span>{truckCode}</span>
            </span>

            <span
              className={`inline-flex items-center gap-1.5 px-3 py-1 rounded-full font-caption text-caption font-semibold ${
                liveIsOnline
                  ? 'bg-primary-tint text-primary'
                  : 'bg-surface-container-low text-secondary'
              }`}
            >
              <span
                className={`w-2 h-2 rounded-full ${
                  liveIsOnline ? 'bg-primary' : 'bg-secondary'
                }`}
              />
              {liveIsOnline ? t('common.online') : t('common.offline')}
            </span>
          </div>

          <h1 className="font-display-sm text-display-sm text-on-surface break-words">
            {truckName}
          </h1>

          {!liveIsOnline && (
            <div
              role="alert"
              className="rounded-[12px] bg-red-50 border border-red-200 px-3.5 py-2.5 flex items-center gap-2 text-red-800 font-label text-label font-semibold"
            >
              <span aria-hidden="true" className="material-symbols-outlined text-[20px] shrink-0">
                storefront
              </span>
              <span>Truck is closed — ordering and adding items are currently disabled.</span>
            </div>
          )}
        </div>

        {/* Order confirmation banner */}
        {placedOrderNumber && (
          <div className="rounded-[14px] bg-emerald-50 border border-emerald-300 p-4 space-y-1">
            <div className="flex items-center gap-2 text-emerald-900 font-heading text-body-lg font-bold">
              <span aria-hidden="true" className="material-symbols-outlined text-[20px]">
                check_circle
              </span>
              <span>{t('customer.orderPlacedTitle', { number: placedOrderNumber })}</span>
            </div>
            <p className="font-caption text-caption text-emerald-800">
              {t('customer.orderPlacedSubtitle')}
            </p>
          </div>
        )}

        {/* Translate bar */}
        {hasItems && locale !== 'en' && (
          <div className="flex items-center justify-between gap-2 flex-wrap rounded-[12px] bg-warm-hero border border-outline-variant px-3 py-2.5">
            <button
              type="button"
              onClick={
                hasAnyTranslation && !showOriginal
                  ? () => setShowOriginal(true)
                  : handleTranslatePage
              }
              disabled={translating}
              className="inline-flex items-center gap-1.5 font-label text-label font-semibold text-primary hover:text-primary-pressed disabled:opacity-60 min-h-[36px] text-left"
            >
              <span aria-hidden="true" className="material-symbols-outlined text-[18px]">
                translate
              </span>
              <span>
                {translating
                  ? t('customer.translatingPage')
                  : hasAnyTranslation && !showOriginal
                  ? t('customer.showOriginal')
                  : t('customer.translatePage', { lang: langNative })}
              </span>
            </button>

            {hasAnyTranslation && !showOriginal && (
              <span className="inline-flex items-center gap-1 px-2 py-0.5 rounded-full bg-primary-tint text-primary font-caption text-caption font-semibold">
                {t('customer.translatedBadge')}
              </span>
            )}
          </div>
        )}

        {translateError && (
          <div className="rounded-[12px] bg-error-tint border border-error/20 px-3 py-2 font-caption text-caption text-error">
            {translateError}
          </div>
        )}

        {/* Menu list */}
        {hasItems ? (
          <div className="space-y-3">
            {menuItems.map((item) => {
              const isAvailable = item.isAvailable !== false;
              const runtimeTranslated = batchTranslated[`${item.id}_${locale}`];
              const savedTranslated =
                locale !== 'en' ? item.translations?.[locale] : undefined;
              const useTranslated = !showOriginal && locale !== 'en';

              const displayName =
                (useTranslated && (runtimeTranslated?.name || savedTranslated?.name)) ||
                item.name;
              const displayDesc =
                (useTranslated &&
                  (runtimeTranslated?.description || savedTranslated?.description)) ||
                item.description;
              const qty = cart[item.id] || 0;

              return (
                <div
                  key={item.id}
                  className={`rounded-[14px] border p-3.5 space-y-2.5 ${
                    isAvailable
                      ? 'border-outline-variant bg-white'
                      : 'border-outline-variant bg-surface-container-low/70'
                  }`}
                >
                  <div className="flex items-start gap-3">
                    {item.imageId && (
                      <div className="shrink-0 space-y-1">
                        <img
                          src={`/api/menu-images/${item.imageId}`}
                          alt={displayName}
                          className={`w-20 h-20 rounded-[12px] object-cover border border-outline-variant ${
                            !isAvailable ? 'grayscale opacity-60' : ''
                          }`}
                        />
                        {item.imageAiGenerated && (
                          <span className="block text-center px-1.5 py-0.5 rounded bg-primary-tint text-primary font-caption text-[10px] font-semibold">
                            {t('ownerMenu.aiGeneratedLabel')}
                          </span>
                        )}
                      </div>
                    )}
                    <div className="min-w-0 flex-1 space-y-1">
                      <div className="flex items-center justify-between gap-2">
                        <span
                          className={`inline-flex items-center gap-1 px-2 py-0.5 rounded-full font-caption text-[11px] font-semibold ${
                            item.isVeg
                              ? 'bg-emerald-50 text-emerald-700'
                              : 'bg-primary-tint text-primary'
                          }`}
                        >
                          <span
                            className={`w-1.5 h-1.5 rounded-full ${
                              item.isVeg ? 'bg-emerald-600' : 'bg-primary'
                            }`}
                          />
                          {item.isVeg ? t('customer.veg') : t('customer.nonVeg')}
                        </span>

                        <span className="font-heading text-body-lg font-bold text-on-surface tabular-nums shrink-0">
                          ₹{item.price}
                        </span>
                      </div>

                      <h2
                        className={`font-heading text-body-lg font-bold break-words ${
                          isAvailable ? 'text-on-surface' : 'text-secondary line-through'
                        }`}
                      >
                        {displayName}
                      </h2>

                      {displayDesc && (
                        <p className="font-body text-label text-secondary break-words">
                          {displayDesc}
                        </p>
                      )}
                    </div>
                  </div>

                  <div className="flex items-center justify-between gap-2 pt-1">
                    <div className="flex items-center gap-1.5 flex-wrap">
                      {!isAvailable && (
                        <span className="inline-flex items-center px-2 py-0.5 rounded-full bg-red-100 text-red-800 font-caption text-[11px] font-semibold">
                          {t('ownerMenu.unavailable')}
                        </span>
                      )}
                      {item.tags.map((tag) => (
                        <span
                          key={tag}
                          className="inline-flex items-center px-2 py-0.5 rounded-full bg-surface-container-low font-caption text-[11px] text-secondary"
                        >
                          {tag}
                        </span>
                      ))}
                    </div>

                    {!liveIsOnline ? (
                      <span className="inline-flex items-center px-3 min-h-[40px] rounded-[10px] bg-surface-container-highest text-secondary font-caption text-caption font-semibold shrink-0">
                        Truck is closed
                      </span>
                    ) : !isAvailable ? (
                      <span className="inline-flex items-center px-3 min-h-[40px] rounded-[10px] bg-surface-container-highest text-secondary font-caption text-caption font-semibold shrink-0">
                        {t('ownerMenu.unavailable')}
                      </span>
                    ) : qty === 0 ? (
                      <button
                        type="button"
                        onClick={() => adjustCart(item.id, 1)}
                        className="min-h-[40px] px-3.5 rounded-[10px] border border-primary text-primary hover:bg-primary-tint font-label-lg text-caption font-semibold shrink-0 transition"
                      >
                        + {t('customer.addItem')}
                      </button>
                    ) : (
                      <div className="inline-flex items-center rounded-[10px] border border-primary bg-primary-tint/50 overflow-hidden shrink-0">
                        <button
                          type="button"
                          aria-label={`Remove one ${displayName}`}
                          onClick={() => adjustCart(item.id, -1)}
                          className="w-9 h-9 flex items-center justify-center text-primary font-bold"
                        >
                          −
                        </button>
                        <span className="px-2 font-label-lg text-label tabular-nums text-on-surface">
                          {qty}
                        </span>
                        <button
                          type="button"
                          aria-label={`Add one ${displayName}`}
                          onClick={() => adjustCart(item.id, 1)}
                          className="w-9 h-9 flex items-center justify-center text-primary font-bold"
                        >
                          +
                        </button>
                      </div>
                    )}
                  </div>
                </div>
              );
            })}
          </div>
        ) : (
          <div className="rounded-[16px] bg-warm-hero border border-outline-variant p-5 flex items-start gap-4">
            <div className="w-12 h-12 rounded-[12px] bg-primary-tint text-primary flex items-center justify-center shrink-0">
              <span aria-hidden="true" className="material-symbols-outlined text-[26px]">
                restaurant_menu
              </span>
            </div>
            <div>
              <h2 className="font-heading text-heading text-on-surface">
                {t('customer.menuComingSoon')}
              </h2>
              <p className="font-body text-label text-secondary mt-1">
                {t('customer.menuComingSoonBody')}
              </p>
            </div>
          </div>
        )}

        {/* Menu Assistant */}
        <section className="rounded-[16px] bg-warm-hero border border-outline-variant p-4 space-y-3">
          <div className="flex items-center justify-between gap-2">
            <div className="flex items-center gap-1.5">
              <span aria-hidden="true" className="material-symbols-outlined text-[18px] text-primary">
                auto_awesome
              </span>
              <h2 className="font-heading text-body-lg font-bold text-on-surface">
                {t('customer.menuAssistantTitle')}
              </h2>
            </div>
            <span className="px-2 py-0.5 rounded-full bg-primary-tint text-primary font-caption text-[11px] font-bold">
              {t('customer.aiBadge')}
            </span>
          </div>

          {chatMessages.length > 0 && (
            <div className="space-y-2 max-h-56 overflow-y-auto pr-1">
              {chatMessages.map((msg, idx) => (
                <div
                  key={idx}
                  className={`rounded-[12px] px-3 py-2 font-body text-label break-words ${
                    msg.role === 'user'
                      ? 'bg-white border border-outline-variant text-on-surface ml-6'
                      : 'bg-primary-tint/50 border border-primary/15 text-on-surface mr-4'
                  }`}
                >
                  {msg.text}
                </div>
              ))}
            </div>
          )}

          {chatError && (
            <div className="rounded-[10px] bg-error-tint border border-error/20 px-3 py-2 font-caption text-caption text-error">
              {chatError}
            </div>
          )}

          <form onSubmit={handleAskAssistant} className="flex items-center gap-2">
            <input
              type="text"
              maxLength={250}
              value={chatInput}
              onChange={(e) => setChatInput(e.target.value)}
              placeholder={t('customer.menuAssistantPlaceholder')}
              aria-label={t('customer.menuAssistantTitle')}
              className="flex-1 min-w-0 h-14 px-3.5 rounded-[12px] bg-white border border-outline-variant font-body text-label text-on-surface placeholder:text-placeholder focus:outline-none focus:ring-2 focus:ring-primary"
            />
            <button
              type="submit"
              disabled={chatLoading || chatInput.trim().length < 2}
              className="min-h-[56px] px-4 rounded-[12px] bg-primary hover:bg-primary-pressed text-white font-label-lg text-label disabled:opacity-50 shrink-0 transition"
            >
              {chatLoading ? '...' : t('customer.menuAssistantSend')}
            </button>
          </form>
        </section>

        <div className="flex items-center gap-2.5">
          {isCustomerSession && (
            <Link
              href="/customer"
              className="flex-1 min-h-[52px] py-2.5 px-4 rounded-[16px] bg-white border border-outline-variant hover:bg-surface-container-low text-on-surface font-label-lg text-label flex items-center justify-center gap-2 transition text-center"
            >
              <span aria-hidden="true" className="material-symbols-outlined text-[20px] text-primary shrink-0">
                home
              </span>
              <span>Home</span>
            </Link>
          )}
          <Link
            href={backHref}
            className="flex-1 min-h-[52px] py-2.5 px-4 rounded-[16px] bg-surface-container-low hover:bg-surface-container text-on-surface font-label-lg text-label flex items-center justify-center gap-2 transition text-center"
          >
            <span aria-hidden="true" className="material-symbols-outlined text-[20px] text-primary shrink-0">
              qr_code_scanner
            </span>
            <span>
              {isCustomerOrGuest ? t('customer.scanAnother') : t('common.back')}
            </span>
          </Link>
        </div>
      </div>

      {/* Sticky Checkout Bar */}
      {totalQty > 0 && (
        <div className="fixed bottom-4 left-0 right-0 z-30 px-5 flex justify-center">
          <div className="w-full max-w-[390px] rounded-[16px] bg-[#1C1C1C] text-white shadow-ambient px-4 py-3 space-y-2.5">
            {checkoutError && (
              <p className="font-caption text-caption text-amber-300">{checkoutError}</p>
            )}
            {canCreateStaffOrder(viewerRole) && (
              <div className="grid grid-cols-2 gap-1.5 bg-white/10 p-1 rounded-[10px]">
                {(['cash', 'upi'] as const).map((m) => (
                  <button
                    key={m}
                    type="button"
                    onClick={() => setStaffPayMethod(m)}
                    className={`min-h-[34px] rounded-[8px] font-caption text-caption font-semibold uppercase transition ${
                      staffPayMethod === m
                        ? 'bg-white text-[#1C1C1C]'
                        : 'text-white/80 hover:text-white'
                    }`}
                  >
                    {m === 'cash' ? 'Cash (Walk-up)' : 'UPI'}
                  </button>
                ))}
              </div>
            )}
            <div className="flex items-center justify-between gap-3">
              <div>
                <p className="font-caption text-caption text-white/75 tabular-nums">
                  {totalQty} {totalQty === 1 ? 'item' : 'items'}
                </p>
                <p className="font-heading text-heading font-bold tabular-nums">
                  ₹{totalPrice}
                </p>
              </div>
              <button
                type="button"
                disabled={placingOrder || !liveIsOnline}
                onClick={handleCheckoutClick}
                className="min-h-[48px] px-5 rounded-[12px] bg-primary hover:bg-primary-pressed text-white font-label-lg text-label transition disabled:opacity-60"
              >
                {!liveIsOnline
                  ? 'Truck is closed'
                  : placingOrder
                  ? t('common.loading')
                  : canCreateStaffOrder(viewerRole)
                  ? staffPayMethod === 'cash'
                    ? 'Place Cash Order'
                    : 'Pay via UPI'
                  : 'Pay via UPI'}
              </button>
            </div>
            {!canCreateStaffOrder(viewerRole) && (
              <p className="font-caption text-[11px] text-white/70 text-center">
                UPI pre-payment only{upiPayeeName ? ` · Paying ${upiPayeeName}` : ''}
                {!upiEnabled ? ' (Dev mock enabled)' : ''}
              </p>
            )}
          </div>
        </div>
      )}

      {/* Staff Cash Walk-up Details Modal */}
      {showStaffCashModal && canCreateStaffOrder(viewerRole) && (
        <div
          role="dialog"
          aria-modal="true"
          className="fixed inset-0 z-50 bg-black/45 flex items-center justify-center p-5"
          onClick={() => !placingOrder && setShowStaffCashModal(false)}
        >
          <div
            onClick={(e) => e.stopPropagation()}
            className="w-full max-w-[390px] bg-white rounded-[16px] shadow-ambient border border-outline-variant p-5 space-y-4"
          >
            <h2 className="font-heading text-heading text-on-surface">
              Cash Walk-up Order · ₹{totalPrice}
            </h2>
            <p className="font-caption text-caption text-secondary">
              Customer details are optional for walk-up cash orders.
            </p>
            <div className="space-y-3">
              <input
                type="text"
                maxLength={60}
                value={walkInName}
                onChange={(e) => setWalkInName(e.target.value)}
                placeholder="Customer Name (optional)"
                className="w-full h-12 px-3 rounded-[10px] bg-surface-container-low border border-outline-variant font-body text-label"
              />
              <input
                type="tel"
                maxLength={16}
                value={walkInPhone}
                onChange={(e) => setWalkInPhone(e.target.value)}
                placeholder="Mobile Number e.g. 9876543210 (optional)"
                className="w-full h-12 px-3 rounded-[10px] bg-surface-container-low border border-outline-variant font-body text-label"
              />
            </div>
            {checkoutError && (
              <p role="alert" className="font-caption text-caption text-error">
                {checkoutError}
              </p>
            )}
            <div className="space-y-2">
              <button
                type="button"
                disabled={placingOrder}
                onClick={() => void submitStaffCashOrder(false)}
                className="w-full min-h-[48px] rounded-[12px] bg-primary hover:bg-primary-pressed text-white font-label-lg text-label font-semibold disabled:opacity-60"
              >
                {placingOrder ? 'Placing…' : 'Place Cash Order'}
              </button>
            </div>
          </div>
        </div>
      )}

      {/* Re-verify before UPI payment (Customers only) */}
      <ReverifyModal
        open={showReverify}
        title={t('reverify.paymentTitle')}
        subtitle={t('reverify.paymentSubtitle', { total: totalPrice })}
        onClose={() => setShowReverify(false)}
        onVerified={() => {
          setShowReverify(false);
          void initiateUpiOrder();
        }}
      />
    </div>
  );
}
