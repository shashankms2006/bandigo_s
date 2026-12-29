'use client';

import React from 'react';
import Link from 'next/link';
import { AuthShell } from '@/components/AuthShell';
import { Icon } from '@/components/Icon';
import { LanguageSwitcher } from '@/components/LanguageSwitcher';
import { useI18n } from '@/lib/i18n';

export default function PendingApprovalPage() {
  const { t } = useI18n();

  return (
    <AuthShell>
      <div className="flex flex-col flex-1 justify-between px-5 md:px-6 pt-5 pb-7">
        <div className="flex items-center justify-between">
          <div className="flex items-center gap-2">
            <img
              src="/images/logo.png"
              alt="BandiGo Logo"
              className="w-8 h-8 rounded-[8px] object-cover"
            />
            <span className="font-heading text-heading font-bold text-primary">
              {t('common.brand')}
            </span>
          </div>
          <LanguageSwitcher variant="light" />
        </div>

        <section className="flex-1 flex flex-col items-center justify-center text-center py-8 space-y-4">
          <div className="w-20 h-20 rounded-full bg-warm-hero border-2 border-warning flex items-center justify-center text-warning">
            <Icon name="hourglass_top" className="text-[36px]" />
          </div>

          <h1 className="font-title text-title text-on-surface max-w-xs">
            {t('pending.title')}
          </h1>

          <p className="font-body text-body text-secondary max-w-sm">
            {t('pending.subtitle')}
          </p>
        </section>

        <Link
          href="/login"
          className="w-full h-14 rounded-[16px] bg-primary hover:bg-primary-pressed text-white font-label-lg text-body-lg flex items-center justify-center gap-2 transition"
        >
          <Icon name="arrow_back" className="text-[20px]" />
          <span>{t('pending.backToSignIn')}</span>
        </Link>
      </div>
    </AuthShell>
  );
}
