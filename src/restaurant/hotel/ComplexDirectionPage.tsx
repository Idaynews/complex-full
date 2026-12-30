import React, { useCallback, useEffect, useMemo, useState } from 'react';
import { Link, useSearchParams } from 'react-router-dom';
import { useTranslation } from 'react-i18next';
import {
  ArrowLeftRight,
  ArrowRight,
  BedDouble,
  BookOpen,
  Building2,
  Calendar,
  CheckCircle2,
  Clock,
  Coffee,
  MessageSquarePlus,
  Printer,
  RefreshCw,
  Scale,
  Send,
  ShieldCheck,
  TrendingUp,
  Utensils,
  Wallet,
  XCircle,
} from 'lucide-react';
import { RestaurantLayout } from '../RestaurantLayout';
import { ComplexLivePulseWidget } from './ComplexLivePulseWidget';
import { apiFetch } from '../../services/api';
import { formatDateTimeFr, formatFcfa } from '../../utils/format';
import { useAuth } from '../../app/providers/AuthProvider';
import {
  INTERCOMPANY_CATEGORY_LABELS,
  INTERCOMPANY_PAYMENT_LABELS,
  INTER_ENTITY_DIRECTION_LABELS,
  INTER_ENTITY_REQUEST_CATEGORY_LABELS,
  INTER_ENTITY_REQUEST_PRIORITY_LABELS,
  INTER_ENTITY_REQUEST_STATUS_LABELS,
  type ComplexDirectionOverview,
  type IntercompanyCategory,
  type IntercompanyPaymentMethod,
  type InterEntityDirection,
  type InterEntityRequestCategory,
  type InterEntityRequestPriority,
  type InterEntityRequestStatus,
} from '../../shared/complex';

type TabKey = 'overview' | 'clearing' | 'comms' | 'accounting' | 'plan';

function defaultDateRange(): { from: string; to: string } {
  const now = new Date();
  const to = now.toISOString().slice(0, 10);
  const from = new Date(now.getTime() - 29 * 86_400_000).toISOString().slice(0, 10);
  return { from, to };
}

function RevenueSplitBar({
  restaurantPct,
  hotelPct,
}: {
  restaurantPct: number;
  hotelPct: number;
}) {
  const { t } = useTranslation();
  const safeResto = Math.max(0, Math.min(100, restaurantPct));
  const safeHotel = Math.max(0, Math.min(100, hotelPct));
  const hasData = safeResto > 0 || safeHotel > 0;
  const restoWidth = hasData ? (safeResto / 100) * 600 : 300;
  const hotelWidth = hasData ? 600 - restoWidth : 300;

  return (
    <div className="space-y-2">
      <div className="flex items-center justify-between text-xs font-semibold">
        <span className="text-[#1F6F5C] dark:text-[#56C0A6]">
          {t('complexDirection.splitBarResto', { pct: safeResto })}
        </span>
        <span className="text-[#2E8A73] dark:text-[#56C0A6]">
          {t('complexDirection.splitBarHotel', { pct: safeHotel })}
        </span>
      </div>
      <svg
        viewBox="0 0 600 18"
        className="w-full h-4 rounded-full overflow-hidden bg-[var(--rm-surface-soft)]"
        role="img"
        aria-label={t('complexDirection.splitBarAria', {
          resto: safeResto,
          hotel: safeHotel,
        })}
      >
        <rect
          x="0"
          y="0"
          width={restoWidth}
          height="18"
          fill={hasData ? '#1F6F5C' : '#5B6662'}
        />
        <rect
          x={restoWidth}
          y="0"
          width={hotelWidth}
          height="18"
          fill={hasData ? '#2E8A73' : '#94A3B8'}
        />
      </svg>
    </div>
  );
}

