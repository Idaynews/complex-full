import React from 'react';
import { useTranslation } from 'react-i18next';
import { CheckCircle2, Trash2, Truck } from 'lucide-react';
import { formatDateFr, formatFcfa, parseDecimalInput, parseIntInput, preventDecimalKeyDown } from '../../utils/format';
import type { PurchaseOrder, StockItem, StockSection } from '../../types';
import type { PoDraftLine } from './stockTypes';

interface StockPurchasesSectionProps {
  stocks: StockItem[];
  purchaseOrders: PurchaseOrder[];
  canWriteStocks: boolean;
  poSectionFilter: 'ALL' | StockSection;
  setPoSectionFilter: (filter: 'ALL' | StockSection) => void;
  showPoForm: boolean;
  poForm: {
    supplierName: string;
    expectedDate: string;
    notes: string;
    markOrdered: boolean;
  };
  setPoForm: React.Dispatch<
    React.SetStateAction<{
      supplierName: string;
      expectedDate: string;
      notes: string;
      markOrdered: boolean;
    }>
  >;
  poLines: PoDraftLine[];
  setPoLines: React.Dispatch<React.SetStateAction<PoDraftLine[]>>;
  savingPo: boolean;
  onCreatePo: (e: React.FormEvent) => void;
  onPoStatus: (poId: string, status: 'ORDERED' | 'RECEIVED' | 'CANCELLED') => void;
}

