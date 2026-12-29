'use client';

import React, { useEffect, useState } from 'react';
import { AuthShell } from './AuthShell';
import { Icon } from './Icon';
import { LanguageSwitcher } from './LanguageSwitcher';
import { useI18n } from '@/lib/i18n';
import type { SharedTabletTile, StaffRole } from '@/lib/types';

export type TrustedStaffDeviceState =
  | {
      kind: 'staff';
      deviceId: string;
      staff: {
        userId: string;
        name: string;
        firstName: string;
        initials: string;
        role: StaffRole;
        truckId: string;
        hasPin: boolean;
        lockedRemainingSeconds: number;
        requiresPasswordAfterLock: boolean;
      };
    }
  | {
      kind: 'shared_tablet';
      deviceId: string;
      truckId: string;
      truckName: string;
      tiles: SharedTabletTile[];
    };

interface StaffPinUnlockProps {
  device: TrustedStaffDeviceState;
  mode: 'page' | 'overlay';
  onUnlocked: (result: {
    user: { id: string; name: string; role: StaffRole; truckId: string };
    redirectTo: string;
  }) => void;
  onUsePassword: (role: StaffRole) => void;
  onSwitchUser: () => void;
  onCancelOverlay?: () => void;
}

export function StaffPinUnlock({
  device,
  mode,
  onUnlocked,
  onUsePassword,
  onSwitchUser,
  onCancelOverlay,
}: StaffPinUnlockProps) {
  const { t } = useI18n();

  const [selectedTile, setSelectedTile] = useState<SharedTabletTile | null>(null);
  const [pin, setPin] = useState('');
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [shake, setShake] = useState(false);
  const [lockSeconds, setLockSeconds] = useState<number>(
    device.kind === 'staff' ? device.staff.lockedRemainingSeconds : 0
  );
  const [passwordRequired, setPasswordRequired] = useState<boolean>(
    device.kind === 'staff' ? device.staff.requiresPasswordAfterLock : false
  );

  useEffect(() => {
    if (device.kind === 'staff') {
      setLockSeconds(device.staff.lockedRemainingSeconds);
      setPasswordRequired(device.staff.requiresPasswordAfterLock);
    } else if (selectedTile) {
      const fresh = device.tiles.find((x) => x.userId === selectedTile.userId) ?? null;
      if (fresh) {
        const secs =
          fresh.lockedUntil && fresh.lockedUntil > Date.now()
            ? Math.max(1, Math.ceil((fresh.lockedUntil - Date.now()) / 1000))
            : 0;
        setLockSeconds(secs);
        setPasswordRequired(fresh.requiresPasswordAfterLock);
      }
    }
  }, [device, selectedTile]);

  useEffect(() => {
    if (lockSeconds <= 0) return;
    const timer = window.setInterval(() => {
      setLockSeconds((s) => (s <= 1 ? 0 : s - 1));
    }, 1000);
    return () => window.clearInterval(timer);
  }, [lockSeconds]);

  const activeSubject =
    device.kind === 'staff'
      ? {
          userId: device.staff.userId,
          name: device.staff.name,
          firstName: device.staff.firstName,
          initials: device.staff.initials,
          role: device.staff.role,
          hasPin: device.staff.hasPin,
        }
      : selectedTile
      ? {
          userId: selectedTile.userId,
          name: selectedTile.name,
          firstName: selectedTile.name.split(/\s+/)[0] || selectedTile.name,
          initials: selectedTile.initials,
          role: selectedTile.role,
          hasPin: selectedTile.hasPin,
        }
      : null;

  const isLocked = lockSeconds > 0;
  const keypadDisabled =
    busy ||
    isLocked ||
    passwordRequired ||
    !activeSubject ||
    !activeSubject.hasPin;

  const triggerError = (msg: string) => {
    setError(msg);
    setShake(true);
    window.setTimeout(() => setShake(false), 450);
  };

  const submitPin = async (code: string) => {
    if (!activeSubject || busy) return;
    setBusy(true);
    setError(null);
    try {
      const res = await fetch('/api/auth/pin-login', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          pin: code,
          ...(device.kind === 'shared_tablet' ? { targetUserId: activeSubject.userId } : {}),
        }),
      });
      const data = await res.json();
      if (!res.ok) {
        if (typeof data.remainingSeconds === 'number' && data.remainingSeconds > 0) {
          setLockSeconds(data.remainingSeconds);
        }
        if (data.code === 'password_required' || data.code === 'locked') {
          setPasswordRequired(Boolean(data.code === 'password_required'));
        }
        triggerError(data.error || t('pin.incorrectError'));
        window.setTimeout(() => setPin(''), 250);
        return;
      }
      setPin('');
      onUnlocked({
        user: data.user,
        redirectTo: data.redirectTo,
      });
    } catch {
      triggerError(t('errors.network'));
      window.setTimeout(() => setPin(''), 250);
    } finally {
      setBusy(false);
    }
  };

  const handleDigit = (digit: string) => {
    if (keypadDisabled || pin.length >= 4) return;
    setError(null);
    const next = pin + digit;
    setPin(next);
    if (next.length === 4) {
      void submitPin(next);
    }
  };

  const handleBackspace = () => {
    if (busy) return;
    setError(null);
    setPin((p) => p.slice(0, -1));
  };

  const formatTimer = (secs: number) =>
    `${Math.floor(secs / 60)}:${(secs % 60).toString().padStart(2, '0')}`;

  const keys = ['1', '2', '3', '4', '5', '6', '7', '8', '9'];

  const cardBody = (
    <div className="p-6 space-y-5 flex-1 flex flex-col justify-between bg-white">
      <div className="flex items-center justify-between gap-2">
        <div className="flex items-center gap-2 min-w-0">
          <img
            src="/images/logo.png"
            alt="BandiGo Logo"
            className="w-8 h-8 rounded-[9px] object-cover shrink-0"
          />
          <span className="font-heading text-heading font-bold text-primary truncate">
            {t('common.brand')}
          </span>
        </div>

        <div className="flex items-center gap-1.5">
          {mode === 'page' && <LanguageSwitcher variant="light" />}
          {mode === 'overlay' && onCancelOverlay && (
            <button
              type="button"
              onClick={onCancelOverlay}
              aria-label={t('common.cancel')}
              className="w-9 h-9 rounded-full hover:bg-surface-container-low flex items-center justify-center text-secondary"
            >
              <Icon name="close" />
            </button>
          )}
        </div>
      </div>

      {/* Shared Tablet: Staff Tile Picker (name + initials only, NO phone numbers) */}
      {device.kind === 'shared_tablet' && !activeSubject ? (
        <div className="space-y-4 flex-1 flex flex-col justify-center">
          <div className="text-center space-y-1">
            <span className="inline-flex items-center gap-1.5 px-3 py-1 rounded-full bg-primary-tint text-primary font-caption text-caption font-semibold">
              <Icon name="tablet_mac" className="text-[15px]" />
              <span>{t('pin.sharedTabletBadge')}</span>
            </span>
            <h1 className="font-display-sm text-display-sm text-on-surface pt-1">
              {device.truckName}
            </h1>
            <p className="font-body text-label text-secondary">
              {t('pin.selectStaffTile')}
            </p>
          </div>

          <div className="grid grid-cols-2 gap-3 max-h-[320px] overflow-y-auto p-0.5">
            {device.tiles.map((tile) => (
              <button
                key={tile.userId}
                type="button"
                onClick={() => {
                  setSelectedTile(tile);
                  setPin('');
                  setError(null);
                  const secs =
                    tile.lockedUntil && tile.lockedUntil > Date.now()
                      ? Math.max(1, Math.ceil((tile.lockedUntil - Date.now()) / 1000))
                      : 0;
                  setLockSeconds(secs);
                  setPasswordRequired(tile.requiresPasswordAfterLock);
                }}
                className="min-h-[84px] p-3.5 rounded-[16px] border border-outline-variant bg-warm-hero hover:border-primary hover:bg-primary-tint/40 flex flex-col items-center justify-center gap-1.5 text-center transition focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-primary"
              >
                <span className="w-10 h-10 rounded-full bg-primary text-white font-heading text-body font-bold flex items-center justify-center">
                  {tile.initials}
                </span>
                <span className="font-label-lg text-label text-on-surface line-clamp-1">
                  {tile.name}
                </span>
                <span className="font-caption text-[11px] text-secondary">
                  {t(`roles.${tile.role}`)}
                </span>
              </button>
            ))}
          </div>

          <div className="pt-2 flex flex-col gap-2">
            <button
              type="button"
              onClick={onSwitchUser}
              className="w-full min-h-[44px] rounded-[12px] text-secondary hover:text-on-surface font-label text-label"
            >
              {t('pin.switchUser')}
            </button>
          </div>
        </div>
      ) : activeSubject ? (
        <div className="space-y-4 text-center flex-1 flex flex-col justify-center">
          {device.kind === 'shared_tablet' && (
            <button
              type="button"
              onClick={() => {
                setSelectedTile(null);
                setPin('');
                setError(null);
              }}
              className="inline-flex items-center gap-1 mx-auto px-3 py-1 rounded-full bg-surface-container-low hover:bg-surface-container font-caption text-caption font-semibold text-on-surface"
            >
              <Icon name="arrow_back" className="text-[15px]" />
              <span>{t('pin.changeStaffTile')}</span>
            </button>
          )}

          <div className="space-y-1.5">
            <div className="w-14 h-14 rounded-full bg-primary text-white font-heading text-heading font-bold flex items-center justify-center mx-auto shadow-sm">
              {activeSubject.initials}
            </div>
            <h1 className="font-title text-title text-on-surface">
              {t('pin.welcomeBack', { name: activeSubject.firstName })}
            </h1>
            <p className="font-caption text-caption text-secondary">
              {t(`roles.${activeSubject.role}`)} · {t('pin.enterPrompt')}
            </p>
          </div>

          {/* 4-dot indicator */}
          <div
            className={`flex items-center justify-center gap-4 py-1 ${
              shake ? 'animate-[shake_0.4s_ease-in-out]' : ''
            }`}
            aria-live="polite"
          >
            {[0, 1, 2, 3].map((idx) => {
              const filled = idx < pin.length;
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

          {isLocked ? (
            <div className="rounded-[12px] bg-error-tint border border-error/25 px-3.5 py-2.5 font-label text-label text-error tabular-nums">
              {t('pin.lockedCountdown', { time: formatTimer(lockSeconds) })}
            </div>
          ) : passwordRequired ? (
            <div className="rounded-[12px] bg-error-tint border border-error/25 px-3.5 py-2.5 font-label text-label text-error">
              {t('pin.passwordRequiredNotice')}
            </div>
          ) : !activeSubject.hasPin ? (
            <div className="rounded-[12px] bg-warm-hero border border-outline-variant px-3.5 py-2.5 font-label text-label text-secondary">
              {t('pin.noPinSetupNotice')}
            </div>
          ) : (
            error && (
              <p role="alert" className="font-label text-label text-error">
                {error}
              </p>
            )
          )}

          {/* 3x4 72px Keypad */}
          <div className="grid grid-cols-3 gap-3 max-w-[260px] mx-auto">
            {keys.map((k) => (
              <button
                key={k}
                type="button"
                disabled={keypadDisabled}
                onClick={() => handleDigit(k)}
                className="w-[72px] h-[72px] mx-auto rounded-full bg-surface-container-low hover:bg-surface-container active:bg-primary-tint active:text-primary text-on-surface font-heading text-title font-bold flex items-center justify-center transition focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-primary disabled:opacity-40"
              >
                {k}
              </button>
            ))}

            <button
              type="button"
              disabled
              aria-label="Fingerprint unavailable"
              className="w-[72px] h-[72px] mx-auto rounded-full bg-transparent text-placeholder/50 flex items-center justify-center cursor-not-allowed"
            >
              <Icon name="fingerprint" className="text-[26px]" />
            </button>

            <button
              type="button"
              disabled={keypadDisabled}
              onClick={() => handleDigit('0')}
              className="w-[72px] h-[72px] mx-auto rounded-full bg-surface-container-low hover:bg-surface-container active:bg-primary-tint active:text-primary text-on-surface font-heading text-title font-bold flex items-center justify-center transition focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-primary disabled:opacity-40"
            >
              0
            </button>

            <button
              type="button"
              disabled={keypadDisabled}
              onClick={handleBackspace}
              aria-label="Backspace"
              className="w-[72px] h-[72px] mx-auto rounded-full bg-transparent hover:bg-surface-container-low text-on-surface flex items-center justify-center transition focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-primary disabled:opacity-40"
            >
              <Icon name="backspace" className="text-[22px]" />
            </button>
          </div>

          <div className="pt-2 space-y-2">
            <button
              type="button"
              onClick={() => onUsePassword(activeSubject.role)}
              className="w-full min-h-[48px] px-4 rounded-[14px] border-[1.5px] border-outline-variant hover:border-primary text-on-surface font-label-lg text-label transition"
            >
              {t('pin.usePasswordInstead')}
            </button>
            <button
              type="button"
              onClick={onSwitchUser}
              className="w-full min-h-[44px] text-secondary hover:text-error font-label text-label"
            >
              {t('pin.switchUser')}
            </button>
          </div>
        </div>
      ) : null}
    </div>
  );

  if (mode === 'overlay') {
    return (
      <div
        role="dialog"
        aria-modal="true"
        className="fixed inset-0 z-50 bg-black/55 backdrop-blur-sm flex items-center justify-center p-4 overflow-y-auto"
      >
        <div className="w-full max-w-[390px] rounded-[16px] overflow-hidden shadow-ambient border border-outline-variant bg-white">
          {cardBody}
        </div>
      </div>
    );
  }

  return <AuthShell>{cardBody}</AuthShell>;
}
