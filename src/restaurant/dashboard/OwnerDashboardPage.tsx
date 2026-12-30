import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { Link } from 'react-router-dom';
import {
  AlertTriangle,
  ArrowRight,
  Building2,
  Calendar,
  CheckCircle2,
  Circle,
  ClipboardList,
  MessageSquareWarning,
  SlidersHorizontal,
  X,
} from 'lucide-react';
import { useTranslation } from 'react-i18next';
import { RestaurantLayout } from '../RestaurantLayout';
import { useAuth } from '../../app/providers/AuthProvider';
import { apiFetch } from '../../services/api';
import { DashboardSkeleton } from '../../components/LoadingSkeletons';
import { LoadErrorBanner } from '../../components/LoadErrorBanner';
import { RoleWorkspaceBanner } from '../../components/ui/RoleWorkspaceBanner';
import { GroupConsolidatedPanel } from '../../components/ui/GroupConsolidatedPanel';
import { ActivityTimeline } from '../../components/ui/ActivityTimeline';
import { IosOwnerHub } from './IosOwnerHub';
import { ComplexLivePulseWidget } from '../hotel/ComplexLivePulseWidget';
import {
  ActiveOrdersWidget,
  DailyRevenueWidget,
  ServiceReviewsWidget,
  StockAlertsWidget,
} from './widgets/SummaryWidgets';
import { QuickActions } from './widgets/QuickActions';
import {
  FinancialSummaryWidget,
  KpiOverviewWidget,
  RealtimeFinanceWidget,
  RecentOrdersWidget,
  SalesChartWidget,
  StaffActivityWidget,
  TopItemsWidget,
} from './widgets/AnalyticsWidgets';
import { WidgetFrame } from './widgets/WidgetFrame';
import { WidgetCustomizerPanel } from './widgets/WidgetCustomizerPanel';
import {
  DASHBOARD_TAB_WIDGETS,
  WIDGET_DEFINITION_MAP,
  getDefaultWidgetPreferences,
  getPresetWidgetPreferences,
  getWidgetStorageKey,
  loadWidgetPreferences,
  moveWidgetOrder,
  reorderWidgetOrder,
  saveWidgetPreferences,
  toggleWidgetVisibility,
  type DashboardPresetId,
  type DashboardTabId,
} from './widgets/widgetRegistry';
import type {
  DashboardData,
  DashboardWidgetId,
  DashboardWidgetPreference,
  FinanceOverviewData,
} from './widgets/types';

type PeriodFilter = 'TODAY' | '7D' | '30D' | 'MONTH';

const PERIOD_OPTIONS: Array<{ id: PeriodFilter; label: string }> = [
  { id: 'TODAY', label: 'Aujourd’hui' },
  { id: '7D', label: '7 jours' },
  { id: '30D', label: '30 jours' },
  { id: 'MONTH', label: 'Ce mois' },
];

const TAB_OPTIONS: Array<{ id: DashboardTabId; label: string }> = [
  { id: 'LIVE', label: 'Aujourd’hui' },
  { id: 'ANALYTICS', label: 'Analyse & Marges' },
  { id: 'OPERATIONS', label: 'Opérations & Équipe' },
  { id: 'ALL', label: 'Tous les widgets' },
];

function getChecklistDismissKey(restaurantId?: string | null): string {
  return `restomax_owner_checklist_dismissed_${restaurantId || 'default'}`;
}

