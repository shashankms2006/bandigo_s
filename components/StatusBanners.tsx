'use client';

import React, { useEffect, useState } from 'react';
import { Icon } from './Icon';
import { useI18n } from '@/lib/i18n';

export function StatusBanners() {
  const { t } = useI18n();
  const [isOffline, setIsOffline] = useState(false);
  const [dismissedOffline, setDismissedOffline] = useState(false);
  const isDevMode = process.env.NEXT_PUBLIC_AUTH_MODE === 'dev';
  const otpProvider = (process.env.OTP_PROVIDER || 'console').toLowerCase();

  useEffect(() => {
    const syncOnlineState = () => {
      const offline = !navigator.onLine;
      setIsOffline(offline);
      if (!offline) {
        setDismissedOffline(false);
      }
    };

    syncOnlineState();
    window.addEventListener('online', syncOnlineState);
    window.addEventListener('offline', syncOnlineState);
    return () => {
      window.removeEventListener('online', syncOnlineState);
      window.removeEventListener('offline', syncOnlineState);
    };
  }, []);

  if (!isDevMode && (!isOffline || dismissedOffline)) {
    return null;
  }

  const devBannerText =
    otpProvider === 'fast2sms'
      ? t('common.devBannerSms')
      : t('common.devBannerConsole');

  return (
    <div className="w-full z-50 sticky top-0">
      {isOffline && !dismissedOffline && (
        <div
          role="status"
          aria-live="polite"
          className="w-full bg-warning text-[#1C1C1C] px-4 py-2.5 flex items-center justify-between gap-2 shadow-sm"
        >
          <div className="flex items-center gap-2 min-w-0">
            <Icon name="wifi_off" className="text-[18px] shrink-0" />
            <span className="font-label-lg text-label-lg truncate">
              {t('common.offlineBanner')}
            </span>
          </div>
          <button
            type="button"
            aria-label={t('common.dismiss')}
            onClick={() => setDismissedOffline(true)}
            className="min-w-[36px] min-h-[36px] rounded-full flex items-center justify-center hover:bg-black/10 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[#1C1C1C]"
          >
            <Icon name="close" className="text-[18px]" />
          </button>
        </div>
      )}

      {isDevMode && (
        <div className="w-full bg-warm-hero border-b border-outline-variant px-4 py-1.5 flex items-center justify-center gap-2 text-center">
          <Icon
            name={otpProvider === 'fast2sms' ? 'sms' : 'terminal'}
            className="text-[16px] text-primary shrink-0"
          />
          <span className="font-caption text-caption font-medium text-on-surface">
            {devBannerText}
          </span>
        </div>
      )}
    </div>
  );
}
