'use client';

import React, { useEffect, useRef, useState } from 'react';
import { Icon } from './Icon';
import { useI18n } from '@/lib/i18n';
import { SUPPORTED_LANGUAGES } from '@/lib/types';

interface LanguageSwitcherProps {
  variant?: 'hero' | 'light';
}

export function LanguageSwitcher({ variant = 'light' }: LanguageSwitcherProps) {
  const { locale, setLocale } = useI18n();
  const [open, setOpen] = useState(false);
  const containerRef = useRef<HTMLDivElement>(null);

  useEffect(() => {
    function handleOutside(event: MouseEvent) {
      if (containerRef.current && !containerRef.current.contains(event.target as Node)) {
        setOpen(false);
      }
    }
    document.addEventListener('mousedown', handleOutside);
    return () => document.removeEventListener('mousedown', handleOutside);
  }, []);

  const currentLang =
    SUPPORTED_LANGUAGES.find((l) => l.code === locale) || SUPPORTED_LANGUAGES[0];

  const buttonClasses =
    variant === 'hero'
      ? 'bg-[#1C1C1C]/55 text-white border border-white/25 backdrop-blur-sm hover:bg-[#1C1C1C]/70'
      : 'bg-surface-container-low text-on-surface border border-outline-variant hover:bg-surface-container';

  return (
    <div className="relative" ref={containerRef}>
      <button
        type="button"
        aria-haspopup="listbox"
        aria-expanded={open}
        aria-label="Select language"
        onClick={() => setOpen((prev) => !prev)}
        className={`min-h-[40px] min-w-[48px] px-3 py-1.5 rounded-full font-label-lg text-caption font-semibold flex items-center gap-1.5 transition active:scale-95 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-primary ${buttonClasses}`}
      >
        <Icon name="language" className="text-[16px]" />
        <span>{currentLang.nativeLabel}</span>
        <span aria-hidden="true" className="text-[10px] leading-none">
          ▾
        </span>
      </button>

      {open && (
        <div
          role="listbox"
          aria-label="Language options"
          className="absolute right-0 mt-1.5 w-40 rounded-[12px] bg-white shadow-ambient border border-outline-variant py-1 z-50"
        >
          {SUPPORTED_LANGUAGES.map((item) => {
            const active = item.code === locale;
            return (
              <button
                key={item.code}
                type="button"
                role="option"
                aria-selected={active}
                onClick={() => {
                  setLocale(item.code);
                  setOpen(false);
                }}
                className={`w-full min-h-[44px] text-left px-3.5 py-2 font-label text-label flex items-center justify-between transition ${
                  active
                    ? 'bg-primary-tint text-primary font-semibold'
                    : 'text-on-surface hover:bg-surface-container-low'
                }`}
              >
                <span>{item.nativeLabel}</span>
                {active && <span className="w-1.5 h-1.5 rounded-full bg-primary" />}
              </button>
            );
          })}
        </div>
      )}
    </div>
  );
}
