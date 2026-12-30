import { useCallback, useEffect, useState } from 'react';
import { useTranslation } from 'react-i18next';
import { Link } from 'react-router-dom';
import { ArrowRight, RefreshCw } from 'lucide-react';
import { apiFetch } from '../../services/api';
import { formatFcfa, formatTimeFr } from '../../utils/format';
import type { ComplexLivePulse } from '../../shared/complex';

interface ComplexLivePulseWidgetProps {
  refreshSignal?: number;
  showDirectionLink?: boolean;
}

function OccupancyRing({ percent }: { percent: number }) {
  const { t } = useTranslation();
  const safe = Math.max(0, Math.min(100, Math.round(percent)));
  const radius = 34;
  const circumference = 2 * Math.PI * radius;
  const dashOffset = circumference * (1 - safe / 100);

  return (
    <div className="relative w-20 h-20 shrink-0">
      <svg
        viewBox="0 0 84 84"
        className="w-full h-full -rotate-90"
        role="img"
        aria-label={t('complexLivePulse.occupancyAria', { percent: safe })}
      >
        <circle
          cx="42"
          cy="42"
          r={radius}
          fill="none"
          stroke="currentColor"
          strokeWidth="6"
          className="text-[var(--rm-border)]"
        />
        <circle
          cx="42"
          cy="42"
          r={radius}
          fill="none"
          stroke="var(--rm-accent)"
          strokeWidth="6"
          strokeLinecap="round"
          strokeDasharray={circumference}
          strokeDashoffset={dashOffset}
        />
      </svg>
      <div className="absolute inset-0 flex flex-col items-center justify-center">
        <span className="text-base font-semibold tabular-nums text-[var(--rm-ink)]">
          {safe}%
        </span>
      </div>
    </div>
  );
}