export function StockPurchasesSection({
  stocks,
  purchaseOrders,
  canWriteStocks,
  poSectionFilter,
  setPoSectionFilter,
  showPoForm,
  poForm,
  setPoForm,
  poLines,
  setPoLines,
  savingPo,
  onCreatePo,
  onPoStatus,
}: StockPurchasesSectionProps) {
  const { t } = useTranslation();
  const stockSectionById = new Map<string, StockSection>(
    stocks.map((s) => [s.id, (s.stockSection || 'KITCHEN') as StockSection]),
  );

  const poSelectableStocks =
    poSectionFilter === 'ALL'
      ? stocks
      : stocks.filter((s) => (s.stockSection || 'KITCHEN') === poSectionFilter);

  const filteredPurchaseOrders =
    poSectionFilter === 'ALL'
      ? purchaseOrders
      : purchaseOrders.filter((po) =>
          po.items.some(
            (it) => (stockSectionById.get(it.stockId) || 'KITCHEN') === poSectionFilter,
          ),
        );

  return (
    <div className="space-y-5" data-testid="purchase-orders-panel">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div className="inline-flex flex-wrap p-1 rounded-xl bg-[var(--rm-surface)] border border-[var(--rm-border)] gap-1">
          {(
            [
              { id: 'ALL', label: t('stockPurchases.allCount', { count: purchaseOrders.length }) },
              { id: 'KITCHEN', label: t('stockPurchases.kitchen') },
              { id: 'BEVERAGE', label: t('stockPurchases.beverage') },
            ] as const
          ).map((f) => (
            <button
              key={f.id}
              type="button"
              onClick={() => setPoSectionFilter(f.id)}
              className={`px-3 py-1.5 rounded-lg text-xs font-semibold cursor-pointer transition-colors ${
                poSectionFilter === f.id
                  ? 'bg-[#1D2623] dark:bg-[#1F6F5C] text-white'
                  : 'text-[var(--rm-ink-muted)] hover:text-[var(--rm-ink)]'
              }`}
            >
              {f.label}
            </button>
          ))}
        </div>
        <span className="text-xs text-[var(--rm-ink-muted)]">
          {t('stockPurchases.filterHint')}
        </span>
      </div>

      {showPoForm && canWriteStocks && (
        <form
          onSubmit={onCreatePo}
          className="bg-[var(--rm-surface)] rounded-xl border border-[var(--rm-border)] p-5 space-y-4"
        >
          <div className="flex flex-wrap items-center justify-between gap-2">
            <h2 className="text-sm font-bold text-[var(--rm-ink)]">
              {t('stockPurchases.createTitle')}
            </h2>
            <span className="text-[11px] text-[var(--rm-ink-muted)]">
              {t('stockPurchases.displayedSection')}{' '}
              <strong className="text-[var(--rm-ink)]">
                {poSectionFilter === 'BEVERAGE'
                  ? t('stockPurchases.beverage')
                  : poSectionFilter === 'KITCHEN'
                    ? t('stockPurchases.kitchen')
                    : t('stockPurchases.allSections')}
              </strong>
            </span>
          </div>
          <div className="grid grid-cols-1 sm:grid-cols-3 gap-3">
            <div>
              <label className="block text-xs font-semibold text-[var(--rm-ink)] mb-1">
                {t('stockPurchases.supplierRequired')}
              </label>
              <input
                required
                type="text"
                placeholder={t('stockPurchases.supplierPlaceholder')}
                value={poForm.supplierName}
                onChange={(e) =>
                  setPoForm({ ...poForm, supplierName: e.target.value })
                }
                className="w-full px-3 py-2 rounded-lg border border-[var(--rm-border-input)] bg-[var(--rm-surface)] text-[var(--rm-ink)] text-sm"
              />
            </div>
            <div>
              <label className="block text-xs font-semibold text-[var(--rm-ink)] mb-1">
                {t('stockPurchases.expectedDate')}
              </label>
              <input
                type="date"
                value={poForm.expectedDate}
                onChange={(e) =>
                  setPoForm({ ...poForm, expectedDate: e.target.value })
                }
                className="w-full px-3 py-2 rounded-lg border border-[var(--rm-border-input)] bg-[var(--rm-surface)] text-[var(--rm-ink)] text-sm"
              />
            </div>
            <div>
              <label className="block text-xs font-semibold text-[var(--rm-ink)] mb-1">
                {t('stockPurchases.notes')}
              </label>
              <input
                type="text"
                placeholder={t('stockPurchases.notesPlaceholder')}
                value={poForm.notes}
                onChange={(e) =>
                  setPoForm({ ...poForm, notes: e.target.value })
                }
                className="w-full px-3 py-2 rounded-lg border border-[var(--rm-border-input)] bg-[var(--rm-surface)] text-[var(--rm-ink)] text-sm"
              />
            </div>
          </div>

          <div className="space-y-2">
            <div className="flex items-center justify-between">
              <span className="text-xs font-semibold text-[var(--rm-ink)]">
                {t('stockPurchases.supplyLines')}
              </span>
              <button
                type="button"
                onClick={() => {
                  const pool =
                    poSelectableStocks.length > 0 ? poSelectableStocks : stocks;
                  if (pool.length === 0) return;
                  const st = pool[0];
                  setPoLines((prev) => [
                    ...prev,
                    {
                      stockId: st.id,
                      quantity: 5,
                      unitCostXof: st.unitCostXof || 1000,
                    },
                  ]);
                }}
                className="text-xs font-semibold text-[#1F6F5C] dark:text-[#56C0A6] hover:underline cursor-pointer"
              >
                {t('stockPurchases.addLine')}
              </button>
            </div>
            {poLines.map((line, idx) => {
              const selectedStock = stocks.find((s) => s.id === line.stockId);
              const optionsList =
                poSelectableStocks.some((s) => s.id === line.stockId)
                  ? poSelectableStocks
                  : stocks;
              return (
                <div
                  key={idx}
                  className="grid grid-cols-1 sm:grid-cols-12 gap-2 items-center"
                >
                  <select
                    value={line.stockId}
                    onChange={(e) => {
                      const st = stocks.find((s) => s.id === e.target.value);
                      setPoLines((prev) =>
                        prev.map((l, i) =>
                          i === idx
                            ? {
                                ...l,
                                stockId: e.target.value,
                                unitCostXof: st?.unitCostXof || l.unitCostXof,
                              }
                            : l,
                        ),
                      );
                    }}
                    className="sm:col-span-5 px-3 py-2 rounded-lg border border-[var(--rm-border-input)] bg-[var(--rm-surface)] text-[var(--rm-ink)] text-xs"
                  >
                    {optionsList.map((s) => (
                      <option key={s.id} value={s.id}>
                        [{s.stockSection === 'BEVERAGE' ? t('stockPurchases.beverageShort') : t('stockPurchases.kitchen')}] {s.name} ({s.unit})
                      </option>
                    ))}
                  </select>
                  <div className="sm:col-span-3 flex items-center gap-1.5">
                    <input
                      type="number"
                      min={0.001}
                      step="any"
                      inputMode="decimal"
                      value={line.quantity}
                      onChange={(e) =>
                        setPoLines((prev) =>
                          prev.map((l, i) =>
                            i === idx
                              ? { ...l, quantity: parseDecimalInput(e.target.value, 0, 0) }
                              : l,
                          ),
                        )
                      }
                      placeholder={t('stockPurchases.qtyPlaceholder')}
                      className="w-full px-3 py-2 rounded-lg border border-[var(--rm-border-input)] bg-[var(--rm-surface)] text-[var(--rm-ink)] text-xs tabular-nums"
                    />
                    <span className="px-2 py-1.5 rounded-md bg-[var(--rm-surface-muted)] border border-[var(--rm-border)] text-[11px] font-mono text-[var(--rm-ink-muted)] shrink-0">
                      {selectedStock?.unit || 'u'}
                    </span>
                  </div>
                  <input
                    type="number"
                    min={0}
                    step={1}
                    inputMode="numeric"
                    onKeyDown={(e) => preventDecimalKeyDown(e)}
                    value={line.unitCostXof}
                    onChange={(e) =>
                      setPoLines((prev) =>
                        prev.map((l, i) =>
                          i === idx
                            ? {
                                ...l,
                                unitCostXof: parseIntInput(e.target.value, 0, 0),
                              }
                            : l,
                        ),
                      )
                    }
                    placeholder={t('stockPurchases.unitCostPlaceholder')}
                    className="sm:col-span-3 px-3 py-2 rounded-lg border border-[var(--rm-border-input)] bg-[var(--rm-surface)] text-[var(--rm-ink)] text-xs tabular-nums"
                  />
                  <button
                    type="button"
                    onClick={() =>
                      setPoLines((prev) => prev.filter((_, i) => i !== idx))
                    }
                    className="sm:col-span-1 p-2 text-[#C24B4B] cursor-pointer"
                    aria-label={t('stockPurchases.removeLineAria')}
                  >
                    <Trash2 className="w-3.5 h-3.5" />
                  </button>
                </div>
              );
            })}
          </div>

          <div className="flex flex-wrap items-center justify-between gap-3 pt-2 border-t border-[var(--rm-border-subtle)]">
            <label className="inline-flex items-center gap-2 text-xs text-[var(--rm-ink)] cursor-pointer">
              <input
                type="checkbox"
                checked={poForm.markOrdered}
                onChange={(e) =>
                  setPoForm({ ...poForm, markOrdered: e.target.checked })
                }
              />
              <span>{t('stockPurchases.sendDirectly')}</span>
            </label>
            <button
              type="submit"
              disabled={savingPo}
              className="px-4 py-2 rounded-lg bg-[#1F6F5C] text-white text-xs font-semibold cursor-pointer disabled:opacity-50"
            >
              {savingPo ? t('stockPurchases.saving') : t('stockPurchases.savePo')}
            </button>
          </div>
        </form>
      )}

      <div className="bg-[var(--rm-surface)] rounded-xl border border-[var(--rm-border)] overflow-hidden">
        {filteredPurchaseOrders.length === 0 ? (
          <p className="p-8 text-center text-xs text-[var(--rm-ink-muted)]">
            {t('stockPurchases.empty')}
          </p>
        ) : (
          <div className="divide-y divide-[var(--rm-border-subtle)]">
            {filteredPurchaseOrders.map((po) => (
              <div
                key={po.id}
                className="p-5 flex flex-col md:flex-row md:items-center justify-between gap-4"
              >
                <div className="space-y-1">
                  <div className="flex items-center gap-2 flex-wrap">
                    <span className="font-mono text-sm font-bold text-[var(--rm-ink)]">
                      {po.poNumber}
                    </span>
                    <span className="text-xs font-semibold text-[var(--rm-ink)]">
                      · {po.supplierName}
                    </span>
                    <span
                      className={`inline-flex items-center gap-1.5 text-xs font-semibold ${
                        po.status === 'RECEIVED'
                          ? 'text-[#2E8A73] dark:text-[#56C0A6]'
                          : po.status === 'CANCELLED'
                            ? 'text-[#C24B4B]'
                            : po.status === 'ORDERED'
                              ? 'text-[#1F6F5C] dark:text-[#56C0A6]'
                              : 'text-[var(--rm-ink-muted)]'
                      }`}
                    >
                      <span
                        className={`w-1.5 h-1.5 rounded-full ${
                          po.status === 'RECEIVED'
                            ? 'bg-[#2E8A73]'
                            : po.status === 'CANCELLED'
                              ? 'bg-[#C24B4B]'
                              : po.status === 'ORDERED'
                                ? 'bg-[#1F6F5C]'
                                : 'bg-[var(--rm-ink-muted)]'
                        }`}
                      />
                      {po.status === 'RECEIVED'
                        ? t('stockPurchases.statusReceived')
                        : po.status === 'ORDERED'
                          ? t('stockPurchases.statusOrdered')
                          : po.status === 'CANCELLED'
                            ? t('stockPurchases.statusCancelled')
                            : t('stockPurchases.statusDraft')}
                    </span>
                  </div>
                  <p className="text-xs text-[var(--rm-ink-muted)]">
                    {po.items
                      .map((it) => `${it.quantity} ${it.unit} ${it.stockName}`)
                      .join(' · ')}
                  </p>
                  <p className="text-[11px] text-[var(--rm-ink-muted)]">
                    {t('stockPurchases.createdOn', { date: formatDateFr(po.createdAt) })}
                    {po.expectedDate ? ` · ${t('stockPurchases.expectedOn', { date: formatDateFr(po.expectedDate) })}` : ''}
                    {po.notes ? ` · ${po.notes}` : ''}
                  </p>
                </div>

                <div className="flex flex-wrap items-center gap-2 shrink-0">
                  <span className="font-extrabold text-sm text-[var(--rm-ink)] tabular-nums mr-2">
                    {formatFcfa(po.totalCostXof)}
                  </span>
                  {canWriteStocks &&
                    po.status !== 'RECEIVED' &&
                    po.status !== 'CANCELLED' && (
                      <>
                        {po.status === 'DRAFT' && (
                          <button
                            type="button"
                            onClick={() => void onPoStatus(po.id, 'ORDERED')}
                            className="inline-flex items-center gap-1 px-3 py-1.5 rounded-lg border border-[var(--rm-border)] text-xs font-semibold text-[var(--rm-ink)] hover:border-[#1F6F5C] cursor-pointer"
                          >
                            <Truck className="w-3.5 h-3.5 text-[#1F6F5C] dark:text-[#56C0A6]" />
                            <span>{t('stockPurchases.orderAction')}</span>
                          </button>
                        )}
                        <button
                          type="button"
                          data-testid={`receive-po-${po.id}`}
                          onClick={() => void onPoStatus(po.id, 'RECEIVED')}
                          className="inline-flex items-center gap-1 px-3 py-1.5 rounded-lg bg-[#2E8A73] text-white text-xs font-semibold cursor-pointer"
                        >
                          <CheckCircle2 className="w-3.5 h-3.5" />
                          <span>{t('stockPurchases.receiveAction')}</span>
                        </button>
                        <button
                          type="button"
                          onClick={() => void onPoStatus(po.id, 'CANCELLED')}
                          className="px-2.5 py-1.5 rounded-lg border border-[var(--rm-border)] text-xs font-semibold text-[#C24B4B] cursor-pointer"
                        >
                          {t('stockPurchases.cancelAction')}
                        </button>
                      </>
                    )}
                </div>
              </div>
            ))}
          </div>
        )}
      </div>
    </div>
  );
}