export function ComplexDirectionPage() {
  const { t } = useTranslation();
  const { can } = useAuth();
  const canWriteFinance = can('finance:write');
  const canWriteRequests = can('hotel:write') || can('orders:write');

  const initial = useMemo(() => defaultDateRange(), []);
  const [searchParams, setSearchParams] = useSearchParams();
  const [from, setFrom] = useState(initial.from);
  const [to, setTo] = useState(initial.to);
  const tabParam = searchParams.get('tab');
  const validTabs: TabKey[] = ['overview', 'clearing', 'comms', 'accounting', 'plan'];
  const activeTab: TabKey = validTabs.includes(tabParam as TabKey)
    ? (tabParam as TabKey)
    : 'overview';
  const setActiveTab = (next: TabKey) => {
    const updated = new URLSearchParams(searchParams);
    if (next === 'overview') {
      updated.delete('tab');
    } else {
      updated.set('tab', next);
    }
    setSearchParams(updated, { replace: true });
  };
  const [pulseRefreshSignal, setPulseRefreshSignal] = useState(0);
  const [data, setData] = useState<ComplexDirectionOverview | null>(null);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const [feedback, setFeedback] = useState<{
    kind: 'ok' | 'err';
    text: string;
  } | null>(null);

  // Clearing form state
  const [selectedOrderIds, setSelectedOrderIds] = useState<string[]>([]);
  const [settlementDir, setSettlementDir] =
    useState<InterEntityDirection>('HOTEL_TO_RESTAURANT');
  const [settlementCat, setSettlementCat] = useState<IntercompanyCategory>(
    'ROOM_CHARGE_RETROCESSION',
  );
  const [settlementMethod, setSettlementMethod] =
    useState<IntercompanyPaymentMethod>('TRANSFER');
  const [settlementDate, setSettlementDate] = useState(initial.to);
  const [settlementAmount, setSettlementAmount] = useState('');
  const [settlementNotes, setSettlementNotes] = useState('');
  const [submittingSettlement, setSubmittingSettlement] = useState(false);

  // Inter-entity request form state
  const [reqDir, setReqDir] = useState<InterEntityDirection>('HOTEL_TO_RESTAURANT');
  const [reqCat, setReqCat] =
    useState<InterEntityRequestCategory>('BREAKFAST_FORECAST');
  const [reqPriority, setReqPriority] =
    useState<InterEntityRequestPriority>('NORMAL');
  const [reqSubject, setReqSubject] = useState('');
  const [reqMessage, setReqMessage] = useState('');
  const [reqRef, setReqRef] = useState('');
  const [reqDate, setReqDate] = useState(initial.to);
  const [reqHeadcount, setReqHeadcount] = useState('');
  const [submittingReq, setSubmittingReq] = useState(false);
  const [updatingReqId, setUpdatingReqId] = useState<string | null>(null);

  const loadOverview = useCallback(async () => {
    setLoading(true);
    setError(null);
    try {
      const qs = new URLSearchParams({ from, to });
      const res = await apiFetch<ComplexDirectionOverview>(
        `/api/restaurant/hotel/direction/overview?${qs.toString()}`,
      );
      setData(res);
    } catch (err) {
      setError(
        err instanceof Error
          ? err.message
          : t('complexDirection.loadError'),
      );
    } finally {
      setLoading(false);
    }
  }, [from, to, t]);

  useEffect(() => {
    loadOverview();
  }, [loadOverview]);

  const handleRealtimeEvent = useCallback(
    (eventType: string) => {
      if (
        eventType === 'intercompany:updated' ||
        eventType === 'hotel:updated' ||
        eventType === 'order:created' ||
        eventType === 'order:updated'
      ) {
        loadOverview();
        setPulseRefreshSignal((n) => n + 1);
      }
    },
    [loadOverview],
  );

  const unretrocededTransfers = useMemo(
    () => (data?.transfers || []).filter((tr) => !tr.hotelRetrocededAt),
    [data],
  );

  const toggleOrderSelection = (orderId: string) => {
    setSelectedOrderIds((prev) => {
      const exists = prev.includes(orderId);
      const next = exists ? prev.filter((id) => id !== orderId) : [...prev, orderId];
      const total = unretrocededTransfers
        .filter((tr) => next.includes(tr.orderId))
        .reduce((sum, tr) => sum + tr.totalXof, 0);
      if (total > 0) setSettlementAmount(String(total));
      return next;
    });
  };

  const prefillReadyTransfers = () => {
    const ready = unretrocededTransfers.filter(
      (tr) => tr.hotelChargeStatus === 'SETTLED_BY_HOTEL',
    );
    const ids = ready.map((tr) => tr.orderId);
    const total = ready.reduce((sum, tr) => sum + tr.totalXof, 0);
    setSelectedOrderIds(ids);
    setSettlementDir('HOTEL_TO_RESTAURANT');
    setSettlementCat('ROOM_CHARGE_RETROCESSION');
    setSettlementAmount(total > 0 ? String(total) : '');
    setSettlementNotes(
      ready.length > 0
        ? t('complexDirection.prefillNote', { count: ready.length })
        : '',
    );
  };

  const handleCreateSettlement = async (e: React.FormEvent) => {
    e.preventDefault();
    setFeedback(null);
    const amountNum = Math.round(Number(settlementAmount || 0));
    if (amountNum <= 0) {
      setFeedback({
        kind: 'err',
        text: t('complexDirection.invalidAmount'),
      });
      return;
    }
    setSubmittingSettlement(true);
    try {
      await apiFetch('/api/restaurant/hotel/direction/settlements', {
        method: 'POST',
        body: JSON.stringify({
          direction: settlementDir,
          category: settlementCat,
          amountXof: amountNum,
          paymentMethod: settlementMethod,
          linkedOrderIds: selectedOrderIds,
          notes: settlementNotes.trim(),
          settlementDate,
        }),
      });
      setFeedback({
        kind: 'ok',
        text: t('complexDirection.settlementSuccess', {
          amount: formatFcfa(amountNum),
        }),
      });
      setSelectedOrderIds([]);
      setSettlementAmount('');
      setSettlementNotes('');
      await loadOverview();
    } catch (err) {
      setFeedback({
        kind: 'err',
        text:
          err instanceof Error
            ? err.message
            : t('complexDirection.settlementError'),
      });
    } finally {
      setSubmittingSettlement(false);
    }
  };

  const handleCreateRequest = async (e: React.FormEvent) => {
    e.preventDefault();
    setFeedback(null);
    if (reqSubject.trim().length < 3) {
      setFeedback({
        kind: 'err',
        text: t('complexDirection.subjectTooShort'),
      });
      return;
    }
    setSubmittingReq(true);
    try {
      await apiFetch('/api/restaurant/hotel/direction/requests', {
        method: 'POST',
        body: JSON.stringify({
          direction: reqDir,
          category: reqCat,
          priority: reqPriority,
          subject: reqSubject.trim(),
          message: reqMessage.trim(),
          referenceCode: reqRef.trim(),
          targetDate: reqDate || null,
          headcount: reqHeadcount ? Math.max(0, Math.round(Number(reqHeadcount))) : null,
        }),
      });
      setFeedback({
        kind: 'ok',
        text: t('complexDirection.requestSent'),
      });
      setReqSubject('');
      setReqMessage('');
      setReqRef('');
      setReqHeadcount('');
      await loadOverview();
    } catch (err) {
      setFeedback({
        kind: 'err',
        text:
          err instanceof Error
            ? err.message
            : t('complexDirection.requestSendError'),
      });
    } finally {
      setSubmittingReq(false);
    }
  };

  const handleUpdateRequestStatus = async (
    id: string,
    status: InterEntityRequestStatus,
  ) => {
    setUpdatingReqId(id);
    setFeedback(null);
    try {
      await apiFetch(`/api/restaurant/hotel/direction/requests/${id}`, {
        method: 'PATCH',
        body: JSON.stringify({ status }),
      });
      await loadOverview();
    } catch (err) {
      setFeedback({
        kind: 'err',
        text:
          err instanceof Error
            ? err.message
            : t('complexDirection.requestUpdateError'),
      });
    } finally {
      setUpdatingReqId(null);
    }
  };

  const tabs: Array<{ id: TabKey; label: string; icon: React.ComponentType<{ className?: string }> }> = [
    { id: 'overview', label: t('complexDirection.tabs.overview'), icon: Building2 },
    { id: 'clearing', label: t('complexDirection.tabs.clearing'), icon: ArrowLeftRight },
    { id: 'comms', label: t('complexDirection.tabs.comms'), icon: MessageSquarePlus },
    { id: 'accounting', label: t('complexDirection.tabs.accounting'), icon: Scale },
    { id: 'plan', label: t('complexDirection.tabs.plan'), icon: BookOpen },
  ];

  const clearingBalance = data?.group.clearing467BalanceXof ?? 0;
  const eliminationBalance = data?.consolidatedAccounting.clearing467NetXof ?? 0;

  return (
    <RestaurantLayout
      title={t('complexDirection.pageTitle')}
      onRealtimeEvent={handleRealtimeEvent}
      actions={
        <div className="flex flex-wrap items-center gap-2">
          <div className="flex items-center gap-1.5 rounded-lg border border-[var(--rm-border)] bg-[var(--rm-surface)] px-2.5 py-1.5 text-xs">
            <Calendar className="w-3.5 h-3.5 text-[var(--rm-ink-muted)]" />
            <input
              type="date"
              value={from}
              onChange={(e) => setFrom(e.target.value)}
              aria-label={t('complexDirection.startDateAria')}
              className="bg-transparent text-[var(--rm-ink)] outline-none"
            />
            <span className="text-[var(--rm-ink-muted)]">→</span>
            <input
              type="date"
              value={to}
              onChange={(e) => setTo(e.target.value)}
              aria-label={t('complexDirection.endDateAria')}
              className="bg-transparent text-[var(--rm-ink)] outline-none"
            />
          </div>
          <button
            type="button"
            onClick={() => window.print()}
            data-testid="complex-direction-print-btn"
            className="inline-flex items-center gap-1.5 h-8 rounded-lg border border-[var(--rm-border)] bg-[var(--rm-canvas)] px-3 text-xs font-medium text-[var(--rm-ink)] hover:bg-[var(--rm-surface-hover)] cursor-pointer whitespace-nowrap no-print"
          >
            <Printer className="w-3.5 h-3.5" />
            <span className="hidden sm:inline">{t('complexDirection.print')}</span>
          </button>
          <button
            type="button"
            onClick={loadOverview}
            disabled={loading}
            className="inline-flex items-center gap-1.5 h-8 rounded-lg border border-[var(--rm-border)] bg-[var(--rm-canvas)] px-3 text-xs font-medium text-[var(--rm-ink)] hover:bg-[var(--rm-surface-hover)] disabled:opacity-60 whitespace-nowrap no-print"
          >
            <RefreshCw className={`w-3.5 h-3.5 ${loading ? 'animate-spin' : ''}`} />
            {t('complexDirection.refresh')}
          </button>
        </div>
      }
    >
      <div className="space-y-6 pb-8">
        {/* Executive Header */}
        <div className="rounded-xl bg-[var(--rm-surface)] border border-[var(--rm-border)] p-5 sm:p-6">
          <div className="flex flex-col lg:flex-row lg:items-start lg:justify-between gap-4">
            <div className="space-y-1.5">
              <p className="text-xs font-medium text-[var(--rm-accent)]">
                {t('complexDirection.execEyebrow')}
              </p>
              <h2 className="text-xl sm:text-2xl font-semibold tracking-tight text-[var(--rm-ink)]">
                {t('complexDirection.execTitle')}
              </h2>
              <p className="text-sm text-[var(--rm-ink-muted)] max-w-3xl">
                {t('complexDirection.execDesc')}
              </p>
            </div>
            <div className="flex flex-wrap gap-2 shrink-0">
              <Link
                to="/app/hotel/finance"
                className="inline-flex items-center gap-1.5 h-9 rounded-lg border border-[var(--rm-border)] bg-[var(--rm-canvas)] hover:bg-[var(--rm-surface-hover)] px-3.5 text-xs font-medium text-[var(--rm-ink)] transition-colors whitespace-nowrap"
              >
                <BedDouble className="w-3.5 h-3.5 text-[var(--rm-accent)]" />
                {t('complexDirection.hotelFinanceLink')}
              </Link>
              <Link
                to="/app/gestion/accounting"
                className="inline-flex items-center gap-1.5 h-9 rounded-lg bg-[var(--rm-accent)] hover:bg-[var(--rm-accent-hover)] px-3.5 text-xs font-medium text-[var(--rm-accent-ink)] transition-colors whitespace-nowrap"
              >
                <Utensils className="w-3.5 h-3.5" />
                {t('complexDirection.restoAccountingLink')}
              </Link>
            </div>
          </div>

          {/* Clean segmented sub-navigation tabs */}
          <div className="mt-5 flex flex-wrap gap-1 border-t border-[var(--rm-border-subtle)] pt-4">
            {tabs.map((tab) => {
              const Icon = tab.icon;
              const isActive = activeTab === tab.id;
              return (
                <button
                  key={tab.id}
                  type="button"
                  onClick={() => setActiveTab(tab.id)}
                  className={`inline-flex items-center gap-2 rounded-lg px-3 py-1.5 text-xs font-medium transition-colors cursor-pointer whitespace-nowrap ${
                    isActive
                      ? 'bg-[var(--rm-accent-soft)] text-[var(--rm-accent)] font-semibold'
                      : 'text-[var(--rm-ink-muted)] hover:text-[var(--rm-ink)] hover:bg-[var(--rm-surface-soft)]'
                  }`}
                >
                  <Icon className="w-3.5 h-3.5" />
                  <span>{tab.label}</span>
                  {tab.id === 'clearing' &&
                    (data?.group.unretrocededTransfersCount ?? 0) > 0 && (
                      <span className="font-mono text-[11px] font-medium tabular-nums text-[var(--rm-accent)]">
                        {data?.group.unretrocededTransfersCount}
                      </span>
                    )}
                  {tab.id === 'comms' && (data?.group.openRequestsCount ?? 0) > 0 && (
                    <span className="font-mono text-[11px] font-medium tabular-nums text-[var(--rm-accent)]">
                      {data?.group.openRequestsCount}
                    </span>
                  )}
                </button>
              );
            })}
          </div>
        </div>

        {/* Feedback / Error banners */}
        {feedback && (
          <div
            role="status"
            className={`flex items-center justify-between gap-3 rounded-xl border px-4 py-3 text-sm font-medium ${
              feedback.kind === 'ok'
                ? 'border-emerald-500/30 bg-emerald-500/10 text-emerald-700 dark:text-emerald-300'
                : 'border-rose-500/30 bg-rose-500/10 text-rose-700 dark:text-rose-300'
            }`}
          >
            <span>{feedback.text}</span>
            <button
              type="button"
              onClick={() => setFeedback(null)}
              className="text-xs font-semibold opacity-75 hover:opacity-100"
            >
              {t('complexDirection.close')}
            </button>
          </div>
        )}

        {error && (
          <div className="rounded-xl border border-rose-500/30 bg-rose-500/10 px-4 py-3 text-sm text-rose-700 dark:text-rose-300">
            {error}
          </div>
        )}

        {loading && !data ? (
          <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-5 gap-4">
            {[1, 2, 3, 4, 5].map((i) => (
              <div
                key={i}
                className="h-28 rounded-2xl border border-[var(--rm-border)] bg-[var(--rm-surface)] animate-pulse"
              />
            ))}
          </div>
        ) : data ? (
          <>
            {/* TAB 1: VUE GROUPE */}
            {activeTab === 'overview' && (
              <div className="space-y-6">
                <ComplexLivePulseWidget
                  refreshSignal={pulseRefreshSignal}
                  showDirectionLink={false}
                />

                {/* 5 Executive KPI Cards */}
                <div className="grid grid-cols-1 sm:grid-cols-2 xl:grid-cols-5 gap-4">
                  <div className="rounded-2xl border border-[var(--rm-border)] bg-[var(--rm-surface)] p-4 space-y-1.5">
                    <div className="flex items-center justify-between text-xs font-medium text-[var(--rm-ink-muted)]">
                      <span>{t('complexDirection.kpiConsolidatedRev')}</span>
                      <TrendingUp className="w-4 h-4 text-[#2E8A73] dark:text-[#56C0A6]" />
                    </div>
                    <div className="text-xl font-bold text-[var(--rm-ink)]">
                      {formatFcfa(data.group.revenueHtXof)}
                    </div>
                    <div className="text-xs text-[var(--rm-ink-muted)]">
                      {t('complexDirection.kpiShareLine', {
                        resto: data.group.restaurantSharePercent,
                        hotel: data.group.hotelSharePercent,
                      })}
                    </div>
                  </div>

                  <div className="rounded-2xl border border-[var(--rm-border)] bg-[var(--rm-surface)] p-4 space-y-1.5">
                    <div className="flex items-center justify-between text-xs font-medium text-[var(--rm-ink-muted)]">
                      <span>{t('complexDirection.kpiGroupNetResult')}</span>
                      <Scale className="w-4 h-4 text-emerald-500" />
                    </div>
                    <div
                      className={`text-xl font-bold ${
                        data.group.netResultXof >= 0
                          ? 'text-emerald-600 dark:text-emerald-400'
                          : 'text-rose-600 dark:text-rose-400'
                      }`}
                    >
                      {formatFcfa(data.group.netResultXof)}
                    </div>
                    <div className="text-xs text-[var(--rm-ink-muted)]">
                      {t('complexDirection.kpiExpensesLine', {
                        amount: formatFcfa(data.group.expensesXof),
                      })}
                    </div>
                  </div>

                  <div className="rounded-2xl border border-[var(--rm-border)] bg-[var(--rm-surface)] p-4 space-y-1.5">
                    <div className="flex items-center justify-between text-xs font-medium text-[var(--rm-ink-muted)]">
                      <span>{t('complexDirection.kpiGroupTreasury')}</span>
                      <Wallet className="w-4 h-4 text-sky-500" />
                    </div>
                    <div className="text-xl font-bold text-[var(--rm-ink)]">
                      {formatFcfa(data.group.treasuryBalanceXof)}
                    </div>
                    <div className="text-xs text-[var(--rm-ink-muted)]">
                      {t('complexDirection.kpiVatPayableLine', {
                        amount: formatFcfa(data.group.vatPayableXof),
                      })}
                    </div>
                  </div>

                  <div className="rounded-2xl border border-[var(--rm-border)] bg-[var(--rm-surface)] p-4 space-y-1.5">
                    <div className="flex items-center justify-between text-xs font-medium text-[var(--rm-ink-muted)]">
                      <span>{t('complexDirection.kpiClearing467')}</span>
                      <ArrowLeftRight className="w-4 h-4 text-[#1F6F5C] dark:text-[#56C0A6]" />
                    </div>
                    <div className="text-xl font-bold text-[var(--rm-ink)]">
                      {formatFcfa(Math.abs(clearingBalance))}
                    </div>
                    <div className="text-xs text-[var(--rm-ink-muted)]">
                      {clearingBalance > 0
                        ? t('complexDirection.clearingOwedByHotel')
                        : clearingBalance < 0
                          ? t('complexDirection.clearingOwedByResto')
                          : t('complexDirection.clearingBalanced')}
                    </div>
                  </div>

                  <div className="rounded-2xl border border-[var(--rm-border)] bg-[var(--rm-surface)] p-4 space-y-1.5">
                    <div className="flex items-center justify-between text-xs font-medium text-[var(--rm-ink-muted)]">
                      <span>{t('complexDirection.kpiCoordination')}</span>
                      <Clock className="w-4 h-4 text-amber-500" />
                    </div>
                    <div className="text-xl font-bold text-[var(--rm-ink)]">
                      {t('complexDirection.kpiOpenCount', {
                        count: data.group.openRequestsCount,
                      })}
                    </div>
                    <div className="text-xs text-[var(--rm-ink-muted)]">
                      {t('complexDirection.kpiUrgentAndPending', {
                        urgent: data.group.urgentRequestsCount,
                        pending: data.group.unretrocededTransfersCount,
                      })}
                    </div>
                  </div>
                </div>

                {/* Side-by-side entity comparison + share bar */}
                <div className="rounded-2xl border border-[var(--rm-border)] bg-[var(--rm-surface)] p-5 space-y-5">
                  <div className="flex flex-col sm:flex-row sm:items-center sm:justify-between gap-2">
                    <div>
                      <h3 className="text-base font-bold text-[var(--rm-ink)]">
                        {t('complexDirection.comparisonTitle')}
                      </h3>
                      <p className="text-xs text-[var(--rm-ink-muted)]">
                        {t('complexDirection.comparisonSubtitle', {
                          from: data.from,
                          to: data.to,
                        })}
                      </p>
                    </div>
                    <span className="inline-flex items-center gap-1.5 text-xs font-semibold text-emerald-600 dark:text-emerald-400">
                      <ShieldCheck className="w-4 h-4" />
                      {t('complexDirection.eliminationBadge', {
                        amount: formatFcfa(eliminationBalance),
                      })}
                    </span>
                  </div>

                  <RevenueSplitBar
                    restaurantPct={data.group.restaurantSharePercent}
                    hotelPct={data.group.hotelSharePercent}
                  />

                  <div className="grid grid-cols-1 lg:grid-cols-2 gap-4">
                    {/* Restaurant Card */}
                    <div className="rounded-xl border border-[#1F6F5C]/25 bg-[var(--rm-surface-soft)] p-4 space-y-3">
                      <div className="flex items-center justify-between">
                        <div className="flex items-center gap-2 font-bold text-[var(--rm-ink)]">
                          <Utensils className="w-4 h-4 text-[#1F6F5C] dark:text-[#56C0A6]" />
                          {t('complexDirection.restoEntityTitle')}
                        </div>
                        <Link
                          to="/app"
                          className="text-xs font-semibold text-[#1F6F5C] dark:text-[#56C0A6] hover:underline"
                        >
                          {t('complexDirection.openArrow')}
                        </Link>
                      </div>
                      <div className="grid grid-cols-2 sm:grid-cols-3 gap-3 text-xs">
                        <div>
                          <div className="text-[var(--rm-ink-muted)]">
                            {t('complexDirection.metricRevHt')}
                          </div>
                          <div className="font-bold text-sm text-[var(--rm-ink)]">
                            {formatFcfa(data.restaurant.accounting.revenueHtXof)}
                          </div>
                        </div>
                        <div>
                          <div className="text-[var(--rm-ink-muted)]">
                            {t('complexDirection.metricNetResult')}
                          </div>
                          <div className="font-bold text-sm text-[var(--rm-ink)]">
                            {formatFcfa(data.restaurant.accounting.netResultXof)}
                          </div>
                        </div>
                        <div>
                          <div className="text-[var(--rm-ink-muted)]">
                            {t('complexDirection.metricTreasury')}
                          </div>
                          <div className="font-bold text-sm text-[var(--rm-ink)]">
                            {formatFcfa(data.restaurant.accounting.treasuryBalanceXof)}
                          </div>
                        </div>
                        <div>
                          <div className="text-[var(--rm-ink-muted)]">
                            {t('complexDirection.metricOrders')}
                          </div>
                          <div className="font-bold text-sm text-[var(--rm-ink)]">
                            {data.restaurant.ordersCount}
                          </div>
                        </div>
                        <div>
                          <div className="text-[var(--rm-ink-muted)]">
                            {t('complexDirection.metricAvgTicket')}
                          </div>
                          <div className="font-bold text-sm text-[var(--rm-ink)]">
                            {formatFcfa(data.restaurant.avgTicketXof)}
                          </div>
                        </div>
                        <div>
                          <div className="text-[var(--rm-ink-muted)]">
                            {t('complexDirection.metricRoomCharged')}
                          </div>
                          <div className="font-bold text-sm text-[#2E8A73] dark:text-[#56C0A6]">
                            {formatFcfa(data.restaurant.roomChargedRevenueXof)}
                          </div>
                        </div>
                      </div>
                    </div>

                    {/* Hotel Card */}
                    <div className="rounded-xl border border-[#2E8A73]/25 bg-[var(--rm-surface-soft)] p-4 space-y-3">
                      <div className="flex items-center justify-between">
                        <div className="flex items-center gap-2 font-bold text-[var(--rm-ink)]">
                          <BedDouble className="w-4 h-4 text-[#2E8A73] dark:text-[#56C0A6]" />
                          {t('complexDirection.hotelEntityTitle')}
                        </div>
                        <Link
                          to="/app/hotel"
                          className="text-xs font-semibold text-[#2E8A73] dark:text-[#56C0A6] hover:underline"
                        >
                          {t('complexDirection.openArrow')}
                        </Link>
                      </div>
                      <div className="grid grid-cols-2 sm:grid-cols-3 gap-3 text-xs">
                        <div>
                          <div className="text-[var(--rm-ink-muted)]">
                            {t('complexDirection.metricRevHt')}
                          </div>
                          <div className="font-bold text-sm text-[var(--rm-ink)]">
                            {formatFcfa(data.hotel.accounting.revenueHtXof)}
                          </div>
                        </div>
                        <div>
                          <div className="text-[var(--rm-ink-muted)]">
                            {t('complexDirection.metricNetResult')}
                          </div>
                          <div className="font-bold text-sm text-[var(--rm-ink)]">
                            {formatFcfa(data.hotel.accounting.netResultXof)}
                          </div>
                        </div>
                        <div>
                          <div className="text-[var(--rm-ink-muted)]">
                            {t('complexDirection.metricTreasury')}
                          </div>
                          <div className="font-bold text-sm text-[var(--rm-ink)]">
                            {formatFcfa(data.hotel.accounting.treasuryBalanceXof)}
                          </div>
                        </div>
                        <div>
                          <div className="text-[var(--rm-ink-muted)]">
                            {t('complexDirection.metricOccupancyToday')}
                          </div>
                          <div className="font-bold text-sm text-[var(--rm-ink)]">
                            {t('complexDirection.metricRoomsShort', {
                              pct: data.hotel.occupancyRateToday,
                              count: data.hotel.sellableRooms,
                            })}
                          </div>
                        </div>
                        <div>
                          <div className="text-[var(--rm-ink-muted)]">ADR / RevPAR</div>
                          <div className="font-bold text-sm text-[var(--rm-ink)]">
                            {formatFcfa(data.hotel.adrXof)} / {formatFcfa(data.hotel.revParXof)}
                          </div>
                        </div>
                        <div>
                          <div className="text-[var(--rm-ink-muted)]">
                            {t('complexDirection.metricQrRequests')}
                          </div>
                          <div className="font-bold text-sm text-[#1F6F5C] dark:text-[#56C0A6]">
                            {data.hotel.pendingServiceRequestsCount}
                          </div>
                        </div>
                      </div>
                    </div>
                  </div>
                </div>

                {/* Bidirectional 6-flow Matrix */}
                <div className="rounded-2xl border border-[var(--rm-border)] bg-[var(--rm-surface)] p-5 space-y-4">
                  <div className="flex items-center justify-between gap-2">
                    <h3 className="text-base font-bold text-[var(--rm-ink)]">
                      {t('complexDirection.flowsTitle')}
                    </h3>
                    <button
                      type="button"
                      onClick={() => setActiveTab('plan')}
                      className="text-xs font-semibold text-[#2E8A73] dark:text-[#56C0A6] hover:underline"
                    >
                      {t('complexDirection.seeFullPlanLink')}
                    </button>
                  </div>
                  <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
                    <div className="space-y-2.5">
                      <div className="text-xs font-bold uppercase tracking-wider text-[#1F6F5C] dark:text-[#56C0A6] flex items-center gap-1.5">
                        {t('complexDirection.restaurantLabel')} <ArrowRight className="w-3.5 h-3.5" /> {t('complexDirection.hotelLabel')}
                      </div>
                      {[
                        {
                          title: t('complexDirection.flow1Title'),
                          detail: t('complexDirection.flow1Detail', {
                            amount: formatFcfa(data.restaurant.roomChargedRevenueXof),
                          }),
                          to: '/app/pos',
                        },
                        {
                          title: t('complexDirection.flow2Title'),
                          detail: t('complexDirection.flow2Detail', {
                            count: data.requests.filter(
                              (r) =>
                                r.direction === 'RESTAURANT_TO_HOTEL' &&
                                (r.status === 'OPEN' || r.status === 'ACKNOWLEDGED'),
                            ).length,
                          }),
                          to: '/app/kitchen',
                        },
                        {
                          title: t('complexDirection.flow3Title'),
                          detail: t('complexDirection.flow3Detail'),
                          onClick: () => setActiveTab('clearing'),
                        },
                      ].map((f) => (
                        <div
                          key={f.title}
                          className="rounded-xl border border-[var(--rm-border)] bg-[var(--rm-surface-soft)] px-3.5 py-3 flex items-center justify-between gap-3"
                        >
                          <div>
                            <div className="text-sm font-semibold text-[var(--rm-ink)]">
                              {f.title}
                            </div>
                            <div className="text-xs text-[var(--rm-ink-muted)]">
                              {f.detail}
                            </div>
                          </div>
                          {f.to ? (
                            <Link
                              to={f.to}
                              className="text-xs font-semibold text-[#1F6F5C] dark:text-[#56C0A6] shrink-0 hover:underline"
                            >
                              {t('complexDirection.accessBtn')}
                            </Link>
                          ) : (
                            <button
                              type="button"
                              onClick={f.onClick}
                              className="text-xs font-semibold text-[#1F6F5C] dark:text-[#56C0A6] shrink-0 hover:underline"
                            >
                              {t('complexDirection.manageBtn')}
                            </button>
                          )}
                        </div>
                      ))}
                    </div>

                    <div className="space-y-2.5">
                      <div className="text-xs font-bold uppercase tracking-wider text-[#2E8A73] dark:text-[#56C0A6] flex items-center gap-1.5">
                        {t('complexDirection.hotelLabel')} <ArrowRight className="w-3.5 h-3.5" /> {t('complexDirection.restaurantLabel')}
                      </div>
                      {[
                        {
                          title: t('complexDirection.flow4Title'),
                          detail: t('complexDirection.flow4Detail', {
                            today: data.breakfastForecast[0]?.totalGuests ?? 0,
                            tomorrow: data.breakfastForecast[1]?.totalGuests ?? 0,
                          }),
                          onClick: () => setActiveTab('comms'),
                        },
                        {
                          title: t('complexDirection.flow5Title'),
                          detail: t('complexDirection.flow5Detail', {
                            count: data.hotel.pendingServiceRequestsCount,
                          }),
                          to: '/app/hotel/housekeeping',
                        },
                        {
                          title: t('complexDirection.flow6Title'),
                          detail: t('complexDirection.flow6Detail', {
                            amount: formatFcfa(data.group.readyToRetrocedeXof),
                          }),
                          onClick: () => setActiveTab('clearing'),
                        },
                      ].map((f) => (
                        <div
                          key={f.title}
                          className="rounded-xl border border-[var(--rm-border)] bg-[var(--rm-surface-soft)] px-3.5 py-3 flex items-center justify-between gap-3"
                        >
                          <div>
                            <div className="text-sm font-semibold text-[var(--rm-ink)]">
                              {f.title}
                            </div>
                            <div className="text-xs text-[var(--rm-ink-muted)]">
                              {f.detail}
                            </div>
                          </div>
                          {f.to ? (
                            <Link
                              to={f.to}
                              className="text-xs font-semibold text-[#2E8A73] dark:text-[#56C0A6] shrink-0 hover:underline"
                            >
                              {t('complexDirection.accessBtn')}
                            </Link>
                          ) : (
                            <button
                              type="button"
                              onClick={f.onClick}
                              className="text-xs font-semibold text-[#2E8A73] dark:text-[#56C0A6] shrink-0 hover:underline"
                            >
                              {t('complexDirection.manageBtn')}
                            </button>
                          )}
                        </div>
                      ))}
                    </div>
                  </div>
                </div>
              </div>
            )}

            {/* TAB 2: RETROCESSIONS & LIAISON 467 */}
            {activeTab === 'clearing' && (
              <div className="space-y-6">
                <div className="grid grid-cols-1 md:grid-cols-3 gap-4">
                  <div className="rounded-2xl border border-[var(--rm-border)] bg-[var(--rm-surface)] p-4">
                    <div className="text-xs font-medium text-[var(--rm-ink-muted)]">
                      {t('complexDirection.clearingTotalUnretro')}
                    </div>
                    <div className="mt-1 text-xl font-bold text-[var(--rm-ink)]">
                      {formatFcfa(data.group.unretrocededTransfersXof)}
                    </div>
                    <div className="text-xs text-[var(--rm-ink-muted)] mt-0.5">
                      {t('complexDirection.clearingNotesCount', {
                        count: data.group.unretrocededTransfersCount,
                      })}
                    </div>
                  </div>
                  <div className="rounded-2xl border border-[#2E8A73]/30 bg-[#2E8A73]/5 p-4">
                    <div className="text-xs font-medium text-[#1B5B4B] dark:text-[#5eead4]">
                      {t('complexDirection.clearingReadyTitle')}
                    </div>
                    <div className="mt-1 text-xl font-bold text-[#1B5B4B] dark:text-[#5eead4]">
                      {formatFcfa(data.group.readyToRetrocedeXof)}
                    </div>
                    <div className="text-xs text-[var(--rm-ink-muted)] mt-0.5">
                      {t('complexDirection.clearingReadySub')}
                    </div>
                  </div>
                  <div className="rounded-2xl border border-[var(--rm-border)] bg-[var(--rm-surface)] p-4">
                    <div className="text-xs font-medium text-[var(--rm-ink-muted)]">
                      {t('complexDirection.clearingBalanceTitle')}
                    </div>
                    <div className="mt-1 text-xl font-bold text-[var(--rm-ink)]">
                      {formatFcfa(clearingBalance)}
                    </div>
                    <div className="text-xs text-[var(--rm-ink-muted)] mt-0.5">
                      {t('complexDirection.clearingElimSub', {
                        amount: formatFcfa(eliminationBalance),
                      })}
                    </div>
                  </div>
                </div>

                {/* Settlement Form */}
                {canWriteFinance && (
                  <form
                    onSubmit={handleCreateSettlement}
                    className="rounded-2xl border border-[var(--rm-border)] bg-[var(--rm-surface)] p-5 space-y-4"
                  >
                    <div className="flex flex-wrap items-center justify-between gap-2">
                      <div>
                        <h3 className="text-base font-bold text-[var(--rm-ink)]">
                          {t('complexDirection.settlementFormTitle')}
                        </h3>
                        <p className="text-xs text-[var(--rm-ink-muted)]">
                          {t('complexDirection.settlementFormDesc')}
                        </p>
                      </div>
                      <button
                        type="button"
                        onClick={prefillReadyTransfers}
                        className="inline-flex items-center gap-1.5 rounded-lg border border-[#2E8A73]/40 bg-[#2E8A73]/10 px-3 py-1.5 text-xs font-semibold text-[#1B5B4B] dark:text-[#5eead4] hover:bg-[#2E8A73]/20"
                      >
                        {t('complexDirection.prefillBtn', {
                          amount: formatFcfa(data.group.readyToRetrocedeXof),
                        })}
                      </button>
                    </div>

                    <div className="grid grid-cols-1 md:grid-cols-2 lg:grid-cols-5 gap-3">
                      <label className="text-xs font-semibold text-[var(--rm-ink-muted)] space-y-1">
                        {t('complexDirection.fieldDirection')}
                        <select
                          value={settlementDir}
                          onChange={(e) =>
                            setSettlementDir(e.target.value as InterEntityDirection)
                          }
                          className="w-full rounded-lg border border-[var(--rm-border)] bg-[var(--rm-surface-soft)] px-2.5 py-2 text-sm text-[var(--rm-ink)]"
                        >
                          {Object.keys(INTER_ENTITY_DIRECTION_LABELS).map((k) => (
                            <option key={k} value={k}>
                              {t(`complexEnums.direction.${k}`)}
                            </option>
                          ))}
                        </select>
                      </label>

                      <label className="text-xs font-semibold text-[var(--rm-ink-muted)] space-y-1">
                        {t('complexDirection.fieldCategory')}
                        <select
                          value={settlementCat}
                          onChange={(e) =>
                            setSettlementCat(e.target.value as IntercompanyCategory)
                          }
                          className="w-full rounded-lg border border-[var(--rm-border)] bg-[var(--rm-surface-soft)] px-2.5 py-2 text-sm text-[var(--rm-ink)]"
                        >
                          {Object.keys(INTERCOMPANY_CATEGORY_LABELS).map((k) => (
                            <option key={k} value={k}>
                              {t(`complexEnums.category.${k}`)}
                            </option>
                          ))}
                        </select>
                      </label>

                      <label className="text-xs font-semibold text-[var(--rm-ink-muted)] space-y-1">
                        {t('complexDirection.fieldPaymentMethod')}
                        <select
                          value={settlementMethod}
                          onChange={(e) =>
                            setSettlementMethod(
                              e.target.value as IntercompanyPaymentMethod,
                            )
                          }
                          className="w-full rounded-lg border border-[var(--rm-border)] bg-[var(--rm-surface-soft)] px-2.5 py-2 text-sm text-[var(--rm-ink)]"
                        >
                          {Object.keys(INTERCOMPANY_PAYMENT_LABELS).map((k) => (
                            <option key={k} value={k}>
                              {t(`complexEnums.payment.${k}`)}
                            </option>
                          ))}
                        </select>
                      </label>

                      <label className="text-xs font-semibold text-[var(--rm-ink-muted)] space-y-1">
                        {t('complexDirection.fieldAmount')}
                        <input
                          type="number"
                          min={1}
                          step={1}
                          value={settlementAmount}
                          onChange={(e) => setSettlementAmount(e.target.value)}
                          placeholder={t('complexDirection.fieldAmountPlaceholder')}
                          className="w-full rounded-lg border border-[var(--rm-border)] bg-[var(--rm-surface-soft)] px-2.5 py-2 text-sm text-[var(--rm-ink)]"
                        />
                      </label>

                      <label className="text-xs font-semibold text-[var(--rm-ink-muted)] space-y-1">
                        {t('complexDirection.fieldEntryDate')}
                        <input
                          type="date"
                          value={settlementDate}
                          onChange={(e) => setSettlementDate(e.target.value)}
                          className="w-full rounded-lg border border-[var(--rm-border)] bg-[var(--rm-surface-soft)] px-2.5 py-2 text-sm text-[var(--rm-ink)]"
                        />
                      </label>
                    </div>

                    <div className="flex flex-col sm:flex-row gap-3 items-stretch sm:items-end">
                      <label className="flex-1 text-xs font-semibold text-[var(--rm-ink-muted)] space-y-1">
                        {t('complexDirection.fieldJustification', {
                          count: selectedOrderIds.length,
                        })}
                        <input
                          type="text"
                          value={settlementNotes}
                          onChange={(e) => setSettlementNotes(e.target.value)}
                          placeholder={t('complexDirection.fieldJustificationPlaceholder')}
                          className="w-full rounded-lg border border-[var(--rm-border)] bg-[var(--rm-surface-soft)] px-3 py-2 text-sm text-[var(--rm-ink)]"
                        />
                      </label>
                      <button
                        type="submit"
                        disabled={submittingSettlement}
                        className="inline-flex items-center justify-center gap-2 rounded-xl bg-[#1D2623] hover:bg-[#2B3935] px-5 py-2.5 text-sm font-semibold text-white disabled:opacity-60"
                      >
                        <CheckCircle2 className="w-4 h-4 text-[#2E8A73] dark:text-[#56C0A6]" />
                        {submittingSettlement
                          ? t('complexDirection.submittingSettlement')
                          : t('complexDirection.validateMirrorBtn')}
                      </button>
                    </div>
                  </form>
                )}

                {/* Transfer register */}
                <div className="rounded-2xl border border-[var(--rm-border)] bg-[var(--rm-surface)] overflow-hidden">
                  <div className="px-5 py-4 border-b border-[var(--rm-border)] flex items-center justify-between">
                    <h3 className="text-base font-bold text-[var(--rm-ink)]">
                      {t('complexDirection.transfersRegTitle')}
                    </h3>
                    <span className="text-xs text-[var(--rm-ink-muted)]">
                      {t('complexDirection.transfersRegCount', {
                        count: data.transfers.length,
                      })}
                    </span>
                  </div>
                  <div className="overflow-x-auto">
                    <table className="w-full text-sm">
                      <thead className="bg-[var(--rm-surface-soft)] text-xs text-[var(--rm-ink-muted)] uppercase">
                        <tr>
                          <th className="px-4 py-3 text-left">{t('complexDirection.colSel')}</th>
                          <th className="px-4 py-3 text-left">{t('complexDirection.colOrder')}</th>
                          <th className="px-4 py-3 text-left">{t('complexDirection.colRoomStay')}</th>
                          <th className="px-4 py-3 text-left">{t('complexDirection.colService')}</th>
                          <th className="px-4 py-3 text-right">{t('complexDirection.colAmount')}</th>
                          <th className="px-4 py-3 text-left">{t('complexDirection.colStayStatus')}</th>
                          <th className="px-4 py-3 text-left">{t('complexDirection.colRetro467')}</th>
                        </tr>
                      </thead>
                      <tbody className="divide-y divide-[var(--rm-border)]">
                        {data.transfers.length === 0 ? (
                          <tr>
                            <td
                              colSpan={7}
                              className="px-4 py-8 text-center text-sm text-[var(--rm-ink-muted)]"
                            >
                              {t('complexDirection.transfersRegEmpty')}
                            </td>
                          </tr>
                        ) : (
                          data.transfers.map((tr) => {
                            const disabled = Boolean(tr.hotelRetrocededAt) || !canWriteFinance;
                            const checked = selectedOrderIds.includes(tr.orderId);
                            return (
                              <tr key={tr.orderId} className="hover:bg-[var(--rm-surface-soft)]/50">
                                <td className="px-4 py-3">
                                  <input
                                    type="checkbox"
                                    disabled={disabled}
                                    checked={checked}
                                    onChange={() => toggleOrderSelection(tr.orderId)}
                                    aria-label={t('complexDirection.selectOrderAria', {
                                      orderNumber: tr.orderNumber,
                                    })}
                                  />
                                </td>
                                <td className="px-4 py-3">
                                  <div className="font-semibold text-[var(--rm-ink)]">
                                    {tr.orderNumber}
                                  </div>
                                  <div className="text-xs text-[var(--rm-ink-muted)]">
                                    {formatDateTimeFr(tr.createdAt)}
                                  </div>
                                </td>
                                <td className="px-4 py-3">
                                  <div className="font-semibold text-[var(--rm-ink)]">
                                    {t('complexDirection.roomGuestFallback', {
                                      number: tr.roomNumber || '—',
                                      guest: tr.guestName || t('complexDirection.guestFallback'),
                                    })}
                                  </div>
                                  <div className="text-xs text-[var(--rm-ink-muted)]">
                                    {tr.stayReference}
                                  </div>
                                </td>
                                <td className="px-4 py-3 text-[var(--rm-ink)]">
                                  {tr.serviceLabel}
                                </td>
                                <td className="px-4 py-3 text-right font-bold text-[var(--rm-ink)]">
                                  {formatFcfa(tr.totalXof)}
                                </td>
                                <td className="px-4 py-3 text-xs font-semibold">
                                  {tr.hotelChargeStatus === 'SETTLED_BY_HOTEL' ? (
                                    <span className="text-emerald-600 dark:text-emerald-400">
                                      {t('complexDirection.statusCollectedHotel')}
                                    </span>
                                  ) : (
                                    <span className="text-amber-600 dark:text-amber-400">
                                      {t('complexDirection.statusChargedRoom')}
                                    </span>
                                  )}
                                </td>
                                <td className="px-4 py-3 text-xs font-semibold">
                                  {tr.hotelRetrocededAt ? (
                                    <span className="text-emerald-600 dark:text-emerald-400">
                                      {t('complexDirection.statusRetroceded', {
                                        date: tr.hotelRetrocededAt.slice(0, 10),
                                      })}
                                    </span>
                                  ) : (
                                    <span className="text-[#1F6F5C] dark:text-[#56C0A6]">
                                      {t('complexDirection.statusToClear')}
                                    </span>
                                  )}
                                </td>
                              </tr>
                            );
                          })
                        )}
                      </tbody>
                    </table>
                  </div>
                </div>

                {/* Settlement History */}
                <div className="rounded-2xl border border-[var(--rm-border)] bg-[var(--rm-surface)] overflow-hidden">
                  <div className="px-5 py-4 border-b border-[var(--rm-border)]">
                    <h3 className="text-base font-bold text-[var(--rm-ink)]">
                      {t('complexDirection.settlementsHistoryTitle')}
                    </h3>
                  </div>
                  <div className="overflow-x-auto">
                    <table className="w-full text-sm">
                      <thead className="bg-[var(--rm-surface-soft)] text-xs text-[var(--rm-ink-muted)] uppercase">
                        <tr>
                          <th className="px-4 py-3 text-left">{t('complexDirection.colRef')}</th>
                          <th className="px-4 py-3 text-left">{t('complexDirection.colDate')}</th>
                          <th className="px-4 py-3 text-left">{t('complexDirection.colDir')}</th>
                          <th className="px-4 py-3 text-left">{t('complexDirection.colReason')}</th>
                          <th className="px-4 py-3 text-left">{t('complexDirection.colMethod')}</th>
                          <th className="px-4 py-3 text-right">{t('complexDirection.colAmount')}</th>
                          <th className="px-4 py-3 text-left">{t('complexDirection.colBy')}</th>
                        </tr>
                      </thead>
                      <tbody className="divide-y divide-[var(--rm-border)]">
                        {data.settlements.length === 0 ? (
                          <tr>
                            <td
                              colSpan={7}
                              className="px-4 py-8 text-center text-sm text-[var(--rm-ink-muted)]"
                            >
                              {t('complexDirection.settlementsEmpty')}
                            </td>
                          </tr>
                        ) : (
                          data.settlements.map((s) => (
                            <tr key={s.id}>
                              <td className="px-4 py-3 font-semibold text-[var(--rm-ink)]">
                                {s.reference}
                              </td>
                              <td className="px-4 py-3 text-xs text-[var(--rm-ink-muted)]">
                                {s.settlementDate}
                              </td>
                              <td className="px-4 py-3 text-xs font-semibold text-[var(--rm-ink)]">
                                {t(`complexEnums.direction.${s.direction}`)}
                              </td>
                              <td className="px-4 py-3 text-xs text-[var(--rm-ink)]">
                                <div>{t(`complexEnums.category.${s.category}`)}</div>
                                {s.notes && (
                                  <div className="text-[var(--rm-ink-muted)]">{s.notes}</div>
                                )}
                              </td>
                              <td className="px-4 py-3 text-xs text-[var(--rm-ink-muted)]">
                                {t(`complexEnums.payment.${s.paymentMethod}`)}
                              </td>
                              <td className="px-4 py-3 text-right font-bold text-[var(--rm-ink)]">
                                {formatFcfa(s.amountXof)}
                              </td>
                              <td className="px-4 py-3 text-xs text-[var(--rm-ink-muted)]">
                                {s.settledByName || t('complexDirection.directionFallback')}
                              </td>
                            </tr>
                          ))
                        )}
                      </tbody>
                    </table>
                  </div>
                </div>
              </div>
            )}

            {/* TAB 3: COMMUNICATIONS INTER-ENTITÉS */}
            {activeTab === 'comms' && (
              <div className="space-y-6">
                {/* Breakfast forecast cards */}
                <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
                  {data.breakfastForecast.map((day) => (
                    <div
                      key={day.date}
                      className="rounded-2xl border border-[var(--rm-border)] bg-[var(--rm-surface)] p-5 flex items-center justify-between gap-4"
                    >
                      <div className="space-y-1">
                        <div className="inline-flex items-center gap-1.5 text-xs font-semibold text-[#2E8A73] dark:text-[#56C0A6]">
                          <Coffee className="w-4 h-4" />
                          {t('complexDirection.breakfastTitle', {
                            label: day.label,
                            date: day.date,
                          })}
                        </div>
                        <div className="text-2xl font-bold text-[var(--rm-ink)]">
                          {t('complexDirection.breakfastCovers', {
                            count: day.totalGuests,
                          })}
                        </div>
                        <div className="text-xs text-[var(--rm-ink-muted)]">
                          {t('complexDirection.breakfastMeta', {
                            stays: day.inHouseStays,
                            adults: day.adults,
                            children: day.children,
                            arrivals: day.arrivalsCount,
                            departures: day.departuresCount,
                          })}
                        </div>
                      </div>
                      {canWriteRequests && (
                        <button
                          type="button"
                          onClick={() => {
                            setReqDir('HOTEL_TO_RESTAURANT');
                            setReqCat('BREAKFAST_FORECAST');
                            setReqPriority('NORMAL');
                            setReqDate(day.date);
                            setReqHeadcount(String(day.totalGuests));
                            setReqSubject(
                              t('complexDirection.breakfastPrefillSubject', {
                                label: day.label,
                                count: day.totalGuests,
                              }),
                            );
                            setReqMessage(
                              t('complexDirection.breakfastPrefillMsg', {
                                stays: day.inHouseStays,
                                adults: day.adults,
                                children: day.children,
                                arrivals: day.arrivalsCount,
                                departures: day.departuresCount,
                              }),
                            );
                          }}
                          className="shrink-0 rounded-xl border border-[#2E8A73]/40 bg-[#2E8A73]/10 px-3 py-2 text-xs font-semibold text-[#1B5B4B] dark:text-[#5eead4] hover:bg-[#2E8A73]/20"
                        >
                          {t('complexDirection.notifyKitchenBtn')}
                        </button>
                      )}
                    </div>
                  ))}
                </div>

                {/* New request form */}
                {canWriteRequests && (
                  <form
                    onSubmit={handleCreateRequest}
                    className="rounded-2xl border border-[var(--rm-border)] bg-[var(--rm-surface)] p-5 space-y-4"
                  >
                    <h3 className="text-base font-bold text-[var(--rm-ink)]">
                      {t('complexDirection.reqFormTitle')}
                    </h3>
                    <div className="grid grid-cols-1 md:grid-cols-2 lg:grid-cols-4 gap-3">
                      <label className="text-xs font-semibold text-[var(--rm-ink-muted)] space-y-1">
                        {t('complexDirection.reqDirLabel')}
                        <select
                          value={reqDir}
                          onChange={(e) =>
                            setReqDir(e.target.value as InterEntityDirection)
                          }
                          className="w-full rounded-lg border border-[var(--rm-border)] bg-[var(--rm-surface-soft)] px-2.5 py-2 text-sm text-[var(--rm-ink)]"
                        >
                          {Object.keys(INTER_ENTITY_DIRECTION_LABELS).map((k) => (
                            <option key={k} value={k}>
                              {t(`complexEnums.direction.${k}`)}
                            </option>
                          ))}
                        </select>
                      </label>

                      <label className="text-xs font-semibold text-[var(--rm-ink-muted)] space-y-1">
                        {t('complexDirection.reqCatLabel')}
                        <select
                          value={reqCat}
                          onChange={(e) =>
                            setReqCat(e.target.value as InterEntityRequestCategory)
                          }
                          className="w-full rounded-lg border border-[var(--rm-border)] bg-[var(--rm-surface-soft)] px-2.5 py-2 text-sm text-[var(--rm-ink)]"
                        >
                          {Object.keys(INTER_ENTITY_REQUEST_CATEGORY_LABELS).map((k) => (
                            <option key={k} value={k}>
                              {t(`complexEnums.requestCategory.${k}`)}
                            </option>
                          ))}
                        </select>
                      </label>

                      <label className="text-xs font-semibold text-[var(--rm-ink-muted)] space-y-1">
                        {t('complexDirection.reqPriorityLabel')}
                        <select
                          value={reqPriority}
                          onChange={(e) =>
                            setReqPriority(e.target.value as InterEntityRequestPriority)
                          }
                          className="w-full rounded-lg border border-[var(--rm-border)] bg-[var(--rm-surface-soft)] px-2.5 py-2 text-sm text-[var(--rm-ink)]"
                        >
                          {Object.keys(INTER_ENTITY_REQUEST_PRIORITY_LABELS).map((k) => (
                            <option key={k} value={k}>
                              {t(`complexEnums.requestPriority.${k}`)}
                            </option>
                          ))}
                        </select>
                      </label>

                      <label className="text-xs font-semibold text-[var(--rm-ink-muted)] space-y-1">
                        {t('complexDirection.reqRefLabel')}
                        <input
                          type="text"
                          value={reqRef}
                          onChange={(e) => setReqRef(e.target.value)}
                          placeholder={t('complexDirection.reqRefPlaceholder')}
                          className="w-full rounded-lg border border-[var(--rm-border)] bg-[var(--rm-surface-soft)] px-2.5 py-2 text-sm text-[var(--rm-ink)]"
                        />
                      </label>
                    </div>

                    <div className="grid grid-cols-1 md:grid-cols-3 gap-3">
                      <label className="md:col-span-1 text-xs font-semibold text-[var(--rm-ink-muted)] space-y-1">
                        {t('complexDirection.reqSubjectLabel')}
                        <input
                          type="text"
                          value={reqSubject}
                          onChange={(e) => setReqSubject(e.target.value)}
                          placeholder={t('complexDirection.reqSubjectPlaceholder')}
                          className="w-full rounded-lg border border-[var(--rm-border)] bg-[var(--rm-surface-soft)] px-3 py-2 text-sm text-[var(--rm-ink)]"
                        />
                      </label>

                      <label className="text-xs font-semibold text-[var(--rm-ink-muted)] space-y-1">
                        {t('complexDirection.reqDateLabel')}
                        <input
                          type="date"
                          value={reqDate}
                          onChange={(e) => setReqDate(e.target.value)}
                          className="w-full rounded-lg border border-[var(--rm-border)] bg-[var(--rm-surface-soft)] px-3 py-2 text-sm text-[var(--rm-ink)]"
                        />
                      </label>

                      <label className="text-xs font-semibold text-[var(--rm-ink-muted)] space-y-1">
                        {t('complexDirection.reqHeadcountLabel')}
                        <input
                          type="number"
                          min={0}
                          value={reqHeadcount}
                          onChange={(e) => setReqHeadcount(e.target.value)}
                          placeholder="ex. 25"
                          className="w-full rounded-lg border border-[var(--rm-border)] bg-[var(--rm-surface-soft)] px-3 py-2 text-sm text-[var(--rm-ink)]"
                        />
                      </label>
                    </div>

                    <div className="flex flex-col sm:flex-row gap-3 items-stretch sm:items-end">
                      <label className="flex-1 text-xs font-semibold text-[var(--rm-ink-muted)] space-y-1">
                        {t('complexDirection.reqMessageLabel')}
                        <input
                          type="text"
                          value={reqMessage}
                          onChange={(e) => setReqMessage(e.target.value)}
                          placeholder={t('complexDirection.reqMessagePlaceholder')}
                          className="w-full rounded-lg border border-[var(--rm-border)] bg-[var(--rm-surface-soft)] px-3 py-2 text-sm text-[var(--rm-ink)]"
                        />
                      </label>
                      <button
                        type="submit"
                        disabled={submittingReq}
                        className="inline-flex items-center justify-center gap-2 rounded-xl bg-[#1F6F5C] hover:bg-[#e57429] px-5 py-2.5 text-sm font-semibold text-white disabled:opacity-60"
                      >
                        <Send className="w-4 h-4" />
                        {submittingReq
                          ? t('complexDirection.sendingReq')
                          : t('complexDirection.sendReqBtn')}
                      </button>
                    </div>
                  </form>
                )}

                {/* Request queue */}
                <div className="rounded-2xl border border-[var(--rm-border)] bg-[var(--rm-surface)] overflow-hidden">
                  <div className="px-5 py-4 border-b border-[var(--rm-border)] flex items-center justify-between">
                    <h3 className="text-base font-bold text-[var(--rm-ink)]">
                      {t('complexDirection.reqQueueTitle')}
                    </h3>
                    <span className="text-xs text-[var(--rm-ink-muted)]">
                      {t('complexDirection.reqQueueCount', {
                        count: data.requests.length,
                      })}
                    </span>
                  </div>
                  <div className="divide-y divide-[var(--rm-border)]">
                    {data.requests.length === 0 ? (
                      <div className="px-5 py-8 text-center text-sm text-[var(--rm-ink-muted)]">
                        {t('complexDirection.reqQueueEmpty')}
                      </div>
                    ) : (
                      data.requests.map((r) => (
                        <div
                          key={r.id}
                          className="px-5 py-4 flex flex-col lg:flex-row lg:items-center lg:justify-between gap-3"
                        >
                          <div className="space-y-1">
                            <div className="flex flex-wrap items-center gap-2 text-xs font-semibold">
                              <span
                                className={
                                  r.direction === 'HOTEL_TO_RESTAURANT'
                                    ? 'text-[#2E8A73] dark:text-[#56C0A6]'
                                    : 'text-[#1F6F5C] dark:text-[#56C0A6]'
                                }
                              >
                                {t(`complexEnums.direction.${r.direction}`)}
                              </span>
                              <span className="text-[var(--rm-ink-muted)]">•</span>
                              <span className="text-[var(--rm-ink-muted)]">
                                {t(`complexEnums.requestCategory.${r.category}`)}
                              </span>
                              {r.priority !== 'NORMAL' && (
                                <span
                                  className={
                                    r.priority === 'URGENT'
                                      ? 'text-rose-600 dark:text-rose-400'
                                      : 'text-amber-600 dark:text-amber-400'
                                  }
                                >
                                  • {t(`complexEnums.requestPriority.${r.priority}`)}
                                </span>
                              )}
                              {r.referenceCode && (
                                <span className="text-[var(--rm-ink)]">
                                  {t('complexDirection.reqRefBadge', {
                                    code: r.referenceCode,
                                  })}
                                </span>
                              )}
                            </div>
                            <div className="text-sm font-bold text-[var(--rm-ink)]">
                              {r.subject}
                            </div>
                            {r.message && (
                              <div className="text-xs text-[var(--rm-ink-muted)]">
                                {r.message}
                              </div>
                            )}
                            <div className="text-[11px] text-[var(--rm-ink-muted)]">
                              {t('complexDirection.reqByLine', {
                                name: r.createdByName || t('complexDirection.teamFallback'),
                                date: formatDateTimeFr(r.createdAt),
                              })}
                              {r.headcount !== null &&
                                t('complexDirection.reqHeadcountSuffix', {
                                  count: r.headcount,
                                })}
                              {r.targetDate &&
                                t('complexDirection.reqTargetDateSuffix', {
                                  date: r.targetDate,
                                })}
                              {r.acknowledgedByName &&
                                t('complexDirection.reqAckSuffix', {
                                  name: r.acknowledgedByName,
                                })}
                            </div>
                          </div>

                          <div className="flex flex-wrap items-center gap-2 shrink-0">
                            <span className="text-xs font-semibold text-[var(--rm-ink-muted)] mr-1">
                              {t(`complexEnums.requestStatus.${r.status}`)}
                            </span>
                            {canWriteRequests && r.status === 'OPEN' && (
                              <button
                                type="button"
                                disabled={updatingReqId === r.id}
                                onClick={() =>
                                  handleUpdateRequestStatus(r.id, 'ACKNOWLEDGED')
                                }
                                className="rounded-lg border border-sky-500/40 bg-sky-500/10 px-3 py-1.5 text-xs font-semibold text-sky-700 dark:text-sky-300"
                              >
                                {t('complexDirection.ackBtn')}
                              </button>
                            )}
                            {canWriteRequests &&
                              (r.status === 'OPEN' || r.status === 'ACKNOWLEDGED') && (
                                <>
                                  <button
                                    type="button"
                                    disabled={updatingReqId === r.id}
                                    onClick={() => handleUpdateRequestStatus(r.id, 'DONE')}
                                    className="rounded-lg border border-emerald-500/40 bg-emerald-500/10 px-3 py-1.5 text-xs font-semibold text-emerald-700 dark:text-emerald-300"
                                  >
                                    {t('complexDirection.doneBtn')}
                                  </button>
                                  <button
                                    type="button"
                                    disabled={updatingReqId === r.id}
                                    onClick={() =>
                                      handleUpdateRequestStatus(r.id, 'CANCELLED')
                                    }
                                    className="rounded-lg border border-rose-500/30 bg-rose-500/10 p-1.5 text-rose-600 dark:text-rose-400"
                                    aria-label={t('complexDirection.cancelReqAria')}
                                  >
                                    <XCircle className="w-4 h-4" />
                                  </button>
                                </>
                              )}
                          </div>
                        </div>
                      ))
                    )}
                  </div>
                </div>
              </div>
            )}

            {/* TAB 4: SYNTHÈSE COMPTABLE CONSOLIDÉE */}
            {activeTab === 'accounting' && (
              <div className="space-y-5">
                <div className="rounded-2xl border border-[var(--rm-border)] bg-[var(--rm-surface)] overflow-hidden">
                  <div className="px-5 py-4 border-b border-[var(--rm-border)] flex flex-wrap items-center justify-between gap-2">
                    <div>
                      <h3 className="text-base font-bold text-[var(--rm-ink)]">
                        {t('complexDirection.accTitle')}
                      </h3>
                      <p className="text-xs text-[var(--rm-ink-muted)]">
                        {t('complexDirection.accDesc')}
                      </p>
                    </div>
                    <div className="flex gap-2">
                      <Link
                        to="/app/gestion/accounting"
                        className="rounded-lg border border-[#1F6F5C]/40 bg-[#1F6F5C]/10 px-3 py-1.5 text-xs font-semibold text-[#1F6F5C] dark:text-[#56C0A6]"
                      >
                        {t('complexDirection.restoJournalLink')}
                      </Link>
                      <Link
                        to="/app/hotel/finance"
                        className="rounded-lg border border-[#2E8A73]/40 bg-[#2E8A73]/10 px-3 py-1.5 text-xs font-semibold text-[#1B5B4B] dark:text-[#5eead4]"
                      >
                        {t('complexDirection.hotelAccountingLink')}
                      </Link>
                    </div>
                  </div>
                  <div className="overflow-x-auto">
                    <table className="w-full text-sm">
                      <thead className="bg-[var(--rm-surface-soft)] text-xs uppercase text-[var(--rm-ink-muted)]">
                        <tr>
                          <th className="px-5 py-3 text-left">
                            {t('complexDirection.colSyscohada')}
                          </th>
                          <th className="px-5 py-3 text-right text-[#1F6F5C] dark:text-[#56C0A6]">
                            {t('complexDirection.restaurantLabel')}
                          </th>
                          <th className="px-5 py-3 text-right text-[#2E8A73] dark:text-[#56C0A6]">
                            {t('complexDirection.hotelLabel')}
                          </th>
                          <th className="px-5 py-3 text-right text-[var(--rm-ink)]">
                            {t('complexDirection.colConsolidated')}
                          </th>
                        </tr>
                      </thead>
                      <tbody className="divide-y divide-[var(--rm-border)]">
                        {[
                          {
                            label: t('complexDirection.accRowRev'),
                            r: data.restaurant.accounting.revenueHtXof,
                            h: data.hotel.accounting.revenueHtXof,
                            c: data.consolidatedAccounting.revenueHtXof,
                            bold: true,
                          },
                          {
                            label: t('complexDirection.accRowExp'),
                            r: data.restaurant.accounting.expensesXof,
                            h: data.hotel.accounting.expensesXof,
                            c: data.consolidatedAccounting.expensesXof,
                          },
                          {
                            label: t('complexDirection.accRowNet'),
                            r: data.restaurant.accounting.netResultXof,
                            h: data.hotel.accounting.netResultXof,
                            c: data.consolidatedAccounting.netResultXof,
                            bold: true,
                          },
                          {
                            label: t('complexDirection.accRowVatCol'),
                            r: data.restaurant.accounting.vatCollectedXof,
                            h: data.hotel.accounting.vatCollectedXof,
                            c: data.consolidatedAccounting.vatCollectedXof,
                          },
                          {
                            label: t('complexDirection.accRowVatDed'),
                            r: data.restaurant.accounting.vatDeductibleXof,
                            h: data.hotel.accounting.vatDeductibleXof,
                            c: data.consolidatedAccounting.vatDeductibleXof,
                          },
                          {
                            label: t('complexDirection.accRowVatPay'),
                            r: data.restaurant.accounting.vatPayableXof,
                            h: data.hotel.accounting.vatPayableXof,
                            c: data.consolidatedAccounting.vatPayableXof,
                          },
                          {
                            label: t('complexDirection.accRowCash'),
                            r: data.restaurant.accounting.treasuryBalanceXof,
                            h: data.hotel.accounting.treasuryBalanceXof,
                            c: data.consolidatedAccounting.treasuryBalanceXof,
                            bold: true,
                          },
                          {
                            label: t('complexDirection.accRow467'),
                            r: data.restaurant.accounting.clearing467NetXof,
                            h: data.hotel.accounting.clearing467NetXof,
                            c: data.consolidatedAccounting.clearing467NetXof,
                          },
                        ].map((row) => (
                          <tr key={row.label} className={row.bold ? 'bg-[var(--rm-surface-soft)]/40' : ''}>
                            <td className={`px-5 py-3 ${row.bold ? 'font-bold text-[var(--rm-ink)]' : 'text-[var(--rm-ink)]'}`}>
                              {row.label}
                            </td>
                            <td className="px-5 py-3 text-right font-mono text-[var(--rm-ink)]">
                              {formatFcfa(row.r)}
                            </td>
                            <td className="px-5 py-3 text-right font-mono text-[var(--rm-ink)]">
                              {formatFcfa(row.h)}
                            </td>
                            <td className={`px-5 py-3 text-right font-mono ${row.bold ? 'font-bold text-[var(--rm-ink)]' : 'text-[var(--rm-ink)]'}`}>
                              {formatFcfa(row.c)}
                            </td>
                          </tr>
                        ))}
                        <tr>
                          <td className="px-5 py-3 text-[var(--rm-ink-muted)]">
                            {t('complexDirection.accRowCount')}
                          </td>
                          <td className="px-5 py-3 text-right font-mono text-[var(--rm-ink-muted)]">
                            {data.restaurant.accounting.entriesCount}
                          </td>
                          <td className="px-5 py-3 text-right font-mono text-[var(--rm-ink-muted)]">
                            {data.hotel.accounting.entriesCount}
                          </td>
                          <td className="px-5 py-3 text-right font-mono font-semibold text-[var(--rm-ink)]">
                            {data.consolidatedAccounting.entriesCount}
                          </td>
                        </tr>
                      </tbody>
                    </table>
                  </div>
                </div>
              </div>
            )}

            {/* TAB 5: PLAN OPÉRATIONNEL & GOUVERNANCE */}
            {activeTab === 'plan' && (
              <div className="space-y-6">
                <div className="rounded-2xl border border-[var(--rm-border)] bg-[var(--rm-surface)] p-5 space-y-4">
                  <h3 className="text-base font-bold text-[var(--rm-ink)]">
                    {t('complexDirection.planTitle')}
                  </h3>
                  <div className="grid grid-cols-1 md:grid-cols-2 lg:grid-cols-3 gap-4">
                    {(['s1', 's2', 's3', 's4', 's5', 's6'] as const).map((stepKey) => (
                      <div
                        key={stepKey}
                        className="rounded-xl border border-[var(--rm-border)] bg-[var(--rm-surface-soft)] p-4 space-y-2"
                      >
                        <div className="text-xs font-bold uppercase tracking-wider text-[#2E8A73] dark:text-[#56C0A6]">
                          {t(`complexDirection.planSteps.${stepKey}.phase`)}
                        </div>
                        <div className="text-sm font-bold text-[var(--rm-ink)]">
                          {t(`complexDirection.planSteps.${stepKey}.actor`)}
                        </div>
                        <p className="text-xs leading-relaxed text-[var(--rm-ink-muted)]">
                          {t(`complexDirection.planSteps.${stepKey}.action`)}
                        </p>
                      </div>
                    ))}
                  </div>
                </div>

                <div className="rounded-2xl border border-[var(--rm-border)] bg-[var(--rm-surface)] overflow-hidden">
                  <div className="px-5 py-4 border-b border-[var(--rm-border)]">
                    <h3 className="text-base font-bold text-[var(--rm-ink)]">
                      {t('complexDirection.schemaTitle')}
                    </h3>
                  </div>
                  <div className="overflow-x-auto">
                    <table className="w-full text-sm">
                      <thead className="bg-[var(--rm-surface-soft)] text-xs uppercase text-[var(--rm-ink-muted)]">
                        <tr>
                          <th className="px-4 py-3 text-left">{t('complexDirection.colOperation')}</th>
                          <th className="px-4 py-3 text-left">{t('complexDirection.colRestoEntity')}</th>
                          <th className="px-4 py-3 text-left">{t('complexDirection.colHotelEntity')}</th>
                          <th className="px-4 py-3 text-left">{t('complexDirection.colConsolidatedImpact')}</th>
                        </tr>
                      </thead>
                      <tbody className="divide-y divide-[var(--rm-border)] text-xs">
                        {(['r1', 'r2', 'r3', 'r4', 'r5'] as const).map((rk) => {
                          const isMutedResto = rk === 'r2' || rk === 'r5';
                          const isNeutralImpact = rk === 'r3' || rk === 'r4';
                          return (
                            <tr key={rk}>
                              <td className="px-4 py-3 font-semibold text-[var(--rm-ink)]">
                                {t(`complexDirection.schemaRows.${rk}.op`)}
                              </td>
                              <td
                                className={`px-4 py-3 ${
                                  isMutedResto
                                    ? 'text-[var(--rm-ink-muted)]'
                                    : 'text-[var(--rm-ink)]'
                                }`}
                              >
                                {t(`complexDirection.schemaRows.${rk}.resto`)}
                              </td>
                              <td className="px-4 py-3 text-[var(--rm-ink)]">
                                {t(`complexDirection.schemaRows.${rk}.hotel`)}
                              </td>
                              <td
                                className={`px-4 py-3 ${
                                  isNeutralImpact
                                    ? 'text-emerald-600 dark:text-emerald-400 font-semibold'
                                    : 'text-[var(--rm-ink-muted)]'
                                }`}
                              >
                                {t(`complexDirection.schemaRows.${rk}.impact`)}
                              </td>
                            </tr>
                          );
                        })}
                      </tbody>
                    </table>
                  </div>
                </div>
              </div>
            )}
          </>
        ) : null}
      </div>
    </RestaurantLayout>
  );
}