export function ComplexLivePulseWidget({
  refreshSignal = 0,
  showDirectionLink = true,
}: ComplexLivePulseWidgetProps) {
  const { t } = useTranslation();
  const [pulse, setPulse] = useState<ComplexLivePulse | null>(null);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);

  const loadPulse = useCallback(async () => {
    setLoading(true);
    setError(null);
    try {
      const res = await apiFetch<ComplexLivePulse>(
        '/api/restaurant/hotel/direction/live-pulse',
      );
      setPulse(res);
    } catch (err) {
      setError(
        err instanceof Error
          ? err.message
          : t('complexLivePulse.unavailable'),
      );
    } finally {
      setLoading(false);
    }
  }, [t]);

  useEffect(() => {
    void loadPulse();
  }, [loadPulse, refreshSignal]);

  useEffect(() => {
    const timer = window.setInterval(() => {
      void loadPulse();
    }, 30_000);
    return () => window.clearInterval(timer);
  }, [loadPulse]);

  if (error && !pulse) {
    return null;
  }

  return (
    <section
      data-testid="complex-live-pulse-widget"
      className="rounded-xl border border-[var(--rm-border)] bg-[var(--rm-surface)] p-5 sm:p-6 space-y-5"
    >
      <div className="flex flex-wrap items-center justify-between gap-3 pb-4 border-b border-[var(--rm-border-subtle)]">
        <div className="min-w-0">
          <h2 className="text-[15px] font-semibold text-[var(--rm-ink)] tracking-tight">
            {t('complexLivePulse.title')}
          </h2>
          <p className="text-xs text-[var(--rm-ink-muted)] tabular-nums mt-0.5">
            {t('complexLivePulse.subtitle')}
            {pulse?.updatedAt
              ? t('complexLivePulse.updatedAt', { time: formatTimeFr(pulse.updatedAt) })
              : ''}
          </p>
        </div>

        <div className="flex items-center gap-2">
          <button
            type="button"
            onClick={() => void loadPulse()}
            disabled={loading}
            aria-label={t('complexLivePulse.refreshAria')}
            className="inline-flex items-center gap-1.5 h-8 px-2.5 rounded-lg border border-[var(--rm-border)] bg-[var(--rm-canvas)] text-xs font-medium text-[var(--rm-ink)] hover:bg-[var(--rm-surface-hover)] disabled:opacity-50 cursor-pointer whitespace-nowrap"
          >
            <RefreshCw className={`w-3.5 h-3.5 ${loading ? 'animate-spin' : ''}`} />
            <span className="hidden sm:inline">{t('complexLivePulse.refresh')}</span>
          </button>
          {showDirectionLink && (
            <Link
              to="/app/hotel/direction"
              className="inline-flex items-center gap-1.5 h-8 px-3 rounded-lg bg-[var(--rm-accent)] hover:bg-[var(--rm-accent-hover)] text-xs font-medium text-[var(--rm-accent-ink)] transition-colors whitespace-nowrap"
            >
              <span>{t('complexLivePulse.groupDirection')}</span>
              <ArrowRight className="w-3.5 h-3.5" />
            </Link>
          )}
        </div>
      </div>

      {!pulse ? (
        <div className="grid grid-cols-1 lg:grid-cols-2 gap-6">
          <div className="h-24 rounded-lg bg-[var(--rm-surface-soft)] animate-pulse" />
          <div className="h-24 rounded-lg bg-[var(--rm-surface-soft)] animate-pulse" />
        </div>
      ) : (
        <div className="grid grid-cols-1 lg:grid-cols-2 gap-6 lg:gap-0 lg:divide-x divide-[var(--rm-border-subtle)]">
          {/* Hotel Occupancy Live Split (no nested box) */}
          <div className="lg:pr-8 flex items-center gap-5">
            <OccupancyRing percent={pulse.hotel.occupancyRatePercent} />
            <div className="flex-1 min-w-0 space-y-1.5">
              <div className="flex items-center justify-between gap-2">
                <span className="text-xs font-medium text-[var(--rm-ink-muted)]">
                  {t('complexLivePulse.hotelOccupancy')}
                </span>
                <Link
                  to="/app/hotel"
                  className="text-xs font-medium text-[var(--rm-accent)] hover:underline shrink-0"
                >
                  {t('complexLivePulse.openPms')}
                </Link>
              </div>
              <div className="text-2xl font-semibold tracking-tight text-[var(--rm-ink)] tabular-nums">
                {pulse.hotel.occupiedRooms} / {pulse.hotel.sellableRooms}
                <span className="ml-2 text-xs font-normal text-[var(--rm-ink-muted)]">
                  {t('complexLivePulse.roomsOccupied')}
                </span>
              </div>
              <div className="flex flex-wrap items-center gap-x-2 gap-y-1 text-xs text-[var(--rm-ink-muted)] tabular-nums">
                <span>{t('complexLivePulse.available', { count: pulse.hotel.availableRooms })}</span>
                <span aria-hidden="true">·</span>
                <span>{t('complexLivePulse.arrivals', { count: pulse.hotel.arrivalsToday })}</span>
                <span aria-hidden="true">·</span>
                <span>{t('complexLivePulse.departures', { count: pulse.hotel.departuresToday })}</span>
                {pulse.hotel.todayCollectedXof > 0 && (
                  <>
                    <span aria-hidden="true">·</span>
                    <span className="text-[var(--rm-accent)] font-medium">
                      {t('complexLivePulse.collected', { amount: formatFcfa(pulse.hotel.todayCollectedXof) })}
                    </span>
                  </>
                )}
              </div>
            </div>
          </div>

          {/* Restaurant Revenue Live Split (no nested box) */}
          <div className="lg:pl-8 flex flex-col justify-center space-y-1.5 pt-5 border-t border-[var(--rm-border-subtle)] lg:pt-0 lg:border-t-0">
            <div className="flex items-center justify-between gap-2">
              <span className="text-xs font-medium text-[var(--rm-ink-muted)]">
                {t('complexLivePulse.restaurantRevenue')}
              </span>
              <Link
                to="/app/pos"
                className="text-xs font-medium text-[var(--rm-accent)] hover:underline shrink-0"
              >
                {t('complexLivePulse.openPos')}
              </Link>
            </div>
            <div className="flex flex-wrap items-baseline justify-between gap-2">
              <div className="text-2xl font-semibold tracking-tight text-[var(--rm-ink)] tabular-nums">
                {formatFcfa(pulse.restaurant.todayRevenueXof)}
              </div>
              <span className="text-xs text-[var(--rm-ink-muted)] tabular-nums">
                {t('complexLivePulse.orders', { count: pulse.restaurant.todayOrdersCount })}
                {pulse.restaurant.pendingOrdersCount > 0
                  ? t('complexLivePulse.inProgress', { count: pulse.restaurant.pendingOrdersCount })
                  : ''}
              </span>
            </div>
            <div className="flex flex-wrap items-center gap-x-2 gap-y-1 text-xs text-[var(--rm-ink-muted)] tabular-nums">
              <span>{t('complexLivePulse.collected', { amount: formatFcfa(pulse.restaurant.todayCollectedXof) })}</span>
              <span aria-hidden="true">·</span>
              <span>
                {t('complexLivePulse.avgTicket', { amount: formatFcfa(pulse.restaurant.todayAvgBasketXof) })}
              </span>
              <span aria-hidden="true">·</span>
              <span className="text-[var(--rm-accent)] font-medium">
                {t('complexLivePulse.roomCharged', { amount: formatFcfa(pulse.restaurant.todayRoomChargedXof) })}
              </span>
            </div>
          </div>
        </div>
      )}
    </section>
  );
}
