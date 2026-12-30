import { useCallback, useEffect, useMemo, useState } from 'react';
import { Link } from 'react-router-dom';
import { useTranslation } from 'react-i18next';
import {
  AlertTriangle,
  ArrowRight,
  ArrowUpRight,
  BarChart3,
  CheckCircle2,
  Clock,
  CreditCard,
  LifeBuoy,
  MapPin,
  Receipt,
  RefreshCw,
  Search,
  ShieldAlert,
  Store,
  TrendingUp,
  X,
} from 'lucide-react';
import { SuperAdminLayout } from '../SuperAdminLayout';
import { SaasCommercialPanel } from './SaasCommercialPanel';
import { apiFetch } from '../../services/api';
import { formatDateFr, formatFcfa, formatTimeFr } from '../../utils/format';

interface RecentRestaurantRow {
  id: string;
  name: string;
  city: string;
  status: string;
  createdAt: string;
  planName: string;
}

interface SuperAdminDashboardData {
  kpis: {
    totalRestaurants: number;
    activeRestaurants: number;
    trialRestaurants: number;
    suspendedRestaurants: number;
    activeSubscriptions: number;
    mrrXof?: number;
    trialExpiringSoonCount?: number;
    conversionRatePct?: number;
    platformRevenueXof: number;
    pendingPaymentsXof: number;
    openTicketsCount: number;
    activeUsersCount: number;
    leadsCount: number;
  };
  recentRestaurants: RecentRestaurantRow[];
  recentAudit: Array<{
    id: string;
    actorEmail: string;
    actorRole: string;
    action: string;
    details: string;
    createdAt: string;
  }>;
  monthlyPlatformSeries: Array<{
    month: string;
    revenue_xof: number;
    revenueXof?: number;
    invoices: number;
  }>;
}

type RestaurantFilter = 'ALL' | 'ACTIVE' | 'TRIAL' | 'SUSPENDED';

function getTenantStatusLabel(status: string, isEn: boolean): string {
  const s = String(status || '').toUpperCase();
  if (s === 'ACTIVE') return isEn ? 'Active' : 'Actif';
  if (s === 'TRIAL') return isEn ? 'Trial' : 'Essai';
  if (s === 'SUSPENDED') return isEn ? 'Suspended' : 'Suspendu';
  if (s === 'PENDING' || s === 'PENDING_ACTIVATION') {
    return isEn ? 'Pending' : 'En attente';
  }
  return status;
}

function getTenantStatusClass(status: string): string {
  const s = String(status || '').toUpperCase();
  if (s === 'ACTIVE') return 'text-[#2E8A73] dark:text-[#56C0A6]';
  if (s === 'SUSPENDED') return 'text-[#C24B4B]';
  if (s === 'TRIAL') return 'text-[#1F6F5C] dark:text-[#56C0A6]';
  return 'text-[var(--rm-ink-muted)]';
}

