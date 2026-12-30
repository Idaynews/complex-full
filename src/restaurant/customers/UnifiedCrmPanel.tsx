import { useCallback, useEffect, useState } from 'react';
import { useTranslation } from 'react-i18next';
import { RefreshCw, Search, ShieldAlert, Users } from 'lucide-react';
import { apiFetch } from '../../services/api';
import { formatFcfa } from '../../utils/format';
import { LoadErrorBanner } from '../../components/LoadErrorBanner';

interface UnifiedContact {
  unifiedKey: string;
  fullName: string;
  phone: string;
  email: string;
  sources: Array<'RESTAURANT' | 'HOTEL'>;
  hotel: { isBlacklisted: boolean; vipTier: string } | null;
  combinedLoyaltyPoints: number;
  combinedTotalSpentXof: number;
  combinedVisitsCount: number;
  vipTier: string;
}

interface UnifiedSummary {
  totalContacts: number;
  restaurantOnlyCount: number;
  hotelOnlyCount: number;
  crossModuleCount: number;
  combinedRevenueXof: number;
  combinedLoyaltyPoints: number;
}

export function UnifiedCrmPanel() {
  const { t } = useTranslation();
  const [source, setSource] = useState<'ALL' | 'BOTH' | 'RESTAURANT' | 'HOTEL'>('ALL');
  const [search, setSearch] = useState('');
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const [summary, setSummary] = useState<UnifiedSummary | null>(null);
  const [contacts, setContacts] = useState<UnifiedContact[]>([]);

  const load = useCallback(async () => {
    setLoading(true);
    setError(null);
    try {
      const qs = new URLSearchParams();
      if (source !== 'ALL') qs.set('source', source);
      if (search.trim()) qs.set('search', search.trim());
      const res = await apiFetch<{ summary: UnifiedSummary; contacts: UnifiedContact[] }>(
        `/api/restaurant/crm/unified${qs.toString() ? `?${qs.toString()}` : ''}`,
      );
      setSummary(res.summary);
      setContacts(res.contacts);
    } catch (err) {
      setError(err instanceof Error ? err.message : t('unifiedCrm.loadError'));
    } finally {
      setLoading(false);
    }
  }, [search, source, t]);

  useEffect(() => {
    const timer = window.setTimeout(() => void load(), 150);
    return () => window.clearTimeout(timer);
  }, [load]);

  const filterButtons: Array<{ key: 'ALL' | 'BOTH' | 'RESTAURANT' | 'HOTEL'; label: string }> = [
    { key: 'ALL', label: t('unifiedCrm.filterAll') },
    { key: 'BOTH', label: t('unifiedCrm.filterBoth') },
    { key: 'RESTAURANT', label: t('unifiedCrm.filterRestaurant') },
    { key: 'HOTEL', label: t('unifiedCrm.filterHotel') },
  ];

  return (
    <div className="space-y-4">
      <div className="flex flex-wrap items-start justify-between gap-3">
        <div>
          <h2 className="text-base font-extrabold text-[var(--rm-ink)] flex items-center gap-2">
            <Users className="w-4 h-4 text-[var(--rm-accent)]" />
            <span>{t('unifiedCrm.title')}</span>
          </h2>
          <p className="text-xs text-[var(--rm-ink-muted)] mt-0.5">
            {t('unifiedCrm.subtitle')}
          </p>
        </div>
        <button
          type="button"
          onClick={() => void load()}
          className="inline-flex items-center gap-1.5 rounded-xl border border-[var(--rm-border)] bg-[var(--rm-surface)] px-3 py-2 text-xs font-semibold text-[var(--rm-ink)] hover:bg-[var(--rm-surface-soft)] cursor-pointer"
        >
          <RefreshCw className={`w-3.5 h-3.5 ${loading ? 'animate-spin' : ''}`} />
          <span>{t('commonActions.refresh')}</span>
        </button>
      </div>

      {error && <LoadErrorBanner message={error} onRetry={() => void load()} />}

      {summary && (
        <div className="grid grid-cols-2 lg:grid-cols-4 gap-3">
          <div className="rounded-2xl border border-[var(--rm-border)] bg-[var(--rm-surface)] p-4">
            <p className="text-[11px] font-semibold text-[var(--rm-ink-muted)]">
              {t('unifiedCrm.totalContacts')}
            </p>
            <p className="mt-1 text-xl font-extrabold text-[var(--rm-ink)] tabular-nums">
              {summary.totalContacts}
            </p>
          </div>
          <div className="rounded-2xl border border-[var(--rm-border)] bg-[var(--rm-surface)] p-4">
            <p className="text-[11px] font-semibold text-[var(--rm-ink-muted)]">
              {t('unifiedCrm.crossModule')}
            </p>
            <p className="mt-1 text-xl font-extrabold text-[var(--rm-accent)] tabular-nums">
              {summary.crossModuleCount}
            </p>
          </div>
          <div className="rounded-2xl border border-[var(--rm-border)] bg-[var(--rm-surface)] p-4">
            <p className="text-[11px] font-semibold text-[var(--rm-ink-muted)]">
              {t('unifiedCrm.combinedRevenue')}
            </p>
            <p className="mt-1 text-xl font-extrabold text-[var(--rm-ink)] tabular-nums">
              {formatFcfa(summary.combinedRevenueXof)}
            </p>
          </div>
          <div className="rounded-2xl border border-[var(--rm-border)] bg-[var(--rm-surface)] p-4">
            <p className="text-[11px] font-semibold text-[var(--rm-ink-muted)]">
              {t('unifiedCrm.combinedPoints')}
            </p>
            <p className="mt-1 text-xl font-extrabold text-[var(--rm-ink)] tabular-nums">
              {summary.combinedLoyaltyPoints}
            </p>
          </div>
        </div>
      )}

      <div className="flex flex-wrap items-center gap-2">
        <div className="relative flex-1 min-w-[220px]">
          <Search className="w-3.5 h-3.5 absolute left-3 top-1/2 -translate-y-1/2 text-[var(--rm-ink-muted)]" />
          <input
            type="text"
            value={search}
            onChange={(e) => setSearch(e.target.value)}
            placeholder={t('unifiedCrm.searchPlaceholder')}
            className="w-full rounded-xl border border-[var(--rm-border)] bg-[var(--rm-surface)] pl-9 pr-3 py-2 text-xs text-[var(--rm-ink)]"
          />
        </div>
        <div className="inline-flex rounded-xl border border-[var(--rm-border)] bg-[var(--rm-surface)] p-0.5">
          {filterButtons.map((btn) => (
            <button
              key={btn.key}
              type="button"
              onClick={() => setSource(btn.key)}
              className={`rounded-lg px-3 py-1.5 text-xs font-semibold cursor-pointer ${
                source === btn.key
                  ? 'bg-[var(--rm-accent)] text-white'
                  : 'text-[var(--rm-ink-muted)] hover:text-[var(--rm-ink)]'
              }`}
            >
              {btn.label}
            </button>
          ))}
        </div>
      </div>

      <div className="rounded-2xl border border-[var(--rm-border)] bg-[var(--rm-surface)] overflow-hidden">
        <div className="overflow-x-auto">
          <table className="w-full text-xs">
            <thead className="bg-[var(--rm-surface-soft)] text-[var(--rm-ink-muted)]">
              <tr>
                <th className="text-left px-4 py-3 font-semibold">{t('unifiedCrm.colClient')}</th>
                <th className="text-left px-4 py-3 font-semibold">{t('unifiedCrm.colSources')}</th>
                <th className="text-right px-4 py-3 font-semibold">{t('unifiedCrm.colLoyalty')}</th>
                <th className="text-right px-4 py-3 font-semibold">{t('unifiedCrm.colVisits')}</th>
                <th className="text-right px-4 py-3 font-semibold">{t('unifiedCrm.colRevenue')}</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-[var(--rm-border)]">
              {contacts.map((c) => (
                <tr key={c.unifiedKey} className="hover:bg-[var(--rm-surface-soft)]/50">
                  <td className="px-4 py-3">
                    <div className="font-bold text-[var(--rm-ink)] flex items-center gap-1.5">
                      <span>{c.fullName}</span>
                      {c.hotel?.isBlacklisted && (
                        <span className="inline-flex items-center gap-0.5 rounded-md bg-rose-500/15 px-1.5 py-0.5 text-[10px] font-bold text-rose-600">
                          <ShieldAlert className="w-3 h-3" />
                          {t('unifiedCrm.badgeBlacklisted')}
                        </span>
                      )}
                    </div>
                    <div className="text-[11px] text-[var(--rm-ink-muted)]">
                      {[c.phone, c.email].filter(Boolean).join(' · ') || '—'}
                    </div>
                  </td>
                  <td className="px-4 py-3">
                    <div className="flex flex-wrap gap-1">
                      {c.sources.includes('RESTAURANT') && (
                        <span className="rounded-md bg-amber-500/15 px-2 py-0.5 text-[10px] font-bold text-amber-700 dark:text-amber-300">
                          {t('unifiedCrm.badgeRestaurant')}
                        </span>
                      )}
                      {c.sources.includes('HOTEL') && (
                        <span className="rounded-md bg-emerald-500/15 px-2 py-0.5 text-[10px] font-bold text-emerald-700 dark:text-emerald-300">
                          {t('unifiedCrm.badgeHotel')}
                        </span>
                      )}
                    </div>
                  </td>
                  <td className="px-4 py-3 text-right font-semibold tabular-nums">
                    {c.combinedLoyaltyPoints} pts
                  </td>
                  <td className="px-4 py-3 text-right tabular-nums">
                    {c.combinedVisitsCount}
                  </td>
                  <td className="px-4 py-3 text-right font-extrabold tabular-nums">
                    {formatFcfa(c.combinedTotalSpentXof)}
                  </td>
                </tr>
              ))}
              {!loading && contacts.length === 0 && (
                <tr>
                  <td colSpan={5} className="px-4 py-10 text-center text-[var(--rm-ink-muted)]">
                    {t('unifiedCrm.empty')}
                  </td>
                </tr>
              )}
            </tbody>
          </table>
        </div>
      </div>
    </div>
  );
}
