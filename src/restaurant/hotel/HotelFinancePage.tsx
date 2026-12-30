import React, { useCallback, useEffect, useMemo, useState } from 'react';
import { useTranslation } from 'react-i18next';
import { Link, useSearchParams } from 'react-router-dom';
import {
  AlertCircle,
  ArrowDownRight,
  ArrowUpRight,
  BarChart3,
  BookOpen,
  Briefcase,
  Download,
  Edit3,
  FileSpreadsheet,
  Lock,
  Plus,
  Printer,
  Receipt,
  RefreshCw,
  Trash2,
  TrendingUp,
  Wallet,
  X,
} from 'lucide-react';
import { RestaurantLayout } from '../RestaurantLayout';
import { useAuth } from '../../app/providers/AuthProvider';
import { useToast } from '../../components/Toast';
import { apiFetch, getStoredToken } from '../../services/api';
import { HotelFinanceSuite, type HotelFinanceSectionKey } from './HotelFinanceSuite';
import {
  VALID_MANAGEMENT_SECTIONS,
  type ManagementSectionKey,
} from '../management/managementTypes';
import { formatFcfa } from '../../utils/format';
import {
  HOTEL_EXPENSE_CATEGORY_LABELS,
  HOTEL_PAYMENT_METHOD_LABELS,
  HOTEL_STAY_STATUS_LABELS,
  type HotelExpense,
  type HotelExpenseCategory,
  type HotelFinanceCategoryBreakdown,
  type HotelFinanceSummary,
  type HotelPaymentMethod,
} from '../../shared/hotel';
import {
  addDaysIsoDate,
  formatShortDateFr,
  STAY_STATUS_BADGE,
  todayIsoDate,
} from './hotelUi';

type FinanceTab = 'overview' | 'expenses' | 'payments' | 'receivables';
type HotelFinanceViewMode = 'hotel' | 'management' | 'b2b';

function firstDayOfMonthIso(): string {
  const now = new Date();
  return `${now.getUTCFullYear()}-${String(now.getUTCMonth() + 1).padStart(2, '0')}-01`;
}

function BreakdownList({
  title,
  items,
  emptyLabel,
  barColor,
}: {
  title: string;
  items: HotelFinanceCategoryBreakdown[];
  emptyLabel: string;
  barColor: string;
}) {
  return (
    <div className="rounded-2xl border border-[var(--rm-border)] bg-[var(--rm-surface)] p-5 space-y-3.5">
      <h3 className="text-sm font-extrabold text-[var(--rm-ink)]">{title}</h3>
      {items.length > 0 ? (
        <div className="space-y-3">
          {items.map((item) => {
            const pct = Math.max(0, Math.min(100, item.sharePercent));
            return (
              <div key={item.category} className="space-y-1">
                <div className="flex items-center justify-between gap-2 text-xs">
                  <span className="font-semibold text-[var(--rm-ink)] truncate">
                    {item.label}{' '}
                    <span className="text-[var(--rm-ink-muted)] font-normal">
                      ({item.count})
                    </span>
                  </span>
                  <span className="font-extrabold text-[var(--rm-ink)] shrink-0">
                    {formatFcfa(item.amountXof)}{' '}
                    <span className="text-[11px] font-semibold text-[var(--rm-ink-muted)]">
                      {pct}%
                    </span>
                  </span>
                </div>
                <svg
                  className="w-full h-2 rounded-full overflow-hidden bg-[var(--rm-surface-muted)]"
                  viewBox="0 0 100 4"
                  preserveAspectRatio="none"
                  aria-hidden="true"
                >
                  <rect x="0" y="0" width={pct} height="4" rx="2" className={barColor} />
                </svg>
              </div>
            );
          })}
        </div>
      ) : (
        <p className="text-xs text-[var(--rm-ink-muted)] py-4 text-center">{emptyLabel}</p>
      )}
    </div>
  );
}

