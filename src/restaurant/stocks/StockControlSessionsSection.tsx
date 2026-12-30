import React, { useMemo, useState } from 'react';
import { useTranslation } from 'react-i18next';
import {
  ArrowRight,
  CheckCircle2,
  ClipboardList,
  Lock,
  Plus,
  RotateCcw,
  Trash2,
} from 'lucide-react';
import { apiFetch } from '../../services/api';
import { useToast } from '../../components/Toast';
import { areStockUnitsCompatible } from '../../shared/stockUnits';
import { formatDateTimeFr, formatFcfa, parseDecimalInput } from '../../utils/format';
import { RawCategorySelector } from './RawCategorySelector';
import type {
  StockControlOverview,
  StockControlSession,
  StockItem,
  StockRawCategory,
} from '../../types';

interface ImportDraftLine {
  rawStockId: string;
  targetControlledStockId: string;
  quantity: number;
  unit: string;
}

interface StockControlSessionsSectionProps {
  overview: StockControlOverview | null;
  rawBulkStocks: StockItem[];
  controlledKitchenStocks: StockItem[];
  rawCategories: StockRawCategory[];
  onCreateRawCategory: (name: string) => Promise<string | null>;
  canWriteStocks: boolean;
  onReload: () => Promise<void> | void;
}

function buildDefaultDraftLine(rawBulkStocks: StockItem[]): ImportDraftLine | null {
  if (rawBulkStocks.length === 0) return null;
  const first = rawBulkStocks.find((s) => s.quantity > 0) || rawBulkStocks[0];
  return {
    rawStockId: first.id,
    targetControlledStockId: '',
    quantity: 1,
    unit: first.unit,
  };
}

