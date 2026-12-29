'use client';

import React, { useState } from 'react';
import { Icon } from './Icon';
import { useI18n } from '@/lib/i18n';
import { evaluatePin } from '@/lib/pin-validation';

interface SetDevicePinCardProps {
  onSuccess: () => void;
  titleOverride?: string;
}

export function SetDevicePinCard({ onSuccess, titleOverride }: SetDevicePinCardProps) {
  const { t } = useI18n();

  const [step, setStep] = useState<'create' | 'confirm'>('create');
  const [firstPin, setFirstPin] = useState('');
  const [confirmPin, setConfirmPin] = useState('');
  const [error, setError] = useState<string | null>(null);
  const [shake, setShake] = useState(false);
  const [saving, setSaving] = useState(false);

  const currentPin = step === 'create' ? firstPin : confirmPin;

  const triggerError = (msg: string) => {
    setError(msg);
    setShake(true);
    window.setTimeout(() => setShake(false), 450);
  };

  const handleDigit = (digit: string) => {
    if (saving) return;
    setError(null);
    if (currentPin.length >= 4) return;
    const next = currentPin + digit;

    if (step === 'create') {
      setFirstPin(next);
      if (next.length === 4) {
        const evalRes = evaluatePin(next);
        if (!evalRes.valid) {
          triggerError(evalRes.error || t('pin.weakError'));
          window.setTimeout(() => setFirstPin(''), 250);
          return;
        }
        window.setTimeout(() => setStep('confirm'), 160);
      }
    } else {
      setConfirmPin(next);
      if (next.length === 4) {
        if (next !== firstPin) {
          triggerError(t('pin.mismatchError'));
          window.setTimeout(() => setConfirmPin(''), 280);
          return;
        }
        void submitPin(firstPin, next);
      }
    }
  };

  const handleBackspace = () => {
    if (saving) return;
    setError(null);
    if (step === 'create') {
      setFirstPin((p) => p.slice(0, -1));
    } else {
      setConfirmPin((p) => p.slice(0, -1));
    }
  };

  const submitPin = async (pin: string, confirm: string) => {
    setSaving(true);
    setError(null);
    try {
      const res = await fetch('/api/auth/set-pin', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ pin, confirmPin: confirm }),
      });
      const data = await res.json();
      if (!res.ok) {
        triggerError(data.error || 'Could not save PIN.');
        setStep('create');
        setFirstPin('');
        setConfirmPin('');
        setSaving(false);
        return;
      }
      onSuccess();
    } catch {
      triggerError(t('errors.network'));
      setSaving(false);
    }
  };

  const keys = ['1', '2', '3', '4', '5', '6', '7', '8', '9'];

  return (
    <div className="space-y-5 text-center">
      <div className="space-y-1.5">
        <div className="w-12 h-12 rounded-full bg-primary-tint text-primary flex items-center justify-center mx-auto">
          <Icon name="pin" className="text-[24px]" />
        </div>
        <h1 className="font-title text-title text-on-surface">
          {titleOverride ||
            (step === 'create' ? t('pin.createTitle') : t('pin.confirmTitle'))}
        </h1>
        <p className="font-body text-label text-secondary">
          {step === 'create' ? t('pin.createSubtitle') : t('pin.confirmSubtitle')}
        </p>
      </div>

      {/* 4-dot PIN Indicator */}
      <div
        className={`flex items-center justify-center gap-4 py-2 ${
          shake ? 'animate-[shake_0.4s_ease-in-out]' : ''
        }`}
        aria-live="polite"
      >
        {[0, 1, 2, 3].map((idx) => {
          const filled = idx < currentPin.length;
          return (
            <span
              key={idx}
              className={`w-4 h-4 rounded-full transition-all duration-150 ${
                error
                  ? 'bg-error scale-105'
                  : filled
                  ? 'bg-primary scale-110'
                  : 'border-2 border-outline-variant bg-surface-container-low'
              }`}
            />
          );
        })}
      </div>

      {error && (
        <p role="alert" className="font-label text-label text-error">
          {error}
        </p>
      )}

      {/* 3x4 Keypad (72px circular keys) */}
      <div className="grid grid-cols-3 gap-3 max-w-[260px] mx-auto pt-1">
        {keys.map((k) => (
          <button
            key={k}
            type="button"
            disabled={saving}
            onClick={() => handleDigit(k)}
            className="w-[72px] h-[72px] mx-auto rounded-full bg-surface-container-low hover:bg-surface-container active:bg-primary-tint active:text-primary text-on-surface font-heading text-title font-bold flex items-center justify-center transition focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-primary disabled:opacity-50"
          >
            {k}
          </button>
        ))}

        <div className="w-[72px] h-[72px] mx-auto flex items-center justify-center">
          {step === 'confirm' && (
            <button
              type="button"
              disabled={saving}
              onClick={() => {
                setStep('create');
                setFirstPin('');
                setConfirmPin('');
                setError(null);
              }}
              aria-label={t('common.back')}
              className="w-12 h-12 rounded-full text-secondary hover:bg-surface-container-low flex items-center justify-center"
            >
              <Icon name="restart_alt" />
            </button>
          )}
        </div>

        <button
          type="button"
          disabled={saving}
          onClick={() => handleDigit('0')}
          className="w-[72px] h-[72px] mx-auto rounded-full bg-surface-container-low hover:bg-surface-container active:bg-primary-tint active:text-primary text-on-surface font-heading text-title font-bold flex items-center justify-center transition focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-primary disabled:opacity-50"
        >
          0
        </button>

        <button
          type="button"
          disabled={saving}
          onClick={handleBackspace}
          aria-label="Backspace"
          className="w-[72px] h-[72px] mx-auto rounded-full bg-transparent hover:bg-surface-container-low text-on-surface flex items-center justify-center transition focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-primary disabled:opacity-50"
        >
          <Icon name="backspace" className="text-[22px]" />
        </button>
      </div>
    </div>
  );
}