export function HotelFinancePage() {
  const { t } = useTranslation();
  const { can, hasFeature } = useAuth();
  const { notify } = useToast();
  const [searchParams, setSearchParams] = useSearchParams();
  const canWrite = can('finance:write');
  const hasFinanceSuite = hasFeature('finance_accounting');

  const rawView = searchParams.get('view');
  const viewMode: HotelFinanceViewMode =
    rawView === 'management' || rawView === 'b2b' ? rawView : 'hotel';
  const rawSection = searchParams.get('section') as ManagementSectionKey | null;
  const managementSection: ManagementSectionKey =
    rawSection && VALID_MANAGEMENT_SECTIONS.has(rawSection) ? rawSection : 'dashboard';

  const switchViewMode = useCallback(
    (next: HotelFinanceViewMode, extra?: { section?: ManagementSectionKey }) => {
      const nextParams = new URLSearchParams(searchParams);
      if (next === 'hotel') {
        nextParams.delete('view');
        nextParams.delete('section');
        nextParams.delete('tab');
      } else {
        nextParams.set('view', next);
        if (next === 'management') {
          nextParams.delete('tab');
          if (extra?.section) nextParams.set('section', extra.section);
        } else {
          nextParams.delete('section');
        }
      }
      setSearchParams(nextParams, { replace: true });
    },
    [searchParams, setSearchParams],
  );

  const handleManagementSectionChange = useCallback(
    (section: HotelFinanceSectionKey) => {
      const nextParams = new URLSearchParams(searchParams);
      nextParams.set('view', 'management');
      if (section === 'dashboard') nextParams.delete('section');
      else nextParams.set('section', section);
      setSearchParams(nextParams, { replace: true });
    },
    [searchParams, setSearchParams],
  );

  const today = todayIsoDate();
  const [from, setFrom] = useState(addDaysIsoDate(today, -29));
  const [to, setTo] = useState(today);
  const [activeTab, setActiveTab] = useState<FinanceTab>('overview');
  const [expenseCategoryFilter, setExpenseCategoryFilter] = useState<
    'ALL' | HotelExpenseCategory
  >('ALL');

  const [summary, setSummary] = useState<HotelFinanceSummary | null>(null);
  const [loading, setLoading] = useState(true);
  const [exporting, setExporting] = useState(false);

  // Expense modal state
  const [expenseModalOpen, setExpenseModalOpen] = useState(false);
  const [editingExpense, setEditingExpense] = useState<HotelExpense | null>(null);
  const [expenseForm, setExpenseForm] = useState({
    category: 'HOUSEKEEPING' as HotelExpenseCategory,
    description: '',
    supplier: '',
    amountXof: 10000,
    paymentMethod: 'CASH' as HotelPaymentMethod,
    reference: '',
    expenseDate: today,
    notes: '',
  });
  const [confirmDelete, setConfirmDelete] = useState<HotelExpense | null>(null);
  const [saving, setSaving] = useState(false);

  const loadSummary = useCallback(async () => {
    try {
      setLoading(true);
      const qs = new URLSearchParams({ from, to });
      const data = await apiFetch<HotelFinanceSummary>(
        `/api/restaurant/hotel/finance/summary?${qs.toString()}`,
      );
      setSummary(data);
    } catch (err) {
      notify(err instanceof Error ? err.message : t('hotelFinance.loadError'), 'error');
    } finally {
      setLoading(false);
    }
  }, [from, to, notify, t]);

  useEffect(() => {
    void loadSummary();
  }, [loadSummary]);

  const handleRealtime = useCallback(
    (eventType: string) => {
      if (eventType === 'hotel:updated') {
        void loadSummary();
      }
    },
    [loadSummary],
  );

  const applyPreset = (preset: '7d' | '30d' | '90d' | 'month') => {
    const end = todayIsoDate();
    if (preset === '7d') setFrom(addDaysIsoDate(end, -6));
    else if (preset === '30d') setFrom(addDaysIsoDate(end, -29));
    else if (preset === '90d') setFrom(addDaysIsoDate(end, -89));
    else setFrom(firstDayOfMonthIso());
    setTo(end);
  };

  const handleExportCsv = async () => {
    try {
      setExporting(true);
      const token = getStoredToken();
      const res = await fetch(
        `/api/restaurant/hotel/finance/export.csv?from=${encodeURIComponent(from)}&to=${encodeURIComponent(to)}`,
        {
          headers: token ? { Authorization: `Bearer ${token}` } : undefined,
          credentials: 'include',
        },
      );
      if (!res.ok) {
        throw new Error(t('hotelFinance.csvExportImpossible'));
      }
      const blob = await res.blob();
      const url = URL.createObjectURL(blob);
      const a = document.createElement('a');
      a.href = url;
      a.download = `finances-hotel-${from}-${to}.csv`;
      document.body.appendChild(a);
      a.click();
      a.remove();
      URL.revokeObjectURL(url);
      notify(t('hotelFinance.csvExportDownloaded'), 'success');
    } catch (err) {
      notify(err instanceof Error ? err.message : t('hotelFinance.csvExportError'), 'error');
    } finally {
      setExporting(false);
    }
  };

  const openNewExpense = () => {
    setEditingExpense(null);
    setExpenseForm({
      category: 'HOUSEKEEPING',
      description: '',
      supplier: '',
      amountXof: 10000,
      paymentMethod: 'CASH',
      reference: '',
      expenseDate: todayIsoDate(),
      notes: '',
    });
    setExpenseModalOpen(true);
  };

  const openEditExpense = (exp: HotelExpense) => {
    setEditingExpense(exp);
    setExpenseForm({
      category: exp.category,
      description: exp.description,
      supplier: exp.supplier,
      amountXof: exp.amountXof,
      paymentMethod: exp.paymentMethod,
      reference: exp.reference,
      expenseDate: exp.expenseDate,
      notes: exp.notes,
    });
    setExpenseModalOpen(true);
  };

  const submitExpense = async (e: React.FormEvent) => {
    e.preventDefault();
    try {
      setSaving(true);
      const payload = {
        ...expenseForm,
        amountXof: Number(expenseForm.amountXof),
      };
      if (editingExpense) {
        await apiFetch(`/api/restaurant/hotel/finance/expenses/${editingExpense.id}`, {
          method: 'PATCH',
          body: JSON.stringify(payload),
        });
        notify(t('hotelFinance.expenseUpdated'), 'success');
      } else {
        await apiFetch('/api/restaurant/hotel/finance/expenses', {
          method: 'POST',
          body: JSON.stringify(payload),
        });
        notify(t('hotelFinance.expenseCreated'), 'success');
      }
      setExpenseModalOpen(false);
      await loadSummary();
    } catch (err) {
      notify(err instanceof Error ? err.message : t('hotelFinance.saveError'), 'error');
    } finally {
      setSaving(false);
    }
  };

  const handleDeleteExpense = async () => {
    if (!confirmDelete) return;
    try {
      setSaving(true);
      await apiFetch(`/api/restaurant/hotel/finance/expenses/${confirmDelete.id}`, {
        method: 'DELETE',
      });
      notify(t('hotelFinance.expenseDeleted'), 'success');
      setConfirmDelete(null);
      await loadSummary();
    } catch (err) {
      notify(err instanceof Error ? err.message : t('hotelFinance.deleteError'), 'error');
    } finally {
      setSaving(false);
    }
  };

  const filteredExpenses = useMemo(() => {
    if (!summary) return [];
    if (expenseCategoryFilter === 'ALL') return summary.expenses;
    return summary.expenses.filter((e) => e.category === expenseCategoryFilter);
  }, [summary, expenseCategoryFilter]);

  const maxDailyValue = useMemo(() => {
    if (!summary || summary.dailySeries.length === 0) return 1;
    return Math.max(
      1,
      ...summary.dailySeries.map((d) => Math.max(d.collectedXof, d.expensesXof)),
    );
  }, [summary]);

  const viewTitle =
    viewMode === 'management'
      ? t('hotelFinance.titleManagement')
      : viewMode === 'b2b'
        ? t('hotelFinance.titleB2b')
        : t('hotelFinance.titleHotel');

  return (
    <RestaurantLayout
      title={viewTitle}
      onRealtimeEvent={handleRealtime}
      actions={
        viewMode === 'hotel' ? (
          <div className="flex flex-wrap items-center gap-2">
            <button
              type="button"
              onClick={() => void loadSummary()}
              className="inline-flex items-center gap-1.5 rounded-xl border border-[var(--rm-border)] bg-[var(--rm-surface)] px-3 py-2 text-xs font-semibold text-[var(--rm-ink)] hover:bg-[var(--rm-surface-soft)] cursor-pointer"
            >
              <RefreshCw className={`w-3.5 h-3.5 ${loading ? 'animate-spin' : ''}`} />
              <span>{t('hotelFinance.refresh')}</span>
            </button>
            <button
              type="button"
              onClick={() => window.print()}
              data-testid="hotel-finance-print-btn"
              className="inline-flex items-center gap-1.5 h-8 rounded-lg border border-[var(--rm-border)] bg-[var(--rm-canvas)] px-3 text-xs font-medium text-[var(--rm-ink)] hover:bg-[var(--rm-surface-hover)] cursor-pointer whitespace-nowrap no-print"
            >
              <Printer className="w-3.5 h-3.5" />
              <span>{t('hotelFinance.print')}</span>
            </button>
            <button
              type="button"
              disabled={exporting}
              onClick={() => void handleExportCsv()}
              className="inline-flex items-center gap-1.5 h-8 rounded-lg border border-[var(--rm-border)] bg-[var(--rm-canvas)] px-3 text-xs font-medium text-[var(--rm-ink)] hover:bg-[var(--rm-surface-hover)] disabled:opacity-50 cursor-pointer whitespace-nowrap no-print"
            >
              <Download className="w-3.5 h-3.5 text-[#2E8A73] dark:text-[#56C0A6]" />
              <span>{t('hotelFinance.exportCsv')}</span>
            </button>
            {canWrite && (
              <button
                type="button"
                onClick={openNewExpense}
                className="inline-flex items-center gap-1.5 rounded-xl bg-[#1F6F5C] px-3.5 py-2 text-xs font-bold text-white hover:bg-[#185849] cursor-pointer"
              >
                <Plus className="w-3.5 h-3.5" />
                <span>{t('hotelFinance.newExpense')}</span>
              </button>
            )}
          </div>
        ) : undefined
      }
    >
      <div className="space-y-5">
        {/* Sélecteur principal : Finances Hôtel / Gestion intégrée (12 modules) / Finances, B2B & FNE */}
        <div
          data-testid="hotel-finance-mode-switch"
          className="inline-flex flex-wrap p-1 rounded-xl bg-[var(--rm-surface)] border border-[var(--rm-border)] gap-1"
        >
          <button
            type="button"
            data-testid="hotel-finance-mode-hotel"
            onClick={() => switchViewMode('hotel')}
            className={`inline-flex items-center gap-2 px-4 py-2 rounded-lg text-xs font-bold transition-colors cursor-pointer ${
              viewMode === 'hotel'
                ? 'bg-[#1D2623] dark:bg-[#2E8A73] text-white'
                : 'text-[var(--rm-ink-muted)] hover:text-[var(--rm-ink)]'
            }`}
          >
            <Wallet className="w-3.5 h-3.5" />
            <span>{t('hotelFinance.modeHotel')}</span>
          </button>
          <button
            type="button"
            data-testid="hotel-finance-mode-management"
            onClick={() => switchViewMode('management', { section: 'dashboard' })}
            className={`inline-flex items-center gap-2 px-4 py-2 rounded-lg text-xs font-bold transition-colors cursor-pointer ${
              viewMode === 'management' && managementSection !== 'accounting'
                ? 'bg-[#1D2623] dark:bg-[#1F6F5C] text-white'
                : 'text-[var(--rm-ink-muted)] hover:text-[var(--rm-ink)]'
            }`}
          >
            <Briefcase className="w-3.5 h-3.5" />
            <span>{t('hotelFinance.modeManagement')}</span>
          </button>
          <button
            type="button"
            data-testid="hotel-finance-mode-accounting"
            onClick={() => switchViewMode('management', { section: 'accounting' })}
            className={`inline-flex items-center gap-2 px-4 py-2 rounded-lg text-xs font-bold transition-colors cursor-pointer ${
              viewMode === 'management' && managementSection === 'accounting'
                ? 'bg-[#1D2623] dark:bg-[#2E8A73] text-white'
                : 'text-[var(--rm-ink-muted)] hover:text-[var(--rm-ink)]'
            }`}
          >
            <BookOpen className="w-3.5 h-3.5" />
            <span>{t('hotelFinance.modeAccounting')}</span>
          </button>
          <button
            type="button"
            data-testid="hotel-finance-mode-b2b"
            onClick={() => switchViewMode('b2b')}
            className={`inline-flex items-center gap-2 px-4 py-2 rounded-lg text-xs font-bold transition-colors cursor-pointer ${
              viewMode === 'b2b'
                ? 'bg-[#1D2623] dark:bg-[#1F6F5C] text-white'
                : 'text-[var(--rm-ink-muted)] hover:text-[var(--rm-ink)]'
            }`}
          >
            <FileSpreadsheet className="w-3.5 h-3.5" />
            <span>{t('hotelFinance.modeB2b')}</span>
          </button>
        </div>

        {(viewMode === 'management' || viewMode === 'b2b') && !hasFinanceSuite ? (
          <div className="rounded-2xl border border-amber-300/60 bg-amber-50 dark:bg-amber-950/20 p-8 text-center space-y-2">
            <Lock className="w-7 h-7 mx-auto text-amber-600" />
            <h3 className="text-sm font-extrabold text-[var(--rm-ink)]">
              {t('hotelFinance.optionRequiredTitle')}
            </h3>
            <p className="text-xs text-[var(--rm-ink-muted)] max-w-md mx-auto">
              {t('hotelFinance.optionRequiredDesc')}
            </p>
          </div>
        ) : viewMode === 'management' ? (
          <HotelFinanceSuite
            mode="management"
            from={from}
            to={to}
            canWrite={canWrite}
            activeSection={managementSection as HotelFinanceSectionKey}
            onSectionChange={handleManagementSectionChange}
            onDataChanged={() => void loadSummary()}
          />
        ) : viewMode === 'b2b' ? (
          <HotelFinanceSuite
            mode="b2b"
            from={from}
            to={to}
            canWrite={canWrite}
            activeSection={managementSection as HotelFinanceSectionKey}
            onSectionChange={handleManagementSectionChange}
            onDataChanged={() => void loadSummary()}
          />
        ) : (
        <>
        {/* Barre de période */}
        <div className="rounded-2xl border border-[var(--rm-border)] bg-[var(--rm-surface)] p-4 flex flex-wrap items-center justify-between gap-3">
          <div className="flex flex-wrap items-center gap-1.5">
            {(
              [
                { id: '7d', label: t('hotelFinance.preset7d') },
                { id: '30d', label: t('hotelFinance.preset30d') },
                { id: 'month', label: t('hotelFinance.presetMonth') },
                { id: '90d', label: t('hotelFinance.preset90d') },
              ] as const
            ).map((p) => (
              <button
                key={p.id}
                type="button"
                onClick={() => applyPreset(p.id)}
                className="rounded-lg border border-[var(--rm-border)] bg-[var(--rm-surface-soft)] px-2.5 py-1.5 text-xs font-semibold text-[var(--rm-ink)] hover:border-[#2E8A73] cursor-pointer"
              >
                {p.label}
              </button>
            ))}
          </div>
          <div className="flex flex-wrap items-center gap-2 text-xs">
            <label className="text-[var(--rm-ink-muted)] font-semibold">{t('hotelFinance.fromLabel')}</label>
            <input
              type="date"
              value={from}
              onChange={(e) => setFrom(e.target.value)}
              className="rounded-lg border border-[var(--rm-border)] bg-[var(--rm-surface-soft)] px-2.5 py-1.5 text-[var(--rm-ink)]"
            />
            <label className="text-[var(--rm-ink-muted)] font-semibold">{t('hotelFinance.toLabel')}</label>
            <input
              type="date"
              value={to}
              onChange={(e) => setTo(e.target.value)}
              className="rounded-lg border border-[var(--rm-border)] bg-[var(--rm-surface-soft)] px-2.5 py-1.5 text-[var(--rm-ink)]"
            />
          </div>
        </div>

        {/* KPIs Financiers principaux */}
        <div className="grid grid-cols-1 sm:grid-cols-2 xl:grid-cols-4 gap-4">
          <div className="rounded-2xl border border-[var(--rm-border)] bg-[var(--rm-surface)] p-5">
            <div className="flex items-center justify-between">
              <p className="text-xs font-semibold text-[var(--rm-ink-muted)]">
                {t('hotelFinance.kpiBilledRevenue')}
              </p>
              <span className="w-9 h-9 rounded-xl bg-teal-50 dark:bg-teal-950/40 text-[#2E8A73] dark:text-[#56C0A6] flex items-center justify-center">
                <BarChart3 className="w-4 h-4" />
              </span>
            </div>
            <p className="mt-3 text-2xl font-extrabold text-[var(--rm-ink)]">
              {summary ? formatFcfa(summary.billedTotalXof) : '—'}
            </p>
            <p className="mt-1 text-[11px] text-[var(--rm-ink-muted)]">
              {t('hotelFinance.kpiBilledSub', {
                rooms: formatFcfa(summary?.roomRevenueXof ?? 0),
                extras: formatFcfa(summary?.extrasRevenueXof ?? 0),
              })}
            </p>
          </div>

          <div className="rounded-2xl border border-[var(--rm-border)] bg-[var(--rm-surface)] p-5">
            <div className="flex items-center justify-between">
              <p className="text-xs font-semibold text-[var(--rm-ink-muted)]">
                {t('hotelFinance.kpiCollected')}
              </p>
              <span className="w-9 h-9 rounded-xl bg-emerald-50 dark:bg-emerald-950/40 text-emerald-600 flex items-center justify-center">
                <ArrowUpRight className="w-4 h-4" />
              </span>
            </div>
            <p className="mt-3 text-2xl font-extrabold text-emerald-600 dark:text-emerald-400">
              {summary ? formatFcfa(summary.collectedTotalXof) : '—'}
            </p>
            <p className="mt-1 text-[11px] text-[var(--rm-ink-muted)]">
              {t('hotelFinance.kpiCollectionRate')}{' '}
              <span className="font-bold text-[var(--rm-ink)]">
                {summary?.collectionRatePercent ?? 0}%
              </span>
            </p>
          </div>

          <div className="rounded-2xl border border-[var(--rm-border)] bg-[var(--rm-surface)] p-5">
            <div className="flex items-center justify-between">
              <p className="text-xs font-semibold text-[var(--rm-ink-muted)]">
                {t('hotelFinance.kpiExpenses')}
              </p>
              <span className="w-9 h-9 rounded-xl bg-rose-50 dark:bg-rose-950/40 text-rose-600 flex items-center justify-center">
                <ArrowDownRight className="w-4 h-4" />
              </span>
            </div>
            <p className="mt-3 text-2xl font-extrabold text-rose-600 dark:text-rose-400">
              {summary ? formatFcfa(summary.expensesTotalXof) : '—'}
            </p>
            <p className="mt-1 text-[11px] text-[var(--rm-ink-muted)]">
              {t('hotelFinance.kpiExpensesCount', { count: summary?.expenses.length ?? 0 })}
            </p>
          </div>

          <div className="rounded-2xl border border-[var(--rm-border)] bg-[var(--rm-surface)] p-5">
            <div className="flex items-center justify-between">
              <p className="text-xs font-semibold text-[var(--rm-ink-muted)]">
                {t('hotelFinance.kpiNetCash')}
              </p>
              <span className="w-9 h-9 rounded-xl bg-[var(--rm-accent-soft)] text-[#1F6F5C] dark:text-[#56C0A6] flex items-center justify-center">
                <Wallet className="w-4 h-4" />
              </span>
            </div>
            <p
              className={`mt-3 text-2xl font-extrabold ${
                (summary?.netCashFlowXof ?? 0) >= 0
                  ? 'text-[var(--rm-ink)]'
                  : 'text-rose-600 dark:text-rose-400'
              }`}
            >
              {summary ? formatFcfa(summary.netCashFlowXof) : '—'}
            </p>
            <p className="mt-1 text-[11px] text-[var(--rm-ink-muted)]">
              {t('hotelFinance.kpiOperatingMargin', {
                amount: formatFcfa(summary?.netOperatingMarginXof ?? 0),
                pct: summary?.marginPercent ?? 0,
              })}
            </p>
          </div>
        </div>

        {/* KPIs Hôteliers ADR / RevPAR / Créances */}
        <div className="grid grid-cols-2 lg:grid-cols-4 gap-3">
          <div className="rounded-xl border border-[var(--rm-border)] bg-[var(--rm-surface)] px-4 py-3">
            <p className="text-[11px] font-semibold text-[var(--rm-ink-muted)]">
              {t('hotelFinance.kpiAdr')}
            </p>
            <p className="mt-1 text-base font-extrabold text-[var(--rm-ink)]">
              {formatFcfa(summary?.adrXof ?? 0)}
            </p>
          </div>
          <div className="rounded-xl border border-[var(--rm-border)] bg-[var(--rm-surface)] px-4 py-3">
            <p className="text-[11px] font-semibold text-[var(--rm-ink-muted)]">
              {t('hotelFinance.kpiRevPar')}
            </p>
            <p className="mt-1 text-base font-extrabold text-[var(--rm-ink)]">
              {formatFcfa(summary?.revParXof ?? 0)}
            </p>
          </div>
          <div className="rounded-xl border border-[var(--rm-border)] bg-[var(--rm-surface)] px-4 py-3">
            <p className="text-[11px] font-semibold text-[var(--rm-ink-muted)]">
              {t('hotelFinance.kpiNightsStays')}
            </p>
            <p className="mt-1 text-base font-extrabold text-[var(--rm-ink)]">
              {t('hotelFinance.kpiNightsStaysValue', {
                nights: summary?.nightsSold ?? 0,
                stays: summary?.staysCount ?? 0,
              })}
            </p>
          </div>
          <div className="rounded-xl border border-[var(--rm-border)] bg-[var(--rm-surface)] px-4 py-3">
            <p className="text-[11px] font-semibold text-[var(--rm-ink-muted)]">
              {t('hotelFinance.kpiReceivables')}
            </p>
            <p className="mt-1 text-base font-extrabold text-[#1F6F5C] dark:text-[#56C0A6]">
              {formatFcfa(summary?.pendingBalanceXof ?? 0)}
            </p>
          </div>
        </div>

        {/* Onglets */}
        <div className="inline-flex flex-wrap rounded-xl border border-[var(--rm-border)] bg-[var(--rm-surface)] p-1 gap-1">
          {(
            [
              { id: 'overview', label: t('hotelFinance.tabOverview') },
              {
                id: 'expenses',
                label: t('hotelFinance.tabExpenses', { count: summary?.expenses.length ?? 0 }),
              },
              {
                id: 'payments',
                label: t('hotelFinance.tabPayments', { count: summary?.payments.length ?? 0 }),
              },
              {
                id: 'receivables',
                label: t('hotelFinance.tabReceivables', { count: summary?.pendingStaysCount ?? 0 }),
              },
            ] as Array<{ id: FinanceTab; label: string }>
          ).map((tabItem) => (
            <button
              key={tabItem.id}
              type="button"
              onClick={() => setActiveTab(tabItem.id)}
              className={`rounded-lg px-3.5 py-2 text-xs font-bold cursor-pointer ${
                activeTab === tabItem.id
                  ? 'bg-[#1D2623] text-white dark:bg-[#2E8A73]'
                  : 'text-[var(--rm-ink-muted)] hover:text-[var(--rm-ink)]'
              }`}
            >
              {tabItem.label}
            </button>
          ))}
        </div>

        {/* Onglet Synthèse */}
        {activeTab === 'overview' && (
          <div className="space-y-4">
            <div className="grid grid-cols-1 lg:grid-cols-3 gap-4">
              <BreakdownList
                title={t('hotelFinance.revenueByCategoryTitle')}
                items={summary?.revenueByCategory || []}
                emptyLabel={t('hotelFinance.revenueByCategoryEmpty')}
                barColor="fill-[#2E8A73]"
              />
              <BreakdownList
                title={t('hotelFinance.paymentsByMethodTitle')}
                items={summary?.paymentsByMethod || []}
                emptyLabel={t('hotelFinance.paymentsByMethodEmpty')}
                barColor="fill-emerald-500"
              />
              <BreakdownList
                title={t('hotelFinance.expensesByCategoryTitle')}
                items={summary?.expensesByCategory || []}
                emptyLabel={t('hotelFinance.expensesByCategoryEmpty')}
                barColor="fill-[#1F6F5C]"
              />
            </div>

            <div className="grid grid-cols-1 lg:grid-cols-2 gap-4">
              {/* Flux journalier */}
              <div className="rounded-2xl border border-[var(--rm-border)] bg-[var(--rm-surface)] p-5 space-y-4">
                <div className="flex items-center justify-between">
                  <h3 className="text-sm font-extrabold text-[var(--rm-ink)] flex items-center gap-2">
                    <TrendingUp className="w-4 h-4 text-[#2E8A73] dark:text-[#56C0A6]" />
                    <span>{t('hotelFinance.dailyCashTitle')}</span>
                  </h3>
                  <div className="flex items-center gap-3 text-[11px] font-semibold text-[var(--rm-ink-muted)]">
                    <span className="inline-flex items-center gap-1">
                      <span className="w-2.5 h-2.5 rounded-sm bg-[#2E8A73]" />
                      {t('hotelFinance.legendIn')}
                    </span>
                    <span className="inline-flex items-center gap-1">
                      <span className="w-2.5 h-2.5 rounded-sm bg-[#1F6F5C]" />
                      {t('hotelFinance.legendOut')}
                    </span>
                  </div>
                </div>
                {summary && summary.dailySeries.length > 0 ? (
                  <div className="space-y-2.5 max-h-72 overflow-y-auto pr-1">
                    {summary.dailySeries.map((pt) => {
                      const inPct = Math.round((pt.collectedXof / maxDailyValue) * 100);
                      const outPct = Math.round((pt.expensesXof / maxDailyValue) * 100);
                      return (
                        <div key={pt.date} className="space-y-1 text-[11px]">
                          <div className="flex items-center justify-between">
                            <span className="font-bold text-[var(--rm-ink)]">
                              {formatShortDateFr(pt.date)}
                            </span>
                            <span className="text-[var(--rm-ink-muted)]">
                              <span className="font-semibold text-teal-600 dark:text-teal-400">
                                +{formatFcfa(pt.collectedXof)}
                              </span>{' '}
                              / {' '}
                              <span className="font-semibold text-[#1F6F5C] dark:text-[#56C0A6]">
                                -{formatFcfa(pt.expensesXof)}
                              </span>
                            </span>
                          </div>
                          <div className="space-y-0.5">
                            <svg
                              className="w-full h-1.5 rounded bg-[var(--rm-surface-muted)]"
                              viewBox="0 0 100 4"
                              preserveAspectRatio="none"
                              aria-hidden="true"
                            >
                              <rect
                                x="0"
                                y="0"
                                width={inPct}
                                height="4"
                                rx="2"
                                className="fill-[#2E8A73]"
                              />
                            </svg>
                            <svg
                              className="w-full h-1.5 rounded bg-[var(--rm-surface-muted)]"
                              viewBox="0 0 100 4"
                              preserveAspectRatio="none"
                              aria-hidden="true"
                            >
                              <rect
                                x="0"
                                y="0"
                                width={outPct}
                                height="4"
                                rx="2"
                                className="fill-[#1F6F5C]"
                              />
                            </svg>
                          </div>
                        </div>
                      );
                    })}
                  </div>
                ) : (
                  <p className="text-xs text-[var(--rm-ink-muted)] py-6 text-center">
                    {t('hotelFinance.dailyCashEmpty')}
                  </p>
                )}
              </div>

              {/* Performance par type de chambre */}
              <div className="rounded-2xl border border-[var(--rm-border)] bg-[var(--rm-surface)] p-5 space-y-3">
                <h3 className="text-sm font-extrabold text-[var(--rm-ink)]">
                  {t('hotelFinance.roomTypePerfTitle')}
                </h3>
                {summary && summary.roomTypePerformance.length > 0 ? (
                  <div className="overflow-x-auto">
                    <table className="w-full text-left text-xs">
                      <thead className="text-[var(--rm-ink-muted)] border-b border-[var(--rm-border)]">
                        <tr>
                          <th className="py-2 font-bold">{t('hotelFinance.colCategory')}</th>
                          <th className="py-2 font-bold text-right">{t('hotelFinance.colStays')}</th>
                          <th className="py-2 font-bold text-right">{t('hotelFinance.colNights')}</th>
                          <th className="py-2 font-bold text-right">{t('hotelFinance.colAvgRate')}</th>
                          <th className="py-2 font-bold text-right">{t('hotelFinance.colRoomRevenue')}</th>
                        </tr>
                      </thead>
                      <tbody className="divide-y divide-[var(--rm-border)]">
                        {summary.roomTypePerformance.map((rt) => (
                          <tr key={rt.roomTypeId}>
                            <td className="py-2.5 font-bold text-[var(--rm-ink)]">
                              {rt.roomTypeName}
                            </td>
                            <td className="py-2.5 text-right">{rt.staysCount}</td>
                            <td className="py-2.5 text-right">{rt.nightsSold}</td>
                            <td className="py-2.5 text-right">
                              {formatFcfa(rt.avgRateXof)}
                            </td>
                            <td className="py-2.5 text-right font-extrabold text-[#2E8A73] dark:text-[#56C0A6]">
                              {formatFcfa(rt.revenueXof)}
                            </td>
                          </tr>
                        ))}
                      </tbody>
                    </table>
                  </div>
                ) : (
                  <p className="text-xs text-[var(--rm-ink-muted)] py-6 text-center">
                    {t('hotelFinance.roomTypePerfEmpty')}
                  </p>
                )}
              </div>
            </div>
          </div>
        )}

        {/* Onglet Dépenses Hôtel */}
        {activeTab === 'expenses' && (
          <div className="space-y-3">
            <div className="flex flex-wrap gap-1.5">
              <button
                type="button"
                onClick={() => setExpenseCategoryFilter('ALL')}
                className={`rounded-lg border px-2.5 py-1.5 text-xs font-semibold cursor-pointer ${
                  expenseCategoryFilter === 'ALL'
                    ? 'bg-[#1F6F5C] text-white border-[#1F6F5C]'
                    : 'bg-[var(--rm-surface)] text-[var(--rm-ink)] border-[var(--rm-border)]'
                }`}
              >
                {t('hotelFinance.filterAll')}
              </button>
              {(Object.keys(HOTEL_EXPENSE_CATEGORY_LABELS) as HotelExpenseCategory[]).map(
                (cat) => (
                  <button
                    key={cat}
                    type="button"
                    onClick={() => setExpenseCategoryFilter(cat)}
                    className={`rounded-lg border px-2.5 py-1.5 text-xs font-semibold cursor-pointer ${
                      expenseCategoryFilter === cat
                        ? 'bg-[#1F6F5C] text-white border-[#1F6F5C]'
                        : 'bg-[var(--rm-surface)] text-[var(--rm-ink)] border-[var(--rm-border)]'
                    }`}
                  >
                    {t(`hotelEnums.expenseCategory.${cat}`, { defaultValue: HOTEL_EXPENSE_CATEGORY_LABELS[cat] })}
                  </button>
                ),
              )}
            </div>

            <div className="rounded-2xl border border-[var(--rm-border)] bg-[var(--rm-surface)] overflow-hidden">
              <div className="overflow-x-auto">
                <table className="w-full text-left text-xs">
                  <thead className="bg-[var(--rm-surface-soft)] text-[var(--rm-ink-muted)] border-b border-[var(--rm-border)]">
                    <tr>
                      <th className="px-4 py-3 font-bold">{t('hotelFinance.colDate')}</th>
                      <th className="px-4 py-3 font-bold">{t('hotelFinance.colCategory')}</th>
                      <th className="px-4 py-3 font-bold">{t('hotelFinance.colDescription')}</th>
                      <th className="px-4 py-3 font-bold">{t('hotelFinance.colSupplier')}</th>
                      <th className="px-4 py-3 font-bold">{t('hotelFinance.colPayment')}</th>
                      <th className="px-4 py-3 font-bold text-right">{t('hotelFinance.colAmount')}</th>
                      {canWrite && (
                        <th className="px-4 py-3 font-bold text-right">{t('hotelFinance.colActions')}</th>
                      )}
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-[var(--rm-border)]">
                    {filteredExpenses.length > 0 ? (
                      filteredExpenses.map((exp) => (
                        <tr key={exp.id} className="hover:bg-[var(--rm-surface-soft)]/50">
                          <td className="px-4 py-3 whitespace-nowrap text-[var(--rm-ink)]">
                            {formatShortDateFr(exp.expenseDate)}
                          </td>
                          <td className="px-4 py-3 font-semibold text-[var(--rm-ink-muted)]">
                            {t(`hotelEnums.expenseCategory.${exp.category}`, { defaultValue: HOTEL_EXPENSE_CATEGORY_LABELS[exp.category] })}
                          </td>
                          <td className="px-4 py-3">
                            <p className="font-bold text-[var(--rm-ink)]">
                              {exp.description}
                            </p>
                            {exp.reference && (
                              <p className="font-mono text-[10px] text-[var(--rm-ink-muted)]">
                                {t('hotelFinance.refPrefix', { ref: exp.reference })}
                              </p>
                            )}
                          </td>
                          <td className="px-4 py-3 text-[var(--rm-ink-muted)]">
                            {exp.supplier || '—'}
                          </td>
                          <td className="px-4 py-3 text-[var(--rm-ink)]">
                            {t(`hotelEnums.paymentMethod.${exp.paymentMethod}`, { defaultValue: HOTEL_PAYMENT_METHOD_LABELS[exp.paymentMethod] })}
                          </td>
                          <td className="px-4 py-3 text-right font-extrabold text-rose-600 dark:text-rose-400">
                            {formatFcfa(exp.amountXof)}
                          </td>
                          {canWrite && (
                            <td className="px-4 py-3 text-right">
                              <div className="inline-flex items-center gap-1.5">
                                <button
                                  type="button"
                                  onClick={() => openEditExpense(exp)}
                                  className="rounded-lg border border-[var(--rm-border)] p-1.5 text-[var(--rm-ink)] hover:bg-[var(--rm-surface-muted)] cursor-pointer"
                                  aria-label={t('hotelFinance.editExpenseAria')}
                                >
                                  <Edit3 className="w-3.5 h-3.5" />
                                </button>
                                <button
                                  type="button"
                                  onClick={() => setConfirmDelete(exp)}
                                  className="rounded-lg border border-rose-200 p-1.5 text-rose-600 hover:bg-rose-50 cursor-pointer"
                                  aria-label={t('hotelFinance.deleteExpenseAria')}
                                >
                                  <Trash2 className="w-3.5 h-3.5" />
                                </button>
                              </div>
                            </td>
                          )}
                        </tr>
                      ))
                    ) : (
                      <tr>
                        <td
                          colSpan={canWrite ? 7 : 6}
                          className="px-4 py-10 text-center text-[var(--rm-ink-muted)]"
                        >
                          {t('hotelFinance.expensesEmpty')}
                        </td>
                      </tr>
                    )}
                  </tbody>
                </table>
              </div>
            </div>
          </div>
        )}

        {/* Onglet Encaissements */}
        {activeTab === 'payments' && (
          <div className="rounded-2xl border border-[var(--rm-border)] bg-[var(--rm-surface)] overflow-hidden">
            <div className="overflow-x-auto">
              <table className="w-full text-left text-xs">
                <thead className="bg-[var(--rm-surface-soft)] text-[var(--rm-ink-muted)] border-b border-[var(--rm-border)]">
                  <tr>
                    <th className="px-4 py-3 font-bold">{t('hotelFinance.colDate')}</th>
                    <th className="px-4 py-3 font-bold">{t('hotelFinance.colStay')}</th>
                    <th className="px-4 py-3 font-bold">{t('hotelFinance.colGuest')}</th>
                    <th className="px-4 py-3 font-bold">{t('hotelFinance.colRoom')}</th>
                    <th className="px-4 py-3 font-bold">{t('hotelFinance.colMethod')}</th>
                    <th className="px-4 py-3 font-bold">{t('hotelFinance.colReference')}</th>
                    <th className="px-4 py-3 font-bold text-right">{t('hotelFinance.colAmount')}</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-[var(--rm-border)]">
                  {summary && summary.payments.length > 0 ? (
                    summary.payments.map((p) => (
                      <tr key={p.id} className="hover:bg-[var(--rm-surface-soft)]/50">
                        <td className="px-4 py-3 whitespace-nowrap text-[var(--rm-ink)]">
                          {formatShortDateFr(p.createdAt)}
                        </td>
                        <td className="px-4 py-3">
                          <Link
                            to={`/app/hotel/stays?stayId=${p.stayId}`}
                            className="font-mono font-bold text-[#2E8A73] dark:text-[#56C0A6] hover:underline"
                          >
                            {p.stayReference}
                          </Link>
                        </td>
                        <td className="px-4 py-3 font-bold text-[var(--rm-ink)]">
                          {p.guestName}
                        </td>
                        <td className="px-4 py-3 text-[var(--rm-ink-muted)]">
                          {p.roomNumber ? t('hotelFinance.roomShort', { number: p.roomNumber }) : '—'}
                        </td>
                        <td className="px-4 py-3 text-[var(--rm-ink)]">
                          {t(`hotelEnums.paymentMethod.${p.method}`, { defaultValue: HOTEL_PAYMENT_METHOD_LABELS[p.method] })}
                        </td>
                        <td className="px-4 py-3 font-mono text-[11px] text-[var(--rm-ink-muted)]">
                          {p.reference || '—'}
                        </td>
                        <td className="px-4 py-3 text-right font-extrabold text-emerald-600 dark:text-emerald-400">
                          {formatFcfa(p.amountXof)}
                        </td>
                      </tr>
                    ))
                  ) : (
                    <tr>
                      <td
                        colSpan={7}
                        className="px-4 py-10 text-center text-[var(--rm-ink-muted)]"
                      >
                        {t('hotelFinance.paymentsEmpty')}
                      </td>
                    </tr>
                  )}
                </tbody>
              </table>
            </div>
          </div>
        )}

        {/* Onglet Créances clients */}
        {activeTab === 'receivables' && (
          <div className="rounded-2xl border border-[var(--rm-border)] bg-[var(--rm-surface)] overflow-hidden">
            <div className="overflow-x-auto">
              <table className="w-full text-left text-xs">
                <thead className="bg-[var(--rm-surface-soft)] text-[var(--rm-ink-muted)] border-b border-[var(--rm-border)]">
                  <tr>
                    <th className="px-4 py-3 font-bold">{t('hotelFinance.colReference')}</th>
                    <th className="px-4 py-3 font-bold">{t('hotelFinance.colGuest')}</th>
                    <th className="px-4 py-3 font-bold">{t('hotelFinance.colRoom')}</th>
                    <th className="px-4 py-3 font-bold">{t('hotelFinance.colCheckOut')}</th>
                    <th className="px-4 py-3 font-bold">{t('hotelFinance.colStatus')}</th>
                    <th className="px-4 py-3 font-bold text-right">{t('hotelFinance.colBilled')}</th>
                    <th className="px-4 py-3 font-bold text-right">{t('hotelFinance.colPaid')}</th>
                    <th className="px-4 py-3 font-bold text-right">{t('hotelFinance.colBalanceDue')}</th>
                    <th className="px-4 py-3 font-bold text-right">{t('hotelFinance.colAction')}</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-[var(--rm-border)]">
                  {summary && summary.pendingStays.length > 0 ? (
                    summary.pendingStays.map((s) => (
                      <tr key={s.id} className="hover:bg-[var(--rm-surface-soft)]/50">
                        <td className="px-4 py-3 font-mono font-bold text-[var(--rm-ink)]">
                          {s.reference}
                        </td>
                        <td className="px-4 py-3 font-bold text-[var(--rm-ink)]">
                          {s.guestName}
                        </td>
                        <td className="px-4 py-3 text-[var(--rm-ink-muted)]">
                          {t('hotelFinance.roomShort', { number: s.roomNumber })}
                        </td>
                        <td className="px-4 py-3 whitespace-nowrap">
                          {formatShortDateFr(s.checkOutDate)}
                        </td>
                        <td className="px-4 py-3">
                          <span
                            className={`inline-block rounded-md border px-2 py-0.5 text-[10px] font-bold ${STAY_STATUS_BADGE[s.status]}`}
                          >
                            {t(`hotelEnums.stayStatus.${s.status}`, { defaultValue: HOTEL_STAY_STATUS_LABELS[s.status] })}
                          </span>
                        </td>
                        <td className="px-4 py-3 text-right">
                          {formatFcfa(s.totalChargesXof)}
                        </td>
                        <td className="px-4 py-3 text-right text-emerald-600 dark:text-emerald-400">
                          {formatFcfa(s.totalPaidXof)}
                        </td>
                        <td className="px-4 py-3 text-right font-extrabold text-[#1F6F5C] dark:text-[#56C0A6]">
                          {formatFcfa(s.balanceDueXof)}
                        </td>
                        <td className="px-4 py-3 text-right">
                          <Link
                            to={`/app/hotel/stays?stayId=${s.id}`}
                            className="inline-flex items-center gap-1 rounded-lg bg-[#2E8A73] px-2.5 py-1.5 text-[11px] font-bold text-white hover:bg-[#23725E]"
                          >
                            <Receipt className="w-3 h-3" />
                            <span>{t('hotelFinance.collectBtn')}</span>
                          </Link>
                        </td>
                      </tr>
                    ))
                  ) : (
                    <tr>
                      <td
                        colSpan={9}
                        className="px-4 py-10 text-center text-[var(--rm-ink-muted)]"
                      >
                        <div className="inline-flex items-center gap-2">
                          <AlertCircle className="w-4 h-4 text-emerald-500" />
                          <span>{t('hotelFinance.receivablesEmpty')}</span>
                        </div>
                      </td>
                    </tr>
                  )}
                </tbody>
              </table>
            </div>
          </div>
        )}
        </>
        )}
      </div>

      {/* Modal Dépense Hôtelière */}
      {expenseModalOpen && (
        <div className="fixed inset-0 z-50 flex items-center justify-center bg-black/50 p-4">
          <div className="w-full max-w-lg rounded-2xl border border-[var(--rm-border)] bg-[var(--rm-surface)] shadow-2xl">
            <div className="flex items-center justify-between px-5 py-4 border-b border-[var(--rm-border)]">
              <h3 className="text-sm font-extrabold text-[var(--rm-ink)]">
                {editingExpense
                  ? t('hotelFinance.editExpenseTitle')
                  : t('hotelFinance.newExpenseTitle')}
              </h3>
              <button
                type="button"
                onClick={() => setExpenseModalOpen(false)}
                className="p-1 text-[var(--rm-ink-muted)] hover:text-[var(--rm-ink)] cursor-pointer"
              >
                <X className="w-4 h-4" />
              </button>
            </div>
            <form onSubmit={submitExpense} className="p-5 space-y-3.5 text-xs">
              <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                <div>
                  <label className="block font-semibold text-[var(--rm-ink)] mb-1">
                    {t('hotelFinance.fieldCategory')}
                  </label>
                  <select
                    value={expenseForm.category}
                    onChange={(e) =>
                      setExpenseForm({
                        ...expenseForm,
                        category: e.target.value as HotelExpenseCategory,
                      })
                    }
                    className="w-full rounded-xl border border-[var(--rm-border)] bg-[var(--rm-surface-soft)] px-3 py-2 text-[var(--rm-ink)]"
                  >
                    {(
                      Object.keys(HOTEL_EXPENSE_CATEGORY_LABELS) as HotelExpenseCategory[]
                    ).map((cat) => (
                      <option key={cat} value={cat}>
                        {t(`hotelEnums.expenseCategory.${cat}`, { defaultValue: HOTEL_EXPENSE_CATEGORY_LABELS[cat] })}
                      </option>
                    ))}
                  </select>
                </div>
                <div>
                  <label className="block font-semibold text-[var(--rm-ink)] mb-1">
                    {t('hotelFinance.fieldDate')}
                  </label>
                  <input
                    required
                    type="date"
                    value={expenseForm.expenseDate}
                    onChange={(e) =>
                      setExpenseForm({ ...expenseForm, expenseDate: e.target.value })
                    }
                    className="w-full rounded-xl border border-[var(--rm-border)] bg-[var(--rm-surface-soft)] px-3 py-2 text-[var(--rm-ink)]"
                  />
                </div>
              </div>
              <div>
                <label className="block font-semibold text-[var(--rm-ink)] mb-1">
                  {t('hotelFinance.fieldDescription')}
                </label>
                <input
                  required
                  type="text"
                  value={expenseForm.description}
                  onChange={(e) =>
                    setExpenseForm({ ...expenseForm, description: e.target.value })
                  }
                  placeholder={t('hotelFinance.descriptionPlaceholder')}
                  className="w-full rounded-xl border border-[var(--rm-border)] bg-[var(--rm-surface-soft)] px-3 py-2 text-[var(--rm-ink)]"
                />
              </div>
              <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                <div>
                  <label className="block font-semibold text-[var(--rm-ink)] mb-1">
                    {t('hotelFinance.fieldAmount')}
                  </label>
                  <input
                    required
                    min={1}
                    type="number"
                    value={expenseForm.amountXof}
                    onChange={(e) =>
                      setExpenseForm({
                        ...expenseForm,
                        amountXof: Number(e.target.value),
                      })
                    }
                    className="w-full rounded-xl border border-[var(--rm-border)] bg-[var(--rm-surface-soft)] px-3 py-2 text-[var(--rm-ink)]"
                  />
                </div>
                <div>
                  <label className="block font-semibold text-[var(--rm-ink)] mb-1">
                    {t('hotelFinance.fieldPaymentMethod')}
                  </label>
                  <select
                    value={expenseForm.paymentMethod}
                    onChange={(e) =>
                      setExpenseForm({
                        ...expenseForm,
                        paymentMethod: e.target.value as HotelPaymentMethod,
                      })
                    }
                    className="w-full rounded-xl border border-[var(--rm-border)] bg-[var(--rm-surface-soft)] px-3 py-2 text-[var(--rm-ink)]"
                  >
                    {(Object.keys(HOTEL_PAYMENT_METHOD_LABELS) as HotelPaymentMethod[]).map(
                      (m) => (
                        <option key={m} value={m}>
                          {t(`hotelEnums.paymentMethod.${m}`, { defaultValue: HOTEL_PAYMENT_METHOD_LABELS[m] })}
                        </option>
                      ),
                    )}
                  </select>
                </div>
              </div>
              <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                <div>
                  <label className="block font-semibold text-[var(--rm-ink)] mb-1">
                    {t('hotelFinance.fieldSupplier')}
                  </label>
                  <input
                    type="text"
                    value={expenseForm.supplier}
                    onChange={(e) =>
                      setExpenseForm({ ...expenseForm, supplier: e.target.value })
                    }
                    className="w-full rounded-xl border border-[var(--rm-border)] bg-[var(--rm-surface-soft)] px-3 py-2 text-[var(--rm-ink)]"
                  />
                </div>
                <div>
                  <label className="block font-semibold text-[var(--rm-ink)] mb-1">
                    {t('hotelFinance.fieldReference')}
                  </label>
                  <input
                    type="text"
                    value={expenseForm.reference}
                    onChange={(e) =>
                      setExpenseForm({ ...expenseForm, reference: e.target.value })
                    }
                    className="w-full rounded-xl border border-[var(--rm-border)] bg-[var(--rm-surface-soft)] px-3 py-2 text-[var(--rm-ink)]"
                  />
                </div>
              </div>
              <div>
                <label className="block font-semibold text-[var(--rm-ink)] mb-1">
                  {t('hotelFinance.fieldNotes')}
                </label>
                <textarea
                  rows={2}
                  value={expenseForm.notes}
                  onChange={(e) =>
                    setExpenseForm({ ...expenseForm, notes: e.target.value })
                  }
                  className="w-full rounded-xl border border-[var(--rm-border)] bg-[var(--rm-surface-soft)] px-3 py-2 text-[var(--rm-ink)]"
                />
              </div>
              <div className="flex justify-end gap-2 pt-2">
                <button
                  type="button"
                  onClick={() => setExpenseModalOpen(false)}
                  className="rounded-xl border border-[var(--rm-border)] px-4 py-2 font-semibold text-[var(--rm-ink)] cursor-pointer"
                >
                  {t('hotelFinance.cancel')}
                </button>
                <button
                  type="submit"
                  disabled={saving}
                  className="rounded-xl bg-[#1F6F5C] px-4 py-2 font-bold text-white hover:bg-[#185849] disabled:opacity-50 cursor-pointer"
                >
                  {saving ? t('hotelFinance.saving') : t('hotelFinance.save')}
                </button>
              </div>
            </form>
          </div>
        </div>
      )}

      {/* Modal Confirmation Suppression */}
      {confirmDelete && (
        <div className="fixed inset-0 z-50 flex items-center justify-center bg-black/50 p-4">
          <div className="w-full max-w-sm rounded-2xl border border-[var(--rm-border)] bg-[var(--rm-surface)] p-5 space-y-4 shadow-2xl">
            <h3 className="text-sm font-extrabold text-[var(--rm-ink)]">
              {t('hotelFinance.deleteConfirmTitle')}
            </h3>
            <p className="text-xs text-[var(--rm-ink-muted)]">
              {t('hotelFinance.deleteConfirmDesc', {
                desc: confirmDelete.description,
                amount: formatFcfa(confirmDelete.amountXof),
              })}
            </p>
            <div className="flex justify-end gap-2">
              <button
                type="button"
                onClick={() => setConfirmDelete(null)}
                className="rounded-xl border border-[var(--rm-border)] px-4 py-2 text-xs font-semibold text-[var(--rm-ink)] cursor-pointer"
              >
                {t('hotelFinance.cancel')}
              </button>
              <button
                type="button"
                disabled={saving}
                onClick={() => void handleDeleteExpense()}
                className="rounded-xl bg-rose-600 px-4 py-2 text-xs font-bold text-white hover:bg-rose-700 disabled:opacity-50 cursor-pointer"
              >
                {t('hotelFinance.deleteBtn')}
              </button>
            </div>
          </div>
        </div>
      )}
    </RestaurantLayout>
  );
}
