import React, { useEffect, useState } from 'react';
import { useNavigate } from 'react-router-dom';
import { Building2, CheckCircle2, Lock, MapPin, Plus, TrendingUp, X } from 'lucide-react';
import { apiFetch } from '../services/api';
import { useAuth } from '../app/providers/AuthProvider';
import { useToast } from './Toast';
import { formatFcfa } from '../utils/format';
import { useTranslation } from 'react-i18next';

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

export function MultiVenueModal({
  open,
  onClose,
}: {
  open: boolean;
  onClose: () => void;
}) {
  const { t } = useTranslation();
  const { user, switchVenue, refreshUser, hasFeature } = useAuth();
  const navigate = useNavigate();
  const canUseMultiSite = hasFeature('multi_site');
  const { notify } = useToast();
  const [data, setData] = useState<ConsolidatedPayload | null>(null);
  const [loading, setLoading] = useState(false);
  const [creating, setCreating] = useState(false);
  const [showCreate, setShowCreate] = useState(false);
  const [switchingId, setSwitchingId] = useState<string | null>(null);
  const [form, setForm] = useState({
    name: '',
    city: 'Abidjan',
    address: '',
    phone: '',
  });

  const loadConsolidated = async () => {
    setLoading(true);
    try {
      const res = await apiFetch<ConsolidatedPayload>(
        '/api/restaurant/venues/consolidated',
      );
      setData(res);
    } catch (err) {
      notify(err instanceof Error ? err.message : t('multiVenue.loadErr'), 'error');
    } finally {
      setLoading(false);
    }
  };

  useEffect(() => {
    if (open && canUseMultiSite) {
      void loadConsolidated();
    }
  }, [open, canUseMultiSite]);

  if (!open) return null;

  if (!canUseMultiSite) {
    return (
      <div className="fixed inset-0 z-50 flex items-center justify-center bg-black/55 p-4 no-print">
        <div className="w-full max-w-md rounded-2xl bg-[var(--rm-surface)] border border-[var(--rm-border)] shadow-2xl p-6 space-y-4 text-center">
          <div className="w-12 h-12 rounded-2xl bg-[var(--rm-accent-soft)] border border-[var(--rm-accent-border)] flex items-center justify-center mx-auto text-[var(--rm-accent)]">
            <Lock className="w-6 h-6" />
          </div>
          <h2 className="text-base font-bold text-[var(--rm-ink)]">
            {t('multiVenue.notIncludedTitle')}
          </h2>
          <p className="text-xs text-[var(--rm-ink-muted)] leading-relaxed">
            {t('multiVenue.notIncludedDesc')}
          </p>
          <button
            type="button"
            onClick={onClose}
            className="w-full py-2 rounded-xl bg-[var(--rm-accent)] text-[var(--rm-accent-ink)] text-xs font-semibold hover:brightness-95 cursor-pointer"
          >
            {t('multiVenue.close')}
          </button>
        </div>
      </div>
    );
  }

  const handleSwitch = async (restaurantId: string) => {
    setSwitchingId(restaurantId);
    try {
      await switchVenue(restaurantId);
      notify(t('multiVenue.switchSuccess'), 'success');
      onClose();
      navigate(window.location.pathname.startsWith('/app/hotel') ? '/app/hotel' : window.location.pathname, {
        replace: true,
      });
    } catch (err) {
      notify(err instanceof Error ? err.message : t('multiVenue.switchErr'), 'error');
    } finally {
      setSwitchingId(null);
    }
  };

  const handleCreateBranch = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!form.name.trim()) return;
    setCreating(true);
    try {
      const res = await apiFetch<{
        venue: { restaurantId: string; name: string };
      }>('/api/restaurant/venues', {
        method: 'POST',
        body: JSON.stringify(form),
      });
      notify(t('multiVenue.createSuccess', { name: res.venue.name }), 'success');
      setForm({ name: '', city: 'Abidjan', address: '', phone: '' });
      setShowCreate(false);
      await refreshUser();
      await loadConsolidated();
    } catch (err) {
      notify(err instanceof Error ? err.message : t('multiVenue.createErr'), 'error');
    } finally {
      setCreating(false);
    }
  };

  return (
    <div className="fixed inset-0 z-50 flex items-center justify-center bg-black/55 p-4 no-print">
      <div className="w-full max-w-3xl max-h-[90vh] overflow-y-auto rounded-2xl bg-[var(--rm-surface)] border border-[var(--rm-border)] shadow-2xl p-6 space-y-5">
        <div className="flex items-start justify-between gap-4 border-b border-[var(--rm-border-subtle)] pb-4">
          <div>
            <h2 className="text-lg font-bold text-[var(--rm-ink)] flex items-center gap-2">
              <Building2 className="w-5 h-5 text-[#1F6F5C] dark:text-[#56C0A6]" />
              <span>{t('multiVenue.title')}</span>
            </h2>
            <p className="text-xs text-[var(--rm-ink-muted)] mt-1">
              {t('multiVenue.subtitle')}
            </p>
          </div>
          <button
            type="button"
            onClick={onClose}
            aria-label={t('multiVenue.close')}
            className="p-1.5 rounded-lg hover:bg-[var(--rm-surface-hover)] text-[var(--rm-ink-muted)] cursor-pointer"
          >
            <X className="w-5 h-5" />
          </button>
        </div>

        {loading && !data ? (
          <div className="py-10 text-center text-sm text-[var(--rm-ink-muted)]">
            {t('multiVenue.loading')}
          </div>
        ) : (
          data && (
            <>
              <div className="grid grid-cols-2 sm:grid-cols-4 gap-3">
                <div className="rounded-xl border border-[var(--rm-border)] bg-[var(--rm-surface-muted)] p-3.5">
                  <p className="text-[11px] uppercase font-semibold text-[var(--rm-ink-muted)]">
                    {t('multiVenue.kpiVenues')}
                  </p>
                  <p className="text-xl font-bold text-[var(--rm-ink)] tabular-nums mt-1">
                    {data.totals.venuesCount}
                  </p>
                </div>
                <div className="rounded-xl border border-[var(--rm-border)] bg-[var(--rm-surface-muted)] p-3.5">
                  <p className="text-[11px] uppercase font-semibold text-[var(--rm-ink-muted)]">
                    {t('multiVenue.kpiRevenue')}
                  </p>
                  <p className="text-xl font-bold text-[#2E8A73] dark:text-[#56C0A6] tabular-nums mt-1">
                    {formatFcfa(data.totals.totalRevenueXof)}
                  </p>
                </div>
                <div className="rounded-xl border border-[var(--rm-border)] bg-[var(--rm-surface-muted)] p-3.5">
                  <p className="text-[11px] uppercase font-semibold text-[var(--rm-ink-muted)]">
                    {t('multiVenue.kpiOrders')}
                  </p>
                  <p className="text-xl font-bold text-[var(--rm-ink)] tabular-nums mt-1">
                    {data.totals.totalOrdersCount}
                  </p>
                </div>
                <div className="rounded-xl border border-[var(--rm-border)] bg-[var(--rm-surface-muted)] p-3.5">
                  <p className="text-[11px] uppercase font-semibold text-[var(--rm-ink-muted)]">
                    {t('multiVenue.kpiAlerts')}
                  </p>
                  <p className="text-xl font-bold text-amber-600 tabular-nums mt-1">
                    {data.totals.totalLowStocksCount}
                  </p>
                </div>
              </div>

              <div className="space-y-2.5">
                {data.venues.map((v) => {
                  const isCurrent = v.restaurantId === user?.restaurantId;
                  return (
                    <div
                      key={v.restaurantId}
                      data-testid={`venue-row-${v.restaurantId}`}
                      className={`rounded-xl border p-4 flex flex-col sm:flex-row sm:items-center justify-between gap-3 ${
                        isCurrent
                          ? 'border-[#1F6F5C] bg-[#1F6F5C]/5'
                          : 'border-[var(--rm-border)] bg-[var(--rm-surface)]'
                      }`}
                    >
                      <div className="space-y-1 min-w-0">
                        <div className="flex items-center gap-2 flex-wrap">
                          <h3 className="font-bold text-sm text-[var(--rm-ink)]">
                            {v.name}
                          </h3>
                          {isCurrent && (
                            <span className="inline-flex items-center gap-1 text-[11px] font-semibold text-[#1F6F5C] dark:text-[#56C0A6]">
                              <CheckCircle2 className="w-3.5 h-3.5" />
                              {t('multiVenue.activeSite')}
                            </span>
                          )}
                        </div>
                        <p className="text-xs text-[var(--rm-ink-muted)] flex items-center gap-3 flex-wrap">
                          <span className="inline-flex items-center gap-1">
                            <MapPin className="w-3.5 h-3.5" />
                            {v.city}
                          </span>
                          <span>{t('multiVenue.storefrontPrefix')} /c/{v.slug}</span>
                          <span>
                            {t('multiVenue.tablesStatus', {
                              occupied: v.occupiedTables,
                              total: v.totalTables,
                            })}
                          </span>
                        </p>
                      </div>
                      <div className="flex items-center gap-4 shrink-0">
                        <div className="text-right">
                          <p className="text-sm font-bold text-[var(--rm-ink)] tabular-nums flex items-center justify-end gap-1">
                            <TrendingUp className="w-3.5 h-3.5 text-[#2E8A73] dark:text-[#56C0A6]" />
                            {formatFcfa(v.totalRevenueXof)}
                          </p>
                          <p className="text-[11px] text-[var(--rm-ink-muted)] tabular-nums">
                            {t('multiVenue.venueStats', {
                              orders: v.ordersCount,
                              alerts: v.lowStocksCount,
                            })}
                          </p>
                        </div>
                        {!isCurrent && (
                          <button
                            type="button"
                            disabled={switchingId === v.restaurantId}
                            onClick={() => handleSwitch(v.restaurantId)}
                            className="px-3 py-1.5 rounded-lg bg-[#1D2623] text-white text-xs font-semibold hover:bg-[#27332F] cursor-pointer disabled:opacity-50"
                          >
                            {switchingId === v.restaurantId ? t('multiVenue.switching') : t('multiVenue.switchBtn')}
                          </button>
                        )}
                      </div>
                    </div>
                  );
                })}
              </div>
            </>
          )
        )}

        {user?.role === 'OWNER' && (
          <div className="border-t border-[var(--rm-border-subtle)] pt-4">
            {!showCreate ? (
              <button
                type="button"
                onClick={() => setShowCreate(true)}
                data-testid="open-create-branch-btn"
                className="inline-flex items-center gap-2 px-4 py-2 rounded-xl bg-[var(--rm-accent)] text-[var(--rm-accent-ink)] text-xs font-semibold hover:brightness-95 cursor-pointer transition-all"
              >
                <Plus className="w-4 h-4" />
                <span>{t('multiVenue.openBranchBtn')}</span>
              </button>
            ) : (
              <form
                onSubmit={handleCreateBranch}
                className="rounded-xl border border-[var(--rm-border)] bg-[var(--rm-surface-muted)] p-4 space-y-3"
              >
                <div className="flex items-center justify-between">
                  <h4 className="text-sm font-bold text-[var(--rm-ink)]">
                    {t('multiVenue.newBranchTitle')}
                  </h4>
                  <button
                    type="button"
                    onClick={() => setShowCreate(false)}
                    className="text-xs text-[var(--rm-ink-muted)] hover:underline cursor-pointer"
                  >
                    {t('multiVenue.cancel')}
                  </button>
                </div>
                <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                  <input
                    type="text"
                    required
                    placeholder={t('multiVenue.namePlaceholder')}
                    value={form.name}
                    onChange={(e) => setForm({ ...form, name: e.target.value })}
                    className="px-3 py-2 rounded-lg border border-[var(--rm-border)] bg-[var(--rm-surface)] text-sm text-[var(--rm-ink)]"
                  />
                  <input
                    type="text"
                    placeholder={t('multiVenue.cityPlaceholder')}
                    value={form.city}
                    onChange={(e) => setForm({ ...form, city: e.target.value })}
                    className="px-3 py-2 rounded-lg border border-[var(--rm-border)] bg-[var(--rm-surface)] text-sm text-[var(--rm-ink)]"
                  />
                  <input
                    type="text"
                    placeholder={t('multiVenue.addressPlaceholder')}
                    value={form.address}
                    onChange={(e) => setForm({ ...form, address: e.target.value })}
                    className="px-3 py-2 rounded-lg border border-[var(--rm-border)] bg-[var(--rm-surface)] text-sm text-[var(--rm-ink)]"
                  />
                  <input
                    type="text"
                    placeholder={t('multiVenue.phonePlaceholder')}
                    value={form.phone}
                    onChange={(e) => setForm({ ...form, phone: e.target.value })}
                    className="px-3 py-2 rounded-lg border border-[var(--rm-border)] bg-[var(--rm-surface)] text-sm text-[var(--rm-ink)]"
                  />
                </div>
                <button
                  type="submit"
                  disabled={creating}
                  className="px-4 py-2 rounded-lg bg-[#2E8A73] text-white text-xs font-semibold hover:bg-[#23725E] cursor-pointer disabled:opacity-50"
                >
                  {creating ? t('multiVenue.creating') : t('multiVenue.createBtn')}
                </button>
              </form>
            )}
          </div>
        )}
      </div>
    </div>
  );
}
