'use client';

import React, { useEffect, useState } from 'react';
import Link from 'next/link';
import { useRouter } from 'next/navigation';
import { CustomerShell } from '@/components/CustomerShell';
import { showDevOtpPopup } from '@/components/DevOtpPopup';
import { Icon } from '@/components/Icon';
import { LanguageSwitcher } from '@/components/LanguageSwitcher';
import { ReverifyModal } from '@/components/ReverifyModal';
import { useI18n } from '@/lib/i18n';
import { extractTenDigits, formatTenDigits, isValidIndianTenDigits, normalizeIndianPhone } from '@/lib/phone';
import type { OrderRecord } from '@/lib/types';

export default function CustomerDashboardPage() {
  const router = useRouter();
  const { t } = useI18n();

  const [name, setName] = useState('');
  const [loading, setLoading] = useState(true);
  const [signingOut, setSigningOut] = useState(false);

  // Sensitive actions requiring re-verification (full order history & change phone)
  const [pendingAction, setPendingAction] = useState<'orders' | 'phone' | null>(null);
  const [showReverify, setShowReverify] = useState(false);

  const [orders, setOrders] = useState<OrderRecord[] | null>(null);
  const [ordersLoading, setOrdersLoading] = useState(false);
  const [ordersError, setOrdersError] = useState<string | null>(null);

  const [showPhoneForm, setShowPhoneForm] = useState(false);
  const [newPhoneDigits, setNewPhoneDigits] = useState('');
  const [phoneOtp, setPhoneOtp] = useState('');
  const [otpSent, setOtpSent] = useState(false);
  const [phoneBusy, setPhoneBusy] = useState(false);
  const [phoneError, setPhoneError] = useState<string | null>(null);
  const [phoneSuccess, setPhoneSuccess] = useState<string | null>(null);

  useEffect(() => {
    fetch('/api/truck/status', { cache: 'no-store' })
      .then((res) => (res.ok ? res.json() : null))
      .then((data: { user?: { name?: string } } | null) => {
        if (data?.user?.name) {
          setName(data.user.name);
        }
        setLoading(false);
      })
      .catch(() => setLoading(false));
  }, []);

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

  const fetchOrderHistory = async () => {
    setOrdersLoading(true);
    setOrdersError(null);
    try {
      const res = await fetch('/api/customer/orders', { cache: 'no-store' });
      const data = await res.json();
      if (res.status === 403 && data.code === 'reverify_required') {
        setPendingAction('orders');
        setShowReverify(true);
        return;
      }
      if (!res.ok) {
        setOrdersError(data.error || 'Could not load orders.');
        return;
      }
      setOrders(Array.isArray(data.orders) ? (data.orders as OrderRecord[]) : []);
    } catch {
      setOrdersError(t('errors.network'));
    } finally {
      setOrdersLoading(false);
    }
  };

  const openChangePhone = async () => {
    setPhoneError(null);
    setPhoneSuccess(null);
    const res = await fetch('/api/auth/reverify', { cache: 'no-store' }).catch(() => null);
    const data = res ? await res.json().catch(() => null) : null;
    if (data?.verified) {
      setShowPhoneForm(true);
    } else {
      setPendingAction('phone');
      setShowReverify(true);
    }
  };

  const handleSendNewPhoneOtp = async () => {
    if (!isValidIndianTenDigits(newPhoneDigits) || phoneBusy) return;
    setPhoneBusy(true);
    setPhoneError(null);
    try {
      const res = await fetch('/api/auth/send-otp', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          phone: normalizeIndianPhone(newPhoneDigits),
          purpose: 'phone_change',
        }),
      });
      const data = await res.json();
      if (!res.ok) {
        setPhoneError(data.error || 'Could not send OTP.');
        return;
      }
      if (data?.devOtp) {
        showDevOtpPopup(String(data.devOtp), normalizeIndianPhone(newPhoneDigits));
      }
      setOtpSent(true);
    } catch {
      setPhoneError(t('errors.network'));
    } finally {
      setPhoneBusy(false);
    }
  };

  const handleUpdatePhone = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!isValidIndianTenDigits(newPhoneDigits) || phoneOtp.length !== 6 || phoneBusy) return;
    setPhoneBusy(true);
    setPhoneError(null);
    try {
      const res = await fetch('/api/auth/change-phone', {
        method: 'PATCH',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          newPhone: normalizeIndianPhone(newPhoneDigits),
          code: phoneOtp,
        }),
      });
      const data = await res.json();
      if (res.status === 403 && data.code === 'reverify_required') {
        setPendingAction('phone');
        setShowReverify(true);
        return;
      }
      if (!res.ok) {
        setPhoneError(data.error || 'Could not update phone number.');
        return;
      }
      setShowPhoneForm(false);
      setNewPhoneDigits('');
      setPhoneOtp('');
      setOtpSent(false);
      setPhoneSuccess(t('customerDash.phoneUpdated'));
    } catch {
      setPhoneError(t('errors.network'));
    } finally {
      setPhoneBusy(false);
    }
  };

  return (
    <CustomerShell>
      <div className="flex flex-col flex-1">
        <header className="w-full px-5 py-4 bg-white border-b border-outline-variant/70 flex items-center justify-between gap-2">
          <div className="flex items-center gap-2 min-w-0">
            <img
              src="/images/logo.png"
              alt="BandiGo Logo"
              className="w-8 h-8 rounded-[8px] object-cover shrink-0"
            />
            <span className="font-heading text-heading font-bold text-primary truncate">
              {t('common.brand')}
            </span>
          </div>

          <div className="flex items-center gap-1.5 shrink-0">
            <LanguageSwitcher variant="light" />
            <button
              type="button"
              disabled={signingOut}
              onClick={() => void handleSignOut()}
              aria-label={t('common.signOut')}
              className="min-h-[40px] px-3 rounded-full border border-outline-variant bg-white hover:bg-surface-container-low text-on-surface font-label-lg text-caption flex items-center gap-1 transition"
            >
              <Icon name="logout" className="text-[16px] text-primary" />
              <span>{t('common.signOut')}</span>
            </button>
          </div>
        </header>

        <div className="p-5 space-y-5 flex-1">
          {/* Greeting + Primary CTA */}
          <section className="rounded-[16px] bg-warm-hero border border-outline-variant p-5 space-y-4">
            <div>
              <h1 className="font-display-sm text-display-sm text-on-surface">
                {loading
                  ? t('common.loading')
                  : t('customerDash.greeting', { name: name || t('roles.customer') })}
              </h1>
              <p className="font-body text-label text-secondary mt-1">
                {t('customerDash.subtitle')}
              </p>
            </div>

            <Link
              href="/customer/scan"
              className="w-full min-h-[56px] py-2.5 px-4 rounded-[16px] bg-primary hover:bg-primary-pressed text-white font-label-lg text-body-lg flex items-center justify-center gap-2 shadow-sm transition active:scale-[0.98]"
            >
              <Icon name="qr_code_scanner" className="text-[22px]" />
              <span>{t('customerDash.scanCta')}</span>
            </Link>
          </section>

          {/* Full Order History (Requires Re-verification) */}
          <section className="rounded-[16px] bg-white border border-outline-variant p-5 space-y-3">
            <div className="flex items-center justify-between gap-2">
              <div className="flex items-center gap-2">
                <Icon name="receipt_long" className="text-[20px] text-primary" />
                <h2 className="font-heading text-body-lg font-bold text-on-surface">
                  {t('customerDash.orders')}
                </h2>
              </div>
              <button
                type="button"
                disabled={ordersLoading}
                onClick={() => void fetchOrderHistory()}
                className="font-label text-caption font-semibold text-primary hover:underline"
              >
                {ordersLoading
                  ? t('common.loading')
                  : orders === null
                  ? t('customerDash.viewOrderHistory')
                  : t('common.change')}
              </button>
            </div>

            {ordersError && (
              <p className="font-caption text-caption text-error">{ordersError}</p>
            )}

            {orders === null ? (
              <p className="font-body text-label text-secondary">
                {t('customerDash.ordersProtectedHint')}
              </p>
            ) : orders.length === 0 ? (
              <p className="font-body text-label text-secondary">
                {t('customerDash.ordersEmpty')}
              </p>
            ) : (
              <ul className="space-y-2.5">
                {orders.map((ord) => (
                  <li key={ord.id}>
                    <Link
                      href={`/customer/orders/${encodeURIComponent(ord.id)}`}
                      className="block rounded-[12px] bg-surface-container-low border border-outline-variant hover:border-primary/40 p-3 space-y-1 transition"
                    >
                      <div className="flex items-center justify-between gap-2">
                        <span className="font-label-lg text-label text-on-surface">
                          {ord.truckName} · {ord.orderNumber || 'Awaiting payment'}
                        </span>
                        <span className="font-heading text-label font-bold text-primary tabular-nums">
                          ₹{ord.total}
                        </span>
                      </div>
                      <p className="font-caption text-caption text-secondary">
                        {ord.items.map((i) => `${i.quantity}× ${i.name}`).join(', ')}
                      </p>
                      <div className="flex items-center justify-between gap-2 flex-wrap">
                        <p
                          className={`font-caption text-[11px] font-semibold uppercase ${
                            ord.status === 'ready'
                              ? 'text-emerald-700'
                              : ord.status === 'expired' || ord.status === 'expired_refunded'
                              ? 'text-red-700'
                              : ord.status === 'payment_pending' || ord.status === 'partially_ready'
                              ? 'text-amber-700'
                              : 'text-secondary'
                          }`}
                        >
                          {ord.status === 'payment_pending'
                            ? 'Awaiting UPI Payment'
                            : ord.status === 'expired'
                            ? 'Payment Expired'
                            : ord.status === 'expired_refunded'
                            ? 'Expired — Auto-Refunded'
                            : ord.status === 'ready'
                            ? 'Ready for Pickup!'
                            : ord.status === 'collected' || ord.status === 'completed'
                            ? 'Collected'
                            : ord.status === 'partially_ready'
                            ? 'Partially Ready'
                            : ord.status === 'placed' || ord.status === 'new'
                            ? 'Pending'
                            : ord.status}
                        </p>
                        {ord.status === 'ready' && ord.customerNotifiedAt && (
                          <span className="px-2 py-0.5 rounded-full bg-emerald-100 text-emerald-800 font-caption text-[11px] font-semibold">
                            Please collect at counter
                          </span>
                        )}
                        {ord.status === 'expired_refunded' && ord.payment?.refundId && (
                          <span className="font-caption text-[10px] text-red-800 tabular-nums">
                            Refund: {ord.payment.refundId}
                          </span>
                        )}
                      </div>
                    </Link>
                  </li>
                ))}
              </ul>
            )}
          </section>

          {/* Profile, Language & Change Phone */}
          <section className="rounded-[16px] bg-surface-container-low border border-outline-variant p-4 space-y-3">
            <div className="flex items-center justify-between gap-3">
              <div className="min-w-0">
                <p className="font-label-lg text-label text-on-surface">
                  {t('customerDash.profile')}
                </p>
                <p className="font-caption text-caption text-secondary truncate">
                  {name || t('roles.customer')}
                </p>
              </div>
              <LanguageSwitcher variant="light" />
            </div>

            {phoneSuccess && (
              <p className="font-caption text-caption text-emerald-700">{phoneSuccess}</p>
            )}

            {!showPhoneForm ? (
              <button
                type="button"
                onClick={() => void openChangePhone()}
                className="font-caption text-caption font-semibold text-primary hover:underline"
              >
                {t('customerDash.changePhoneBtn')}
              </button>
            ) : (
              <form onSubmit={handleUpdatePhone} className="space-y-2.5 pt-2 border-t border-outline-variant">
                <div className="h-12 w-full rounded-[10px] bg-white border border-outline-variant flex items-center px-3">
                  <span className="font-label text-label font-semibold pr-2">+91</span>
                  <input
                    type="tel"
                    inputMode="numeric"
                    value={formatTenDigits(newPhoneDigits)}
                    maxLength={11}
                    onChange={(e) => setNewPhoneDigits(extractTenDigits(e.target.value))}
                    placeholder={t('auth.phonePlaceholder')}
                    className="w-full h-full bg-transparent focus:outline-none font-label text-label tabular-nums"
                  />
                  <button
                    type="button"
                    disabled={!isValidIndianTenDigits(newPhoneDigits) || phoneBusy}
                    onClick={() => void handleSendNewPhoneOtp()}
                    className="font-caption text-caption font-semibold text-primary shrink-0 disabled:text-placeholder"
                  >
                    {t('auth.sendCode')}
                  </button>
                </div>

                {otpSent && (
                  <div className="flex items-center gap-2">
                    <input
                      type="text"
                      inputMode="numeric"
                      maxLength={6}
                      value={phoneOtp}
                      onChange={(e) => setPhoneOtp(e.target.value.replace(/\D/g, '').slice(0, 6))}
                      placeholder="OTP"
                      className="flex-1 h-12 px-3 rounded-[10px] bg-white border border-outline-variant font-label text-label tabular-nums"
                    />
                    <button
                      type="submit"
                      disabled={phoneOtp.length !== 6 || phoneBusy}
                      className="h-12 px-4 rounded-[10px] bg-primary text-white font-label text-caption font-semibold disabled:opacity-50"
                    >
                      {t('common.save')}
                    </button>
                  </div>
                )}

                {phoneError && (
                  <p className="font-caption text-caption text-error">{phoneError}</p>
                )}
              </form>
            )}
          </section>
        </div>
      </div>

      <ReverifyModal
        open={showReverify}
        onClose={() => {
          setShowReverify(false);
          setPendingAction(null);
        }}
        onVerified={() => {
          const action = pendingAction;
          setShowReverify(false);
          setPendingAction(null);
          if (action === 'orders') {
            void fetchOrderHistory();
          } else if (action === 'phone') {
            setShowPhoneForm(true);
          }
        }}
      />
    </CustomerShell>
  );
}
