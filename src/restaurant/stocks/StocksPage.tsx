import React, { useCallback, useEffect, useMemo, useState } from 'react';
import { useTranslation } from 'react-i18next';
import {
  Activity,
  AlertTriangle,
  Boxes,
  ClipboardList,
  Plus,
  RefreshCw,
  Scale,
  Settings2,
  ShoppingCart,
  Utensils,
} from 'lucide-react';
import { RestaurantLayout } from '../RestaurantLayout';
import { useAuth } from '../../app/providers/AuthProvider';
import { apiFetch } from '../../services/api';
import { useToast } from '../../components/Toast';
import { TableSkeleton } from '../../components/LoadingSkeletons';
import { LoadErrorBanner } from '../../components/LoadErrorBanner';
import { ExportCsvButton } from '../../components/ui/FilterBar';
import {
  formatDateTimeFr,
  formatFcfa,
  formatTimeFr,
  parseDecimalInput,
  parseIntInput,
  preventDecimalKeyDown,
} from '../../utils/format';
import type {
  MovementRow,
  PoDraftLine,
  StocksTab,
} from './stockTypes';
import { StockUnitField } from './StockUnitField';
import { RawCategorySelector } from './RawCategorySelector';
import { StockInventoryAuditSection } from './StockInventoryAuditSection';
import { StockPurchasesSection } from './StockPurchasesSection';
import { StockAlertsSection } from './StockAlertsSection';
import { StockControlSessionsSection } from './StockControlSessionsSection';
import {
  StockModals,
  type EditStockFormState,
  type KitchenTransferFormState,
} from './StockModals';
import {
  CommercialStocksView,
  RawConsumptionAnalyticsSection,
  RawMaterialsValuationView,
  type StockRowActions,
} from './StockManagementWorkspace';
import type {
  InventoryCount,
  KitchenStockType,
  MenuItem,
  PurchaseOrder,
  RestaurantNotification,
  StockAlertSettings,
  StockControlOverview,
  StockItem,
  StockRawCategory,
  StockSection,
  StockValuationSummary,
} from '../../types';
import { useStocksController } from './useStocksController';

