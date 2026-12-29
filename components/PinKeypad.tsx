'use client';

import React from 'react';
import { Icon } from './Icon';

interface PinKeypadProps {
  onDigit: (digit: string) => void;
  onBackspace: () => void;
  disabled?: boolean;
  showBiometricPlaceholder?: boolean;
  onBiometricPress?: () => void;
  biometricLabel?: string;
}

const DIGITS = ['1', '2', '3', '4', '5', '6', '7', '8', '9'];

export function PinKeypad({
  onDigit,
  onBackspace,
  disabled = false,
  showBiometricPlaceholder = false,
  onBiometricPress,
  biometricLabel = 'Fingerprint login coming soon',
}: PinKeypadProps) {
  return (
    <section
      aria-label="Numeric PIN keypad"
      className={`grid grid-cols-3 gap-x-6 gap-y-3.5 my-3 transition-opacity duration-200 ${
        disabled ? 'opacity-40 pointer-events-none' : ''
      }`}
    >
      {DIGITS.map((digit) => (
        <button
          key={digit}
          type="button"
          disabled={disabled}
          onClick={() => onDigit(digit)}
          aria-label={`Digit ${digit}`}
          className="w-[72px] h-[72px] rounded-full bg-surface-container-low hover:bg-surface-container text-on-surface font-title text-title tabular-nums flex items-center justify-center active:scale-95 transition-all duration-150 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-primary"
        >
          {digit}
        </button>
      ))}

      {showBiometricPlaceholder ? (
        <button
          type="button"
          disabled
          aria-disabled="true"
          aria-label={biometricLabel}
          title={biometricLabel}
          onClick={onBiometricPress}
          className="w-[72px] h-[72px] rounded-full bg-transparent text-on-surface-variant/40 flex items-center justify-center cursor-not-allowed"
        >
          <Icon name="fingerprint" className="text-[28px]" />
        </button>
      ) : (
        <div className="w-[72px] h-[72px]" aria-hidden="true" />
      )}

      <button
        type="button"
        disabled={disabled}
        onClick={() => onDigit('0')}
        aria-label="Digit 0"
        className="w-[72px] h-[72px] rounded-full bg-surface-container-low hover:bg-surface-container text-on-surface font-title text-title tabular-nums flex items-center justify-center active:scale-95 transition-all duration-150 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-primary"
      >
        0
      </button>

      <button
        type="button"
        disabled={disabled}
        onClick={onBackspace}
        aria-label="Backspace"
        className="w-[72px] h-[72px] rounded-full bg-transparent hover:bg-surface-container-low text-on-surface-variant flex items-center justify-center active:scale-95 transition-all duration-150 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-primary"
      >
        <Icon name="backspace" className="text-[24px]" />
      </button>
    </section>
  );
}
