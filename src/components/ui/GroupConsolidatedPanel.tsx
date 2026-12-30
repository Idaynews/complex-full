import React, { useEffect, useState } from 'react';
import { useTranslation } from 'react-i18next';
import { Building2, CheckCircle2, MapPin, RefreshCw } from 'lucide-react';
import { useAuth } from '../../app/providers/AuthProvider';
import { apiFetch } from '../../services/api';
import { formatFcfa } from '../../utils/format';
import { useToast } from '../Toast';

interface ConsolidatedVenueRow {
  restaurantId: string;
  name: string;
  slug: string;
  city: string;
  status: string;
  role: string;
  totalRevenueXof: number;
  ordersCount: number;
  totalTables: number;
  occupiedTables: number;
  lowStocksCount: number;
}

interface ConsolidatedPayload {
  totals: {
    venuesCount: number;
    totalRevenueXof: number;
    totalOrdersCount: number;
    totalLowStocksCount: number;
  };
  venues: ConsolidatedVenueRow[];
}

export function GroupConsolidatedPanel() {
  const { t } = useTranslation();
  const { user, switchVenue, hasFeature } = useAuth();
  const { notify } = useToast();
  const canUseMultiSite = hasFeature('multi_site');
  const [data, setData] = useState<ConsolidatedPayload | null>(null);
  const [loading, setLoading] = useState(false);
  const [switchingId, setSwitchingId] = useState<string | null>(null);

  const load = async () => {
    setLoading(true);
    try {
      const res = await apiFetch<ConsolidatedPayload>('/api/restaurant/venues/consolidated');
      setData(res);
    } catch {
      setData(null);
    } finally {
      setLoading(false);
    }
  };

  useEffect(() => {
    if (canUseMultiSite && (user?.role === 'OWNER' || (user?.venues && user.venues.length > 1))) {
      void load();
    }
  }, [canUseMultiSite, user?.restaurantId, user?.role, user?.venues?.length]);

  if (!canUseMultiSite || !data || data.venues.length < 2) {
    return null;
  }

  const handleSwitch = async (restaurantId: string) => {
    setSwitchingId(restaurantId);
    try {
      await switchVenue(restaurantId);
      notify(t('uiShared.groupConsolidated.switchSuccess'), 'success');
    } catch (err) {
      notify(
        err instanceof Error ? err.message : t('uiShared.groupConsolidated.switchError'),
        'error',
      );
    } finally {
      setSwitchingId(null);
    }
  };

  return (
    <section
      data-testid="group-consolidated-panel"
      className="rounded-xl border border-[var(--rm-border)] bg-[var(--rm-surface)] overflow-hidden"
    >
      <div className="px-4 py-3 border-b border-[var(--rm-border-subtle)] flex flex-wrap items-center justify-between gap-2">
        <div className="flex items-center gap-2">
          <Building2 className="w-4 h-4 text-[var(--rm-accent)] shrink-0" />
          <h2 className="text-sm font-semibold text-[var(--rm-ink)]">
            {t('uiShared.groupConsolidated.title')}
          </h2>
          <span className="text-xs text-[var(--rm-ink-muted)] tabular-nums">
            {t('uiShared.groupConsolidated.venuesCount', { count: data.totals.venuesCount })}
          </span>
        </div>
        <button
          type="button"
          onClick={() => void load()}
          className="inline-flex items-center gap-1.5 h-8 px-2.5 rounded-lg border border-[var(--rm-border)] bg-[var(--rm-canvas)] text-xs font-medium text-[var(--rm-ink-muted)] hover:text-[var(--rm-ink)] cursor-pointer whitespace-nowrap"
        >
          <RefreshCw className={`w-3 h-3 ${loading ? 'animate-spin' : ''}`} />
          <span>{t('uiShared.groupConsolidated.refresh')}</span>
        </button>
      </div>

      <div className="grid grid-cols-2 lg:grid-cols-4 divide-y lg:divide-y-0 lg:divide-x divide-[var(--rm-border-subtle)] border-b border-[var(--rm-border-subtle)] bg-[var(--rm-surface-muted)]">
        <div className="p-3.5">
          <p className="text-[11px] font-medium text-[var(--rm-ink-muted)]">
            {t('uiShared.groupConsolidated.kpiRevenue')}
          </p>
          <p className="text-lg font-semibold text-[var(--rm-accent)] tabular-nums mt-0.5">
            {formatFcfa(data.totals.totalRevenueXof)}
          </p>
        </div>
        <div className="p-3.5">
          <p className="text-[11px] font-medium text-[var(--rm-ink-muted)]">
            {t('uiShared.groupConsolidated.kpiOrders')}
          </p>
          <p className="text-lg font-semibold text-[var(--rm-ink)] tabular-nums mt-0.5">
            {data.totals.totalOrdersCount}
          </p>
        </div>
        <div className="p-3.5">
          <p className="text-[11px] font-medium text-[var(--rm-ink-muted)]">
            {t('uiShared.groupConsolidated.kpiVenues')}
          </p>
          <p className="text-lg font-semibold text-[var(--rm-ink)] tabular-nums mt-0.5">
            {data.totals.venuesCount}
          </p>
        </div>
        <div className="p-3.5">
          <p className="text-[11px] font-medium text-[var(--rm-ink-muted)]">
            {t('uiShared.groupConsolidated.kpiLowStocks')}
          </p>
          <p className="text-lg font-semibold text-amber-700 dark:text-amber-300 tabular-nums mt-0.5">
            {data.totals.totalLowStocksCount}
          </p>
        </div>
      </div>

      <div className="overflow-x-auto">
        <table className="w-full text-left text-xs border-collapse">
          <thead>
            <tr className="border-b border-[var(--rm-border-subtle)] bg-[var(--rm-canvas)] text-[11px] font-semibold text-[var(--rm-ink-muted)]">
              <th className="px-4 py-2">{t('uiShared.groupConsolidated.colVenue')}</th>
              <th className="px-4 py-2 text-right">{t('uiShared.groupConsolidated.colRevenue')}</th>
              <th className="px-4 py-2 text-right">{t('uiShared.groupConsolidated.colOrders')}</th>
              <th className="px-4 py-2 text-right">{t('uiShared.groupConsolidated.colTables')}</th>
              <th className="px-4 py-2 text-right">{t('uiShared.groupConsolidated.colLowStocks')}</th>
              <th className="px-4 py-2 text-right">{t('uiShared.groupConsolidated.colAction')}</th>
            </tr>
          </thead>
          <tbody className="divide-y divide-[var(--rm-border-subtle)]">
            {data.venues.map((v) => {
              const isCurrent = v.restaurantId === user?.restaurantId;
              return (
                <tr key={v.restaurantId} className="hover:bg-[var(--rm-surface-hover)]">
                  <td className="px-4 py-2.5">
                    <p className="font-semibold text-[var(--rm-ink)]">{v.name}</p>
                    <p className="text-[11px] text-[var(--rm-ink-muted)] inline-flex items-center gap-1">
                      <MapPin className="w-3 h-3" />
                      {v.city}
                    </p>
                  </td>
                  <td className="px-4 py-2.5 text-right font-semibold tabular-nums text-[var(--rm-ink)]">
                    {formatFcfa(v.totalRevenueXof)}
                  </td>
                  <td className="px-4 py-2.5 text-right tabular-nums text-[var(--rm-ink-muted)]">
                    {v.ordersCount}
                  </td>
                  <td className="px-4 py-2.5 text-right tabular-nums text-[var(--rm-ink-muted)]">
                    {v.occupiedTables}/{v.totalTables}
                  </td>
                  <td className="px-4 py-2.5 text-right tabular-nums text-[var(--rm-ink-muted)]">
                    {v.lowStocksCount}
                  </td>
                  <td className="px-4 py-2.5 text-right">
                    {isCurrent ? (
                      <span className="inline-flex items-center gap-1 text-[11px] font-semibold text-[var(--rm-accent)] whitespace-nowrap">
                        <CheckCircle2 className="w-3.5 h-3.5" />
                        {t('uiShared.groupConsolidated.active')}
                      </span>
                    ) : (
                      <button
                        type="button"
                        disabled={switchingId === v.restaurantId}
                        onClick={() => void handleSwitch(v.restaurantId)}
                        className="px-2.5 py-1 rounded-lg border border-[var(--rm-border)] bg-[var(--rm-canvas)] text-[11px] font-medium text-[var(--rm-ink)] hover:border-[var(--rm-accent)] hover:text-[var(--rm-accent)] cursor-pointer disabled:opacity-50 whitespace-nowrap"
                      >
                        {switchingId === v.restaurantId
                          ? t('uiShared.groupConsolidated.switching')
                          : t('uiShared.groupConsolidated.switchBtn')}
                      </button>
                    )}
                  </td>
                </tr>
              );
            })}
          </tbody>
        </table>
      </div>
    </section>
  );
}
