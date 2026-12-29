'use client';

import React, { Suspense, useEffect, useRef, useState } from 'react';
import Link from 'next/link';
import { useRouter, useSearchParams } from 'next/navigation';
import { AuthShell } from '@/components/AuthShell';
import { CustomerShell } from '@/components/CustomerShell';
import { showDevOtpPopup } from '@/components/DevOtpPopup';
import { Icon } from '@/components/Icon';
import { LanguageSwitcher } from '@/components/LanguageSwitcher';
import { PasswordStrengthMeter } from '@/components/PasswordStrengthMeter';
import { SetDevicePinCard } from '@/components/SetDevicePinCard';
import { useI18n } from '@/lib/i18n';
import { isValidStaffName, normalizeStaffName } from '@/lib/name';
import { evaluatePassword } from '@/lib/password-validation';
import {
  extractTenDigits,
  formatDisplayPhone,
  formatTenDigits,
  isValidIndianTenDigits,
  normalizeIndianPhone,
} from '@/lib/phone';
import { isValidTruckCodeFormat, isValidTruckName, normalizeTruckCode, normalizeTruckName } from '@/lib/truck-validation';
import type { UserRole } from '@/lib/types';

function isUserRole(val: string | null): val is UserRole {
  return (
    val === 'customer' ||
    val === 'owner' ||
    val === 'cashier' ||
    val === 'cook' ||
    val === 'all_in_one'
  );
}

type AuthTab = 'signin' | 'signup';
type OtpStep = 'phone' | 'otp' | 'details';
type ResetStep = 'closed' | 'phone' | 'otp' | 'password';

