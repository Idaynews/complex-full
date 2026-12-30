import React, { useMemo, useState } from 'react';
import { Link } from 'react-router-dom';
import {
  ArrowLeftRight,
  ArrowUpRight,
  BarChart3,
  BedDouble,
  BookOpen,
  Briefcase,
  Brush,
  Building2,
  CalendarCheck,
  CalendarClock,
  CalendarRange,
  ChefHat,
  ClipboardList,
  CreditCard,
  KeyRound,
  LayoutDashboard,
  LayoutGrid,
  Maximize2,
  MessageSquare,
  Package,
  QrCode,
  Scale,
  Search,
  Settings,
  Smartphone,
  Sparkles,
  Star,
  Stethoscope,
  UserCheck,
  Users,
  Utensils,
  Wallet,
} from 'lucide-react';
import { useTranslation } from 'react-i18next';
import { useAuth } from '../../app/providers/AuthProvider';
import { formatFcfa, getActiveIntlLocale } from '../../utils/format';
import {
  filterSidebarNavSectionsByPermission,
  type RestaurantNavIconKey,
} from '../restaurantMenuConfig';
import type { DashboardData, FinanceOverviewData } from './widgets/types';

const ICON_MAP: Record<
  RestaurantNavIconKey,
  React.ComponentType<{ className?: string }>
> = {
  dashboard: LayoutDashboard,
  pos: CreditCard,
  orders: ClipboardList,
  floor: LayoutGrid,
  kitchen: ChefHat,
  smartphone: Smartphone,
  menu: Utensils,
  stocks: Package,
  reservations: CalendarClock,
  customers: UserCheck,
  reviews: Star,
  finance: BarChart3,
  accounting: BookOpen,
  management: Briefcase,
  staff: Users,
  subscription: Sparkles,
  settings: Settings,
  diagnostic: Stethoscope,
  qr: QrCode,
  plus: CreditCard,
  hotel: BedDouble,
  hotelStays: CalendarCheck,
  hotelCashier: CreditCard,
  hotelCalendar: CalendarRange,
  hotelGuests: UserCheck,
  hotelRooms: KeyRound,
  hotelHousekeeping: Brush,
  hotelFinance: Wallet,
  hotelStaff: Users,
  hotelSettings: Settings,
  complexDirection: Building2,
  groupClearing: ArrowLeftRight,
  groupComms: MessageSquare,
  groupAccounting: Scale,
};

