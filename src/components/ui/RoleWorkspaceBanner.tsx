import React, { useEffect, useState } from 'react';
import { useTranslation } from 'react-i18next';
import { Link } from 'react-router-dom';
import { ArrowRight, Plus } from 'lucide-react';
import { useAuth } from '../../app/providers/AuthProvider';
import { apiFetch } from '../../services/api';
import { getRoleLabel } from '../../utils/format';

interface ActivityMetric {
  id: string;
  label: string;
  value: number;
  tone: 'neutral' | 'accent' | 'warning' | 'danger' | 'success';
  to: string;
}

interface ActivitySummaryPayload {
  metrics: ActivityMetric[];
}

function getToneClass(tone: ActivityMetric['tone']): string {
  switch (tone) {
    case 'accent':
      return 'text-[var(--rm-accent)]';
    case 'warning':
      return 'text-amber-700 dark:text-amber-300';
    case 'danger':
      return 'text-rose-700 dark:text-rose-300';
    case 'success':
      return 'text-emerald-700 dark:text-emerald-300';
    default:
      return 'text-[var(--rm-ink)]';
  }
}

export function RoleWorkspaceBanner({
  refreshSignal = 0,
}: {
  refreshSignal?: number;
}) {
  const { t } = useTranslation();
  const { user, can, hasFeature } = useAuth();
  const [metrics, setMetrics] = useState<ActivityMetric[]>([]);

  useEffect(() => {
    let cancelled = false;
    apiFetch<ActivitySummaryPayload>('/api/restaurant/activity-summary?limit=1')
      .then((res) => {
        if (!cancelled) setMetrics(res.metrics || []);
      })
      .catch(() => {
        if (!cancelled) setMetrics([]);
      });
    return () => {
      cancelled = true;
    };
  }, [refreshSignal, user?.restaurantId]);

  if (!user) return null;

  const quickActions: Array<{ label: string; to: string; primary?: boolean }> = [];
  if (can('hotel:write') && hasFeature('hotel_pms')) {
    quickActions.push({
      label: t('uiShared.roleWorkspaceBanner.newStay'),
      to: '/app/hotel/stays?new=1',
      primary: true,
    });
  } else if (can('pos:use') && hasFeature('pos')) {
    quickActions.push({
      label: t('uiShared.roleWorkspaceBanner.openPos'),
      to: '/app/pos',
      primary: true,
    });
  }
  if (can('hotel:read') && hasFeature('hotel_pms')) {
    quickActions.push({
      label: t('uiShared.roleWorkspaceBanner.roomPlanning'),
      to: '/app/hotel/calendar',
    });
    quickActions.push({
      label: t('uiShared.roleWorkspaceBanner.guestCrm'),
      to: '/app/hotel/guests',
    });
  }
  if (can('reservations:read') && hasFeature('reservations') && quickActions.length < 3) {
    quickActions.push({
      label: t('uiShared.roleWorkspaceBanner.reservations'),
      to: '/app/reservations',
    });
  }

  return (
    <section
      data-testid="role-workspace-banner"
      className="rounded-xl border border-[var(--rm-border)] bg-[var(--rm-surface)] p-4 sm:p-5 space-y-4"
    >
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div className="min-w-0">
          <p className="text-[11px] font-medium text-[var(--rm-ink-muted)]">
            {getRoleLabel(user.role)} ·{' '}
            {user.restaurantName || t('uiShared.roleWorkspaceBanner.defaultVenue')}
          </p>
          <h2 className="text-base font-semibold tracking-tight text-[var(--rm-ink)] mt-0.5">
            {t('uiShared.roleWorkspaceBanner.greeting', {
              name: user.fullName?.split(' ')[0] || '',
            }).trim()}
          </h2>
        </div>
        {quickActions.length > 0 && (
          <div className="flex flex-wrap items-center gap-2">
            {quickActions.slice(0, 3).map((act) => (
              <Link
                key={act.to}
                to={act.to}
                className={`inline-flex items-center gap-1.5 h-8 px-3 rounded-lg text-xs font-semibold transition-all whitespace-nowrap shrink-0 ${
                  act.primary
                    ? 'bg-[var(--rm-accent)] text-[var(--rm-accent-ink)] hover:brightness-95'
                    : 'border border-[var(--rm-border)] bg-[var(--rm-canvas)] text-[var(--rm-ink)] hover:bg-[var(--rm-surface-hover)]'
                }`}
              >
                {act.primary && <Plus className="w-3.5 h-3.5 shrink-0" />}
                <span>{act.label}</span>
              </Link>
            ))}
          </div>
        )}
      </div>

      {metrics.length > 0 && (
        <div className="grid grid-cols-2 sm:grid-cols-3 lg:grid-cols-6 gap-2.5 pt-3 border-t border-[var(--rm-border-subtle)]">
          {metrics.map((metric) => (
            <Link
              key={metric.id}
              to={metric.to}
              className="group rounded-lg border border-[var(--rm-border-subtle)] bg-[var(--rm-canvas)] px-3 py-2.5 hover:border-[var(--rm-accent)] transition-colors flex flex-col justify-between"
            >
              <span className="text-[11px] font-medium text-[var(--rm-ink-muted)] truncate">
                {metric.label}
              </span>
              <div className="flex items-baseline justify-between gap-2 mt-1">
                <span className={`text-xl font-semibold tabular-nums ${getToneClass(metric.tone)}`}>
                  {metric.value}
                </span>
                <ArrowRight className="w-3 h-3 text-[var(--rm-ink-muted)] opacity-0 group-hover:opacity-100 transition-opacity shrink-0" />
              </div>
            </Link>
          ))}
        </div>
      )}
    </section>
  );
}