function AuthFlowContent() {
  const router = useRouter();
  const searchParams = useSearchParams();
  const { t, locale } = useI18n();

  const rawRole = searchParams.get('role');
  const role: UserRole = isUserRole(rawRole) ? rawRole : 'customer';
  const initialMode = searchParams.get('mode') === 'signup' ? 'signup' : 'signin';
  const rawNext = searchParams.get('next');
  const safeNext =
    rawNext && rawNext.startsWith('/') && !rawNext.startsWith('//') ? rawNext : null;

  const [tab, setTab] = useState<AuthTab>(initialMode);
  const [infoBanner, setInfoBanner] = useState<string | null>(null);
  const [pinSetupDest, setPinSetupDest] = useState<string | null>(null);

  // Sign-in state
  const [signInDigits, setSignInDigits] = useState('');
  const [signInPassword, setSignInPassword] = useState('');
  const [showSignInPw, setShowSignInPw] = useState(false);
  const [rememberMe, setRememberMe] = useState(false);
  const [signingIn, setSigningIn] = useState(false);
  const [signInError, setSignInError] = useState<string | null>(null);

  // Forgot password sub-flow
  const [resetStep, setResetStep] = useState<ResetStep>('closed');
  const [resetDigits, setResetDigits] = useState('');
  const [resetOtp, setResetOtp] = useState<string[]>(Array(6).fill(''));
  const [resetSeconds, setResetSeconds] = useState(0);
  const [resetPw, setResetPw] = useState('');
  const [resetConfirmPw, setResetConfirmPw] = useState('');
  const [showResetPw, setShowResetPw] = useState(false);
  const [resetBusy, setResetBusy] = useState(false);
  const [resetError, setResetError] = useState<string | null>(null);

  // Create account flow
  const [signupStep, setSignupStep] = useState<OtpStep>('phone');
  const [signupDigits, setSignupDigits] = useState('');
  const [signupOtp, setSignupOtp] = useState<string[]>(Array(6).fill(''));
  const [signupSeconds, setSignupSeconds] = useState(0);
  const [signupName, setSignupName] = useState('');
  const [signupPw, setSignupPw] = useState('');
  const [signupConfirmPw, setSignupConfirmPw] = useState('');
  const [showSignupPw, setShowSignupPw] = useState(false);
  const [signupTruckName, setSignupTruckName] = useState('');
  const [signupTruckCode, setSignupTruckCode] = useState('');
  const [signupBusy, setSignupBusy] = useState(false);
  const [signupError, setSignupError] = useState<string | null>(null);

  const otpRefs = useRef<Array<HTMLInputElement | null>>([]);
  const resetOtpRefs = useRef<Array<HTMLInputElement | null>>([]);

  useEffect(() => {
    if (signupSeconds <= 0) return;
    const timer = window.setInterval(() => {
      setSignupSeconds((prev) => (prev <= 1 ? 0 : prev - 1));
    }, 1000);
    return () => window.clearInterval(timer);
  }, [signupSeconds]);

  useEffect(() => {
    if (resetSeconds <= 0) return;
    const timer = window.setInterval(() => {
      setResetSeconds((prev) => (prev <= 1 ? 0 : prev - 1));
    }, 1000);
    return () => window.clearInterval(timer);
  }, [resetSeconds]);

  const Wrapper = role === 'customer' ? CustomerShell : AuthShell;

  const formatTimer = (secs: number) => `0:${secs.toString().padStart(2, '0')}`;

  // Shared 6-box OTP handlers
  const handleOtpChange = (
    idx: number,
    val: string,
    arr: string[],
    setArr: React.Dispatch<React.SetStateAction<string[]>>,
    refs: React.MutableRefObject<Array<HTMLInputElement | null>>
  ) => {
    const cleaned = val.replace(/\D/g, '');
    if (cleaned.length > 1) {
      const next = Array(6).fill('');
      for (let i = 0; i < 6; i++) next[i] = cleaned[i] ?? arr[i] ?? '';
      setArr(next);
      refs.current[Math.min(cleaned.length, 5)]?.focus();
      return;
    }
    const next = [...arr];
    next[idx] = cleaned;
    setArr(next);
    if (cleaned && idx < 5) refs.current[idx + 1]?.focus();
  };

  const handleOtpKeyDown = (
    idx: number,
    e: React.KeyboardEvent<HTMLInputElement>,
    arr: string[],
    setArr: React.Dispatch<React.SetStateAction<string[]>>,
    refs: React.MutableRefObject<Array<HTMLInputElement | null>>
  ) => {
    if (e.key === 'Backspace') {
      if (arr[idx]) {
        const next = [...arr];
        next[idx] = '';
        setArr(next);
      } else if (idx > 0) {
        const next = [...arr];
        next[idx - 1] = '';
        setArr(next);
        refs.current[idx - 1]?.focus();
      }
    } else if (e.key === 'ArrowLeft' && idx > 0) {
      refs.current[idx - 1]?.focus();
    } else if (e.key === 'ArrowRight' && idx < 5) {
      refs.current[idx + 1]?.focus();
    }
  };

  // Sign-in submit
  const handleSignInSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!isValidIndianTenDigits(signInDigits) || !signInPassword || signingIn) return;
    setSigningIn(true);
    setSignInError(null);
    setInfoBanner(null);

    try {
      const res = await fetch('/api/auth/login', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          phone: normalizeIndianPhone(signInDigits),
          password: signInPassword,
          role,
          rememberMe: role === 'customer' ? rememberMe : false,
        }),
      });

      const data = (await res.json().catch(() => null)) as {
        ok?: boolean;
        needsPinSetup?: boolean;
        redirectTo?: string;
        error?: string;
      } | null;

      if (!res.ok || !data?.ok) {
        setSignInError(data?.error || 'Phone number or password is incorrect');
        setSigningIn(false);
        return;
      }

      const dest =
        role === 'customer' && safeNext ? safeNext : data.redirectTo || '/';

      try {
        window.sessionStorage.removeItem('bandigo_staff_idle_locked');
        window.sessionStorage.setItem('bandigo_staff_last_activity', String(Date.now()));
      } catch {
        // Ignore storage errors
      }

      if (data.needsPinSetup && role !== 'customer') {
        setPinSetupDest(dest);
        setSigningIn(false);
        return;
      }

      router.replace(dest);
    } catch {
      setSignInError('Network error. Please try again.');
      setSigningIn(false);
    }
  };

  // Forgot password handlers
  const handleSendResetOtp = async (e?: React.FormEvent) => {
    if (e) e.preventDefault();
    if (!isValidIndianTenDigits(resetDigits) || resetBusy) return;
    setResetBusy(true);
    setResetError(null);

    try {
      const res = await fetch('/api/auth/send-otp', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          phone: normalizeIndianPhone(resetDigits),
          purpose: 'reset',
        }),
      });
      const data = (await res.json().catch(() => null)) as {
        error?: string;
        cooldownSeconds?: number;
        retryAfterSeconds?: number;
        devOtp?: string;
      } | null;

      if (!res.ok) {
        setResetError(data?.error || 'Could not send reset code.');
        if (typeof data?.retryAfterSeconds === 'number') {
          setResetSeconds(Math.min(data.retryAfterSeconds, 60));
        }
        setResetBusy(false);
        return;
      }

      if (data?.devOtp) {
        showDevOtpPopup(data.devOtp, normalizeIndianPhone(resetDigits));
      }
      setResetOtp(Array(6).fill(''));
      setResetSeconds(data?.cooldownSeconds ?? 30);
      setResetStep('otp');
      window.setTimeout(() => resetOtpRefs.current[0]?.focus(), 50);
    } catch {
      setResetError('Network error. Please try again.');
    } finally {
      setResetBusy(false);
    }
  };

  const handleVerifyResetOtp = async () => {
    const code = resetOtp.join('');
    if (code.length < 6 || resetBusy) return;
    setResetBusy(true);
    setResetError(null);

    try {
      const res = await fetch('/api/auth/verify-otp', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          phone: normalizeIndianPhone(resetDigits),
          code,
          purpose: 'reset',
        }),
      });
      const data = (await res.json().catch(() => null)) as { error?: string } | null;
      if (!res.ok) {
        setResetError(data?.error || 'Incorrect verification code.');
        setResetBusy(false);
        return;
      }
      setResetStep('password');
    } catch {
      setResetError('Network error. Please try again.');
    } finally {
      setResetBusy(false);
    }
  };

  const handleResetPasswordSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    const pwEval = evaluatePassword(resetPw);
    if (!pwEval.valid || resetPw !== resetConfirmPw || resetBusy) return;
    setResetBusy(true);
    setResetError(null);

    try {
      const res = await fetch('/api/auth/reset-password', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ password: resetPw, confirmPassword: resetConfirmPw }),
      });
      const data = (await res.json().catch(() => null)) as { error?: string } | null;
      if (!res.ok) {
        setResetError(data?.error || 'Could not reset password.');
        setResetBusy(false);
        return;
      }
      setSignInDigits(resetDigits);
      setSignInPassword('');
      setResetStep('closed');
      setInfoBanner(t('auth.resetSuccess'));
    } catch {
      setResetError('Network error. Please try again.');
    } finally {
      setResetBusy(false);
    }
  };

  // Signup OTP & Registration handlers
  const handleSendSignupOtp = async (e?: React.FormEvent) => {
    if (e) e.preventDefault();
    if (!isValidIndianTenDigits(signupDigits) || signupBusy) return;
    setSignupBusy(true);
    setSignupError(null);
    setInfoBanner(null);

    try {
      const res = await fetch('/api/auth/send-otp', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          phone: normalizeIndianPhone(signupDigits),
          purpose: 'signup',
          role,
        }),
      });
      const data = (await res.json().catch(() => null)) as {
        code?: string;
        error?: string;
        cooldownSeconds?: number;
        retryAfterSeconds?: number;
        devOtp?: string;
      } | null;

      if (res.status === 409 || data?.code === 'account_exists') {
        setSignInDigits(signupDigits);
        setTab('signin');
        setInfoBanner(data?.error || 'This number already has an account. Sign in instead.');
        setSignupBusy(false);
        return;
      }

      if (!res.ok) {
        setSignupError(data?.error || 'Could not send code.');
        if (typeof data?.retryAfterSeconds === 'number') {
          setSignupSeconds(Math.min(data.retryAfterSeconds, 60));
        }
        setSignupBusy(false);
        return;
      }

      if (data?.devOtp) {
        showDevOtpPopup(data.devOtp, normalizeIndianPhone(signupDigits));
      }
      setSignupOtp(Array(6).fill(''));
      setSignupSeconds(data?.cooldownSeconds ?? 30);
      setSignupStep('otp');
      window.setTimeout(() => otpRefs.current[0]?.focus(), 50);
    } catch {
      setSignupError('Network error. Please try again.');
    } finally {
      setSignupBusy(false);
    }
  };

  const handleVerifySignupOtp = async () => {
    const code = signupOtp.join('');
    if (code.length < 6 || signupBusy) return;
    setSignupBusy(true);
    setSignupError(null);

    try {
      const res = await fetch('/api/auth/verify-otp', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          phone: normalizeIndianPhone(signupDigits),
          code,
          purpose: 'signup',
        }),
      });
      const data = (await res.json().catch(() => null)) as { error?: string } | null;
      if (!res.ok) {
        setSignupError(data?.error || 'Incorrect verification code.');
        setSignupBusy(false);
        return;
      }
      setSignupStep('details');
    } catch {
      setSignupError('Network error. Please try again.');
    } finally {
      setSignupBusy(false);
    }
  };

  const pwCheck = evaluatePassword(signupPw);
  const nameValid = isValidStaffName(signupName);
  const roleExtraValid =
    role === 'customer'
      ? true
      : role === 'owner' || role === 'all_in_one'
      ? isValidTruckName(signupTruckName)
      : isValidTruckCodeFormat(signupTruckCode);

  const canRegister =
    nameValid &&
    pwCheck.valid &&
    signupPw === signupConfirmPw &&
    roleExtraValid &&
    !signupBusy;

  const handleRegisterSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!canRegister) return;
    setSignupBusy(true);
    setSignupError(null);

    try {
      const res = await fetch('/api/auth/register', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          role,
          name: normalizeStaffName(signupName),
          password: signupPw,
          confirmPassword: signupConfirmPw,
          truckName:
            role === 'owner' || role === 'all_in_one'
              ? normalizeTruckName(signupTruckName)
              : undefined,
          truckCode:
            role === 'cashier' || role === 'cook'
              ? normalizeTruckCode(signupTruckCode)
              : undefined,
          rememberMe: role === 'customer' ? true : false,
          preferredLanguage: locale,
        }),
      });

      const data = (await res.json().catch(() => null)) as {
        ok?: boolean;
        needsPinSetup?: boolean;
        code?: string;
        redirectTo?: string;
        error?: string;
      } | null;

      if (res.status === 409 || data?.code === 'account_exists') {
        setSignInDigits(signupDigits);
        setTab('signin');
        setSignupStep('phone');
        setInfoBanner(data?.error || 'This number already has an account. Sign in instead.');
        setSignupBusy(false);
        return;
      }

      if (!res.ok || !data?.ok) {
        setSignupError(data?.error || 'Could not create your account.');
        setSignupBusy(false);
        return;
      }

      const dest =
        role === 'customer' && safeNext ? safeNext : data.redirectTo || '/';

      try {
        window.sessionStorage.removeItem('bandigo_staff_idle_locked');
        window.sessionStorage.setItem('bandigo_staff_last_activity', String(Date.now()));
      } catch {
        // Ignore
      }

      if (data.needsPinSetup && role !== 'customer') {
        setPinSetupDest(dest);
        setSignupBusy(false);
        return;
      }

      router.replace(dest);
    } catch {
      setSignupError('Network error. Please try again.');
      setSignupBusy(false);
    }
  };

  return (
    <Wrapper>
      <div className="flex flex-col flex-1 justify-between">
        <div>
          {/* Top Bar */}
          <header className="flex justify-between items-center w-full px-5 md:px-6 py-4 bg-white">
            <Link
              href="/login?choose=1"
              aria-label={t('common.back')}
              className="w-12 h-12 -ml-3 rounded-full flex items-center justify-center text-on-surface hover:bg-surface-container-low active:scale-95 transition focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-primary"
            >
              <Icon name="arrow_back" />
            </Link>

            <Link
              href="/login"
              className="inline-flex items-center gap-1.5 min-h-[36px] px-3 py-1 rounded-full bg-primary-tint text-primary font-label-lg text-caption hover:opacity-90"
            >
              <span>{t('auth.signingInAs', { role: t(`roles.${role}`) })}</span>
              <Icon name="edit" className="text-[14px]" />
            </Link>

            <LanguageSwitcher variant="light" />
          </header>

          <div className="px-5 md:px-6 pb-6 pt-1">
            {/* Tabs: Sign in | Create account */}
            {resetStep === 'closed' && (
              <div
                role="tablist"
                aria-label="Authentication mode"
                className="grid grid-cols-2 p-1 rounded-[12px] bg-surface-container-low border border-outline-variant mb-5"
              >
                <button
                  type="button"
                  role="tab"
                  aria-selected={tab === 'signin'}
                  onClick={() => {
                    setTab('signin');
                    setSignInError(null);
                  }}
                  className={`min-h-[44px] rounded-[10px] font-label-lg text-label transition ${
                    tab === 'signin'
                      ? 'bg-white text-primary shadow-sm'
                      : 'text-secondary hover:text-on-surface'
                  }`}
                >
                  {t('auth.signInTab')}
                </button>
                <button
                  type="button"
                  role="tab"
                  aria-selected={tab === 'signup'}
                  onClick={() => {
                    setTab('signup');
                    setInfoBanner(null);
                    setSignupError(null);
                  }}
                  className={`min-h-[44px] rounded-[10px] font-label-lg text-label transition ${
                    tab === 'signup'
                      ? 'bg-white text-primary shadow-sm'
                      : 'text-secondary hover:text-on-surface'
                  }`}
                >
                  {t('auth.createTab')}
                </button>
              </div>
            )}

            {infoBanner && (
              <div
                role="status"
                className="mb-4 px-3.5 py-2.5 rounded-[12px] bg-warm-hero border border-outline-variant text-on-surface font-label text-label flex items-start gap-2"
              >
                <Icon name="info" className="text-[18px] text-primary shrink-0 mt-0.5" />
                <span>{infoBanner}</span>
              </div>
            )}

            {/* PIN SETUP ON NEW STAFF DEVICE */}
            {pinSetupDest ? (
              <SetDevicePinCard
                onSuccess={() => {
                  try {
                    window.sessionStorage.removeItem('bandigo_staff_idle_locked');
                    window.sessionStorage.setItem(
                      'bandigo_staff_last_activity',
                      String(Date.now())
                    );
                  } catch {
                    // Ignore
                  }
                  router.replace(pinSetupDest);
                }}
              />
            ) : resetStep !== 'closed' ? (
              <div className="space-y-4">
                <div>
                  <h1 className="font-title text-title text-on-surface">
                    {t('auth.resetTitle')}
                  </h1>
                  <p className="font-body text-label text-secondary mt-1">
                    {t('auth.resetSubtitle')}
                  </p>
                </div>

                {resetStep === 'phone' && (
                  <form onSubmit={handleSendResetOtp} className="space-y-4">
                    <div>
                      <label className="block font-label-lg text-label-lg text-on-surface mb-2">
                        {t('auth.phoneLabel')}
                      </label>
                      <div className="h-14 w-full rounded-[12px] bg-surface-container-low border border-outline-variant focus-within:border-2 focus-within:border-primary flex items-center px-3.5">
                        <span className="font-body-lg text-body-lg font-semibold text-on-surface pr-3">
                          🇮🇳 +91
                        </span>
                        <div className="w-px h-6 bg-outline-variant shrink-0" />
                        <input
                          type="tel"
                          inputMode="numeric"
                          placeholder={t('auth.phonePlaceholder')}
                          value={formatTenDigits(resetDigits)}
                          maxLength={11}
                          onChange={(e) => setResetDigits(extractTenDigits(e.target.value))}
                          className="w-full h-full bg-transparent border-0 focus:outline-none px-3 font-body-lg text-body-lg tabular-nums"
                        />
                      </div>
                    </div>

                    {resetError && (
                      <p role="alert" className="text-error font-label text-label">
                        {resetError}
                      </p>
                    )}

                    <button
                      type="submit"
                      disabled={!isValidIndianTenDigits(resetDigits) || resetBusy}
                      className="w-full h-14 rounded-[16px] bg-primary hover:bg-primary-pressed disabled:bg-surface-container disabled:text-placeholder text-white font-label-lg text-body-lg transition"
                    >
                      {resetBusy ? t('auth.sendingCode') : t('auth.sendCode')}
                    </button>
                  </form>
                )}

                {resetStep === 'otp' && (
                  <div className="space-y-4">
                    <p className="font-body text-label text-secondary tabular-nums">
                      {t('auth.codeSentTo', {
                        phone: formatDisplayPhone(normalizeIndianPhone(resetDigits)),
                      })}
                    </p>
                    <div className="flex justify-between gap-2">
                      {resetOtp.map((d, i) => (
                        <input
                          key={i}
                          ref={(el) => {
                            resetOtpRefs.current[i] = el;
                          }}
                          type="text"
                          inputMode="numeric"
                          autoComplete={i === 0 ? 'one-time-code' : 'off'}
                          value={d}
                          maxLength={i === 0 ? 6 : 1}
                          onChange={(e) =>
                            handleOtpChange(i, e.target.value, resetOtp, setResetOtp, resetOtpRefs)
                          }
                          onKeyDown={(e) =>
                            handleOtpKeyDown(i, e, resetOtp, setResetOtp, resetOtpRefs)
                          }
                          className="w-[46px] h-[56px] rounded-[12px] bg-surface-container-low border border-outline-variant focus:bg-white focus:border-2 focus:border-primary focus:outline-none text-center font-title text-title tabular-nums"
                        />
                      ))}
                    </div>

                    {resetError && (
                      <p role="alert" className="text-error font-label text-label">
                        {resetError}
                      </p>
                    )}

                    <div className="min-h-[36px] flex items-center">
                      {resetSeconds > 0 ? (
                        <span className="font-caption text-caption text-secondary tabular-nums">
                          {t('auth.resendIn', { time: formatTimer(resetSeconds) })}
                        </span>
                      ) : (
                        <button
                          type="button"
                          onClick={() => void handleSendResetOtp()}
                          className="font-label-lg text-label text-primary hover:underline"
                        >
                          {t('auth.resend')}
                        </button>
                      )}
                    </div>

                    <button
                      type="button"
                      disabled={resetOtp.join('').length < 6 || resetBusy}
                      onClick={() => void handleVerifyResetOtp()}
                      className="w-full h-14 rounded-[16px] bg-primary hover:bg-primary-pressed disabled:bg-surface-container disabled:text-placeholder text-white font-label-lg text-body-lg transition"
                    >
                      {resetBusy ? t('auth.verifying') : t('auth.verifyBtn')}
                    </button>
                  </div>
                )}

                {resetStep === 'password' && (
                  <form onSubmit={handleResetPasswordSubmit} className="space-y-4">
                    <div>
                      <label className="block font-label-lg text-label-lg text-on-surface mb-2">
                        {t('auth.passwordLabel')}
                      </label>
                      <div className="h-14 w-full rounded-[12px] bg-surface-container-low border border-outline-variant focus-within:border-2 focus-within:border-primary flex items-center px-3.5">
                        <input
                          type={showResetPw ? 'text' : 'password'}
                          value={resetPw}
                          onChange={(e) => setResetPw(e.target.value)}
                          placeholder={t('auth.passwordPlaceholder')}
                          className="w-full h-full bg-transparent border-0 focus:outline-none font-body text-body"
                        />
                        <button
                          type="button"
                          aria-label={
                            showResetPw ? t('auth.hidePassword') : t('auth.showPassword')
                          }
                          onClick={() => setShowResetPw((s) => !s)}
                          className="min-w-[40px] min-h-[40px] flex items-center justify-center text-secondary"
                        >
                          <Icon name={showResetPw ? 'visibility_off' : 'visibility'} />
                        </button>
                      </div>
                      <PasswordStrengthMeter password={resetPw} />
                    </div>

                    <div>
                      <label className="block font-label-lg text-label-lg text-on-surface mb-2">
                        {t('auth.confirmPasswordLabel')}
                      </label>
                      <input
                        type={showResetPw ? 'text' : 'password'}
                        value={resetConfirmPw}
                        onChange={(e) => setResetConfirmPw(e.target.value)}
                        placeholder={t('auth.confirmPasswordPlaceholder')}
                        className="w-full h-14 px-3.5 rounded-[12px] bg-surface-container-low border border-outline-variant focus:border-2 focus:border-primary focus:outline-none font-body text-body"
                      />
                      {resetConfirmPw && resetPw !== resetConfirmPw && (
                        <p className="mt-1 font-caption text-caption text-error">
                          {t('auth.mismatch')}
                        </p>
                      )}
                    </div>

                    {resetError && (
                      <p role="alert" className="text-error font-label text-label">
                        {resetError}
                      </p>
                    )}

                    <button
                      type="submit"
                      disabled={
                        !evaluatePassword(resetPw).valid ||
                        resetPw !== resetConfirmPw ||
                        resetBusy
                      }
                      className="w-full h-14 rounded-[16px] bg-primary hover:bg-primary-pressed disabled:bg-surface-container disabled:text-placeholder text-white font-label-lg text-body-lg transition"
                    >
                      {t('auth.saveNewPassword')}
                    </button>
                  </form>
                )}

                <button
                  type="button"
                  onClick={() => {
                    setResetStep('closed');
                    setResetError(null);
                  }}
                  className="w-full min-h-[44px] font-label-lg text-label text-secondary hover:text-on-surface"
                >
                  {t('auth.backToSignIn')}
                </button>
              </div>
            ) : tab === 'signin' ? (
              /* SIGN IN TAB */
              <form onSubmit={handleSignInSubmit} autoComplete="off" className="space-y-4">
                <div>
                  <label
                    htmlFor="signin-phone"
                    className="block font-label-lg text-label-lg text-on-surface mb-2"
                  >
                    {t('auth.phoneLabel')}
                  </label>
                  <div className="h-14 w-full rounded-[12px] bg-surface-container-low border border-outline-variant focus-within:border-2 focus-within:border-primary focus-within:ring-4 focus-within:ring-primary-tint flex items-center px-3.5 transition">
                    <span className="font-body-lg text-body-lg font-semibold text-on-surface pr-3 shrink-0">
                      🇮🇳 +91
                    </span>
                    <div className="w-px h-6 bg-outline-variant shrink-0" />
                    <input
                      id="signin-phone"
                      name="bandigo_login_phone"
                      type="tel"
                      inputMode="numeric"
                      autoComplete="off"
                      placeholder={t('auth.phonePlaceholder')}
                      value={formatTenDigits(signInDigits)}
                      maxLength={11}
                      onChange={(e) => {
                        setSignInDigits(extractTenDigits(e.target.value));
                        if (signInError) setSignInError(null);
                      }}
                      className="w-full h-full bg-transparent border-0 focus:outline-none px-3 font-body-lg text-body-lg text-on-surface placeholder:text-placeholder tabular-nums"
                    />
                  </div>
                </div>

                <div>
                  <label
                    htmlFor="signin-password"
                    className="block font-label-lg text-label-lg text-on-surface mb-2"
                  >
                    {t('auth.passwordLabel')}
                  </label>
                  <div className="h-14 w-full rounded-[12px] bg-surface-container-low border border-outline-variant focus-within:border-2 focus-within:border-primary focus-within:ring-4 focus-within:ring-primary-tint flex items-center px-3.5 transition">
                    <input
                      id="signin-password"
                      name="bandigo_login_secret"
                      type={showSignInPw ? 'text' : 'password'}
                      autoComplete="new-password"
                      placeholder={t('auth.passwordPlaceholder')}
                      value={signInPassword}
                      onChange={(e) => {
                        setSignInPassword(e.target.value);
                        if (signInError) setSignInError(null);
                      }}
                      className="w-full h-full bg-transparent border-0 focus:outline-none font-body text-body text-on-surface placeholder:text-placeholder"
                    />
                    <button
                      type="button"
                      aria-label={
                        showSignInPw ? t('auth.hidePassword') : t('auth.showPassword')
                      }
                      onClick={() => setShowSignInPw((s) => !s)}
                      className="min-w-[44px] min-h-[44px] -mr-2 rounded-full flex items-center justify-center text-secondary hover:bg-surface-container-highest"
                    >
                      <Icon name={showSignInPw ? 'visibility_off' : 'visibility'} />
                    </button>
                  </div>
                </div>

                <div className="flex items-center justify-between gap-2">
                  {role === 'customer' ? (
                    <label className="inline-flex items-center gap-2 min-h-[40px] cursor-pointer">
                      <input
                        type="checkbox"
                        checked={rememberMe}
                        onChange={(e) => setRememberMe(e.target.checked)}
                        className="w-5 h-5 rounded border-outline-variant text-primary focus:ring-primary"
                      />
                      <span className="font-label text-label text-on-surface">
                        {t('auth.rememberMe')}
                      </span>
                    </label>
                  ) : (
                    <span />
                  )}

                  <button
                    type="button"
                    onClick={() => {
                      setResetDigits(signInDigits);
                      setResetStep('phone');
                      setResetError(null);
                    }}
                    className="min-h-[40px] font-label-lg text-label text-primary hover:underline"
                  >
                    {t('auth.forgotPassword')}
                  </button>
                </div>

                {signInError && (
                  <div
                    role="alert"
                    className="px-3.5 py-2.5 rounded-[12px] bg-error-tint border border-error text-error font-label text-label flex items-start gap-2"
                  >
                    <Icon name="error" className="text-[18px] shrink-0 mt-0.5" />
                    <span>{signInError}</span>
                  </div>
                )}

                <button
                  type="submit"
                  disabled={
                    !isValidIndianTenDigits(signInDigits) || !signInPassword || signingIn
                  }
                  className="w-full h-14 rounded-[16px] bg-primary hover:bg-primary-pressed disabled:bg-surface-container disabled:text-placeholder text-white font-label-lg text-body-lg flex items-center justify-center gap-2 transition active:scale-[0.98]"
                >
                  {signingIn ? (
                    <>
                      <span className="w-5 h-5 border-2 border-white/30 border-t-white rounded-full animate-spin" />
                      <span>{t('auth.signingIn')}</span>
                    </>
                  ) : (
                    <span>{t('auth.signInBtn')}</span>
                  )}
                </button>
              </form>
            ) : (
              /* CREATE ACCOUNT TAB */
              <div className="space-y-4">
                {signupStep === 'phone' && (
                  <form onSubmit={handleSendSignupOtp} className="space-y-4">
                    <div>
                      <label
                        htmlFor="signup-phone"
                        className="block font-label-lg text-label-lg text-on-surface mb-2"
                      >
                        {t('auth.phoneLabel')}
                      </label>
                      <div className="h-14 w-full rounded-[12px] bg-surface-container-low border border-outline-variant focus-within:border-2 focus-within:border-primary focus-within:ring-4 focus-within:ring-primary-tint flex items-center px-3.5 transition">
                        <span className="font-body-lg text-body-lg font-semibold text-on-surface pr-3 shrink-0">
                          🇮🇳 +91
                        </span>
                        <div className="w-px h-6 bg-outline-variant shrink-0" />
                        <input
                          id="signup-phone"
                          type="tel"
                          inputMode="numeric"
                          autoComplete="tel-national"
                          placeholder={t('auth.phonePlaceholder')}
                          value={formatTenDigits(signupDigits)}
                          maxLength={11}
                          onChange={(e) => {
                            setSignupDigits(extractTenDigits(e.target.value));
                            if (signupError) setSignupError(null);
                          }}
                          className="w-full h-full bg-transparent border-0 focus:outline-none px-3 font-body-lg text-body-lg text-on-surface placeholder:text-placeholder tabular-nums"
                        />
                      </div>
                    </div>

                    {signupError && (
                      <div
                        role="alert"
                        className="px-3.5 py-2.5 rounded-[12px] bg-error-tint border border-error text-error font-label text-label flex items-start gap-2"
                      >
                        <Icon name="error" className="text-[18px] shrink-0 mt-0.5" />
                        <span>{signupError}</span>
                      </div>
                    )}

                    <button
                      type="submit"
                      disabled={!isValidIndianTenDigits(signupDigits) || signupBusy}
                      className="w-full h-14 rounded-[16px] bg-primary hover:bg-primary-pressed disabled:bg-surface-container disabled:text-placeholder text-white font-label-lg text-body-lg flex items-center justify-center gap-2 transition active:scale-[0.98]"
                    >
                      {signupBusy ? t('auth.sendingCode') : t('auth.sendCode')}
                    </button>
                  </form>
                )}

                {signupStep === 'otp' && (
                  <div className="space-y-4">
                    <div>
                      <h2 className="font-title text-title text-on-surface">
                        {t('auth.verifyCodeTitle')}
                      </h2>
                      <p className="font-body text-label text-secondary mt-1 flex items-center gap-2 flex-wrap tabular-nums">
                        <span>
                          {t('auth.codeSentTo', {
                            phone: formatDisplayPhone(normalizeIndianPhone(signupDigits)),
                          })}
                        </span>
                        <button
                          type="button"
                          onClick={() => setSignupStep('phone')}
                          className="font-label-lg text-primary hover:underline"
                        >
                          {t('common.change')}
                        </button>
                      </p>
                    </div>

                    <div className="flex justify-between gap-2">
                      {signupOtp.map((d, i) => (
                        <input
                          key={i}
                          ref={(el) => {
                            otpRefs.current[i] = el;
                          }}
                          type="text"
                          inputMode="numeric"
                          autoComplete={i === 0 ? 'one-time-code' : 'off'}
                          aria-label={`Verification code digit ${i + 1}`}
                          value={d}
                          maxLength={i === 0 ? 6 : 1}
                          onChange={(e) =>
                            handleOtpChange(i, e.target.value, signupOtp, setSignupOtp, otpRefs)
                          }
                          onKeyDown={(e) =>
                            handleOtpKeyDown(i, e, signupOtp, setSignupOtp, otpRefs)
                          }
                          className="w-[46px] h-[56px] rounded-[12px] bg-surface-container-low border border-outline-variant focus:bg-white focus:border-2 focus:border-primary focus:outline-none text-center font-title text-title tabular-nums"
                        />
                      ))}
                    </div>

                    {signupError && (
                      <div
                        role="alert"
                        className="px-3.5 py-2.5 rounded-[12px] bg-error-tint border border-error text-error font-label text-label flex items-start gap-2"
                      >
                        <Icon name="error" className="text-[18px] shrink-0 mt-0.5" />
                        <span>{signupError}</span>
                      </div>
                    )}

                    <div className="min-h-[40px] flex items-center">
                      {signupSeconds > 0 ? (
                        <span className="font-caption text-caption text-secondary tabular-nums">
                          {t('auth.resendIn', { time: formatTimer(signupSeconds) })}
                        </span>
                      ) : (
                        <button
                          type="button"
                          disabled={signupBusy}
                          onClick={() => void handleSendSignupOtp()}
                          className="font-label-lg text-label text-primary hover:underline"
                        >
                          {t('auth.resend')}
                        </button>
                      )}
                    </div>

                    <button
                      type="button"
                      disabled={signupOtp.join('').length < 6 || signupBusy}
                      onClick={() => void handleVerifySignupOtp()}
                      className="w-full h-14 rounded-[16px] bg-primary hover:bg-primary-pressed disabled:bg-surface-container disabled:text-placeholder text-white font-label-lg text-body-lg transition"
                    >
                      {signupBusy ? t('auth.verifying') : t('auth.verifyBtn')}
                    </button>
                  </div>
                )}

                {signupStep === 'details' && (
                  <form onSubmit={handleRegisterSubmit} className="space-y-4">
                    <div>
                      <label
                        htmlFor="signup-name"
                        className="block font-label-lg text-label-lg text-on-surface mb-1.5"
                      >
                        {t('auth.nameLabel')}
                      </label>
                      <input
                        id="signup-name"
                        type="text"
                        maxLength={40}
                        placeholder={t('auth.namePlaceholder')}
                        value={signupName}
                        onChange={(e) => setSignupName(e.target.value)}
                        className="w-full h-14 px-3.5 rounded-[12px] bg-surface-container-low border border-outline-variant focus:border-2 focus:border-primary focus:outline-none font-body text-body text-on-surface"
                      />
                      <p className="mt-1 font-caption text-caption text-secondary">
                        {t('auth.nameHelper')}
                      </p>
                    </div>

                    {(role === 'owner' || role === 'all_in_one') && (
                      <div>
                        <label
                          htmlFor="signup-truck-name"
                          className="block font-label-lg text-label-lg text-on-surface mb-1.5"
                        >
                          {t('auth.truckNameLabel')}
                        </label>
                        <input
                          id="signup-truck-name"
                          type="text"
                          maxLength={50}
                          placeholder={t('auth.truckNamePlaceholder')}
                          value={signupTruckName}
                          onChange={(e) => setSignupTruckName(e.target.value)}
                          className="w-full h-14 px-3.5 rounded-[12px] bg-surface-container-low border border-outline-variant focus:border-2 focus:border-primary focus:outline-none font-body text-body text-on-surface"
                        />
                      </div>
                    )}

                    {(role === 'cashier' || role === 'cook') && (
                      <div>
                        <label
                          htmlFor="signup-truck-code"
                          className="block font-label-lg text-label-lg text-on-surface mb-1.5"
                        >
                          {t('auth.truckCodeLabel')}
                        </label>
                        <input
                          id="signup-truck-code"
                          type="text"
                          maxLength={12}
                          placeholder={t('auth.truckCodePlaceholder')}
                          value={signupTruckCode}
                          onChange={(e) => setSignupTruckCode(e.target.value.toUpperCase())}
                          className="w-full h-14 px-3.5 rounded-[12px] bg-surface-container-low border border-outline-variant focus:border-2 focus:border-primary focus:outline-none font-body-lg text-body-lg text-on-surface uppercase tabular-nums"
                        />
                        <p className="mt-1 font-caption text-caption text-secondary">
                          {t('auth.truckCodeHelper')}
                        </p>
                      </div>
                    )}

                    <div>
                      <label
                        htmlFor="signup-password"
                        className="block font-label-lg text-label-lg text-on-surface mb-1.5"
                      >
                        {t('auth.passwordLabel')}
                      </label>
                      <div className="h-14 w-full rounded-[12px] bg-surface-container-low border border-outline-variant focus-within:border-2 focus-within:border-primary flex items-center px-3.5">
                        <input
                          id="signup-password"
                          type={showSignupPw ? 'text' : 'password'}
                          autoComplete="new-password"
                          placeholder={t('auth.passwordPlaceholder')}
                          value={signupPw}
                          onChange={(e) => setSignupPw(e.target.value)}
                          className="w-full h-full bg-transparent border-0 focus:outline-none font-body text-body"
                        />
                        <button
                          type="button"
                          aria-label={
                            showSignupPw ? t('auth.hidePassword') : t('auth.showPassword')
                          }
                          onClick={() => setShowSignupPw((s) => !s)}
                          className="min-w-[40px] min-h-[40px] flex items-center justify-center text-secondary"
                        >
                          <Icon name={showSignupPw ? 'visibility_off' : 'visibility'} />
                        </button>
                      </div>
                      <PasswordStrengthMeter password={signupPw} />
                    </div>

                    <div>
                      <label
                        htmlFor="signup-confirm-password"
                        className="block font-label-lg text-label-lg text-on-surface mb-1.5"
                      >
                        {t('auth.confirmPasswordLabel')}
                      </label>
                      <input
                        id="signup-confirm-password"
                        type={showSignupPw ? 'text' : 'password'}
                        autoComplete="new-password"
                        placeholder={t('auth.confirmPasswordPlaceholder')}
                        value={signupConfirmPw}
                        onChange={(e) => setSignupConfirmPw(e.target.value)}
                        className="w-full h-14 px-3.5 rounded-[12px] bg-surface-container-low border border-outline-variant focus:border-2 focus:border-primary focus:outline-none font-body text-body"
                      />
                      {signupConfirmPw && signupPw !== signupConfirmPw && (
                        <p className="mt-1 font-caption text-caption text-error">
                          {t('auth.mismatch')}
                        </p>
                      )}
                    </div>

                    {role === 'customer' && (
                      <label className="inline-flex items-center gap-2 min-h-[40px] cursor-pointer">
                        <input
                          type="checkbox"
                          checked={rememberMe}
                          onChange={(e) => setRememberMe(e.target.checked)}
                          className="w-5 h-5 rounded border-outline-variant text-primary focus:ring-primary"
                        />
                        <span className="font-label text-label text-on-surface">
                          {t('auth.rememberMe')}
                        </span>
                      </label>
                    )}

                    {signupError && (
                      <div
                        role="alert"
                        className="px-3.5 py-2.5 rounded-[12px] bg-error-tint border border-error text-error font-label text-label flex items-start gap-2"
                      >
                        <Icon name="error" className="text-[18px] shrink-0 mt-0.5" />
                        <span>{signupError}</span>
                      </div>
                    )}

                    <button
                      type="submit"
                      disabled={!canRegister}
                      className="w-full h-14 rounded-[16px] bg-primary hover:bg-primary-pressed disabled:bg-surface-container disabled:text-placeholder text-white font-label-lg text-body-lg flex items-center justify-center gap-2 transition active:scale-[0.98]"
                    >
                      {signupBusy ? t('auth.creatingAccount') : t('auth.createAccountBtn')}
                    </button>
                  </form>
                )}
              </div>
            )}
          </div>
        </div>
      </div>
    </Wrapper>
  );
}

export default function AuthPage() {
  return (
    <Suspense fallback={null}>
      <AuthFlowContent />
    </Suspense>
  );
}
