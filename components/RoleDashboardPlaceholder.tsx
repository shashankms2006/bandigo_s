'use client';

import React, { useEffect, useState } from 'react';
import { useRouter } from 'next/navigation';
import { Icon } from './Icon';
import { LanguageSwitcher } from './LanguageSwitcher';
import { useI18n } from '@/lib/i18n';
import type { StaffRole } from '@/lib/types';

interface RoleDashboardPlaceholderProps {
  expectedRole: StaffRole;
  title: string;
  subtitle: string;
  iconName: string;
}

export function RoleDashboardPlaceholder({
  expectedRole,
  title,
  subtitle,
  iconName,
}: RoleDashboardPlaceholderProps) {
  const router = useRouter();
  const { t } = useI18n();
  const [staffName, setStaffName] = useState<string>('');
  const [truckName, setTruckName] = useState<string>('');
  const [truckCode, setTruckCode] = useState<string>('');
  const [isOnline, setIsOnline] = useState<boolean>(false);
  const [loading, setLoading] = useState(true);
  const [signingOut, setSigningOut] = useState(false);

  useEffect(() => {
    fetch('/api/truck/status', { cache: 'no-store' })
      .then((res) => (res.ok ? res.json() : null))
      .then(
        (
          data: {
            name?: string;
            truckCode?: string;
            isOnline?: boolean;
            user?: { name?: string };
          } | null
        ) => {
          if (data) {
            setTruckName(data.name || '');
            setTruckCode(data.truckCode || '');
            setIsOnline(Boolean(data.isOnline));
            setStaffName(data.user?.name || '');
          }
          setLoading(false);
        }
      )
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

  return (
    <div className="min-h-[100dvh] bg-surface-container-low flex flex-col">
      <header className="w-full bg-white border-b border-outline-variant px-5 py-3 flex items-center justify-between gap-3">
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
              {t(`roles.${expectedRole}`)}
            </p>
          </div>
        </div>

        <div className="flex items-center gap-2 shrink-0">
          <LanguageSwitcher variant="light" />
          <button
            type="button"
            disabled={signingOut}
            onClick={() => void handleSignOut()}
            aria-label={t('common.signOut')}
            className="min-h-[44px] px-4 rounded-full border border-outline-variant bg-white hover:bg-surface-container-low text-on-surface font-label-lg text-label flex items-center gap-1.5 transition active:scale-95 disabled:opacity-50"
          >
            <Icon name="logout" className="text-[18px] text-primary" />
            <span>{t('common.signOut')}</span>
          </button>
        </div>
      </header>

      <main className="flex-1 flex flex-col items-center justify-center p-5">
        <div className="w-full max-w-[440px] bg-white rounded-[16px] shadow-ambient border border-outline-variant p-6 space-y-5">
          <div className="flex items-center justify-between">
            <span
              className={`inline-flex items-center gap-1.5 px-3 py-1 rounded-full font-caption text-caption font-semibold ${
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

          <div className="rounded-[16px] bg-warm-hero border border-outline-variant p-5 flex items-start gap-4">
            <div className="w-12 h-12 rounded-[12px] bg-primary-tint text-primary flex items-center justify-center shrink-0">
              <Icon name={iconName} className="text-[26px]" />
            </div>
            <div>
              <h1 className="font-title text-title text-on-surface">{title}</h1>
              <p className="font-body text-label text-secondary mt-1">{subtitle}</p>
              {!loading && staffName && (
                <p className="font-label-lg text-label-lg text-on-surface mt-3">
                  {t('staffDash.signedInAs', { name: staffName })}
                </p>
              )}
            </div>
          </div>
        </div>
      </main>
    </div>
  );
}