export function StockControlSessionsSection({
  overview,
  rawBulkStocks,
  controlledKitchenStocks,
  rawCategories,
  onCreateRawCategory,
  canWriteStocks,
  onReload,
}: StockControlSessionsSectionProps) {
  const { t } = useTranslation();
  const { notify } = useToast();
  const [showPrepDetails, setShowPrepDetails] = useState(false);
  const [rawCategoryFilter, setRawCategoryFilter] = useState<string>('ALL');

  const [showOpenForm, setShowOpenForm] = useState(false);
  const [openNotes, setOpenNotes] = useState('');
  const [openLines, setOpenLines] = useState<ImportDraftLine[]>([]);
  const [openingBusy, setOpeningBusy] = useState(false);

  const [showImportForm, setShowImportForm] = useState(false);
  const [importLines, setImportLines] = useState<ImportDraftLine[]>([]);
  const [importingBusy, setImportingBusy] = useState(false);

  const [confirmCloseOpen, setConfirmCloseOpen] = useState(false);
  const [closeNotes, setCloseNotes] = useState('');
  const [closingBusy, setClosingBusy] = useState(false);

  const [expandedHistoryId, setExpandedHistoryId] = useState<string | null>(null);

  const activeSession = overview?.activeSession ?? null;
  const prepSummary = overview?.prepSummary ?? {
    totalCount: 0,
    totalEstimateXof: 0,
    items: [],
  };
  const closedSessions = useMemo(
    () => (overview?.sessions ?? []).filter((s) => s.status === 'CLOSED'),
    [overview?.sessions],
  );

  const rawById = useMemo(
    () => new Map(rawBulkStocks.map((s) => [s.id, s])),
    [rawBulkStocks],
  );

  const getUnitOptionsForRaw = (rawStock: StockItem | undefined): string[] => {
    if (!rawStock) return ['unité'];
    return Array.from(
      new Set([
        rawStock.unit,
        ...[
          'kg',
          'g',
          'L',
          'cl',
          'ml',
          'unité',
          'pièce',
          'poulet',
          'demi-poulet',
          'demi-pièce',
          'demi-unité',
        ].filter((u) => areStockUnitsCompatible(u, rawStock.unit)),
      ]),
    );
  };

  const getCompatibleControlledForRaw = (
    rawStock: StockItem | undefined,
  ): StockItem[] => {
    if (!rawStock) return [];
    return controlledKitchenStocks.filter((c) =>
      areStockUnitsCompatible(rawStock.unit, c.unit),
    );
  };

  const handleToggleOpenForm = () => {
    setShowOpenForm((prev) => {
      const next = !prev;
      if (next && openLines.length === 0) {
        const def = buildDefaultDraftLine(rawBulkStocks);
        if (def) setOpenLines([def]);
      }
      return next;
    });
  };

  const handleToggleImportForm = () => {
    setShowImportForm((prev) => {
      const next = !prev;
      if (next && importLines.length === 0) {
        const def = buildDefaultDraftLine(rawBulkStocks);
        if (def) setImportLines([def]);
      }
      return next;
    });
  };

  const handleOpenSession = async (e: React.FormEvent) => {
    e.preventDefault();
    if (openLines.length === 0) {
      notify(t('stockControlSessions.errNoLines'), 'error');
      return;
    }
    setOpeningBusy(true);
    try {
      const payload = {
        notes: openNotes.trim(),
        imports: openLines.map((ln) => ({
          rawStockId: ln.rawStockId,
          targetControlledStockId: ln.targetControlledStockId || null,
          quantity: ln.quantity,
          unit: ln.unit,
        })),
      };
      const res = await apiFetch<{ session: StockControlSession }>(
        '/api/restaurant/stock-control-sessions',
        {
          method: 'POST',
          body: JSON.stringify(payload),
        },
      );
      notify(
        t('stockControlSessions.toastOpened', { number: res.session.sessionNumber }),
        'success',
      );
      setShowOpenForm(false);
      setOpenNotes('');
      setOpenLines([]);
      await onReload();
    } catch (err) {
      notify(
        err instanceof Error
          ? err.message
          : t('stockControlSessions.errOpen'),
        'error',
      );
    } finally {
      setOpeningBusy(false);
    }
  };

  const handleImportMore = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!activeSession || importLines.length === 0) return;
    setImportingBusy(true);
    try {
      await apiFetch(
        `/api/restaurant/stock-control-sessions/${activeSession.id}/import`,
        {
          method: 'POST',
          body: JSON.stringify({
            imports: importLines.map((ln) => ({
              rawStockId: ln.rawStockId,
              targetControlledStockId: ln.targetControlledStockId || null,
              quantity: ln.quantity,
              unit: ln.unit,
            })),
          }),
        },
      );
      notify(t('stockControlSessions.toastImported'), 'success');
      setShowImportForm(false);
      setImportLines([]);
      await onReload();
    } catch (err) {
      notify(
        err instanceof Error
          ? err.message
          : t('stockControlSessions.errImport'),
        'error',
      );
    } finally {
      setImportingBusy(false);
    }
  };

  const handleCloseSession = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!activeSession) return;
    setClosingBusy(true);
    try {
      await apiFetch(
        `/api/restaurant/stock-control-sessions/${activeSession.id}/close`,
        {
          method: 'POST',
          body: JSON.stringify({ notes: closeNotes.trim() }),
        },
      );
      notify(
        t('stockControlSessions.toastClosed', { number: activeSession.sessionNumber }),
        'success',
      );
      setConfirmCloseOpen(false);
      setCloseNotes('');
      setShowImportForm(false);
      await onReload();
    } catch (err) {
      notify(
        err instanceof Error
          ? err.message
          : t('stockControlSessions.errClose'),
        'error',
      );
    } finally {
      setClosingBusy(false);
    }
  };

  const filteredRawBulkStocks = useMemo(() => {
    if (rawCategoryFilter === 'ALL') return rawBulkStocks;
    if (rawCategoryFilter === '') {
      return rawBulkStocks.filter((rb) => !(rb.rawCategory || '').trim());
    }
    return rawBulkStocks.filter(
      (rb) => (rb.rawCategory || '').toLowerCase() === rawCategoryFilter.toLowerCase(),
    );
  }, [rawBulkStocks, rawCategoryFilter]);

  const renderDraftLinesEditor = (
    lines: ImportDraftLine[],
    setLines: React.Dispatch<React.SetStateAction<ImportDraftLine[]>>,
    prefix: string,
  ) => (
    <div className="space-y-2.5">
      <div className="flex flex-wrap items-end justify-between gap-3">
        <span className="text-xs font-semibold text-[var(--rm-ink)]">
          {t('stockControlSessions.editorTitle')}
        </span>
        <div className="flex items-center gap-3 flex-wrap">
          <div className="min-w-[220px]">
            <RawCategorySelector
              label={t('stockControlSessions.rawCategoryLabel')}
              allowAllOption
              allOptionValue="ALL"
              allOptionLabel={t('stockControlSessions.allRawCategories')}
              emptyOptionLabel={t('stockControlSessions.uncategorized')}
              value={rawCategoryFilter}
              onChange={(cat) => setRawCategoryFilter(cat)}
              rawCategories={rawCategories}
              onCreateCategory={onCreateRawCategory}
              testIdPrefix={`${prefix}-raw-category`}
              compact
            />
          </div>
          <button
            type="button"
            onClick={() => {
              const sourcePool =
                filteredRawBulkStocks.length > 0 ? filteredRawBulkStocks : rawBulkStocks;
              const def = buildDefaultDraftLine(sourcePool);
              if (def) setLines((prev) => [...prev, def]);
            }}
            className="text-xs font-semibold text-[#1F6F5C] dark:text-[#56C0A6] hover:underline cursor-pointer whitespace-nowrap"
          >
            {t('stockControlSessions.addLine')}
          </button>
        </div>
      </div>
      {lines.map((line, idx) => {
        const rawStock = rawById.get(line.rawStockId);
        const unitOptions = getUnitOptionsForRaw(rawStock);
        const targetOptions = getCompatibleControlledForRaw(rawStock);
        const selectableRawStocks =
          filteredRawBulkStocks.length > 0
            ? filteredRawBulkStocks.some((s) => s.id === line.rawStockId) || !rawStock
              ? filteredRawBulkStocks
              : [rawStock, ...filteredRawBulkStocks]
            : rawBulkStocks;
        return (
          <div
            key={`${prefix}-${idx}`}
            className="grid grid-cols-1 md:grid-cols-12 gap-2 items-center rounded-xl border border-[var(--rm-border-subtle)] bg-[var(--rm-surface-muted)] p-3"
          >
            <div className="md:col-span-4">
              <label className="block text-[11px] font-semibold text-[var(--rm-ink-muted)] mb-1">
                {t('stockControlSessions.rawStockSource')}
              </label>
              <select
                data-testid={`${prefix}-raw-select-${idx}`}
                value={line.rawStockId}
                onChange={(e) => {
                  const nextRaw = rawById.get(e.target.value);
                  setLines((prev) =>
                    prev.map((l, i) =>
                      i === idx
                        ? {
                            ...l,
                            rawStockId: e.target.value,
                            unit: nextRaw?.unit || l.unit,
                            targetControlledStockId: '',
                          }
                        : l,
                    ),
                  );
                }}
                className="w-full px-2.5 py-1.5 rounded-lg border border-[var(--rm-border-input)] bg-[var(--rm-surface)] text-[var(--rm-ink)] text-xs"
              >
                {selectableRawStocks.map((rb) => (
                  <option key={rb.id} value={rb.id}>
                    {rb.rawCategory ? `[${rb.rawCategory}] ` : ''}
                    {rb.name} ({rb.quantity} {rb.unit} {t('stockControlSessions.availableShort')})
                  </option>
                ))}
              </select>
            </div>

            <div className="md:col-span-4">
              <label className="block text-[11px] font-semibold text-[var(--rm-ink-muted)] mb-1">
                {t('stockControlSessions.controlledTarget')}
              </label>
              <select
                data-testid={`${prefix}-target-select-${idx}`}
                value={line.targetControlledStockId}
                onChange={(e) =>
                  setLines((prev) =>
                    prev.map((l, i) =>
                      i === idx
                        ? { ...l, targetControlledStockId: e.target.value }
                        : l,
                    ),
                  )
                }
                className="w-full px-2.5 py-1.5 rounded-lg border border-[var(--rm-border-input)] bg-[var(--rm-surface)] text-[var(--rm-ink)] text-xs"
              >
                <option value="">
                  {t('stockControlSessions.autoPrefix', {
                    label: rawStock
                      ? `${rawStock.name} ${t('stockControlSessions.controlledSuffix')}`
                      : t('stockControlSessions.autoCreateLink'),
                  })}
                </option>
                {targetOptions.map((c) => (
                  <option key={c.id} value={c.id}>
                    {c.name} ({c.quantity} {c.unit})
                  </option>
                ))}
              </select>
            </div>

            <div className="md:col-span-2">
              <label className="block text-[11px] font-semibold text-[var(--rm-ink-muted)] mb-1">
                {t('stockControlSessions.quantity')}
              </label>
              <input
                required
                data-testid={`${prefix}-qty-input-${idx}`}
                type="number"
                min={0.01}
                step="any"
                inputMode="decimal"
                value={line.quantity}
                onChange={(e) =>
                  setLines((prev) =>
                    prev.map((l, i) =>
                      i === idx
                        ? {
                            ...l,
                            quantity: parseDecimalInput(e.target.value, 0, 0),
                          }
                        : l,
                    ),
                  )
                }
                className="w-full px-2.5 py-1.5 rounded-lg border border-[var(--rm-border-input)] bg-[var(--rm-surface)] text-[var(--rm-ink)] text-xs tabular-nums"
              />
            </div>

            <div className="md:col-span-2 flex items-end gap-1.5">
              <div className="flex-1 min-w-0">
                <label className="block text-[11px] font-semibold text-[var(--rm-ink-muted)] mb-1">
                  {t('stockControlSessions.unit')}
                </label>
                <select
                  value={line.unit}
                  onChange={(e) =>
                    setLines((prev) =>
                      prev.map((l, i) =>
                        i === idx ? { ...l, unit: e.target.value } : l,
                      ),
                    )
                  }
                  className="w-full px-2 py-1.5 rounded-lg border border-[var(--rm-border-input)] bg-[var(--rm-surface)] text-[var(--rm-ink)] text-xs"
                >
                  {unitOptions.map((u) => (
                    <option key={u} value={u}>
                      {u}
                    </option>
                  ))}
                </select>
              </div>
              {lines.length > 1 && (
                <button
                  type="button"
                  onClick={() =>
                    setLines((prev) => prev.filter((_, i) => i !== idx))
                  }
                  aria-label={t('stockControlSessions.removeLineAria')}
                  className="p-2 text-[#C24B4B] cursor-pointer shrink-0"
                >
                  <Trash2 className="w-3.5 h-3.5" />
                </button>
              )}
            </div>
          </div>
        );
      })}
    </div>
  );

  const activeTotals = useMemo(() => {
    if (!activeSession) {
      return { imported: 0, sold: 0, losses: 0, remaining: 0 };
    }
    return activeSession.lines.reduce(
      (acc, l) => ({
        imported: Math.round((acc.imported + l.importedQty) * 1000) / 1000,
        sold: Math.round((acc.sold + l.soldConsumedQty) * 1000) / 1000,
        losses: Math.round((acc.losses + l.manualOrLossQty) * 1000) / 1000,
        remaining: Math.round((acc.remaining + l.currentRemainingQty) * 1000) / 1000,
      }),
      { imported: 0, sold: 0, losses: 0, remaining: 0 },
    );
  }, [activeSession]);

  return (
    <div className="space-y-5" data-testid="stock-control-sessions-panel">
      {/* Preparation Ingredients Global Estimation Card */}
      <div className="rounded-xl border border-[var(--rm-border)] bg-[var(--rm-surface)] p-5 space-y-3">
        <div className="flex flex-wrap items-center justify-between gap-3">
          <div>
            <p className="text-xs font-semibold text-[#D97706]">
              {t('stockControlSessions.prepBadge')}
            </p>
            <h2 className="text-base font-bold text-[var(--rm-ink)] mt-0.5">
              {t('stockControlSessions.prepGlobalEstimate')}{' '}
              <span className="tabular-nums text-[#1F6F5C] dark:text-[#56C0A6]">
                {formatFcfa(prepSummary.totalEstimateXof)}
              </span>{' '}
              <span className="text-xs font-normal text-[var(--rm-ink-muted)]">
                {t('stockControlSessions.prepRefsCount', { count: prepSummary.totalCount })}
              </span>
            </h2>
            <p className="text-xs text-[var(--rm-ink-muted)] mt-0.5">
              {t('stockControlSessions.prepHint')}
            </p>
          </div>
          {prepSummary.items.length > 0 && (
            <button
              type="button"
              onClick={() => setShowPrepDetails((v) => !v)}
              className="px-3 py-1.5 rounded-lg border border-[var(--rm-border)] text-xs font-semibold text-[var(--rm-ink)] hover:border-[#1F6F5C] cursor-pointer"
            >
              {showPrepDetails ? t('stockControlSessions.hideDetails') : t('stockControlSessions.showDetails')}
            </button>
          )}
        </div>

        {showPrepDetails && prepSummary.items.length > 0 && (
          <div className="overflow-x-auto rounded-lg border border-[var(--rm-border)]">
            <table className="w-full text-left text-xs">
              <thead className="bg-[var(--rm-surface-muted)] text-[var(--rm-ink-muted)]">
                <tr>
                  <th className="px-3 py-2 font-semibold">{t('stockControlSessions.colIngredient')}</th>
                  <th className="px-3 py-2 font-semibold text-right">{t('stockControlSessions.colQuantity')}</th>
                  <th className="px-3 py-2 font-semibold text-right">{t('stockControlSessions.colUnitCost')}</th>
                  <th className="px-3 py-2 font-semibold text-right">{t('stockControlSessions.colEstimate')}</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-[var(--rm-border-subtle)]">
                {prepSummary.items.map((item) => (
                  <tr key={item.id}>
                    <td className="px-3 py-2 font-medium text-[var(--rm-ink)]">
                      {item.name}
                    </td>
                    <td className="px-3 py-2 text-right tabular-nums text-[var(--rm-ink-muted)]">
                      {item.quantity} {item.unit}
                    </td>
                    <td className="px-3 py-2 text-right tabular-nums text-[var(--rm-ink-muted)]">
                      {formatFcfa(item.unitCostXof)}
                    </td>
                    <td className="px-3 py-2 text-right font-semibold tabular-nums text-[var(--rm-ink)]">
                      {formatFcfa(item.estimatedValueXof)}
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        )}
      </div>

      {/* Active Control Session or Open Session CTA */}
      <div className="rounded-xl border border-[var(--rm-border)] bg-[var(--rm-surface)] p-5 space-y-4">
        {!activeSession ? (
          <>
            <div className="flex flex-wrap items-center justify-between gap-3">
              <div>
                <h2 className="text-base font-bold text-[var(--rm-ink)] flex items-center gap-2">
                  <ClipboardList className="w-4 h-4 text-[#2E8A73] dark:text-[#56C0A6]" />
                  <span>{t('stockControlSessions.sessionTitle')}</span>
                </h2>
                <p className="text-xs text-[var(--rm-ink-muted)] mt-1">
                  {t('stockControlSessions.sessionDesc')}
                </p>
              </div>
              {canWriteStocks && (
                <button
                  type="button"
                  data-testid="open-control-session-toggle"
                  onClick={handleToggleOpenForm}
                  disabled={rawBulkStocks.length === 0}
                  className="inline-flex items-center gap-1.5 px-4 py-2 rounded-lg bg-[#1F6F5C] hover:bg-[#185849] text-white text-xs font-semibold cursor-pointer disabled:opacity-50 whitespace-nowrap"
                >
                  <Plus className="w-4 h-4" />
                  <span>
                    {showOpenForm
                      ? t('stockControlSessions.closeForm')
                      : t('stockControlSessions.openSessionBtn')}
                  </span>
                </button>
              )}
            </div>

            {rawBulkStocks.length === 0 && (
              <div className="rounded-lg border border-amber-200 bg-amber-50/70 dark:border-amber-900/50 dark:bg-amber-950/20 px-4 py-3 text-xs text-amber-900 dark:text-amber-200">
                {t('stockControlSessions.noRawBulkPrefix')}
                <strong>{t('stockControlSessions.noRawBulkBold')}</strong>
                {t('stockControlSessions.noRawBulkSuffix')}
              </div>
            )}

            {showOpenForm && canWriteStocks && rawBulkStocks.length > 0 && (
              <form
                onSubmit={handleOpenSession}
                data-testid="open-control-session-form"
                className="space-y-4 pt-2 border-t border-[var(--rm-border-subtle)]"
              >
                {renderDraftLinesEditor(openLines, setOpenLines, 'open-session')}
                <div>
                  <label className="block text-xs font-semibold text-[var(--rm-ink)] mb-1">
                    {t('stockControlSessions.openNotesLabel')}
                  </label>
                  <input
                    type="text"
                    placeholder={t('stockControlSessions.openNotesPlaceholder')}
                    value={openNotes}
                    onChange={(e) => setOpenNotes(e.target.value)}
                    className="w-full px-3 py-2 rounded-lg border border-[var(--rm-border-input)] bg-[var(--rm-surface)] text-[var(--rm-ink)] text-sm"
                  />
                </div>
                <div className="flex justify-end gap-2">
                  <button
                    type="button"
                    onClick={() => setShowOpenForm(false)}
                    className="px-4 py-2 rounded-lg border border-[var(--rm-border-input)] text-xs font-semibold text-[var(--rm-ink)] cursor-pointer"
                  >
                    {t('stockControlSessions.cancel')}
                  </button>
                  <button
                    type="submit"
                    disabled={openingBusy}
                    data-testid="submit-open-control-session"
                    className="px-4 py-2 rounded-lg bg-[#2E8A73] hover:bg-[#23725E] text-white text-xs font-semibold cursor-pointer disabled:opacity-50"
                  >
                    {openingBusy
                      ? t('stockControlSessions.opening')
                      : t('stockControlSessions.submitOpen')}
                  </button>
                </div>
              </form>
            )}
          </>
        ) : (
          <div className="space-y-4" data-testid="active-control-session-card">
            <div className="flex flex-wrap items-start justify-between gap-3">
              <div>
                <div className="flex items-center gap-2.5 flex-wrap">
                  <span className="font-mono text-sm font-bold text-[var(--rm-ink)]">
                    {activeSession.sessionNumber}
                  </span>
                  <span className="inline-flex items-center gap-1.5 text-xs font-semibold text-[#2E8A73] dark:text-[#56C0A6]">
                    <span className="w-1.5 h-1.5 rounded-full bg-[#2E8A73]" />
                    {t('stockControlSessions.liveStatus')}
                  </span>
                </div>
                <p className="text-xs text-[var(--rm-ink-muted)] mt-0.5">
                  {t('stockControlSessions.openedBy', {
                    date: formatDateTimeFr(activeSession.openedAt),
                    name: activeSession.openedByName,
                  })}
                  {activeSession.notes ? ` · ${activeSession.notes}` : ''}
                </p>
              </div>

              {canWriteStocks && (
                <div className="flex flex-wrap items-center gap-2">
                  <button
                    type="button"
                    data-testid="toggle-import-session-btn"
                    onClick={handleToggleImportForm}
                    disabled={rawBulkStocks.length === 0}
                    className="inline-flex items-center gap-1.5 px-3 py-2 rounded-lg border border-[var(--rm-border)] text-xs font-semibold text-[var(--rm-ink)] hover:border-[#1F6F5C] cursor-pointer disabled:opacity-50"
                  >
                    <ArrowRight className="w-3.5 h-3.5 text-[#1F6F5C] dark:text-[#56C0A6]" />
                    <span>{t('stockControlSessions.importFromRaw')}</span>
                  </button>
                  <button
                    type="button"
                    data-testid="open-close-session-confirm-btn"
                    onClick={() => setConfirmCloseOpen((v) => !v)}
                    className="inline-flex items-center gap-1.5 px-3.5 py-2 rounded-lg bg-[#1D2623] dark:bg-[#1F6F5C] text-white text-xs font-semibold cursor-pointer"
                  >
                    <RotateCcw className="w-3.5 h-3.5" />
                    <span>{t('stockControlSessions.closeEndOfDay')}</span>
                  </button>
                </div>
              )}
            </div>

            <div className="grid grid-cols-2 lg:grid-cols-4 gap-3">
              <div className="rounded-lg border border-[var(--rm-border-subtle)] bg-[var(--rm-surface-muted)] p-3">
                <p className="text-[11px] text-[var(--rm-ink-muted)]">{t('stockControlSessions.kpiControlledLines')}</p>
                <p className="text-lg font-bold text-[var(--rm-ink)] tabular-nums">
                  {activeSession.lines.length}
                </p>
              </div>
              <div className="rounded-lg border border-[var(--rm-border-subtle)] bg-[var(--rm-surface-muted)] p-3">
                <p className="text-[11px] text-[var(--rm-ink-muted)]">{t('stockControlSessions.kpiTotalImported')}</p>
                <p className="text-lg font-bold text-[var(--rm-ink)] tabular-nums">
                  {activeTotals.imported}
                </p>
              </div>
              <div className="rounded-lg border border-[var(--rm-border-subtle)] bg-[var(--rm-surface-muted)] p-3">
                <p className="text-[11px] text-[var(--rm-ink-muted)]">{t('stockControlSessions.kpiSoldOut')}</p>
                <p className="text-lg font-bold text-[#1F6F5C] dark:text-[#56C0A6] tabular-nums">
                  {activeTotals.sold}
                </p>
              </div>
              <div className="rounded-lg border border-[var(--rm-border-subtle)] bg-[var(--rm-surface-muted)] p-3">
                <p className="text-[11px] text-[var(--rm-ink-muted)]">{t('stockControlSessions.kpiRemainingToReturn')}</p>
                <p className="text-lg font-bold text-[#2E8A73] dark:text-[#56C0A6] tabular-nums">
                  {activeTotals.remaining}
                </p>
              </div>
            </div>

            {showImportForm && canWriteStocks && (
              <form
                onSubmit={handleImportMore}
                data-testid="session-import-form"
                className="rounded-xl border border-[#1F6F5C]/40 bg-[var(--rm-surface)] p-4 space-y-3"
              >
                {renderDraftLinesEditor(importLines, setImportLines, 'mid-import')}
                <div className="flex justify-end gap-2">
                  <button
                    type="button"
                    onClick={() => setShowImportForm(false)}
                    className="px-3.5 py-1.5 rounded-lg border border-[var(--rm-border-input)] text-xs font-semibold text-[var(--rm-ink)] cursor-pointer"
                  >
                    {t('stockControlSessions.cancel')}
                  </button>
                  <button
                    type="submit"
                    disabled={importingBusy}
                    data-testid="submit-mid-import-btn"
                    className="px-4 py-1.5 rounded-lg bg-[#1F6F5C] text-white text-xs font-semibold cursor-pointer disabled:opacity-50"
                  >
                    {importingBusy ? t('stockControlSessions.transferring') : t('stockControlSessions.confirmImport')}
                  </button>
                </div>
              </form>
            )}

            {confirmCloseOpen && canWriteStocks && (
              <form
                onSubmit={handleCloseSession}
                data-testid="close-session-confirm-form"
                className="rounded-xl border border-teal-300 dark:border-teal-800 bg-teal-50/60 dark:bg-teal-950/20 p-4 space-y-3"
              >
                <div className="flex items-start gap-2">
                  <CheckCircle2 className="w-4 h-4 text-[#2E8A73] dark:text-[#56C0A6] mt-0.5 shrink-0" />
                  <div className="text-xs text-[var(--rm-ink)]">
                    <p className="font-bold">
                      {t('stockControlSessions.confirmCloseTitle', { number: activeSession.sessionNumber })}
                    </p>
                    <p className="text-[var(--rm-ink-muted)] mt-0.5">
                      {t('stockControlSessions.confirmCloseDesc')}
                    </p>
                  </div>
                </div>
                <input
                  type="text"
                  placeholder={t('stockControlSessions.closeNotesPlaceholder')}
                  value={closeNotes}
                  onChange={(e) => setCloseNotes(e.target.value)}
                  className="w-full px-3 py-2 rounded-lg border border-[var(--rm-border-input)] bg-[var(--rm-surface)] text-[var(--rm-ink)] text-xs"
                />
                <div className="flex justify-end gap-2">
                  <button
                    type="button"
                    onClick={() => setConfirmCloseOpen(false)}
                    className="px-3.5 py-1.5 rounded-lg border border-[var(--rm-border-input)] bg-[var(--rm-surface)] text-xs font-semibold text-[var(--rm-ink)] cursor-pointer"
                  >
                    {t('stockControlSessions.cancel')}
                  </button>
                  <button
                    type="submit"
                    disabled={closingBusy}
                    data-testid="confirm-close-session-btn"
                    className="px-4 py-1.5 rounded-lg bg-[#2E8A73] hover:bg-[#23725E] text-white text-xs font-semibold cursor-pointer disabled:opacity-50"
                  >
                    {closingBusy
                      ? t('stockControlSessions.closing')
                      : t('stockControlSessions.confirmCloseBtn')}
                  </button>
                </div>
              </form>
            )}

            <div className="overflow-x-auto rounded-xl border border-[var(--rm-border)]">
              <table className="w-full text-left text-xs">
                <thead className="bg-[var(--rm-surface-muted)] text-[var(--rm-ink-muted)]">
                  <tr>
                    <th className="px-4 py-2.5 font-semibold">{t('stockControlSessions.colControlledStock')}</th>
                    <th className="px-4 py-2.5 font-semibold">{t('stockControlSessions.colRawSource')}</th>
                    <th className="px-4 py-2.5 font-semibold text-right">{t('stockControlSessions.colOpening')}</th>
                    <th className="px-4 py-2.5 font-semibold text-right">{t('stockControlSessions.colImported')}</th>
                    <th className="px-4 py-2.5 font-semibold text-right">{t('stockControlSessions.colSold')}</th>
                    <th className="px-4 py-2.5 font-semibold text-right">{t('stockControlSessions.colLosses')}</th>
                    <th className="px-4 py-2.5 font-semibold text-right">{t('stockControlSessions.colRemaining')}</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-[var(--rm-border-subtle)]">
                  {activeSession.lines.map((ln) => (
                    <tr key={ln.id} data-testid={`session-line-${ln.controlledStockId}`}>
                      <td className="px-4 py-2.5 font-semibold text-[var(--rm-ink)]">
                        {ln.controlledStockName}
                      </td>
                      <td className="px-4 py-2.5 text-[var(--rm-ink-muted)]">
                        {ln.rawStockName}
                      </td>
                      <td className="px-4 py-2.5 text-right tabular-nums text-[var(--rm-ink-muted)]">
                        {ln.openingControlledQty} {ln.controlledStockUnit}
                      </td>
                      <td className="px-4 py-2.5 text-right tabular-nums font-semibold text-[#2E8A73] dark:text-[#56C0A6]">
                        +{ln.importedQty} {ln.controlledStockUnit}
                      </td>
                      <td className="px-4 py-2.5 text-right tabular-nums font-bold text-[#1F6F5C] dark:text-[#56C0A6]">
                        {ln.soldConsumedQty} {ln.controlledStockUnit}
                      </td>
                      <td className="px-4 py-2.5 text-right tabular-nums text-[var(--rm-ink-muted)]">
                        {ln.manualOrLossQty} {ln.controlledStockUnit}
                      </td>
                      <td className="px-4 py-2.5 text-right tabular-nums font-bold text-[var(--rm-ink)]">
                        {ln.currentRemainingQty} {ln.controlledStockUnit}
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          </div>
        )}
      </div>

      {/* Closed Sessions History */}
      <div className="rounded-xl border border-[var(--rm-border)] bg-[var(--rm-surface)] overflow-hidden">
        <div className="px-5 py-3.5 border-b border-[var(--rm-border-subtle)] flex items-center justify-between">
          <h3 className="text-sm font-bold text-[var(--rm-ink)] flex items-center gap-2">
            <Lock className="w-3.5 h-3.5 text-[var(--rm-ink-muted)]" />
            <span>{t('stockControlSessions.historyTitle', { count: closedSessions.length })}</span>
          </h3>
        </div>
        {closedSessions.length === 0 ? (
          <p className="p-6 text-center text-xs text-[var(--rm-ink-muted)]">
            {t('stockControlSessions.noClosedSessions')}
          </p>
        ) : (
          <div className="divide-y divide-[var(--rm-border-subtle)]">
            {closedSessions.map((sess) => {
              const expanded = expandedHistoryId === sess.id;
              const totalReturned = sess.lines.reduce(
                (sum, l) => Math.round((sum + l.returnedQty) * 1000) / 1000,
                0,
              );
              const totalConsumed = sess.lines.reduce(
                (sum, l) => Math.round((sum + l.consumedQty) * 1000) / 1000,
                0,
              );
              return (
                <div key={sess.id} className="p-4 space-y-3" data-testid={`closed-session-${sess.id}`}>
                  <div className="flex flex-wrap items-center justify-between gap-3">
                    <div>
                      <div className="flex items-center gap-2 flex-wrap">
                        <span className="font-mono text-sm font-bold text-[var(--rm-ink)]">
                          {sess.sessionNumber}
                        </span>
                        <span className="text-xs font-semibold text-[var(--rm-ink-muted)]">
                          {t('stockControlSessions.closedLineMeta', { count: sess.lines.length })}
                        </span>
                      </div>
                      <p className="text-xs text-[var(--rm-ink-muted)] mt-0.5">
                        {t('stockControlSessions.openedBy', {
                          date: formatDateTimeFr(sess.openedAt),
                          name: sess.openedByName,
                        })}{' '}
                        · {t('stockControlSessions.closedAtMeta', { date: sess.closedAt ? formatDateTimeFr(sess.closedAt) : '—' })}{' '}
                        {sess.closedByName ? `(${sess.closedByName})` : ''}
                      </p>
                    </div>
                    <div className="flex items-center gap-3 tabular-nums">
                      <span className="text-xs text-[var(--rm-ink-muted)]">
                        {t('stockControlSessions.consumedLabel')}{' '}
                        <strong className="text-[var(--rm-ink)]">{totalConsumed}</strong> ·{' '}
                        {t('stockControlSessions.returnedLabel')}{' '}
                        <strong className="text-[#2E8A73] dark:text-[#56C0A6]">{totalReturned}</strong> ·{' '}
                        {t('stockControlSessions.prepLabel')}{' '}
                        <strong>{formatFcfa(sess.prepEstimateXof)}</strong>
                      </span>
                      <button
                        type="button"
                        onClick={() =>
                          setExpandedHistoryId(expanded ? null : sess.id)
                        }
                        className="px-3 py-1 rounded-lg border border-[var(--rm-border)] text-xs font-semibold text-[var(--rm-ink)] cursor-pointer"
                      >
                        {expanded ? t('stockControlSessions.hide') : t('stockControlSessions.details')}
                      </button>
                    </div>
                  </div>
                  {expanded && (
                    <div className="overflow-x-auto rounded-lg border border-[var(--rm-border)]">
                      <table className="w-full text-left text-xs">
                        <thead className="bg-[var(--rm-surface-muted)] text-[var(--rm-ink-muted)]">
                          <tr>
                            <th className="px-3 py-2 font-semibold">{t('stockControlSessions.colControlledStock')}</th>
                            <th className="px-3 py-2 font-semibold">{t('stockControlSessions.colRawSourceShort')}</th>
                            <th className="px-3 py-2 font-semibold text-right">{t('stockControlSessions.colImportedShort')}</th>
                            <th className="px-3 py-2 font-semibold text-right">{t('stockControlSessions.colConsumedShort')}</th>
                            <th className="px-3 py-2 font-semibold text-right">{t('stockControlSessions.colReturnedShort')}</th>
                          </tr>
                        </thead>
                        <tbody className="divide-y divide-[var(--rm-border-subtle)]">
                          {sess.lines.map((ln) => (
                            <tr key={ln.id}>
                              <td className="px-3 py-1.5 font-medium text-[var(--rm-ink)]">
                                {ln.controlledStockName}
                              </td>
                              <td className="px-3 py-1.5 text-[var(--rm-ink-muted)]">
                                {ln.rawStockName}
                              </td>
                              <td className="px-3 py-1.5 text-right tabular-nums">
                                +{ln.importedQty} {ln.controlledStockUnit}
                              </td>
                              <td className="px-3 py-1.5 text-right tabular-nums text-[#1F6F5C] dark:text-[#56C0A6] font-semibold">
                                {ln.consumedQty} {ln.controlledStockUnit}
                              </td>
                              <td className="px-3 py-1.5 text-right tabular-nums text-[#2E8A73] dark:text-[#56C0A6] font-semibold">
                                {ln.returnedQty} {ln.controlledStockUnit}
                              </td>
                            </tr>
                          ))}
                        </tbody>
                      </table>
                    </div>
                  )}
                </div>
              );
            })}
          </div>
        )}
      </div>
    </div>
  );
}
