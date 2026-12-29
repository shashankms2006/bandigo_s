'use client';

import React, { useEffect, useState } from 'react';
import Link from 'next/link';
import QRCode from 'qrcode';
import { Icon } from '@/components/Icon';
import { LanguageSwitcher } from '@/components/LanguageSwitcher';
import { StaffIdleGuard } from '@/components/StaffIdleGuard';
import { StaffNavTabs } from '@/components/StaffNavTabs';
import { useI18n } from '@/lib/i18n';
import { isStaffRole } from '@/lib/roles';
import type { StaffRole } from '@/lib/types';

interface OwnerTruckInfo {
  id: string;
  name: string;
  truckCode: string;
  isOnline: boolean;
}

export default function OwnerQrPage() {
  const { t } = useI18n();

  const [loading, setLoading] = useState(true);
  const [truck, setTruck] = useState<OwnerTruckInfo | null>(null);
  const [qrUrl, setQrUrl] = useState<string>('');
  const [qrDataUrl, setQrDataUrl] = useState<string>('');
  const [errorMsg, setErrorMsg] = useState<string | null>(null);
  const [role, setRole] = useState<StaffRole>('owner');

  useEffect(() => {
    let active = true;

    fetch('/api/truck/status', { cache: 'no-store' })
      .then((res) => (res.ok ? res.json() : null))
      .then((s) => {
        if (active && isStaffRole(s?.user?.role)) {
          setRole(s.user.role);
        }
      })
      .catch(() => {});

    fetch('/api/owner/truck', { cache: 'no-store' })
      .then(async (res) => {
        const data = (await res.json()) as OwnerTruckInfo & { error?: string };
        if (!res.ok) {
          throw new Error(data.error || 'Failed to load truck QR.');
        }
        return data;
      })
      .then(async (data) => {
        if (!active) return;
        setTruck(data);

        const configuredOrigin = process.env.NEXT_PUBLIC_APP_URL?.trim();
        const origin =
          configuredOrigin && !configuredOrigin.includes('localhost')
            ? configuredOrigin.replace(/\/$/, '')
            : window.location.origin;

        const targetUrl = `${origin}/t/${encodeURIComponent(data.truckCode)}`;
        setQrUrl(targetUrl);

        const dataUrl = await QRCode.toDataURL(targetUrl, {
          width: 640,
          margin: 2,
          color: {
            dark: '#1C1C1C',
            light: '#FFFFFF',
          },
        });
        if (active) {
          setQrDataUrl(dataUrl);
          setLoading(false);
        }
      })
      .catch((err) => {
        if (active) {
          setErrorMsg(err instanceof Error ? err.message : 'Unable to generate QR code.');
          setLoading(false);
        }
      });

    return () => {
      active = false;
    };
  }, []);

  const handleDownload = () => {
    if (!qrDataUrl || !truck) return;
    const link = document.createElement('a');
    link.href = qrDataUrl;
    link.download = `bandigo-${truck.truckCode}.png`;
    link.click();
  };

  const handlePrint = () => {
    window.print();
  };

  return (
    <StaffIdleGuard role={role} lockMode="block">
      <div className="min-h-[100dvh] bg-surface-container-low md:bg-warm-hero print:bg-white">
      {role === 'all_in_one' && (
        <div className="print:hidden">
          <StaffNavTabs role={role} active="qr" />
        </div>
      )}
      <div className="max-w-[520px] mx-auto px-5 md:px-8 py-6 space-y-6">
        <header className="flex items-center justify-between gap-3 print:hidden">
          <div className="flex items-center gap-2 min-w-0">
            <Link
              href="/owner"
              aria-label={t('staffAdmin.backToOwner')}
              className="w-12 h-12 -ml-2 rounded-full bg-white border border-outline-variant flex items-center justify-center text-on-surface hover:bg-surface-container-low active:scale-95 transition focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-primary shrink-0"
            >
              <Icon name="arrow_back" />
            </Link>
            <div className="min-w-0">
              <h1 className="font-display-sm text-display-sm text-on-surface truncate">
                {t('ownerQr.title')}
              </h1>
              <p className="font-caption text-caption text-secondary">
                {t('ownerQr.subtitle')}
              </p>
            </div>
          </div>

          <LanguageSwitcher variant="light" />
        </header>

        <section className="bg-white rounded-[16px] shadow-ambient print:shadow-none border border-outline-variant p-6 flex flex-col items-center text-center space-y-5">
          {loading ? (
            <div className="py-16">
              <span className="w-8 h-8 border-2 border-primary/25 border-t-primary rounded-full animate-spin inline-block" />
            </div>
          ) : errorMsg || !truck ? (
            <p role="alert" className="font-body text-body text-error py-8">
              {errorMsg || 'Truck not found.'}
            </p>
          ) : (
            <>
              <div className="flex items-center gap-2.5">
                <img
                  src="/images/logo.png"
                  alt="BandiGo Logo"
                  className="w-9 h-9 rounded-[10px] object-cover"
                />
                <span className="font-heading text-heading font-bold text-primary">
                  {t('common.brand')}
                </span>
              </div>

              <div>
                <h2 className="font-title text-title text-on-surface">{truck.name}</h2>
                <p className="font-caption text-caption text-secondary mt-1">
                  {t('ownerQr.truckCodeLabel')}:{' '}
                  <span className="font-semibold text-on-surface tabular-nums">
                    {truck.truckCode}
                  </span>
                </p>
              </div>

              {qrDataUrl && (
                <div className="p-4 rounded-[16px] bg-warm-hero border border-outline-variant">
                  <img
                    src={qrDataUrl}
                    alt={`QR code for ${truck.name} (${truck.truckCode})`}
                    className="w-64 h-64 rounded-[12px] bg-white"
                  />
                </div>
              )}

              <p className="font-caption text-caption text-secondary break-all max-w-xs">
                {qrUrl}
              </p>

              <div className="w-full grid grid-cols-1 sm:grid-cols-2 gap-3 pt-2 print:hidden">
                <button
                  type="button"
                  onClick={handleDownload}
                  className="w-full h-14 rounded-[16px] bg-primary hover:bg-primary-pressed text-white font-label-lg text-body-lg flex items-center justify-center gap-2 transition active:scale-[0.98]"
                >
                  <Icon name="download" className="text-[20px]" />
                  <span>{t('ownerQr.downloadPng')}</span>
                </button>

                <button
                  type="button"
                  onClick={handlePrint}
                  className="w-full h-14 rounded-[16px] bg-white border-[1.5px] border-outline-variant hover:bg-surface-container-low text-on-surface font-label-lg text-body-lg flex items-center justify-center gap-2 transition active:scale-[0.98]"
                >
                  <Icon name="print" className="text-[20px]" />
                  <span>{t('ownerQr.print')}</span>
                </button>
              </div>
            </>
          )}
        </section>
      </div>
    </div>
    </StaffIdleGuard>
  );
}