export function SuperAdminDashboardPage() {
  const { t, i18n } = useTranslation();
  const isEn = i18n.language?.startsWith('en');
  const [data, setData] = useState<SuperAdminDashboardData | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [loading, setLoading] = useState(true);
  const [chartMode, setChartMode] = useState<'BAR' | 'LINE'>('BAR');
  const [hoveredMonth, setHoveredMonth] = useState<string | null>(null);
  const [searchQuery, setSearchQuery] = useState('');
  const [statusFilter, setStatusFilter] = useState<RestaurantFilter>('ALL');
  const [selectedTenant, setSelectedTenant] = useState<RecentRestaurantRow | null>(null);

  const load = useCallback(() => {
    setError(null);
    apiFetch<SuperAdminDashboardData>('/api/superadmin/dashboard')
      .then((res) => {
        setData(res);
        setLoading(false);
      })
      .catch((err) => {
        setError(
          err instanceof Error
            ? err.message
            : 'Impossible de charger les indicateurs plateforme.',
        );
        setLoading(false);
      });
  }, []);

  useEffect(() => {
    load();
  }, [load]);

  useEffect(() => {
    if (!selectedTenant) return;
    const onKeyDown = (e: KeyboardEvent) => {
      if (e.key === 'Escape') setSelectedTenant(null);
    };
    window.addEventListener('keydown', onKeyDown);
    return () => window.removeEventListener('keydown', onKeyDown);
  }, [selectedTenant]);

  const series = useMemo(() => {
    const raw = (data?.monthlyPlatformSeries || []).slice(-6);
    return raw.map((m, idx) => {
      const amount = Number(m.revenueXof ?? m.revenue_xof ?? 0);
      const prevAmount =
        idx > 0 ? Number(raw[idx - 1].revenueXof ?? raw[idx - 1].revenue_xof ?? 0) : null;
      const momPct =
        prevAmount && prevAmount > 0
          ? Math.round(((amount - prevAmount) / prevAmount) * 100)
          : null;
      return {
        month: m.month,
        amount,
        invoices: m.invoices,
        momPct,
      };
    });
  }, [data]);

  const maxMonthlyRev = useMemo(() => {
    if (series.length === 0) return 1;
    return Math.max(1, ...series.map((s) => s.amount));
  }, [series]);

  const filteredRestaurants = useMemo(() => {
    const list = data?.recentRestaurants || [];
    const q = searchQuery.trim().toLowerCase();
    return list.filter((r) => {
      if (statusFilter !== 'ALL' && r.status.toUpperCase() !== statusFilter) {
        return false;
      }
      if (!q) return true;
      return (
        r.name.toLowerCase().includes(q) ||
        r.city.toLowerCase().includes(q) ||
        (r.planName || '').toLowerCase().includes(q)
      );
    });
  }, [data?.recentRestaurants, searchQuery, statusFilter]);

  const mrr = Number(data?.kpis.mrrXof || 0);
  const arr = mrr * 12;
  const activeSubs = Number(data?.kpis.activeSubscriptions || 0);
  const arpu = activeSubs > 0 ? Math.round(mrr / activeSubs) : 0;

  const activePoint = useMemo(() => {
    if (!hoveredMonth) return series[series.length - 1] || null;
    return series.find((s) => s.month === hoveredMonth) || series[series.length - 1] || null;
  }, [hoveredMonth, series]);

  const lineGeometry = useMemo(() => {
    if (series.length === 0) return { points: '', area: '', dots: [] as Array<{ x: number; y: number; month: string; amount: number }> };
    const width = 600;
    const height = 130;
    const padX = 24;
    const padY = 16;
    const stepX = series.length > 1 ? (width - padX * 2) / (series.length - 1) : 0;
    const dots = series.map((s, idx) => {
      const x = series.length > 1 ? padX + idx * stepX : width / 2;
      const y = height - padY - (s.amount / maxMonthlyRev) * (height - padY * 2);
      return { x, y, month: s.month, amount: s.amount };
    });
    const points = dots.map((d) => `${d.x},${d.y}`).join(' ');
    const area =
      dots.length > 1
        ? `M ${dots[0].x},${height - padY} L ${dots.map((d) => `${d.x},${d.y}`).join(' L ')} L ${dots[dots.length - 1].x},${height - padY} Z`
        : '';
    return { points, area, dots };
  }, [maxMonthlyRev, series]);

  const priorityQueue = useMemo(() => {
    if (!data) return [];
    const items: Array<{
      id: string;
      label: string;
      value: string;
      to: string;
      tone: 'warn' | 'alert' | 'info';
    }> = [];
    if (data.kpis.pendingPaymentsXof > 0) {
      items.push({
        id: 'billing',
        label: isEn ? 'Payments awaiting validation' : 'Paiements à valider',
        value: formatFcfa(data.kpis.pendingPaymentsXof),
        to: '/superadmin/billing',
        tone: 'warn',
      });
    }
    if ((data.kpis.trialExpiringSoonCount ?? 0) > 0) {
      items.push({
        id: 'trials',
        label: isEn ? 'Trials expiring < 7 days' : 'Essais expirant sous 7 j',
        value: String(data.kpis.trialExpiringSoonCount),
        to: '/superadmin/restaurants',
        tone: 'warn',
      });
    }
    if (data.kpis.openTicketsCount > 0) {
      items.push({
        id: 'support',
        label: isEn ? 'Open support tickets' : 'Tickets support ouverts',
        value: String(data.kpis.openTicketsCount),
        to: '/superadmin/support',
        tone: 'alert',
      });
    }
    if (data.kpis.leadsCount > 0) {
      items.push({
        id: 'leads',
        label: isEn ? 'New website leads' : 'Prospects site web',
        value: String(data.kpis.leadsCount),
        to: '/superadmin/support',
        tone: 'info',
      });
    }
    return items;
  }, [data, isEn]);

  return (
    <SuperAdminLayout title={t('superadmin.dashboardTitle')} onRealtimeEvent={load}>
      {loading && !data ? (
        <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-5 gap-4">
          {[1, 2, 3, 4, 5].map((n) => (
            <div
              key={n}
              className="h-28 rounded-xl bg-[var(--rm-surface)] border border-[var(--rm-border)] animate-pulse"
            />
          ))}
        </div>
      ) : error && !data ? (
        <div className="bg-[var(--rm-surface)] rounded-xl border border-[var(--rm-border)] p-8 text-center space-y-3">
          <AlertTriangle className="w-8 h-8 text-[#C24B4B] mx-auto" />
          <p className="text-sm font-semibold text-[var(--rm-ink)]">{error}</p>
          <button
            type="button"
            onClick={() => {
              setLoading(true);
              load();
            }}
            className="inline-flex items-center gap-1.5 px-4 py-2 rounded-lg bg-[#1F6F5C] hover:bg-[#185849] text-white text-xs font-semibold cursor-pointer whitespace-nowrap"
          >
            <RefreshCw className="w-3.5 h-3.5" />
            <span>{isEn ? 'Retry' : 'Réessayer'}</span>
          </button>
        </div>
      ) : data ? (
        <div className="space-y-6">
          {/* Priority Triage Strip */}
          {priorityQueue.length > 0 && (
            <section
              data-testid="superadmin-priority-queue"
              className="bg-[var(--rm-surface)] rounded-xl border border-[var(--rm-border)] p-4 sm:p-5 space-y-3"
            >
              <div className="flex items-center justify-between gap-2">
                <div className="flex items-center gap-2 text-xs font-bold text-[var(--rm-ink)]">
                  <Clock className="w-4 h-4 text-[#1F6F5C] dark:text-[#56C0A6] shrink-0" />
                  <span>{isEn ? 'Needs attention now' : 'À traiter maintenant'}</span>
                </div>
                <span className="text-xs text-[var(--rm-ink-muted)] tabular-nums">
                  {priorityQueue.length}{' '}
                  {isEn ? 'priority item(s)' : 'point(s) prioritaire(s)'}
                </span>
              </div>
              <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-3">
                {priorityQueue.map((item) => (
                  <Link
                    key={item.id}
                    to={item.to}
                    className="group flex items-center justify-between gap-3 rounded-lg border border-[var(--rm-border)] bg-[var(--rm-surface-muted)] hover:border-[#1F6F5C] px-3.5 py-2.5 transition-colors"
                  >
                    <div className="min-w-0">
                      <p className="text-xs text-[var(--rm-ink-muted)] truncate">
                        {item.label}
                      </p>
                      <p
                        className={`text-sm font-extrabold tabular-nums mt-0.5 ${
                          item.tone === 'alert'
                            ? 'text-[#C24B4B]'
                            : item.tone === 'warn'
                              ? 'text-[#D97706] dark:text-[#FBBF24]'
                              : 'text-[#2E8A73] dark:text-[#56C0A6]'
                        }`}
                      >
                        {item.value}
                      </p>
                    </div>
                    <ArrowRight className="w-4 h-4 text-[var(--rm-ink-muted)] group-hover:text-[#1F6F5C] shrink-0 transition-colors" />
                  </Link>
                ))}
              </div>
            </section>
          )}

          {/* Primary Platform KPI Row */}
          <div className="grid grid-cols-1 sm:grid-cols-2 xl:grid-cols-5 gap-4">
            <div className="bg-[var(--rm-surface)] rounded-xl border border-[var(--rm-border)] p-5">
              <div className="flex justify-between text-xs text-[var(--rm-ink-muted)]">
                <span>{t('superadmin.registeredRestaurants')}</span>
                <Store className="w-4 h-4 text-[var(--rm-ink)]" />
              </div>
              <p className="mt-2 text-2xl font-extrabold text-[var(--rm-ink)] tabular-nums">
                {data.kpis.totalRestaurants}
              </p>
              <p className="mt-1 text-xs text-[var(--rm-ink-muted)] tabular-nums">
                {t('superadmin.restaurantStats', {
                  active: data.kpis.activeRestaurants,
                  trial: data.kpis.trialRestaurants,
                  suspended: data.kpis.suspendedRestaurants,
                })}
              </p>
            </div>

            <div className="bg-[var(--rm-surface)] rounded-xl border border-[var(--rm-border)] p-5">
              <div className="flex justify-between text-xs text-[var(--rm-ink-muted)]">
                <span>{isEn ? 'Estimated SaaS MRR' : 'MRR SaaS estimé'}</span>
                <TrendingUp className="w-4 h-4 text-[#2E8A73] dark:text-[#56C0A6]" />
              </div>
              <p className="mt-2 text-2xl font-extrabold text-[var(--rm-ink)] tabular-nums">
                {formatFcfa(mrr)}
              </p>
              <p className="mt-1 text-xs text-[var(--rm-ink-muted)] tabular-nums">
                ARR : {formatFcfa(arr)} · ARPU : {formatFcfa(arpu)}
              </p>
            </div>

            <div className="bg-[var(--rm-surface)] rounded-xl border border-[var(--rm-border)] p-5">
              <div className="flex justify-between text-xs text-[var(--rm-ink-muted)]">
                <span>{t('superadmin.platformRevenue')}</span>
                <CreditCard className="w-4 h-4 text-[#2E8A73] dark:text-[#56C0A6]" />
              </div>
              <p className="mt-2 text-2xl font-extrabold text-[var(--rm-ink)] tabular-nums">
                {formatFcfa(data.kpis.platformRevenueXof)}
              </p>
              <p className="mt-1 text-xs text-[#2E8A73] dark:text-[#56C0A6] tabular-nums">
                {isEn ? 'Conversion' : 'Conversion'} : {data.kpis.conversionRatePct ?? 0}%
              </p>
            </div>

            <div className="bg-[var(--rm-surface)] rounded-xl border border-[var(--rm-border)] p-5">
              <div className="flex justify-between text-xs text-[var(--rm-ink-muted)]">
                <span>{t('superadmin.pendingPayments')}</span>
                <ShieldAlert className="w-4 h-4 text-[#B8862B]" />
              </div>
              <p className="mt-2 text-2xl font-extrabold text-[#B8862B] tabular-nums">
                {formatFcfa(data.kpis.pendingPaymentsXof)}
              </p>
              <Link
                to="/superadmin/billing"
                className="mt-1 inline-flex items-center gap-1 text-xs font-semibold text-[var(--rm-ink)] hover:text-[#1F6F5C]"
              >
                <span>{t('superadmin.viewBilling')}</span>
                <ArrowUpRight className="w-3 h-3" />
              </Link>
            </div>

            <div className="bg-[var(--rm-surface)] rounded-xl border border-[var(--rm-border)] p-5">
              <div className="flex justify-between text-xs text-[var(--rm-ink-muted)]">
                <span>{t('superadmin.ticketsAndLeads')}</span>
                <LifeBuoy className="w-4 h-4 text-[#1F6F5C] dark:text-[#56C0A6]" />
              </div>
              <p className="mt-2 text-2xl font-extrabold text-[#1F6F5C] dark:text-[#56C0A6] tabular-nums">
                {t('superadmin.openTicketsCount', {
                  count: data.kpis.openTicketsCount,
                })}
              </p>
              <p className="mt-1 text-xs text-[var(--rm-ink-muted)] tabular-nums">
                {t('superadmin.websiteLeadsCount', { count: data.kpis.leadsCount })} ·{' '}
                {data.kpis.activeUsersCount} {isEn ? 'users' : 'utilisateurs'}
              </p>
            </div>
          </div>

          {/* Monthly SaaS Revenue Series Visualization */}
          <div className="bg-[var(--rm-surface)] rounded-xl border border-[var(--rm-border)] p-6 space-y-4">
            <div className="flex flex-wrap items-center justify-between gap-3">
              <div className="flex items-center gap-2">
                <BarChart3 className="w-4 h-4 text-[#1F6F5C] dark:text-[#56C0A6]" />
                <h2 className="text-base font-bold text-[var(--rm-ink)]">
                  {isEn
                    ? 'Monthly SaaS revenue evolution'
                    : 'Évolution mensuelle des revenus SaaS'}
                </h2>
              </div>
              <div className="flex flex-wrap items-center gap-3 text-xs">
                <div className="inline-flex p-0.5 rounded-lg bg-[var(--rm-surface-muted)] border border-[var(--rm-border)]">
                  <button
                    type="button"
                    onClick={() => setChartMode('BAR')}
                    className={`px-2.5 py-1 rounded-md font-semibold cursor-pointer whitespace-nowrap transition-colors ${
                      chartMode === 'BAR'
                        ? 'bg-[#1D2623] dark:bg-[#1F6F5C] text-white'
                        : 'text-[var(--rm-ink-muted)] hover:text-[var(--rm-ink)]'
                    }`}
                  >
                    {isEn ? 'Bars' : 'Barres'}
                  </button>
                  <button
                    type="button"
                    onClick={() => setChartMode('LINE')}
                    className={`px-2.5 py-1 rounded-md font-semibold cursor-pointer whitespace-nowrap transition-colors ${
                      chartMode === 'LINE'
                        ? 'bg-[#1D2623] dark:bg-[#1F6F5C] text-white'
                        : 'text-[var(--rm-ink-muted)] hover:text-[var(--rm-ink)]'
                    }`}
                  >
                    {isEn ? 'Curve' : 'Courbe'}
                  </button>
                </div>
                <span className="text-[var(--rm-ink-muted)] tabular-nums">
                  {t('superadmin.activeSubsCount', {
                    count: data.kpis.activeSubscriptions,
                  })}
                </span>
                <Link
                  to="/superadmin/subscriptions"
                  className="font-semibold text-[#1F6F5C] dark:text-[#56C0A6] hover:underline whitespace-nowrap"
                >
                  {isEn ? 'Manage plans' : 'Gérer plans & abonnements'}
                </Link>
              </div>
            </div>

            {series.length === 0 ? (
              <div className="py-8 text-center text-xs text-[var(--rm-ink-muted)] border border-dashed border-[var(--rm-border)] rounded-lg">
                {isEn
                  ? 'No SaaS invoice collected yet. Monthly revenue will appear after the first validation.'
                  : 'Aucune facture SaaS encaissée pour le moment. Les encaissements mensuels apparaîtront ici dès la première validation.'}
              </div>
            ) : (
              <div className="space-y-4">
                {activePoint && (
                  <div className="flex flex-wrap items-center justify-between gap-2 px-3.5 py-2 rounded-lg bg-[var(--rm-surface-muted)] text-xs tabular-nums">
                    <span className="font-semibold text-[var(--rm-ink)]">
                      {activePoint.month} · {formatFcfa(activePoint.amount)}
                    </span>
                    <span className="text-[var(--rm-ink-muted)]">
                      {activePoint.invoices} {isEn ? 'invoice(s)' : 'facture(s)'}
                      {activePoint.momPct !== null && (
                        <>
                          {' '}·{' '}
                          <span
                            className={`font-bold ${
                              activePoint.momPct >= 0
                                ? 'text-[#2E8A73] dark:text-[#56C0A6]'
                                : 'text-[#C24B4B]'
                            }`}
                          >
                            {activePoint.momPct >= 0 ? '+' : ''}
                            {activePoint.momPct}% M-1
                          </span>
                        </>
                      )}
                    </span>
                  </div>
                )}

                {chartMode === 'BAR' ? (
                  <div className="grid grid-cols-2 sm:grid-cols-4 md:grid-cols-6 gap-3 items-end pt-1">
                    {series.map((m) => {
                      const pct = Math.max(8, Math.round((m.amount / maxMonthlyRev) * 100));
                      const isHovered = activePoint?.month === m.month;
                      return (
                        <button
                          key={m.month}
                          type="button"
                          aria-pressed={isHovered}
                          onClick={() => setHoveredMonth(m.month)}
                          onMouseEnter={() => setHoveredMonth(m.month)}
                          onFocus={() => setHoveredMonth(m.month)}
                          className="space-y-1.5 text-left cursor-pointer"
                        >
                          <div className="h-32 flex items-end bg-[var(--rm-surface-muted)] rounded-lg p-1.5">
                            <div
                              className={`w-full rounded-md transition-colors ${
                                isHovered ? 'bg-[#185849]' : 'bg-[#1F6F5C]/80'
                              }`}
                              style={{ height: `${pct}%` }}
                            />
                          </div>
                          <div className="text-xs">
                            <p className="font-bold text-[var(--rm-ink)] tabular-nums truncate">
                              {formatFcfa(m.amount)}
                            </p>
                            <p className="text-[11px] text-[var(--rm-ink-muted)] tabular-nums">
                              {m.month} · {m.invoices} fact.
                            </p>
                          </div>
                        </button>
                      );
                    })}
                  </div>
                ) : (
                  <div className="w-full overflow-x-auto">
                    <svg
                      viewBox="0 0 600 155"
                      className="w-full h-44"
                      role="img"
                      aria-label={isEn ? 'Monthly SaaS revenue curve' : 'Courbe des revenus SaaS mensuels'}
                    >
                      {lineGeometry.area && (
                        <path
                          d={lineGeometry.area}
                          fill="#1F6F5C"
                          fillOpacity="0.14"
                        />
                      )}
                      <polyline
                        fill="none"
                        stroke="#1F6F5C"
                        strokeWidth="2.5"
                        strokeLinecap="round"
                        strokeLinejoin="round"
                        points={lineGeometry.points}
                      />
                      {lineGeometry.dots.map((d) => {
                        const isActive = activePoint?.month === d.month;
                        return (
                          <g
                            key={d.month}
                            className="cursor-pointer"
                            onMouseEnter={() => setHoveredMonth(d.month)}
                          >
                            <circle
                              cx={d.x}
                              cy={d.y}
                              r={isActive ? 6 : 4}
                              fill={isActive ? '#1D2623' : '#1F6F5C'}
                              stroke="#FFFFFF"
                              strokeWidth="2"
                            />
                            <text
                              x={d.x}
                              y={146}
                              textAnchor="middle"
                              className="fill-slate-500 text-[10px] font-mono"
                            >
                              {d.month}
                            </text>
                          </g>
                        );
                      })}
                    </svg>
                  </div>
                )}
              </div>
            )}
          </div>

          {/* Restaurants & Audit Blocks */}
          <div className="grid grid-cols-1 lg:grid-cols-12 gap-6">
            <div className="lg:col-span-7 bg-[var(--rm-surface)] rounded-xl border border-[var(--rm-border)] overflow-hidden">
              <div className="px-5 py-4 border-b border-[var(--rm-border)] flex flex-wrap items-center justify-between gap-3">
                <h2 className="text-base font-bold text-[var(--rm-ink)]">
                  {t('superadmin.recentRestaurants')}
                </h2>
                <Link
                  to="/superadmin/restaurants"
                  className="text-xs font-semibold text-[#1F6F5C] dark:text-[#56C0A6] hover:underline whitespace-nowrap"
                >
                  {t('superadmin.manageAll')}
                </Link>
              </div>

              {/* Search & Status Filter */}
              <div className="px-5 py-3 border-b border-[var(--rm-border-subtle)] bg-[var(--rm-surface-muted)]/50 flex flex-wrap items-center justify-between gap-2.5">
                <div className="relative flex-1 min-w-[180px]">
                  <Search className="w-3.5 h-3.5 text-[var(--rm-ink-muted)] absolute left-3 top-1/2 -translate-y-1/2" />
                  <input
                    type="text"
                    value={searchQuery}
                    onChange={(e) => setSearchQuery(e.target.value)}
                    placeholder={
                      isEn ? 'Filter by name, city or plan…' : 'Filtrer par nom, ville ou plan…'
                    }
                    className="w-full pl-8 pr-3 py-1.5 rounded-lg border border-[var(--rm-border)] bg-[var(--rm-surface)] text-xs text-[var(--rm-ink)] placeholder:text-[var(--rm-ink-muted)] outline-none focus:border-[#1F6F5C]"
                  />
                </div>
                <div className="inline-flex p-0.5 rounded-lg bg-[var(--rm-surface)] border border-[var(--rm-border)] text-[11px]">
                  {(
                    [
                      { id: 'ALL', label: isEn ? 'All' : 'Tous' },
                      { id: 'ACTIVE', label: isEn ? 'Active' : 'Actifs' },
                      { id: 'TRIAL', label: isEn ? 'Trial' : 'Essai' },
                      { id: 'SUSPENDED', label: isEn ? 'Suspended' : 'Suspendus' },
                    ] as const
                  ).map((opt) => (
                    <button
                      key={opt.id}
                      type="button"
                      onClick={() => setStatusFilter(opt.id)}
                      className={`px-2.5 py-1 rounded-md font-semibold cursor-pointer whitespace-nowrap transition-colors ${
                        statusFilter === opt.id
                          ? 'bg-[#1D2623] dark:bg-[#1F6F5C] text-white'
                          : 'text-[var(--rm-ink-muted)] hover:text-[var(--rm-ink)]'
                      }`}
                    >
                      {opt.label}
                    </button>
                  ))}
                </div>
              </div>

              <div className="overflow-x-auto">
                <table className="w-full text-left text-sm">
                  <thead className="bg-[var(--rm-surface-muted)] text-xs text-[var(--rm-ink-muted)]">
                    <tr>
                      <th className="px-5 py-3 font-semibold">{t('superadmin.venueCol')}</th>
                      <th className="px-5 py-3 font-semibold">{t('superadmin.cityCol')}</th>
                      <th className="px-5 py-3 font-semibold">{t('superadmin.planCol')}</th>
                      <th className="px-5 py-3 font-semibold">{t('superadmin.statusCol')}</th>
                      <th className="px-5 py-3 font-semibold text-right">
                        {t('superadmin.createdAtCol')}
                      </th>
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-[var(--rm-border-subtle)]">
                    {filteredRestaurants.length === 0 ? (
                      <tr>
                        <td
                          colSpan={5}
                          className="px-5 py-8 text-center text-xs text-[var(--rm-ink-muted)]"
                        >
                          {isEn
                            ? 'No establishment matches the current filter.'
                            : 'Aucun établissement ne correspond au filtre actuel.'}
                        </td>
                      </tr>
                    ) : (
                      filteredRestaurants.map((r) => (
                        <tr
                          key={r.id}
                          onClick={() => setSelectedTenant(r)}
                          className="hover:bg-[var(--rm-surface-hover)] transition-colors cursor-pointer"
                        >
                          <td className="px-5 py-3 font-semibold text-[var(--rm-ink)]">
                            {r.name}
                          </td>
                          <td className="px-5 py-3 text-xs text-[var(--rm-ink-muted)]">
                            {r.city}
                          </td>
                          <td className="px-5 py-3 text-xs font-medium text-[var(--rm-ink)]">
                            {r.planName || '—'}
                          </td>
                          <td className="px-5 py-3 text-xs font-semibold">
                            <span className={getTenantStatusClass(r.status)}>
                              {getTenantStatusLabel(r.status, isEn)}
                            </span>
                          </td>
                          <td className="px-5 py-3 text-right text-xs text-[var(--rm-ink-muted)] tabular-nums">
                            {formatDateFr(r.createdAt)}
                          </td>
                        </tr>
                      ))
                    )}
                  </tbody>
                </table>
              </div>
            </div>

            <div className="lg:col-span-5 bg-[var(--rm-surface)] rounded-xl border border-[var(--rm-border)] p-6 space-y-5">
              <div className="flex items-center justify-between">
                <h2 className="text-base font-bold text-[var(--rm-ink)]">
                  {t('superadmin.auditActivityTitle')}
                </h2>
                <Link
                  to="/superadmin/audit"
                  className="text-xs font-semibold text-[#1F6F5C] dark:text-[#56C0A6] hover:underline whitespace-nowrap"
                >
                  {t('superadmin.fullLog')}
                </Link>
              </div>
              <div className="space-y-3">
                {data.recentAudit.map((a) => (
                  <div
                    key={a.id}
                    className="py-2 border-b border-[var(--rm-border-subtle)] last:border-0 text-xs"
                  >
                    <div className="flex justify-between gap-2">
                      <span className="font-mono font-semibold text-[var(--rm-ink)]">
                        {a.action}
                      </span>
                      <span className="text-[var(--rm-ink-muted)] tabular-nums">
                        {formatTimeFr(a.createdAt)}
                      </span>
                    </div>
                    <p className="text-[var(--rm-ink-muted)] mt-0.5 truncate">
                      {a.actorEmail} {a.details ? `· ${a.details}` : ''}
                    </p>
                  </div>
                ))}
              </div>

              <div className="p-4 rounded-xl bg-[var(--rm-surface-muted)] border border-[var(--rm-border)] space-y-1.5 text-xs">
                <div className="flex items-center gap-2 font-semibold text-[var(--rm-ink)]">
                  <CheckCircle2 className="w-4 h-4 text-[#2E8A73] dark:text-[#56C0A6]" />
                  <span>{t('superadmin.platformHealth')}</span>
                </div>
                <p className="text-[var(--rm-ink-muted)]">
                  {t('superadmin.platformHealthDesc')}
                </p>
              </div>
            </div>
          </div>

          {/* Tenant 360° Quick-View Slide-Over Drawer */}
          {selectedTenant && (
            <div
              role="dialog"
              aria-modal="true"
              aria-label={selectedTenant.name}
              data-testid="tenant-quick-view-drawer"
              className="fixed inset-0 z-50 flex justify-end no-print"
            >
              <div
                className="fixed inset-0 bg-[#0F1413]/55 backdrop-blur-xs"
                onClick={() => setSelectedTenant(null)}
              />
              <aside className="relative z-10 w-full max-w-md h-full bg-[var(--rm-surface)] border-l border-[var(--rm-border)] shadow-2xl p-6 flex flex-col justify-between gap-6 overflow-y-auto">
                <div className="space-y-6">
                  <div className="flex items-start justify-between gap-3 pb-4 border-b border-[var(--rm-border)]">
                    <div className="min-w-0">
                      <p className="text-xs font-semibold text-[#1F6F5C] dark:text-[#56C0A6]">
                        {isEn ? 'Tenant overview' : 'Fiche établissement'}
                      </p>
                      <h3 className="text-xl font-extrabold text-[var(--rm-ink)] mt-1 truncate">
                        {selectedTenant.name}
                      </h3>
                      <p className="text-xs text-[var(--rm-ink-muted)] mt-1 flex items-center gap-1.5">
                        <MapPin className="w-3.5 h-3.5 shrink-0" />
                        <span>{selectedTenant.city}</span>
                        <span aria-hidden="true">·</span>
                        <span className={getTenantStatusClass(selectedTenant.status)}>
                          {getTenantStatusLabel(selectedTenant.status, isEn)}
                        </span>
                      </p>
                    </div>
                    <button
                      type="button"
                      onClick={() => setSelectedTenant(null)}
                      aria-label={isEn ? 'Close' : 'Fermer'}
                      className="p-2 rounded-lg text-[var(--rm-ink-muted)] hover:text-[var(--rm-ink)] hover:bg-[var(--rm-surface-hover)] cursor-pointer"
                    >
                      <X className="w-4 h-4" />
                    </button>
                  </div>

                  <dl className="divide-y divide-[var(--rm-border-subtle)] text-xs">
                    <div className="py-3 flex justify-between gap-4">
                      <dt className="text-[var(--rm-ink-muted)]">
                        {isEn ? 'Identifier' : 'Identifiant'}
                      </dt>
                      <dd className="font-mono font-semibold text-[var(--rm-ink)]">
                        {selectedTenant.id}
                      </dd>
                    </div>
                    <div className="py-3 flex justify-between gap-4">
                      <dt className="text-[var(--rm-ink-muted)]">
                        {isEn ? 'Active plan' : 'Plan actif'}
                      </dt>
                      <dd className="font-semibold text-[var(--rm-ink)]">
                        {selectedTenant.planName || '—'}
                      </dd>
                    </div>
                    <div className="py-3 flex justify-between gap-4">
                      <dt className="text-[var(--rm-ink-muted)]">
                        {isEn ? 'Status' : 'Statut'}
                      </dt>
                      <dd className={`font-semibold ${getTenantStatusClass(selectedTenant.status)}`}>
                        {getTenantStatusLabel(selectedTenant.status, isEn)}
                      </dd>
                    </div>
                    <div className="py-3 flex justify-between gap-4">
                      <dt className="text-[var(--rm-ink-muted)]">
                        {isEn ? 'Registered on' : 'Inscrit le'}
                      </dt>
                      <dd className="font-semibold text-[var(--rm-ink)] tabular-nums">
                        {formatDateFr(selectedTenant.createdAt)}
                      </dd>
                    </div>
                  </dl>

                  <div className="space-y-2">
                    <p className="text-xs font-semibold text-[var(--rm-ink-muted)]">
                      {isEn ? 'Quick management links' : 'Actions de gestion'}
                    </p>
                    <div className="grid grid-cols-1 gap-2">
                      <Link
                        to="/superadmin/restaurants"
                        onClick={() => setSelectedTenant(null)}
                        className="flex items-center justify-between px-4 py-2.5 rounded-lg bg-[#1F6F5C] hover:bg-[#185849] text-white text-xs font-semibold transition-colors"
                      >
                        <span className="flex items-center gap-2">
                          <Store className="w-4 h-4" />
                          {isEn ? 'Manage establishment' : 'Gérer l’établissement'}
                        </span>
                        <ArrowRight className="w-4 h-4" />
                      </Link>
                      <Link
                        to="/superadmin/billing"
                        onClick={() => setSelectedTenant(null)}
                        className="flex items-center justify-between px-4 py-2.5 rounded-lg border border-[var(--rm-border)] bg-[var(--rm-surface-muted)] hover:border-[#1F6F5C] text-[var(--rm-ink)] text-xs font-semibold transition-colors"
                      >
                        <span className="flex items-center gap-2">
                          <Receipt className="w-4 h-4 text-[#2E8A73] dark:text-[#56C0A6]" />
                          {isEn ? 'Billing & invoices' : 'Facturation & paiements'}
                        </span>
                        <ArrowRight className="w-4 h-4 text-[var(--rm-ink-muted)]" />
                      </Link>
                      <Link
                        to="/superadmin/support"
                        onClick={() => setSelectedTenant(null)}
                        className="flex items-center justify-between px-4 py-2.5 rounded-lg border border-[var(--rm-border)] bg-[var(--rm-surface-muted)] hover:border-[#1F6F5C] text-[var(--rm-ink)] text-xs font-semibold transition-colors"
                      >
                        <span className="flex items-center gap-2">
                          <LifeBuoy className="w-4 h-4 text-[#1F6F5C] dark:text-[#56C0A6]" />
                          {isEn ? 'Support tickets' : 'Tickets support'}
                        </span>
                        <ArrowRight className="w-4 h-4 text-[var(--rm-ink-muted)]" />
                      </Link>
                    </div>
                  </div>
                </div>
              </aside>
            </div>
          )}
          <SaasCommercialPanel />
        </div>
      ) : null}
    </SuperAdminLayout>
  );
}
