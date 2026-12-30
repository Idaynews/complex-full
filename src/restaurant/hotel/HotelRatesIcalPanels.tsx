import React, { useCallback, useEffect, useState } from 'react';
import { useTranslation } from 'react-i18next';
import {
  CalendarSync,
  Copy,
  Plus,
  QrCode,
  RefreshCw,
  Tag,
  Trash2,
} from 'lucide-react';
import { apiFetch } from '../../services/api';
import { useAuth } from '../../app/providers/AuthProvider';
import { useToast } from '../../components/Toast';
import { ConfirmDialog } from '../../components/ConfirmDialog';
import {
  HOTEL_RATE_RULE_TYPE_LABELS,
  type HotelIcalFeed,
  type HotelIcalProvider,
  type HotelRateModifierType,
  type HotelRateRule,
  type HotelRateRuleType,
  type HotelRoom,
  type HotelRoomType,
} from '../../shared/hotel';

export function DynamicRatesPanel({
  roomTypes,
  canManage,
}: {
  roomTypes: HotelRoomType[];
  canManage: boolean;
}) {
  const { t } = useTranslation();
  const { notify } = useToast();
  const [rules, setRules] = useState<HotelRateRule[]>([]);
  const [form, setForm] = useState({
    name: '',
    ruleType: 'SEASON' as HotelRateRuleType,
    roomTypeId: '',
    startDate: '',
    endDate: '',
    minNights: 1,
    promoCode: '',
    modifierType: 'PERCENT' as HotelRateModifierType,
    modifierValue: 15,
  });
  const [confirmDeleteRule, setConfirmDeleteRule] = useState<HotelRateRule | null>(null);
  const [deletingRule, setDeletingRule] = useState(false);

  const load = useCallback(async () => {
    try {
      const res = await apiFetch<{ rules: HotelRateRule[] }>('/api/restaurant/hotel/rate-rules');
      setRules(res.rules || []);
    } catch {
      // ignore
    }
  }, []);

  useEffect(() => {
    void load();
  }, [load]);

  const handleCreate = async (e: React.FormEvent) => {
    e.preventDefault();
    try {
      await apiFetch('/api/restaurant/hotel/rate-rules', {
        method: 'POST',
        body: JSON.stringify({
          ...form,
          roomTypeId: form.roomTypeId || null,
          startDate: form.startDate || null,
          endDate: form.endDate || null,
          modifierValue: Number(form.modifierValue),
          minNights: Number(form.minNights || 1),
        }),
      });
      notify(t('hotelRatesIcal.ruleCreated'), 'success');
      setForm({ ...form, name: '', promoCode: '' });
      await load();
    } catch (err) {
      notify(err instanceof Error ? err.message : t('hotelRatesIcal.ruleCreateError'), 'error');
    }
  };

  const handleDelete = async () => {
    if (!confirmDeleteRule) return;
    setDeletingRule(true);
    try {
      await apiFetch(`/api/restaurant/hotel/rate-rules/${confirmDeleteRule.id}`, { method: 'DELETE' });
      notify(t('hotelRatesIcal.ruleDeleted'), 'info');
      setConfirmDeleteRule(null);
      await load();
    } catch (err) {
      notify(err instanceof Error ? err.message : t('hotelRatesIcal.ruleDeleteError'), 'error');
    } finally {
      setDeletingRule(false);
    }
  };

  return (
    <div className="space-y-4">
      {canManage && (
        <form
          onSubmit={handleCreate}
          className="rounded-2xl border border-[var(--rm-border)] bg-[var(--rm-surface)] p-4 grid grid-cols-1 md:grid-cols-6 gap-2.5 text-xs"
        >
          <input
            required
            placeholder={t('hotelRatesIcal.ruleNamePlaceholder')}
            value={form.name}
            onChange={(e) => setForm({ ...form, name: e.target.value })}
            className="md:col-span-2 rounded-xl border border-[var(--rm-border)] bg-[var(--rm-bg)] px-3 py-2"
          />
          <select
            value={form.ruleType}
            onChange={(e) => setForm({ ...form, ruleType: e.target.value as HotelRateRuleType })}
            className="rounded-xl border border-[var(--rm-border)] bg-[var(--rm-bg)] px-2.5 py-2"
          >
            {Object.entries(HOTEL_RATE_RULE_TYPE_LABELS).map(([k, v]) => (
              <option key={k} value={k}>
                {t(`hotelEnums.rateRuleType.${k}`, { defaultValue: v })}
              </option>
            ))}
          </select>
          <select
            value={form.modifierType}
            onChange={(e) =>
              setForm({ ...form, modifierType: e.target.value as HotelRateModifierType })
            }
            className="rounded-xl border border-[var(--rm-border)] bg-[var(--rm-bg)] px-2.5 py-2"
          >
            <option value="PERCENT">{t('hotelRatesIcal.percent')}</option>
            <option value="FIXED_DELTA">{t('hotelRatesIcal.fixedDelta')}</option>
          </select>
          <input
            type="number"
            value={form.modifierValue}
            onChange={(e) => setForm({ ...form, modifierValue: Number(e.target.value || 0) })}
            placeholder="+15 / -10"
            className="rounded-xl border border-[var(--rm-border)] bg-[var(--rm-bg)] px-3 py-2"
          />
          <div className="flex items-center gap-1.5">
            <button
              type="button"
              onClick={() =>
                setForm({
                  name: '',
                  ruleType: 'SEASON',
                  roomTypeId: '',
                  startDate: '',
                  endDate: '',
                  minNights: 1,
                  promoCode: '',
                  modifierType: 'PERCENT',
                  modifierValue: 15,
                })
              }
              className="rounded-xl border border-[var(--rm-border)] bg-[var(--rm-surface)] px-2.5 py-2 font-medium text-[var(--rm-ink-muted)] hover:text-[var(--rm-ink)] hover:bg-[var(--rm-surface-hover)] cursor-pointer transition-colors whitespace-nowrap"
            >
              {t('hotelRatesIcal.cancel')}
            </button>
            <button
              type="submit"
              className="flex-1 inline-flex items-center justify-center gap-1 rounded-xl bg-[#2E8A73] px-3 py-2 font-bold text-white cursor-pointer"
            >
              <Plus className="w-3.5 h-3.5" /> {t('hotelRatesIcal.create')}
            </button>
          </div>

          <select
            value={form.roomTypeId}
            onChange={(e) => setForm({ ...form, roomTypeId: e.target.value })}
            className="rounded-xl border border-[var(--rm-border)] bg-[var(--rm-bg)] px-2.5 py-1.5"
          >
            <option value="">{t('hotelRatesIcal.allTypes')}</option>
            {roomTypes.map((rt) => (
              <option key={rt.id} value={rt.id}>
                {rt.name}
              </option>
            ))}
          </select>
          <input
            type="date"
            value={form.startDate}
            onChange={(e) => setForm({ ...form, startDate: e.target.value })}
            className="rounded-xl border border-[var(--rm-border)] bg-[var(--rm-bg)] px-2.5 py-1.5"
          />
          <input
            type="date"
            value={form.endDate}
            onChange={(e) => setForm({ ...form, endDate: e.target.value })}
            className="rounded-xl border border-[var(--rm-border)] bg-[var(--rm-bg)] px-2.5 py-1.5"
          />
          <input
            type="number"
            min={1}
            value={form.minNights}
            onChange={(e) => setForm({ ...form, minNights: Number(e.target.value || 1) })}
            placeholder={t('hotelRatesIcal.minNightsPlaceholder')}
            className="rounded-xl border border-[var(--rm-border)] bg-[var(--rm-bg)] px-2.5 py-1.5"
          />
          <input
            placeholder={t('hotelRatesIcal.promoPlaceholder')}
            value={form.promoCode}
            onChange={(e) => setForm({ ...form, promoCode: e.target.value.toUpperCase() })}
            className="md:col-span-2 rounded-xl border border-[var(--rm-border)] bg-[var(--rm-bg)] px-2.5 py-1.5 font-mono"
          />
        </form>
      )}

      <div className="rounded-2xl border border-[var(--rm-border)] bg-[var(--rm-surface)] divide-y divide-[var(--rm-border)]">
        {rules.length === 0 ? (
          <div className="p-8 text-center text-xs text-[var(--rm-ink-muted)]">
            <Tag className="w-6 h-6 mx-auto mb-2 opacity-40" />
            {t('hotelRatesIcal.emptyRules')}
          </div>
        ) : (
          rules.map((r) => (
            <div key={r.id} className="flex flex-wrap items-center justify-between gap-3 p-4 text-xs">
              <div>
                <div className="font-extrabold">
                  {r.name}{' '}
                  <span className="ml-1.5 rounded bg-[#2E8A73]/15 px-1.5 py-0.5 text-[10px] text-[#1B5B4B] dark:text-[#56C0A6]">
                    {t(`hotelEnums.rateRuleType.${r.ruleType}`, { defaultValue: HOTEL_RATE_RULE_TYPE_LABELS[r.ruleType] })}
                  </span>
                  {r.promoCode && (
                    <span className="ml-1.5 rounded bg-amber-500/15 px-1.5 py-0.5 text-[10px] font-mono text-amber-700">
                      {r.promoCode}
                    </span>
                  )}
                </div>
                <div className="text-[11px] text-[var(--rm-ink-muted)]">
                  {r.modifierValue > 0 ? '+' : ''}
                  {r.modifierValue}
                  {r.modifierType === 'PERCENT' ? '%' : ' FCFA'} •{' '}
                  {r.roomTypeName || t('hotelRatesIcal.allCategories')}
                  {r.startDate || r.endDate ? ` • ${r.startDate || '…'} → ${r.endDate || '…'}` : ''}
                </div>
              </div>
              {canManage && (
                <button
                  type="button"
                  onClick={() => setConfirmDeleteRule(r)}
                  aria-label={t('hotelRatesIcal.deleteRuleAria')}
                  className="rounded-lg border border-rose-200 p-1.5 text-rose-600 cursor-pointer"
                >
                  <Trash2 className="w-3.5 h-3.5" />
                </button>
              )}
            </div>
          ))
        )}
      </div>

      <ConfirmDialog
        open={Boolean(confirmDeleteRule)}
        title={t('hotelRatesIcal.deleteRuleTitle')}
        description={
          confirmDeleteRule
            ? t('hotelRatesIcal.deleteRuleDesc', { name: confirmDeleteRule.name })
            : ''
        }
        confirmLabel={t('hotelRatesIcal.deleteConfirm')}
        busy={deletingRule}
        onCancel={() => setConfirmDeleteRule(null)}
        onConfirm={() => void handleDelete()}
      />
    </div>
  );
}

