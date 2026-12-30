import React, { useCallback, useEffect, useMemo, useState } from 'react';
import { useTranslation } from 'react-i18next';
import { Link } from 'react-router-dom';
import {
  AlertTriangle,
  Banknote,
  BarChart3,
  BookOpen,
  Building2,
  ClipboardCheck,
  Coins,
  CreditCard,
  Download,
  FileSpreadsheet,
  LayoutDashboard,
  Package,
  Plus,
  Receipt,
  RefreshCw,
  Settings,
  ShieldCheck,
  ShoppingBag,
  Trash2,
  TrendingUp,
  Users,
  UtensilsCrossed,
  Wallet,
} from 'lucide-react';
import { useToast } from '../../components/Toast';
import { ConfirmDialog } from '../../components/ConfirmDialog';
import { apiFetch, getStoredToken } from '../../services/api';
import { formatFcfa } from '../../utils/format';
import {
  HOTEL_EXPENSE_CATEGORY_LABELS,
  HOTEL_PAYMENT_METHOD_LABELS,
  HOTEL_PO_STATUS_LABELS,
  HOTEL_STAY_STATUS_LABELS,
  type HotelB2bDocStatus,
  type HotelB2bDocType,
  type HotelB2bInvoice,
  type HotelEmployee,
  type HotelExpenseCategory,
  type HotelFinanceWorkspaceData,
  type HotelPaymentMethod,
  type HotelPurchaseOrderStatus,
  type HotelSettings,
} from '../../shared/hotel';
import { HotelInventoryPanel } from './HotelOpsExtras';
import { FinanceAccountingTab } from '../finance/FinanceAccountingTab';
import { formatShortDateFr, STAY_STATUS_BADGE, todayIsoDate } from './hotelUi';

export type HotelFinanceSectionKey =
  | 'dashboard'
  | 'treasury'
  | 'register'
  | 'expenses'
  | 'suppliers'
  | 'stocks'
  | 'payroll'
  | 'customers'
  | 'accounting'
  | 'reports'
  | 'controls'
  | 'settings';

const HOTEL_MODULES: Array<{
  key: HotelFinanceSectionKey;
  label: string;
  icon: React.ComponentType<{ className?: string }>;
}> = [
  { key: 'dashboard', label: 'Tableau de bord', icon: LayoutDashboard },
  { key: 'treasury', label: 'Finances et trésorerie', icon: Wallet },
  { key: 'register', label: 'Caisses et encaissements', icon: Coins },
  { key: 'expenses', label: 'Dépenses et charges', icon: Receipt },
  { key: 'suppliers', label: 'Achats et fournisseurs', icon: ShoppingBag },
  { key: 'stocks', label: 'Stocks et inventaires', icon: Package },
  { key: 'payroll', label: 'Personnel et rémunérations', icon: Users },
  { key: 'customers', label: 'Clients, crédits et fidélité', icon: Building2 },
  { key: 'accounting', label: 'Comptabilité SYSCOHADA', icon: BookOpen },
  { key: 'reports', label: 'Rapports et statistiques', icon: BarChart3 },
  { key: 'controls', label: 'Contrôles et journal d’audit', icon: ShieldCheck },
  { key: 'settings', label: 'Paramètres financiers', icon: Settings },
];

const B2B_DOC_TYPE_LABELS: Record<HotelB2bDocType, string> = {
  PROFORMA: 'Proforma',
  INVOICE: 'Facture',
  CREDIT_NOTE: 'Avoir',
};

const B2B_STATUS_LABELS: Record<HotelB2bDocStatus, string> = {
  DRAFT: 'Brouillon',
  ISSUED: 'Émise',
  PAID: 'Payée',
  CANCELLED: 'Annulée',
};

