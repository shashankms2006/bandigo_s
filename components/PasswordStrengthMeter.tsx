'use client';

import React from 'react';
import { Icon } from './Icon';
import { useI18n } from '@/lib/i18n';
import { evaluatePassword } from '@/lib/password-validation';

interface PasswordStrengthMeterProps {
  password: string;
}

export function PasswordStrengthMeter({ password }: PasswordStrengthMeterProps) {
  const { t } = useI18n();
  if (!password) return null;

  const evalResult = evaluatePassword(password);

  const barColors: Record<number, string> = {
    0: 'bg-error',
    1: 'bg-error',
    2: 'bg-warning',
    3: 'bg-[#0EA5E9]',
    4: 'bg-success',
  };

  const labelMap = {
    weak: t('auth.strengthWeak'),
    fair: t('auth.strengthFair'),
    good: t('auth.strengthGood'),
    strong: t('auth.strengthStrong'),
  };

  const rules = [
    { ok: evalResult.hasMinLength, label: t('auth.ruleLength') },
    { ok: evalResult.hasLetter, label: t('auth.ruleLetter') },
    { ok: evalResult.hasNumber, label: t('auth.ruleNumber') },
    { ok: evalResult.notCommon, label: t('auth.ruleCommon') },
  ];

  return (
    <div className="mt-2 space-y-2">
      <div className="flex items-center justify-between gap-2">
        <div className="flex-1 grid grid-cols-4 gap-1.5" aria-hidden="true">
          {[1, 2, 3, 4].map((segment) => (
            <span
              key={segment}
              className={`h-1.5 rounded-full transition-colors ${
                evalResult.score >= segment
                  ? barColors[evalResult.score]
                  : 'bg-surface-container-highest'
              }`}
            />
          ))}
        </div>
        <span className="font-caption text-caption font-semibold text-secondary">
          {labelMap[evalResult.label]}
        </span>
      </div>

      <ul className="grid grid-cols-2 gap-x-3 gap-y-1">
        {rules.map((r) => (
          <li
            key={r.label}
            className={`flex items-center gap-1 font-caption text-caption ${
              r.ok ? 'text-success' : 'text-secondary'
            }`}
          >
            <Icon
              name={r.ok ? 'check_circle' : 'radio_button_unchecked'}
              className="text-[14px] shrink-0"
            />
            <span>{r.label}</span>
          </li>
        ))}
      </ul>
    </div>
  );
}
