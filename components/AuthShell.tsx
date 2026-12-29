'use client';

import React from 'react';
import { useI18n } from '@/lib/i18n';

interface AuthShellProps {
  children: React.ReactNode;
  hideHeroOnMobile?: boolean;
}

export function AuthShell({ children }: AuthShellProps) {
  const { t } = useI18n();

  return (
    <div className="min-h-[100dvh] w-full bg-surface-container-low md:bg-warm-hero flex flex-col lg:grid lg:grid-cols-12">
      {/* Desktop / Large Tablet (>= 1024px) Left Brand Panel */}
      <aside className="hidden lg:flex lg:col-span-5 xl:col-span-6 relative overflow-hidden bg-[#1C1C1C] flex-col justify-between p-10">
        <img
          src="/images/truck-hero.jpg"
          alt="BandiGo food truck at golden hour"
          className="absolute inset-0 w-full h-full object-cover opacity-85"
        />
        <div className="absolute inset-0 bg-gradient-to-t from-[#1C1C1C]/85 via-[#1C1C1C]/35 to-[#1C1C1C]/50" />

        <div className="relative z-10 flex items-center gap-3">
          <img
            src="/images/logo.png"
            alt="BandiGo Logo"
            className="w-11 h-11 rounded-[12px] object-cover shadow-sm"
          />
          <span className="font-heading text-title font-extrabold tracking-tight text-white">
            {t('common.brand')}
          </span>
        </div>

        <div className="relative z-10 max-w-md space-y-3">
          <span className="inline-flex items-center px-3 py-1 rounded-full bg-primary text-white font-label-lg text-caption">
            {t('welcome.badge')}
          </span>
          <h2 className="font-display-lg text-display-lg text-white">
            {t('welcome.title')}
          </h2>
          <p className="font-body text-body-lg text-white/85">
            {t('welcome.subtitle')}
          </p>
        </div>
      </aside>

      {/* Right / Main Panel: full-width on phone, centered 440px card on tablet & desktop */}
      <div className="lg:col-span-7 xl:col-span-6 flex-1 flex items-stretch md:items-center justify-center md:p-8">
        <main className="w-full md:max-w-[440px] mx-auto flex-1 md:flex-none md:min-h-[680px] md:max-h-[900px] bg-white flex flex-col justify-between relative overflow-y-auto md:rounded-[16px] md:shadow-ambient md:border md:border-outline-variant">
          {children}
        </main>
      </div>
    </div>
  );
}
