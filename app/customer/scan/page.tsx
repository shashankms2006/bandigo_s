'use client';

import React, { useCallback, useEffect, useRef, useState } from 'react';
import { useRouter } from 'next/navigation';
import { Html5Qrcode } from 'html5-qrcode';
import { CustomerShell } from '@/components/CustomerShell';
import { Icon } from '@/components/Icon';
import { LanguageSwitcher } from '@/components/LanguageSwitcher';
import { useI18n } from '@/lib/i18n';
import { isValidTruckCodeFormat, normalizeTruckCode } from '@/lib/truck-validation';

function parseScannedTruckCode(rawText: string): string | null {
  const trimmed = rawText.trim();
  if (!trimmed) return null;

  // Match URL like https://example.com/t/BG-4F7K2 or /t/BG-4F7K2
  try {
    const url = trimmed.startsWith('http')
      ? new URL(trimmed)
      : trimmed.startsWith('/')
      ? new URL(trimmed, 'https://bandigo.local')
      : null;

    if (url) {
      const match = url.pathname.match(/\/t\/([^/]+)\/?$/i);
      if (match?.[1]) {
        const candidate = normalizeTruckCode(decodeURIComponent(match[1]));
        if (isValidTruckCodeFormat(candidate)) {
          return candidate;
        }
      }
    }
  } catch {
    // Not a URL; fall through to raw truck code check
  }

  const direct = normalizeTruckCode(trimmed);
  if (isValidTruckCodeFormat(direct)) {
    return direct;
  }

  return null;
}