export function IcalSyncPanel({
  rooms,
  canManage,
}: {
  rooms: HotelRoom[];
  canManage: boolean;
}) {
  const { t } = useTranslation();
  const { user } = useAuth();
  const { notify } = useToast();
  const [feeds, setFeeds] = useState<HotelIcalFeed[]>([]);
  const [form, setForm] = useState({
    roomId: rooms[0]?.id || '',
    provider: 'BOOKING' as HotelIcalProvider,
    feedUrl: '',
  });
  const [syncingId, setSyncingId] = useState<string | null>(null);

  const load = useCallback(async () => {
    try {
      const res = await apiFetch<{ feeds: HotelIcalFeed[] }>('/api/restaurant/hotel/ical-feeds');
      setFeeds(res.feeds || []);
    } catch {
      // ignore
    }
  }, []);

  useEffect(() => {
    void load();
  }, [load]);

  useEffect(() => {
    if (!form.roomId && rooms[0]?.id) setForm((p) => ({ ...p, roomId: rooms[0].id }));
  }, [rooms, form.roomId]);

  const copyText = (text: string, label: string) => {
    void navigator.clipboard.writeText(text).then(() => notify(t('hotelRatesIcal.copied', { label }), 'success'));
  };

  const handleAdd = async (e: React.FormEvent) => {
    e.preventDefault();
    try {
      await apiFetch('/api/restaurant/hotel/ical-feeds', {
        method: 'POST',
        body: JSON.stringify(form),
      });
      notify(t('hotelRatesIcal.feedCreated'), 'success');
      setForm((p) => ({ ...p, feedUrl: '' }));
      await load();
    } catch (err) {
      notify(err instanceof Error ? err.message : t('hotelRatesIcal.feedCreateError'), 'error');
    }
  };

  const handleSync = async (id: string) => {
    try {
      setSyncingId(id);
      const res = await apiFetch<{ imported: number; skipped: number }>(
        `/api/restaurant/hotel/ical-feeds/${id}/sync`,
        { method: 'POST' },
      );
      notify(t('hotelRatesIcal.syncDone', { imported: res.imported, skipped: res.skipped }), 'success');
      await load();
    } catch (err) {
      notify(err instanceof Error ? err.message : t('hotelRatesIcal.syncError'), 'error');
    } finally {
      setSyncingId(null);
    }
  };

  const slug = user?.restaurantSlug || 'hotel';
  const origin = typeof window !== 'undefined' ? window.location.origin : '';

  return (
    <div className="space-y-4">
      <div className="rounded-2xl border border-[#2E8A73]/30 bg-[#2E8A73]/5 p-4 text-xs flex flex-wrap items-center justify-between gap-3">
        <div>
          <div className="font-extrabold text-[var(--rm-ink)]">
            {t('hotelRatesIcal.portalTitle')}
          </div>
          <div className="text-[var(--rm-ink-muted)] font-mono">
            {origin}/hotel/{slug}
          </div>
        </div>
        <button
          type="button"
          onClick={() => copyText(`${origin}/hotel/${slug}`, t('hotelRatesIcal.bookingLinkLabel'))}
          className="inline-flex items-center gap-1.5 rounded-xl bg-[#2E8A73] px-3 py-1.5 font-bold text-white"
        >
          <Copy className="w-3.5 h-3.5" /> {t('hotelRatesIcal.copyPublicLink')}
        </button>
      </div>

      {canManage && (
        <form
          onSubmit={handleAdd}
          className="rounded-2xl border border-[var(--rm-border)] bg-[var(--rm-surface)] p-4 grid grid-cols-1 md:grid-cols-5 gap-2.5 text-xs"
        >
          <select
            value={form.roomId}
            onChange={(e) => setForm({ ...form, roomId: e.target.value })}
            className="rounded-xl border border-[var(--rm-border)] bg-[var(--rm-bg)] px-2.5 py-2"
          >
            {rooms.map((r) => (
              <option key={r.id} value={r.id}>
                {t('hotelRatesIcal.roomShort', { number: r.number })}
              </option>
            ))}
          </select>
          <select
            value={form.provider}
            onChange={(e) => setForm({ ...form, provider: e.target.value as HotelIcalProvider })}
            className="rounded-xl border border-[var(--rm-border)] bg-[var(--rm-bg)] px-2.5 py-2"
          >
            <option value="BOOKING">Booking.com</option>
            <option value="AIRBNB">Airbnb</option>
            <option value="EXPEDIA">Expedia</option>
            <option value="OTHER">{t('hotelRatesIcal.otherOta')}</option>
          </select>
          <input
            placeholder={t('hotelRatesIcal.feedUrlPlaceholder')}
            value={form.feedUrl}
            onChange={(e) => setForm({ ...form, feedUrl: e.target.value })}
            className="md:col-span-2 rounded-xl border border-[var(--rm-border)] bg-[var(--rm-bg)] px-3 py-2"
          />
          <div className="flex items-center gap-1.5">
            <button
              type="button"
              onClick={() => setForm((p) => ({ ...p, provider: 'BOOKING', feedUrl: '' }))}
              className="rounded-xl border border-[var(--rm-border)] bg-[var(--rm-surface)] px-2.5 py-2 font-medium text-[var(--rm-ink-muted)] hover:text-[var(--rm-ink)] hover:bg-[var(--rm-surface-hover)] cursor-pointer transition-colors whitespace-nowrap"
            >
              {t('hotelRatesIcal.cancel')}
            </button>
            <button
              type="submit"
              className="flex-1 inline-flex items-center justify-center gap-1 rounded-xl bg-[#2E8A73] px-3 py-2 font-bold text-white cursor-pointer whitespace-nowrap"
            >
              <CalendarSync className="w-3.5 h-3.5" /> {t('hotelRatesIcal.linkIcal')}
            </button>
          </div>
        </form>
      )}

      <div className="rounded-2xl border border-[var(--rm-border)] bg-[var(--rm-surface)] divide-y divide-[var(--rm-border)]">
        {feeds.length === 0 ? (
          <div className="p-6 text-center text-xs text-[var(--rm-ink-muted)]">
            {t('hotelRatesIcal.emptyFeeds')}
          </div>
        ) : (
          feeds.map((f) => {
            const exportUrl = `${origin}/api/public/hotel/ical/${f.exportToken}.ics`;
            return (
              <div key={f.id} className="flex flex-wrap items-center justify-between gap-3 p-4 text-xs">
                <div>
                  <div className="font-extrabold">
                    {t('hotelRatesIcal.roomShort', { number: f.roomNumber })} — {f.provider}
                  </div>
                  <div className="text-[11px] text-[var(--rm-ink-muted)]">
                    {f.lastSyncStatus || t('hotelRatesIcal.pending')}
                  </div>
                </div>
                <div className="flex items-center gap-2">
                  <button
                    type="button"
                    onClick={() => copyText(exportUrl, t('hotelRatesIcal.exportUrlLabel'))}
                    className="inline-flex items-center gap-1 rounded-lg border border-[var(--rm-border)] px-2.5 py-1.5 font-bold"
                  >
                    <Copy className="w-3 h-3" /> {t('hotelRatesIcal.exportIcs')}
                  </button>
                  {canManage && f.feedUrl && (
                    <button
                      type="button"
                      disabled={syncingId === f.id}
                      onClick={() => void handleSync(f.id)}
                      className="inline-flex items-center gap-1 rounded-lg bg-sky-600 px-2.5 py-1.5 font-bold text-white"
                    >
                      <RefreshCw className={`w-3 h-3 ${syncingId === f.id ? 'animate-spin' : ''}`} />
                      {t('hotelRatesIcal.sync')}
                    </button>
                  )}
                </div>
              </div>
            );
          })
        )}
      </div>

      {/* Liens QR Code en chambre */}
      <div className="rounded-2xl border border-[var(--rm-border)] bg-[var(--rm-surface)] p-4 space-y-2.5 text-xs">
        <div className="flex flex-wrap items-center justify-between gap-2">
          <div className="flex items-center gap-2 font-extrabold">
            <QrCode className="w-4 h-4 text-[#2E8A73] dark:text-[#56C0A6]" />
            <span>{t('hotelRatesIcal.qrLinksTitle')}</span>
          </div>
          <span className="text-[11px] text-[var(--rm-ink-muted)]">
            {t('hotelRatesIcal.qrLinksHint')}
          </span>
        </div>
        <div className="grid grid-cols-1 sm:grid-cols-2 md:grid-cols-3 gap-2">
          {rooms.map((r) => {
            const roomUrl = `${origin}/hotel/${encodeURIComponent(slug)}/room/${encodeURIComponent(r.number)}`;
            return (
              <button
                key={r.id}
                type="button"
                onClick={() => copyText(roomUrl, t('hotelRatesIcal.qrLinkLabel', { number: r.number }))}
                className="flex items-center justify-between rounded-xl border border-[var(--rm-border)] px-3 py-2 hover:bg-[var(--rm-surface-muted)] cursor-pointer"
              >
                <span className="font-bold">{t('hotelRatesIcal.roomShort', { number: r.number })}</span>
                <Copy className="w-3.5 h-3.5 text-[#2E8A73] dark:text-[#56C0A6]" />
              </button>
            );
          })}
        </div>
      </div>
    </div>
  );
}
