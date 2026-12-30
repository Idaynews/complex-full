import React, { useCallback, useEffect, useState } from 'react';
import { useTranslation } from 'react-i18next';
import { History, RefreshCw } from 'lucide-react';
import { apiFetch } from '../../services/api';
import { formatDateTimeFr } from '../../utils/format';
import { LoadErrorBanner } from '../LoadErrorBanner';
import { ExportCsvButton } from './FilterBar';

interface ActivityLogRow {
  id: string;
  action: string;
  targetType: string;
  targetId: string;
  details: string;
  actorEmail: string;
  actorRole: string;
  createdAt: string;
}

interface ActivitySummaryPayload {
  recentActivity: ActivityLogRow[];
  canReadAudit: boolean;
}

export function ActivityTimeline({
  limit = 10,
  refreshSignal = 0,
}: {
  limit?: number;
  refreshSignal?: number;
}) {
  const { t } = useTranslation();
  const [items, setItems] = useState<ActivityLogRow[]>([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const [allowed, setAllowed] = useState(true);

  const load = useCallback(async () => {
    setLoading(true);
    setError(null);
    try {
      const res = await apiFetch<ActivitySummaryPayload>(
        `/api/restaurant/activity-summary?limit=${limit}`,
      );
      setAllowed(res.canReadAudit);
      setItems(res.recentActivity || []);
    } catch (err) {
      setError(
        err instanceof Error ? err.message : t('uiShared.activityTimeline.loadError'),
      );
    } finally {
      setLoading(false);
    }
  }, [limit, t]);

  useEffect(() => {
    void load();
  }, [load, refreshSignal]);

  if (!allowed && !loading) return null;

  return (
    <section
      data-testid="activity-timeline"
      className="rounded-xl border border-[var(--rm-border)] bg-[var(--rm-surface)] overflow-hidden"
    >
      <div className="px-4 py-3 border-b border-[var(--rm-border-subtle)] flex flex-wrap items-center justify-between gap-2">
        <div className="flex items-center gap-2">
          <History className="w-4 h-4 text-[var(--rm-accent)] shrink-0" />
          <h2 className="text-sm font-semibold text-[var(--rm-ink)]">
            {t('uiShared.activityTimeline.title')}
          </h2>
        </div>
        <div className="flex items-center gap-2">
          <button
            type="button"
            onClick={() => void load()}
            className="inline-flex items-center gap-1.5 h-8 px-2.5 rounded-lg border border-[var(--rm-border)] bg-[var(--rm-canvas)] text-xs font-medium text-[var(--rm-ink-muted)] hover:text-[var(--rm-ink)] cursor-pointer whitespace-nowrap"
          >
            <RefreshCw className={`w-3 h-3 ${loading ? 'animate-spin' : ''}`} />
            <span>{t('uiShared.activityTimeline.refresh')}</span>
          </button>
          <ExportCsvButton entity="audit-logs" label="CSV" className="h-8 px-2.5" />
        </div>
      </div>

      {error ? (
        <div className="p-4">
          <LoadErrorBanner message={error} onRetry={() => void load()} />
        </div>
      ) : loading && items.length === 0 ? (
        <div className="p-4 space-y-2.5">
          {[1, 2, 3, 4].map((i) => (
            <div key={i} className="h-10 rounded-lg bg-[var(--rm-surface-muted)] animate-pulse" />
          ))}
        </div>
      ) : items.length === 0 ? (
        <div className="px-4 py-8 text-center text-xs text-[var(--rm-ink-muted)]">
          {t('uiShared.activityTimeline.empty')}
        </div>
      ) : (
        <ul className="divide-y divide-[var(--rm-border-subtle)]">
          {items.map((item) => (
            <li
              key={item.id}
              className="px-4 py-3 flex flex-col sm:flex-row sm:items-center justify-between gap-2 hover:bg-[var(--rm-surface-hover)] transition-colors"
            >
              <div className="min-w-0 space-y-0.5">
                <p className="text-xs font-medium text-[var(--rm-ink)] truncate">
                  <span className="font-mono text-[11px] font-semibold text-[var(--rm-accent)] mr-2">
                    {item.action}
                  </span>
                  <span>{item.details || item.targetType}</span>
                </p>
                <p className="text-[11px] text-[var(--rm-ink-muted)] truncate">
                  {item.actorEmail} · {item.actorRole}
                </p>
              </div>
              <time className="text-[11px] text-[var(--rm-ink-muted)] tabular-nums whitespace-nowrap shrink-0">
                {formatDateTimeFr(item.createdAt)}
              </time>
            </li>
          ))}
        </ul>
      )}
    </section>
  );
}
