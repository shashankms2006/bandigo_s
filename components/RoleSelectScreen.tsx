'use client';

import React, { useEffect, useRef, useState } from 'react';
import { useRouter } from 'next/navigation';
import { AuthShell } from './AuthShell';
import { CustomerShell } from './CustomerShell';
import { Icon } from './Icon';
import { LanguageSwitcher } from './LanguageSwitcher';
import { PolicyFooter } from './PolicyFooter';
import { StaffPinUnlock, type TrustedStaffDeviceState } from './StaffPinUnlock';
import { useI18n } from '@/lib/i18n';
import type { StaffRole, UserRole } from '@/lib/types';

const ROLE_OPTIONS: Array<{
  id: UserRole;
  icon: string;
  labelKey: string;
  descKey: string;
}> = [
  {
    id: 'customer',
    icon: 'person',
    labelKey: 'roles.customer',
    descKey: 'roles.customerDesc',
  },
  {
    id: 'owner',
    icon: 'storefront',
    labelKey: 'roles.owner',
    descKey: 'roles.ownerDesc',
  },
  {
    id: 'cashier',
    icon: 'point_of_sale',
    labelKey: 'roles.cashier',
    descKey: 'roles.cashierDesc',
  },
  {
    id: 'cook',
    icon: 'restaurant',
    labelKey: 'roles.cook',
    descKey: 'roles.cookDesc',
  },
  {
    id: 'all_in_one',
    icon: 'dashboard_customize',
    labelKey: 'roles.all_in_one',
    descKey: 'roles.all_in_oneDesc',
  },
];

type AppOpenDevice =
  | { kind: 'none' }
  | {
      kind: 'customer';
      deviceId: string;
      customer: { userId: string; name: string; firstName: string };
    }
  | TrustedStaffDeviceState;

