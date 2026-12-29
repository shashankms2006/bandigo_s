'use client';

import React, { useCallback, useEffect, useRef, useState } from 'react';
import { usePathname, useRouter } from 'next/navigation';
import { Icon } from './Icon';
import { StaffPinUnlock, type TrustedStaffDeviceState } from './StaffPinUnlock';
import { useI18n } from '@/lib/i18n';
import type { StaffRole } from '@/lib/types';

const ACTIVITY_KEY = 'bandigo_staff_last_activity';
const LOCK_FLAG_KEY = 'bandigo_staff_idle_locked';

function getIdleTimeoutMs(role: StaffRole): number {
  if (role === 'cook') {
    const secs = Number.parseInt(
      process.env.NEXT_PUBLIC_KITCHEN_IDLE_SECONDS || '900',
      10
    );
    return (Number.isFinite(secs) && secs > 5 ? secs : 900) * 1000;
  }
  const secs = Number.parseInt(
    process.env.NEXT_PUBLIC_STAFF_IDLE_SECONDS || '300',
    10
  );
  return (Number.isFinite(secs) && secs > 5 ? secs : 300) * 1000;
}

interface StaffIdleGuardProps {
  role: StaffRole;
  lockMode: 'block' | 'readonly';
  children:
    | React.ReactNode
    | ((ctx: {
        isReadOnlyLocked: boolean;
        guardAction: (fn: () => void | Promise<void>) => void;
        triggerLockNow: () => void;
      }) => React.ReactNode);
  onUserSwitched?: (user: {
    id: string;
    name: string;
    role: StaffRole;
    truckId: string;
  }) => void;
}

