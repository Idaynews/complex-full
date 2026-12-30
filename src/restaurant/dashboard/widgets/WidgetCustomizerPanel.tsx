import { LayoutTemplate, RotateCcw, SlidersHorizontal } from 'lucide-react';
import { useTranslation } from 'react-i18next';
import {
  WIDGET_DEFINITION_MAP,
  WIDGET_PRESETS,
  type DashboardPresetId,
} from './widgetRegistry';
import type { DashboardWidgetId, DashboardWidgetPreference } from './types';

interface WidgetCustomizerPanelProps {
  preferences: DashboardWidgetPreference[];
  canReadFinance: boolean;
  onToggleVisibility: (id: DashboardWidgetId) => void;
  onApplyPreset?: (presetId: DashboardPresetId) => void;
  onReset: () => void;
  onClose: () => void;
}

export function WidgetCustomizerPanel({
  preferences,
  canReadFinance,
  onToggleVisibility,
  onApplyPreset,
  onReset,
  onClose,
}: WidgetCustomizerPanelProps) {
  const { t } = useTranslation();

  const configurable = preferences.filter((pref) => {
    const def = WIDGET_DEFINITION_MAP[pref.id];
    if (!def) return false;
    if (def.requiresFinance && !canReadFinance) return false;
    return true;
  });

  return (
    <section
      data-testid="dashboard-widget-customizer"
      className="bg-[var(--rm-surface)] rounded-xl border border-[#1F6F5C]/50 p-5 space-y-4"
    >
      <div className="flex flex-col sm:flex-row sm:items-center sm:justify-between gap-3 pb-3 border-b border-[var(--rm-border-subtle)]">
        <div className="flex items-start gap-2.5">
          <SlidersHorizontal className="w-4 h-4 text-[#1F6F5C] dark:text-[#56C0A6] shrink-0 mt-0.5" />
          <div>
            <h2 className="text-sm font-bold text-[var(--rm-ink)]">
              {t('dashboard.widgetConfigTitle')}
            </h2>
            <p className="text-xs text-[var(--rm-ink-muted)]">
              {t('dashboard.widgetConfigSubtitle')} · Glissez-déposez les blocs pour les réorganiser.
            </p>
          </div>
        </div>

        <div className="flex items-center gap-2 shrink-0">
          <button
            type="button"
            onClick={onReset}
            className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg border border-[var(--rm-border)] text-xs font-semibold text-[var(--rm-ink)] hover:border-[#1F6F5C] cursor-pointer whitespace-nowrap"
          >
            <RotateCcw className="w-3.5 h-3.5" />
            <span>{t('dashboard.resetWidgets')}</span>
          </button>
          <button
            type="button"
            onClick={onClose}
            className="px-3 py-1.5 rounded-lg bg-[#1D2623] dark:bg-[#1F6F5C] text-white text-xs font-semibold cursor-pointer whitespace-nowrap"
          >
            {t('dashboard.doneCustomizing')}
          </button>
        </div>
      </div>

      {onApplyPreset && (
        <div className="flex flex-wrap items-center gap-2">
          <span className="inline-flex items-center gap-1.5 text-xs font-semibold text-[var(--rm-ink-muted)] mr-1">
            <LayoutTemplate className="w-3.5 h-3.5" />
            Profils rapides :
          </span>
          {WIDGET_PRESETS.filter(
            (preset) => preset.id !== 'FINANCE' || canReadFinance,
          ).map((preset) => (
            <button
              key={preset.id}
              type="button"
              data-testid={`widget-preset-${preset.id}`}
              onClick={() => onApplyPreset(preset.id)}
              className="px-3 py-1.5 rounded-lg border border-[var(--rm-border)] bg-[var(--rm-surface-muted)] hover:border-[#1F6F5C] text-xs font-semibold text-[var(--rm-ink)] transition-colors cursor-pointer"
              title={preset.description}
            >
              {preset.label}
              <span className="hidden md:inline font-normal text-[var(--rm-ink-muted)] ml-1.5">
                · {preset.description}
              </span>
            </button>
          ))}
        </div>
      )}

      <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-5 gap-2.5">
        {configurable.map((pref) => {
          const def = WIDGET_DEFINITION_MAP[pref.id];
          return (
            <label
              key={pref.id}
              className={`flex items-center gap-2.5 px-3 py-2.5 rounded-lg border text-xs font-semibold cursor-pointer transition-colors ${
                pref.visible
                  ? 'border-[#1F6F5C]/60 bg-[#1F6F5C]/8 text-[var(--rm-ink)]'
                  : 'border-[var(--rm-border)] bg-[var(--rm-surface-muted)] text-[var(--rm-ink-muted)]'
              }`}
            >
              <input
                type="checkbox"
                checked={pref.visible}
                onChange={() => onToggleVisibility(pref.id)}
                data-testid={`widget-toggle-${pref.id}`}
                className="accent-[#1F6F5C] rounded cursor-pointer"
              />
              <span className="truncate">{t(def.titleKey)}</span>
            </label>
          );
        })}
      </div>
    </section>
  );
}
