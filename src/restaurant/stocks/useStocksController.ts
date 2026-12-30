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

export function useStocksController() {
  const { t } = useTranslation();
  const { notify } = useToast();
  const { can } = useAuth();
  const canReadMenu = can('menu:read');
  const canWriteStocks = can('stocks:write');
  const canReportManualDecrease = can('stocks:report-decrease');

  const [activeTab, setActiveTab] = useState<StocksTab>(() =>
    canWriteStocks && canReadMenu ? 'commercial' : 'raw-materials',
  );
  const [rawCategoryFilter, setRawCategoryFilter] = useState<
    'ALL' | 'RAW_BULK' | 'CONTROLLED' | 'PREPARATION'
  >('ALL');
  const [sectionFilter, setSectionFilter] = useState<'ALL' | StockSection>('ALL');
  const [commercialStationFilter, setCommercialStationFilter] = useState<
    'ALL' | 'QUANTIFIED_KITCHEN' | 'KITCHEN' | 'BAR'
  >('ALL');
  const [movementSectionFilter, setMovementSectionFilter] = useState<
    'ALL' | StockSection
  >('ALL');
  const [poSectionFilter, setPoSectionFilter] = useState<'ALL' | StockSection>('ALL');

  const [stocks, setStocks] = useState<StockItem[]>([]);
  const [rawCategories, setRawCategories] = useState<StockRawCategory[]>([]);
  const [menuItems, setMenuItems] = useState<MenuItem[]>([]);
  const [valuation, setValuation] = useState<StockValuationSummary | null>(null);
  const [controlOverview, setControlOverview] = useState<StockControlOverview | null>(null);
  const [movements, setMovements] = useState<MovementRow[]>([]);
  const [purchaseOrders, setPurchaseOrders] = useState<PurchaseOrder[]>([]);
  const [loading, setLoading] = useState(true);
  const [loadError, setLoadError] = useState<string | null>(null);
  const [alertSettings, setAlertSettings] = useState<StockAlertSettings | null>(
    null,
  );
  const [smtpPassInput, setSmtpPassInput] = useState('');
  const [recentAlerts, setRecentAlerts] = useState<RestaurantNotification[]>([]);

  const [showAdd, setShowAdd] = useState(false);
  const [showAlertConfig, setShowAlertConfig] = useState(false);
  const [savingAlerts, setSavingAlerts] = useState(false);
  const [testingSmtp, setTestingSmtp] = useState(false);
  const [dispatchingCritical, setDispatchingCritical] = useState(false);

  const [newStock, setNewStock] = useState<{
    name: string;
    unit: string;
    stockSection: StockSection;
    stockCategoryMode:
      | 'RAW_BULK_KITCHEN'
      | 'CONTROLLED_COMPONENT'
      | 'PREP_INGREDIENT'
      | 'SELLABLE_PRODUCT';
    rawCategory: string;
    priceXof: number;
    quantity: number;
    minThreshold: number;
    unitCostXof: number;
    supplierName: string;
    manualTracking: boolean;
    initialPurchase: boolean;
    sourceStockId: string;
  }>({
    name: '',
    unit: 'kg',
    stockSection: 'KITCHEN',
    stockCategoryMode: 'CONTROLLED_COMPONENT',
    rawCategory: '',
    priceXof: 0,
    quantity: 10,
    minThreshold: 5,
    unitCostXof: 2000,
    supplierName: '',
    manualTracking: false,
    initialPurchase: true,
    sourceStockId: '',
  });

  const [editingStock, setEditingStock] = useState<StockItem | null>(null);
  const [editStockForm, setEditStockForm] = useState<EditStockFormState>({
    name: '',
    unit: 'kg',
    stockSection: 'KITCHEN',
    minThreshold: 5,
    unitCostXof: 2000,
    supplierName: '',
    manualTracking: false,
    kitchenStockType: 'CONTROLLED',
    rawCategory: '',
  });
  const [confirmDeleteStockId, setConfirmDeleteStockId] = useState<string | null>(
    null,
  );

  const [moveTarget, setMoveTarget] = useState<StockItem | null>(null);
  const [transferTarget, setTransferTarget] = useState<StockItem | null>(null);
  const [transferForm, setTransferForm] = useState<KitchenTransferFormState>({
    direction: 'RAW_TO_CONTROLLED',
    targetStockId: '',
    quantity: 1,
    unit: 'kg',
    reason: '',
    createControlledIfMissing: true,
    createRawIfMissing: false,
    rawCategory: '',
    rawCategoryFilter: 'ALL',
    newRawStockName: '',
  });
  const [savingTransfer, setSavingTransfer] = useState(false);

  const [reportTarget, setReportTarget] = useState<StockItem | null>(null);
  const [reportForm, setReportForm] = useState({ quantity: 1, reason: '' });
  const [moveForm, setMoveForm] = useState({
    movementType: 'IN',
    quantity: 5,
    reason: '',
  });

  const [showPoForm, setShowPoForm] = useState(false);
  const [poForm, setPoForm] = useState({
    supplierName: '',
    expectedDate: '',
    notes: '',
    markOrdered: true,
  });
  const [poLines, setPoLines] = useState<PoDraftLine[]>([]);
  const [savingPo, setSavingPo] = useState(false);

  const [inventoryCounts, setInventoryCounts] = useState<InventoryCount[]>([]);
  const [showCountForm, setShowCountForm] = useState(false);
  const [countSection, setCountSection] = useState<'ALL' | StockSection>('ALL');
  const [countTitle, setCountTitle] = useState('');
  const [countNotes, setCountNotes] = useState('');
  const [countDraftQty, setCountDraftQty] = useState<Record<string, string>>({});
  const [savingCount, setSavingCount] = useState(false);
  const [validatingCountId, setValidatingCountId] = useState<string | null>(null);

  const [wasteTarget, setWasteTarget] = useState<StockItem | null>(null);
  const [wasteForm, setWasteForm] = useState<{
    wasteCategory: 'EXPIRED' | 'BROKEN' | 'COMPLIMENTARY';
    quantity: number;
    reason: string;
  }>({
    wasteCategory: 'EXPIRED',
    quantity: 1,
    reason: '',
  });
  const [savingWaste, setSavingWaste] = useState(false);

  const load = useCallback(() => {
    setLoadError(null);
    Promise.all([
      apiFetch<{
        stocks: StockItem[];
        movements: MovementRow[];
        valuation?: StockValuationSummary;
        rawCategories?: StockRawCategory[];
      }>('/api/restaurant/stocks'),
      canReadMenu
        ? apiFetch<{ items: MenuItem[] }>('/api/restaurant/menu')
        : Promise.resolve({ items: [] as MenuItem[] }),
      canWriteStocks
        ? apiFetch<{
            settings: StockAlertSettings;
            recentAlerts: RestaurantNotification[];
          }>('/api/restaurant/stocks/alerts/config')
        : Promise.resolve({
            settings: null,
            recentAlerts: [] as RestaurantNotification[],
          }),
      canWriteStocks
        ? apiFetch<{ purchaseOrders: PurchaseOrder[] }>(
            '/api/restaurant/purchase-orders',
          )
        : Promise.resolve({ purchaseOrders: [] as PurchaseOrder[] }),
      canWriteStocks
        ? apiFetch<{ counts: InventoryCount[] }>(
            '/api/restaurant/inventory-counts',
          )
        : Promise.resolve({ counts: [] as InventoryCount[] }),
      apiFetch<StockControlOverview>('/api/restaurant/stock-control-sessions'),
    ])
      .then(([s, m, a, po, cnt, scs]) => {
        setStocks(s.stocks);
        setRawCategories(s.rawCategories ?? []);
        setValuation(s.valuation ?? null);
        setMovements(s.movements);
        setMenuItems(m.items || []);
        setAlertSettings(a.settings);
        setRecentAlerts(a.recentAlerts);
        setPurchaseOrders(po.purchaseOrders);
        setInventoryCounts(cnt.counts);
        setControlOverview(scs);
      })
      .catch((err) => {
        setLoadError(
          err instanceof Error
            ? err.message
            : 'Erreur lors du chargement des stocks.',
        );
      })
      .finally(() => setLoading(false));
  }, [canReadMenu, canWriteStocks]);

  useEffect(() => {
    if (!canReadMenu && activeTab === 'commercial') {
      setActiveTab('raw-materials');
    }
  }, [activeTab, canReadMenu]);

  useEffect(() => {
    load();
    const pollTimer = window.setInterval(() => load(), 20000);
    return () => window.clearInterval(pollTimer);
  }, [load]);

  const openAddFormWithMode = (
    mode:
      | 'RAW_BULK_KITCHEN'
      | 'CONTROLLED_COMPONENT'
      | 'PREP_INGREDIENT'
      | 'SELLABLE_PRODUCT',
  ) => {
    setNewStock({
      name: '',
      unit: mode === 'SELLABLE_PRODUCT' ? 'bouteille' : 'kg',
      stockSection:
        mode === 'RAW_BULK_KITCHEN'
          ? 'KITCHEN'
          : mode === 'SELLABLE_PRODUCT'
            ? 'BEVERAGE'
            : sectionFilter === 'BEVERAGE'
              ? 'BEVERAGE'
              : 'KITCHEN',
      stockCategoryMode: mode,
      rawCategory: '',
      priceXof: 0,
      quantity: 10,
      minThreshold: 5,
      unitCostXof: 2000,
      supplierName: '',
      manualTracking: mode === 'PREP_INGREDIENT',
      initialPurchase: mode !== 'SELLABLE_PRODUCT',
      sourceStockId: '',
    });
    setShowAdd(true);
  };

  const handleCreateRawCategory = async (name: string): Promise<string | null> => {
    try {
      const res = await apiFetch<{
        category: StockRawCategory;
        rawCategories: StockRawCategory[];
      }>('/api/restaurant/stocks/raw-categories', {
        method: 'POST',
        body: JSON.stringify({ name }),
      });
      setRawCategories(res.rawCategories);
      notify(`Catégorie de stock brut « ${res.category.name} » prête.`, 'success');
      return res.category.name;
    } catch (err) {
      notify(err instanceof Error ? err.message : t('menu.errorGeneric'), 'error');
      return null;
    }
  };

  const handleCreate = async (e: React.FormEvent) => {
    e.preventDefault();
    try {
      const stockKind: 'COMPONENT' | 'PRODUCT' =
        newStock.stockCategoryMode === 'SELLABLE_PRODUCT' ? 'PRODUCT' : 'COMPONENT';
      const isRawBulk =
        newStock.stockCategoryMode === 'RAW_BULK_KITCHEN' &&
        newStock.stockSection === 'KITCHEN';
      const isPrep = newStock.stockCategoryMode === 'PREP_INGREDIENT';
      const kitchenStockType: KitchenStockType | null =
        newStock.stockSection === 'KITCHEN' && stockKind === 'COMPONENT'
          ? isRawBulk
            ? 'RAW_BULK'
            : 'CONTROLLED'
          : null;
      await apiFetch('/api/restaurant/stocks', {
        method: 'POST',
        body: JSON.stringify({
          name: newStock.name,
          unit: newStock.unit,
          stockSection: isRawBulk ? 'KITCHEN' : newStock.stockSection,
          stockKind,
          kitchenStockType,
          rawCategory: isRawBulk ? newStock.rawCategory : '',
          sourceStockId:
            kitchenStockType === 'CONTROLLED' && newStock.sourceStockId
              ? newStock.sourceStockId
              : null,
          manualTracking: isPrep,
          initialPurchase: stockKind === 'COMPONENT' ? newStock.initialPurchase : false,
          priceXof:
            stockKind === 'PRODUCT' && newStock.priceXof > 0
              ? newStock.priceXof
              : undefined,
          quantity: newStock.quantity,
          minThreshold: newStock.minThreshold,
          unitCostXof: newStock.unitCostXof,
          supplierName: newStock.supplierName,
        }),
      });
      notify(
        newStock.quantity <= newStock.minThreshold
          ? t('stocks.createdCriticalToast')
          : t('stocks.createdSuccessToast'),
        newStock.quantity <= newStock.minThreshold ? 'info' : 'success',
      );
      setShowAdd(false);
      load();
    } catch (err) {
      notify(err instanceof Error ? err.message : t('menu.errorGeneric'), 'error');
    }
  };

  const openEditStock = (st: StockItem) => {
    const sec = st.stockSection || 'KITCHEN';
    setEditingStock(st);
    setEditStockForm({
      name: st.name,
      unit: st.unit,
      stockSection: sec,
      minThreshold: Math.max(0, Number(st.minThreshold) || 0),
      unitCostXof: Math.max(0, Math.round(Number(st.unitCostXof) || 0)),
      supplierName: st.supplierName || '',
      manualTracking: Boolean(st.manualTracking),
      kitchenStockType:
        sec === 'BEVERAGE' || st.stockKind === 'PRODUCT'
          ? null
          : st.kitchenStockType || 'CONTROLLED',
      rawCategory: st.rawCategory || '',
    });
  };

  const handleUpdateStock = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!editingStock) return;
    try {
      const payload = {
        ...editStockForm,
        kitchenStockType:
          editStockForm.stockSection === 'BEVERAGE' ||
          editingStock.stockKind === 'PRODUCT'
            ? null
            : editStockForm.kitchenStockType || 'CONTROLLED',
      };
      const res = await apiFetch<{
        ok: boolean;
        alertTriggered?: boolean;
        emailStatus?: string;
        emailError?: string;
      }>(`/api/restaurant/stocks/${editingStock.id}`, {
        method: 'PATCH',
        body: JSON.stringify(payload),
      });
      if (res.alertTriggered) {
        if (res.emailStatus === 'FAILED') {
          notify(
            `Seuil critique atteint pour ${editStockForm.name}, mais échec SMTP : ${res.emailError || 'vérifiez les paramètres SMTP.'}`,
            'error',
          );
        } else {
          notify(
            `Article mis à jour — alerte seuil critique déclenchée (${t(`stocks.emailStatuses.${res.emailStatus || 'SKIPPED'}`, { defaultValue: res.emailStatus || '' })}).`,
            'info',
          );
        }
      } else {
        notify('Article mis à jour.', 'success');
      }
      setEditingStock(null);
      load();
    } catch (err) {
      notify(err instanceof Error ? err.message : t('menu.errorGeneric'), 'error');
    }
  };

  const handleDeleteStock = async (stockId: string) => {
    try {
      await apiFetch(`/api/restaurant/stocks/${stockId}`, {
        method: 'DELETE',
      });
      notify(
        'Stock supprimé. Les fiches techniques liées ont été détachées sans supprimer vos plats du catalogue.',
        'info',
      );
      setConfirmDeleteStockId(null);
      load();
    } catch (err) {
      notify(err instanceof Error ? err.message : t('menu.errorGeneric'), 'error');
    }
  };

  const openTransferModal = (
    st: StockItem,
    direction: 'RAW_TO_CONTROLLED' | 'CONTROLLED_TO_RAW',
  ) => {
    setTransferTarget(st);
    setTransferForm({
      direction,
      targetStockId: direction === 'CONTROLLED_TO_RAW' ? st.sourceStockId || '' : '',
      quantity: 1,
      unit: st.unit,
      reason:
        direction === 'RAW_TO_CONTROLLED'
          ? 'Dotation confection repas du jour'
          : 'Retour surplus fin de service vers stock brut',
      createControlledIfMissing: direction === 'RAW_TO_CONTROLLED',
      createRawIfMissing: false,
      rawCategory: st.kitchenStockType === 'RAW_BULK' ? st.rawCategory || '' : '',
      rawCategoryFilter: 'ALL',
      newRawStockName: '',
    });
  };

  const openTransferSheet = () => {
    const firstRaw =
      kitchenRawBulkStocks.find((s) => s.quantity > 0) || kitchenRawBulkStocks[0];
    if (firstRaw) {
      openTransferModal(firstRaw, 'RAW_TO_CONTROLLED');
      return;
    }
    const firstControlled = controlledStocks.find(
      (s) => (s.stockSection || 'KITCHEN') === 'KITCHEN',
    );
    if (firstControlled) {
      openTransferModal(firstControlled, 'CONTROLLED_TO_RAW');
    }
  };

  const handleKitchenTransfer = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!transferTarget) return;
    setSavingTransfer(true);
    try {
      const payload = {
        sourceStockId: transferTarget.id,
        targetStockId:
          transferForm.direction === 'CONTROLLED_TO_RAW' && transferForm.createRawIfMissing
            ? undefined
            : transferForm.targetStockId || undefined,
        direction: transferForm.direction,
        quantity: transferForm.quantity,
        unit: transferForm.unit || transferTarget.unit,
        reason:
          transferForm.reason.trim() ||
          (transferForm.direction === 'RAW_TO_CONTROLLED'
            ? 'Transfert stock brut vers stock contrôlé'
            : 'Remise surplus vers stock brut'),
        createControlledIfMissing:
          transferForm.direction === 'RAW_TO_CONTROLLED' && !transferForm.targetStockId,
        createRawIfMissing:
          transferForm.direction === 'CONTROLLED_TO_RAW' && transferForm.createRawIfMissing,
        sourceRawCategory:
          transferForm.direction === 'RAW_TO_CONTROLLED'
            ? transferForm.rawCategory
            : undefined,
        targetRawCategory:
          transferForm.direction === 'CONTROLLED_TO_RAW'
            ? transferForm.createRawIfMissing
              ? transferForm.rawCategory
              : transferForm.rawCategoryFilter !== 'ALL'
                ? transferForm.rawCategoryFilter
                : undefined
            : undefined,
        targetName:
          transferForm.direction === 'CONTROLLED_TO_RAW' &&
          transferForm.createRawIfMissing &&
          transferForm.newRawStockName.trim().length >= 2
            ? transferForm.newRawStockName.trim()
            : undefined,
      };
      const res = await apiFetch<{
        targetStockName: string;
        targetAddedQty: number;
        targetUnit: string;
      }>('/api/restaurant/stocks/kitchen-transfer', {
        method: 'POST',
        body: JSON.stringify(payload),
      });
      notify(
        `Transfert effectué : +${res.targetAddedQty} ${res.targetUnit} vers « ${res.targetStockName} ».`,
        'success',
      );
      setTransferTarget(null);
      load();
    } catch (err) {
      notify(err instanceof Error ? err.message : t('menu.errorGeneric'), 'error');
    } finally {
      setSavingTransfer(false);
    }
  };

  const openMoveModal = (
    st: StockItem,
    movementType: 'IN' | 'OUT' | 'INVENTORY',
  ) => {
    setMoveTarget(st);
    setMoveForm({
      movementType,
      quantity:
        movementType === 'INVENTORY'
          ? Math.max(0, Number(st.quantity) || 0)
          : 1,
      reason:
        movementType === 'IN'
          ? 'Approvisionnement fournisseur'
          : movementType === 'INVENTORY'
            ? st.manualTracking
              ? 'Ajustement manuel ingrédient de préparation'
              : 'Ajustement manuel inventaire'
            : 'Sortie / consommation cuisine',
    });
  };

  const handleOpenCreatePo = () => {
    setShowPoForm((v) => !v);
    if (!showPoForm && poLines.length === 0 && stocks.length > 0) {
      const first = stocks[0];
      setPoLines([
        {
          stockId: first.id,
          quantity: 10,
          unitCostXof: first.unitCostXof || 1000,
        },
      ]);
      if (!poForm.supplierName && first.supplierName) {
        setPoForm((p) => ({ ...p, supplierName: first.supplierName }));
      }
    }
  };

  const handleCreatePo = async (e: React.FormEvent) => {
    e.preventDefault();
    if (poLines.length === 0) {
      notify('Ajoutez au moins un article au bon de commande.', 'error');
      return;
    }
    setSavingPo(true);
    try {
      await apiFetch('/api/restaurant/purchase-orders', {
        method: 'POST',
        body: JSON.stringify({
          ...poForm,
          items: poLines,
        }),
      });
      notify('Bon de commande fournisseur créé.', 'success');
      setShowPoForm(false);
      setPoForm({ supplierName: '', expectedDate: '', notes: '', markOrdered: true });
      setPoLines([]);
      load();
    } catch (err) {
      notify(err instanceof Error ? err.message : t('menu.errorGeneric'), 'error');
    } finally {
      setSavingPo(false);
    }
  };

  const handlePoStatus = async (
    poId: string,
    status: 'ORDERED' | 'RECEIVED' | 'CANCELLED',
  ) => {
    try {
      await apiFetch(`/api/restaurant/purchase-orders/${poId}/status`, {
        method: 'PATCH',
        body: JSON.stringify({ status }),
      });
      notify(
        status === 'RECEIVED'
          ? 'Livraison réceptionnée : les stocks ont été incrémentés.'
          : status === 'ORDERED'
            ? 'Bon marqué comme commandé.'
            : 'Bon de commande annulé.',
        status === 'RECEIVED' ? 'success' : 'info',
      );
      load();
    } catch (err) {
      notify(err instanceof Error ? err.message : t('menu.errorGeneric'), 'error');
    }
  };

  const handleReportManualDecrease = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!reportTarget) return;
    try {
      await apiFetch(`/api/restaurant/stocks/${reportTarget.id}/report-decrease`, {
        method: 'POST',
        body: JSON.stringify({
          movementType: 'OUT',
          quantity: reportForm.quantity,
          reason: reportForm.reason,
        }),
      });
      notify('Baisse de stock signalée et enregistrée.', 'success');
      setReportTarget(null);
      setReportForm({ quantity: 1, reason: '' });
      load();
    } catch (err) {
      notify(
        err instanceof Error ? err.message : 'Erreur lors du signalement.',
        'error',
      );
    }
  };

  const handleMove = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!moveTarget) return;
    try {
      const res = await apiFetch<{
        quantity: number;
        alertTriggered?: boolean;
        emailStatus?: string;
        emailError?: string;
      }>(`/api/restaurant/stocks/${moveTarget.id}/move`, {
        method: 'POST',
        body: JSON.stringify({
          ...moveForm,
          reason: moveForm.reason || t('stocks.moveDefaultReason'),
        }),
      });
      if (res.alertTriggered && res.emailStatus === 'FAILED') {
        notify(
          `Seuil critique atteint pour ${moveTarget.name}, mais échec d'envoi SMTP : ${res.emailError || 'vérifiez la configuration SMTP.'}`,
          'error',
        );
      } else {
        notify(
          res.alertTriggered
            ? `${t('stocks.moveCriticalToast', { name: moveTarget.name })} (${t(`stocks.emailStatuses.${res.emailStatus || 'SKIPPED'}`, { defaultValue: res.emailStatus || '' })})`
            : t('stocks.moveSuccessToast'),
          res.alertTriggered ? 'info' : 'success',
        );
      }
      setMoveTarget(null);
      load();
    } catch (err) {
      notify(err instanceof Error ? err.message : t('menu.errorGeneric'), 'error');
    }
  };

  const buildCountTitleForSection = (sec: 'ALL' | StockSection) => {
    const d = new Date().toLocaleDateString('fr-FR');
    if (sec === 'KITCHEN') return `Inventaire Cuisine — ${d}`;
    if (sec === 'BEVERAGE') return `Inventaire Boissons & Bar — ${d}`;
    return `Inventaire complet — ${d}`;
  };

  const handleOpenCountForm = () => {
    setShowCountForm((prev) => {
      const next = !prev;
      if (next) {
        const defaultSection: 'ALL' | StockSection =
          sectionFilter !== 'ALL' ? sectionFilter : 'ALL';
        setCountSection(defaultSection);
        const init: Record<string, string> = {};
        for (const st of stocks) {
          init[st.id] = String(st.quantity);
        }
        setCountDraftQty(init);
        setCountTitle(buildCountTitleForSection(defaultSection));
        setCountNotes('');
      }
      return next;
    });
  };

  const handleSelectCountSection = (sec: 'ALL' | StockSection) => {
    setCountSection(sec);
    setCountTitle(buildCountTitleForSection(sec));
  };

  const scopedCountStocks =
    countSection === 'ALL'
      ? stocks
      : stocks.filter((st) => (st.stockSection || 'KITCHEN') === countSection);

  const handleSubmitInventoryCount = async (e: React.FormEvent) => {
    e.preventDefault();
    if (scopedCountStocks.length === 0) {
      notify('Aucun article dans cette section à inventorier.', 'error');
      return;
    }
    setSavingCount(true);
    try {
      const lines = scopedCountStocks.map((st) => ({
        stockId: st.id,
        countedQty: parseDecimalInput(
          countDraftQty[st.id] ?? String(st.quantity),
          0,
          0,
        ),
      }));
      await apiFetch('/api/restaurant/inventory-counts', {
        method: 'POST',
        body: JSON.stringify({
          title: countTitle.trim() || buildCountTitleForSection(countSection),
          stockSection: countSection,
          notes: countNotes.trim(),
          validateImmediately: false,
          lines,
        }),
      });
      notify(
        'Comptage physique enregistré. Cliquez sur « Valider le stock en présence » pour ajuster les stocks.',
        'info',
      );
      setShowCountForm(false);
      load();
    } catch (err) {
      notify(err instanceof Error ? err.message : t('menu.errorGeneric'), 'error');
    } finally {
      setSavingCount(false);
    }
  };

  const handleValidateInventoryCount = async (countId: string) => {
    setValidatingCountId(countId);
    try {
      await apiFetch(`/api/restaurant/inventory-counts/${countId}/validate`, {
        method: 'POST',
      });
      notify(
        'Stock en présence validé : les quantités théoriques et le menu ont été mis à jour.',
        'success',
      );
      load();
    } catch (err) {
      notify(err instanceof Error ? err.message : t('menu.errorGeneric'), 'error');
    } finally {
      setValidatingCountId(null);
    }
  };

  const handleRecordWaste = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!wasteTarget) return;
    setSavingWaste(true);
    try {
      const res = await apiFetch<{
        quantity: number;
        alertTriggered?: boolean;
        emailStatus?: string;
        emailError?: string;
      }>(`/api/restaurant/stocks/${wasteTarget.id}/waste`, {
        method: 'POST',
        body: JSON.stringify(wasteForm),
      });
      if (res.alertTriggered) {
        if (res.emailStatus === 'FAILED') {
          notify(
            `Perte enregistrée sur ${wasteTarget.name}. Seuil critique atteint, mais échec SMTP : ${res.emailError || 'vérifiez les paramètres SMTP.'}`,
            'error',
          );
        } else {
          notify(
            `Perte enregistrée sur ${wasteTarget.name}. Alerte stock critique déclenchée (${t(`stocks.emailStatuses.${res.emailStatus || 'SKIPPED'}`, { defaultValue: res.emailStatus || '' })}).`,
            'info',
          );
        }
      } else {
        notify(`Perte enregistrée sur ${wasteTarget.name}.`, 'info');
      }
      setWasteTarget(null);
      setWasteForm({ wasteCategory: 'EXPIRED', quantity: 1, reason: '' });
      load();
    } catch (err) {
      notify(err instanceof Error ? err.message : t('menu.errorGeneric'), 'error');
    } finally {
      setSavingWaste(false);
    }
  };

  const persistAlertSettings = async () => {
    if (!alertSettings) return null;
    const payload: Record<string, unknown> = {
      inAppEnabled: alertSettings.inAppEnabled,
      emailEnabled: alertSettings.emailEnabled,
      recipientEmails: alertSettings.recipientEmails,
      smtpHost: alertSettings.smtpHost || '',
      smtpPort: alertSettings.smtpPort || 587,
      smtpSecure: Boolean(alertSettings.smtpSecure),
      smtpUser: alertSettings.smtpUser || '',
      smtpFrom: alertSettings.smtpFrom || '',
    };
    if (smtpPassInput.trim().length > 0) {
      payload.smtpPass = smtpPassInput;
    }
    const res = await apiFetch<{ settings: StockAlertSettings }>(
      '/api/restaurant/stocks/alerts/config',
      {
        method: 'PATCH',
        body: JSON.stringify(payload),
      },
    );
    setAlertSettings(res.settings);
    setSmtpPassInput('');
    return res.settings;
  };

  const handleSaveAlertConfig = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!alertSettings) return;
    setSavingAlerts(true);
    try {
      await persistAlertSettings();
      notify(t('stocks.alertsSavedToast'), 'success');
      setShowAlertConfig(false);
    } catch (err) {
      notify(err instanceof Error ? err.message : t('menu.errorGeneric'), 'error');
    } finally {
      setSavingAlerts(false);
    }
  };

  const handleTestSmtpEmail = async () => {
    if (!alertSettings) return;
    setTestingSmtp(true);
    try {
      await persistAlertSettings();
      const res = await apiFetch<{
        dispatched: boolean;
        status: string;
        recipients: string[];
        errorMessage?: string;
      }>('/api/restaurant/stocks/alerts/test-email', {
        method: 'POST',
      });
      if (res.dispatched) {
        notify(
          t('stocks.testEmailSentToast', {
            recipients: res.recipients.join(', '),
          }),
          'success',
        );
      } else if (res.status === 'QUEUED_NO_SMTP') {
        notify(t('stocks.testEmailQueuedToast'), 'info');
      } else {
        notify(
          res.errorMessage
            ? `${t('stocks.testEmailErrorToast')} (${res.errorMessage})`
            : t('stocks.testEmailErrorToast'),
          'error',
        );
      }
      load();
    } catch (err) {
      notify(
        err instanceof Error ? err.message : t('stocks.testEmailErrorToast'),
        'error',
      );
    } finally {
      setTestingSmtp(false);
    }
  };

  const handleDispatchCriticalSummary = async () => {
    setDispatchingCritical(true);
    try {
      const res = await apiFetch<{
        criticalCount: number;
        dispatched: boolean;
        status: string;
        recipients: string[];
        errorMessage?: string;
        message?: string;
      }>('/api/restaurant/stocks/alerts/dispatch-critical', {
        method: 'POST',
      });
      if (res.dispatched) {
        notify(
          `Bilan critique (${res.criticalCount} article(s)) envoyé par e-mail à ${res.recipients.join(', ')}.`,
          'success',
        );
      } else if (res.status === 'QUEUED_NO_SMTP') {
        notify(
          `SMTP non configuré : alerte interne enregistrée pour ${res.criticalCount} article(s) critique(s).`,
          'info',
        );
      } else if (res.status === 'FAILED') {
        notify(
          `Échec d'envoi SMTP : ${res.errorMessage || 'Vérifiez vos paramètres SMTP.'}`,
          'error',
        );
      } else {
        notify(res.message || 'Aucune alerte critique envoyée.', 'info');
      }
      load();
    } catch (err) {
      notify(err instanceof Error ? err.message : t('menu.errorGeneric'), 'error');
    } finally {
      setDispatchingCritical(false);
    }
  };

  const handleManualAlert = async (st: StockItem) => {
    try {
      const res = await apiFetch<{
        emailStatus: string;
        recipients: string[];
        errorMessage?: string;
      }>(`/api/restaurant/stocks/${st.id}/alert-test`, {
        method: 'POST',
      });
      const translatedStatus = t(`stocks.emailStatuses.${res.emailStatus}`, {
        defaultValue: res.emailStatus,
      });
      if (res.emailStatus === 'FAILED') {
        notify(
          `Échec d'envoi SMTP pour ${st.name} : ${res.errorMessage || 'Vérifiez la configuration SMTP.'}`,
          'error',
        );
      } else {
        notify(
          t('stocks.manualAlertToast', {
            name: st.name,
            status: translatedStatus,
          }),
          'success',
        );
      }
      load();
    } catch (err) {
      notify(err instanceof Error ? err.message : t('menu.errorGeneric'), 'error');
    }
  };

  // Derived data for the 2 stock families & top metrics
  const linkedProductStocks = useMemo(
    () =>
      new Map(
        stocks.filter((s) => s.stockKind === 'PRODUCT').map((s) => [s.id, s]),
      ),
    [stocks],
  );
  const stockById = useMemo(
    () => new Map(stocks.map((s) => [s.id, s])),
    [stocks],
  );
  const isMenuItemQuantified = useCallback(
    (item: MenuItem) =>
      Boolean(
        item.stockTrackingEnabled ||
          (item.stockId && stockById.has(item.stockId)) ||
          (item.stockQuantity !== null && item.stockQuantity !== undefined),
      ),
    [stockById],
  );
  const getMenuItemStockValuation = useCallback(
    (item: MenuItem) => {
      const linkedStock = item.stockId ? stockById.get(item.stockId) : undefined;
      const hasStock = isMenuItemQuantified(item);
      const quantity = item.stockTrackingEnabled
        ? Number(item.stockQuantity ?? linkedStock?.quantity ?? 0)
        : Number(linkedStock?.quantity ?? item.stockQuantity ?? 0);
      const minQuantity = Number(
        item.stockMinQuantity ?? linkedStock?.minThreshold ?? 0,
      );
      const unitCost = Math.max(
        0,
        Number(item.costPriceXof || linkedStock?.unitCostXof || 0),
      );
      const isBackedByComponent =
        linkedStock !== undefined && (linkedStock.stockKind || 'COMPONENT') === 'COMPONENT';
      return {
        linkedStock,
        hasStock,
        quantity,
        minQuantity,
        unitCost,
        valueXof: hasStock && !isBackedByComponent ? Math.max(0, quantity) * unitCost : 0,
      };
    },
    [stockById, isMenuItemQuantified],
  );

  const trackedMenuItems = useMemo(
    () => menuItems.filter((x) => isMenuItemQuantified(x)),
    [menuItems, isMenuItemQuantified],
  );
  const standaloneProducts = useMemo(
    () =>
      stocks.filter(
        (s) =>
          s.stockKind === 'PRODUCT' &&
          !menuItems.some((mi) => mi.stockId === s.id),
      ),
    [stocks, menuItems],
  );
  const rawMaterials = useMemo(
    () => stocks.filter((s) => (s.stockKind || 'COMPONENT') === 'COMPONENT'),
    [stocks],
  );
  const kitchenRawBulkStocks = useMemo(
    () =>
      rawMaterials.filter(
        (s) => (s.stockSection || 'KITCHEN') === 'KITCHEN' && s.kitchenStockType === 'RAW_BULK',
      ),
    [rawMaterials],
  );
  const kitchenControlledStocks = useMemo(
    () =>
      rawMaterials.filter(
        (s) =>
          (s.stockSection || 'KITCHEN') === 'KITCHEN' &&
          !s.manualTracking &&
          s.kitchenStockType !== 'RAW_BULK',
      ),
    [rawMaterials],
  );
  const beverageComponentStocks = useMemo(
    () => rawMaterials.filter((s) => s.stockSection === 'BEVERAGE'),
    [rawMaterials],
  );
  const controlledStocks = useMemo(
    () => rawMaterials.filter((s) => !s.manualTracking && s.kitchenStockType !== 'RAW_BULK'),
    [rawMaterials],
  );
  const prepStocks = useMemo(
    () => rawMaterials.filter((s) => Boolean(s.manualTracking)),
    [rawMaterials],
  );

  // Tous les articles du catalogue sont visibles dans Plats & Boissons.
  // Seuls les articles avec un stock physique suivi alimentent les alertes et la valorisation.
  const commercialCount = menuItems.length + standaloneProducts.length;
  const quantifiedKitchenMetrics = useMemo(() => {
    if (!canReadMenu) {
      const kitchenProducts = stocks.filter(
        (s) => s.stockKind === 'PRODUCT' && (s.stockSection || 'KITCHEN') === 'KITCHEN',
      );
      return {
        count: valuation?.kitchenQuantifiedDishes?.totalCount ?? kitchenProducts.length,
        valueXof:
          valuation?.kitchenQuantifiedDishes?.totalValueXof ??
          Math.round(
            kitchenProducts.reduce(
              (sum, s) => sum + Math.max(0, s.quantity) * Math.max(0, s.unitCostXof),
              0,
            ),
          ),
        alerts: kitchenProducts.filter((s) => s.quantity <= s.minThreshold).length,
      };
    }
    const kitchenItems = trackedMenuItems.filter((item) => item.station !== 'BAR');
    const standaloneKitchen = standaloneProducts.filter(
      (s) => (s.stockSection || 'KITCHEN') === 'KITCHEN',
    );
    const itemsVal = kitchenItems.reduce(
      (sum, item) => sum + getMenuItemStockValuation(item).valueXof,
      0,
    );
    const standaloneVal = standaloneKitchen.reduce(
      (sum, s) => sum + Math.max(0, s.quantity) * Math.max(0, s.unitCostXof),
      0,
    );
    const alerts =
      kitchenItems.filter((item) => {
        const m = getMenuItemStockValuation(item);
        return m.quantity <= m.minQuantity;
      }).length + standaloneKitchen.filter((s) => s.quantity <= s.minThreshold).length;
    return {
      count: kitchenItems.length + standaloneKitchen.length,
      valueXof: Math.round(itemsVal + standaloneVal),
      alerts,
    };
  }, [canReadMenu, stocks, valuation, trackedMenuItems, standaloneProducts, getMenuItemStockValuation]);

  const commercialTrackedCount = useMemo(() => {
    if (!canReadMenu) {
      return valuation?.commercialProducts.totalCount ?? linkedProductStocks.size;
    }
    return trackedMenuItems.length + standaloneProducts.length;
  }, [canReadMenu, valuation, linkedProductStocks, trackedMenuItems, standaloneProducts]);

  const commercialAlertsCount = useMemo(() => {
    if (!canReadMenu) {
      return Array.from(linkedProductStocks.values()).filter(
        (s) => s.quantity <= s.minThreshold,
      ).length;
    }
    return (
      trackedMenuItems.filter((item) => {
        const m = getMenuItemStockValuation(item);
        return m.quantity <= m.minQuantity;
      }).length +
      standaloneProducts.filter((s) => s.quantity <= s.minThreshold).length
    );
  }, [canReadMenu, linkedProductStocks, trackedMenuItems, standaloneProducts, getMenuItemStockValuation]);

  const kitchenRawBulkValueXof = useMemo(
    () =>
      valuation?.kitchenRawBulk?.totalValueXof ??
      Math.round(
        kitchenRawBulkStocks.reduce(
          (sum, s) => sum + Math.max(0, s.quantity) * Math.max(0, s.unitCostXof),
          0,
        ),
      ),
    [valuation, kitchenRawBulkStocks],
  );
  const kitchenControlledValueXof = useMemo(
    () =>
      valuation?.kitchenControlled?.totalValueXof ??
      Math.round(
        kitchenControlledStocks.reduce(
          (sum, s) => sum + Math.max(0, s.quantity) * Math.max(0, s.unitCostXof),
          0,
        ),
      ),
    [valuation, kitchenControlledStocks],
  );
  const beverageValueXof = useMemo(
    () =>
      valuation?.beverage?.totalValueXof ??
      Math.round(
        beverageComponentStocks.reduce(
          (sum, s) => sum + Math.max(0, s.quantity) * Math.max(0, s.unitCostXof),
          0,
        ),
      ),
    [valuation, beverageComponentStocks],
  );
  const controlledAndBeverageValueXof = kitchenControlledValueXof + beverageValueXof;
  const prepValueXof = useMemo(
    () =>
      valuation?.rawMaterials.preparationValueXof ??
      Math.round(
        prepStocks.reduce(
          (sum, s) => sum + Math.max(0, s.quantity) * Math.max(0, s.unitCostXof),
          0,
        ),
      ),
    [valuation, prepStocks],
  );
  const rawTotalValueXof =
    kitchenRawBulkValueXof + controlledAndBeverageValueXof + prepValueXof;
  const controlledAlertsCount = controlledStocks.filter(
    (s) => s.quantity <= s.minThreshold,
  ).length;

  const commercialValueXof = useMemo(() => {
    if (!canReadMenu) {
      return (
        valuation?.commercialProducts.totalValueXof ??
        Math.round(
          Array.from(linkedProductStocks.values()).reduce(
            (sum, s) => sum + Math.max(0, s.quantity) * Math.max(0, s.unitCostXof),
            0,
          ),
        )
      );
    }
    const menuVal = trackedMenuItems.reduce(
      (total, item) => total + getMenuItemStockValuation(item).valueXof,
      0,
    );
    const standaloneVal = standaloneProducts.reduce(
      (total, stock) => total + Math.max(0, stock.quantity) * Math.max(0, stock.unitCostXof),
      0,
    );
    return Math.round(menuVal + standaloneVal);
  }, [canReadMenu, valuation, linkedProductStocks, trackedMenuItems, standaloneProducts, getMenuItemStockValuation]);

  const globalTotalValueXof = rawTotalValueXof + commercialValueXof;
  const commercialBarValueXof = Math.max(
    0,
    commercialValueXof - quantifiedKitchenMetrics.valueXof,
  );

  const criticalItems = useMemo(
    () => stocks.filter((st) => st.quantity <= st.minThreshold),
    [stocks],
  );
  const unlinkedTrackedAlertsCount = useMemo(
    () =>
      trackedMenuItems.filter((item) => {
        if (item.stockId && stockById.has(item.stockId)) return false;
        const m = getMenuItemStockValuation(item);
        return m.quantity <= m.minQuantity;
      }).length,
    [trackedMenuItems, stockById, getMenuItemStockValuation],
  );
  const totalAlertsCount = criticalItems.length + unlinkedTrackedAlertsCount;

  const rowActions: StockRowActions = {
    canWriteStocks,
    canReportManualDecrease,
    confirmDeleteStockId,
    setConfirmDeleteStockId,
    onOpenMove: openMoveModal,
    onOpenWaste: (st) => {
      setWasteTarget(st);
      setWasteForm({ wasteCategory: 'EXPIRED', quantity: 1, reason: '' });
    },
    onOpenEdit: openEditStock,
    onDeleteStock: handleDeleteStock,
    onOpenReportDecrease: (st) => {
      setReportTarget(st);
      setReportForm({ quantity: 1, reason: '' });
    },
    onManualAlert: handleManualAlert,
    onOpenTransfer: openTransferModal,
  };

  return {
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
  };
}
