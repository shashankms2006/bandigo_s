'use client';

import React from 'react';
import Link from 'next/link';
import { Icon } from './Icon';
import { useI18n } from '@/lib/i18n';
import type { StaffRole } from '@/lib/types';

interface StaffNavTabsProps {
  role: StaffRole;
  active: 'dashboard' | 'counter' | 'kitchen' | 'menu' | 'staff' | 'qr';
  readyCount?: number;
}

export function StaffNavTabs({ role, active, readyCount = 0 }: StaffNavTabsProps) {
  const { t } = useI18n();

  const tabs: Array<{
    key: StaffNavTabsProps['active'];
    href: string;
    icon: string;
    label: string;
  }> =
    role === 'all_in_one'
      ? [
          { key: 'dashboard', href: '/owner', icon: 'dashboard', label: t('staffDash.navDashboard') },
          { key: 'counter', href: '/counter', icon: 'point_of_sale', label: t('staffDash.navCounter') },
          { key: 'kitchen', href: '/kitchen', icon: 'restaurant', label: t('staffDash.navKitchen') },
          { key: 'menu', href: '/owner/menu', icon: 'restaurant_menu', label: t('staffDash.navMenu') },
          { key: 'staff', href: '/owner/staff', icon: 'group', label: t('staffDash.navStaff') },
          { key: 'qr', href: '/owner/qr', icon: 'qr_code_2', label: t('staffDash.navQr') },
        ]
      : role === 'cashier'
      ? [
          { key: 'counter', href: '/counter', icon: 'receipt_long', label: t('staffDash.navOrders') },
          { key: 'menu', href: '/counter/menu', icon: 'restaurant_menu', label: t('staffDash.navMenu') },
        ]
      : role === 'cook'
      ? [
          { key: 'kitchen', href: '/kitchen', icon: 'restaurant', label: t('staffDash.navOrders') },
          { key: 'menu', href: '/kitchen/menu', icon: 'restaurant_menu', label: t('staffDash.navMenu') },
        ]
      : [
          { key: 'dashboard', href: '/owner', icon: 'dashboard', label: t('staffDash.navDashboard') },
          { key: 'menu', href: '/owner/menu', icon: 'restaurant_menu', label: t('staffDash.navMenu') },
          { key: 'staff', href: '/owner/staff', icon: 'group', label: t('staffDash.navStaff') },
          { key: 'qr', href: '/owner/qr', icon: 'qr_code_2', label: t('staffDash.navQr') },
        ];

  return (
    <nav
      aria-label="Workspace navigation"
      className="w-full bg-white border-b border-outline-variant px-5 overflow-x-auto"
    >
      <div className="max-w-[900px] mx-auto flex items-center gap-1.5 py-2">
        {tabs.map((tab) => {
          const isActive = tab.key === active;
          const showBadge = tab.key === 'counter' && readyCount > 0;
          return (
            <Link
              key={tab.key}
              href={tab.href}
              className={`min-h-[40px] px-3.5 rounded-full font-label text-label font-semibold flex items-center gap-1.5 whitespace-nowrap shrink-0 transition ${
                isActive
                  ? 'bg-primary text-white shadow-sm'
                  : 'text-secondary hover:bg-surface-container-low hover:text-on-surface'
              }`}
            >
              <Icon name={tab.icon} className="text-[18px]" />
              <span>{tab.label}</span>
              {showBadge && (
                <span
                  className={`ml-0.5 min-w-[20px] h-5 px-1.5 rounded-full font-caption text-[11px] font-bold flex items-center justify-center tabular-nums ${
                    isActive
                      ? 'bg-white text-primary'
                      : 'bg-emerald-600 text-white animate-pulse'
                  }`}
                >
                  {readyCount}
                </span>
              )}
            </Link>
          );
        })}
      </div>
    </nav>
  );
}
