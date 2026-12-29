'use client';

import React, { useEffect, useState } from 'react';
import { Icon } from './Icon';

export interface DevOtpDetail {
  code: string;
  phone?: string;
}

const DEV_OTP_EVENT = 'bandigo:dev-otp';

export function showDevOtpPopup(code: string, phone?: string) {
  if (typeof window === 'undefined' || !code) return;
  window.dispatchEvent(
    new CustomEvent<DevOtpDetail>(DEV_OTP_EVENT, {
      detail: { code, phone },
    })
  );
}

export function DevOtpPopup() {
  const [otp, setOtp] = useState<DevOtpDetail | null>(null);
  const [copied, setCopied] = useState(false);

  useEffect(() => {
    let dismissTimer: number | null = null;

    const handler = (event: Event) => {
      const custom = event as CustomEvent<DevOtpDetail>;
      if (!custom.detail?.code) return;
      setOtp({
        code: String(custom.detail.code),
        phone: custom.detail.phone ? String(custom.detail.phone) : undefined,
      });
      setCopied(false);

      if (dismissTimer) window.clearTimeout(dismissTimer);
      dismissTimer = window.setTimeout(() => {
        setOtp(null);
      }, 60_000);
    };

    window.addEventListener(DEV_OTP_EVENT, handler);
    return () => {
      window.removeEventListener(DEV_OTP_EVENT, handler);
      if (dismissTimer) window.clearTimeout(dismissTimer);
    };
  }, []);

  if (!otp) return null;

  const handleCopy = async () => {
    try {
      await navigator.clipboard.writeText(otp.code);
      setCopied(true);
      window.setTimeout(() => setCopied(false), 2000);
    } catch {
      // Clipboard may be unavailable on non-HTTPS LAN origins
    }
  };

  return (
    <div
      role="dialog"
      aria-live="assertive"
      aria-label="Testing OTP code"
      className="fixed top-4 right-4 left-4 sm:left-auto sm:w-[340px] z-[100] rounded-[16px] bg-white border-2 border-primary shadow-ambient p-4 space-y-3"
    >
      <div className="flex items-start justify-between gap-2">
        <div className="flex items-center gap-2 min-w-0">
          <span className="w-8 h-8 rounded-[10px] bg-primary-tint text-primary flex items-center justify-center shrink-0">
            <Icon name="sms" className="text-[18px]" />
          </span>
          <div className="min-w-0">
            <p className="font-heading text-label-lg font-bold text-on-surface leading-tight">
              Testing OTP
            </p>
            {otp.phone && (
              <p className="font-caption text-caption text-secondary truncate tabular-nums">
                {otp.phone}
              </p>
            )}
          </div>
        </div>

        <button
          type="button"
          onClick={() => setOtp(null)}
          aria-label="Close OTP popup"
          className="w-8 h-8 rounded-full hover:bg-surface-container-low text-secondary flex items-center justify-center shrink-0 transition"
        >
          <Icon name="close" className="text-[18px]" />
        </button>
      </div>

      <div className="rounded-[12px] bg-warm-hero border border-outline-variant px-4 py-3 flex items-center justify-between gap-3">
        <span className="font-heading text-[26px] font-extrabold text-primary tracking-[0.22em] tabular-nums select-all">
          {otp.code}
        </span>

        <button
          type="button"
          onClick={() => void handleCopy()}
          className="min-h-[38px] px-3 rounded-[10px] bg-primary hover:bg-primary-pressed text-white font-caption text-caption font-semibold flex items-center gap-1 shrink-0 transition"
        >
          <Icon name={copied ? 'check' : 'content_copy'} className="text-[16px]" />
          <span>{copied ? 'Copied' : 'Copy'}</span>
        </button>
      </div>

      <p className="font-caption text-[11px] text-secondary">
        Valid for 5 minutes. Shown on screen for testing only.
      </p>
    </div>
  );
}
