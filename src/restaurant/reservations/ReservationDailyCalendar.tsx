import React, { useMemo } from 'react';
import {
  ChevronLeft,
  ChevronRight,
  Clock,
  MessageCircle,
  Plus,
  Users,
} from 'lucide-react';
import { useTranslation } from 'react-i18next';
import type { DiningTable, Reservation } from '../../types';

export type CalendarServiceWindow = 'ALL' | 'LUNCH' | 'DINNER';

interface ReservationDailyCalendarProps {
  selectedDate: string;
  onChangeDate: (date: string) => void;
  serviceWindow: CalendarServiceWindow;
  onChangeServiceWindow: (window: CalendarServiceWindow) => void;
  tables: DiningTable[];
  reservations: Reservation[];
  canWrite: boolean;
  onSelectReservation: (reservation: Reservation) => void;
  onOpenWhatsappModal: (reservation: Reservation) => void;
  onClickFreeSlot: (tableId: string, hour: number) => void;
}

const SERVICE_RANGES: Record<CalendarServiceWindow, { startHour: number; endHour: number; labelKey: string }> = {
  ALL: { startHour: 9, endHour: 23, labelKey: 'reservationCalendar.windowAll' },
  LUNCH: { startHour: 11, endHour: 16, labelKey: 'reservationCalendar.windowLunch' },
  DINNER: { startHour: 18, endHour: 23, labelKey: 'reservationCalendar.windowDinner' },
};

function addDaysToYmd(ymd: string, delta: number): string {
  const [y, m, d] = ymd.split('-').map(Number);
  const dt = new Date(Date.UTC(y, (m || 1) - 1, (d || 1) + delta));
  return dt.toISOString().slice(0, 10);
}

function formatDayHeading(ymd: string, locale: string): string {
  const [y, m, d] = ymd.split('-').map(Number);
  if (!y || !m || !d) return ymd;
  const dt = new Date(Date.UTC(y, m - 1, d, 12, 0, 0));
  return new Intl.DateTimeFormat(locale, {
    weekday: 'long',
    day: 'numeric',
    month: 'long',
    year: 'numeric',
    timeZone: 'UTC',
  }).format(dt);
}

function getLocalHourMinutes(isoStr: string): { ymd: string; minutesFromMidnight: number } {
  const d = new Date(isoStr);
  if (Number.isNaN(d.getTime())) {
    return { ymd: isoStr.slice(0, 10), minutesFromMidnight: 12 * 60 };
  }
  const y = d.getFullYear();
  const m = String(d.getMonth() + 1).padStart(2, '0');
  const day = String(d.getDate()).padStart(2, '0');
  return {
    ymd: `${y}-${m}-${day}`,
    minutesFromMidnight: d.getHours() * 60 + d.getMinutes(),
  };
}

function getStatusAccent(status: Reservation['status']): string {
  switch (status) {
    case 'CONFIRMED':
      return 'bg-[#2E8A73]/15 border-[#2E8A73]/50 text-[var(--rm-ink)]';
    case 'SEATED':
      return 'bg-[#1D2623] text-white border-[#1D2623] dark:bg-[#1F6F5C] dark:border-[#3BA38A]';
    case 'COMPLETED':
      return 'bg-[var(--rm-surface-muted)] border-[var(--rm-border)] text-[var(--rm-ink-muted)]';
    case 'CANCELLED':
      return 'bg-[#DC2626]/10 border-[#DC2626]/30 text-[var(--rm-ink-muted)] line-through opacity-60';
    case 'PENDING':
    default:
      return 'bg-[#D97706]/15 border-[#D97706]/50 text-[var(--rm-ink)]';
  }
}

