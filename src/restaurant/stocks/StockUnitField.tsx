import React, { useEffect, useState } from 'react';
import { useTranslation } from 'react-i18next';
import { ALL_PRESET_UNITS, STOCK_UNIT_GROUPS } from './stockTypes';

export function StockUnitField({
  value,
  onChange,
  testId,
}: {
  value: string;
  onChange: (next: string) => void;
  testId?: string;
}) {
  const { t } = useTranslation();
  const isPreset = ALL_PRESET_UNITS.has(value);
  const [customMode, setCustomMode] = useState(!isPreset && value.length > 0);

  useEffect(() => {
    setCustomMode(!ALL_PRESET_UNITS.has(value) && value.length > 0);
  }, [value]);

  const activeCategoryLabel = customMode
    ? t('uiMenus.stockUnitField.customCategory')
    : STOCK_UNIT_GROUPS.find((g) => g.options.some((o) => o.value === value))
        ?.label || t('uiMenus.stockUnitField.defaultCategory');

  return (
    <div className="space-y-1.5">
      <select
        data-testid={testId}
        value={customMode ? '__CUSTOM__' : value}
        onChange={(e) => {
          const picked = e.target.value;
          if (picked === '__CUSTOM__') {
            setCustomMode(true);
            if (ALL_PRESET_UNITS.has(value)) onChange('');
          } else {
            setCustomMode(false);
            onChange(picked);
          }
        }}
        className="w-full px-3 py-2 rounded-lg border border-[var(--rm-border-input)] bg-[var(--rm-surface)] text-[var(--rm-ink)] text-sm"
      >
        {STOCK_UNIT_GROUPS.map((grp) => (
          <optgroup key={grp.label} label={grp.label}>
            {grp.options.map((opt) => (
              <option key={opt.value} value={opt.value}>
                {opt.label}
              </option>
            ))}
          </optgroup>
        ))}
        <option value="__CUSTOM__">{t('uiMenus.stockUnitField.customOption')}</option>
      </select>
      {customMode && (
        <input
          required
          type="text"
          maxLength={24}
          placeholder={t('uiMenus.stockUnitField.customPlaceholder')}
          value={value}
          onChange={(e) => onChange(e.target.value)}
          className="w-full px-3 py-1.5 rounded-lg border border-[var(--rm-border-input)] bg-[var(--rm-surface)] text-[var(--rm-ink)] text-xs"
        />
      )}
      <p className="text-[11px] text-[var(--rm-ink-muted)]">
        {t('uiMenus.stockUnitField.typeLabel')}{' '}
        <span className="font-semibold text-[var(--rm-ink)]">
          {activeCategoryLabel}
        </span>
        {' · '}
        <span>{t('uiMenus.stockUnitField.hint')}</span>
      </p>
    </div>
  );
}
