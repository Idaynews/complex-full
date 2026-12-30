import React, { useCallback, useEffect, useMemo, useState } from 'react';
import { useTranslation } from 'react-i18next';
import { Link } from 'react-router-dom';
import {
  ChevronLeft,
  ChevronRight,
  Plus,
  RefreshCw,
} from 'lucide-react';
import { RestaurantLayout } from '../RestaurantLayout';
import { useToast } from '../../components/Toast';
import { apiFetch } from '../../services/api';
import type { HotelRoom, HotelRoomBlock, HotelStay } from '../../shared/hotel';
import { addDaysIsoDate, formatShortDateFr, todayIsoDate } from './hotelUi';
import { HotelRoomPlanningPanel } from './HotelRoomPlanningPanel';

const DAYS_VISIBLE = 14;

export function HotelCalendarPage() {
  const { t } = useTranslation();
  const { notify } = useToast();

  const [startDate, setStartDate] = useState(addDaysIsoDate(todayIsoDate(), -2));
  const [rooms, setRooms] = useState<HotelRoom[]>([]);
  const [stays, setStays] = useState<HotelStay[]>([]);
  const [blocks, setBlocks] = useState<HotelRoomBlock[]>([]);
  const [loading, setLoading] = useState(true);

  const days = useMemo(
    () => Array.from({ length: DAYS_VISIBLE }, (_, i) => addDaysIsoDate(startDate, i)),
    [startDate],
  );
  const endDate = days[days.length - 1];

  const load = useCallback(async () => {
    try {
      setLoading(true);
      const [roomsRes, staysRes, blocksRes] = await Promise.all([
        apiFetch<{ rooms: HotelRoom[] }>('/api/restaurant/hotel/rooms'),
        apiFetch<{ stays: HotelStay[] }>(
          `/api/restaurant/hotel/stays?from=${startDate}&to=${addDaysIsoDate(endDate, 1)}`,
        ),
        apiFetch<{ blocks: HotelRoomBlock[] }>('/api/restaurant/hotel/room-blocks?activeOnly=true'),
      ]);
      setRooms(roomsRes.rooms || []);
      setStays(
        (staysRes.stays || []).filter(
          (s) => s.status === 'RESERVED' || s.status === 'CHECKED_IN' || s.status === 'CHECKED_OUT',
        ),
      );
      setBlocks(blocksRes.blocks || []);
    } catch (err) {
      notify(err instanceof Error ? err.message : t('hotelCalendar.loadError'), 'error');
    } finally {
      setLoading(false);
    }
  }, [startDate, endDate, notify, t]);

  useEffect(() => {
    void load();
  }, [load]);

  return (
    <RestaurantLayout
      title={t('hotelCalendar.title')}
      actions={
        <div className="flex items-center gap-2">
          <div className="inline-flex items-center p-0.5 rounded-lg border border-[var(--rm-border)] bg-[var(--rm-canvas)] no-print">
            <Link
              to="/app/hotel/stays"
              className="px-2.5 py-1 rounded-md text-xs font-medium text-[var(--rm-ink-muted)] hover:text-[var(--rm-ink)] transition-colors"
            >
              {t('hotelCalendar.staysTab')}
            </Link>
            <span className="px-2.5 py-1 rounded-md text-xs font-semibold bg-[var(--rm-surface)] text-[var(--rm-accent)] shadow-[0_1px_2px_rgba(0,0,0,0.04)]">
              {t('hotelCalendar.planningTab')}
            </span>
          </div>
          <button
            type="button"
            onClick={() => void load()}
            className="inline-flex items-center gap-1.5 rounded-xl border border-[var(--rm-border)] bg-[var(--rm-surface)] px-3 py-2 text-xs font-bold text-[var(--rm-ink)] cursor-pointer"
          >
            <RefreshCw className={`w-3.5 h-3.5 ${loading ? 'animate-spin' : ''}`} />
            <span className="hidden sm:inline">{t('hotelCalendar.refresh')}</span>
          </button>
          <Link
            to="/app/hotel/stays?new=1"
            className="inline-flex items-center gap-1.5 rounded-xl bg-[#2E8A73] px-3.5 py-2 text-xs font-bold text-white hover:bg-[#23725E]"
          >
            <Plus className="w-3.5 h-3.5" />
            <span>{t('hotelCalendar.reserve')}</span>
          </Link>
        </div>
      }
    >
      <div className="space-y-4">
        <div className="flex flex-wrap items-center justify-between gap-3 rounded-2xl border border-[var(--rm-border)] bg-[var(--rm-surface)] px-4 py-3">
          <div className="flex items-center gap-2">
            <button
              type="button"
              onClick={() => setStartDate(addDaysIsoDate(startDate, -7))}
              className="rounded-lg border border-[var(--rm-border)] p-1.5 text-[var(--rm-ink)] hover:bg-[var(--rm-surface-soft)] cursor-pointer"
              aria-label={t('hotelCalendar.prevWeek')}
            >
              <ChevronLeft className="w-4 h-4" />
            </button>
            <button
              type="button"
              onClick={() => setStartDate(addDaysIsoDate(todayIsoDate(), -2))}
              className="rounded-lg border border-[var(--rm-border)] px-3 py-1.5 text-xs font-bold text-[var(--rm-ink)] hover:bg-[var(--rm-surface-soft)] cursor-pointer"
            >
              {t('hotelCalendar.today')}
            </button>
            <button
              type="button"
              onClick={() => setStartDate(addDaysIsoDate(startDate, 7))}
              className="rounded-lg border border-[var(--rm-border)] p-1.5 text-[var(--rm-ink)] hover:bg-[var(--rm-surface-soft)] cursor-pointer"
              aria-label={t('hotelCalendar.nextWeek')}
            >
              <ChevronRight className="w-4 h-4" />
            </button>
            <span className="ml-2 text-xs font-bold text-[var(--rm-ink)] tabular-nums">
              {formatShortDateFr(startDate)} → {formatShortDateFr(endDate)}
            </span>
          </div>
        </div>

        <HotelRoomPlanningPanel
          rooms={rooms}
          stays={stays}
          blocks={blocks}
          startDate={startDate}
          daysVisible={DAYS_VISIBLE}
          loading={loading}
          onRefresh={() => void load()}
        />
      </div>
    </RestaurantLayout>
  );
}