export function ReservationDailyCalendar({
  selectedDate,
  onChangeDate,
  serviceWindow,
  onChangeServiceWindow,
  tables,
  reservations,
  canWrite,
  onSelectReservation,
  onOpenWhatsappModal,
  onClickFreeSlot,
}: ReservationDailyCalendarProps) {
  const { t, i18n } = useTranslation();
  const intlLocale = i18n.language?.startsWith('en') ? 'en-US' : 'fr-FR';
  const range = SERVICE_RANGES[serviceWindow];
  const hours = useMemo(
    () =>
      Array.from(
        { length: range.endHour - range.startHour + 1 },
        (_, i) => range.startHour + i,
      ),
    [range.endHour, range.startHour],
  );

  const dayReservations = useMemo(() => {
    return reservations.filter((r) => {
      const local = getLocalHourMinutes(r.reservedAt);
      const isoPrefix = r.reservedAt.slice(0, 10);
      return local.ymd === selectedDate || isoPrefix === selectedDate;
    });
  }, [reservations, selectedDate]);

  const activeDayReservations = useMemo(
    () => dayReservations.filter((r) => r.status !== 'CANCELLED'),
    [dayReservations],
  );

  const metrics = useMemo(() => {
    const totalRes = activeDayReservations.length;
    const totalCovers = activeDayReservations.reduce(
      (sum, r) => sum + Number(r.partySize || 0),
      0,
    );
    const whatsappConfirmed = activeDayReservations.filter(
      (r) => Boolean(r.whatsappConfirmedAt) || r.whatsappLastStatus === 'SENT',
    ).length;
    const unassignedCount = activeDayReservations.filter((r) => !r.tableId).length;
    const totalCapacity = tables.reduce((sum, tbl) => sum + Number(tbl.capacity || 0), 0);
    return {
      totalRes,
      totalCovers,
      whatsappConfirmed,
      unassignedCount,
      totalCapacity,
    };
  }, [activeDayReservations, tables]);

  const byTableId = useMemo(() => {
    const map = new Map<string, Reservation[]>();
    for (const r of dayReservations) {
      const key = r.tableId || '__UNASSIGNED__';
      const bucket = map.get(key) || [];
      bucket.push(r);
      map.set(key, bucket);
    }
    return map;
  }, [dayReservations]);

  const windowStartMin = range.startHour * 60;
  const windowTotalMin = (range.endHour - range.startHour + 1) * 60;
  const todayLocalYmd = useMemo(() => {
    const d = new Date();
    const y = d.getFullYear();
    const m = String(d.getMonth() + 1).padStart(2, '0');
    const day = String(d.getDate()).padStart(2, '0');
    return `${y}-${m}-${day}`;
  }, []);

  const lanes: Array<{ id: string; label: string; sublabel: string }> = useMemo(() => {
    const base = tables.map((tbl) => ({
      id: tbl.id,
      label: tbl.label,
      sublabel: `${tbl.capacity}p · ${tbl.zone}`,
    }));
    const unassigned = byTableId.get('__UNASSIGNED__') || [];
    if (unassigned.length > 0 || tables.length === 0) {
      return [
        {
          id: '__UNASSIGNED__',
          label: t('reservationCalendar.unassignedLane'),
          sublabel: t('reservationCalendar.pendingSublabel', { count: unassigned.length }),
        },
        ...base,
      ];
    }
    return base;
  }, [tables, byTableId, t]);

  return (
    <div className="space-y-4" data-testid="reservation-daily-calendar">
      {/* Date & Service controls */}
      <div className="bg-[var(--rm-surface)] rounded-xl border border-[var(--rm-border)] p-4 flex flex-col xl:flex-row xl:items-center justify-between gap-4">
        <div className="flex flex-wrap items-center gap-2">
          <button
            type="button"
            onClick={() => onChangeDate(addDaysToYmd(selectedDate, -1))}
            aria-label={t('reservationCalendar.prevDayAria')}
            className="p-2 rounded-lg border border-[var(--rm-border)] text-[var(--rm-ink)] hover:border-[#1F6F5C] cursor-pointer"
          >
            <ChevronLeft className="w-4 h-4" />
          </button>
          <input
            type="date"
            value={selectedDate}
            onChange={(e) => {
              if (e.target.value) onChangeDate(e.target.value);
            }}
            className="px-3 py-1.5 rounded-lg border border-[var(--rm-border-input)] bg-[var(--rm-surface)] text-[var(--rm-ink)] text-xs font-semibold tabular-nums"
          />
          <button
            type="button"
            onClick={() => onChangeDate(addDaysToYmd(selectedDate, 1))}
            aria-label={t('reservationCalendar.nextDayAria')}
            className="p-2 rounded-lg border border-[var(--rm-border)] text-[var(--rm-ink)] hover:border-[#1F6F5C] cursor-pointer"
          >
            <ChevronRight className="w-4 h-4" />
          </button>
          <button
            type="button"
            onClick={() => onChangeDate(todayLocalYmd)}
            className={`px-3 py-1.5 rounded-lg text-xs font-semibold cursor-pointer ${
              selectedDate === todayLocalYmd
                ? 'bg-[#1D2623] dark:bg-[#1F6F5C] text-white'
                : 'border border-[var(--rm-border)] text-[var(--rm-ink)] hover:border-[#1F6F5C]'
            }`}
          >
            {t('reservationCalendar.today')}
          </button>
          <span className="ml-1 text-sm font-bold text-[var(--rm-ink)] capitalize">
            {formatDayHeading(selectedDate, intlLocale)}
          </span>
        </div>

        <div className="flex flex-wrap items-center gap-1.5">
          {(Object.keys(SERVICE_RANGES) as CalendarServiceWindow[]).map((key) => (
            <button
              key={key}
              type="button"
              onClick={() => onChangeServiceWindow(key)}
              className={`px-3 py-1.5 rounded-lg text-xs font-semibold cursor-pointer ${
                serviceWindow === key
                  ? 'bg-[#1D2623] dark:bg-[#1F6F5C] text-white'
                  : 'border border-[var(--rm-border)] text-[var(--rm-ink-muted)] hover:text-[var(--rm-ink)]'
              }`}
            >
              {t(SERVICE_RANGES[key].labelKey)}
            </button>
          ))}
        </div>
      </div>

      {/* Daily Occupancy Summary */}
      <div className="grid grid-cols-2 lg:grid-cols-4 gap-3">
        <div className="bg-[var(--rm-surface)] rounded-xl border border-[var(--rm-border)] p-4">
          <p className="text-[11px] font-semibold uppercase tracking-wide text-[var(--rm-ink-muted)]">
            {t('reservationCalendar.activeReservations')}
          </p>
          <p className="mt-1 text-2xl font-extrabold text-[var(--rm-ink)] tabular-nums">
            {metrics.totalRes}
          </p>
          <p className="text-[11px] text-[var(--rm-ink-muted)] mt-0.5">
            {metrics.unassignedCount > 0
              ? t('reservationCalendar.unassignedCount', { count: metrics.unassignedCount })
              : t('reservationCalendar.allAssigned')}
          </p>
        </div>

        <div className="bg-[var(--rm-surface)] rounded-xl border border-[var(--rm-border)] p-4">
          <p className="text-[11px] font-semibold uppercase tracking-wide text-[var(--rm-ink-muted)]">
            {t('reservationCalendar.expectedCovers')}
          </p>
          <p className="mt-1 text-2xl font-extrabold text-[var(--rm-ink)] tabular-nums">
            {metrics.totalCovers}
          </p>
          <p className="text-[11px] text-[var(--rm-ink-muted)] mt-0.5 tabular-nums">
            {t('reservationCalendar.roomCapacity', { count: metrics.totalCapacity })}
          </p>
        </div>

        <div className="bg-[var(--rm-surface)] rounded-xl border border-[var(--rm-border)] p-4">
          <p className="text-[11px] font-semibold uppercase tracking-wide text-[var(--rm-ink-muted)]">
            {t('reservationCalendar.whatsappConfirmations')}
          </p>
          <p className="mt-1 text-2xl font-extrabold text-[#16A34A] tabular-nums">
            {metrics.whatsappConfirmed} / {metrics.totalRes}
          </p>
          <p className="text-[11px] text-[var(--rm-ink-muted)] mt-0.5">
            {t('reservationCalendar.notificationsTracked')}
          </p>
        </div>

        <div className="bg-[var(--rm-surface)] rounded-xl border border-[var(--rm-border)] p-4 flex flex-col justify-between">
          <p className="text-[11px] font-semibold uppercase tracking-wide text-[var(--rm-ink-muted)]">
            {t('reservationCalendar.quickLegend')}
          </p>
          <div className="text-[11px] text-[var(--rm-ink-muted)] space-y-1 mt-1">
            <p className="text-[#D97706] font-semibold">{t('reservationCalendar.legendPending')}</p>
            <p className="text-[#2E8A73] dark:text-[#56C0A6] font-semibold">{t('reservationCalendar.legendConfirmed')}</p>
            <p className="text-[var(--rm-ink)] font-semibold">{t('reservationCalendar.legendSeated')}</p>
          </div>
        </div>
      </div>

      {/* Hourly Timeline Matrix */}
      <div className="bg-[var(--rm-surface)] rounded-xl border border-[var(--rm-border)] overflow-hidden">
        <div className="overflow-x-auto">
          <div className="min-w-[820px]">
            {/* Header row */}
            <div className="flex border-b border-[var(--rm-border)] bg-[var(--rm-surface-muted)]">
              <div className="w-44 shrink-0 px-4 py-2.5 text-xs font-bold text-[var(--rm-ink)] border-r border-[var(--rm-border)]">
                {t('reservationCalendar.tableRoomHeader')}
              </div>
              <div
                className="flex-1 grid"
                style={{ gridTemplateColumns: `repeat(${hours.length}, minmax(0, 1fr))` }}
              >
                {hours.map((h) => (
                  <div
                    key={h}
                    className="px-1.5 py-2.5 text-center text-[11px] font-semibold text-[var(--rm-ink-muted)] border-r border-[var(--rm-border-subtle)] last:border-r-0 tabular-nums"
                  >
                    {String(h).padStart(2, '0')}{t('reservationCalendar.hourSuffix')}
                  </div>
                ))}
              </div>
            </div>

            {/* Table lanes */}
            {lanes.length === 0 ? (
              <div className="p-8 text-center text-xs text-[var(--rm-ink-muted)]">
                {t('reservationCalendar.noTablesConfigured')}
              </div>
            ) : (
              <div className="divide-y divide-[var(--rm-border-subtle)]">
                {lanes.map((lane) => {
                  const laneItems = byTableId.get(lane.id) || [];
                  return (
                    <div key={lane.id} className="flex min-h-[56px]">
                      <div className="w-44 shrink-0 px-4 py-2 border-r border-[var(--rm-border)] flex flex-col justify-center bg-[var(--rm-surface)]">
                        <span className="text-xs font-bold text-[var(--rm-ink)] truncate">
                          {lane.label}
                        </span>
                        <span className="text-[11px] text-[var(--rm-ink-muted)] truncate">
                          {lane.sublabel}
                        </span>
                      </div>

                      <div className="flex-1 relative">
                        {/* Clickable hour cells */}
                        <div
                          className="grid h-full min-h-[56px]"
                          style={{
                            gridTemplateColumns: `repeat(${hours.length}, minmax(0, 1fr))`,
                          }}
                        >
                          {hours.map((h) => (
                            <button
                              key={h}
                              type="button"
                              disabled={!canWrite || lane.id === '__UNASSIGNED__'}
                              onClick={() => onClickFreeSlot(lane.id, h)}
                              title={
                                canWrite && lane.id !== '__UNASSIGNED__'
                                  ? t('reservationCalendar.bookSlotTitle', {
                                      label: lane.label,
                                      hour: String(h).padStart(2, '0'),
                                    })
                                  : undefined
                              }
                              className="h-full min-h-[56px] border-r border-[var(--rm-border-subtle)] last:border-r-0 hover:bg-[#1F6F5C]/5 transition-colors flex items-center justify-center group disabled:hover:bg-transparent cursor-pointer disabled:cursor-default"
                            >
                              {canWrite && lane.id !== '__UNASSIGNED__' && (
                                <Plus className="w-3 h-3 text-[#1F6F5C] dark:text-[#56C0A6] opacity-0 group-hover:opacity-70 transition-opacity" />
                              )}
                            </button>
                          ))}
                        </div>

                        {/* Positioned reservation blocks */}
                        {laneItems.map((res) => {
                          const { minutesFromMidnight } = getLocalHourMinutes(res.reservedAt);
                          const duration = Math.max(30, Number(res.durationMinutes || 120));
                          const itemEnd = minutesFromMidnight + duration;
                          const visibleStart = Math.max(minutesFromMidnight, windowStartMin);
                          const visibleEnd = Math.min(
                            itemEnd,
                            windowStartMin + windowTotalMin,
                          );
                          if (visibleEnd <= visibleStart) return null;

                          const leftPct =
                            ((visibleStart - windowStartMin) / windowTotalMin) * 100;
                          const widthPct = Math.max(
                            6,
                            ((visibleEnd - visibleStart) / windowTotalMin) * 100,
                          );
                          const timeLabel = `${String(
                            Math.floor(minutesFromMidnight / 60),
                          ).padStart(2, '0')}h${String(minutesFromMidnight % 60).padStart(
                            2,
                            '0',
                          )}`;
                          const waConfirmed =
                            Boolean(res.whatsappConfirmedAt) ||
                            res.whatsappLastStatus === 'SENT';

                          return (
                            <div
                              key={res.id}
                              style={{
                                left: `calc(${leftPct}% + 2px)`,
                                width: `calc(${widthPct}% - 4px)`,
                              }}
                              className={`absolute top-1.5 bottom-1.5 rounded-lg border px-2 py-1 flex items-center justify-between gap-1.5 overflow-hidden text-left shadow-xs ${getStatusAccent(
                                res.status,
                              )}`}
                            >
                              <button
                                type="button"
                                onClick={() => onSelectReservation(res)}
                                className="min-w-0 flex-1 text-left cursor-pointer"
                              >
                                <p className="text-[11px] font-bold truncate leading-tight">
                                  {res.customerName}
                                </p>
                                <p className="text-[10px] opacity-80 truncate tabular-nums flex items-center gap-1.5">
                                  <span className="inline-flex items-center gap-0.5">
                                    <Clock className="w-2.5 h-2.5" />
                                    {timeLabel}
                                  </span>
                                  <span>·</span>
                                  <span className="inline-flex items-center gap-0.5">
                                    <Users className="w-2.5 h-2.5" />
                                    {res.partySize}p
                                  </span>
                                  {waConfirmed && (
                                    <>
                                      <span>·</span>
                                      <span className="font-bold text-[#16A34A]">WA ✓</span>
                                    </>
                                  )}
                                </p>
                              </button>
                              {canWrite && res.status !== 'CANCELLED' && (
                                <button
                                  type="button"
                                  onClick={(e) => {
                                    e.stopPropagation();
                                    onOpenWhatsappModal(res);
                                  }}
                                  title={t('reservationCalendar.whatsappConfirmTitle')}
                                  className="shrink-0 p-1 rounded hover:bg-[#25D366]/20 text-[#25D366] cursor-pointer"
                                >
                                  <MessageCircle className="w-3.5 h-3.5" />
                                </button>
                              )}
                            </div>
                          );
                        })}
                      </div>
                    </div>
                  );
                })}
              </div>
            )}
          </div>
        </div>
      </div>
    </div>
  );
}