export function IosOwnerHub({
  data,
  finance,
  lastSyncedAt,
}: {
  data: DashboardData;
  finance: FinanceOverviewData | null;
  lastSyncedAt: string | null;
}) {
  const { t } = useTranslation();
  const { user, can, hasFeature } = useAuth();
  const canReadFinance = can('finance:read') || can('superadmin:all');
  const [query, setQuery] = useState('');

  const sections = useMemo(() => {
    const allowed = filterSidebarNavSectionsByPermission(can, hasFeature).map(
      (section) => ({
        ...section,
        items: section.items.filter((item) => item.to !== '/app'),
      }),
    );
    const q = query.trim().toLowerCase();
    return allowed
      .map((section) => ({
        ...section,
        items: q
          ? section.items.filter((item) =>
              t(item.labelKey).toLowerCase().includes(q),
            )
          : section.items,
      }))
      .filter((section) => section.items.length > 0);
  }, [can, hasFeature, query, t]);

  const getTileMeta = (
    to: string,
  ): { metric?: number | string; urgent?: boolean; caption?: string } => {
    switch (to) {
      case '/app/pos':
        return canReadFinance
          ? {
              caption: finance
                ? formatFcfa(finance.today.collectedXof)
                : formatFcfa(data.kpis.collectedXof),
            }
          : {};
      case '/app/orders':
        return {
          metric:
            data.kpis.pendingOrdersCount > 0
              ? data.kpis.pendingOrdersCount
              : undefined,
          urgent: data.kpis.pendingOrdersCount > 0,
          caption: t('uiMenus.iosHub.totalCaption', {
            count: data.kpis.ordersCount,
          }),
        };
      case '/app/floor':
        return {
          metric:
            data.kpis.tablesOccupied > 0
              ? `${data.kpis.tablesOccupied}/${data.kpis.tablesTotal}`
              : undefined,
          caption: t('uiMenus.iosHub.tablesCaption', {
            count: data.kpis.tablesTotal,
          }),
        };
      case '/app/kitchen':
        return {
          metric:
            data.kpis.pendingOrdersCount > 0
              ? data.kpis.pendingOrdersCount
              : undefined,
          urgent: data.kpis.pendingOrdersCount > 0,
          caption: t('uiMenus.iosHub.kdsRealtime'),
        };
      case '/app/stocks':
        return {
          metric: data.lowStocks.length > 0 ? data.lowStocks.length : undefined,
          urgent: data.lowStocks.length > 0,
          caption:
            data.lowStocks.length > 0
              ? t(
                  data.lowStocks.length > 1
                    ? 'uiMenus.iosHub.alertPlural'
                    : 'uiMenus.iosHub.alertSingular',
                  { count: data.lowStocks.length },
                )
              : t('uiMenus.iosHub.healthyStocks'),
        };
      case '/app/reservations':
        return {
          metric:
            data.kpis.tablesReserved > 0
              ? data.kpis.tablesReserved
              : undefined,
          caption: t('uiMenus.iosHub.reservations'),
        };
      case '/app/reviews':
        return data.reviewSummary
          ? {
              caption: `${data.reviewSummary.avgServiceRating.toFixed(1)}/5 · ${data.reviewSummary.total} avis`,
            }
          : { caption: t('uiMenus.iosHub.satisfaction') };
      case '/app/finance':
        return {
          caption: formatFcfa(data.kpis.totalRevenueXof),
        };
      default:
        return {};
    }
  };

  return (
    <section
      data-testid="ios-owner-hub"
      className="rounded-xl border border-[var(--rm-border)] bg-[var(--rm-surface)] p-5 sm:p-6 space-y-6"
    >
      {/* Calm Executive Header Row */}
      <div className="flex flex-col lg:flex-row lg:items-center justify-between gap-4 pb-5 border-b border-[var(--rm-border-subtle)]">
        <div className="space-y-1">
          <div className="flex flex-wrap items-center gap-2 text-xs text-[var(--rm-ink-muted)]">
            <span>{user?.restaurantName || 'Resto’MAX'}</span>
            <span aria-hidden="true">·</span>
            <span>{t('uiMenus.iosHub.controlPanel')}</span>
            {lastSyncedAt && (
              <>
                <span aria-hidden="true">·</span>
                <span className="tabular-nums">
                  {t('uiMenus.iosHub.syncLabel')}{' '}
                  {new Date(lastSyncedAt).toLocaleTimeString(
                    getActiveIntlLocale(),
                    {
                      hour: '2-digit',
                      minute: '2-digit',
                    },
                  )}
                </span>
              </>
            )}
          </div>
          <h2 className="text-lg sm:text-xl font-semibold tracking-tight text-[var(--rm-ink)]">
            {t('uiMenus.iosHub.hubTitle')}
          </h2>
        </div>

        <div className="flex flex-wrap items-center gap-2.5">
          {(can('pos:use') || can('kitchen:read')) && (
            <div className="flex items-center gap-2">
              {can('pos:use') && (
                <Link
                  to="/app/mobile/waiter"
                  data-testid="ios-hub-mobile-waiter"
                  className="inline-flex items-center gap-1.5 h-9 px-3 rounded-lg border border-[var(--rm-border)] bg-[var(--rm-canvas)] hover:bg-[var(--rm-surface-hover)] text-xs font-medium text-[var(--rm-ink)] transition-colors whitespace-nowrap"
                >
                  <Smartphone className="w-3.5 h-3.5 text-[var(--rm-accent)]" />
                  <span>{t('uiMenus.iosHub.waiterApp')}</span>
                </Link>
              )}
              {can('kitchen:read') && (
                <Link
                  to="/app/mobile/kitchen"
                  data-testid="ios-hub-tablet-kds"
                  className="inline-flex items-center gap-1.5 h-9 px-3 rounded-lg border border-[var(--rm-border)] bg-[var(--rm-canvas)] hover:bg-[var(--rm-surface-hover)] text-xs font-medium text-[var(--rm-ink)] transition-colors whitespace-nowrap"
                >
                  <Maximize2 className="w-3.5 h-3.5 text-[var(--rm-accent)]" />
                  <span>{t('uiMenus.iosHub.tabletKds')}</span>
                </Link>
              )}
            </div>
          )}

          <div className="relative w-full sm:w-56">
            <Search className="w-3.5 h-3.5 text-[var(--rm-ink-muted)] absolute left-3 top-1/2 -translate-y-1/2" />
            <input
              type="text"
              value={query}
              onChange={(e) => setQuery(e.target.value)}
              placeholder={t('uiMenus.iosHub.searchModule')}
              data-testid="ios-hub-search"
              className="w-full h-9 pl-8 pr-3 rounded-lg bg-[var(--rm-canvas)] border border-[var(--rm-border)] text-xs text-[var(--rm-ink)] placeholder:text-[var(--rm-ink-muted)] focus:outline-none focus:border-[var(--rm-accent)]"
            />
          </div>
        </div>
      </div>

      {/* Unboxed Single-Row Summary Metrics */}
      <div className="grid grid-cols-1 sm:grid-cols-3 gap-4 sm:gap-0 sm:divide-x divide-[var(--rm-border-subtle)] pb-5 border-b border-[var(--rm-border-subtle)] tabular-nums">
        {canReadFinance && (
          <div className="sm:pr-6 space-y-0.5">
            <p className="text-xs text-[var(--rm-ink-muted)]">
              {t('uiMenus.iosHub.collectedCa')}
            </p>
            <p className="text-xl font-semibold tracking-tight text-[var(--rm-ink)]">
              {formatFcfa(
                finance ? finance.today.collectedXof : data.kpis.collectedXof,
              )}
            </p>
          </div>
        )}
        <div className={`${canReadFinance ? 'sm:px-6' : 'sm:pr-6'} space-y-0.5`}>
          <p className="text-xs text-[var(--rm-ink-muted)]">
            {t('uiMenus.iosHub.inProgress')}
          </p>
          <p className="text-xl font-semibold tracking-tight text-[var(--rm-ink)]">
            {t('uiMenus.iosHub.ordersShort', {
              count: data.kpis.pendingOrdersCount,
            })}
          </p>
        </div>
        <div className="sm:pl-6 space-y-0.5">
          <p className="text-xs text-[var(--rm-ink-muted)]">
            {t('uiMenus.iosHub.floor')}
          </p>
          <p className="text-xl font-semibold tracking-tight text-[var(--rm-ink)]">
            {data.kpis.tablesOccupied}
            <span className="text-sm font-normal text-[var(--rm-ink-muted)]">
              {' '}
              / {data.kpis.tablesTotal}
            </span>
          </p>
        </div>
      </div>

      {/* Monochrome Executive Module Lists (No Rainbow iOS Tiles, No Nested Cards) */}
      <div className="grid grid-cols-1 xl:grid-cols-3 gap-8">
        {sections.map((section) => (
          <div
            key={section.id}
            data-testid={`ios-pave-${section.id}`}
            className="space-y-3"
          >
            <div className="flex items-center justify-between pb-2 border-b border-[var(--rm-border-subtle)]">
              <h3 className="text-xs font-semibold text-[var(--rm-ink)]">
                {t(section.titleKey)}
              </h3>
              <span className="text-xs text-[var(--rm-ink-muted)] tabular-nums">
                {section.items.length}
              </span>
            </div>

            <div className="space-y-1">
              {section.items.map((item) => {
                const Icon = ICON_MAP[item.icon] || LayoutDashboard;
                const meta = getTileMeta(item.to);
                const label = t(item.labelKey);

                return (
                  <Link
                    key={item.to}
                    to={item.to}
                    data-testid={`ios-tile-${item.icon}`}
                    className="group flex items-center gap-3 px-2.5 py-2.5 -mx-2.5 rounded-lg hover:bg-[var(--rm-surface-soft)] transition-colors duration-150"
                  >
                    <div className="w-8 h-8 rounded-lg bg-[var(--rm-canvas)] border border-[var(--rm-border)] text-[var(--rm-ink-muted)] group-hover:text-[var(--rm-accent)] group-hover:border-[var(--rm-accent-border)] flex items-center justify-center shrink-0 transition-colors">
                      <Icon className="w-4 h-4 stroke-[1.75]" />
                    </div>
                    <div className="min-w-0 flex-1">
                      <p className="text-[13px] font-medium text-[var(--rm-ink)] truncate">
                        {label}
                      </p>
                      {meta.caption && (
                        <p className="text-xs text-[var(--rm-ink-muted)] truncate tabular-nums">
                          {meta.caption}
                        </p>
                      )}
                    </div>
                    <div className="flex items-center gap-2 shrink-0">
                      {meta.metric !== undefined && (
                        <span
                          className={`font-mono text-xs font-medium tabular-nums ${
                            meta.urgent
                              ? 'text-amber-700 dark:text-amber-400'
                              : 'text-[var(--rm-accent)]'
                          }`}
                        >
                          {meta.metric}
                        </span>
                      )}
                      <ArrowUpRight className="w-3.5 h-3.5 text-[var(--rm-ink-muted)] opacity-0 group-hover:opacity-100 transition-opacity" />
                    </div>
                  </Link>
                );
              })}
            </div>
          </div>
        ))}
      </div>
    </section>
  );
}