export function StocksPage({ embedded = false }: { embedded?: boolean } = {}) {
  const {
    t,
    canReadMenu,
    canWriteStocks,
    activeTab,
    setActiveTab,
    rawCategoryFilter,
    setRawCategoryFilter,
    sectionFilter,
    setSectionFilter,
    commercialStationFilter,
    setCommercialStationFilter,
    movementSectionFilter,
    setMovementSectionFilter,
    poSectionFilter,
    setPoSectionFilter,
    stocks,
    rawCategories,
    menuItems,
    valuation,
    controlOverview,
    movements,
    purchaseOrders,
    loading,
    loadError,
    alertSettings,
    setAlertSettings,
    smtpPassInput,
    setSmtpPassInput,
    recentAlerts,
    showAdd,
    setShowAdd,
    showAlertConfig,
    setShowAlertConfig,
    savingAlerts,
    testingSmtp,
    dispatchingCritical,
    newStock,
    setNewStock,
    editingStock,
    setEditingStock,
    editStockForm,
    setEditStockForm,
    moveTarget,
    setMoveTarget,
    transferTarget,
    setTransferTarget,
    transferForm,
    setTransferForm,
    savingTransfer,
    reportTarget,
    setReportTarget,
    reportForm,
    setReportForm,
    moveForm,
    setMoveForm,
    showPoForm,
    poForm,
    setPoForm,
    poLines,
    setPoLines,
    savingPo,
    inventoryCounts,
    showCountForm,
    setShowCountForm,
    countSection,
    countTitle,
    setCountTitle,
    countNotes,
    setCountNotes,
    countDraftQty,
    setCountDraftQty,
    savingCount,
    validatingCountId,
    wasteTarget,
    setWasteTarget,
    wasteForm,
    setWasteForm,
    savingWaste,
    load,
    openAddFormWithMode,
    handleCreateRawCategory,
    handleCreate,
    handleUpdateStock,
    openTransferModal,
    openTransferSheet,
    handleKitchenTransfer,
    handleOpenCreatePo,
    handleCreatePo,
    handlePoStatus,
    handleReportManualDecrease,
    handleMove,
    handleOpenCountForm,
    handleSelectCountSection,
    handleSubmitInventoryCount,
    handleValidateInventoryCount,
    handleRecordWaste,
    handleSaveAlertConfig,
    handleTestSmtpEmail,
    handleDispatchCriticalSummary,
    standaloneProducts,
    rawMaterials,
    kitchenRawBulkStocks,
    kitchenControlledStocks,
    beverageComponentStocks,
    controlledStocks,
    prepStocks,
    commercialCount,
    quantifiedKitchenMetrics,
    commercialTrackedCount,
    commercialAlertsCount,
    kitchenRawBulkValueXof,
    controlledAndBeverageValueXof,
    prepValueXof,
    controlledAlertsCount,
    commercialValueXof,
    globalTotalValueXof,
    commercialBarValueXof,
    criticalItems,
    totalAlertsCount,
    rowActions,
  } = useStocksController();

  const inlineAddForm = showAdd && canWriteStocks && (
    <form
      onSubmit={handleCreate}
      className="bg-[var(--rm-surface)] rounded-xl border border-[var(--rm-border)] p-5 grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-3 items-start"
    >
      <div className="sm:col-span-2 lg:col-span-4 flex items-center justify-between gap-2 pb-1 border-b border-[var(--rm-border-subtle)]">
        <span className="text-xs font-bold text-[var(--rm-ink)]">
          Ajouter un nouvel article en stock
        </span>
        <button
          type="button"
          onClick={() => setShowAdd(false)}
          className="text-xs text-[var(--rm-ink-muted)] hover:text-[var(--rm-ink)] cursor-pointer"
        >
          Fermer
        </button>
      </div>
      <div className="sm:col-span-2 lg:col-span-4">
        <label className="block text-xs font-semibold text-[var(--rm-ink)] mb-1">
          Catégorie / Type de stock
        </label>
        <select
          data-testid="new-stock-category-mode"
          value={newStock.stockCategoryMode}
          onChange={(e) => {
            const mode = e.target.value as typeof newStock.stockCategoryMode;
            setNewStock((prev) => ({
              ...prev,
              stockCategoryMode: mode,
              manualTracking: mode === 'PREP_INGREDIENT',
              stockSection:
                mode === 'RAW_BULK_KITCHEN'
                  ? 'KITCHEN'
                  : mode === 'SELLABLE_PRODUCT' && prev.stockSection === 'KITCHEN'
                    ? 'BEVERAGE'
                    : prev.stockSection,
              sourceStockId: mode === 'CONTROLLED_COMPONENT' ? prev.sourceStockId : '',
              unit:
                mode === 'SELLABLE_PRODUCT' && prev.unit === 'kg'
                  ? 'bouteille'
                  : prev.unit,
            }));
          }}
          className="w-full px-3 py-2 rounded-lg border border-[var(--rm-border-input)] bg-[var(--rm-surface)] text-[var(--rm-ink)] text-sm font-medium"
        >
          <option value="RAW_BULK_KITCHEN">
            Stock brut cuisine · Réserve globale (non liée aux fiches plats, transférable vers stock contrôlé)
          </option>
          <option value="CONTROLLED_COMPONENT">
            Stock contrôlé (Cuisine du jour / Boissons) · Confection repas du jour & déduction auto
          </option>
          <option value="PREP_INGREDIENT">
            Ingrédient de préparation : suivi manuel (piment, huile, oignon, tomate, sel, épices)
          </option>
          <option value="SELLABLE_PRODUCT">
            Produit commercialisable (boisson / plat fini en stock lié au menu)
          </option>
        </select>
      </div>
      <div>
        <label className="block text-xs font-semibold text-[var(--rm-ink)] mb-1">
          {t('stocks.nameLabel')}
        </label>
        <input
          required
          type="text"
          placeholder={
            newStock.stockCategoryMode === 'RAW_BULK_KITCHEN'
              ? 'Ex: Sac riz 50 kg, Caisse poulets congelés...'
              : newStock.stockCategoryMode === 'PREP_INGREDIENT'
                ? "Ex: Piment, Huile d'arachide, Sel..."
                : newStock.stockCategoryMode === 'SELLABLE_PRODUCT'
                  ? 'Ex: Jus de bissap 1L, Eau minérale...'
                  : 'Ex: Poulets du jour, Filet bœuf contrôlé...'
          }
          value={newStock.name}
          onChange={(e) => setNewStock({ ...newStock, name: e.target.value })}
          className="w-full px-3 py-2 rounded-lg border border-[var(--rm-border-input)] bg-[var(--rm-surface)] text-[var(--rm-ink)] text-sm"
        />
      </div>
      <div>
        <label className="block text-xs font-semibold text-[var(--rm-ink)] mb-1">
          {t('stocks.sectionLabel')}
        </label>
        <select
          data-testid="new-stock-section"
          value={newStock.stockSection}
          disabled={newStock.stockCategoryMode === 'RAW_BULK_KITCHEN'}
          onChange={(e) => {
            const nextSec = e.target.value as StockSection;
            setNewStock({
              ...newStock,
              stockSection: nextSec,
              sourceStockId: nextSec === 'BEVERAGE' ? '' : newStock.sourceStockId,
            });
          }}
          className="w-full px-3 py-2 rounded-lg border border-[var(--rm-border-input)] bg-[var(--rm-surface)] text-[var(--rm-ink)] text-sm disabled:opacity-70"
        >
          <option value="KITCHEN">{t('stocks.sectionKitchen')}</option>
          <option value="BEVERAGE">{t('stocks.sectionBeverage')}</option>
        </select>
      </div>
      {newStock.stockCategoryMode === 'RAW_BULK_KITCHEN' && (
        <div className="sm:col-span-2">
          <RawCategorySelector
            value={newStock.rawCategory}
            onChange={(rawCategory) => setNewStock({ ...newStock, rawCategory })}
            rawCategories={rawCategories}
            onCreateCategory={handleCreateRawCategory}
            testIdPrefix="new-stock-raw-category"
          />
        </div>
      )}
      {newStock.stockCategoryMode === 'CONTROLLED_COMPONENT' &&
        newStock.stockSection === 'KITCHEN' &&
        kitchenRawBulkStocks.length > 0 && (
          <div className="sm:col-span-2">
            <label className="block text-xs font-semibold text-[var(--rm-ink)] mb-1">
              Rattacher à un stock brut d’origine (optionnel)
            </label>
            <select
              value={newStock.sourceStockId}
              onChange={(e) =>
                setNewStock({ ...newStock, sourceStockId: e.target.value })
              }
              className="w-full px-3 py-2 rounded-lg border border-[var(--rm-border-input)] bg-[var(--rm-surface)] text-[var(--rm-ink)] text-sm"
            >
              <option value="">Aucun stock brut rattaché pour l’instant</option>
              {kitchenRawBulkStocks.map((rb) => (
                <option key={rb.id} value={rb.id}>
                  {rb.rawCategory ? `[${rb.rawCategory}] ` : ''}
                  {rb.name} ({rb.quantity} {rb.unit})
                </option>
              ))}
            </select>
          </div>
        )}
      <div>
        <label className="block text-xs font-semibold text-[var(--rm-ink)] mb-1">
          {t('stocks.unitLabel')}
        </label>
        <StockUnitField
          testId="new-stock-unit"
          value={newStock.unit}
          onChange={(unit) => setNewStock({ ...newStock, unit })}
        />
      </div>
      <div>
        <label className="block text-xs font-semibold text-[var(--rm-ink)] mb-1">
          Prix d’achat unitaire (FCFA)
        </label>
        <input
          required
          type="number"
          min={0}
          step={1}
          inputMode="numeric"
          onKeyDown={(e) => preventDecimalKeyDown(e)}
          value={newStock.unitCostXof}
          onChange={(e) =>
            setNewStock({
              ...newStock,
              unitCostXof: parseIntInput(e.target.value, 0, 0),
            })
          }
          className="w-full px-3 py-2 rounded-lg border border-[var(--rm-border-input)] bg-[var(--rm-surface)] text-[var(--rm-ink)] text-sm tabular-nums"
        />
      </div>
      <div>
        <label className="block text-xs font-semibold text-[var(--rm-ink)] mb-1">
          {t('stocks.initQtyLabel')}
        </label>
        <input
          required
          type="number"
          min={0}
          step="any"
          inputMode="decimal"
          value={newStock.quantity}
          onChange={(e) =>
            setNewStock({
              ...newStock,
              quantity: parseDecimalInput(e.target.value, 0, 0),
            })
          }
          className="w-full px-3 py-2 rounded-lg border border-[var(--rm-border-input)] bg-[var(--rm-surface)] text-[var(--rm-ink)] text-sm tabular-nums"
        />
      </div>
      <div>
        <label className="block text-xs font-semibold text-[var(--rm-ink)] mb-1">
          {t('stocks.thresholdLabel')}
        </label>
        <input
          required
          type="number"
          min={0}
          step="any"
          inputMode="decimal"
          value={newStock.minThreshold}
          onChange={(e) =>
            setNewStock({
              ...newStock,
              minThreshold: parseDecimalInput(e.target.value, 0, 0),
            })
          }
          className="w-full px-3 py-2 rounded-lg border border-[var(--rm-border-input)] bg-[var(--rm-surface)] text-[var(--rm-ink)] text-sm tabular-nums"
        />
      </div>
      {newStock.stockCategoryMode === 'SELLABLE_PRODUCT' && (
        <div>
          <label className="block text-xs font-semibold text-[var(--rm-ink)] mb-1">
            Prix de vente menu (FCFA)
          </label>
          <input
            type="number"
            min={0}
            step={1}
            inputMode="numeric"
            onKeyDown={(e) => preventDecimalKeyDown(e)}
            value={newStock.priceXof}
            onChange={(e) =>
              setNewStock({
                ...newStock,
                priceXof: parseIntInput(e.target.value, 0, 0),
              })
            }
            placeholder="Optionnel"
            className="w-full px-3 py-2 rounded-lg border border-[var(--rm-border-input)] bg-[var(--rm-surface)] text-[var(--rm-ink)] text-sm tabular-nums"
          />
        </div>
      )}
      {newStock.stockCategoryMode !== 'SELLABLE_PRODUCT' && (
        <label className="sm:col-span-2 flex items-start gap-2 text-xs text-[var(--rm-ink)] pt-2">
          <input
            type="checkbox"
            checked={newStock.initialPurchase}
            onChange={(e) =>
              setNewStock({ ...newStock, initialPurchase: e.target.checked })
            }
            className="mt-0.5"
          />
          <span>
            <strong>Enregistrer le stock initial comme un achat / approvisionnement</strong>
            <span className="block text-[var(--rm-ink-muted)]">
              Crée une dépense d’approvisionnement (quantité initiale × prix d’achat).
            </span>
          </span>
        </label>
      )}
      <div className="sm:col-span-2 flex gap-2 items-end">
        <div className="flex-1 min-w-0">
          <label className="block text-xs font-semibold text-[var(--rm-ink)] mb-1">
            {t('stocks.supplierLabel')}
          </label>
          <input
            type="text"
            value={newStock.supplierName}
            onChange={(e) =>
              setNewStock({ ...newStock, supplierName: e.target.value })
            }
            className="w-full px-3 py-2 rounded-lg border border-[var(--rm-border-input)] bg-[var(--rm-surface)] text-[var(--rm-ink)] text-sm"
          />
        </div>
        <button
          type="submit"
          data-testid="submit-new-stock-btn"
          className="py-2.5 px-5 rounded-lg bg-[#1D2623] dark:bg-[#27332F] hover:bg-[#27332F] dark:hover:bg-[#2D4059] dark:border dark:border-[var(--rm-border)] text-white text-xs font-semibold cursor-pointer shrink-0"
        >
          {t('common.add')}
        </button>
      </div>
    </form>
  );

  const filteredMovements = useMemo(
    () =>
      movements.filter(
        (m) =>
          movementSectionFilter === 'ALL' ||
          (m.stockSection || 'KITCHEN') === movementSectionFilter,
      ),
    [movements, movementSectionFilter],
  );

  const content = (
    <>
      {loading ? (
        <TableSkeleton
          rows={6}
          columns={6}
          testId="stocks-loading-skeleton"
        />
      ) : (
        <div className="space-y-3.5" data-testid="stock-management-workspace">
          {loadError && <LoadErrorBanner message={loadError} onRetry={load} />}

          {/* Compact interactive overview & quick-jump strip */}
          <div
            data-testid="stocks-top-banner"
            className="rounded-xl border border-[var(--rm-border)] bg-[var(--rm-surface)] grid grid-cols-2 sm:grid-cols-3 lg:grid-cols-5 divide-y sm:divide-y-0 sm:divide-x divide-[var(--rm-border-subtle)] overflow-hidden"
          >
            <button
              type="button"
              data-testid="banner-quantified-dishes"
              onClick={() => {
                if (canReadMenu) {
                  setActiveTab('commercial');
                  setCommercialStationFilter(
                    quantifiedKitchenMetrics.count > 0 ? 'QUANTIFIED_KITCHEN' : 'ALL',
                  );
                } else {
                  setActiveTab('raw-materials');
                }
                setShowAdd(false);
              }}
              className={`px-3.5 py-2.5 text-left transition-colors cursor-pointer ${
                activeTab === 'commercial'
                  ? 'bg-[#1D2623]/5 dark:bg-[#1F6F5C]/10'
                  : 'hover:bg-[var(--rm-surface-hover)]'
              }`}
            >
              <div className="flex items-center justify-between gap-2">
                <span className="text-[11px] font-medium text-[var(--rm-ink-muted)] truncate">
                  Plats quantifiés
                </span>
                <span className="text-base font-bold text-[var(--rm-ink)] tabular-nums">
                  {quantifiedKitchenMetrics.count}
                </span>
              </div>
              <p className="text-[11px] text-[var(--rm-ink-muted)] tabular-nums truncate mt-0.5">
                {canWriteStocks
                  ? formatFcfa(quantifiedKitchenMetrics.valueXof)
                  : `${quantifiedKitchenMetrics.alerts} alerte(s)`}
                {commercialBarValueXof > 0 && canWriteStocks
                  ? ` · +${formatFcfa(commercialBarValueXof)} bar`
                  : ` · ${commercialAlertsCount} alerte(s)`}
              </p>
            </button>

            <button
              type="button"
              data-testid="banner-raw-bulk"
              onClick={() => {
                setActiveTab('raw-materials');
                setRawCategoryFilter('RAW_BULK');
                setSectionFilter('ALL');
                setShowAdd(false);
              }}
              className={`px-3.5 py-2.5 text-left transition-colors cursor-pointer ${
                activeTab === 'raw-materials' && rawCategoryFilter === 'RAW_BULK'
                  ? 'bg-[#1D2623]/5 dark:bg-[#1F6F5C]/10'
                  : 'hover:bg-[var(--rm-surface-hover)]'
              }`}
            >
              <div className="flex items-center justify-between gap-2">
                <span className="text-[11px] font-medium text-[var(--rm-ink-muted)] truncate">
                  Stock brut cuisine
                </span>
                <span className="text-base font-bold text-[var(--rm-ink)] tabular-nums">
                  {kitchenRawBulkStocks.length}
                </span>
              </div>
              <p className="text-[11px] text-[var(--rm-ink-muted)] tabular-nums truncate mt-0.5">
                {canWriteStocks ? formatFcfa(kitchenRawBulkValueXof) : 'Réserve globale'} · Non lié aux plats
              </p>
            </button>

            <button
              type="button"
              data-testid="banner-controlled"
              onClick={() => {
                setActiveTab('raw-materials');
                setRawCategoryFilter('CONTROLLED');
                setSectionFilter('ALL');
                setShowAdd(false);
              }}
              className={`px-3.5 py-2.5 text-left transition-colors cursor-pointer ${
                activeTab === 'raw-materials' && rawCategoryFilter === 'CONTROLLED'
                  ? 'bg-[#1D2623]/5 dark:bg-[#1F6F5C]/10'
                  : 'hover:bg-[var(--rm-surface-hover)]'
              }`}
            >
              <div className="flex items-center justify-between gap-2">
                <span className="text-[11px] font-medium text-[var(--rm-ink-muted)] truncate">
                  Stock contrôlé
                </span>
                <span className="text-base font-bold text-[var(--rm-ink)] tabular-nums">
                  {controlledStocks.length}
                </span>
              </div>
              <p className="text-[11px] text-[var(--rm-ink-muted)] tabular-nums truncate mt-0.5">
                {canWriteStocks ? `${formatFcfa(controlledAndBeverageValueXof)} · ` : ''}
                {kitchenControlledStocks.length} cuis. · {beverageComponentStocks.length} bar
                {controlledAlertsCount > 0 ? ` · ${controlledAlertsCount} al.` : ''}
              </p>
            </button>

            <button
              type="button"
              data-testid="banner-preparation"
              onClick={() => {
                setActiveTab('raw-materials');
                setRawCategoryFilter('PREPARATION');
                setSectionFilter('ALL');
                setShowAdd(false);
              }}
              className={`px-3.5 py-2.5 text-left transition-colors cursor-pointer ${
                activeTab === 'raw-materials' && rawCategoryFilter === 'PREPARATION'
                  ? 'bg-[#1D2623]/5 dark:bg-[#1F6F5C]/10'
                  : 'hover:bg-[var(--rm-surface-hover)]'
              }`}
            >
              <div className="flex items-center justify-between gap-2">
                <span className="text-[11px] font-medium text-[var(--rm-ink-muted)] truncate">
                  Prép. manuelle
                </span>
                <span className="text-base font-bold text-[var(--rm-ink)] tabular-nums">
                  {prepStocks.length}
                </span>
              </div>
              <p className="text-[11px] text-[var(--rm-ink-muted)] tabular-nums truncate mt-0.5">
                {canWriteStocks ? `${formatFcfa(prepValueXof)} · ` : ''}Suivi manuel
              </p>
            </button>

            <button
              type="button"
              data-testid="banner-global-total"
              onClick={() => {
                setActiveTab('raw-materials');
                setRawCategoryFilter('ALL');
                setSectionFilter('ALL');
                setShowAdd(false);
              }}
              className="col-span-2 sm:col-span-1 px-3.5 py-2.5 text-left transition-colors cursor-pointer hover:bg-[var(--rm-surface-hover)]"
            >
              <div className="flex items-center justify-between gap-2">
                <span className="text-[11px] font-medium text-[var(--rm-ink-muted)] truncate">
                  Valeur globale
                </span>
                <span className="text-base font-bold text-[#1F6F5C] dark:text-[#56C0A6] tabular-nums whitespace-nowrap">
                  {canWriteStocks
                    ? formatFcfa(globalTotalValueXof)
                    : `${rawMaterials.length + commercialTrackedCount} réf.`}
                </span>
              </div>
              <p className="text-[11px] text-[var(--rm-ink-muted)] tabular-nums truncate mt-0.5">
                {rawMaterials.length + commercialTrackedCount} réf. suivies · {totalAlertsCount} alerte(s)
              </p>
            </button>
          </div>

          {/* Critical banner outside Mouvements & Inventaire tab: slim 1-line link */}
          {activeTab !== 'movements-counts' &&
            criticalItems.length > 0 &&
            !showAlertConfig && (
              <div className="rounded-xl border border-red-200 dark:border-red-900/60 bg-red-50/70 dark:bg-red-950/25 px-3.5 py-2 flex flex-wrap items-center justify-between gap-2 text-xs">
                <span className="inline-flex items-center gap-2 font-semibold text-[var(--rm-ink)]">
                  <AlertTriangle className="w-3.5 h-3.5 text-[#C24B4B] shrink-0" />
                  <span>
                    {criticalItems.length} critique(s) :{' '}
                    <span className="font-normal text-[var(--rm-ink-muted)]">
                      {criticalItems
                        .slice(0, 4)
                        .map((c) => `${c.name} (${c.quantity} ${c.unit})`)
                        .join(' · ')}
                      {criticalItems.length > 4
                        ? ` (+${criticalItems.length - 4})`
                        : ''}
                    </span>
                  </span>
                </span>
                <button
                  type="button"
                  onClick={() => setActiveTab('movements-counts')}
                  className="font-semibold text-[#C24B4B] hover:underline cursor-pointer whitespace-nowrap shrink-0"
                >
                  Alertes & inventaire →
                </button>
              </div>
            )}

          {showAlertConfig && activeTab !== 'movements-counts' && (
            <StockAlertsSection
              alertSettings={alertSettings}
              setAlertSettings={setAlertSettings}
              criticalItems={criticalItems}
              canWriteStocks={canWriteStocks}
              showAlertConfig={showAlertConfig}
              setShowAlertConfig={setShowAlertConfig}
              smtpPassInput={smtpPassInput}
              setSmtpPassInput={setSmtpPassInput}
              savingAlerts={savingAlerts}
              testingSmtp={testingSmtp}
              dispatchingCritical={dispatchingCritical}
              onSaveAlertConfig={handleSaveAlertConfig}
              onTestSmtpEmail={handleTestSmtpEmail}
              onDispatchCriticalSummary={() => void handleDispatchCriticalSummary()}
            />
          )}

          {/* Top-Level Navigation Bar */}
          <div className="flex items-center justify-between gap-2 flex-wrap">
            <div className="inline-flex items-center p-1 rounded-xl bg-[var(--rm-surface)] border border-[var(--rm-border)] gap-1 overflow-x-auto max-w-full">
              {canReadMenu && (
                <button
                  type="button"
                  data-testid="stocks-tab-commercial"
                  onClick={() => {
                    setActiveTab('commercial');
                    setShowAdd(false);
                  }}
                  className={`inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg text-xs font-semibold cursor-pointer transition-colors whitespace-nowrap shrink-0 ${
                    activeTab === 'commercial'
                      ? 'bg-[#1D2623] dark:bg-[#1F6F5C] text-white'
                      : 'text-[var(--rm-ink-muted)] hover:text-[var(--rm-ink)]'
                  }`}
                >
                  <Utensils className="w-3.5 h-3.5" />
                  <span>{t('uiMenus.stocksTabs.commercial', { count: commercialCount })}</span>
                </button>
              )}

              <button
                type="button"
                data-testid="stocks-tab-raw"
                onClick={() => {
                  setActiveTab('raw-materials');
                  setShowAdd(false);
                }}
                className={`inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg text-xs font-semibold cursor-pointer transition-colors whitespace-nowrap shrink-0 ${
                  activeTab === 'raw-materials'
                    ? 'bg-[#1D2623] dark:bg-[#1F6F5C] text-white'
                    : 'text-[var(--rm-ink-muted)] hover:text-[var(--rm-ink)]'
                }`}
              >
                <Boxes className="w-3.5 h-3.5" />
                <span>{t('uiMenus.stocksTabs.rawMaterials', { count: rawMaterials.length })}</span>
              </button>

              <button
                type="button"
                data-testid="stocks-tab-control-sessions"
                onClick={() => {
                  setActiveTab('control-sessions');
                  setShowAdd(false);
                }}
                className={`inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg text-xs font-semibold cursor-pointer transition-colors whitespace-nowrap shrink-0 ${
                  activeTab === 'control-sessions'
                    ? 'bg-[#1D2623] dark:bg-[#1F6F5C] text-white'
                    : 'text-[var(--rm-ink-muted)] hover:text-[var(--rm-ink)]'
                }`}
              >
                <ClipboardList className="w-3.5 h-3.5" />
                <span>
                  Sessions contrôle{controlOverview?.activeSession ? ' · En cours' : ''}
                </span>
              </button>

              {canWriteStocks && (
                <button
                  type="button"
                  data-testid="stocks-tab-po"
                  onClick={() => {
                    setActiveTab('purchases');
                    setShowAdd(false);
                  }}
                  className={`inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg text-xs font-semibold cursor-pointer transition-colors whitespace-nowrap shrink-0 ${
                    activeTab === 'purchases'
                      ? 'bg-[#1D2623] dark:bg-[#1F6F5C] text-white'
                      : 'text-[var(--rm-ink-muted)] hover:text-[var(--rm-ink)]'
                  }`}
                >
                  <ShoppingCart className="w-3.5 h-3.5" />
                  <span>{t('uiMenus.stocksTabs.purchases', { count: purchaseOrders.length })}</span>
                </button>
              )}

              <button
                type="button"
                data-testid="stocks-tab-counts"
                onClick={() => {
                  setActiveTab('movements-counts');
                  setShowAdd(false);
                }}
                className={`inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg text-xs font-semibold cursor-pointer transition-colors whitespace-nowrap shrink-0 ${
                  activeTab === 'movements-counts'
                    ? 'bg-[#1D2623] dark:bg-[#1F6F5C] text-white'
                    : 'text-[var(--rm-ink-muted)] hover:text-[var(--rm-ink)]'
                }`}
              >
                <Activity className="w-3.5 h-3.5" />
                <span>
                  {t('uiMenus.stocksTabs.movementsCounts')}
                  {canWriteStocks ? ` (${inventoryCounts.length})` : ''}
                </span>
              </button>
            </div>

            <button
              type="button"
              onClick={load}
              className="inline-flex items-center gap-1.5 rounded-lg border border-[var(--rm-border)] bg-[var(--rm-surface)] px-2.5 py-1.5 text-xs font-semibold text-[var(--rm-ink-muted)] hover:text-[var(--rm-ink)] cursor-pointer whitespace-nowrap shrink-0"
            >
              <RefreshCw className="w-3.5 h-3.5" />
              <span>Actualiser</span>
            </button>
          </div>

          {activeTab === 'commercial' && canReadMenu && (
            <CommercialStocksView
              menuItems={menuItems}
              stockItems={stocks}
              standaloneProducts={standaloneProducts}
              stationFilter={commercialStationFilter}
              setStationFilter={setCommercialStationFilter}
              actions={rowActions}
              onReload={load}
              onOpenAddCommercial={() => openAddFormWithMode('SELLABLE_PRODUCT')}
              addFormSlot={inlineAddForm}
            />
          )}

          {activeTab === 'raw-materials' && (
            <RawMaterialsValuationView
              rawMaterials={rawMaterials}
              commercialValueXof={commercialValueXof}
              valuation={valuation}
              rawCategories={rawCategories}
              categoryFilter={rawCategoryFilter}
              setCategoryFilter={setRawCategoryFilter}
              sectionFilter={sectionFilter}
              setSectionFilter={setSectionFilter}
              actions={rowActions}
              onOpenAddRaw={(defaultMode) => openAddFormWithMode(defaultMode)}
              onOpenTransferSheet={openTransferSheet}
              addFormSlot={inlineAddForm}
            />
          )}

          {activeTab === 'control-sessions' && (
            <StockControlSessionsSection
              overview={controlOverview}
              rawBulkStocks={kitchenRawBulkStocks}
              controlledKitchenStocks={controlledStocks.filter(
                (s) => (s.stockSection || 'KITCHEN') === 'KITCHEN',
              )}
              rawCategories={rawCategories}
              onCreateRawCategory={handleCreateRawCategory}
              canWriteStocks={canWriteStocks}
              onReload={load}
            />
          )}

          {activeTab === 'purchases' && canWriteStocks && (
            <StockPurchasesSection
              stocks={stocks}
              purchaseOrders={purchaseOrders}
              canWriteStocks={canWriteStocks}
              poSectionFilter={poSectionFilter}
              setPoSectionFilter={setPoSectionFilter}
              showPoForm={showPoForm}
              poForm={poForm}
              setPoForm={setPoForm}
              poLines={poLines}
              setPoLines={setPoLines}
              savingPo={savingPo}
              onCreatePo={handleCreatePo}
              onPoStatus={handlePoStatus}
            />
          )}

          {activeTab === 'movements-counts' && (
            <div className="space-y-6">
              <StockAlertsSection
                alertSettings={alertSettings}
                setAlertSettings={setAlertSettings}
                criticalItems={criticalItems}
                canWriteStocks={canWriteStocks}
                showAlertConfig={showAlertConfig}
                setShowAlertConfig={setShowAlertConfig}
                smtpPassInput={smtpPassInput}
                setSmtpPassInput={setSmtpPassInput}
                savingAlerts={savingAlerts}
                testingSmtp={testingSmtp}
                dispatchingCritical={dispatchingCritical}
                onSaveAlertConfig={handleSaveAlertConfig}
                onTestSmtpEmail={handleTestSmtpEmail}
                onDispatchCriticalSummary={() => void handleDispatchCriticalSummary()}
              />

              {canWriteStocks && (
                <div className="space-y-3">
                  <div className="flex flex-wrap items-center justify-between gap-2">
                    <div>
                      <h2 className="text-sm font-bold text-[var(--rm-ink)]">
                        Inventaires physiques
                      </h2>
                      <p className="text-xs text-[var(--rm-ink-muted)]">
                        Comparez le stock physique compté avec le stock théorique et validez l’écart.
                      </p>
                    </div>
                    <button
                      type="button"
                      onClick={handleOpenCountForm}
                      className="inline-flex items-center gap-1.5 px-3.5 py-2 rounded-lg bg-[#1D2623] dark:bg-[#1F6F5C] text-white text-xs font-semibold cursor-pointer whitespace-nowrap shrink-0"
                    >
                      <Scale className="w-3.5 h-3.5" />
                      <span>
                        {showCountForm
                          ? 'Fermer la saisie'
                          : 'Nouveau comptage physique'}
                      </span>
                    </button>
                  </div>

                  <StockInventoryAuditSection
                    stocks={stocks}
                    inventoryCounts={inventoryCounts}
                    canWriteStocks={canWriteStocks}
                    showCountForm={showCountForm}
                    setShowCountForm={setShowCountForm}
                    countSection={countSection}
                    onSelectCountSection={handleSelectCountSection}
                    countTitle={countTitle}
                    setCountTitle={setCountTitle}
                    countNotes={countNotes}
                    setCountNotes={setCountNotes}
                    countDraftQty={countDraftQty}
                    setCountDraftQty={setCountDraftQty}
                    savingCount={savingCount}
                    onSubmitCount={handleSubmitInventoryCount}
                    validatingCountId={validatingCountId}
                    onValidateCount={handleValidateInventoryCount}
                  />
                </div>
              )}

              <div className="grid grid-cols-1 lg:grid-cols-2 gap-6">
                <div className="bg-[var(--rm-surface)] rounded-xl border border-[var(--rm-border)] p-5 space-y-4">
                  <div className="flex flex-wrap items-center justify-between gap-2">
                    <h2 className="text-sm font-bold text-[var(--rm-ink)]">
                      {t('stocks.recentMovementsTitle')}
                    </h2>
                    <select
                      aria-label="Filtrer les mouvements par section"
                      value={movementSectionFilter}
                      onChange={(e) =>
                        setMovementSectionFilter(
                          e.target.value as 'ALL' | StockSection,
                        )
                      }
                      className="rounded-lg border border-[var(--rm-border-input)] bg-[var(--rm-surface)] px-2.5 py-1 text-xs text-[var(--rm-ink)]"
                    >
                      <option value="ALL">Cuisine & Bar</option>
                      <option value="KITCHEN">Cuisine</option>
                      <option value="BEVERAGE">Bar / Boissons</option>
                    </select>
                  </div>

                  {filteredMovements.length === 0 ? (
                    <p className="text-xs text-[var(--rm-ink-muted)] py-4 text-center">
                      {t('stocks.noMovementsYet')}
                    </p>
                  ) : (
                    <div className="divide-y divide-[var(--rm-border-subtle)] text-xs max-h-[420px] overflow-y-auto">
                      {filteredMovements.map((m) => (
                        <div
                          key={m.id}
                          className="flex items-center justify-between py-2.5 gap-3"
                        >
                          <div className="min-w-0">
                            <span className="font-semibold text-[var(--rm-ink)]">
                              {m.stockName}
                            </span>
                            <span className="ml-1.5 text-[11px] text-[var(--rm-ink-muted)]">
                              · {m.stockSection === 'BEVERAGE' ? 'Boissons' : 'Cuisine'}
                            </span>
                            {m.movementType === 'AUTO_ORDER' && (
                              <span className="ml-1.5 text-[11px] font-semibold text-[#1F6F5C] dark:text-[#56C0A6]">
                                · {t('stocks.autoOrderBadge')}
                              </span>
                            )}
                            {m.movementType === 'WASTE' && m.wasteCategory && (
                              <span className="ml-1.5 text-[11px] font-semibold text-[#C24B4B]">
                                ·{' '}
                                {m.wasteCategory === 'EXPIRED'
                                  ? 'Péremption'
                                  : m.wasteCategory === 'COMPLIMENTARY'
                                    ? 'Offert'
                                    : 'Casse'}
                              </span>
                            )}
                            <p className="text-[11px] text-[var(--rm-ink-muted)] truncate">
                              {m.reason}
                            </p>
                          </div>
                          <div className="flex items-center gap-3 tabular-nums shrink-0">
                            <span
                              className={`font-bold ${
                                m.quantityDelta >= 0
                                  ? 'text-[#2E8A73] dark:text-[#56C0A6]'
                                  : 'text-[#C24B4B]'
                              }`}
                            >
                              {m.quantityDelta >= 0
                                ? `+${m.quantityDelta}`
                                : m.quantityDelta}
                              {m.stockUnit ? ` ${m.stockUnit}` : ''}
                            </span>
                            <span className="text-[var(--rm-ink-muted)]">
                              {formatTimeFr(m.createdAt)}
                            </span>
                          </div>
                        </div>
                      ))}
                    </div>
                  )}
                </div>

                <div className="space-y-6">
                  <RawConsumptionAnalyticsSection
                    rawMaterials={rawMaterials}
                    movements={movements}
                    purchaseOrders={purchaseOrders}
                  />

                  {canWriteStocks && (
                    <div className="bg-[var(--rm-surface)] rounded-xl border border-[var(--rm-border)] p-5 space-y-3">
                      <h2 className="text-sm font-bold text-[var(--rm-ink)]">
                        {t('stocks.recentAlertsTitle')}
                      </h2>
                      {recentAlerts.length === 0 ? (
                        <p className="text-xs text-[var(--rm-ink-muted)]">
                          {t('stocks.noAlertsYet')}
                        </p>
                      ) : (
                        <div className="divide-y divide-[var(--rm-border-subtle)] text-xs">
                          {recentAlerts.map((al) => (
                            <div key={al.id} className="py-2.5 space-y-1">
                              <div className="flex items-center justify-between gap-2">
                                <span className="font-bold text-[var(--rm-ink)]">
                                  {al.title}
                                </span>
                                <span className="text-[11px] text-[var(--rm-ink-muted)] tabular-nums shrink-0">
                                  {formatDateTimeFr(al.createdAt)}
                                </span>
                              </div>
                              <p className="text-[var(--rm-ink-muted)]">{al.message}</p>
                              <div className="flex flex-wrap items-center justify-between gap-2 text-[11px]">
                                <span
                                  className={`font-semibold ${
                                    al.emailStatus === 'SENT'
                                      ? 'text-[#2E8A73] dark:text-[#56C0A6]'
                                      : al.emailStatus === 'FAILED'
                                        ? 'text-[#C24B4B]'
                                        : al.emailStatus === 'QUEUED_NO_SMTP'
                                          ? 'text-[#D97706]'
                                          : 'text-[var(--rm-ink-muted)]'
                                  }`}
                                >
                                  {t(`stocks.emailStatuses.${al.emailStatus}`, {
                                    defaultValue: al.emailStatus,
                                  })}
                                  {al.emailRecipients ? ` → ${al.emailRecipients}` : ''}
                                </span>
                                <span
                                  className={
                                    al.isRead
                                      ? 'text-[var(--rm-ink-muted)]'
                                      : 'font-semibold text-[#1F6F5C] dark:text-[#56C0A6]'
                                  }
                                >
                                  {al.isRead
                                    ? t('stocks.readState')
                                    : t('stocks.unreadState')}
                                </span>
                              </div>
                            </div>
                          ))}
                        </div>
                      )}
                    </div>
                  )}
                </div>
              </div>
            </div>
          )}
        </div>
      )}

      {reportTarget && (
        <div className="fixed inset-0 z-50 bg-[#0F1413]/70 flex items-center justify-center p-4">
          <form
            onSubmit={handleReportManualDecrease}
            className="bg-[var(--rm-surface)] rounded-2xl border border-[var(--rm-border)] max-w-md w-full p-6 space-y-4"
          >
            <h3 className="text-base font-bold text-[var(--rm-ink)]">
              Signaler une baisse — {reportTarget.name}
            </h3>
            <p className="text-xs text-[var(--rm-ink-muted)]">
              Déclarez la quantité réellement constatée par la cuisine. Aucune consommation de recette ne sera calculée.
            </p>
            <label className="block text-xs font-semibold text-[var(--rm-ink)]">
              Quantité observée ({reportTarget.unit})
              <input
                required
                type="number"
                min={0.001}
                step="any"
                inputMode="decimal"
                value={reportForm.quantity}
                onChange={(e) =>
                  setReportForm({
                    ...reportForm,
                    quantity: parseDecimalInput(e.target.value, 0, 0),
                  })
                }
                className="mt-1 w-full px-3 py-2 rounded-lg border border-[var(--rm-border-input)] bg-[var(--rm-surface)] text-sm tabular-nums"
              />
            </label>
            <label className="block text-xs font-semibold text-[var(--rm-ink)]">
              Observation / motif
              <textarea
                required
                value={reportForm.reason}
                onChange={(e) =>
                  setReportForm({ ...reportForm, reason: e.target.value })
                }
                className="mt-1 w-full px-3 py-2 rounded-lg border border-[var(--rm-border-input)] bg-[var(--rm-surface)] text-sm"
                rows={3}
                placeholder="Ex. baisse constatée pendant la préparation"
              />
            </label>
            <div className="flex gap-2">
              <button
                type="button"
                onClick={() => setReportTarget(null)}
                className="flex-1 py-2 rounded-lg border border-[var(--rm-border-input)] text-xs cursor-pointer"
              >
                Annuler
              </button>
              <button
                type="submit"
                className="flex-1 py-2 rounded-lg bg-[#1F6F5C] text-white text-xs font-semibold cursor-pointer"
              >
                Enregistrer la baisse
              </button>
            </div>
          </form>
        </div>
      )}

      <StockModals
        editingStock={editingStock}
        editStockForm={editStockForm}
        setEditStockForm={setEditStockForm}
        onCloseEditStock={() => setEditingStock(null)}
        onUpdateStock={handleUpdateStock}
        moveTarget={moveTarget}
        moveForm={moveForm}
        setMoveForm={setMoveForm}
        onCloseMoveTarget={() => setMoveTarget(null)}
        onMove={handleMove}
        wasteTarget={wasteTarget}
        wasteForm={wasteForm}
        setWasteForm={setWasteForm}
        savingWaste={savingWaste}
        onCloseWasteTarget={() => setWasteTarget(null)}
        onRecordWaste={handleRecordWaste}
        transferTarget={transferTarget}
        transferForm={transferForm}
        setTransferForm={setTransferForm}
        onChangeTransferTarget={(st) =>
          openTransferModal(
            st,
            st.kitchenStockType === 'RAW_BULK'
              ? 'RAW_TO_CONTROLLED'
              : 'CONTROLLED_TO_RAW',
          )
        }
        kitchenComponentStocks={rawMaterials.filter(
          (s) => (s.stockSection || 'KITCHEN') === 'KITCHEN',
        )}
        rawCategories={rawCategories}
        onCreateRawCategory={handleCreateRawCategory}
        savingTransfer={savingTransfer}
        onCloseTransfer={() => setTransferTarget(null)}
        onTransfer={handleKitchenTransfer}
      />
    </>
  );

  const headerActions = (
    <div className="flex flex-wrap items-center gap-2">
      {canWriteStocks && (
        <button
          type="button"
          onClick={() => setShowAlertConfig((v) => !v)}
          className="inline-flex items-center gap-1.5 px-3 py-2 rounded-lg border border-[var(--rm-border)] bg-[var(--rm-surface)] text-xs font-semibold text-[var(--rm-ink)] hover:bg-[var(--rm-surface-hover)] cursor-pointer transition-colors whitespace-nowrap shrink-0"
        >
          <Settings2 className="w-4 h-4 text-[#1F6F5C] dark:text-[#56C0A6]" />
          <span>{t('pages.autoAlertsBtn')}</span>
        </button>
      )}
      {canWriteStocks &&
        (activeTab === 'commercial' || activeTab === 'raw-materials') && (
          <button
            type="button"
            onClick={() => {
              if (showAdd) {
                setShowAdd(false);
              } else {
                openAddFormWithMode(
                  activeTab === 'commercial'
                    ? 'SELLABLE_PRODUCT'
                    : 'CONTROLLED_COMPONENT',
                );
              }
            }}
            className="inline-flex items-center gap-1.5 px-4 py-2 rounded-lg bg-[#1F6F5C] hover:bg-[#185849] text-white text-xs font-semibold cursor-pointer whitespace-nowrap shrink-0"
          >
            <Plus className="w-4 h-4" />
            <span>{t('pages.newIngredientBtn')}</span>
          </button>
        )}
      {canWriteStocks && activeTab === 'purchases' && (
        <button
          type="button"
          data-testid="new-po-btn"
          onClick={handleOpenCreatePo}
          className="inline-flex items-center gap-1.5 px-4 py-2 rounded-lg bg-[#1F6F5C] hover:bg-[#185849] text-white text-xs font-semibold cursor-pointer whitespace-nowrap shrink-0"
        >
          <Plus className="w-4 h-4" />
          <span>Nouveau bon de commande</span>
        </button>
      )}
      {canWriteStocks && activeTab === 'movements-counts' && (
        <button
          type="button"
          data-testid="new-inventory-count-btn"
          onClick={handleOpenCountForm}
          className="inline-flex items-center gap-1.5 px-4 py-2 rounded-lg bg-[#1F6F5C] hover:bg-[#185849] text-white text-xs font-semibold cursor-pointer whitespace-nowrap shrink-0"
        >
          <Plus className="w-4 h-4" />
          <span>Nouvelle session de comptage</span>
        </button>
      )}
      <ExportCsvButton
        entity="stocks"
        label="Export CSV"
        className="h-9"
      />
    </div>
  );

  if (embedded) {
    return (
      <div className="space-y-4">
        <div className="flex flex-wrap items-center justify-end gap-2">
          {headerActions}
        </div>
        {content}
      </div>
    );
  }

  return (
    <RestaurantLayout
      title={t('pages.stocksTitle')}
      onRealtimeEvent={load}
      actions={headerActions}
    >
      {content}
    </RestaurantLayout>
  );
}

