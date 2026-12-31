'use client';

import React, { useEffect, useState } from 'react';
import { Icon } from './Icon';
import { ReverifyModal } from './ReverifyModal';

interface OwnerUpiSettingsCardProps {
  initialUpiId: string | null;
  initialUpiPayeeName: string | null;
  initialUpiEnabled: boolean;
  onSaved?: (data: {
    upiId: string | null;
    upiPayeeName: string | null;
    upiEnabled: boolean;
  }) => void;
}

const UPI_REGEX = /^[a-zA-Z0-9.\-_]{2,256}@[a-zA-Z]{2,64}$/;

export function OwnerUpiSettingsCard({
  initialUpiId,
  initialUpiPayeeName,
  initialUpiEnabled,
  onSaved,
}: OwnerUpiSettingsCardProps) {
  const [isEditing, setIsEditing] = useState(false);
  const [upiId, setUpiId] = useState(initialUpiId || '');
  const [payeeName, setPayeeName] = useState(initialUpiPayeeName || '');
  const [upiEnabled, setUpiEnabled] = useState(initialUpiEnabled);
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [success, setSuccess] = useState<string | null>(null);
  const [showReverify, setShowReverify] = useState(false);
  const [reverifyPurpose, setReverifyPurpose] = useState<'unlock_edit' | 'save'>('unlock_edit');

  useEffect(() => {
    if (!isEditing) {
      setUpiId(initialUpiId || '');
      setPayeeName(initialUpiPayeeName || '');
      setUpiEnabled(Boolean(initialUpiEnabled));
    }
  }, [initialUpiId, initialUpiPayeeName, initialUpiEnabled, isEditing]);

  const handleCancelEdit = () => {
    setIsEditing(false);
    setUpiId(initialUpiId || '');
    setPayeeName(initialUpiPayeeName || '');
    setUpiEnabled(Boolean(initialUpiEnabled));
    setError(null);
  };

  const handleUnlockEditClick = () => {
    setError(null);
    setSuccess(null);
    setReverifyPurpose('unlock_edit');
    setShowReverify(true);
  };

  const submitUpiSettings = async () => {
    if (saving) return;
    setError(null);
    setSuccess(null);

    const trimmedId = upiId.trim();
    if (upiEnabled && !UPI_REGEX.test(trimmedId)) {
      setError('Enter a valid UPI ID (e.g. name@okaxis) before enabling UPI.');
      return;
    }
    if (trimmedId && !UPI_REGEX.test(trimmedId)) {
      setError('Enter a valid UPI ID (e.g. name@okaxis).');
      return;
    }

    setSaving(true);
    try {
      const res = await fetch('/api/owner/upi', {
        method: 'PATCH',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          upiId: trimmedId,
          upiPayeeName: payeeName.trim(),
          upiEnabled,
        }),
      });
      const data = await res.json().catch(() => ({}));
      if (res.status === 403 && data.code === 'reverify_required') {
        setReverifyPurpose('save');
        setShowReverify(true);
        return;
      }
      if (!res.ok) {
        setError(String(data.error || 'Could not update UPI settings.'));
        return;
      }
      setIsEditing(false);
      setSuccess('UPI payout settings saved.');
      onSaved?.({
        upiId: data.upiId ?? null,
        upiPayeeName: data.upiPayeeName ?? null,
        upiEnabled: Boolean(data.upiEnabled),
      });
    } catch {
      setError('Network error. Please try again.');
    } finally {
      setSaving(false);
    }
  };

  const handleSubmit = (e: React.FormEvent) => {
    e.preventDefault();
    void submitUpiSettings();
  };

  return (
    <>
      <section className="bg-white rounded-[16px] shadow-ambient border border-outline-variant p-6 space-y-4">
        <div className="flex items-start justify-between gap-3 flex-wrap">
          <div className="min-w-0">
            <div className="flex items-center gap-2">
              <Icon name="account_balance_wallet" className="text-[20px] text-primary" />
              <h2 className="font-heading text-heading text-on-surface">
                UPI Payout Settings
              </h2>
            </div>
            <p className="font-caption text-caption text-secondary mt-0.5">
              Accept verified UPI pre-payments from QR menu customers. Enter your password to edit.
            </p>
          </div>

          {!isEditing && (
            <button
              type="button"
              onClick={handleUnlockEditClick}
              className="min-h-[40px] px-4 rounded-[12px] border border-outline-variant bg-white hover:bg-surface-container-low text-on-surface font-label text-label font-semibold flex items-center gap-1.5 transition shrink-0"
            >
              <Icon name="edit" className="text-[17px] text-primary" />
              <span>Edit</span>
            </button>
          )}
        </div>

        {!isEditing ? (
          <div className="space-y-3">
            <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
              <div className="rounded-[12px] bg-surface-container-low border border-outline-variant px-3.5 py-3">
                <p className="font-caption text-[11px] uppercase text-secondary font-semibold">
                  UPI ID (VPA)
                </p>
                <p className="font-label-lg text-label text-on-surface mt-0.5 break-all">
                  {initialUpiId || 'Not configured'}
                </p>
              </div>

              <div className="rounded-[12px] bg-surface-container-low border border-outline-variant px-3.5 py-3">
                <p className="font-caption text-[11px] uppercase text-secondary font-semibold">
                  Payee Name
                </p>
                <p className="font-label-lg text-label text-on-surface mt-0.5 truncate">
                  {initialUpiPayeeName || 'Not set'}
                </p>
              </div>
            </div>

            <div className="flex items-center justify-between gap-2 flex-wrap">
              <span
                className={`inline-flex items-center gap-1.5 px-2.5 py-1 rounded-full font-caption text-caption font-semibold ${
                  initialUpiEnabled
                    ? 'bg-emerald-50 text-emerald-700 border border-emerald-200'
                    : 'bg-surface-container-low text-secondary border border-outline-variant'
                }`}
              >
                <span
                  className={`w-2 h-2 rounded-full ${
                    initialUpiEnabled ? 'bg-emerald-600' : 'bg-secondary'
                  }`}
                />
                {initialUpiEnabled ? 'Accepting UPI' : 'UPI Disabled'}
              </span>

              <span className="inline-flex items-center gap-1 font-caption text-[11px] text-secondary">
                <Icon name="lock" className="text-[14px]" />
                Password protected
              </span>
            </div>

            {success && (
              <div className="rounded-[10px] bg-emerald-50 border border-emerald-200 px-3 py-2 font-caption text-caption text-emerald-800">
                {success}
              </div>
            )}
          </div>
        ) : (
          <form onSubmit={handleSubmit} className="space-y-3">
            <div className="flex items-center justify-between gap-2 rounded-[12px] bg-warm-hero border border-outline-variant px-3.5 py-2.5">
              <span className="font-label text-label font-semibold text-on-surface">
                Accept UPI Payments
              </span>
              <button
                type="button"
                role="switch"
                aria-checked={upiEnabled}
                aria-label="Accept UPI payments"
                onClick={() => {
                  setUpiEnabled((prev) => !prev);
                  setError(null);
                }}
                className={`relative inline-flex h-8 w-14 shrink-0 cursor-pointer rounded-full border-2 border-transparent transition-colors duration-200 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-primary ${
                  upiEnabled ? 'bg-emerald-600' : 'bg-surface-container-highest'
                }`}
              >
                <span
                  className={`pointer-events-none inline-block h-7 w-7 transform rounded-full bg-white shadow-sm transition duration-200 ${
                    upiEnabled ? 'translate-x-6' : 'translate-x-0'
                  }`}
                />
              </button>
            </div>

            <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
              <div>
                <label
                  htmlFor="owner-upi-id"
                  className="block font-label text-label font-semibold text-on-surface mb-1"
                >
                  UPI ID (VPA)
                </label>
                <input
                  id="owner-upi-id"
                  type="text"
                  maxLength={120}
                  value={upiId}
                  onChange={(e) => {
                    setUpiId(e.target.value);
                    setError(null);
                  }}
                  placeholder="e.g. bandigo@okaxis"
                  className="w-full h-12 px-3.5 rounded-[12px] bg-surface-container-low border border-outline-variant font-body text-label text-on-surface focus:outline-none focus:ring-2 focus:ring-primary"
                />
              </div>

              <div>
                <label
                  htmlFor="owner-upi-payee"
                  className="block font-label text-label font-semibold text-on-surface mb-1"
                >
                  Payee Name
                </label>
                <input
                  id="owner-upi-payee"
                  type="text"
                  maxLength={80}
                  value={payeeName}
                  onChange={(e) => setPayeeName(e.target.value)}
                  placeholder="e.g. Spice Route Bandi"
                  className="w-full h-12 px-3.5 rounded-[12px] bg-surface-container-low border border-outline-variant font-body text-label text-on-surface focus:outline-none focus:ring-2 focus:ring-primary"
                />
              </div>
            </div>

            {error && (
              <div
                role="alert"
                className="rounded-[10px] bg-error-tint border border-error/25 px-3 py-2 font-caption text-caption text-error"
              >
                {error}
              </div>
            )}

            <div className="flex items-center justify-end gap-2 pt-1">
              <button
                type="button"
                disabled={saving}
                onClick={handleCancelEdit}
                className="min-h-[44px] px-4 rounded-[12px] border border-outline-variant font-label text-label font-semibold text-on-surface hover:bg-surface-container-low transition"
              >
                Cancel
              </button>
              <button
                type="submit"
                disabled={saving}
                className="min-h-[44px] px-5 rounded-[12px] bg-primary hover:bg-primary-pressed text-white font-label-lg text-label font-semibold disabled:opacity-60 transition"
              >
                {saving ? 'Saving…' : 'Save UPI Settings'}
              </button>
            </div>
          </form>
        )}
      </section>

      <ReverifyModal
        open={showReverify}
        title={
          reverifyPurpose === 'unlock_edit'
            ? 'Verify password to edit UPI'
            : 'Confirm UPI settings change'
        }
        subtitle="Enter your password or OTP to edit payout UPI details."
        onClose={() => setShowReverify(false)}
        onVerified={() => {
          setShowReverify(false);
          if (reverifyPurpose === 'unlock_edit') {
            setIsEditing(true);
          } else {
            void submitUpiSettings();
          }
        }}
      />
    </>
  );
}