export function OwnerDashboardPage() {
  const { t } = useTranslation();
  const { user, can, hasFeature, switchVenue } = useAuth();
  const canReadFinance = can('finance:read');
  const canReadStocks = can('stocks:read');
  const canReadAudit = can('audit:read');
  const canUseMultiSite = hasFeature('multi_site');
  const canViewComplexPulse =
    hasFeature('hotel_pms') && (can('hotel:read') || can('finance:read'));

  const [data, setData] = useState<DashboardData | null>(null);
  const [finance, setFinance] = useState<FinanceOverviewData | null>(null);
  const [lastSyncedAt, setLastSyncedAt] = useState<string | null>(null);
  const [loading, setLoading] = useState(true);
  const [loadError, setLoadError] = useState<string | null>(null);
  const [financeLoadError, setFinanceLoadError] = useState<string | null>(null);
  const [editMode, setEditMode] = useState(false);
  const [activeTab, setActiveTab] = useState<DashboardTabId>('LIVE');
  const [periodFilter, setPeriodFilter] = useState<PeriodFilter>('30D');
  const [wsConnected, setWsConnected] = useState(false);
  const [pulseRefreshSignal, setPulseRefreshSignal] = useState(0);
  const [draggedWidgetId, setDraggedWidgetId] = useState<DashboardWidgetId | null>(null);
  const [dragOverWidgetId, setDragOverWidgetId] = useState<DashboardWidgetId | null>(null);
  const [switchingVenueId, setSwitchingVenueId] = useState<string | null>(null);
  const realtimeReloadTimerRef = useRef<number | null>(null);

  const checklistDismissKey = useMemo(
    () => getChecklistDismissKey(user?.restaurantId),
    [user?.restaurantId],
  );
  const [checklistDismissed, setChecklistDismissed] = useState<boolean>(() => {
    try {
      return window.localStorage.getItem(getChecklistDismissKey(user?.restaurantId)) === 'true';
    } catch {
      return false;
    }
  });

  useEffect(() => {
    try {
      setChecklistDismissed(window.localStorage.getItem(checklistDismissKey) === 'true');
    } catch {
      setChecklistDismissed(false);
    }
  }, [checklistDismissKey]);

  const dismissChecklist = () => {
    setChecklistDismissed(true);
    try {
      window.localStorage.setItem(checklistDismissKey, 'true');
    } catch {
      // ignore storage errors
    }
  };

  const storageKey = useMemo(
    () => getWidgetStorageKey(user?.restaurantId, user?.id),
    [user?.restaurantId, user?.id],
  );

  const [widgetPrefs, setWidgetPrefs] = useState<DashboardWidgetPreference[]>(
    () => loadWidgetPreferences(storageKey),
  );

  useEffect(() => {
    setWidgetPrefs(loadWidgetPreferences(storageKey));
  }, [storageKey]);

  const updatePrefs = useCallback(
    (
      updater: (
        prev: DashboardWidgetPreference[],
      ) => DashboardWidgetPreference[],
    ) => {
      setWidgetPrefs((prev) => {
        const next = updater(prev);
        saveWidgetPreferences(storageKey, next);
        return next;
      });
    },
    [storageKey],
  );

  const load = useCallback(() => {
    setLoadError(null);
    setFinanceLoadError(null);
    const dashboardReq = apiFetch<DashboardData>('/api/restaurant/dashboard');
    const financeReq = canReadFinance
      ? apiFetch<FinanceOverviewData>('/api/restaurant/finance').catch(
          (finErr) => {
            const message =
              finErr instanceof Error
                ? finErr.message
                : 'Aperçu financier indisponible.';
            console.warn('[Dashboard] Aperçu financier indisponible:', finErr);
            setFinanceLoadError(message);
            return null;
          },
        )
      : Promise.resolve(null);

    Promise.all([dashboardReq, financeReq])
      .then(([dashRes, finRes]) => {
        setData(dashRes);
        setFinance(finRes);
        setLastSyncedAt(new Date().toISOString());
      })
      .catch((err) => {
        setLoadError(
          err instanceof Error
            ? err.message
            : 'Erreur lors du chargement du tableau de bord.',
        );
      })
      .finally(() => setLoading(false));
  }, [canReadFinance]);

  const scheduleRealtimeReload = useCallback(() => {
    if (realtimeReloadTimerRef.current !== null) return;
    realtimeReloadTimerRef.current = window.setTimeout(() => {
      realtimeReloadTimerRef.current = null;
      load();
      setPulseRefreshSignal((n) => n + 1);
    }, 350);
  }, [load]);

  useEffect(() => {
    load();
    return () => {
      if (realtimeReloadTimerRef.current !== null) {
        window.clearTimeout(realtimeReloadTimerRef.current);
        realtimeReloadTimerRef.current = null;
      }
    };
  }, [load]);

  useEffect(() => {
    const intervalMs = wsConnected ? 60000 : 15000;
    const pollTimer = window.setInterval(() => load(), intervalMs);
    return () => window.clearInterval(pollTimer);
  }, [load, wsConnected]);

  const filteredData = useMemo<DashboardData | null>(() => {
    if (!data) return null;
    if (periodFilter === '30D') return data;

    const now = new Date();
    const todayStr = now.toISOString().slice(0, 10);
    const monthPrefix = todayStr.slice(0, 7);
    const cutoff7 = new Date(now.getTime() - 6 * 24 * 60 * 60 * 1000)
      .toISOString()
      .slice(0, 10);

    const matchDay = (isoOrDay: string) => {
      const day = isoOrDay.slice(0, 10);
      if (periodFilter === 'TODAY') return day === todayStr;
      if (periodFilter === '7D') return day >= cutoff7;
      if (periodFilter === 'MONTH') return day.startsWith(monthPrefix);
      return true;
    };

    const nextSeries = data.revenueSeries.filter((row) => matchDay(row.day));
    const nextOrders = data.recentOrders.filter((ord) =>
      matchDay(ord.created_at),
    );

    return {
      ...data,
      revenueSeries:
        nextSeries.length > 0 ? nextSeries : data.revenueSeries.slice(-1),
      recentOrders: nextOrders,
    };
  }, [data, periodFilter]);

  const attentionSummary = useMemo(() => {
    if (!data) return null;
    const lowStockCount = canReadStocks ? data.lowStocks.length : 0;
    const pendingOrdersCount = data.kpis.pendingOrdersCount || 0;
    const lowReviewsCount = (data.reviewSummary?.recentReviews || []).filter(
      (r) => r.rating <= 3,
    ).length;
    return {
      lowStockCount,
      pendingOrdersCount,
      lowReviewsCount,
      total: lowStockCount + pendingOrdersCount + lowReviewsCount,
    };
  }, [canReadStocks, data]);

  const onboardingSteps = useMemo(() => {
    if (!data) return [];
    return [
      {
        id: 'menu',
        label: 'Configurer la carte & les prix',
        done: data.topItems.length > 0 || data.kpis.ordersCount > 0,
        to: '/app/menu',
      },
      {
        id: 'tables',
        label: 'Installer le plan de salle & QR codes',
        done: data.kpis.tablesTotal > 0,
        to: '/app/floor?tab=qr',
      },
      {
        id: 'staff',
        label: 'Inviter l’équipe & définir les PINs',
        done: data.staffActivity.length > 1,
        to: '/app/staff',
      },
      {
        id: 'order',
        label: 'Encaisser une première commande',
        done: data.kpis.ordersCount > 0,
        to: '/app/pos',
      },
    ];
  }, [data]);

  const completedOnboardingCount = onboardingSteps.filter((s) => s.done).length;
  const showOnboarding =
    !editMode &&
    !checklistDismissed &&
    onboardingSteps.length > 0 &&
    completedOnboardingCount < onboardingSteps.length;

  const visibleWidgets = useMemo(() => {
    const allowedInTab =
      editMode || activeTab === 'ALL'
        ? null
        : new Set<DashboardWidgetId>(DASHBOARD_TAB_WIDGETS[activeTab]);

    return [...widgetPrefs]
      .sort((a, b) => a.order - b.order)
      .filter((pref) => {
        if (!pref.visible) return false;
        if (allowedInTab && !allowedInTab.has(pref.id)) return false;
        const def = WIDGET_DEFINITION_MAP[pref.id];
        if (!def) return false;
        if (def.requiresFinance && !finance) return false;
        if (def.requiresStocks && !canReadStocks) return false;
        if (def.requiresAudit && !canReadAudit) return false;
        return true;
      });
  }, [activeTab, canReadAudit, canReadStocks, editMode, finance, widgetPrefs]);

  const renderWidgetContent = (id: DashboardWidgetId) => {
    if (!filteredData || !data) return null;
    switch (id) {
      case 'quick-actions':
        return <QuickActions lowStockCount={data.lowStocks.length} />;
      case 'daily-revenue':
        return <DailyRevenueWidget data={data} finance={finance} />;
      case 'active-orders':
        return <ActiveOrdersWidget data={data} />;
      case 'stock-alerts':
        return <StockAlertsWidget data={data} />;
      case 'kpi-overview':
        return <KpiOverviewWidget data={data} />;
      case 'realtime-finance':
        return finance ? (
          <RealtimeFinanceWidget
            finance={finance}
            lastSyncedAt={lastSyncedAt}
          />
        ) : null;
      case 'sales-chart':
        return <SalesChartWidget data={filteredData} />;
      case 'financial-summary':
        return <FinancialSummaryWidget data={data} />;
      case 'top-items':
        return <TopItemsWidget data={data} />;
      case 'staff-activity':
        return <StaffActivityWidget data={data} />;
      case 'recent-orders':
        return <RecentOrdersWidget data={filteredData} />;
      case 'service-reviews':
        return <ServiceReviewsWidget data={data} />;
      default:
        return null;
    }
  };

  const handleApplyPreset = (presetId: DashboardPresetId) => {
    updatePrefs(() => getPresetWidgetPreferences(presetId));
  };

  const handleQuickVenueSwitch = async (nextRestaurantId: string) => {
    if (!nextRestaurantId || nextRestaurantId === user?.restaurantId) return;
    setSwitchingVenueId(nextRestaurantId);
    try {
      await switchVenue(nextRestaurantId);
    } finally {
      setSwitchingVenueId(null);
    }
  };

  return (
    <RestaurantLayout
      title={t('dashboard.title')}
      onRealtimeEvent={scheduleRealtimeReload}
      onRealtimeStatusChange={setWsConnected}
      actions={
        <div className="flex flex-wrap items-center gap-2">
          <div
            data-testid="dashboard-period-filter"
            className="hidden sm:inline-flex items-center p-1 rounded-lg bg-[var(--rm-surface-muted)] border border-[var(--rm-border)]"
          >
            <Calendar className="w-3.5 h-3.5 text-[var(--rm-ink-muted)] mx-1.5" />
            {PERIOD_OPTIONS.map((opt) => (
              <button
                key={opt.id}
                type="button"
                onClick={() => setPeriodFilter(opt.id)}
                className={`px-2.5 py-1 rounded-md text-xs font-semibold transition-colors whitespace-nowrap cursor-pointer ${
                  periodFilter === opt.id
                    ? 'bg-[var(--rm-surface)] text-[var(--rm-ink)] shadow-xs'
                    : 'text-[var(--rm-ink-muted)] hover:text-[var(--rm-ink)]'
                }`}
              >
                {opt.label}
              </button>
            ))}
          </div>

          <button
            type="button"
            onClick={() => setEditMode((v) => !v)}
            data-testid="dashboard-customize-btn"
            className={`inline-flex items-center gap-1.5 h-8 px-3 rounded-lg border text-xs font-medium transition-colors whitespace-nowrap cursor-pointer ${
              editMode
                ? 'bg-[var(--rm-accent-soft)] text-[var(--rm-accent)] border-[var(--rm-accent-border)]'
                : 'bg-[var(--rm-canvas)] text-[var(--rm-ink)] border-[var(--rm-border)] hover:bg-[var(--rm-surface-hover)]'
            }`}
          >
            <SlidersHorizontal className="w-3.5 h-3.5" />
            <span>
              {editMode
                ? t('dashboard.doneCustomizing')
                : t('dashboard.customizeWidgets')}
            </span>
          </button>

          <Link
            to="/app/pos"
            className="inline-flex items-center h-8 px-3.5 rounded-lg bg-[var(--rm-accent)] hover:bg-[var(--rm-accent-hover)] text-[var(--rm-accent-ink)] text-xs font-medium transition-colors whitespace-nowrap"
          >
            {t('dashboard.openPos')}
          </Link>
        </div>
      }
    >
      {loadError && !data ? (
        <LoadErrorBanner message={loadError} onRetry={load} />
      ) : loading || !data ? (
        <DashboardSkeleton testId="dashboard-loading-skeleton" />
      ) : (
        <div className="space-y-5">
          {loadError && <LoadErrorBanner message={loadError} onRetry={load} />}
          {financeLoadError && (
            <LoadErrorBanner
              message={`Les données financières n'ont pas pu être chargées : ${financeLoadError}`}
              onRetry={load}
            />
          )}

          {/* Multi-site quick switch bar */}
          {canUseMultiSite && user?.venues && user.venues.length > 1 && (
            <section
              data-testid="owner-multisite-bar"
              className="bg-[var(--rm-surface)] rounded-xl border border-[var(--rm-border)] px-4 py-2.5 flex flex-wrap items-center gap-2"
            >
              <span className="inline-flex items-center gap-1.5 text-xs font-medium text-[var(--rm-ink-muted)] mr-1">
                <Building2 className="w-3.5 h-3.5 text-[var(--rm-accent)]" />
                Sites :
              </span>
              {user.venues.map((venue) => {
                const isActive = venue.restaurantId === user.restaurantId;
                return (
                  <button
                    key={venue.restaurantId}
                    type="button"
                    disabled={switchingVenueId === venue.restaurantId}
                    onClick={() => void handleQuickVenueSwitch(venue.restaurantId)}
                    className={`px-3 py-1 rounded-lg text-xs font-medium border transition-colors cursor-pointer disabled:opacity-60 ${
                      isActive
                        ? 'bg-[var(--rm-accent)] text-[var(--rm-accent-ink)] border-[var(--rm-accent)]'
                        : 'bg-[var(--rm-canvas)] text-[var(--rm-ink)] border-[var(--rm-border)] hover:bg-[var(--rm-surface-hover)]'
                    }`}
                  >
                    {venue.name}
                    <span className="font-normal opacity-75 ml-1">
                      ({venue.city})
                    </span>
                  </button>
                );
              })}
            </section>
          )}

          {/* Dismissible Onboarding Checklist */}
          {showOnboarding && (
            <section
              data-testid="owner-onboarding-checklist"
              className="bg-[var(--rm-surface)] rounded-xl border border-[var(--rm-border)] p-4 space-y-3"
            >
              <div className="flex items-start justify-between gap-3">
                <div>
                  <h2 className="text-sm font-bold text-[var(--rm-ink)]">
                    Démarrage rapide de votre établissement
                  </h2>
                  <p className="text-xs text-[var(--rm-ink-muted)] tabular-nums mt-0.5">
                    {completedOnboardingCount} / {onboardingSteps.length} étapes complétées
                  </p>
                </div>
                <button
                  type="button"
                  onClick={dismissChecklist}
                  aria-label="Masquer la liste de démarrage"
                  className="p-1.5 rounded-lg text-[var(--rm-ink-muted)] hover:text-[var(--rm-ink)] hover:bg-[var(--rm-surface-muted)] cursor-pointer"
                >
                  <X className="w-4 h-4" />
                </button>
              </div>
              <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-2.5">
                {onboardingSteps.map((step) => (
                  <Link
                    key={step.id}
                    to={step.to}
                    className={`flex items-center justify-between gap-2 px-3 py-2.5 rounded-lg border text-xs font-semibold transition-colors ${
                      step.done
                        ? 'border-[#2E8A73]/40 bg-[#2E8A73]/8 text-[var(--rm-ink)]'
                        : 'border-[var(--rm-border)] bg-[var(--rm-surface-muted)] text-[var(--rm-ink)] hover:border-[#1F6F5C]'
                    }`}
                  >
                    <span className="flex items-center gap-2 min-w-0">
                      {step.done ? (
                        <CheckCircle2 className="w-4 h-4 text-[#2E8A73] dark:text-[#56C0A6] shrink-0" />
                      ) : (
                        <Circle className="w-4 h-4 text-[var(--rm-ink-muted)] shrink-0" />
                      )}
                      <span className={`truncate ${step.done ? 'line-through opacity-75' : ''}`}>
                        {step.label}
                      </span>
                    </span>
                    {!step.done && (
                      <ArrowRight className="w-3.5 h-3.5 text-[#1F6F5C] dark:text-[#56C0A6] shrink-0" />
                    )}
                  </Link>
                ))}
              </div>
            </section>
          )}

          {/* Action Briefing Strip */}
          {!editMode && attentionSummary && attentionSummary.total > 0 && (
            <section
              data-testid="owner-action-briefing"
              className="bg-[var(--rm-surface)] rounded-xl border border-[var(--rm-border)] px-4 py-3 flex flex-wrap items-center justify-between gap-3"
            >
              <p className="text-xs font-bold text-[var(--rm-ink)]">
                Ce qui demande votre attention :
              </p>
              <div className="flex flex-wrap items-center gap-2 text-xs">
                {attentionSummary.pendingOrdersCount > 0 && (
                  <Link
                    to="/app/kitchen"
                    className="inline-flex items-center gap-1.5 px-2.5 py-1.5 rounded-lg bg-[#1F6F5C]/10 text-[#185849] dark:text-[#56C0A6] font-semibold hover:bg-[#1F6F5C]/20 transition-colors tabular-nums"
                  >
                    <ClipboardList className="w-3.5 h-3.5" />
                    <span>
                      {attentionSummary.pendingOrdersCount} commande(s) en attente
                    </span>
                  </Link>
                )}
                {attentionSummary.lowStockCount > 0 && (
                  <Link
                    to="/app/stocks"
                    className="inline-flex items-center gap-1.5 px-2.5 py-1.5 rounded-lg bg-[#C24B4B]/10 text-[#B91C1C] dark:text-[#FCA5A5] font-semibold hover:bg-[#C24B4B]/20 transition-colors tabular-nums"
                  >
                    <AlertTriangle className="w-3.5 h-3.5" />
                    <span>
                      {attentionSummary.lowStockCount} stock(s) critique(s)
                    </span>
                  </Link>
                )}
                {attentionSummary.lowReviewsCount > 0 && (
                  <button
                    type="button"
                    onClick={() => setActiveTab('OPERATIONS')}
                    className="inline-flex items-center gap-1.5 px-2.5 py-1.5 rounded-lg bg-amber-500/12 text-amber-800 dark:text-amber-300 font-semibold hover:bg-amber-500/20 transition-colors tabular-nums cursor-pointer"
                  >
                    <MessageSquareWarning className="w-3.5 h-3.5" />
                    <span>
                      {attentionSummary.lowReviewsCount} avis ≤ 3★ à lire
                    </span>
                  </button>
                )}
              </div>
            </section>
          )}

          {!editMode && (
            <RoleWorkspaceBanner refreshSignal={pulseRefreshSignal} />
          )}

          {!editMode && canUseMultiSite && (
            <GroupConsolidatedPanel />
          )}

          {!editMode && canViewComplexPulse && (
            <ComplexLivePulseWidget refreshSignal={pulseRefreshSignal} />
          )}

          {!editMode && (
            <IosOwnerHub
              data={data}
              finance={finance}
              lastSyncedAt={lastSyncedAt}
            />
          )}

          {/* Tabbed view selector */}
          {!editMode && (
            <div className="flex flex-wrap items-center justify-between gap-3 border-b border-[var(--rm-border)] pb-3">
              <div
                role="tablist"
                aria-label="Vues du tableau de bord"
                data-testid="dashboard-tabs"
                className="flex flex-wrap items-center gap-1.5"
              >
                {TAB_OPTIONS.filter(
                  (tab) => tab.id !== 'ANALYTICS' || canReadFinance,
                ).map((tab) => {
                  const active = activeTab === tab.id;
                  return (
                    <button
                      key={tab.id}
                      type="button"
                      role="tab"
                      aria-selected={active}
                      data-testid={`dashboard-tab-${tab.id}`}
                      onClick={() => setActiveTab(tab.id)}
                      className={`px-3.5 py-2 rounded-lg text-xs font-semibold transition-colors cursor-pointer whitespace-nowrap ${
                        active
                          ? 'bg-[#1D2623] dark:bg-[#1F6F5C] text-white'
                          : 'bg-[var(--rm-surface)] border border-[var(--rm-border)] text-[var(--rm-ink-muted)] hover:text-[var(--rm-ink)]'
                      }`}
                    >
                      {tab.label}
                    </button>
                  );
                })}
              </div>

              <span className="text-[11px] text-[var(--rm-ink-muted)] tabular-nums">
                Fenêtre graphique & commandes :{' '}
                <strong className="text-[var(--rm-ink)]">
                  {PERIOD_OPTIONS.find((p) => p.id === periodFilter)?.label}
                </strong>
              </span>
            </div>
          )}

          {editMode && (
            <WidgetCustomizerPanel
              preferences={widgetPrefs}
              canReadFinance={canReadFinance}
              onToggleVisibility={(id) =>
                updatePrefs((prev) => toggleWidgetVisibility(prev, id))
              }
              onApplyPreset={handleApplyPreset}
              onReset={() => updatePrefs(() => getDefaultWidgetPreferences())}
              onClose={() => setEditMode(false)}
            />
          )}

          {visibleWidgets.length === 0 ? (
            <div className="bg-[var(--rm-surface)] rounded-xl border border-[var(--rm-border)] p-10 text-center text-sm text-[var(--rm-ink-muted)]">
              {t('dashboard.hiddenWidgetsEmpty')}
            </div>
          ) : (
            <div
              data-testid="dashboard-widgets-grid"
              className="grid grid-cols-1 lg:grid-cols-12 gap-5 items-stretch"
            >
              {visibleWidgets.map((pref, idx) => {
                const def = WIDGET_DEFINITION_MAP[pref.id];
                const content = renderWidgetContent(pref.id);
                if (!content) return null;

                return (
                  <WidgetFrame
                    key={pref.id}
                    id={pref.id}
                    title={t(def.titleKey)}
                    colSpanClass={def.colSpanClass}
                    editMode={editMode}
                    draggable={editMode}
                    isDragging={draggedWidgetId === pref.id}
                    isDragOver={
                      dragOverWidgetId === pref.id && draggedWidgetId !== pref.id
                    }
                    onDragStart={(e) => {
                      setDraggedWidgetId(pref.id);
                      e.dataTransfer.effectAllowed = 'move';
                      e.dataTransfer.setData('text/plain', pref.id);
                    }}
                    onDragOver={(e) => {
                      e.preventDefault();
                      e.dataTransfer.dropEffect = 'move';
                      if (dragOverWidgetId !== pref.id) {
                        setDragOverWidgetId(pref.id);
                      }
                    }}
                    onDragLeave={() => {
                      if (dragOverWidgetId === pref.id) {
                        setDragOverWidgetId(null);
                      }
                    }}
                    onDrop={(e) => {
                      e.preventDefault();
                      const sourceId =
                        draggedWidgetId ||
                        (e.dataTransfer.getData('text/plain') as DashboardWidgetId);
                      if (sourceId && sourceId !== pref.id) {
                        updatePrefs((prev) =>
                          reorderWidgetOrder(prev, sourceId, pref.id),
                        );
                      }
                      setDraggedWidgetId(null);
                      setDragOverWidgetId(null);
                    }}
                    onDragEnd={() => {
                      setDraggedWidgetId(null);
                      setDragOverWidgetId(null);
                    }}
                    canMoveUp={idx > 0}
                    canMoveDown={idx < visibleWidgets.length - 1}
                    onMoveUp={() =>
                      updatePrefs((prev) => moveWidgetOrder(prev, pref.id, 'UP'))
                    }
                    onMoveDown={() =>
                      updatePrefs((prev) =>
                        moveWidgetOrder(prev, pref.id, 'DOWN'),
                      )
                    }
                    onHide={() =>
                      updatePrefs((prev) => toggleWidgetVisibility(prev, pref.id))
                    }
                  >
                    {content}
                  </WidgetFrame>
                );
              })}
            </div>
          )}

          {!editMode && canReadAudit && (
            <ActivityTimeline limit={8} refreshSignal={pulseRefreshSignal} />
          )}
        </div>
      )}
    </RestaurantLayout>
  );
}
