import React, { useMemo, useState } from 'react';
import { useTranslation } from 'react-i18next';
import { Link, useNavigate } from 'react-router-dom';
import { Lock, ShieldOff, X } from 'lucide-react';
import { useAuth } from '../../app/providers/AuthProvider';
import { useToast } from '../../components/Toast';
import { apiFetch } from '../../services/api';
import { formatFcfa } from '../../utils/format';
import {
  HOTEL_BOARD_PLAN_SHORT,
  HOTEL_STAY_STATUS_LABELS,
  type HotelRoom,
  type HotelRoomBlock,
  type HotelStay,
} from '../../shared/hotel';
import { addDaysIsoDate, formatShortDateFr, todayIsoDate } from './hotelUi';

interface HotelRoomPlanningPanelProps {
  rooms: HotelRoom[];
  stays: HotelStay[];
  blocks: HotelRoomBlock[];
  startDate: string;
  daysVisible?: number;
  loading?: boolean;
  onRefresh: () => void;
}

export function HotelRoomPlanningPanel({
  rooms,
  stays,
  blocks,
  startDate,
  daysVisible = 14,
  loading = false,
  onRefresh,
}: HotelRoomPlanningPanelProps) {
  const { t, i18n } = useTranslation();
  const locale = i18n.language.startsWith('en') ? 'en-US' : 'fr-FR';
  const navigate = useNavigate();
  const { can } = useAuth();
  const { notify } = useToast();
  const canWrite = can('hotel:write');

  const [blockModalOpen, setBlockModalOpen] = useState(false);
  const [blockForm, setBlockForm] = useState({
    roomId: '',
    startDate: todayIsoDate(),
    endDate: addDaysIsoDate(todayIsoDate(), 2),
    reason: t('hotelPlanning.defaultBlockReason'),
  });
  const [busy, setBusy] = useState(false);

  const days = useMemo(
    () => Array.from({ length: daysVisible }, (_, i) => addDaysIsoDate(startDate, i)),
    [startDate, daysVisible],
  );
  const today = todayIsoDate();

  const stayForCell = (roomId: string, day: string): HotelStay | undefined =>
    stays.find(
      (s) => s.roomId === roomId && s.checkInDate <= day && s.checkOutDate > day,
    );

  const blockForCell = (roomId: string, day: string): HotelRoomBlock | undefined =>
    blocks.find(
      (b) =>
        b.roomId === roomId &&
        b.status === 'ACTIVE' &&
        b.startDate <= day &&
        b.endDate > day,
    );

  const barStyle = (stay: HotelStay) => {
    if (stay.status === 'CHECKED_IN') {
      return 'bg-[#2E8A73] text-white border-[#23725E]';
    }
    if (stay.status === 'RESERVED') {
      return 'bg-sky-500 text-white border-sky-600';
    }
    return 'bg-slate-400 text-white border-slate-500';
  };

  const weekdayShort = (iso: string) => {
    const dt = new Date(`${iso}T00:00:00Z`);
    return dt.toLocaleDateString(locale, { weekday: 'short', timeZone: 'UTC' }).slice(0, 3);
  };

  const handleCreateBlock = async (e: React.FormEvent) => {
    e.preventDefault();
    try {
      setBusy(true);
      await apiFetch<{ block: HotelRoomBlock }>('/api/restaurant/hotel/room-blocks', {
        method: 'POST',
        body: JSON.stringify(blockForm),
      });
      notify(t('hotelPlanning.blockSuccess'), 'success');
      setBlockModalOpen(false);
      onRefresh();
    } catch (err) {
      notify(err instanceof Error ? err.message : t('hotelPlanning.blockError'), 'error');
    } finally {
      setBusy(false);
    }
  };

  const handleReleaseBlock = async (block: HotelRoomBlock) => {
    try {
      setBusy(true);
      await apiFetch(`/api/restaurant/hotel/room-blocks/${block.id}/release`, {
        method: 'POST',
      });
      notify(t('hotelPlanning.releaseSuccess'), 'success');
      onRefresh();
    } catch (err) {
      notify(err instanceof Error ? err.message : t('hotelPlanning.releaseError'), 'error');
    } finally {
      setBusy(false);
    }
  };

  const openBlockModal = (roomId?: string, day?: string) => {
    const baseStart = day || todayIsoDate();
    setBlockForm({
      roomId: roomId || rooms[0]?.id || '',
      startDate: baseStart,
      endDate: addDaysIsoDate(baseStart, 2),
      reason: t('hotelPlanning.defaultBlockReason'),
    });
    setBlockModalOpen(true);
  };

  return (
    <div className="space-y-3">
      {canWrite && rooms.length > 0 && (
        <div className="flex flex-wrap items-center justify-between gap-2">
          <div className="flex flex-wrap items-center gap-3 text-[11px] font-semibold text-[var(--rm-ink-muted)]">
            <span className="inline-flex items-center gap-1.5">
              <span className="h-2.5 w-2.5 rounded-sm bg-[#2E8A73]" />
              {t('hotelPlanning.legendCheckedIn')}
            </span>
            <span className="inline-flex items-center gap-1.5">
              <span className="h-2.5 w-2.5 rounded-sm bg-sky-500" />
              {t('hotelPlanning.legendReserved')}
            </span>
            <span className="inline-flex items-center gap-1.5">
              <span className="h-2.5 w-2.5 rounded-sm bg-rose-500" />
              {t('hotelPlanning.legendBlocked')}
            </span>
            <span className="inline-flex items-center gap-1.5">
              <span className="h-2.5 w-2.5 rounded-sm bg-slate-400" />
              {t('hotelPlanning.legendCheckedOut')}
            </span>
          </div>
          <button
            type="button"
            onClick={() => openBlockModal()}
            className="inline-flex items-center gap-1.5 rounded-xl border border-rose-300 dark:border-rose-500/40 bg-rose-50 dark:bg-rose-950/30 px-3 py-1.5 text-xs font-bold text-rose-700 dark:text-rose-300 hover:bg-rose-100 dark:hover:bg-rose-950/50 cursor-pointer"
          >
            <Lock className="w-3.5 h-3.5" />
            <span>{t('hotelPlanning.blockRoom')}</span>
          </button>
        </div>
      )}

      <div className="rounded-2xl border border-[var(--rm-border)] bg-[var(--rm-surface)] overflow-x-auto">
        <table className="w-full min-w-[960px] border-collapse text-xs">
          <thead>
            <tr className="bg-[var(--rm-surface-soft)] border-b border-[var(--rm-border)]">
              <th className="sticky left-0 z-10 bg-[var(--rm-surface-soft)] px-3 py-2.5 text-left font-extrabold text-[var(--rm-ink)] border-r border-[var(--rm-border)] w-44">
                {t('hotelPlanning.roomHeader')}
              </th>
              {days.map((d) => {
                const isToday = d === today;
                return (
                  <th
                    key={d}
                    className={`px-1 py-2 text-center font-bold border-r border-[var(--rm-border)]/60 tabular-nums ${
                      isToday
                        ? 'bg-[#2E8A73]/15 text-[#1B5B4B] dark:text-[#5EEAD4]'
                        : 'text-[var(--rm-ink-muted)]'
                    }`}
                  >
                    <div className="text-[10px] uppercase">{weekdayShort(d)}</div>
                    <div className="text-xs font-extrabold">
                      {d.slice(8, 10)}/{d.slice(5, 7)}
                    </div>
                  </th>
                );
              })}
            </tr>
          </thead>
          <tbody className="divide-y divide-[var(--rm-border)]">
            {loading && rooms.length === 0 ? (
              <tr>
                <td
                  colSpan={daysVisible + 1}
                  className="px-4 py-10 text-center text-[var(--rm-ink-muted)]"
                >
                  {t('hotelPlanning.loading')}
                </td>
              </tr>
            ) : rooms.length === 0 ? (
              <tr>
                <td
                  colSpan={daysVisible + 1}
                  className="px-4 py-10 text-center text-[var(--rm-ink-muted)]"
                >
                  {t('hotelPlanning.noRooms')}{' '}
                  <Link
                    to="/app/hotel/rooms"
                    className="text-[#2E8A73] dark:text-[#56C0A6] font-bold underline"
                  >
                    {t('hotelPlanning.createRooms')}
                  </Link>
                </td>
              </tr>
            ) : (
              rooms.map((room) => (
                <tr key={room.id} className="hover:bg-[var(--rm-surface-soft)]/30">
                  <td className="sticky left-0 z-10 bg-[var(--rm-surface)] px-3 py-2.5 border-r border-[var(--rm-border)]">
                    <div className="font-extrabold text-[var(--rm-ink)]">
                      {t('hotelPlanning.roomShort', { number: room.number })}
                      {room.status === 'MAINTENANCE' && (
                        <span className="ml-1.5 rounded bg-rose-500/15 px-1 py-0.5 text-[9px] font-bold text-rose-700 dark:text-rose-300">
                          {t('hotelPlanning.badgeMaint')}
                        </span>
                      )}
                      {room.status === 'DIRTY' && (
                        <span className="ml-1.5 rounded bg-amber-500/15 px-1 py-0.5 text-[9px] font-bold text-amber-700 dark:text-amber-300">
                          {t('hotelPlanning.badgeDirty')}
                        </span>
                      )}
                      {room.status === 'CLEANING' && (
                        <span className="ml-1.5 rounded bg-sky-500/15 px-1 py-0.5 text-[9px] font-bold text-sky-700 dark:text-sky-300">
                          {t('hotelPlanning.badgeCleaning')}
                        </span>
                      )}
                    </div>
                    <div className="text-[10px] text-[var(--rm-ink-muted)] truncate">
                      {room.roomTypeName || t('hotelPlanning.defaultRoomType')} • {room.floor || t('hotelPlanning.defaultFloor')}
                    </div>
                  </td>
                  {days.map((d) => {
                    const stay = stayForCell(room.id, d);
                    const block = !stay ? blockForCell(room.id, d) : undefined;
                    const isToday = d === today;

                    if (block) {
                      const isStart = block.startDate === d || d === startDate;
                      return (
                        <td
                          key={d}
                          className={`p-0.5 border-r border-[var(--rm-border)]/40 ${
                            isToday ? 'bg-[#2E8A73]/5' : ''
                          }`}
                        >
                          <button
                            type="button"
                            disabled={busy || !canWrite}
                            onClick={() => void handleReleaseBlock(block)}
                            title={`${t('hotelPlanning.blockedTitle', { reason: block.reason, start: formatShortDateFr(block.startDate), end: formatShortDateFr(block.endDate) })}${canWrite ? t('hotelPlanning.clickToRelease') : ''}`}
                            className="h-9 w-full rounded-md border border-rose-600 bg-rose-500/90 px-1.5 text-left text-[10px] font-bold leading-tight text-white overflow-hidden hover:bg-rose-600 disabled:cursor-default cursor-pointer"
                          >
                            {isStart ? (
                              <span className="inline-flex items-center gap-0.5 truncate">
                                <Lock className="w-2.5 h-2.5 shrink-0" />
                                <span className="truncate">{block.reason}</span>
                              </span>
                            ) : (
                              <span className="opacity-50">×</span>
                            )}
                          </button>
                        </td>
                      );
                    }

                    if (!stay) {
                      return (
                        <td
                          key={d}
                          className={`p-1 border-r border-[var(--rm-border)]/40 text-center ${
                            isToday ? 'bg-[#2E8A73]/5' : ''
                          }`}
                        >
                          <button
                            type="button"
                            onClick={() =>
                              navigate(
                                `/app/hotel/stays?new=1&roomId=${encodeURIComponent(room.id)}&checkIn=${d}`,
                              )
                            }
                            title={t('hotelPlanning.bookRoomTitle', { number: room.number, date: formatShortDateFr(d) })}
                            className="h-9 w-full rounded-md border border-transparent hover:border-[#2E8A73]/50 hover:bg-[#2E8A73]/10 text-[10px] text-transparent hover:text-[#1B5B4B] dark:hover:text-[#5EEAD4] font-bold transition-colors cursor-pointer"
                          >
                            +
                          </button>
                        </td>
                      );
                    }

                    const isStart = stay.checkInDate === d || d === startDate;
                    return (
                      <td
                        key={d}
                        className={`p-0.5 border-r border-[var(--rm-border)]/40 ${
                          isToday ? 'bg-[#2E8A73]/5' : ''
                        }`}
                      >
                        <button
                          type="button"
                          onClick={() => navigate(`/app/hotel/stays?stayId=${stay.id}`)}
                          title={`${stay.guestName} • ${t(`hotelEnums.stayStatus.${stay.status}`, { defaultValue: HOTEL_STAY_STATUS_LABELS[stay.status] })} • ${formatShortDateFr(stay.checkInDate)} → ${formatShortDateFr(stay.checkOutDate)} • ${formatFcfa(stay.totalChargesXof)}`}
                          className={`h-9 w-full rounded-md border px-1.5 text-left text-[10px] font-bold leading-tight overflow-hidden transition-opacity hover:opacity-90 cursor-pointer ${barStyle(stay)}`}
                        >
                          {isStart ? (
                            <div className="truncate">
                              {stay.guestName.split(' ')[0]}
                              {stay.boardPlan && stay.boardPlan !== 'RO' && (
                                <span className="ml-1 opacity-85">
                                  [{HOTEL_BOARD_PLAN_SHORT[stay.boardPlan]}]
                                </span>
                              )}
                            </div>
                          ) : (
                            <span className="opacity-40">•</span>
                          )}
                        </button>
                      </td>
                    );
                  })}
                </tr>
              ))
            )}
          </tbody>
        </table>
      </div>

      {/* Liste des blocages actifs */}
      {blocks.some((b) => b.status === 'ACTIVE') && (
        <div className="rounded-2xl border border-rose-200 dark:border-rose-500/30 bg-rose-50/50 dark:bg-rose-950/20 p-3 space-y-2">
          <div className="text-xs font-extrabold text-rose-800 dark:text-rose-200 flex items-center gap-1.5">
            <Lock className="w-3.5 h-3.5" />
            <span>{t('hotelPlanning.activeBlocksTitle')}</span>
          </div>
          <div className="flex flex-wrap gap-2">
            {blocks
              .filter((b) => b.status === 'ACTIVE')
              .map((b) => {
                const room = rooms.find((r) => r.id === b.roomId);
                return (
                  <div
                    key={b.id}
                    className="inline-flex items-center gap-2 rounded-xl border border-rose-200 dark:border-rose-500/30 bg-[var(--rm-surface)] px-3 py-1.5 text-[11px]"
                  >
                    <span className="font-bold text-[var(--rm-ink)]">
                      {t('hotelPlanning.roomShort', { number: b.roomNumber || room?.number || '?' })}
                    </span>
                    <span className="text-[var(--rm-ink-muted)] tabular-nums">
                      {formatShortDateFr(b.startDate)} → {formatShortDateFr(b.endDate)}
                    </span>
                    <span className="text-rose-700 dark:text-rose-300 font-semibold">
                      {b.reason}
                    </span>
                    {canWrite && (
                      <button
                        type="button"
                        disabled={busy}
                        onClick={() => void handleReleaseBlock(b)}
                        className="inline-flex items-center gap-1 rounded-lg bg-rose-100 dark:bg-rose-900/40 px-2 py-0.5 text-[10px] font-bold text-rose-700 dark:text-rose-200 hover:bg-rose-200 cursor-pointer"
                      >
                        <ShieldOff className="w-3 h-3" />
                        <span>{t('hotelPlanning.release')}</span>
                      </button>
                    )}
                  </div>
                );
              })}
          </div>
        </div>
      )}

      {/* Modal création blocage */}
      {blockModalOpen && (
        <div className="fixed inset-0 z-50 flex items-center justify-center bg-black/50 p-4">
          <div className="w-full max-w-md rounded-2xl border border-[var(--rm-border)] bg-[var(--rm-surface)] shadow-2xl">
            <div className="flex items-center justify-between px-5 py-4 border-b border-[var(--rm-border)]">
              <h3 className="text-sm font-extrabold text-[var(--rm-ink)]">
                {t('hotelPlanning.modalTitle')}
              </h3>
              <button
                type="button"
                onClick={() => setBlockModalOpen(false)}
                className="p-1 text-[var(--rm-ink-muted)] hover:text-[var(--rm-ink)] cursor-pointer"
              >
                <X className="w-4 h-4" />
              </button>
            </div>
            <form onSubmit={handleCreateBlock} className="p-5 space-y-3 text-xs">
              <div>
                <label className="block font-semibold text-[var(--rm-ink)] mb-1">
                  {t('hotelPlanning.roomLabel')}
                </label>
                <select
                  required
                  value={blockForm.roomId}
                  onChange={(e) => setBlockForm({ ...blockForm, roomId: e.target.value })}
                  className="w-full rounded-xl border border-[var(--rm-border)] bg-[var(--rm-surface-soft)] px-3 py-2 text-[var(--rm-ink)]"
                >
                  {rooms.map((r) => (
                    <option key={r.id} value={r.id}>
                      {t('hotelPlanning.roomShort', { number: r.number })} — {r.roomTypeName}
                    </option>
                  ))}
                </select>
              </div>
              <div className="grid grid-cols-2 gap-3">
                <div>
                  <label className="block font-semibold text-[var(--rm-ink)] mb-1">
                    {t('hotelPlanning.startLabel')}
                  </label>
                  <input
                    required
                    type="date"
                    value={blockForm.startDate}
                    onChange={(e) => setBlockForm({ ...blockForm, startDate: e.target.value })}
                    className="w-full rounded-xl border border-[var(--rm-border)] bg-[var(--rm-surface-soft)] px-3 py-2 text-[var(--rm-ink)]"
                  />
                </div>
                <div>
                  <label className="block font-semibold text-[var(--rm-ink)] mb-1">
                    {t('hotelPlanning.endLabel')}
                  </label>
                  <input
                    required
                    type="date"
                    value={blockForm.endDate}
                    onChange={(e) => setBlockForm({ ...blockForm, endDate: e.target.value })}
                    className="w-full rounded-xl border border-[var(--rm-border)] bg-[var(--rm-surface-soft)] px-3 py-2 text-[var(--rm-ink)]"
                  />
                </div>
              </div>
              <div>
                <label className="block font-semibold text-[var(--rm-ink)] mb-1">
                  {t('hotelPlanning.reasonLabel')}
                </label>
                <input
                  required
                  type="text"
                  value={blockForm.reason}
                  onChange={(e) => setBlockForm({ ...blockForm, reason: e.target.value })}
                  placeholder={t('hotelPlanning.reasonPlaceholder')}
                  className="w-full rounded-xl border border-[var(--rm-border)] bg-[var(--rm-surface-soft)] px-3 py-2 text-[var(--rm-ink)]"
                />
              </div>
              <div className="flex justify-end gap-2 pt-2">
                <button
                  type="button"
                  onClick={() => setBlockModalOpen(false)}
                  className="rounded-xl border border-[var(--rm-border)] px-4 py-2 font-semibold text-[var(--rm-ink)] cursor-pointer"
                >
                  {t('hotelPlanning.cancel')}
                </button>
                <button
                  type="submit"
                  disabled={busy}
                  className="rounded-xl bg-rose-600 px-4 py-2 font-bold text-white hover:bg-rose-700 disabled:opacity-50 cursor-pointer"
                >
                  {busy ? t('hotelPlanning.blocking') : t('hotelPlanning.confirmBlock')}
                </button>
              </div>
            </form>
          </div>
        </div>
      )}
    </div>
  );
}
