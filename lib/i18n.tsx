'use client';

import React, { createContext, useCallback, useContext, useEffect, useState } from 'react';
import en from '@/locales/en.json';
import te from '@/locales/te.json';
import kn from '@/locales/kn.json';
import hi from '@/locales/hi.json';
import ta from '@/locales/ta.json';
import type { LangCode } from './types';

const DICTIONARIES: Record<LangCode, Record<string, unknown>> = {
  en,
  te,
  kn,
  hi,
  ta,
};

const STORAGE_KEY = 'bandigo_lang';

interface I18nContextValue {
  locale: LangCode;
  setLocale: (next: LangCode) => void;
  t: (path: string, vars?: Record<string, string | number>) => string;
}

const I18nContext = createContext<I18nContextValue>({
  locale: 'en',
  setLocale: () => {},
  t: (path: string) => path,
});

function lookup(dict: unknown, path: string): string {
  const parts = path.split('.');
  let current: unknown = dict;
  for (const part of parts) {
    if (current && typeof current === 'object' && part in current) {
      current = (current as Record<string, unknown>)[part];
    } else {
      return path;
    }
  }
  return typeof current === 'string' ? current : path;
}

function isLangCode(val: string | null | undefined): val is LangCode {
  return val === 'en' || val === 'te' || val === 'kn' || val === 'hi' || val === 'ta';
}

export function I18nProvider({
  children,
  initialLang = 'en',
}: {
  children: React.ReactNode;
  initialLang?: LangCode;
}) {
  const [locale, setLocaleState] = useState<LangCode>(initialLang);

  useEffect(() => {
    document.documentElement.lang = initialLang;
    try {
      const saved = window.localStorage.getItem(STORAGE_KEY);
      if (initialLang === 'en' && isLangCode(saved) && saved !== 'en') {
        setLocaleState(saved);
        document.documentElement.lang = saved;
      } else {
        window.localStorage.setItem(STORAGE_KEY, initialLang);
      }
    } catch {
      // Ignore storage errors
    }
  }, [initialLang]);

  const setLocale = useCallback((next: LangCode) => {
    setLocaleState(next);
    if (typeof document !== 'undefined') {
      document.documentElement.lang = next;
    }
    try {
      window.localStorage.setItem(STORAGE_KEY, next);
    } catch {
      // Ignore
    }
    fetch('/api/auth/language', {
      method: 'PATCH',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ preferredLanguage: next }),
    }).catch(() => {});
  }, []);

  const t = useCallback(
    (path: string, vars?: Record<string, string | number>) => {
      const dict = DICTIONARIES[locale] ?? en;
      let template = lookup(dict, path);
      if (template === path && locale !== 'en') {
        template = lookup(en, path);
      }
      if (!vars) return template;
      return Object.entries(vars).reduce(
        (acc, [key, val]) => acc.replaceAll(`{${key}}`, String(val)),
        template
      );
    },
    [locale]
  );

  return (
    <I18nContext.Provider value={{ locale, setLocale, t }}>
      {children}
    </I18nContext.Provider>
  );
}

export function useI18n() {
  return useContext(I18nContext);
}