export function HotelFinanceSuite({
  mode,
  from,
  to,
  canWrite,
  activeSection,
  onSectionChange,
  onDataChanged,
}: {
  mode: 'management' | 'b2b';
  from: string;
  to: string;
  canWrite: boolean;
  activeSection: HotelFinanceSectionKey;
  onSectionChange: (section: HotelFinanceSectionKey) => void;
  onDataChanged?: () => void;
}) {
  const { t } = useTranslation();
  const { notify } = useToast();
  const [data, setData] = useState<HotelFinanceWorkspaceData | null>(null);
  const [settings, setSettings] = useState<HotelSettings | null>(null);
  const [hotelEmployees, setHotelEmployees] = useState<HotelEmployee[]>([]);
  const [loading, setLoading] = useState(true);
  const [saving, setSaving] = useState(false);
  const [confirmDelete, setConfirmDelete] = useState<{
    kind: 'expense' | 'supplier' | 'b2b';
    id: string;
    label: string;
  } | null>(null);
  const [deleting, setDeleting] = useState(false);

  // Forms
  const today = todayIsoDate();
  const currentMonth = today.slice(0, 7);

  const [expenseForm, setExpenseForm] = useState({
    category: 'HOUSEKEEPING' as HotelExpenseCategory,
    description: '',
    supplier: '',
    amountXof: 10000,
    paymentMethod: 'CASH' as HotelPaymentMethod,
    expenseDate: today,
    reference: '',
  });
  const [supplierForm, setSupplierForm] = useState({
    name: '',
    category: 'HOUSEKEEPING' as HotelExpenseCategory,
    contactName: '',
    phone: '',
    email: '',
    taxId: '',
  });
  const [poForm, setPoForm] = useState({
    supplierId: '',
    description: '',
    amountXof: 25000,
    paidXof: 0,
    status: 'ORDERED' as HotelPurchaseOrderStatus,
    orderDate: today,
  });
  const [cashOpenFloat, setCashOpenFloat] = useState(0);
  const [cashOpenNotes, setCashOpenNotes] = useState('');
  const [cashCloseCounted, setCashCloseCounted] = useState(0);
  const [cashCloseNotes, setCashCloseNotes] = useState('');
  const [payrollForm, setPayrollForm] = useState({
    employeeId: '',
    staffName: '',
    roleLabel: 'Réception',
    periodMonth: currentMonth,
    baseSalaryXof: 150000,
    bonusXof: 0,
    deductionXof: 0,
    status: 'DRAFT' as 'DRAFT' | 'PAID',
    paymentMethod: 'TRANSFER',
  });
  const [b2bForm, setB2bForm] = useState({
    docType: 'INVOICE' as HotelB2bDocType,
    companyId: '',
    clientName: '',
    clientCompany: '',
    clientTaxId: '',
    clientEmail: '',
    clientPhone: '',
    description: 'Séjour hôtelier & prestations',
    quantity: 1,
    unitPriceXof: 50000,
    taxRatePercent: 18,
    cityTaxXof: 0,
    fneReference: '',
    dueDate: '',
  });

  const loadWorkspace = useCallback(async () => {
    try {
      setLoading(true);
      const qs = new URLSearchParams({ from, to });
      const [ws, st, empRes] = await Promise.all([
        apiFetch<HotelFinanceWorkspaceData>(`/api/restaurant/hotel/finance/workspace?${qs.toString()}`),
        apiFetch<{ settings: HotelSettings }>('/api/restaurant/hotel/settings').catch(() => ({ settings: null })),
        apiFetch<{ employees: HotelEmployee[] }>('/api/restaurant/hotel/staff').catch(() => ({ employees: [] })),
      ]);
      setData(ws);
      setHotelEmployees(empRes.employees || []);
      if (st.settings) {
        setSettings(st.settings);
      }
    } catch (err) {
      notify(err instanceof Error ? err.message : t('hotelFinanceSuite.loadError'), 'error');
    } finally {
      setLoading(false);
    }
  }, [from, to, notify, t]);

  useEffect(() => {
    void loadWorkspace();
  }, [loadWorkspace]);

  const refreshAll = async () => {
    await loadWorkspace();
    onDataChanged?.();
  };

  const handleExportCsv = async () => {
    try {
      const token = getStoredToken();
      const res = await fetch(
        `/api/restaurant/hotel/finance/export.csv?from=${encodeURIComponent(from)}&to=${encodeURIComponent(to)}`,
        {
          headers: token ? { Authorization: `Bearer ${token}` } : undefined,
          credentials: 'include',
        },
      );
      if (!res.ok) throw new Error(t('hotelFinanceSuite.exportImpossible'));
      const blob = await res.blob();
      const url = URL.createObjectURL(blob);
      const a = document.createElement('a');
      a.href = url;
      a.download = `finances-hotel-${from}-${to}.csv`;
      document.body.appendChild(a);
      a.click();
      a.remove();
      URL.revokeObjectURL(url);
    } catch (err) {
      notify(err instanceof Error ? err.message : t('hotelFinanceSuite.exportCsvError'), 'error');
    }
  };

  const openSession = useMemo(
    () => data?.cashSessions.find((s) => s.status === 'OPEN') || null,
    [data],
  );

  const cashVariancesCount = useMemo(
    () => (data?.cashSessions || []).filter((s) => s.status === 'CLOSED' && s.varianceXof !== 0).length,
    [data],
  );

  // Handlers
  const handleCreateExpense = async (e: React.FormEvent) => {
    e.preventDefault();
    try {
      setSaving(true);
      await apiFetch('/api/restaurant/hotel/finance/expenses', {
        method: 'POST',
        body: JSON.stringify(expenseForm),
      });
      setExpenseForm((p) => ({ ...p, description: '', supplier: '', reference: '' }));
      notify(t('hotelFinanceSuite.expenseSaved'), 'success');
      await refreshAll();
    } catch (err) {
      notify(err instanceof Error ? err.message : t('hotelFinanceSuite.expenseError'), 'error');
    } finally {
      setSaving(false);
    }
  };

  const executeConfirmedDelete = async () => {
    if (!confirmDelete) return;
    setDeleting(true);
    try {
      if (confirmDelete.kind === 'expense') {
        await apiFetch(`/api/restaurant/hotel/finance/expenses/${confirmDelete.id}`, { method: 'DELETE' });
        notify(t('hotelFinanceSuite.expenseDeleted'), 'success');
      } else if (confirmDelete.kind === 'supplier') {
        await apiFetch(`/api/restaurant/hotel/finance/suppliers/${confirmDelete.id}`, { method: 'DELETE' });
        notify(t('hotelFinanceSuite.supplierDeleted'), 'success');
      } else {
        await apiFetch(`/api/restaurant/hotel/finance/b2b-invoices/${confirmDelete.id}`, { method: 'DELETE' });
        notify(t('hotelFinanceSuite.b2bDeleted'), 'success');
      }
      setConfirmDelete(null);
      await refreshAll();
    } catch (err) {
      notify(err instanceof Error ? err.message : t('hotelFinanceSuite.deleteError'), 'error');
    } finally {
      setDeleting(false);
    }
  };

  const handleCreateSupplier = async (e: React.FormEvent) => {
    e.preventDefault();
    try {
      setSaving(true);
      await apiFetch('/api/restaurant/hotel/finance/suppliers', {
        method: 'POST',
        body: JSON.stringify(supplierForm),
      });
      setSupplierForm({ name: '', category: 'HOUSEKEEPING', contactName: '', phone: '', email: '', taxId: '' });
      notify(t('hotelFinanceSuite.supplierAdded'), 'success');
      await refreshAll();
    } catch (err) {
      notify(err instanceof Error ? err.message : t('hotelFinanceSuite.supplierAddError'), 'error');
    } finally {
      setSaving(false);
    }
  };

  const handleCreatePo = async (e: React.FormEvent) => {
    e.preventDefault();
    try {
      setSaving(true);
      await apiFetch('/api/restaurant/hotel/finance/purchase-orders', {
        method: 'POST',
        body: JSON.stringify({
          ...poForm,
          supplierId: poForm.supplierId || null,
        }),
      });
      setPoForm((p) => ({ ...p, description: '', amountXof: 25000, paidXof: 0 }));
      notify(t('hotelFinanceSuite.poCreated'), 'success');
      await refreshAll();
    } catch (err) {
      notify(err instanceof Error ? err.message : t('hotelFinanceSuite.poCreateError'), 'error');
    } finally {
      setSaving(false);
    }
  };

  const handleMarkPoPaid = async (id: string, amountXof: number) => {
    try {
      await apiFetch(`/api/restaurant/hotel/finance/purchase-orders/${id}`, {
        method: 'PATCH',
        body: JSON.stringify({ status: 'PAID', paidXof: amountXof }),
      });
      notify(t('hotelFinanceSuite.poPaid'), 'success');
      await refreshAll();
    } catch (err) {
      notify(err instanceof Error ? err.message : t('hotelFinanceSuite.updateError'), 'error');
    }
  };

  const handleOpenCash = async (e: React.FormEvent) => {
    e.preventDefault();
    try {
      setSaving(true);
      await apiFetch('/api/restaurant/hotel/finance/cash-sessions/open', {
        method: 'POST',
        body: JSON.stringify({ openingFloatXof: cashOpenFloat, notes: cashOpenNotes }),
      });
      setCashOpenNotes('');
      notify(t('hotelFinanceSuite.cashOpened'), 'success');
      await refreshAll();
    } catch (err) {
      notify(err instanceof Error ? err.message : t('hotelFinanceSuite.cashOpenError'), 'error');
    } finally {
      setSaving(false);
    }
  };

  const handleCloseCash = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!openSession) return;
    try {
      setSaving(true);
      await apiFetch(`/api/restaurant/hotel/finance/cash-sessions/${openSession.id}/close`, {
        method: 'POST',
        body: JSON.stringify({ countedCashXof: cashCloseCounted, notes: cashCloseNotes }),
      });
      setCashCloseNotes('');
      notify(t('hotelFinanceSuite.cashClosed'), 'success');
      await refreshAll();
    } catch (err) {
      notify(err instanceof Error ? err.message : t('hotelFinanceSuite.cashCloseError'), 'error');
    } finally {
      setSaving(false);
    }
  };

  const handleCreatePayroll = async (e: React.FormEvent) => {
    e.preventDefault();
    try {
      setSaving(true);
      await apiFetch('/api/restaurant/hotel/finance/payroll', {
        method: 'POST',
        body: JSON.stringify({
          ...payrollForm,
          employeeId: payrollForm.employeeId || null,
        }),
      });
      setPayrollForm((p) => ({ ...p, employeeId: '', staffName: '', bonusXof: 0, deductionXof: 0 }));
      notify(t('hotelFinanceSuite.payrollAdded'), 'success');
      await refreshAll();
    } catch (err) {
      notify(err instanceof Error ? err.message : t('hotelFinanceSuite.payrollAddError'), 'error');
    } finally {
      setSaving(false);
    }
  };

  const handleTogglePayrollPaid = async (id: string) => {
    try {
      await apiFetch(`/api/restaurant/hotel/finance/payroll/${id}`, {
        method: 'PATCH',
        body: JSON.stringify({ status: 'PAID' }),
      });
      notify(t('hotelFinanceSuite.payrollPaid'), 'success');
      await refreshAll();
    } catch (err) {
      notify(err instanceof Error ? err.message : t('hotelFinanceSuite.updateError'), 'error');
    }
  };

  const handleCreateB2b = async (e: React.FormEvent) => {
    e.preventDefault();
    try {
      setSaving(true);
      await apiFetch('/api/restaurant/hotel/finance/b2b-invoices', {
        method: 'POST',
        body: JSON.stringify({
          docType: b2bForm.docType,
          companyId: b2bForm.companyId || null,
          clientName: b2bForm.clientName,
          clientCompany: b2bForm.clientCompany,
          clientTaxId: b2bForm.clientTaxId,
          clientEmail: b2bForm.clientEmail,
          clientPhone: b2bForm.clientPhone,
          taxRatePercent: b2bForm.taxRatePercent,
          cityTaxXof: b2bForm.cityTaxXof,
          fneReference: b2bForm.fneReference,
          dueDate: b2bForm.dueDate,
          lines: [
            {
              description: b2bForm.description,
              quantity: b2bForm.quantity,
              unitPriceXof: b2bForm.unitPriceXof,
            },
          ],
        }),
      });
      setB2bForm((p) => ({
        ...p,
        clientName: '',
        clientCompany: '',
        clientTaxId: '',
        fneReference: '',
      }));
      notify(t('hotelFinanceSuite.b2bCreated'), 'success');
      await refreshAll();
    } catch (err) {
      notify(err instanceof Error ? err.message : t('hotelFinanceSuite.b2bCreateError'), 'error');
    } finally {
      setSaving(false);
    }
  };

  const handleMarkB2bPaid = async (doc: HotelB2bInvoice) => {
    try {
      await apiFetch(`/api/restaurant/hotel/finance/b2b-invoices/${doc.id}`, {
        method: 'PATCH',
        body: JSON.stringify({ status: 'PAID', paidXof: doc.totalXof }),
      });
      notify(t('hotelFinanceSuite.b2bMarkedPaid', { docNumber: doc.docNumber }), 'success');
      await refreshAll();
    } catch (err) {
      notify(err instanceof Error ? err.message : t('hotelFinanceSuite.updateError'), 'error');
    }
  };

  if (loading && !data) {
    return (
      <div className="rounded-2xl border border-[var(--rm-border)] bg-[var(--rm-surface)] p-10 text-center text-xs text-[var(--rm-ink-muted)]">
        {t('hotelFinanceSuite.loadingWorkspace')}
      </div>
    );
  }

  if (!data) return null;

  const { summary } = data;
  const vatRate = settings?.vatRatePercent ?? 18;
  const htHotel = vatRate > 0 ? Math.round(data.hotelOwnRevenueXof / (1 + vatRate / 100)) : data.hotelOwnRevenueXof;
  const vatHotel = Math.max(0, data.hotelOwnRevenueXof - htHotel);
  const estCityTax = (settings?.cityTaxPerNightXof ?? 0) * summary.nightsSold;

  if (mode === 'b2b') {
    return (
      <div className="space-y-5">
        <div className="rounded-2xl border border-teal-200 dark:border-teal-800/50 bg-teal-50/70 dark:bg-teal-950/20 px-4 py-3 flex flex-wrap items-center justify-between gap-2">
          <div className="text-xs text-[var(--rm-ink)]">
            <span className="font-extrabold">{t('hotelFinanceSuite.b2bBannerTitle')}</span>{t('hotelFinanceSuite.b2bBannerDesc')}
          </div>
          <button
            type="button"
            onClick={() => void loadWorkspace()}
            className="inline-flex items-center gap-1.5 rounded-lg border border-[var(--rm-border)] bg-[var(--rm-surface)] px-2.5 py-1 text-xs font-bold cursor-pointer"
          >
            <RefreshCw className="w-3.5 h-3.5" />
            <span>{t('hotelFinanceSuite.refresh')}</span>
          </button>
        </div>

        <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-3">
          <div className="rounded-2xl border border-[var(--rm-border)] bg-[var(--rm-surface)] p-4">
            <p className="text-xs text-[var(--rm-ink-muted)] font-semibold">{t('hotelFinanceSuite.b2bKpiInvoiced')}</p>
            <p className="text-xl font-extrabold text-[var(--rm-ink)] mt-1">{formatFcfa(data.b2bTotalInvoicedXof)}</p>
          </div>
          <div className="rounded-2xl border border-[var(--rm-border)] bg-[var(--rm-surface)] p-4">
            <p className="text-xs text-[var(--rm-ink-muted)] font-semibold">{t('hotelFinanceSuite.b2bKpiPending')}</p>
            <p className="text-xl font-extrabold text-amber-600 mt-1">{formatFcfa(data.b2bPendingXof)}</p>
          </div>
          <div className="rounded-2xl border border-[var(--rm-border)] bg-[var(--rm-surface)] p-4">
            <p className="text-xs text-[var(--rm-ink-muted)] font-semibold">{t('hotelFinanceSuite.b2bKpiRestoToRooms')}</p>
            <p className="text-xl font-extrabold text-[var(--rm-ink)] mt-1">{formatFcfa(data.restaurantChargedTotalXof)}</p>
            <p className="text-[11px] text-[var(--rm-ink-muted)] mt-0.5">{t('hotelFinanceSuite.b2bKpiLinkedOrders', { count: data.restaurantTransfers.length })}</p>
          </div>
          <div className="rounded-2xl border border-[var(--rm-border)] bg-[var(--rm-surface)] p-4">
            <p className="text-xs text-[var(--rm-ink-muted)] font-semibold">{t('hotelFinanceSuite.b2bKpiSettledPending')}</p>
            <p className="text-sm font-extrabold text-emerald-600 mt-1">{t('hotelFinanceSuite.b2bKpiSettled', { amount: formatFcfa(data.restaurantSettledTotalXof) })}</p>
            <p className="text-xs font-bold text-amber-600">{t('hotelFinanceSuite.b2bKpiPendingShort', { amount: formatFcfa(data.restaurantPendingTotalXof) })}</p>
          </div>
        </div>

        {/* Formulaire création facture B2B / Proforma / FNE Hôtel */}
        {canWrite && (
          <form onSubmit={handleCreateB2b} className="rounded-2xl border border-[var(--rm-border)] bg-[var(--rm-surface)] p-5 space-y-4">
            <h3 className="text-sm font-extrabold text-[var(--rm-ink)] flex items-center gap-2">
              <FileSpreadsheet className="w-4 h-4 text-[#2E8A73] dark:text-[#56C0A6]" />
              <span>{t('hotelFinanceSuite.b2bNewDocTitle')}</span>
            </h3>
            <div className="grid grid-cols-1 md:grid-cols-4 gap-3 text-xs">
              <select
                value={b2bForm.docType}
                onChange={(e) => setB2bForm((p) => ({ ...p, docType: e.target.value as HotelB2bDocType }))}
                className="rounded-xl border border-[var(--rm-border)] bg-[var(--rm-surface-soft)] px-3 py-2"
              >
                <option value="INVOICE">{t('hotelFinanceSuite.b2bDocTypes.INVOICE')}</option>
                <option value="PROFORMA">{t('hotelFinanceSuite.b2bDocTypes.PROFORMA')}</option>
                <option value="CREDIT_NOTE">{t('hotelFinanceSuite.b2bDocTypes.CREDIT_NOTE')}</option>
              </select>
              <select
                value={b2bForm.companyId}
                onChange={(e) => {
                  const cid = e.target.value;
                  const comp = data.companies.find((c) => c.id === cid);
                  setB2bForm((p) => ({
                    ...p,
                    companyId: cid,
                    clientCompany: comp ? comp.name : p.clientCompany,
                    clientName: comp ? comp.contactName || comp.name : p.clientName,
                    clientTaxId: comp ? comp.taxId : p.clientTaxId,
                    clientEmail: comp ? comp.email : p.clientEmail,
                    clientPhone: comp ? comp.phone : p.clientPhone,
                  }));
                }}
                className="rounded-xl border border-[var(--rm-border)] bg-[var(--rm-surface-soft)] px-3 py-2"
              >
                <option value="">{t('hotelFinanceSuite.b2bCompanyOpt')}</option>
                {data.companies.map((c) => (
                  <option key={c.id} value={c.id}>{c.name}</option>
                ))}
              </select>
              <input
                required
                placeholder={t('hotelFinanceSuite.b2bClientNamePlaceholder')}
                value={b2bForm.clientName}
                onChange={(e) => setB2bForm((p) => ({ ...p, clientName: e.target.value }))}
                className="rounded-xl border border-[var(--rm-border)] bg-[var(--rm-surface-soft)] px-3 py-2"
              />
              <input
                placeholder={t('hotelFinanceSuite.b2bClientCompanyPlaceholder')}
                value={b2bForm.clientCompany}
                onChange={(e) => setB2bForm((p) => ({ ...p, clientCompany: e.target.value }))}
                className="rounded-xl border border-[var(--rm-border)] bg-[var(--rm-surface-soft)] px-3 py-2"
              />
              <input
                placeholder={t('hotelFinanceSuite.b2bTaxIdPlaceholder')}
                value={b2bForm.clientTaxId}
                onChange={(e) => setB2bForm((p) => ({ ...p, clientTaxId: e.target.value }))}
                className="rounded-xl border border-[var(--rm-border)] bg-[var(--rm-surface-soft)] px-3 py-2"
              />
              <input
                placeholder={t('hotelFinanceSuite.b2bFnePlaceholder')}
                value={b2bForm.fneReference}
                onChange={(e) => setB2bForm((p) => ({ ...p, fneReference: e.target.value }))}
                className="rounded-xl border border-[var(--rm-border)] bg-[var(--rm-surface-soft)] px-3 py-2"
              />
              <input
                type="date"
                value={b2bForm.dueDate}
                onChange={(e) => setB2bForm((p) => ({ ...p, dueDate: e.target.value }))}
                className="rounded-xl border border-[var(--rm-border)] bg-[var(--rm-surface-soft)] px-3 py-2"
              />
              <input
                type="number"
                min={0}
                placeholder={t('hotelFinanceSuite.b2bCityTaxPlaceholder')}
                value={b2bForm.cityTaxXof}
                onChange={(e) => setB2bForm((p) => ({ ...p, cityTaxXof: Number(e.target.value) }))}
                className="rounded-xl border border-[var(--rm-border)] bg-[var(--rm-surface-soft)] px-3 py-2"
              />
            </div>
            <div className="grid grid-cols-1 md:grid-cols-4 gap-3 text-xs">
              <input
                required
                placeholder={t('hotelFinanceSuite.b2bDescPlaceholder')}
                value={b2bForm.description}
                onChange={(e) => setB2bForm((p) => ({ ...p, description: e.target.value }))}
                className="md:col-span-2 rounded-xl border border-[var(--rm-border)] bg-[var(--rm-surface-soft)] px-3 py-2"
              />
              <input
                type="number"
                min={1}
                placeholder={t('hotelFinanceSuite.b2bQtyPlaceholder')}
                value={b2bForm.quantity}
                onChange={(e) => setB2bForm((p) => ({ ...p, quantity: Number(e.target.value) }))}
                className="rounded-xl border border-[var(--rm-border)] bg-[var(--rm-surface-soft)] px-3 py-2"
              />
              <input
                type="number"
                min={0}
                placeholder={t('hotelFinanceSuite.b2bUnitPricePlaceholder')}
                value={b2bForm.unitPriceXof}
                onChange={(e) => setB2bForm((p) => ({ ...p, unitPriceXof: Number(e.target.value) }))}
                className="rounded-xl border border-[var(--rm-border)] bg-[var(--rm-surface-soft)] px-3 py-2"
              />
            </div>
            <div className="flex flex-wrap justify-end gap-2">
              <button
                type="button"
                onClick={() =>
                  setB2bForm({
                    docType: 'INVOICE',
                    companyId: '',
                    clientName: '',
                    clientCompany: '',
                    clientTaxId: '',
                    clientEmail: '',
                    clientPhone: '',
                    description: t('hotelFinanceSuite.b2bDefaultDesc'),
                    quantity: 1,
                    unitPriceXof: 50000,
                    taxRatePercent: 18,
                    cityTaxXof: 0,
                    fneReference: '',
                    dueDate: '',
                  })
                }
                className="rounded-xl border border-[var(--rm-border)] bg-[var(--rm-surface)] px-3.5 py-2 text-xs font-medium text-[var(--rm-ink-muted)] hover:text-[var(--rm-ink)] hover:bg-[var(--rm-surface-hover)] cursor-pointer transition-colors whitespace-nowrap"
              >
                {t('hotelFinanceSuite.cancel')}
              </button>
              <button
                type="submit"
                disabled={saving}
                className="inline-flex items-center gap-1.5 rounded-xl bg-[#1D2623] dark:bg-[#2E8A73] px-4 py-2 text-xs font-bold text-white cursor-pointer disabled:opacity-50"
              >
                <Plus className="w-3.5 h-3.5" />
                <span>{t('hotelFinanceSuite.b2bIssueBtn')}</span>
              </button>
            </div>
          </form>
        )}

        {/* Liste des factures B2B & FNE Hôtel */}
        <div className="rounded-2xl border border-[var(--rm-border)] bg-[var(--rm-surface)] p-5 space-y-3">
          <h3 className="text-sm font-extrabold text-[var(--rm-ink)]">{t('hotelFinanceSuite.b2bDocsTitle', { count: data.b2bInvoices.length })}</h3>
          {data.b2bInvoices.length === 0 ? (
            <p className="text-xs text-[var(--rm-ink-muted)] py-6 text-center">{t('hotelFinanceSuite.b2bDocsEmpty')}</p>
          ) : (
            <div className="overflow-x-auto">
              <table className="w-full text-xs">
                <thead>
                  <tr className="text-left text-[var(--rm-ink-muted)] border-b border-[var(--rm-border)]">
                    <th className="py-2 pr-3">{t('hotelFinanceSuite.colDocNumber')}</th>
                    <th className="py-2 pr-3">{t('hotelFinanceSuite.colType')}</th>
                    <th className="py-2 pr-3">{t('hotelFinanceSuite.colClientCompany')}</th>
                    <th className="py-2 pr-3">{t('hotelFinanceSuite.colFneRef')}</th>
                    <th className="py-2 pr-3 text-right">{t('hotelFinanceSuite.colTotalTtc')}</th>
                    <th className="py-2 pr-3">{t('hotelFinanceSuite.colStatus')}</th>
                    {canWrite && <th className="py-2 text-right">{t('hotelFinanceSuite.colActions')}</th>}
                  </tr>
                </thead>
                <tbody className="divide-y divide-[var(--rm-border)]">
                  {data.b2bInvoices.map((doc) => (
                    <tr key={doc.id}>
                      <td className="py-2.5 pr-3 font-extrabold text-[var(--rm-ink)]">{doc.docNumber}</td>
                      <td className="py-2.5 pr-3">{t(`hotelFinanceSuite.b2bDocTypes.${doc.docType}`, { defaultValue: B2B_DOC_TYPE_LABELS[doc.docType] })}</td>
                      <td className="py-2.5 pr-3">
                        <div className="font-bold text-[var(--rm-ink)]">{doc.clientCompany || doc.clientName}</div>
                        {doc.clientTaxId && <div className="text-[11px] text-[var(--rm-ink-muted)]">{t('hotelFinanceSuite.nccPrefix', { id: doc.clientTaxId })}</div>}
                      </td>
                      <td className="py-2.5 pr-3 text-[var(--rm-ink-muted)]">{doc.fneReference || '—'}</td>
                      <td className="py-2.5 pr-3 text-right font-extrabold">{formatFcfa(doc.totalXof)}</td>
                      <td className="py-2.5 pr-3 font-bold">{t(`hotelFinanceSuite.b2bStatuses.${doc.status}`, { defaultValue: B2B_STATUS_LABELS[doc.status] })}</td>
                      {canWrite && (
                        <td className="py-2.5 text-right space-x-2">
                          {doc.status !== 'PAID' && (
                            <button
                              type="button"
                              onClick={() => void handleMarkB2bPaid(doc)}
                              className="text-emerald-600 font-bold hover:underline cursor-pointer"
                            >
                              {t('hotelFinanceSuite.settleBtn')}
                            </button>
                          )}
                          <button
                            type="button"
                            onClick={() =>
                              setConfirmDelete({ kind: 'b2b', id: doc.id, label: doc.docNumber })
                            }
                            aria-label={t('hotelFinanceSuite.deleteB2bAria')}
                            className="text-rose-600 font-bold hover:underline cursor-pointer"
                          >
                            <Trash2 className="w-3.5 h-3.5 inline" />
                          </button>
                        </td>
                      )}
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          )}
        </div>

        {/* Rapprochement Transferts Restauration -> Chambres */}
        <div className="rounded-2xl border border-[var(--rm-border)] bg-[var(--rm-surface)] p-5 space-y-3">
          <div className="flex flex-wrap items-center justify-between gap-2">
            <h3 className="text-sm font-extrabold text-[var(--rm-ink)] flex items-center gap-2">
              <UtensilsCrossed className="w-4 h-4 text-[#1F6F5C] dark:text-[#56C0A6]" />
              <span>{t('hotelFinanceSuite.transfersTitle', { count: data.restaurantTransfers.length })}</span>
            </h3>
            <span className="text-[11px] font-semibold text-[var(--rm-ink-muted)]">
              {t('hotelFinanceSuite.transfersSubtitle')}
            </span>
          </div>
          {data.restaurantTransfers.length === 0 ? (
            <p className="text-xs text-[var(--rm-ink-muted)] py-6 text-center">
              {t('hotelFinanceSuite.transfersEmpty')}
            </p>
          ) : (
            <div className="overflow-x-auto">
              <table className="w-full text-xs">
                <thead>
                  <tr className="text-left text-[var(--rm-ink-muted)] border-b border-[var(--rm-border)]">
                    <th className="py-2 pr-3">{t('hotelFinanceSuite.colOrder')}</th>
                    <th className="py-2 pr-3">{t('hotelFinanceSuite.colRoomService')}</th>
                    <th className="py-2 pr-3">{t('hotelFinanceSuite.colStayGuest')}</th>
                    <th className="py-2 pr-3 text-right">{t('hotelFinanceSuite.colAmount')}</th>
                    <th className="py-2 pr-3">{t('hotelFinanceSuite.colFinStatus')}</th>
                    <th className="py-2 text-right">{t('hotelFinanceSuite.colDate')}</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-[var(--rm-border)]">
                  {data.restaurantTransfers.map((tr) => (
                    <tr key={tr.orderId}>
                      <td className="py-2.5 pr-3 font-extrabold text-[var(--rm-ink)]">{tr.orderNumber}</td>
                      <td className="py-2.5 pr-3 font-semibold">{t('hotelFinanceSuite.roomShort', { number: tr.roomNumber || '?' })} · {tr.serviceLabel}</td>
                      <td className="py-2.5 pr-3">{tr.stayReference} · {tr.guestName}</td>
                      <td className="py-2.5 pr-3 text-right font-extrabold">{formatFcfa(tr.totalXof)}</td>
                      <td className="py-2.5 pr-3 font-bold">
                        <span className={tr.hotelChargeStatus === 'SETTLED_BY_HOTEL' ? 'text-emerald-600' : 'text-amber-600'}>
                          {tr.hotelChargeStatus === 'SETTLED_BY_HOTEL' ? t('hotelFinanceSuite.settledByHotel') : t('hotelFinanceSuite.chargedToRoom')}
                        </span>
                      </td>
                      <td className="py-2.5 text-right text-[var(--rm-ink-muted)]">{formatShortDateFr(tr.createdAt)}</td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          )}
        </div>
      </div>
    );
  }

  return (
    <div className="space-y-5">
      {/* Bannière d'isolation */}
      <div className="rounded-2xl border border-teal-200 dark:border-teal-800/50 bg-teal-50/70 dark:bg-teal-950/20 px-4 py-3 flex flex-wrap items-center justify-between gap-2">
        <div className="text-xs text-[var(--rm-ink)]">
          <span className="font-extrabold">{t('hotelFinanceSuite.mgmtBannerTitle')}</span>{t('hotelFinanceSuite.mgmtBannerDesc')}
        </div>
        <button
          type="button"
          onClick={() => void loadWorkspace()}
          className="inline-flex items-center gap-1.5 rounded-lg border border-[var(--rm-border)] bg-[var(--rm-surface)] px-2.5 py-1 text-xs font-bold cursor-pointer"
        >
          <RefreshCw className="w-3.5 h-3.5" />
          <span>{t('hotelFinanceSuite.refresh')}</span>
        </button>
      </div>

      {/* Navigation des 12 modules */}
      <div className="grid grid-cols-2 sm:grid-cols-3 lg:grid-cols-4 xl:grid-cols-6 gap-2">
        {HOTEL_MODULES.map((mod) => {
          const Icon = mod.icon;
          const active = activeSection === mod.key;
          return (
            <button
              key={mod.key}
              type="button"
              onClick={() => onSectionChange(mod.key)}
              className={`flex items-center gap-2 rounded-xl border px-3 py-2.5 text-left text-xs font-bold transition-colors cursor-pointer ${
                active
                  ? 'border-[#2E8A73] bg-[#1D2623] dark:bg-[#2E8A73] text-white'
                  : 'border-[var(--rm-border)] bg-[var(--rm-surface)] text-[var(--rm-ink)] hover:border-[#2E8A73]'
              }`}
            >
              <Icon className="w-3.5 h-3.5 shrink-0" />
              <span className="truncate">{t(`hotelFinanceSuite.modules.${mod.key}`, { defaultValue: mod.label })}</span>
            </button>
          );
        })}
      </div>

      {/* 1. TABLEAU DE BORD */}
      {activeSection === 'dashboard' && (
        <div className="space-y-4">
          <div className="grid grid-cols-1 sm:grid-cols-2 xl:grid-cols-4 gap-4">
            <div className="rounded-2xl border border-[var(--rm-border)] bg-[var(--rm-surface)] p-5">
              <p className="text-xs text-[var(--rm-ink-muted)] font-semibold">{t('hotelFinanceSuite.dashHotelRevenue')}</p>
              <p className="text-2xl font-extrabold text-[var(--rm-ink)] mt-2">{formatFcfa(data.hotelOwnRevenueXof)}</p>
              <p className="text-[11px] text-[var(--rm-ink-muted)] mt-1">{t('hotelFinanceSuite.dashHotelRevenueSub')}</p>
            </div>
            <div className="rounded-2xl border border-[var(--rm-border)] bg-[var(--rm-surface)] p-5">
              <p className="text-xs text-[var(--rm-ink-muted)] font-semibold">{t('hotelFinanceSuite.dashRestoCharged')}</p>
              <p className="text-2xl font-extrabold text-[#1F6F5C] dark:text-[#56C0A6] mt-2">{formatFcfa(data.restaurantChargedTotalXof)}</p>
              <p className="text-[11px] text-[var(--rm-ink-muted)] mt-1">
                {t('hotelFinanceSuite.dashRestoChargedSub', {
                  settled: formatFcfa(data.restaurantSettledTotalXof),
                  pending: formatFcfa(data.restaurantPendingTotalXof),
                })}
              </p>
            </div>
            <div className="rounded-2xl border border-[var(--rm-border)] bg-[var(--rm-surface)] p-5">
              <p className="text-xs text-[var(--rm-ink-muted)] font-semibold">{t('hotelFinanceSuite.dashHotelExpenses')}</p>
              <p className="text-2xl font-extrabold text-rose-600 mt-2">{formatFcfa(summary.expensesTotalXof)}</p>
              <p className="text-[11px] text-[var(--rm-ink-muted)] mt-1">{t('hotelFinanceSuite.dashNetMargin', { amount: formatFcfa(summary.netOperatingMarginXof) })}</p>
            </div>
            <div className="rounded-2xl border border-[var(--rm-border)] bg-[var(--rm-surface)] p-5">
              <p className="text-xs text-[var(--rm-ink-muted)] font-semibold">{t('hotelFinanceSuite.dashAdrRevPar')}</p>
              <p className="text-2xl font-extrabold text-[var(--rm-ink)] mt-2">{formatFcfa(summary.adrXof)}</p>
              <p className="text-[11px] text-[var(--rm-ink-muted)] mt-1">{t('hotelFinanceSuite.dashAdrRevParSub', { revPar: formatFcfa(summary.revParXof), nights: summary.nightsSold })}</p>
            </div>
          </div>

          <div className="rounded-2xl border border-[var(--rm-border)] bg-[var(--rm-surface)] p-5">
            <h3 className="text-sm font-extrabold text-[var(--rm-ink)] mb-3">{t('hotelFinanceSuite.dashPolesSummary')}</h3>
            <div className="grid grid-cols-2 sm:grid-cols-4 gap-3 text-xs">
              <div className="rounded-xl bg-[var(--rm-surface-soft)] p-3">
                <p className="text-[var(--rm-ink-muted)]">{t('hotelFinanceSuite.dashStayPayments')}</p>
                <p className="font-extrabold text-[var(--rm-ink)] mt-1">{formatFcfa(summary.collectedTotalXof)}</p>
              </div>
              <div className="rounded-xl bg-[var(--rm-surface-soft)] p-3">
                <p className="text-[var(--rm-ink-muted)]">{t('hotelFinanceSuite.dashSupplierPayables')}</p>
                <p className="font-extrabold text-[var(--rm-ink)] mt-1">{formatFcfa(data.totalPayablesXof)}</p>
              </div>
              <div className="rounded-xl bg-[var(--rm-surface-soft)] p-3">
                <p className="text-[var(--rm-ink-muted)]">{t('hotelFinanceSuite.dashHotelPayroll')}</p>
                <p className="font-extrabold text-[var(--rm-ink)] mt-1">{formatFcfa(data.payrollTotalNetXof)}</p>
              </div>
              <div className="rounded-xl bg-[var(--rm-surface-soft)] p-3">
                <p className="text-[var(--rm-ink-muted)]">{t('hotelFinanceSuite.dashStayReceivables')}</p>
                <p className="font-extrabold text-amber-600 mt-1">{formatFcfa(summary.pendingBalanceXof)}</p>
              </div>
            </div>
          </div>
        </div>
      )}

      {/* 2. FINANCES ET TRÉSORERIE */}
      {activeSection === 'treasury' && (
        <div className="space-y-4">
          <div className="grid grid-cols-1 md:grid-cols-3 gap-4">
            <div className="rounded-2xl border border-[var(--rm-border)] bg-[var(--rm-surface)] p-5">
              <p className="text-xs font-semibold text-[var(--rm-ink-muted)]">{t('hotelFinanceSuite.treasuryNetCash')}</p>
              <p className="text-2xl font-extrabold text-[var(--rm-ink)] mt-2">{formatFcfa(summary.netCashFlowXof)}</p>
              <p className="text-[11px] text-[var(--rm-ink-muted)] mt-1">
                {t('hotelFinanceSuite.treasuryNetCashSub', {
                  inflows: formatFcfa(summary.collectedTotalXof),
                  outflows: formatFcfa(summary.expensesTotalXof),
                })}
              </p>
            </div>
            <div className="rounded-2xl border border-[var(--rm-border)] bg-[var(--rm-surface)] p-5">
              <p className="text-xs font-semibold text-[var(--rm-ink-muted)]">{t('hotelFinanceSuite.treasuryRestoSettled')}</p>
              <p className="text-2xl font-extrabold text-emerald-600 mt-2">{formatFcfa(data.restaurantSettledTotalXof)}</p>
              <p className="text-[11px] text-[var(--rm-ink-muted)] mt-1">{t('hotelFinanceSuite.treasuryRestoSettledSub')}</p>
            </div>
            <div className="rounded-2xl border border-[var(--rm-border)] bg-[var(--rm-surface)] p-5">
              <p className="text-xs font-semibold text-[var(--rm-ink-muted)]">{t('hotelFinanceSuite.treasuryRestoPending')}</p>
              <p className="text-2xl font-extrabold text-amber-600 mt-2">{formatFcfa(data.restaurantPendingTotalXof)}</p>
              <p className="text-[11px] text-[var(--rm-ink-muted)] mt-1">{t('hotelFinanceSuite.treasuryRestoPendingSub')}</p>
            </div>
          </div>

          <div className="rounded-2xl border border-[var(--rm-border)] bg-[var(--rm-surface)] p-5 space-y-3">
            <h3 className="text-sm font-extrabold text-[var(--rm-ink)]">{t('hotelFinanceSuite.treasuryByMethodTitle')}</h3>
            {summary.paymentsByMethod.length === 0 ? (
              <p className="text-xs text-[var(--rm-ink-muted)] py-4">{t('hotelFinanceSuite.treasuryByMethodEmpty')}</p>
            ) : (
              <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 gap-3 text-xs">
                {summary.paymentsByMethod.map((item) => (
                  <div key={item.category} className="rounded-xl border border-[var(--rm-border)] p-3 flex items-center justify-between">
                    <span className="font-bold">{t(`hotelEnums.paymentMethod.${item.category}`, { defaultValue: item.label })} ({item.count})</span>
                    <span className="font-extrabold">{formatFcfa(item.amountXof)}</span>
                  </div>
                ))}
              </div>
            )}
          </div>
        </div>
      )}

      {/* 3. CAISSES ET ENCAISSEMENTS (RÉCEPTION HÔTEL) */}
      {activeSection === 'register' && (
        <div className="space-y-4">
          {canWrite && (
            <div className="rounded-2xl border border-[var(--rm-border)] bg-[var(--rm-surface)] p-5 space-y-3">
              <h3 className="text-sm font-extrabold text-[var(--rm-ink)] flex items-center gap-2">
                <Banknote className="w-4 h-4 text-[#2E8A73] dark:text-[#56C0A6]" />
                <span>{openSession ? t('hotelFinanceSuite.registerCloseTitle') : t('hotelFinanceSuite.registerOpenTitle')}</span>
              </h3>
              {!openSession ? (
                <form onSubmit={handleOpenCash} className="grid grid-cols-1 md:grid-cols-3 gap-3 text-xs">
                  <input
                    type="number"
                    min={0}
                    placeholder={t('hotelFinanceSuite.registerOpeningFloatPlaceholder')}
                    value={cashOpenFloat}
                    onChange={(e) => setCashOpenFloat(Number(e.target.value))}
                    className="rounded-xl border border-[var(--rm-border)] bg-[var(--rm-surface-soft)] px-3 py-2"
                  />
                  <input
                    placeholder={t('hotelFinanceSuite.registerOpeningNotesPlaceholder')}
                    value={cashOpenNotes}
                    onChange={(e) => setCashOpenNotes(e.target.value)}
                    className="rounded-xl border border-[var(--rm-border)] bg-[var(--rm-surface-soft)] px-3 py-2"
                  />
                  <div className="flex items-center gap-2">
                    <button
                      type="button"
                      onClick={() => {
                        setCashOpenFloat(0);
                        setCashOpenNotes('');
                      }}
                      className="rounded-xl border border-[var(--rm-border)] bg-[var(--rm-surface)] px-3 py-2 text-xs font-medium text-[var(--rm-ink-muted)] hover:text-[var(--rm-ink)] hover:bg-[var(--rm-surface-hover)] cursor-pointer transition-colors whitespace-nowrap"
                    >
                      {t('hotelFinanceSuite.cancel')}
                    </button>
                    <button
                      type="submit"
                      disabled={saving}
                      className="flex-1 rounded-xl bg-[#1D2623] dark:bg-[#2E8A73] px-4 py-2 font-bold text-white cursor-pointer whitespace-nowrap"
                    >
                      {t('hotelFinanceSuite.registerOpenBtn')}
                    </button>
                  </div>
                </form>
              ) : (
                <form onSubmit={handleCloseCash} className="grid grid-cols-1 md:grid-cols-4 gap-3 text-xs items-center">
                  <div className="rounded-xl bg-teal-50 dark:bg-teal-950/30 p-2.5">
                    <span className="text-[var(--rm-ink-muted)]">{t('hotelFinanceSuite.registerOpenedOn', { date: formatShortDateFr(openSession.openedAt) })}</span>
                    <div className="font-extrabold">{t('hotelFinanceSuite.registerFloatLabel', { amount: formatFcfa(openSession.openingFloatXof) })}</div>
                  </div>
                  <input
                    type="number"
                    min={0}
                    required
                    placeholder={t('hotelFinanceSuite.registerCountedPlaceholder')}
                    value={cashCloseCounted}
                    onChange={(e) => setCashCloseCounted(Number(e.target.value))}
                    className="rounded-xl border border-[var(--rm-border)] bg-[var(--rm-surface-soft)] px-3 py-2"
                  />
                  <input
                    placeholder={t('hotelFinanceSuite.registerClosingNotesPlaceholder')}
                    value={cashCloseNotes}
                    onChange={(e) => setCashCloseNotes(e.target.value)}
                    className="rounded-xl border border-[var(--rm-border)] bg-[var(--rm-surface-soft)] px-3 py-2"
                  />
                  <div className="flex items-center gap-2">
                    <button
                      type="button"
                      onClick={() => {
                        setCashCloseCounted(0);
                        setCashCloseNotes('');
                      }}
                      className="rounded-xl border border-[var(--rm-border)] bg-[var(--rm-surface)] px-3 py-2 text-xs font-medium text-[var(--rm-ink-muted)] hover:text-[var(--rm-ink)] hover:bg-[var(--rm-surface-hover)] cursor-pointer transition-colors whitespace-nowrap"
                    >
                      {t('hotelFinanceSuite.cancel')}
                    </button>
                    <button
                      type="submit"
                      disabled={saving}
                      className="flex-1 rounded-xl bg-[#1F6F5C] px-4 py-2 font-bold text-white cursor-pointer whitespace-nowrap"
                    >
                      {t('hotelFinanceSuite.registerCloseBtn')}
                    </button>
                  </div>
                </form>
              )}
            </div>
          )}

          <div className="rounded-2xl border border-[var(--rm-border)] bg-[var(--rm-surface)] p-5 space-y-3">
            <h3 className="text-sm font-extrabold text-[var(--rm-ink)]">{t('hotelFinanceSuite.registerHistoryTitle', { count: data.cashSessions.length })}</h3>
            {data.cashSessions.length === 0 ? (
              <p className="text-xs text-[var(--rm-ink-muted)] py-4 text-center">{t('hotelFinanceSuite.registerHistoryEmpty')}</p>
            ) : (
              <div className="overflow-x-auto">
                <table className="w-full text-xs">
                  <thead>
                    <tr className="text-left text-[var(--rm-ink-muted)] border-b border-[var(--rm-border)]">
                      <th className="py-2 pr-3">{t('hotelFinanceSuite.colOpening')}</th>
                      <th className="py-2 pr-3">{t('hotelFinanceSuite.colStatus')}</th>
                      <th className="py-2 pr-3 text-right">{t('hotelFinanceSuite.colFloat')}</th>
                      <th className="py-2 pr-3 text-right">{t('hotelFinanceSuite.colExpected')}</th>
                      <th className="py-2 pr-3 text-right">{t('hotelFinanceSuite.colCounted')}</th>
                      <th className="py-2 text-right">{t('hotelFinanceSuite.colVariance')}</th>
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-[var(--rm-border)]">
                    {data.cashSessions.map((cs) => (
                      <tr key={cs.id}>
                        <td className="py-2 pr-3">{formatShortDateFr(cs.openedAt)} · {cs.openedByName}</td>
                        <td className="py-2 pr-3 font-bold">{cs.status === 'OPEN' ? t('hotelFinanceSuite.statusOpen') : t('hotelFinanceSuite.statusClosed')}</td>
                        <td className="py-2 pr-3 text-right">{formatFcfa(cs.openingFloatXof)}</td>
                        <td className="py-2 pr-3 text-right">{formatFcfa(cs.expectedCashXof)}</td>
                        <td className="py-2 pr-3 text-right">{cs.countedCashXof !== null ? formatFcfa(cs.countedCashXof) : '—'}</td>
                        <td className={`py-2 text-right font-extrabold ${cs.varianceXof === 0 ? 'text-emerald-600' : 'text-amber-600'}`}>
                          {formatFcfa(cs.varianceXof)}
                        </td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
            )}
          </div>
        </div>
      )}

      {/* 4. DÉPENSES ET CHARGES */}
      {activeSection === 'expenses' && (
        <div className="space-y-4">
          {canWrite && (
            <form onSubmit={handleCreateExpense} className="rounded-2xl border border-[var(--rm-border)] bg-[var(--rm-surface)] p-5 grid grid-cols-1 md:grid-cols-6 gap-3 text-xs">
              <select
                value={expenseForm.category}
                onChange={(e) => setExpenseForm((p) => ({ ...p, category: e.target.value as HotelExpenseCategory }))}
                className="rounded-xl border border-[var(--rm-border)] bg-[var(--rm-surface-soft)] px-3 py-2"
              >
                {Object.entries(HOTEL_EXPENSE_CATEGORY_LABELS).map(([k, v]) => (
                  <option key={k} value={k}>{t(`hotelEnums.expenseCategory.${k}`, { defaultValue: v })}</option>
                ))}
              </select>
              <input
                required
                placeholder={t('hotelFinanceSuite.expenseDescPlaceholder')}
                value={expenseForm.description}
                onChange={(e) => setExpenseForm((p) => ({ ...p, description: e.target.value }))}
                className="md:col-span-2 rounded-xl border border-[var(--rm-border)] bg-[var(--rm-surface-soft)] px-3 py-2"
              />
              <input
                placeholder={t('hotelFinanceSuite.expenseSupplierPlaceholder')}
                value={expenseForm.supplier}
                onChange={(e) => setExpenseForm((p) => ({ ...p, supplier: e.target.value }))}
                className="rounded-xl border border-[var(--rm-border)] bg-[var(--rm-surface-soft)] px-3 py-2"
              />
              <input
                type="number"
                min={1}
                required
                value={expenseForm.amountXof}
                onChange={(e) => setExpenseForm((p) => ({ ...p, amountXof: Number(e.target.value) }))}
                className="rounded-xl border border-[var(--rm-border)] bg-[var(--rm-surface-soft)] px-3 py-2"
              />
              <div className="flex items-center gap-1.5">
                <button
                  type="button"
                  onClick={() =>
                    setExpenseForm({
                      category: 'HOUSEKEEPING',
                      description: '',
                      supplier: '',
                      amountXof: 10000,
                      paymentMethod: 'CASH',
                      expenseDate: today,
                      reference: '',
                    })
                  }
                  className="rounded-xl border border-[var(--rm-border)] bg-[var(--rm-surface)] px-2.5 py-2 text-xs font-medium text-[var(--rm-ink-muted)] hover:text-[var(--rm-ink)] hover:bg-[var(--rm-surface-hover)] cursor-pointer transition-colors whitespace-nowrap"
                >
                  {t('hotelFinanceSuite.cancel')}
                </button>
                <button type="submit" disabled={saving} className="flex-1 rounded-xl bg-[#1F6F5C] text-white font-bold px-3 py-2 cursor-pointer">
                  {t('hotelFinanceSuite.add')}
                </button>
              </div>
            </form>
          )}
          <div className="rounded-2xl border border-[var(--rm-border)] bg-[var(--rm-surface)] p-5 space-y-3">
            <h3 className="text-sm font-extrabold text-[var(--rm-ink)]">{t('hotelFinanceSuite.expensesListTitle', { count: summary.expenses.length })}</h3>
            {summary.expenses.length === 0 ? (
              <p className="text-xs text-[var(--rm-ink-muted)] py-4 text-center">{t('hotelFinanceSuite.expensesEmpty')}</p>
            ) : (
              <div className="overflow-x-auto">
                <table className="w-full text-xs">
                  <thead>
                    <tr className="text-left text-[var(--rm-ink-muted)] border-b border-[var(--rm-border)]">
                      <th className="py-2 pr-3">{t('hotelFinanceSuite.colDate')}</th>
                      <th className="py-2 pr-3">{t('hotelFinanceSuite.colCategory')}</th>
                      <th className="py-2 pr-3">{t('hotelFinanceSuite.colDescription')}</th>
                      <th className="py-2 pr-3">{t('hotelFinanceSuite.colSupplier')}</th>
                      <th className="py-2 pr-3 text-right">{t('hotelFinanceSuite.colAmount')}</th>
                      {canWrite && <th className="py-2 text-right">{t('hotelFinanceSuite.colAction')}</th>}
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-[var(--rm-border)]">
                    {summary.expenses.map((exp) => (
                      <tr key={exp.id}>
                        <td className="py-2 pr-3">{formatShortDateFr(exp.expenseDate)}</td>
                        <td className="py-2 pr-3">{t(`hotelEnums.expenseCategory.${exp.category}`, { defaultValue: HOTEL_EXPENSE_CATEGORY_LABELS[exp.category] })}</td>
                        <td className="py-2 pr-3 font-semibold">{exp.description}</td>
                        <td className="py-2 pr-3 text-[var(--rm-ink-muted)]">{exp.supplier || '—'}</td>
                        <td className="py-2 pr-3 text-right font-extrabold">{formatFcfa(exp.amountXof)}</td>
                        {canWrite && (
                          <td className="py-2 text-right">
                            <button
                              type="button"
                              onClick={() =>
                                setConfirmDelete({
                                  kind: 'expense',
                                  id: exp.id,
                                  label: exp.description,
                                })
                              }
                              aria-label={t('hotelFinanceSuite.deleteExpenseAria')}
                              className="text-rose-600 cursor-pointer"
                            >
                              <Trash2 className="w-3.5 h-3.5 inline" />
                            </button>
                          </td>
                        )}
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
            )}
          </div>
        </div>
      )}

      {/* 5. ACHATS ET FOURNISSEURS */}
      {activeSection === 'suppliers' && (
        <div className="space-y-4">
          {canWrite && (
            <div className="grid grid-cols-1 lg:grid-cols-2 gap-4">
              <form onSubmit={handleCreateSupplier} className="rounded-2xl border border-[var(--rm-border)] bg-[var(--rm-surface)] p-5 space-y-3 text-xs">
                <h3 className="text-sm font-extrabold text-[var(--rm-ink)]">{t('hotelFinanceSuite.newSupplierTitle')}</h3>
                <div className="grid grid-cols-2 gap-2">
                  <input required placeholder={t('hotelFinanceSuite.supplierNamePlaceholder')} value={supplierForm.name} onChange={(e) => setSupplierForm((p) => ({ ...p, name: e.target.value }))} className="rounded-xl border border-[var(--rm-border)] bg-[var(--rm-surface-soft)] px-3 py-2" />
                  <select value={supplierForm.category} onChange={(e) => setSupplierForm((p) => ({ ...p, category: e.target.value as HotelExpenseCategory }))} className="rounded-xl border border-[var(--rm-border)] bg-[var(--rm-surface-soft)] px-3 py-2">
                    {Object.entries(HOTEL_EXPENSE_CATEGORY_LABELS).map(([k, v]) => <option key={k} value={k}>{t(`hotelEnums.expenseCategory.${k}`, { defaultValue: v })}</option>)}
                  </select>
                  <input placeholder={t('hotelFinanceSuite.supplierContactPlaceholder')} value={supplierForm.contactName} onChange={(e) => setSupplierForm((p) => ({ ...p, contactName: e.target.value }))} className="rounded-xl border border-[var(--rm-border)] bg-[var(--rm-surface-soft)] px-3 py-2" />
                  <input placeholder={t('hotelFinanceSuite.supplierPhonePlaceholder')} value={supplierForm.phone} onChange={(e) => setSupplierForm((p) => ({ ...p, phone: e.target.value }))} className="rounded-xl border border-[var(--rm-border)] bg-[var(--rm-surface-soft)] px-3 py-2" />
                </div>
                <div className="flex items-center gap-2">
                  <button
                    type="button"
                    onClick={() =>
                      setSupplierForm({
                        name: '',
                        category: 'HOUSEKEEPING',
                        contactName: '',
                        phone: '',
                        email: '',
                        taxId: '',
                      })
                    }
                    className="rounded-xl border border-[var(--rm-border)] bg-[var(--rm-surface)] px-3 py-2 text-xs font-medium text-[var(--rm-ink-muted)] hover:text-[var(--rm-ink)] hover:bg-[var(--rm-surface-hover)] cursor-pointer transition-colors whitespace-nowrap"
                  >
                    {t('hotelFinanceSuite.cancel')}
                  </button>
                  <button type="submit" disabled={saving} className="rounded-xl bg-[#1D2623] dark:bg-[#2E8A73] text-white font-bold px-4 py-2 cursor-pointer">
                    {t('hotelFinanceSuite.addSupplierBtn')}
                  </button>
                </div>
              </form>

              <form onSubmit={handleCreatePo} className="rounded-2xl border border-[var(--rm-border)] bg-[var(--rm-surface)] p-5 space-y-3 text-xs">
                <h3 className="text-sm font-extrabold text-[var(--rm-ink)]">{t('hotelFinanceSuite.newPoTitle')}</h3>
                <div className="grid grid-cols-2 gap-2">
                  <select value={poForm.supplierId} onChange={(e) => setPoForm((p) => ({ ...p, supplierId: e.target.value }))} className="rounded-xl border border-[var(--rm-border)] bg-[var(--rm-surface-soft)] px-3 py-2">
                    <option value="">{t('hotelFinanceSuite.poSupplierOpt')}</option>
                    {data.suppliers.map((s) => <option key={s.id} value={s.id}>{s.name}</option>)}
                  </select>
                  <input type="date" value={poForm.orderDate} onChange={(e) => setPoForm((p) => ({ ...p, orderDate: e.target.value }))} className="rounded-xl border border-[var(--rm-border)] bg-[var(--rm-surface-soft)] px-3 py-2" />
                  <input required placeholder={t('hotelFinanceSuite.poDescPlaceholder')} value={poForm.description} onChange={(e) => setPoForm((p) => ({ ...p, description: e.target.value }))} className="rounded-xl border border-[var(--rm-border)] bg-[var(--rm-surface-soft)] px-3 py-2" />
                  <input type="number" min={1} required placeholder={t('hotelFinanceSuite.poAmountPlaceholder')} value={poForm.amountXof} onChange={(e) => setPoForm((p) => ({ ...p, amountXof: Number(e.target.value) }))} className="rounded-xl border border-[var(--rm-border)] bg-[var(--rm-surface-soft)] px-3 py-2" />
                </div>
                <div className="flex items-center gap-2">
                  <button
                    type="button"
                    onClick={() =>
                      setPoForm({
                        supplierId: '',
                        description: '',
                        amountXof: 25000,
                        paidXof: 0,
                        status: 'ORDERED',
                        orderDate: today,
                      })
                    }
                    className="rounded-xl border border-[var(--rm-border)] bg-[var(--rm-surface)] px-3 py-2 text-xs font-medium text-[var(--rm-ink-muted)] hover:text-[var(--rm-ink)] hover:bg-[var(--rm-surface-hover)] cursor-pointer transition-colors whitespace-nowrap"
                  >
                    {t('hotelFinanceSuite.cancel')}
                  </button>
                  <button type="submit" disabled={saving} className="rounded-xl bg-[#1F6F5C] text-white font-bold px-4 py-2 cursor-pointer">
                    {t('hotelFinanceSuite.createPoBtn')}
                  </button>
                </div>
              </form>
            </div>
          )}

          <div className="grid grid-cols-1 lg:grid-cols-2 gap-4">
            <div className="rounded-2xl border border-[var(--rm-border)] bg-[var(--rm-surface)] p-5 space-y-2">
              <h3 className="text-sm font-extrabold">{t('hotelFinanceSuite.suppliersListTitle', { count: data.suppliers.length })}</h3>
              {data.suppliers.length === 0 ? (
                <p className="text-xs text-[var(--rm-ink-muted)] py-3">{t('hotelFinanceSuite.suppliersEmpty')}</p>
              ) : (
                <div className="divide-y divide-[var(--rm-border)] text-xs">
                  {data.suppliers.map((s) => (
                    <div key={s.id} className="py-2 flex items-center justify-between gap-2">
                      <div>
                        <p className="font-bold">{s.name}</p>
                        <p className="text-[11px] text-[var(--rm-ink-muted)]">{t(`hotelEnums.expenseCategory.${s.category}`, { defaultValue: HOTEL_EXPENSE_CATEGORY_LABELS[s.category] })} {s.phone ? `· ${s.phone}` : ''}</p>
                      </div>
                      {canWrite && (
                        <button
                          type="button"
                          onClick={() =>
                            setConfirmDelete({ kind: 'supplier', id: s.id, label: s.name })
                          }
                          aria-label={t('hotelFinanceSuite.deleteSupplierAria')}
                          className="text-rose-600 cursor-pointer"
                        >
                          <Trash2 className="w-3.5 h-3.5" />
                        </button>
                      )}
                    </div>
                  ))}
                </div>
              )}
            </div>

            <div className="rounded-2xl border border-[var(--rm-border)] bg-[var(--rm-surface)] p-5 space-y-2">
              <h3 className="text-sm font-extrabold">{t('hotelFinanceSuite.posListTitle', { count: data.purchaseOrders.length })}</h3>
              {data.purchaseOrders.length === 0 ? (
                <p className="text-xs text-[var(--rm-ink-muted)] py-3">{t('hotelFinanceSuite.posEmpty')}</p>
              ) : (
                <div className="divide-y divide-[var(--rm-border)] text-xs">
                  {data.purchaseOrders.map((po) => (
                    <div key={po.id} className="py-2 flex items-center justify-between gap-2">
                      <div>
                        <p className="font-bold">{po.reference} · {po.description}</p>
                        <p className="text-[11px] text-[var(--rm-ink-muted)]">{po.supplierName || t('hotelFinanceSuite.freeSupplier')} · {t(`hotelEnums.poStatus.${po.status}`, { defaultValue: HOTEL_PO_STATUS_LABELS[po.status] })}</p>
                      </div>
                      <div className="text-right">
                        <p className="font-extrabold">{formatFcfa(po.amountXof)}</p>
                        {canWrite && po.status !== 'PAID' && po.status !== 'CANCELLED' && (
                          <button type="button" onClick={() => void handleMarkPoPaid(po.id, po.amountXof)} className="text-[11px] font-bold text-emerald-600 hover:underline cursor-pointer">
                            {t('hotelFinanceSuite.markPaidBtn')}
                          </button>
                        )}
                      </div>
                    </div>
                  ))}
                </div>
              )}
            </div>
          </div>
        </div>
      )}

      {/* 6. STOCKS ET INVENTAIRES (100% HÔTEL : linge, accueil, minibar) */}
      {activeSection === 'stocks' && <HotelInventoryPanel canWrite={canWrite} />}

      {/* 7. PERSONNEL ET RÉMUNÉRATIONS HÔTEL */}
      {activeSection === 'payroll' && (
        <div className="space-y-4">
          {canWrite && (
            <form onSubmit={handleCreatePayroll} className="rounded-2xl border border-[var(--rm-border)] bg-[var(--rm-surface)] p-5 space-y-3 text-xs">
              <div className="flex flex-wrap items-center justify-between gap-2">
                <p className="font-bold text-[var(--rm-ink)]">{t('hotelFinanceSuite.newPayrollTitle')}</p>
                <Link to="/app/hotel/staff" className="font-bold text-[#2E8A73] dark:text-[#56C0A6] hover:underline">
                  {t('hotelFinanceSuite.manageTeamLink')}
                </Link>
              </div>
              <div className="grid grid-cols-1 md:grid-cols-6 gap-3">
                <select
                  value={payrollForm.employeeId}
                  onChange={(e) => {
                    const id = e.target.value;
                    const emp = hotelEmployees.find((item) => item.id === id);
                    if (emp) {
                      setPayrollForm((p) => ({
                        ...p,
                        employeeId: emp.id,
                        staffName: emp.fullName,
                        roleLabel: emp.jobTitle,
                        baseSalaryXof: emp.baseSalaryXof,
                      }));
                    } else {
                      setPayrollForm((p) => ({ ...p, employeeId: '' }));
                    }
                  }}
                  className="rounded-xl border border-[var(--rm-border)] bg-[var(--rm-surface-soft)] px-3 py-2"
                >
                  <option value="">{t('hotelFinanceSuite.selectEmployeePlaceholder')}</option>
                  {hotelEmployees
                    .filter((emp) => emp.employmentStatus !== 'INACTIVE')
                    .map((emp) => (
                      <option key={emp.id} value={emp.id}>
                        {emp.fullName} ({emp.jobTitle})
                      </option>
                    ))}
                </select>
                <input required placeholder={t('hotelFinanceSuite.staffNamePlaceholder')} value={payrollForm.staffName} onChange={(e) => setPayrollForm((p) => ({ ...p, staffName: e.target.value }))} className="rounded-xl border border-[var(--rm-border)] bg-[var(--rm-surface-soft)] px-3 py-2" />
                <input placeholder={t('hotelFinanceSuite.roleLabelPlaceholder')} value={payrollForm.roleLabel} onChange={(e) => setPayrollForm((p) => ({ ...p, roleLabel: e.target.value }))} className="rounded-xl border border-[var(--rm-border)] bg-[var(--rm-surface-soft)] px-3 py-2" />
                <input type="month" required value={payrollForm.periodMonth} onChange={(e) => setPayrollForm((p) => ({ ...p, periodMonth: e.target.value }))} className="rounded-xl border border-[var(--rm-border)] bg-[var(--rm-surface-soft)] px-3 py-2" />
                <input type="number" min={0} placeholder={t('hotelFinanceSuite.baseSalaryPlaceholder')} value={payrollForm.baseSalaryXof} onChange={(e) => setPayrollForm((p) => ({ ...p, baseSalaryXof: Number(e.target.value) }))} className="rounded-xl border border-[var(--rm-border)] bg-[var(--rm-surface-soft)] px-3 py-2 tabular-nums" />
                <div className="flex items-center gap-1.5">
                  <button
                    type="button"
                    onClick={() =>
                      setPayrollForm({
                        employeeId: '',
                        staffName: '',
                        roleLabel: 'Réception',
                        periodMonth: currentMonth,
                        baseSalaryXof: 150000,
                        bonusXof: 0,
                        deductionXof: 0,
                        status: 'DRAFT',
                        paymentMethod: 'TRANSFER',
                      })
                    }
                    className="rounded-xl border border-[var(--rm-border)] bg-[var(--rm-surface)] px-2.5 py-2 text-xs font-medium text-[var(--rm-ink-muted)] hover:text-[var(--rm-ink)] hover:bg-[var(--rm-surface-hover)] cursor-pointer transition-colors whitespace-nowrap"
                  >
                    {t('hotelFinanceSuite.cancel')}
                  </button>
                  <button type="submit" disabled={saving} className="flex-1 rounded-xl bg-[#1D2623] dark:bg-[#2E8A73] text-white font-bold px-3 py-2 cursor-pointer">
                    {t('hotelFinanceSuite.save')}
                  </button>
                </div>
              </div>
            </form>
          )}
          <div className="rounded-2xl border border-[var(--rm-border)] bg-[var(--rm-surface)] p-5 space-y-3">
            <h3 className="text-sm font-extrabold">{t('hotelFinanceSuite.payrollListTitle', { count: data.payrollEntries.length, total: formatFcfa(data.payrollTotalNetXof) })}</h3>
            {data.payrollEntries.length === 0 ? (
              <p className="text-xs text-[var(--rm-ink-muted)] py-4 text-center">{t('hotelFinanceSuite.payrollEmpty')}</p>
            ) : (
              <div className="overflow-x-auto">
                <table className="w-full text-xs">
                  <thead>
                    <tr className="text-left text-[var(--rm-ink-muted)] border-b border-[var(--rm-border)]">
                      <th className="py-2 pr-3">{t('hotelFinanceSuite.colEmployee')}</th>
                      <th className="py-2 pr-3">{t('hotelFinanceSuite.colPosition')}</th>
                      <th className="py-2 pr-3">{t('hotelFinanceSuite.colPeriod')}</th>
                      <th className="py-2 pr-3 text-right">{t('hotelFinanceSuite.colNetPay')}</th>
                      <th className="py-2 pr-3">{t('hotelFinanceSuite.colStatus')}</th>
                      {canWrite && <th className="py-2 text-right">{t('hotelFinanceSuite.colAction')}</th>}
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-[var(--rm-border)]">
                    {data.payrollEntries.map((pr) => (
                      <tr key={pr.id}>
                        <td className="py-2 pr-3 font-bold">{pr.staffName}</td>
                        <td className="py-2 pr-3">{pr.roleLabel}</td>
                        <td className="py-2 pr-3">{pr.periodMonth}</td>
                        <td className="py-2 pr-3 text-right font-extrabold">{formatFcfa(pr.netXof)}</td>
                        <td className="py-2 pr-3 font-bold">{pr.status === 'PAID' ? t('hotelFinanceSuite.statusPaid') : t('hotelFinanceSuite.statusDraft')}</td>
                        {canWrite && (
                          <td className="py-2 text-right">
                            {pr.status !== 'PAID' && (
                              <button type="button" onClick={() => void handleTogglePayrollPaid(pr.id)} className="text-emerald-600 font-bold hover:underline cursor-pointer">
                                {t('hotelFinanceSuite.markPaidBtn')}
                              </button>
                            )}
                          </td>
                        )}
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
            )}
          </div>
        </div>
      )}

      {/* 8. CLIENTS, CRÉDITS ET FIDÉLITÉ */}
      {activeSection === 'customers' && (
        <div className="grid grid-cols-1 lg:grid-cols-2 gap-4">
          <div className="rounded-2xl border border-[var(--rm-border)] bg-[var(--rm-surface)] p-5 space-y-2">
            <h3 className="text-sm font-extrabold">{t('hotelFinanceSuite.guestsTitle', { count: data.guests.length })}</h3>
            <div className="divide-y divide-[var(--rm-border)] text-xs max-h-80 overflow-y-auto">
              {data.guests.length === 0 ? (
                <p className="text-[var(--rm-ink-muted)] py-3">{t('hotelFinanceSuite.guestsEmpty')}</p>
              ) : (
                data.guests.map((g) => (
                  <div key={g.id} className="py-2 flex items-center justify-between">
                    <div>
                      <p className="font-bold">{g.fullName} {g.vipStatus ? '★ VIP' : ''}</p>
                      <p className="text-[11px] text-[var(--rm-ink-muted)]">{g.phone || g.email || '—'}</p>
                    </div>
                    <span className="text-[11px] font-semibold text-[var(--rm-ink-muted)]">{t('hotelFinanceSuite.staysCountShort', { count: g.staysCount ?? 0 })}</span>
                  </div>
                ))
              )}
            </div>
          </div>
          <div className="rounded-2xl border border-[var(--rm-border)] bg-[var(--rm-surface)] p-5 space-y-2">
            <h3 className="text-sm font-extrabold">{t('hotelFinanceSuite.receivablesTitle', { count: summary.pendingStays.length })}</h3>
            <div className="divide-y divide-[var(--rm-border)] text-xs max-h-80 overflow-y-auto">
              {summary.pendingStays.length === 0 ? (
                <p className="text-[var(--rm-ink-muted)] py-3">{t('hotelFinanceSuite.receivablesEmpty')}</p>
              ) : (
                summary.pendingStays.map((s) => (
                  <div key={s.id} className="py-2 flex items-center justify-between gap-2">
                    <div>
                      <p className="font-bold">{s.reference} · {s.guestName}</p>
                      <span className={`inline-block mt-0.5 text-[10px] font-bold px-2 py-0.5 rounded-full ${STAY_STATUS_BADGE[s.status]}`}>
                        {t(`hotelEnums.stayStatus.${s.status}`, { defaultValue: HOTEL_STAY_STATUS_LABELS[s.status] })}
                      </span>
                    </div>
                    <span className="font-extrabold text-amber-600">{formatFcfa(s.balanceDueXof)}</span>
                  </div>
                ))
              )}
            </div>
          </div>
        </div>
      )}

      {/* 9. COMPTABILITÉ SYSCOHADA ET RENTABILITÉ */}
      {activeSection === 'accounting' && (
        <div className="space-y-6">
          <div className="rounded-2xl border border-[var(--rm-border)] bg-[var(--rm-surface)] p-5 space-y-4">
            <h3 className="text-sm font-extrabold text-[var(--rm-ink)] flex items-center gap-2">
              <TrendingUp className="w-4 h-4 text-[#2E8A73] dark:text-[#56C0A6]" />
              <span>{t('hotelFinanceSuite.pnlTitle', { from, to })}</span>
            </h3>
            <div className="divide-y divide-[var(--rm-border)] text-xs">
              <div className="py-2.5 flex justify-between"><span>{t('hotelFinanceSuite.pnlRevenueLine')}</span><span className="font-extrabold">{formatFcfa(data.hotelOwnRevenueXof)}</span></div>
              <div className="py-2.5 flex justify-between pl-4 text-[var(--rm-ink-muted)]"><span>{t('hotelFinanceSuite.pnlBaseHtLine', { rate: vatRate })}</span><span>{formatFcfa(htHotel)}</span></div>
              <div className="py-2.5 flex justify-between pl-4 text-[var(--rm-ink-muted)]"><span>{t('hotelFinanceSuite.pnlVatLine')}</span><span>{formatFcfa(vatHotel)}</span></div>
              <div className="py-2.5 flex justify-between"><span>{t('hotelFinanceSuite.pnlCityTaxLine', { nights: summary.nightsSold })}</span><span className="font-bold">{formatFcfa(estCityTax)}</span></div>
              <div className="py-2.5 flex justify-between text-[#1F6F5C] dark:text-[#56C0A6]"><span>{t('hotelFinanceSuite.pnlRestoRebilledLine')}</span><span className="font-extrabold">{formatFcfa(data.restaurantChargedTotalXof)}</span></div>
              <div className="py-2.5 flex justify-between text-rose-600"><span>{t('hotelFinanceSuite.pnlExpensesLine')}</span><span className="font-extrabold">− {formatFcfa(summary.expensesTotalXof)}</span></div>
              <div className="py-3 flex justify-between text-sm font-extrabold"><span>{t('hotelFinanceSuite.pnlOperatingResultLine')}</span><span className={data.hotelOwnRevenueXof - summary.expensesTotalXof >= 0 ? 'text-emerald-600' : 'text-rose-600'}>{formatFcfa(data.hotelOwnRevenueXof - summary.expensesTotalXof)}</span></div>
            </div>
          </div>
          <div className="flex flex-wrap items-center justify-between gap-3 rounded-2xl border border-teal-200 dark:border-teal-800/50 bg-teal-50/70 dark:bg-teal-950/20 px-4 py-3">
            <div className="text-xs text-[var(--rm-ink)]">
              <span className="font-extrabold">
                {t('hotelFinanceSuite.accountingScopeTitle')}
              </span>
            </div>
            <Link
              to="/app/direction?tab=accounting"
              className="text-xs font-bold text-[#1F6F5C] dark:text-[#56C0A6] hover:underline"
            >
              {t('hotelFinanceSuite.groupAccountingLink')}
            </Link>
          </div>
          <FinanceAccountingTab
            canWriteFinance={canWrite}
            startDate={from}
            endDate={to}
            scope="HOTEL"
          />
        </div>
      )}

      {/* 10. RAPPORTS ET STATISTIQUES */}
      {activeSection === 'reports' && (
        <div className="rounded-2xl border border-[var(--rm-border)] bg-[var(--rm-surface)] p-5 space-y-4">
          <div className="flex flex-wrap items-center justify-between gap-2">
            <h3 className="text-sm font-extrabold">{t('hotelFinanceSuite.reportsTitle')}</h3>
            <button
              type="button"
              onClick={() => void handleExportCsv()}
              className="inline-flex items-center gap-1.5 rounded-xl border border-[var(--rm-border)] bg-[var(--rm-surface-soft)] px-3 py-1.5 text-xs font-bold cursor-pointer"
            >
              <Download className="w-3.5 h-3.5 text-[#2E8A73] dark:text-[#56C0A6]" />
              <span>{t('hotelFinanceSuite.exportCsvHotel')}</span>
            </button>
          </div>
          {summary.roomTypePerformance.length === 0 ? (
            <p className="text-xs text-[var(--rm-ink-muted)] py-4 text-center">{t('hotelFinanceSuite.reportsEmpty')}</p>
          ) : (
            <div className="overflow-x-auto">
              <table className="w-full text-xs">
                <thead>
                  <tr className="text-left text-[var(--rm-ink-muted)] border-b border-[var(--rm-border)]">
                    <th className="py-2 pr-3">{t('hotelFinanceSuite.colCategory')}</th>
                    <th className="py-2 pr-3 text-right">{t('hotelFinanceSuite.colStays')}</th>
                    <th className="py-2 pr-3 text-right">{t('hotelFinanceSuite.colNights')}</th>
                    <th className="py-2 pr-3 text-right">{t('hotelFinanceSuite.colAvgRate')}</th>
                    <th className="py-2 text-right">{t('hotelFinanceSuite.colRoomRevenue')}</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-[var(--rm-border)]">
                  {summary.roomTypePerformance.map((rt) => (
                    <tr key={rt.roomTypeId}>
                      <td className="py-2 pr-3 font-bold">{rt.roomTypeName}</td>
                      <td className="py-2 pr-3 text-right">{rt.staysCount}</td>
                      <td className="py-2 pr-3 text-right">{rt.nightsSold}</td>
                      <td className="py-2 pr-3 text-right">{formatFcfa(rt.avgRateXof)}</td>
                      <td className="py-2 text-right font-extrabold">{formatFcfa(rt.revenueXof)}</td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          )}
        </div>
      )}

      {/* 11. CONTRÔLES ET JOURNAL D'AUDIT */}
      {activeSection === 'controls' && (
        <div className="space-y-4">
          <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-3 text-xs">
            <div className="rounded-2xl border border-[var(--rm-border)] bg-[var(--rm-surface)] p-4 flex items-center gap-3">
              <AlertTriangle className="w-5 h-5 text-amber-500 shrink-0" />
              <div><p className="font-bold">{t('hotelFinanceSuite.ctrlUnpaidFolios')}</p><p className="text-[var(--rm-ink-muted)]">{t('hotelFinanceSuite.staysCountShort', { count: summary.pendingStaysCount })}</p></div>
            </div>
            <div className="rounded-2xl border border-[var(--rm-border)] bg-[var(--rm-surface)] p-4 flex items-center gap-3">
              <ClipboardCheck className="w-5 h-5 text-rose-500 shrink-0" />
              <div><p className="font-bold">{t('hotelFinanceSuite.ctrlCashVariances')}</p><p className="text-[var(--rm-ink-muted)]">{t('hotelFinanceSuite.ctrlSessionsCount', { count: cashVariancesCount })}</p></div>
            </div>
            <div className="rounded-2xl border border-[var(--rm-border)] bg-[var(--rm-surface)] p-4 flex items-center gap-3">
              <Settings className="w-5 h-5 text-sky-500 shrink-0" />
              <div><p className="font-bold">{t('hotelFinanceSuite.ctrlOpenMaintenance')}</p><p className="text-[var(--rm-ink-muted)]">{t('hotelFinanceSuite.ctrlTicketsCount', { count: data.openMaintenanceCount })}</p></div>
            </div>
            <div className="rounded-2xl border border-[var(--rm-border)] bg-[var(--rm-surface)] p-4 flex items-center gap-3">
              <Package className="w-5 h-5 text-orange-500 shrink-0" />
              <div><p className="font-bold">{t('hotelFinanceSuite.ctrlLowStocks')}</p><p className="text-[var(--rm-ink-muted)]">{t('hotelFinanceSuite.ctrlItemsCount', { count: data.lowStockCount })}</p></div>
            </div>
          </div>

          <div className="rounded-2xl border border-[var(--rm-border)] bg-[var(--rm-surface)] p-5 space-y-2">
            <h3 className="text-sm font-extrabold">{t('hotelFinanceSuite.auditLogTitle', { count: data.auditLogs.length })}</h3>
            {data.auditLogs.length === 0 ? (
              <p className="text-xs text-[var(--rm-ink-muted)] py-4 text-center">{t('hotelFinanceSuite.auditLogEmpty')}</p>
            ) : (
              <div className="divide-y divide-[var(--rm-border)] text-xs max-h-96 overflow-y-auto">
                {data.auditLogs.map((log) => (
                  <div key={log.id} className="py-2 flex flex-wrap items-center justify-between gap-2">
                    <div>
                      <span className="font-extrabold text-[var(--rm-ink)]">{log.action}</span>{' '}
                      <span className="text-[var(--rm-ink-muted)]">— {log.details}</span>
                    </div>
                    <span className="text-[11px] text-[var(--rm-ink-muted)]">{formatShortDateFr(log.createdAt)} · {log.actorEmail}</span>
                  </div>
                ))}
              </div>
            )}
          </div>
        </div>
      )}

      {/* 12. PARAMÈTRES FINANCIERS HÔTEL */}
      {activeSection === 'settings' && (
        <div className="rounded-2xl border border-[var(--rm-border)] bg-[var(--rm-surface)] p-5 space-y-4 text-xs">
          <div className="flex flex-wrap items-center justify-between gap-2">
            <h3 className="text-sm font-extrabold flex items-center gap-2">
              <CreditCard className="w-4 h-4 text-[#2E8A73] dark:text-[#56C0A6]" />
              <span>{t('hotelFinanceSuite.settingsTitle')}</span>
            </h3>
            <Link
              to="/app/hotel/settings"
              className="rounded-xl bg-[#1D2623] dark:bg-[#2E8A73] text-white font-bold px-3.5 py-2"
            >
              {t('hotelFinanceSuite.editInSettingsBtn')}
            </Link>
          </div>
          <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-3">
            <div className="rounded-xl bg-[var(--rm-surface-soft)] p-3">
              <p className="text-[var(--rm-ink-muted)]">{t('hotelFinanceSuite.settingsVat')}</p>
              <p className="font-extrabold text-sm mt-1">{settings?.vatRatePercent ?? 18}%</p>
            </div>
            <div className="rounded-xl bg-[var(--rm-surface-soft)] p-3">
              <p className="text-[var(--rm-ink-muted)]">{t('hotelFinanceSuite.settingsCityTax')}</p>
              <p className="font-extrabold text-sm mt-1">{formatFcfa(settings?.cityTaxPerNightXof ?? 0)}</p>
            </div>
            <div className="rounded-xl bg-[var(--rm-surface-soft)] p-3">
              <p className="text-[var(--rm-ink-muted)]">{t('hotelFinanceSuite.settingsInvoicePrefix')}</p>
              <p className="font-extrabold text-sm mt-1">{settings?.invoicePrefix || 'HTL'}</p>
            </div>
            <div className="rounded-xl bg-[var(--rm-surface-soft)] p-3">
              <p className="text-[var(--rm-ink-muted)]">{t('hotelFinanceSuite.settingsPaymentMethods')}</p>
              <p className="font-bold mt-1">
                {(settings?.acceptedPaymentMethods || ['CASH']).map((m) => t(`hotelEnums.paymentMethod.${m}`, { defaultValue: HOTEL_PAYMENT_METHOD_LABELS[m] || m })).join(', ')}
              </p>
            </div>
          </div>
        </div>
      )}

      <ConfirmDialog
        open={Boolean(confirmDelete)}
        title={
          confirmDelete?.kind === 'expense'
            ? t('hotelFinanceSuite.confirmDeleteExpense')
            : confirmDelete?.kind === 'supplier'
              ? t('hotelFinanceSuite.confirmDeleteSupplier')
              : t('hotelFinanceSuite.confirmDeleteB2b')
        }
        description={
          confirmDelete
            ? t('hotelFinanceSuite.confirmDeleteDesc', { label: confirmDelete.label })
            : ''
        }
        confirmLabel={t('hotelFinanceSuite.deleteBtn')}
        busy={deleting}
        onCancel={() => setConfirmDelete(null)}
        onConfirm={() => void executeConfirmedDelete()}
      />
    </div>
  );
}
