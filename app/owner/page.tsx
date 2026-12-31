'use client';

import React, { useEffect, useState } from 'react';
import Link from 'next/link';
import { useRouter } from 'next/navigation';
import { Icon } from '@/components/Icon';
import { LanguageSwitcher } from '@/components/LanguageSwitcher';
import { OwnerUpiSettingsCard } from '@/components/OwnerUpiSettingsCard';
import { StaffIdleGuard } from '@/components/StaffIdleGuard';
import { StaffNavTabs } from '@/components/StaffNavTabs';
import { useI18n } from '@/lib/i18n';
import { isStaffRole } from '@/lib/roles';
import type { StaffRole } from '@/lib/types';

interface OwnerStatusResponse {
  truckId: string | null;
  truckCode: string;
  name: string;
  isOnline: boolean;
  upiId?: string | null;
  upiPayeeName?: string | null;
  upiEnabled?: boolean;
  stats?: {
    todayOrders: number;
    todayItemsSold: number;
    readyCount: number;
  };
  user: {
    id: string;
    name: string;
    role?: StaffRole;
  };
}

export default function OwnerDashboardPage() {
  const router = useRouter();
  const { locale, t } = useI18n();

  const [loading, setLoading] = useState(true);
  const [data, setData] = useState<OwnerStatusResponse | null>(null);
  const [isOnline, setIsOnline] = useState(false);
  const [toggling, setToggling] = useState(false);
  const [signingOut, setSigningOut] = useState(false);
  const [summaryLoading, setSummaryLoading] = useState(false);
  const [insights, setInsights] = useState<string[] | null>(null);
  const [insightsError, setInsightsError] = useState<string | null>(null);

  useEffect(() => {
    let active = true;
    const loadStatus = () => {
      fetch('/api/truck/status', { cache: 'no-store' })
        .then((res) => (res.ok ? res.json() : null))
        .then((json: OwnerStatusResponse | null) => {
          if (!active) return;
          if (json) {
            setData(json);
            setIsOnline(Boolean(json.isOnline));
          }
          setLoading(false);
        })
        .catch(() => {
          if (active) setLoading(false);
        });
    };

    loadStatus();
    const timer = window.setInterval(() => {
      if (document.visibilityState === 'visible') loadStatus();
    }, 10_000);
    const onVis = () => {
      if (document.visibilityState === 'visible') loadStatus();
    };
    document.addEventListener('visibilitychange', onVis);
    return () => {
      active = false;
      window.clearInterval(timer);
      document.removeEventListener('visibilitychange', onVis);
    };
  }, []);

  const handleToggle = async () => {
    if (toggling) return;
    const next = !isOnline;
    setIsOnline(next);
    setToggling(true);
    try {
      const res = await fetch('/api/truck/status', {
        method: 'PATCH',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ isOnline: next }),
      });
      if (!res.ok) setIsOnline(!next);
    } catch {
      setIsOnline(!next);
    } finally {
      setToggling(false);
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

  const handleGenerateInsights = async () => {
    if (summaryLoading) return;
    setSummaryLoading(true);
    setInsightsError(null);
    try {
      const res = await fetch('/api/ai/insights', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ lang: locale }),
      });
      const json = await res.json();
      if (!res.ok) {
        setInsightsError(json.error || 'Unable to generate summary.');
        return;
      }
      if (Array.isArray(json.insights)) {
        setInsights(json.insights.map(String));
      }
    } catch {
      setInsightsError(t('errors.network'));
    } finally {
      setSummaryLoading(false);
    }
  };

  const role: StaffRole = isStaffRole(data?.user?.role) ? data!.user.role! : 'owner';

  return (
    <StaffIdleGuard role={role} lockMode="block">
      {({ triggerLockNow }) => (
        <div className="min-h-[100dvh] bg-surface-container-low md:bg-warm-hero flex flex-col">
          <header className="w-full bg-white border-b border-outline-variant px-5 py-3 flex items-center justify-between gap-3">
            <div className="flex items-center gap-3 min-w-0">
              <img
                src="/images/logo.png"
                alt="BandiGo Logo"
                className="w-9 h-9 rounded-[10px] object-cover shrink-0"
              />
              <div className="min-w-0">
                <p className="font-heading text-heading text-on-surface leading-tight truncate">
                  {data?.name || t('common.brand')}
                </p>
                <p className="font-caption text-caption text-secondary truncate tabular-nums">
                  {data?.truckCode ? `${data.truckCode} · ` : ''}
                  {t(`roles.${role}`)}
                </p>
              </div>
            </div>

            <div className="flex items-center gap-2 shrink-0">
              <LanguageSwitcher variant="light" />
              <button
                type="button"
                onClick={triggerLockNow}
                aria-label={t('pin.lockBtn')}
                className="min-h-[44px] px-3 rounded-full border border-outline-variant bg-white hover:bg-surface-container-low text-on-surface font-label-lg text-label flex items-center gap-1.5 transition active:scale-95"
              >
                <Icon name="lock" className="text-[18px] text-secondary" />
                <span className="hidden sm:inline">{t('pin.lockBtn')}</span>
              </button>
              <button
                type="button"
                disabled={signingOut}
                onClick={() => void handleSignOut()}
                aria-label={t('common.signOut')}
                className="min-h-[44px] px-4 rounded-full border border-outline-variant bg-white hover:bg-surface-container-low text-on-surface font-label-lg text-label flex items-center gap-1.5 transition active:scale-95"
              >
                <Icon name="logout" className="text-[18px] text-primary" />
                <span>{t('common.signOut')}</span>
              </button>
            </div>
          </header>

          {role === 'all_in_one' && (
            <StaffNavTabs
              role={role}
              active="dashboard"
              readyCount={data?.stats?.readyCount ?? 0}
            />
          )}

      <main className="flex-1 max-w-[720px] w-full mx-auto px-5 py-6 space-y-5">
        {/* Greeting + Truck Status Toggle */}
        <section className="bg-white rounded-[16px] shadow-ambient border border-outline-variant p-6 space-y-4">
          <div className="flex items-start justify-between gap-4">
            <div>
              <h1 className="font-display-sm text-display-sm text-on-surface">
                {loading
                  ? t('ownerDash.title')
                  : t('ownerDash.greeting', { name: data?.user?.name || t('roles.owner') })}
              </h1>
              <span
                className={`mt-2 inline-flex items-center gap-1.5 px-3 py-1 rounded-full font-caption text-caption font-semibold ${
                  isOnline
                    ? 'bg-primary-tint text-primary'
                    : 'bg-surface-container-low text-secondary'
                }`}
              >
                <span
                  className={`w-2 h-2 rounded-full ${
                    isOnline ? 'bg-primary' : 'bg-secondary'
                  }`}
                />
                {isOnline ? t('ownerDash.online') : t('ownerDash.offline')}
              </span>
            </div>

            <button
              type="button"
              role="switch"
              aria-checked={isOnline}
              aria-label={t('ownerDash.truckStatus')}
              disabled={toggling || loading}
              onClick={() => void handleToggle()}
              className={`relative inline-flex h-8 w-14 shrink-0 cursor-pointer rounded-full border-2 border-transparent transition-colors duration-200 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-primary ${
                isOnline ? 'bg-primary' : 'bg-surface-container-highest'
              }`}
            >
              <span
                className={`pointer-events-none inline-block h-7 w-7 transform rounded-full bg-white shadow-sm transition duration-200 ${
                  isOnline ? 'translate-x-6' : 'translate-x-0'
                }`}
              />
            </button>
          </div>
          <p className="font-body text-label text-secondary">
            {isOnline ? t('ownerDash.onlineHelper') : t('ownerDash.offlineHelper')}
          </p>
        </section>

        {/* Quick Stats (Live) */}
        <section className="bg-white rounded-[16px] shadow-ambient border border-outline-variant p-6 space-y-3">
          <h2 className="font-heading text-heading text-on-surface">
            {t('ownerDash.quickStats')}
          </h2>
          <div className="grid grid-cols-2 gap-3">
            <div className="rounded-[12px] bg-warm-hero border border-outline-variant p-4">
              <p className="font-caption text-caption text-secondary">
                {t('ownerDash.ordersToday')}
              </p>
              <p className="font-display-sm text-display-sm text-on-surface tabular-nums mt-1">
                {data?.stats?.todayOrders ?? 0}
              </p>
            </div>
            <div className="rounded-[12px] bg-warm-hero border border-outline-variant p-4">
              <p className="font-caption text-caption text-secondary">
                {t('ownerDash.itemsSold')}
              </p>
              <p className="font-display-sm text-display-sm text-on-surface tabular-nums mt-1">
                {data?.stats?.todayItemsSold ?? 0}
              </p>
            </div>
          </div>
          <p className="font-caption text-caption text-secondary">
            Live count for today — refreshes automatically every 10s.
          </p>

          <div className="pt-2 border-t border-outline-variant space-y-3">
            <div className="flex items-center justify-between gap-2 flex-wrap">
              <div className="flex items-center gap-2">
                <span className="font-label text-label font-semibold text-on-surface">
                  {t('insights.title')}
                </span>
                <span className="px-2 py-0.5 rounded-full bg-primary-tint text-primary font-caption text-[11px] font-bold">
                  {t('customer.aiBadge')}
                </span>
              </div>

              <button
                type="button"
                disabled={summaryLoading}
                onClick={() => void handleGenerateInsights()}
                className="min-h-[44px] px-4 py-2 rounded-[12px] bg-warm-hero border border-primary/30 text-primary font-label text-label font-semibold hover:bg-primary-tint disabled:opacity-60 flex items-center gap-1.5 transition"
              >
                <Icon name="auto_awesome" className="text-[18px]" />
                <span>{summaryLoading ? t('insights.generating') : t('insights.button')}</span>
              </button>
            </div>

            {insightsError && (
              <div className="rounded-[12px] bg-error-tint border border-error/20 px-3 py-2 font-caption text-caption text-error">
                {insightsError}
              </div>
            )}

            {insights && insights.length > 0 && (
              <div className="rounded-[12px] bg-warm-hero border border-outline-variant p-3.5 space-y-2">
                <ul className="space-y-1.5 list-disc pl-5 font-body text-label text-on-surface">
                  {insights.map((bullet, idx) => (
                    <li key={idx}>{bullet}</li>
                  ))}
                </ul>
                <p className="font-caption text-[11px] text-secondary">
                  {t('insights.aiNote')}
                </p>
              </div>
            )}
          </div>
        </section>

        {/* Owner UPI Payout Settings */}
        {data?.truckId && (
          <OwnerUpiSettingsCard
            initialUpiId={data.upiId ?? null}
            initialUpiPayeeName={data.upiPayeeName ?? null}
            initialUpiEnabled={Boolean(data.upiEnabled)}
            onSaved={(upi) => {
              setData((prev) =>
                prev
                  ? {
                      ...prev,
                      upiId: upi.upiId,
                      upiPayeeName: upi.upiPayeeName,
                      upiEnabled: upi.upiEnabled,
                    }
                  : prev
              );
            }}
          />
        )}

        {/* Navigation Cards */}
        {role === 'all_in_one' && (
          <section className="grid grid-cols-1 sm:grid-cols-2 gap-3">
            <Link
              href="/counter"
              className="min-h-[56px] py-2.5 px-4 rounded-[16px] bg-primary hover:bg-primary-pressed text-white font-label-lg text-body-lg flex items-center justify-center gap-2 transition text-center"
            >
              <Icon name="point_of_sale" className="text-[20px] shrink-0" />
              <span>{t('ownerDash.counterOrders')}</span>
            </Link>

            <Link
              href="/kitchen"
              className="min-h-[56px] py-2.5 px-4 rounded-[16px] bg-[#1C1C1C] hover:bg-black text-white font-label-lg text-body-lg flex items-center justify-center gap-2 transition text-center"
            >
              <Icon name="restaurant" className="text-[20px] shrink-0" />
              <span>{t('ownerDash.kitchenOrders')}</span>
            </Link>
          </section>
        )}

        <section className="grid grid-cols-1 sm:grid-cols-3 gap-3">
          <Link
            href="/owner/staff"
            className={`min-h-[56px] py-2.5 px-4 rounded-[16px] font-label-lg text-body-lg flex items-center justify-center gap-2 transition text-center ${
              role === 'all_in_one'
                ? 'bg-white border-[1.5px] border-outline-variant hover:bg-surface-container-low text-on-surface'
                : 'bg-primary hover:bg-primary-pressed text-white'
            }`}
          >
            <Icon
              name="group"
              className={`text-[20px] shrink-0 ${role === 'all_in_one' ? 'text-primary' : ''}`}
            />
            <span>{t('ownerDash.manageStaff')}</span>
          </Link>

          <Link
            href="/owner/menu"
            className="min-h-[56px] py-2.5 px-4 rounded-[16px] bg-white border-[1.5px] border-outline-variant hover:bg-surface-container-low text-on-surface font-label-lg text-body-lg flex items-center justify-center gap-2 transition text-center"
          >
            <Icon name="restaurant_menu" className="text-[20px] text-primary shrink-0" />
            <span>{t('ownerDash.menu')}</span>
          </Link>

          <Link
            href="/owner/qr"
            className="min-h-[56px] py-2.5 px-4 rounded-[16px] bg-white border-[1.5px] border-outline-variant hover:bg-surface-container-low text-on-surface font-label-lg text-body-lg flex items-center justify-center gap-2 transition text-center"
          >
            <Icon name="qr_code_2" className="text-[20px] text-primary shrink-0" />
            <span>{t('ownerDash.truckQr')}</span>
          </Link>
        </section>
      </main>
    </div>
      )}
    </StaffIdleGuard>
  );
}