export function RoleSelectScreen() {
  const router = useRouter();
  const { t } = useI18n();
  const dropdownRef = useRef<HTMLDivElement | null>(null);

  const [checkingDevice, setCheckingDevice] = useState(true);
  const [deviceState, setDeviceState] = useState<AppOpenDevice>({ kind: 'none' });
  const [continuingCustomer, setContinuingCustomer] = useState(false);
  const [customerErr, setCustomerErr] = useState<string | null>(null);

  const [selectedRole, setSelectedRole] = useState<UserRole | null>(null);
  const [dropdownOpen, setDropdownOpen] = useState(false);
  const [infoModal, setInfoModal] = useState<'terms' | 'privacy' | null>(null);

  useEffect(() => {
    const params = new URLSearchParams(window.location.search);
    if (params.get('choose') === '1') {
      setDeviceState({ kind: 'none' });
      setCheckingDevice(false);
      return;
    }

    let active = true;
    fetch('/api/auth/device', { cache: 'no-store' })
      .then((res) => res.json())
      .then((data) => {
        if (!active) return;
        if (data?.hasDevice && data.kind === 'customer' && data.customer) {
          setDeviceState({
            kind: 'customer',
            deviceId: String(data.deviceId || ''),
            customer: data.customer,
          });
        } else if (
          data?.hasDevice &&
          (data.kind === 'staff' || data.kind === 'shared_tablet')
        ) {
          setDeviceState(data as TrustedStaffDeviceState);
        } else {
          setDeviceState({ kind: 'none' });
        }
      })
      .catch(() => {
        if (active) setDeviceState({ kind: 'none' });
      })
      .finally(() => {
        if (active) setCheckingDevice(false);
      });
    return () => {
      active = false;
    };
  }, []);

  useEffect(() => {
    function handleOutside(e: MouseEvent) {
      if (dropdownRef.current && !dropdownRef.current.contains(e.target as Node)) {
        setDropdownOpen(false);
      }
    }
    function handleEscape(e: KeyboardEvent) {
      if (e.key === 'Escape') {
        setDropdownOpen(false);
        setInfoModal(null);
      }
    }
    document.addEventListener('mousedown', handleOutside);
    document.addEventListener('keydown', handleEscape);
    return () => {
      document.removeEventListener('mousedown', handleOutside);
      document.removeEventListener('keydown', handleEscape);
    };
  }, []);

  const handleClearTrustedDevice = async () => {
    await fetch('/api/auth/device', { method: 'DELETE' }).catch(() => {});
    setDeviceState({ kind: 'none' });
    setCustomerErr(null);
  };

  const handleCustomerContinue = async () => {
    if (continuingCustomer) return;
    setContinuingCustomer(true);
    setCustomerErr(null);
    try {
      const res = await fetch('/api/auth/customer-continue', { method: 'POST' });
      const data = await res.json();
      if (!res.ok) {
        setCustomerErr(data.error || 'Please sign in again.');
        setDeviceState({ kind: 'none' });
        setContinuingCustomer(false);
        return;
      }
      router.push(data.redirectTo || '/customer/scan');
    } catch {
      setCustomerErr(t('errors.network'));
      setContinuingCustomer(false);
    }
  };

  // Loading trusted device state briefly so trusted staff never see role screen
  if (checkingDevice) {
    return (
      <AuthShell>
        <div className="flex-1 flex flex-col items-center justify-center p-8 gap-3">
          <img
            src="/images/logo.png"
            alt="BandiGo Logo"
            className="w-12 h-12 rounded-[12px] object-cover"
          />
          <div className="w-6 h-6 border-2 border-primary/25 border-t-primary rounded-full animate-spin" />
        </div>
      </AuthShell>
    );
  }

  // Rule 5 & 8: Staff or Shared Truck Tablet -> PIN quick-unlock (or staff tiles) immediately
  if (deviceState.kind === 'staff' || deviceState.kind === 'shared_tablet') {
    return (
      <StaffPinUnlock
        device={deviceState}
        mode="page"
        onUnlocked={(res) => {
          try {
            window.sessionStorage.removeItem('bandigo_staff_idle_locked');
            window.sessionStorage.setItem('bandigo_staff_last_activity', String(Date.now()));
          } catch {
            // Ignore
          }
          router.push(res.redirectTo);
        }}
        onUsePassword={(role: StaffRole) => {
          router.push(`/auth?role=${role}&mode=signin`);
        }}
        onSwitchUser={() => void handleClearTrustedDevice()}
      />
    );
  }

  // Rule 1: Remembered Customer -> "Welcome back, {firstName}" + Continue -> /customer/scan + "Not you?"
  if (deviceState.kind === 'customer') {
    return (
      <CustomerShell>
        <section className="relative w-full h-[220px] shrink-0 overflow-hidden">
          <img
            src="/images/truck-hero.jpg"
            alt="BandiGo food truck at golden hour"
            className="w-full h-full object-cover object-center"
          />
          <div className="absolute inset-0 bg-gradient-to-b from-[#1C1C1C]/45 via-transparent to-[#1C1C1C]/70" />
          <div className="absolute top-0 left-0 right-0 px-5 pt-5 flex items-center justify-between z-10">
            <div className="flex items-center gap-2.5">
              <img
                src="/images/logo.png"
                alt="BandiGo Logo"
                className="w-9 h-9 rounded-[10px] object-cover shadow-sm"
              />
              <span className="font-heading text-heading font-extrabold tracking-tight text-white">
                {t('common.brand')}
              </span>
            </div>
            <LanguageSwitcher variant="hero" />
          </div>
        </section>

        <section className="relative z-20 -mt-7 flex-1 bg-white rounded-t-[28px] px-6 pt-8 pb-6 flex flex-col justify-between gap-6">
          <div className="space-y-3 text-center">
            <span className="inline-flex items-center gap-1.5 px-3 py-1 rounded-full bg-primary-tint text-primary font-caption text-caption font-semibold">
              <Icon name="waving_hand" className="text-[16px]" />
              <span>{t('roles.customer')}</span>
            </span>
            <h1 className="font-display-sm text-display-sm text-on-surface">
              {t('pin.welcomeBack', { name: deviceState.customer.firstName })}
            </h1>
            <p className="font-body text-body text-secondary">
              {t('customer.rememberedSubtitle')}
            </p>
          </div>

          {customerErr && (
            <p role="alert" className="font-label text-label text-error text-center">
              {customerErr}
            </p>
          )}

          <div className="space-y-3">
            <button
              type="button"
              disabled={continuingCustomer}
              onClick={() => void handleCustomerContinue()}
              className="w-full min-h-[56px] py-3 px-4 rounded-[16px] bg-primary hover:bg-primary-pressed text-white font-label-lg text-body-lg flex items-center justify-center gap-2 shadow-sm transition active:scale-[0.98] disabled:opacity-60"
            >
              <span>
                {continuingCustomer ? t('common.loading') : t('common.continue')}
              </span>
              <Icon name="qr_code_scanner" className="text-[20px]" />
            </button>

            <button
              type="button"
              onClick={() => void handleClearTrustedDevice()}
              className="w-full min-h-[44px] text-secondary hover:text-error font-label text-label transition"
            >
              {t('customer.notYou')}
            </button>
          </div>
        </section>
      </CustomerShell>
    );
  }

  const selectedMeta = ROLE_OPTIONS.find((r) => r.id === selectedRole) ?? null;

  const handleContinue = () => {
    if (!selectedRole) {
      setDropdownOpen(true);
      return;
    }
    router.push(`/auth?role=${selectedRole}`);
  };

  return (
    <AuthShell>
      {/* Mobile / Tablet Hero Banner */}
      <section className="relative w-full h-[190px] shrink-0 overflow-hidden lg:hidden">
        <img
          src="/images/truck-hero.jpg"
          alt="BandiGo food truck at golden hour"
          className="w-full h-full object-cover object-center"
        />
        <div className="absolute inset-0 bg-gradient-to-b from-[#1C1C1C]/45 via-transparent to-[#1C1C1C]/70" />
        <div className="absolute top-0 left-0 right-0 px-5 pt-4 flex items-center justify-between z-10">
          <div className="flex items-center gap-2.5">
            <img
              src="/images/logo.png"
              alt="BandiGo Logo"
              className="w-9 h-9 rounded-[10px] object-cover shadow-sm"
            />
            <span className="font-heading text-heading font-extrabold tracking-tight text-white">
              {t('common.brand')}
            </span>
          </div>
          <LanguageSwitcher variant="hero" />
        </div>
      </section>

      {/* Desktop top bar inside card */}
      <div className="hidden lg:flex items-center justify-between px-6 pt-6 pb-2">
        <div className="flex items-center gap-2">
          <img
            src="/images/logo.png"
            alt="BandiGo Logo"
            className="w-7 h-7 rounded-[8px] object-cover"
          />
          <span className="font-heading text-heading font-bold text-primary">
            {t('common.brand')}
          </span>
        </div>
        <LanguageSwitcher variant="light" />
      </div>

      {/* Main Sheet */}
      <section className="relative z-20 -mt-6 lg:mt-0 flex-1 bg-white rounded-t-[28px] lg:rounded-none px-5 md:px-6 pt-5 pb-6 flex flex-col justify-between gap-4">
        <div className="space-y-4">
          <div>
            <h1 className="font-display-sm text-display-sm text-on-surface">
              {t('roleSelect.title')}
            </h1>
            <p className="font-body text-label text-secondary mt-1">
              {t('roleSelect.subtitle')}
            </p>
          </div>

          <div className="space-y-1.5">
            <p className="font-caption text-caption font-semibold text-secondary flex items-center gap-1.5">
              <Icon name="local_fire_department" className="text-[16px] text-primary" />
              <span>{t('roleSelect.kitchenStripLabel')}</span>
            </p>
            <div className="relative w-full h-36 rounded-[14px] overflow-hidden border border-outline-variant shadow-sm">
              <img
                src="/images/kitchen-featured.jpg"
                alt="Fresh crispy masala dosa, kathi rolls, chutneys, and hot filter coffee"
                className="w-full h-full object-cover object-center"
              />
              <div className="absolute inset-0 bg-gradient-to-t from-black/35 via-transparent to-transparent" />
            </div>
          </div>

          <div className="relative space-y-2" ref={dropdownRef}>
            <label
              id="role-select-label"
              className="block font-label text-label font-semibold text-on-surface"
            >
              {t('roleSelect.selectLabel')}
            </label>

            <button
              type="button"
              aria-labelledby="role-select-label"
              aria-haspopup="listbox"
              aria-expanded={dropdownOpen}
              onClick={() => setDropdownOpen((prev) => !prev)}
              className={`w-full min-h-[56px] px-3.5 py-2.5 rounded-[12px] border flex items-center justify-between gap-3 text-left transition focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-primary ${
                dropdownOpen || selectedMeta
                  ? 'border-primary bg-white'
                  : 'border-outline-variant bg-surface-container-low hover:bg-white'
              }`}
            >
              <div className="flex items-center gap-3 min-w-0">
                <span
                  className={`w-9 h-9 rounded-[10px] flex items-center justify-center shrink-0 transition-colors ${
                    selectedMeta
                      ? 'bg-primary text-white'
                      : 'bg-white border border-outline-variant text-secondary'
                  }`}
                >
                  <Icon
                    name={selectedMeta ? selectedMeta.icon : 'badge'}
                    className="text-[20px]"
                  />
                </span>
                <div className="min-w-0">
                  {selectedMeta ? (
                    <>
                      <div className="font-heading text-body-lg font-bold text-on-surface leading-tight">
                        {t(selectedMeta.labelKey)}
                      </div>
                      <div className="font-caption text-caption text-secondary truncate">
                        {t(selectedMeta.descKey)}
                      </div>
                    </>
                  ) : (
                    <>
                      <div className="font-body text-body text-on-surface leading-tight">
                        {t('roleSelect.selectPlaceholder')}
                      </div>
                      <div className="font-caption text-caption text-secondary truncate">
                        {t('roleSelect.selectHint')}
                      </div>
                    </>
                  )}
                </div>
              </div>

              <Icon
                name="expand_more"
                className={`text-[22px] text-secondary shrink-0 transition-transform duration-150 ${
                  dropdownOpen ? 'rotate-180 text-primary' : ''
                }`}
              />
            </button>

            {dropdownOpen && (
              <div
                role="listbox"
                aria-labelledby="role-select-label"
                className="w-full rounded-[14px] bg-white border border-outline-variant shadow-ambient p-1.5 space-y-1 z-30"
              >
                {ROLE_OPTIONS.map((role) => {
                  const isSelected = selectedRole === role.id;
                  return (
                    <button
                      key={role.id}
                      type="button"
                      role="option"
                      aria-selected={isSelected}
                      onClick={() => {
                        setSelectedRole(role.id);
                        setDropdownOpen(false);
                      }}
                      className={`w-full min-h-[52px] px-3 py-2 rounded-[10px] flex items-center justify-between gap-2.5 text-left transition ${
                        isSelected
                          ? 'bg-primary-tint text-on-surface'
                          : 'hover:bg-surface-container-low text-on-surface'
                      }`}
                    >
                      <div className="flex items-center gap-2.5 min-w-0">
                        <span
                          className={`w-8 h-8 rounded-[8px] flex items-center justify-center shrink-0 ${
                            isSelected
                              ? 'bg-primary text-white'
                              : 'bg-surface-container-low text-secondary'
                          }`}
                        >
                          <Icon name={role.icon} className="text-[18px]" />
                        </span>
                        <div className="min-w-0">
                          <div className="font-label-lg text-label text-on-surface leading-tight">
                            {t(role.labelKey)}
                          </div>
                          <div className="font-caption text-caption text-secondary">
                            {t(role.descKey)}
                          </div>
                        </div>
                      </div>

                      {isSelected && (
                        <Icon
                          name="check_circle"
                          className="text-[18px] text-primary shrink-0"
                          filled
                        />
                      )}
                    </button>
                  );
                })}
              </div>
            )}
          </div>
        </div>

        <div className="pt-2 flex flex-col gap-3">
          <button
            type="button"
            disabled={!selectedRole}
            onClick={handleContinue}
            className="w-full min-h-[56px] py-2.5 px-4 rounded-[16px] bg-primary hover:bg-primary-pressed disabled:bg-surface-container-highest disabled:text-secondary text-white font-label-lg text-body-lg transition active:scale-[0.98] shadow-sm focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-primary focus-visible:ring-offset-2"
          >
            {t('roleSelect.continueBtn')}
          </button>

          <p className="font-caption text-caption text-secondary text-center leading-relaxed">
            {t('common.byContinuing')}{' '}
            <button
              type="button"
              onClick={() => setInfoModal('terms')}
              className="text-primary font-semibold hover:underline"
            >
              {t('common.terms')}
            </button>{' '}
            {t('common.and')}{' '}
            <button
              type="button"
              onClick={() => setInfoModal('privacy')}
              className="text-primary font-semibold hover:underline"
            >
              {t('common.privacy')}
            </button>
          </p>
          <PolicyFooter className="pt-1" />
        </div>
      </section>

      {infoModal && (
        <div
          role="dialog"
          aria-modal="true"
          className="fixed inset-0 z-50 bg-black/40 flex items-center justify-center p-5"
          onClick={() => setInfoModal(null)}
        >
          <div
            className="w-full max-w-[360px] rounded-[16px] bg-white border border-outline-variant shadow-ambient p-5 space-y-3"
            onClick={(e) => e.stopPropagation()}
          >
            <h2 className="font-heading text-heading text-on-surface">
              {infoModal === 'terms' ? t('common.terms') : t('common.privacy')}
            </h2>
            <p className="font-body text-label text-secondary leading-relaxed">
              {infoModal === 'terms'
                ? t('roleSelect.termsSummary')
                : t('roleSelect.privacySummary')}
            </p>
            <button
              type="button"
              onClick={() => setInfoModal(null)}
              className="w-full min-h-[44px] rounded-[12px] bg-primary hover:bg-primary-pressed text-white font-label-lg text-label transition"
            >
              {t('common.dismiss')}
            </button>
          </div>
        </div>
      )}
    </AuthShell>
  );
}