export default function CustomerScanPage() {
  const router = useRouter();
  const { t } = useI18n();

  const scannerRef = useRef<Html5Qrcode | null>(null);
  const fileInputRef = useRef<HTMLInputElement | null>(null);
  const navigatedRef = useRef(false);

  const [cameraReady, setCameraReady] = useState(false);
  const [cameraError, setCameraError] = useState<string | null>(null);
  const [torchSupported, setTorchSupported] = useState(false);
  const [flashOn, setFlashOn] = useState(false);
  const [scanError, setScanError] = useState<string | null>(null);

  const [manualOpen, setManualOpen] = useState(false);
  const [manualCode, setManualCode] = useState('');
  const [manualError, setManualError] = useState<string | null>(null);

  const stopCamera = useCallback(async () => {
    const instance = scannerRef.current;
    if (!instance) return;
    try {
      if (instance.isScanning) {
        await instance.stop();
      }
      instance.clear();
    } catch {
      // Ignore cleanup errors
    }
    scannerRef.current = null;
  }, []);

  const handleDecodedText = useCallback(
    async (decodedText: string) => {
      if (navigatedRef.current) return;
      const truckCode = parseScannedTruckCode(decodedText);
      if (!truckCode) {
        setScanError(t('customer.invalidQr'));
        return;
      }
      navigatedRef.current = true;
      await stopCamera();
      router.push(`/t/${encodeURIComponent(truckCode)}`);
    },
    [router, stopCamera, t]
  );

  useEffect(() => {
    let cancelled = false;

    async function startCamera() {
      if (
        typeof window !== 'undefined' &&
        !window.isSecureContext &&
        window.location.hostname !== 'localhost' &&
        window.location.hostname !== '127.0.0.1'
      ) {
        setCameraError(t('customer.httpsRequired'));
        return;
      }

      if (typeof navigator === 'undefined' || !navigator.mediaDevices?.getUserMedia) {
        setCameraError(t('customer.noCamera'));
        return;
      }

      const instance = new Html5Qrcode('qr-reader');
      scannerRef.current = instance;

      try {
        await instance.start(
          { facingMode: 'environment' },
          {
            fps: 10,
            qrbox: { width: 220, height: 220 },
            aspectRatio: 1,
          },
          (decoded) => {
            void handleDecodedText(decoded);
          },
          () => {
            // Ignore per-frame decode misses
          }
        );

        if (cancelled) {
          await stopCamera();
          return;
        }

        setCameraReady(true);

        try {
          const caps = instance.getRunningTrackCameraCapabilities();
          const torch = caps.torchFeature();
          if (torch && torch.isSupported()) {
            setTorchSupported(true);
          }
        } catch {
          setTorchSupported(false);
        }
      } catch (err) {
        if (cancelled) return;
        const msg = err instanceof Error ? err.message : String(err || '');
        const lower = msg.toLowerCase();
        if (lower.includes('permission') || lower.includes('notallowed') || lower.includes('denied')) {
          setCameraError(t('customer.cameraDenied'));
        } else if (lower.includes('notfound') || lower.includes('no camera') || lower.includes('requested device not found')) {
          setCameraError(t('customer.noCamera'));
        } else {
          setCameraError(t('customer.noCamera'));
        }
      }
    }

    void startCamera();

    return () => {
      cancelled = true;
      void stopCamera();
    };
  }, [handleDecodedText, stopCamera, t]);

  const toggleFlashlight = async () => {
    const instance = scannerRef.current;
    if (!instance || !torchSupported) return;
    try {
      const torch = instance.getRunningTrackCameraCapabilities().torchFeature();
      if (!torch.isSupported()) return;
      const next = !flashOn;
      await torch.apply(next);
      setFlashOn(next);
    } catch {
      setTorchSupported(false);
    }
  };

  const handleGalleryUpload = async (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    e.target.value = '';
    if (!file) return;

    setScanError(null);
    const fileScanner = new Html5Qrcode('qr-file-reader');
    try {
      const decodedText = await fileScanner.scanFile(file, false);
      fileScanner.clear();
      await handleDecodedText(decodedText);
    } catch {
      try {
        fileScanner.clear();
      } catch {
        // Ignore
      }
      setScanError(t('customer.invalidQr'));
    }
  };

  const handleManualSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    const normalized = normalizeTruckCode(manualCode);
    if (!isValidTruckCodeFormat(normalized)) {
      setManualError(t('customer.manualInvalid'));
      return;
    }
    setManualError(null);
    navigatedRef.current = true;
    await stopCamera();
    router.push(`/t/${encodeURIComponent(normalized)}`);
  };

  const handleBack = async () => {
    await stopCamera();
    router.push('/customer');
  };

  return (
    <CustomerShell>
      {/* TopAppBar */}
      <header className="flex justify-between items-center w-full px-5 py-4 bg-white sticky top-0 z-20 border-b border-outline-variant/60">
          <button
            type="button"
            aria-label={t('common.back')}
            onClick={() => void handleBack()}
            className="w-12 h-12 -ml-2 flex items-center justify-center rounded-full text-on-surface hover:bg-surface-container-low active:scale-95 transition focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-primary"
          >
            <Icon name="arrow_back" className="text-[22px]" />
          </button>

          <div className="flex items-center gap-2">
            <img
              src="/images/logo.png"
              alt="BandiGo logo"
              className="w-7 h-7 rounded-[8px] object-cover"
            />
            <span className="font-heading text-heading font-bold text-primary tracking-tight">
              {t('common.brand')}
            </span>
          </div>

          <LanguageSwitcher variant="light" />
        </header>

        {/* Main Content */}
        <main className="flex-1 flex flex-col justify-between px-5 pb-6 pt-4 gap-5">
          {/* Header Section */}
          <section className="flex flex-col gap-1.5">
            <h1 className="font-title text-title text-on-surface">
              {t('customer.scanTitle')}
            </h1>
            <p className="font-body text-body text-secondary">
              {t('customer.scanSubtitle')}
            </p>
          </section>

          {/* Camera Viewfinder */}
          <section className="flex flex-col items-center justify-center">
            <div className="relative w-full aspect-[4/4.3] max-h-[340px] rounded-[16px] bg-[#1C1C1C] overflow-hidden flex items-center justify-center shadow-sm">
              {/* Live camera mount — suppress all Html5Qrcode injected UI */}
              <div
                id="qr-reader"
                className="absolute inset-0 w-full h-full [&_video]:w-full [&_video]:h-full [&_video]:object-cover [&_video]:absolute [&_video]:inset-0 [&>div:not(#qr-file-reader)]:hidden [&_img]:hidden [&_button]:hidden [&_select]:hidden"
              />
              {/* Hidden file decode container */}
              <div id="qr-file-reader" className="hidden" />

              {/* Subtle ambient vignette */}
              <div className="absolute inset-0 bg-gradient-to-b from-[#1C1C1C]/25 via-transparent to-[#1C1C1C]/35 pointer-events-none z-10" />

              {/* Centered QR Scan Frame overlay */}
              <div className="absolute inset-0 flex items-center justify-center pointer-events-none z-20">
                <div className="relative w-52 h-52 flex items-center justify-center">
                  {!cameraReady && (
                    <Icon
                      name="qr_code_2"
                      className="text-white/20 !text-[120px] select-none"
                    />
                  )}
                  {/* Four Flame Red Rounded Corner Brackets */}
                  <div className="absolute top-0 left-0 w-9 h-9 border-t-4 border-l-4 border-primary rounded-tl-xl" />
                  <div className="absolute top-0 right-0 w-9 h-9 border-t-4 border-r-4 border-primary rounded-tr-xl" />
                  <div className="absolute bottom-0 left-0 w-9 h-9 border-b-4 border-l-4 border-primary rounded-bl-xl" />
                  <div className="absolute bottom-0 right-0 w-9 h-9 border-b-4 border-r-4 border-primary rounded-br-xl" />
                  {/* Horizontal Red Scan Line */}
                  <div className="absolute left-3 right-3 h-0.5 bg-primary rounded-full animate-scan-line" />
                </div>
              </div>

              {/* Status pill inside viewfinder */}
              <div className="absolute bottom-4 left-0 right-0 flex justify-center z-20 pointer-events-none">
                <span className="px-3.5 py-1 rounded-full bg-[#1C1C1C]/70 text-white font-caption text-caption">
                  {t('customer.alignHint')}
                </span>
              </div>
            </div>

            {(cameraError || scanError) && (
              <div
                role="alert"
                className="w-full mt-3 flex items-start gap-2 px-3.5 py-2.5 rounded-[12px] bg-error-tint border border-error text-error font-label text-label"
              >
                <Icon name="error" className="text-[18px] shrink-0 mt-0.5" />
                <span>{scanError || cameraError}</span>
              </div>
            )}
          </section>

          {/* Controls & Manual Entry */}
          <section className="flex flex-col gap-3.5">
            <input
              ref={fileInputRef}
              type="file"
              accept="image/*"
              aria-label={t('customer.uploadQr')}
              onChange={(e) => void handleGalleryUpload(e)}
              className="hidden"
            />

            <div className={`grid gap-3 ${torchSupported ? 'grid-cols-2' : 'grid-cols-1'}`}>
              {torchSupported && (
                <button
                  type="button"
                  onClick={() => void toggleFlashlight()}
                  className={`h-12 px-4 rounded-full border flex items-center justify-center gap-2 font-label-lg text-label-lg active:scale-95 transition focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-primary ${
                    flashOn
                      ? 'bg-primary-tint border-primary-tint text-primary'
                      : 'bg-white border-outline-variant text-on-surface hover:bg-surface-container-low'
                  }`}
                >
                  <Icon
                    name={flashOn ? 'flashlight_on' : 'flash_on'}
                    className={flashOn ? 'text-primary' : 'text-on-surface'}
                  />
                  <span>{flashOn ? t('customer.flashOn') : t('customer.flashlight')}</span>
                </button>
              )}

              <button
                type="button"
                onClick={() => fileInputRef.current?.click()}
                className="h-12 px-4 rounded-full bg-white border border-outline-variant flex items-center justify-center gap-2 font-label-lg text-label-lg text-on-surface hover:bg-surface-container-low active:scale-95 transition focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-primary"
              >
                <Icon name="photo_library" className="text-on-surface" />
                <span>{t('customer.uploadQr')}</span>
              </button>
            </div>

            {!manualOpen ? (
              <button
                type="button"
                onClick={() => setManualOpen(true)}
                className="w-full min-h-[48px] py-2 text-center font-label-lg text-label-lg text-primary hover:underline active:scale-95 transition focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-primary rounded"
              >
                {t('customer.manualBtn')}
              </button>
            ) : (
              <form
                onSubmit={(e) => void handleManualSubmit(e)}
                className="p-4 rounded-[16px] bg-surface-container-low border border-outline-variant space-y-3"
              >
                <label
                  htmlFor="manual-truck-code"
                  className="block font-label-lg text-label-lg text-on-surface"
                >
                  {t('customer.manualLabel')}
                </label>
                <div className="flex gap-2">
                  <input
                    id="manual-truck-code"
                    type="text"
                    value={manualCode}
                    onChange={(e) => {
                      setManualCode(e.target.value.toUpperCase());
                      if (manualError) setManualError(null);
                    }}
                    placeholder={t('customer.manualPlaceholder')}
                    className="flex-1 h-14 px-3.5 rounded-[12px] bg-white border border-outline-variant focus:border-2 focus:border-primary focus:outline-none font-body-lg text-body-lg text-on-surface uppercase tabular-nums"
                  />
                  <button
                    type="submit"
                    className="h-14 px-5 rounded-[16px] bg-primary hover:bg-primary-pressed text-white font-label-lg text-label-lg shrink-0 transition active:scale-[0.98]"
                  >
                    {t('customer.manualSubmit')}
                  </button>
                </div>
                {manualError && (
                  <p role="alert" className="font-caption text-caption text-error">
                    {manualError}
                  </p>
                )}
              </form>
            )}
          </section>
        </main>
    </CustomerShell>
  );
}
