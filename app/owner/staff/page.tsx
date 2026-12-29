'use client';

import React, { useCallback, useEffect, useState } from 'react';
import Link from 'next/link';
import { showDevOtpPopup } from '@/components/DevOtpPopup';
import { Icon } from '@/components/Icon';
import { LanguageSwitcher } from '@/components/LanguageSwitcher';
import { ReverifyModal } from '@/components/ReverifyModal';
import { StaffIdleGuard } from '@/components/StaffIdleGuard';
import { StaffNavTabs } from '@/components/StaffNavTabs';
import { useI18n } from '@/lib/i18n';
import { isStaffRole } from '@/lib/roles';
import { isValidStaffName, normalizeStaffName } from '@/lib/name';
import {
  extractTenDigits,
  formatDisplayPhone,
  formatTenDigits,
  isValidIndianTenDigits,
  normalizeIndianPhone,
} from '@/lib/phone';
import type { JoinRequestItem, StaffListItem, StaffRole, TrustedDeviceListItem } from '@/lib/types';

export default function OwnerStaffPage() {
  const { t } = useI18n();

  const [loading, setLoading] = useState(true);
  const [truckName, setTruckName] = useState('');
  const [truckCode, setTruckCode] = useState('');
  const [staffList, setStaffList] = useState<StaffListItem[]>([]);
  const [joinRequests, setJoinRequests] = useState<JoinRequestItem[]>([]);
  const [loadError, setLoadError] = useState<string | null>(null);

  // Pre-add staff form
  const [nameInput, setNameInput] = useState('');
  const [phoneDigits, setPhoneDigits] = useState('');
  const [roleInput, setRoleInput] = useState<'cashier' | 'cook' | 'all_in_one'>('cashier');
  const [savingAdd, setSavingAdd] = useState(false);
  const [addError, setAddError] = useState<string | null>(null);
  const [addSuccess, setAddSuccess] = useState<string | null>(null);

  // Row edit state
  const [editingId, setEditingId] = useState<string | null>(null);
  const [editName, setEditName] = useState('');
  const [editRole, setEditRole] = useState<'cashier' | 'cook' | 'all_in_one'>('cashier');
  const [busyRowId, setBusyRowId] = useState<string | null>(null);
  const [rowError, setRowError] = useState<string | null>(null);

  // Trusted Devices & Shared Truck Tablet
  const [devices, setDevices] = useState<TrustedDeviceListItem[]>([]);
  const [currentDeviceId, setCurrentDeviceId] = useState<string | null>(null);
  const [deviceBusy, setDeviceBusy] = useState(false);
  const [deviceError, setDeviceError] = useState<string | null>(null);

  // Sensitive owner actions requiring password/OTP re-verification
  const [showReverify, setShowReverify] = useState(false);
  const [pendingSensitive, setPendingSensitive] = useState<
    | { type: 'delete_staff'; member: StaffListItem }
    | { type: 'revoke_device'; deviceId: string }
    | { type: 'disable_shared' }
    | { type: 'change_phone' }
    | null
  >(null);

  // Owner phone change
  const [showPhoneForm, setShowPhoneForm] = useState(false);
  const [newPhoneDigits, setNewPhoneDigits] = useState('');
  const [phoneOtp, setPhoneOtp] = useState('');
  const [phoneOtpSent, setPhoneOtpSent] = useState(false);
  const [phoneBusy, setPhoneBusy] = useState(false);
  const [phoneError, setPhoneError] = useState<string | null>(null);
  const [phoneSuccess, setPhoneSuccess] = useState<string | null>(null);

  const loadDevices = useCallback(async () => {
    try {
      const res = await fetch('/api/staff/devices', { cache: 'no-store' });
      const data = await res.json();
      if (res.ok && Array.isArray(data.devices)) {
        setDevices(data.devices as TrustedDeviceListItem[]);
        setCurrentDeviceId(data.currentDeviceId || null);
      }
    } catch {
      // Ignore device load errors
    }
  }, []);

  const loadStaff = useCallback(async () => {
    try {
      const res = await fetch('/api/staff', { cache: 'no-store' });
      const data = (await res.json()) as {
        staff?: StaffListItem[];
        joinRequests?: JoinRequestItem[];
        truckName?: string;
        truckCode?: string;
        error?: string;
      };
      if (!res.ok) {
        setLoadError(data.error || 'Unable to load staff list.');
      } else {
        setStaffList(data.staff || []);
        setJoinRequests(data.joinRequests || []);
        if (data.truckName) setTruckName(data.truckName);
        if (data.truckCode) setTruckCode(data.truckCode);
        setLoadError(null);
      }
    } catch {
      setLoadError('Network error while loading staff.');
    } finally {
      setLoading(false);
    }
  }, []);

  useEffect(() => {
    void loadStaff();
    void loadDevices();
  }, [loadStaff, loadDevices]);

  const currentDevice = devices.find((d) => d.id === currentDeviceId) ?? null;
  const isCurrentSharedTablet = currentDevice?.kind === 'shared_tablet';

  const runDeleteStaff = async (member: StaffListItem) => {
    setBusyRowId(member.id);
    setRowError(null);
    try {
      const res = await fetch(`/api/staff/${member.id}`, { method: 'DELETE' });
      const data = await res.json();
      if (res.status === 403 && data.code === 'reverify_required') {
        setPendingSensitive({ type: 'delete_staff', member });
        setShowReverify(true);
        return;
      }
      if (!res.ok) {
        setRowError(data.error || 'Unable to delete staff member.');
        return;
      }
      setStaffList((prev) => prev.filter((item) => item.id !== member.id));
      await loadDevices();
    } catch {
      setRowError(t('errors.network'));
    } finally {
      setBusyRowId(null);
    }
  };

  const runRevokeDevice = async (deviceId: string) => {
    setDeviceBusy(true);
    setDeviceError(null);
    try {
      const res = await fetch(`/api/staff/devices/${deviceId}`, { method: 'DELETE' });
      const data = await res.json();
      if (res.status === 403 && data.code === 'reverify_required') {
        setPendingSensitive({ type: 'revoke_device', deviceId });
        setShowReverify(true);
        return;
      }
      if (!res.ok) {
        setDeviceError(data.error || 'Unable to revoke device.');
        return;
      }
      await loadDevices();
    } catch {
      setDeviceError(t('errors.network'));
    } finally {
      setDeviceBusy(false);
    }
  };

  const runToggleSharedTablet = async (nextMode: 'shared_tablet' | 'staff') => {
    setDeviceBusy(true);
    setDeviceError(null);
    try {
      const res = await fetch('/api/staff/devices', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ mode: nextMode }),
      });
      const data = await res.json();
      if (res.status === 403 && data.code === 'reverify_required') {
        setPendingSensitive({ type: 'disable_shared' });
        setShowReverify(true);
        return;
      }
      if (!res.ok) {
        setDeviceError(data.error || 'Could not update shared tablet setting.');
        return;
      }
      await loadDevices();
    } catch {
      setDeviceError(t('errors.network'));
    } finally {
      setDeviceBusy(false);
    }
  };

  const handleSendOwnerPhoneOtp = async () => {
    if (!isValidIndianTenDigits(newPhoneDigits) || phoneBusy) return;
    setPhoneBusy(true);
    setPhoneError(null);
    try {
      const res = await fetch('/api/auth/send-otp', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          phone: normalizeIndianPhone(newPhoneDigits),
          purpose: 'phone_change',
        }),
      });
      const data = await res.json();
      if (!res.ok) {
        setPhoneError(data.error || 'Could not send OTP.');
        return;
      }
      if (data?.devOtp) {
        showDevOtpPopup(String(data.devOtp), normalizeIndianPhone(newPhoneDigits));
      }
      setPhoneOtpSent(true);
    } catch {
      setPhoneError(t('errors.network'));
    } finally {
      setPhoneBusy(false);
    }
  };

  const handleUpdateOwnerPhone = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!isValidIndianTenDigits(newPhoneDigits) || phoneOtp.length !== 6 || phoneBusy) return;
    setPhoneBusy(true);
    setPhoneError(null);
    try {
      const res = await fetch('/api/auth/change-phone', {
        method: 'PATCH',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          newPhone: normalizeIndianPhone(newPhoneDigits),
          code: phoneOtp,
        }),
      });
      const data = await res.json();
      if (res.status === 403 && data.code === 'reverify_required') {
        setPendingSensitive({ type: 'change_phone' });
        setShowReverify(true);
        return;
      }
      if (!res.ok) {
        setPhoneError(data.error || 'Could not update phone number.');
        return;
      }
      setShowPhoneForm(false);
      setNewPhoneDigits('');
      setPhoneOtp('');
      setPhoneOtpSent(false);
      setPhoneSuccess(t('customerDash.phoneUpdated'));
      await loadStaff();
    } catch {
      setPhoneError(t('errors.network'));
    } finally {
      setPhoneBusy(false);
    }
  };

  const trimmedOptionalName = nameInput.trim();
  const isNameValid = trimmedOptionalName.length === 0 || isValidStaffName(trimmedOptionalName);
  const isPhoneValid = phoneDigits.length === 10 && isValidIndianTenDigits(phoneDigits);
  const canSubmitAdd = isPhoneValid && isNameValid && !savingAdd;

  const handleAddStaff = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!canSubmitAdd) return;

    setSavingAdd(true);
    setAddError(null);
    setAddSuccess(null);

    try {
      const res = await fetch('/api/staff', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          name: trimmedOptionalName ? normalizeStaffName(trimmedOptionalName) : '',
          phone: normalizeIndianPhone(phoneDigits),
          role: roleInput,
        }),
      });

      const data = (await res.json()) as {
        ok?: boolean;
        staff?: StaffListItem;
        error?: string;
      };

      if (!res.ok || !data.staff) {
        setAddError(data.error || 'Unable to add staff member.');
        setSavingAdd(false);
        return;
      }

      setStaffList((prev) => [...prev, data.staff!]);
      setNameInput('');
      setPhoneDigits('');
      setRoleInput('cashier');
      setAddSuccess(t('staffAdmin.addedSuccess'));
    } catch {
      setAddError('Network error. Please try again.');
    } finally {
      setSavingAdd(false);
    }
  };

  const handleJoinDecision = async (reqItem: JoinRequestItem, action: 'approve' | 'reject') => {
    if (busyRowId) return;
    setBusyRowId(reqItem.id);
    setRowError(null);

    try {
      const res = await fetch(`/api/join-requests/${reqItem.id}`, {
        method: 'PATCH',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ action }),
      });

      const data = (await res.json()) as { ok?: boolean; error?: string };
      if (!res.ok || !data.ok) {
        setRowError(data.error || 'Could not process request.');
      } else {
        await loadStaff();
      }
    } catch {
      setRowError('Network error while updating join request.');
    } finally {
      setBusyRowId(null);
    }
  };

  const handleToggleStatus = async (member: StaffListItem) => {
    if (member.isSelf || busyRowId) return;
    setBusyRowId(member.id);
    setRowError(null);

    const nextStatus = member.status === 'active' ? 'disabled' : 'active';

    try {
      const res = await fetch(`/api/staff/${member.id}`, {
        method: 'PATCH',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ status: nextStatus }),
      });

      const data = (await res.json()) as { staff?: StaffListItem; error?: string };
      if (!res.ok || !data.staff) {
        setRowError(data.error || 'Could not update status.');
      } else {
        setStaffList((prev) => prev.map((item) => (item.id === member.id ? data.staff! : item)));
      }
    } catch {
      setRowError('Network error while updating staff.');
    } finally {
      setBusyRowId(null);
    }
  };

  const startEdit = (member: StaffListItem) => {
    setEditingId(member.id);
    setEditName(member.name);
    setEditRole(
      member.role === 'cook' || member.role === 'all_in_one' ? member.role : 'cashier'
    );
    setRowError(null);
  };

  const handleSaveEdit = async (member: StaffListItem) => {
    if (busyRowId) return;
    const trimmed = editName.trim();
    if (trimmed.length > 0 && !isValidStaffName(trimmed)) {
      setRowError('Enter 2 to 40 characters using letters, spaces, and dots only.');
      return;
    }

    setBusyRowId(member.id);
    setRowError(null);

    try {
      const payload: Record<string, unknown> = {
        name: trimmed ? normalizeStaffName(trimmed) : '',
      };
      if (!member.isSelf) {
        payload.role = editRole;
      }

      const res = await fetch(`/api/staff/${member.id}`, {
        method: 'PATCH',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify(payload),
      });

      const data = (await res.json()) as { staff?: StaffListItem; error?: string };
      if (!res.ok || !data.staff) {
        setRowError(data.error || 'Failed to save changes.');
      } else {
        setStaffList((prev) => prev.map((item) => (item.id === member.id ? data.staff! : item)));
        setEditingId(null);
      }
    } catch {
      setRowError('Network error while saving changes.');
    } finally {
      setBusyRowId(null);
    }
  };

  const selfRole: StaffRole = (() => {
    const self = staffList.find((m) => m.isSelf);
    return isStaffRole(self?.role) ? self!.role : 'owner';
  })();

  return (
    <StaffIdleGuard role={selfRole} lockMode="block">
      <div className="min-h-[100dvh] bg-surface-container-low md:bg-warm-hero">
      {selfRole === 'all_in_one' && <StaffNavTabs role={selfRole} active="staff" />}
      <div className="max-w-[720px] mx-auto px-5 md:px-8 py-6 space-y-6">
        {/* Top Bar */}
        <header className="flex items-center justify-between gap-3">
          <div className="flex items-center gap-2 min-w-0">
            <Link
              href="/owner"
              aria-label={t('staffAdmin.backToOwner')}
              className="w-12 h-12 -ml-2 rounded-full bg-white border border-outline-variant flex items-center justify-center text-on-surface hover:bg-surface-container-low active:scale-95 transition shrink-0"
            >
              <Icon name="arrow_back" />
            </Link>
            <div className="min-w-0">
              <h1 className="font-display-sm text-display-sm text-on-surface truncate">
                {t('staffAdmin.title')}
              </h1>
              <p className="font-caption text-caption text-secondary">
                {t('staffAdmin.subtitle', { truckName: truckName || 'your truck' })}
                {truckCode ? ` (${truckCode})` : ''}
              </p>
            </div>
          </div>

          <LanguageSwitcher variant="light" />
        </header>

        {/* Pending Join Requests */}
        <section className="bg-white rounded-[16px] shadow-ambient border border-outline-variant p-6">
          <div className="flex items-center justify-between mb-4">
            <div className="flex items-center gap-2">
              <Icon name="person_check" className="text-[22px] text-primary" />
              <h2 className="font-heading text-heading text-on-surface">
                {t('staffAdmin.pendingTitle')}
              </h2>
            </div>
            <span className="px-2.5 py-1 rounded-full bg-primary-tint text-primary font-caption text-caption font-semibold tabular-nums">
              {joinRequests.length}
            </span>
          </div>

          {joinRequests.length === 0 ? (
            <p className="font-body text-label text-secondary">
              {t('staffAdmin.pendingEmpty')}
            </p>
          ) : (
            <ul className="divide-y divide-outline-variant">
              {joinRequests.map((req) => (
                <li
                  key={req.id}
                  className="py-3.5 first:pt-0 last:pb-0 flex flex-col sm:flex-row sm:items-center justify-between gap-3"
                >
                  <div>
                    <p className="font-body-lg text-body-lg font-semibold text-on-surface">
                      {req.userName || req.userPhone}
                    </p>
                    <p className="font-caption text-caption text-secondary tabular-nums">
                      {formatDisplayPhone(req.userPhone)} · {t(`roles.${req.role}`)}
                    </p>
                  </div>

                  <div className="flex items-center gap-2">
                    <button
                      type="button"
                      disabled={busyRowId === req.id}
                      onClick={() => void handleJoinDecision(req, 'approve')}
                      className="h-11 px-4 rounded-[12px] bg-primary hover:bg-primary-pressed text-white font-label-lg text-label transition disabled:opacity-50"
                    >
                      {t('staffAdmin.approve')}
                    </button>
                    <button
                      type="button"
                      disabled={busyRowId === req.id}
                      onClick={() => void handleJoinDecision(req, 'reject')}
                      className="h-11 px-4 rounded-[12px] bg-white border border-outline-variant hover:bg-error-tint text-error font-label-lg text-label transition disabled:opacity-50"
                    >
                      {t('staffAdmin.reject')}
                    </button>
                  </div>
                </li>
              ))}
            </ul>
          )}
        </section>

        {/* Pre-Add Staff Card */}
        <section className="bg-white rounded-[16px] shadow-ambient border border-outline-variant p-6">
          <div className="flex items-center gap-2.5 mb-5">
            <div className="w-10 h-10 rounded-[12px] bg-primary-tint text-primary flex items-center justify-center">
              <Icon name="person_add" className="text-[22px]" />
            </div>
            <h2 className="font-heading text-heading text-on-surface">
              {t('staffAdmin.addTitle')}
            </h2>
          </div>

          <form onSubmit={handleAddStaff} className="space-y-4">
            <div>
              <label
                htmlFor="add-staff-name"
                className="block font-label-lg text-label-lg text-on-surface mb-2"
              >
                {t('staffAdmin.nameLabel')}
              </label>
              <input
                id="add-staff-name"
                type="text"
                maxLength={40}
                placeholder={t('staffAdmin.namePlaceholder')}
                value={nameInput}
                onChange={(e) => {
                  setNameInput(e.target.value);
                  if (addError) setAddError(null);
                  if (addSuccess) setAddSuccess(null);
                }}
                className="w-full h-14 px-4 rounded-[12px] bg-surface-container-low border border-outline-variant focus:border-2 focus:border-primary focus:outline-none font-body text-body text-on-surface placeholder:text-placeholder"
              />
            </div>

            <div>
              <label
                htmlFor="add-staff-phone"
                className="block font-label-lg text-label-lg text-on-surface mb-2"
              >
                {t('staffAdmin.phoneLabel')}
              </label>
              <div className="h-14 w-full rounded-[12px] bg-surface-container-low border border-outline-variant focus-within:border-2 focus-within:border-primary flex items-center px-3.5">
                <span className="font-body-lg text-body-lg font-semibold text-on-surface pr-3">
                  🇮🇳 +91
                </span>
                <div className="w-px h-6 bg-outline-variant shrink-0" />
                <input
                  id="add-staff-phone"
                  type="tel"
                  inputMode="numeric"
                  placeholder={t('auth.phonePlaceholder')}
                  value={formatTenDigits(phoneDigits)}
                  maxLength={11}
                  onChange={(e) => {
                    setPhoneDigits(extractTenDigits(e.target.value));
                    if (addError) setAddError(null);
                    if (addSuccess) setAddSuccess(null);
                  }}
                  className="w-full h-full bg-transparent border-0 focus:outline-none px-3 font-body-lg text-body-lg text-on-surface placeholder:text-placeholder tabular-nums"
                />
              </div>
            </div>

            <div>
              <span className="block font-label-lg text-label-lg text-on-surface mb-2">
                {t('staffAdmin.roleLabel')}
              </span>
              <div className="grid grid-cols-1 sm:grid-cols-3 gap-3">
                {(['cashier', 'cook', 'all_in_one'] as const).map((r) => {
                  const selected = roleInput === r;
                  const iconName =
                    r === 'cashier'
                      ? 'point_of_sale'
                      : r === 'cook'
                      ? 'restaurant'
                      : 'dashboard_customize';
                  return (
                    <button
                      key={r}
                      type="button"
                      onClick={() => setRoleInput(r)}
                      className={`h-14 px-3 rounded-[12px] flex items-center justify-center gap-2 font-label-lg text-label transition ${
                        selected
                          ? 'bg-primary-tint border-2 border-primary text-primary'
                          : 'bg-surface-container-low border border-outline-variant text-on-surface'
                      }`}
                    >
                      <Icon name={iconName} className="text-[20px]" />
                      <span>{t(`roles.${r}`)}</span>
                    </button>
                  );
                })}
              </div>
            </div>

            {addError && (
              <div
                role="alert"
                className="px-3.5 py-2.5 rounded-[12px] bg-error-tint border border-error text-error font-label text-label"
              >
                {addError}
              </div>
            )}

            {addSuccess && (
              <div
                role="status"
                className="px-3.5 py-2.5 rounded-[12px] bg-[#ECFDF5] border border-success text-[#065F46] font-label text-label"
              >
                {addSuccess}
              </div>
            )}

            <button
              type="submit"
              disabled={!canSubmitAdd}
              className="w-full h-14 rounded-[16px] bg-primary hover:bg-primary-pressed disabled:bg-surface-container disabled:text-placeholder text-white font-label-lg text-body-lg transition"
            >
              {savingAdd ? t('common.saving') : t('staffAdmin.save')}
            </button>
          </form>
        </section>

        {/* Current Team Card */}
        <section className="bg-white rounded-[16px] shadow-ambient border border-outline-variant p-6">
          <div className="flex items-center justify-between mb-4">
            <h2 className="font-heading text-heading text-on-surface">
              {t('staffAdmin.listTitle')}
            </h2>
            <span className="px-2.5 py-1 rounded-full bg-surface-container-low text-secondary font-caption text-caption font-semibold tabular-nums">
              {staffList.length}
            </span>
          </div>

          {rowError && (
            <div
              role="alert"
              className="mb-4 px-3.5 py-2.5 rounded-[12px] bg-error-tint border border-error text-error font-label text-label"
            >
              {rowError}
            </div>
          )}

          {loading ? (
            <div className="py-10 flex justify-center">
              <span className="w-7 h-7 border-2 border-primary/25 border-t-primary rounded-full animate-spin" />
            </div>
          ) : loadError ? (
            <p className="font-body text-label text-error py-4">{loadError}</p>
          ) : staffList.length === 0 ? (
            <p className="font-body text-body text-secondary py-6 text-center">
              {t('staffAdmin.empty')}
            </p>
          ) : (
            <ul className="divide-y divide-outline-variant">
              {staffList.map((member) => {
                const isEditing = editingId === member.id;
                const isBusy = busyRowId === member.id;
                const isActive = member.status === 'active';

                return (
                  <li key={member.id} className="py-4 first:pt-1 last:pb-1">
                    <div className="flex items-start justify-between gap-3">
                      <div className="flex items-center gap-3.5 min-w-0">
                        <div className="w-11 h-11 rounded-full bg-primary-tint text-primary font-heading text-label-lg font-bold flex items-center justify-center shrink-0">
                          {member.initials}
                        </div>
                        <div className="min-w-0">
                          <div className="flex items-center gap-2 flex-wrap">
                            {member.name ? (
                              <span className="font-body-lg text-body-lg font-semibold text-on-surface truncate">
                                {member.name}
                              </span>
                            ) : (
                              <span className="font-body text-label italic text-secondary">
                                {t('staffAdmin.pendingName')}
                              </span>
                            )}

                            {member.isSelf && (
                              <span className="px-2 py-0.5 rounded-full bg-primary-tint text-primary font-caption text-caption font-semibold">
                                {t('staffAdmin.youBadge')}
                              </span>
                            )}

                            <span className="px-2.5 py-0.5 rounded-full bg-surface-container-low text-on-surface font-caption text-caption font-medium">
                              {t(`roles.${member.role}`)}
                            </span>
                          </div>

                          <p className="font-caption text-caption text-secondary tabular-nums mt-0.5">
                            {formatDisplayPhone(member.phone)} ·{' '}
                            {isActive ? t('staffAdmin.active') : t('staffAdmin.disabled')}
                          </p>
                        </div>
                      </div>

                      <div className="flex items-center gap-2 shrink-0">
                        <button
                          type="button"
                          onClick={() => (isEditing ? setEditingId(null) : startEdit(member))}
                          aria-label={`${t('staffAdmin.edit')} ${member.name || member.phone}`}
                          className="min-w-[44px] min-h-[44px] px-2.5 rounded-[12px] text-secondary hover:bg-surface-container-low flex items-center justify-center transition"
                        >
                          <Icon name={isEditing ? 'close' : 'edit'} className="text-[18px]" />
                        </button>

                        {!member.isSelf && (
                          <button
                            type="button"
                            disabled={isBusy}
                            onClick={() => void runDeleteStaff(member)}
                            aria-label={`${t('staffAdmin.deleteStaff')} ${member.name || member.phone}`}
                            className="min-w-[44px] min-h-[44px] px-2.5 rounded-[12px] text-secondary hover:text-error hover:bg-error-tint flex items-center justify-center transition disabled:opacity-50"
                          >
                            <Icon name="delete" className="text-[18px]" />
                          </button>
                        )}

                        <button
                          type="button"
                          role="switch"
                          aria-checked={isActive}
                          aria-label={`Toggle status for ${member.name || member.phone}`}
                          disabled={member.isSelf || isBusy}
                          onClick={() => void handleToggleStatus(member)}
                          className={`relative inline-flex h-8 w-14 shrink-0 rounded-full border-2 border-transparent transition-colors duration-200 ${
                            member.isSelf
                              ? 'opacity-50 cursor-not-allowed bg-primary'
                              : isActive
                              ? 'cursor-pointer bg-primary'
                              : 'cursor-pointer bg-surface-container-highest'
                          }`}
                        >
                          <span
                            className={`pointer-events-none inline-block h-7 w-7 transform rounded-full bg-white shadow-sm transition duration-200 ${
                              isActive ? 'translate-x-6' : 'translate-x-0'
                            }`}
                          />
                        </button>
                      </div>
                    </div>

                    {isEditing && (
                      <div className="mt-3 pt-3 border-t border-outline-variant/60 flex flex-col sm:flex-row gap-3">
                        <input
                          type="text"
                          maxLength={40}
                          value={editName}
                          onChange={(e) => setEditName(e.target.value)}
                          placeholder={t('auth.namePlaceholder')}
                          className="flex-1 h-12 px-3.5 rounded-[12px] bg-surface-container-low border border-outline-variant focus:border-2 focus:border-primary focus:outline-none font-body text-label"
                        />

                        {!member.isSelf && (
                          <select
                            value={editRole}
                            onChange={(e) =>
                              setEditRole(
                                e.target.value === 'cook' || e.target.value === 'all_in_one'
                                  ? e.target.value
                                  : 'cashier'
                              )
                            }
                            className="h-12 px-3.5 rounded-[12px] bg-surface-container-low border border-outline-variant font-label-lg text-label"
                          >
                            <option value="cashier">{t('roles.cashier')}</option>
                            <option value="cook">{t('roles.cook')}</option>
                            <option value="all_in_one">{t('roles.all_in_one')}</option>
                          </select>
                        )}

                        <button
                          type="button"
                          disabled={isBusy}
                          onClick={() => void handleSaveEdit(member)}
                          className="h-12 px-5 rounded-[12px] bg-primary hover:bg-primary-pressed text-white font-label-lg text-label transition disabled:opacity-50"
                        >
                          {t('staffAdmin.done')}
                        </button>
                      </div>
                    )}
                  </li>
                );
              })}
            </ul>
          )}
        </section>

        {/* Trusted Devices & Shared Truck Tablet */}
        <section className="bg-white rounded-[16px] shadow-ambient border border-outline-variant p-6 space-y-4">
          <div className="flex items-start justify-between gap-3 flex-wrap">
            <div>
              <h2 className="font-heading text-heading text-on-surface">
                {t('devices.title')}
              </h2>
              <p className="font-caption text-caption text-secondary mt-0.5">
                {t('devices.subtitle')}
              </p>
            </div>

            <button
              type="button"
              disabled={deviceBusy}
              onClick={() =>
                void runToggleSharedTablet(isCurrentSharedTablet ? 'staff' : 'shared_tablet')
              }
              className={`min-h-[44px] px-4 rounded-[12px] font-label text-label font-semibold flex items-center gap-2 transition disabled:opacity-50 ${
                isCurrentSharedTablet
                  ? 'bg-primary-tint border border-primary text-primary'
                  : 'bg-warm-hero border border-outline-variant hover:border-primary text-on-surface'
              }`}
            >
              <Icon name="tablet_mac" className="text-[18px]" />
              <span>
                {isCurrentSharedTablet
                  ? t('devices.sharedEnabledBtn')
                  : t('devices.markSharedBtn')}
              </span>
            </button>
          </div>

          {deviceError && (
            <div className="px-3.5 py-2.5 rounded-[12px] bg-error-tint border border-error text-error font-label text-label">
              {deviceError}
            </div>
          )}

          {devices.length === 0 ? (
            <p className="font-body text-label text-secondary">{t('devices.empty')}</p>
          ) : (
            <ul className="divide-y divide-outline-variant">
              {devices.map((dev) => (
                <li
                  key={dev.id}
                  className="py-3 first:pt-1 last:pb-1 flex items-center justify-between gap-3"
                >
                  <div className="min-w-0">
                    <div className="flex items-center gap-2 flex-wrap">
                      <span className="font-body-lg text-body-lg font-semibold text-on-surface">
                        {dev.label}
                      </span>
                      {dev.isCurrentDevice && (
                        <span className="px-2 py-0.5 rounded-full bg-primary-tint text-primary font-caption text-[11px] font-semibold">
                          {t('devices.currentBadge')}
                        </span>
                      )}
                      {dev.kind === 'shared_tablet' && (
                        <span className="px-2 py-0.5 rounded-full bg-amber-50 text-amber-800 border border-amber-200 font-caption text-[11px] font-semibold">
                          {t('pin.sharedTabletBadge')}
                        </span>
                      )}
                    </div>
                    <p className="font-caption text-caption text-secondary mt-0.5">
                      {dev.userName || t(`roles.${dev.role}`)} · {t(`roles.${dev.role}`)}
                    </p>
                  </div>

                  <button
                    type="button"
                    disabled={deviceBusy}
                    onClick={() => void runRevokeDevice(dev.id)}
                    className="min-h-[40px] px-3.5 rounded-[10px] border border-outline-variant hover:bg-error-tint hover:text-error hover:border-error/40 font-caption text-caption font-semibold shrink-0 transition"
                  >
                    {t('devices.revokeBtn')}
                  </button>
                </li>
              ))}
            </ul>
          )}
        </section>

        {/* Owner Phone Number Change (Password Re-verification Required) */}
        <section className="bg-white rounded-[16px] shadow-ambient border border-outline-variant p-6 space-y-3">
          <div className="flex items-center justify-between gap-3 flex-wrap">
            <div>
              <h2 className="font-heading text-heading text-on-surface">
                {t('devices.ownerSecurityTitle')}
              </h2>
              <p className="font-caption text-caption text-secondary">
                {t('devices.ownerSecuritySubtitle')}
              </p>
            </div>
            {!showPhoneForm && (
              <button
                type="button"
                onClick={() => {
                  setPhoneError(null);
                  setPhoneSuccess(null);
                  setPendingSensitive({ type: 'change_phone' });
                  setShowReverify(true);
                }}
                className="min-h-[44px] px-4 rounded-[12px] border border-outline-variant hover:border-primary font-label text-label font-semibold text-on-surface transition"
              >
                {t('customerDash.changePhoneBtn')}
              </button>
            )}
          </div>

          {phoneSuccess && (
            <p className="font-caption text-caption text-emerald-700">{phoneSuccess}</p>
          )}

          {showPhoneForm && (
            <form onSubmit={handleUpdateOwnerPhone} className="space-y-3 pt-2 border-t border-outline-variant">
              <div className="h-12 w-full rounded-[10px] bg-surface-container-low border border-outline-variant flex items-center px-3">
                <span className="font-label text-label font-semibold pr-2">+91</span>
                <input
                  type="tel"
                  inputMode="numeric"
                  value={formatTenDigits(newPhoneDigits)}
                  maxLength={11}
                  onChange={(e) => setNewPhoneDigits(extractTenDigits(e.target.value))}
                  placeholder={t('auth.phonePlaceholder')}
                  className="w-full h-full bg-transparent focus:outline-none font-label text-label tabular-nums"
                />
                <button
                  type="button"
                  disabled={!isValidIndianTenDigits(newPhoneDigits) || phoneBusy}
                  onClick={() => void handleSendOwnerPhoneOtp()}
                  className="font-caption text-caption font-semibold text-primary shrink-0 disabled:text-placeholder"
                >
                  {t('auth.sendCode')}
                </button>
              </div>

              {phoneOtpSent && (
                <div className="flex items-center gap-2">
                  <input
                    type="text"
                    inputMode="numeric"
                    maxLength={6}
                    value={phoneOtp}
                    onChange={(e) => setPhoneOtp(e.target.value.replace(/\D/g, '').slice(0, 6))}
                    placeholder="OTP"
                    className="flex-1 h-12 px-3 rounded-[10px] bg-surface-container-low border border-outline-variant font-label text-label tabular-nums"
                  />
                  <button
                    type="submit"
                    disabled={phoneOtp.length !== 6 || phoneBusy}
                    className="h-12 px-4 rounded-[10px] bg-primary text-white font-label text-label font-semibold disabled:opacity-50"
                  >
                    {t('common.save')}
                  </button>
                </div>
              )}

              {phoneError && (
                <p className="font-caption text-caption text-error">{phoneError}</p>
              )}
            </form>
          )}
        </section>
      </div>
    </div>

    <ReverifyModal
      open={showReverify}
      onClose={() => {
        setShowReverify(false);
        setPendingSensitive(null);
      }}
      onVerified={() => {
        const next = pendingSensitive;
        setShowReverify(false);
        setPendingSensitive(null);
        if (next?.type === 'delete_staff') {
          void runDeleteStaff(next.member);
        } else if (next?.type === 'revoke_device') {
          void runRevokeDevice(next.deviceId);
        } else if (next?.type === 'disable_shared') {
          void runToggleSharedTablet('staff');
        } else if (next?.type === 'change_phone') {
          setShowPhoneForm(true);
        }
      }}
    />
    </StaffIdleGuard>
  );
}