export function StaffIdleGuard({
  role,
  lockMode,
  children,
  onUserSwitched,
}: StaffIdleGuardProps) {
  const router = useRouter();
  const pathname = usePathname();
  const { t } = useI18n();

  const [isLocked, setIsLocked] = useState(false);
  const [showPinModal, setShowPinModal] = useState(false);
  const [deviceState, setDeviceState] = useState<TrustedStaffDeviceState | null>(null);
  const pendingActionRef = useRef<(() => void | Promise<void>) | null>(null);
  const lastWriteRef = useRef(0);

  const loadDeviceState = useCallback(async () => {
    try {
      const res = await fetch('/api/auth/device', { cache: 'no-store' });
      const data = await res.json();
      if (data.hasDevice && (data.kind === 'staff' || data.kind === 'shared_tablet')) {
        setDeviceState(data as TrustedStaffDeviceState);
        return data as TrustedStaffDeviceState;
      }
      return null;
    } catch {
      return null;
    }
  }, []);

  const activateLock = useCallback(async () => {
    try {
      window.sessionStorage.setItem(LOCK_FLAG_KEY, '1');
    } catch {
      // Ignore storage errors
    }
    const dev = await loadDeviceState();
    setIsLocked(true);
    if (lockMode === 'block') {
      if (!dev) {
        await fetch('/api/auth/logout', { method: 'POST' }).catch(() => {});
        router.replace(`/auth?role=${role}&mode=signin`);
        return;
      }
      setShowPinModal(true);
    }
  }, [loadDeviceState, lockMode, role, router]);

  // Normal route navigation updates activity if NOT currently locked (so navigation never triggers false lock)
  useEffect(() => {
    try {
      const alreadyLocked = window.sessionStorage.getItem(LOCK_FLAG_KEY) === '1';
      if (alreadyLocked) {
        void activateLock();
      } else {
        const now = Date.now();
        window.sessionStorage.setItem(ACTIVITY_KEY, String(now));
        lastWriteRef.current = now;
      }
    } catch {
      // Ignore
    }
  }, [pathname, activateLock]);

  // Activity listeners + idle poll timer
  useEffect(() => {
    const touchActivity = () => {
      if (isLocked) return;
      const now = Date.now();
      if (now - lastWriteRef.current < 2000) return;
      lastWriteRef.current = now;
      try {
        window.sessionStorage.setItem(ACTIVITY_KEY, String(now));
      } catch {
        // Ignore
      }
    };

    const events = ['mousemove', 'mousedown', 'keydown', 'touchstart', 'scroll', 'click'];
    events.forEach((ev) => window.addEventListener(ev, touchActivity, { passive: true }));

    const timeoutMs = getIdleTimeoutMs(role);
    const interval = window.setInterval(() => {
      if (isLocked) return;
      try {
        const raw = window.sessionStorage.getItem(ACTIVITY_KEY);
        const last = raw ? Number(raw) : lastWriteRef.current || Date.now();
        if (Date.now() - last >= timeoutMs) {
          void activateLock();
        }
      } catch {
        if (Date.now() - (lastWriteRef.current || Date.now()) >= timeoutMs) {
          void activateLock();
        }
      }
    }, 2000);

    return () => {
      events.forEach((ev) => window.removeEventListener(ev, touchActivity));
      window.clearInterval(interval);
    };
  }, [activateLock, isLocked, role]);

  const guardAction = useCallback(
    (fn: () => void | Promise<void>) => {
      if (!isLocked) {
        void fn();
        return;
      }
      pendingActionRef.current = fn;
      void loadDeviceState().then((dev) => {
        if (!dev) {
          router.replace(`/auth?role=${role}&mode=signin`);
          return;
        }
        setShowPinModal(true);
      });
    },
    [isLocked, loadDeviceState, role, router]
  );

  const handleUnlocked = async (result: {
    user: { id: string; name: string; role: StaffRole; truckId: string };
    redirectTo: string;
  }) => {
    try {
      const now = Date.now();
      window.sessionStorage.removeItem(LOCK_FLAG_KEY);
      window.sessionStorage.setItem(ACTIVITY_KEY, String(now));
      lastWriteRef.current = now;
    } catch {
      // Ignore
    }

    setIsLocked(false);
    setShowPinModal(false);
    onUserSwitched?.(result.user);

    const pending = pendingActionRef.current;
    pendingActionRef.current = null;

    if (result.user.role !== role && lockMode === 'block') {
      router.replace(result.redirectTo);
      return;
    }

    if (pending) {
      await pending();
    }
  };

  const handleUsePassword = async (targetRole: StaffRole) => {
    await fetch('/api/auth/logout', { method: 'POST' }).catch(() => {});
    router.replace(`/auth?role=${targetRole}&mode=signin`);
  };

  const handleSwitchUser = async () => {
    try {
      window.sessionStorage.removeItem(LOCK_FLAG_KEY);
    } catch {
      // Ignore
    }
    await fetch('/api/auth/device', { method: 'DELETE' }).catch(() => {});
    router.replace('/login');
  };

  return (
    <>
      {lockMode === 'readonly' && isLocked && (
        <div className="bg-amber-50 border-b border-amber-300 px-5 py-2.5 flex items-center justify-between gap-3 flex-wrap">
          <div className="flex items-center gap-2 text-amber-900 font-label text-label">
            <Icon name="lock" className="text-[18px] text-amber-700" />
            <span>{t('pin.kitchenReadOnlyBanner')}</span>
          </div>
          <button
            type="button"
            onClick={() => guardAction(() => {})}
            className="min-h-[36px] px-3.5 rounded-full bg-amber-900 text-white font-caption text-caption font-semibold hover:bg-amber-800 transition"
          >
            {t('pin.unlockControlsBtn')}
          </button>
        </div>
      )}

      {typeof children === 'function'
        ? children({
            isReadOnlyLocked: lockMode === 'readonly' && isLocked,
            guardAction,
            triggerLockNow: () => void activateLock(),
          })
        : children}

      {showPinModal && deviceState && (
        <StaffPinUnlock
          device={deviceState}
          mode="overlay"
          onUnlocked={(res) => void handleUnlocked(res)}
          onUsePassword={(r) => void handleUsePassword(r)}
          onSwitchUser={() => void handleSwitchUser()}
          onCancelOverlay={
            lockMode === 'readonly'
              ? () => {
                  pendingActionRef.current = null;
                  setShowPinModal(false);
                }
              : undefined
          }
        />
      )}
    </>
  );
}
