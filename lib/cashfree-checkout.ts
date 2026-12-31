'use client';

interface CashfreeInstance {
  checkout: (options: {
    paymentSessionId: string;
    redirectTarget?: '_self' | '_blank' | '_modal';
  }) => Promise<{ error?: { message?: string }; paymentDetails?: unknown }>;
}

declare global {
  interface Window {
    Cashfree?: (config: { mode: 'sandbox' | 'production' }) => CashfreeInstance;
  }
}

const CASHFREE_SDK_SRC = 'https://sdk.cashfree.com/js/v3/cashfree.js';
let scriptPromise: Promise<boolean> | null = null;

export function loadCashfreeScript(): Promise<boolean> {
  if (typeof window === 'undefined') return Promise.resolve(false);
  if (window.Cashfree) return Promise.resolve(true);
  if (scriptPromise) return scriptPromise;

  scriptPromise = new Promise<boolean>((resolve) => {
    const existing = document.querySelector<HTMLScriptElement>(
      `script[src="${CASHFREE_SDK_SRC}"]`
    );
    if (existing) {
      existing.addEventListener('load', () => resolve(Boolean(window.Cashfree)));
      existing.addEventListener('error', () => resolve(false));
      return;
    }
    const script = document.createElement('script');
    script.src = CASHFREE_SDK_SRC;
    script.async = true;
    script.onload = () => resolve(Boolean(window.Cashfree));
    script.onerror = () => {
      scriptPromise = null;
      resolve(false);
    };
    document.body.appendChild(script);
  });

  return scriptPromise;
}

export async function openCashfreeUpiCheckout(params: {
  paymentSessionId: string;
  redirectTarget?: '_self' | '_modal';
  onError?: (message: string) => void;
}): Promise<boolean> {
  const loaded = await loadCashfreeScript();
  if (!loaded || !window.Cashfree) {
    params.onError?.('Unable to load Cashfree Checkout. Check your internet connection.');
    return false;
  }

  const mode =
    (process.env.NEXT_PUBLIC_CASHFREE_ENV || 'sandbox').trim().toLowerCase() === 'production'
      ? 'production'
      : 'sandbox';

  const cashfree = window.Cashfree({ mode });
  const result = await cashfree.checkout({
    paymentSessionId: params.paymentSessionId,
    redirectTarget: params.redirectTarget || '_self',
  });

  if (result?.error?.message) {
    params.onError?.(result.error.message);
    return false;
  }
  return true;
}
