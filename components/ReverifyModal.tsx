'use client';

import React, { useEffect, useState } from 'react';
import { showDevOtpPopup } from './DevOtpPopup';
import { Icon } from './Icon';
import { useI18n } from '@/lib/i18n';

interface ReverifyModalProps {
  open: boolean;
  title?: string;
  subtitle?: string;
  onVerified: () => void;
  onClose: () => void;
}

export function ReverifyModal({
  open,
  title,
  subtitle,
  onVerified,
  onClose,
}: ReverifyModalProps) {
  const { t } = useI18n();

  const [method, setMethod] = useState<'password' | 'otp'>('password');
  const [password, setPassword] = useState('');
  const [showPw, setShowPw] = useState(false);

  const [otpSent, setOtpSent] = useState(false);
  const [maskedPhone, setMaskedPhone] = useState('');
  const [otpCode, setOtpCode] = useState('');
  const [secondsLeft, setSecondsLeft] = useState(0);

  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);

  useEffect(() => {
    if (!open) {
      setPassword('');
      setOtpCode('');
      setError(null);
      setOtpSent(false);
    }
  }, [open]);

  useEffect(() => {
    if (secondsLeft <= 0) return;
    const timer = window.setInterval(() => {
      setSecondsLeft((s) => (s <= 1 ? 0 : s - 1));
    }, 1000);
    return () => window.clearInterval(timer);
  }, [secondsLeft]);

  if (!open) return null;

  const handleSendOtp = async () => {
    if (busy || secondsLeft > 0) return;
    setBusy(true);
    setError(null);
    try {
      const res = await fetch('/api/auth/send-reverify-otp', { method: 'POST' });
      const data = await res.json();
      if (!res.ok) {
        setError(data.error || 'Could not send code.');
        return;
      }
      if (data?.devOtp) {
        showDevOtpPopup(String(data.devOtp), String(data.maskedPhone || ''));
      }
      setOtpSent(true);
      setMaskedPhone(String(data.maskedPhone || ''));
      setSecondsLeft(Number(data.cooldownSeconds || 30));
    } catch {
      setError(t('errors.network'));
    } finally {
      setBusy(false);
    }
  };

  const handleVerify = async (e: React.FormEvent) => {
    e.preventDefault();
    if (busy) return;
    setBusy(true);
    setError(null);

    try {
      const payload =
        method === 'password'
          ? { method: 'password', password }
          : { method: 'otp', code: otpCode.trim() };

      const res = await fetch('/api/auth/reverify', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify(payload),
      });
      const data = await res.json();
      if (!res.ok) {
        setError(data.error || 'Verification failed.');
        return;
      }
      onVerified();
    } catch {
      setError(t('errors.network'));
    } finally {
      setBusy(false);
    }
  };

  return (
    <div
      role="dialog"
      aria-modal="true"
      className="fixed inset-0 z-50 bg-black/50 backdrop-blur-[2px] flex items-center justify-center p-5"
      onClick={onClose}
    >
      <div
        className="w-full max-w-[390px] rounded-[16px] bg-white border border-outline-variant shadow-ambient p-6 space-y-4"
        onClick={(e) => e.stopPropagation()}
      >
        <div className="flex items-start justify-between gap-3">
          <div>
            <h2 className="font-heading text-heading text-on-surface">
              {title || t('reverify.title')}
            </h2>
            <p className="font-body text-label text-secondary mt-1">
              {subtitle || t('reverify.subtitle')}
            </p>
          </div>
          <button
            type="button"
            onClick={onClose}
            aria-label={t('common.cancel')}
            className="w-9 h-9 rounded-full hover:bg-surface-container-low flex items-center justify-center text-secondary shrink-0"
          >
            <Icon name="close" className="text-[20px]" />
          </button>
        </div>

        {/* Method Tabs */}
        <div className="grid grid-cols-2 p-1 rounded-[12px] bg-surface-container-low border border-outline-variant">
          <button
            type="button"
            onClick={() => {
              setMethod('password');
              setError(null);
            }}
            className={`min-h-[40px] rounded-[9px] font-label-lg text-label transition ${
              method === 'password'
                ? 'bg-white text-primary shadow-sm'
                : 'text-secondary hover:text-on-surface'
            }`}
          >
            {t('reverify.passwordTab')}
          </button>
          <button
            type="button"
            onClick={() => {
              setMethod('otp');
              setError(null);
            }}
            className={`min-h-[40px] rounded-[9px] font-label-lg text-label transition ${
              method === 'otp'
                ? 'bg-white text-primary shadow-sm'
                : 'text-secondary hover:text-on-surface'
            }`}
          >
            {t('reverify.otpTab')}
          </button>
        </div>

        <form onSubmit={handleVerify} autoComplete="off" className="space-y-4">
          {method === 'password' ? (
            <div className="h-14 w-full rounded-[12px] bg-surface-container-low border border-outline-variant focus-within:border-2 focus-within:border-primary flex items-center px-3.5">
              <input
                type={showPw ? 'text' : 'password'}
                autoComplete="new-password"
                value={password}
                onChange={(e) => setPassword(e.target.value)}
                placeholder={t('auth.passwordPlaceholder')}
                className="w-full h-full bg-transparent border-0 focus:outline-none font-body text-body text-on-surface placeholder:text-placeholder"
              />
              <button
                type="button"
                onClick={() => setShowPw((s) => !s)}
                aria-label={showPw ? t('auth.hidePassword') : t('auth.showPassword')}
                className="min-w-[40px] min-h-[40px] flex items-center justify-center text-secondary"
              >
                <Icon name={showPw ? 'visibility_off' : 'visibility'} />
              </button>
            </div>
          ) : (
            <div className="space-y-3">
              <div className="flex items-center justify-between gap-2">
                <span className="font-caption text-caption text-secondary">
                  {otpSent && maskedPhone
                    ? t('auth.codeSentTo', { phone: maskedPhone })
                    : t('reverify.otpHint')}
                </span>
                <button
                  type="button"
                  disabled={busy || secondsLeft > 0}
                  onClick={() => void handleSendOtp()}
                  className="font-label text-label font-semibold text-primary hover:underline disabled:text-placeholder shrink-0"
                >
                  {secondsLeft > 0 ? `0:${secondsLeft.toString().padStart(2, '0')}` : t('auth.sendCode')}
                </button>
              </div>
              <input
                type="text"
                inputMode="numeric"
                maxLength={6}
                value={otpCode}
                onChange={(e) => setOtpCode(e.target.value.replace(/\D/g, '').slice(0, 6))}
                placeholder="123456"
                className="w-full h-14 px-4 rounded-[12px] bg-surface-container-low border border-outline-variant font-title text-title text-center tracking-[0.35em] tabular-nums focus:outline-none focus:ring-2 focus:ring-primary"
              />
            </div>
          )}

          {error && (
            <p role="alert" className="font-caption text-caption text-error">
              {error}
            </p>
          )}

          <button
            type="submit"
            disabled={
              busy ||
              (method === 'password' ? password.length < 1 : otpCode.length !== 6)
            }
            className="w-full min-h-[52px] rounded-[14px] bg-primary hover:bg-primary-pressed disabled:bg-surface-container disabled:text-placeholder text-white font-label-lg text-body-lg transition"
          >
            {busy ? t('common.loading') : t('reverify.confirmBtn')}
          </button>
        </form>
      </div>
    </div>
  );
}
