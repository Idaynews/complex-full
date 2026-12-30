import { useCallback, useEffect, useState } from 'react';
import { useTranslation } from 'react-i18next';
import { Link, useNavigate } from 'react-router-dom';
import {
  BedDouble,
  Brush,
  CalendarCheck,
  CheckCircle2,
  DoorOpen,
  KeyRound,
  LogIn,
  LogOut,
  Plus,
  Receipt,
  RefreshCw,
  Wallet,
  Wrench,
} from 'lucide-react';
import { RestaurantLayout } from '../RestaurantLayout';
import { useAuth } from '../../app/providers/AuthProvider';
import { useToast } from '../../components/Toast';
import { apiFetch } from '../../services/api';
import { formatFcfa } from '../../utils/format';
import {
  HOTEL_ROOM_STATUS_LABELS,
  type HotelDashboardSummary,
} from '../../shared/hotel';
import { formatShortDateFr, ROOM_CARD_BORDER, ROOM_STATUS_BADGE } from './hotelUi';

export function HotelOverviewPage() {
  const { t } = useTranslation();
  const { can } = useAuth();
  const { notify } = useToast();
  const navigate = useNavigate();
  const [summary, setSummary] = useState<HotelDashboardSummary | null>(null);
  const [loading, setLoading] = useState(true);
  const [busyId, setBusyId] = useState<string | null>(null);

  const loadDashboard = useCallback(async () => {
    try {
      setLoading(true);
      const data = await apiFetch<HotelDashboardSummary>('/api/restaurant/hotel/dashboard');
      setSummary(data);
    } catch (err) {
      notify(
        err instanceof Error ? err.message : t('hotelOverview.loadError'),
        'error',
      );
    } finally {
      setLoading(false);
    }
  }, [notify, t]);

  useEffect(() => {
    void loadDashboard();
  }, [loadDashboard]);

  const handleRealtime = useCallback(
    (eventType: string) => {
      if (eventType === 'hotel:updated') {
        void loadDashboard();
      }
    },
    [loadDashboard],
  );

  const handleQuickCheckIn = async (stayId: string) => {
    try {
      setBusyId(stayId);
      await apiFetch(`/api/restaurant/hotel/stays/${stayId}/check-in`, {
        method: 'POST',
      });
      notify(t('hotelOverview.checkInSuccess'), 'success');
      await loadDashboard();
    } catch (err) {
      notify(err instanceof Error ? err.message : t('hotelOverview.checkInError'), 'error');
    } finally {
      setBusyId(null);
    }
  };

  return (
    <RestaurantLayout
      title={t('hotelOverview.title')}
      onRealtimeEvent={handleRealtime}
      actions={
        <div className="flex flex-wrap items-center gap-2">
          <button
            type="button"
            onClick={() => void loadDashboard()}
            className="inline-flex items-center gap-1.5 rounded-xl border border-[var(--rm-border)] bg-[var(--rm-surface)] px-3 py-2 text-xs font-semibold text-[var(--rm-ink)] hover:bg-[var(--rm-surface-soft)] cursor-pointer"
          >
            <RefreshCw className={`w-3.5 h-3.5 ${loading ? 'animate-spin' : ''}`} />
            <span>{t('hotelOverview.refresh')}</span>
          </button>
          <Link
            to="/app/hotel/cashier"
            className="inline-flex items-center gap-1.5 rounded-xl bg-[#2E8A73] px-3.5 py-2 text-xs font-bold text-white hover:bg-[#23725E]"
          >
            <Receipt className="w-3.5 h-3.5" />
            <span>{t('hotelOverview.hotelCashier')}</span>
          </Link>
          {can('hotel:write') && (
            <Link
              to="/app/hotel/stays?new=1"
              className="inline-flex items-center gap-1.5 rounded-xl bg-[#1F6F5C] px-3.5 py-2 text-xs font-bold text-white hover:bg-[#185849]"
            >
              <Plus className="w-3.5 h-3.5" />
              <span>{t('hotelOverview.newBooking')}</span>
            </Link>
          )}
        </div>
      }
    >
      <div className="space-y-6">
        {/* KPIs principaux */}
        <div className="grid grid-cols-1 sm:grid-cols-2 xl:grid-cols-4 gap-4">
          <div className="rounded-2xl border border-[var(--rm-border)] bg-[var(--rm-surface)] p-5">
            <div className="flex items-center justify-between">
              <p className="text-xs font-semibold text-[var(--rm-ink-muted)]">
                {t('hotelOverview.occupancyRate')}
              </p>
              <span className="w-9 h-9 rounded-xl bg-teal-50 dark:bg-teal-950/40 text-[#2E8A73] dark:text-[#56C0A6] flex items-center justify-center">
                <BedDouble className="w-4 h-4" />
              </span>
            </div>
            <p className="mt-3 text-3xl font-extrabold text-[var(--rm-ink)]">
              {summary ? `${summary.occupancyRatePercent}%` : '—'}
            </p>
            <p className="mt-1 text-xs text-[var(--rm-ink-muted)]">
              {summary
                ? t('hotelOverview.occupiedOfTotal', { occupied: summary.occupiedRooms, total: summary.totalRooms })
                : t('hotelOverview.loading')}
            </p>
          </div>

          <div className="rounded-2xl border border-[var(--rm-border)] bg-[var(--rm-surface)] p-5">
            <div className="flex items-center justify-between">
              <p className="text-xs font-semibold text-[var(--rm-ink-muted)]">
                {t('hotelOverview.arrivalsDeparturesToday')}
              </p>
              <span className="w-9 h-9 rounded-xl bg-[var(--rm-accent-soft)] text-[#1F6F5C] dark:text-[#56C0A6] flex items-center justify-center">
                <CalendarCheck className="w-4 h-4" />
              </span>
            </div>
            <div className="mt-3 flex items-baseline gap-4">
              <div>
                <span className="text-3xl font-extrabold text-[var(--rm-ink)]">
                  {summary?.arrivalsToday ?? '—'}
                </span>
                <span className="ml-1.5 text-xs font-semibold text-teal-600 dark:text-teal-400">
                  {t('hotelOverview.arrivalWord')}
                </span>
              </div>
              <span className="text-[var(--rm-border)]">/</span>
              <div>
                <span className="text-2xl font-extrabold text-[var(--rm-ink)]">
                  {summary?.departuresToday ?? '—'}
                </span>
                <span className="ml-1.5 text-xs font-semibold text-[#1F6F5C] dark:text-[#56C0A6]">
                  {t('hotelOverview.departureWord')}
                </span>
              </div>
            </div>
            <p className="mt-1 text-xs text-[var(--rm-ink-muted)]">
              {summary ? t('hotelOverview.pendingReservations', { count: summary.reservedUpcomingCount }) : ''}
            </p>
          </div>

          <div className="rounded-2xl border border-[var(--rm-border)] bg-[var(--rm-surface)] p-5">
            <div className="flex items-center justify-between">
              <p className="text-xs font-semibold text-[var(--rm-ink-muted)]">
                {t('hotelOverview.roomsOperationalState')}
              </p>
              <span className="w-9 h-9 rounded-xl bg-emerald-50 dark:bg-emerald-950/40 text-emerald-600 flex items-center justify-center">
                <KeyRound className="w-4 h-4" />
              </span>
            </div>
            <div className="mt-3 grid grid-cols-3 gap-2 text-xs">
              <div className="rounded-xl bg-emerald-50 dark:bg-emerald-950/30 p-2 text-center">
                <p className="font-extrabold text-emerald-700 dark:text-emerald-300 text-lg">
                  {summary?.availableRooms ?? 0}
                </p>
                <p className="text-[10px] font-semibold text-emerald-700/80 dark:text-emerald-300/80">
                  {t('hotelOverview.free')}
                </p>
              </div>
              <div className="rounded-xl bg-rose-50 dark:bg-rose-950/30 p-2 text-center">
                <p className="font-extrabold text-rose-700 dark:text-rose-300 text-lg">
                  {(summary?.dirtyRooms ?? 0) + (summary?.cleaningRooms ?? 0)}
                </p>
                <p className="text-[10px] font-semibold text-rose-700/80 dark:text-rose-300/80">
                  {t('hotelOverview.cleaning')}
                </p>
              </div>
              <div className="rounded-xl bg-slate-100 dark:bg-slate-800 p-2 text-center">
                <p className="font-extrabold text-slate-700 dark:text-slate-200 text-lg">
                  {summary?.maintenanceRooms ?? 0}
                </p>
                <p className="text-[10px] font-semibold text-slate-600 dark:text-slate-400">
                  {t('hotelOverview.outOfService')}
                </p>
              </div>
            </div>
          </div>

          <div className="rounded-2xl border border-[var(--rm-border)] bg-[var(--rm-surface)] p-5">
            <div className="flex items-center justify-between">
              <p className="text-xs font-semibold text-[var(--rm-ink-muted)]">
                {t('hotelOverview.revenuesCollections')}
              </p>
              <span className="w-9 h-9 rounded-xl bg-[var(--rm-accent-soft)] text-[var(--rm-accent)] flex items-center justify-center">
                <Wallet className="w-4 h-4" />
              </span>
            </div>
            <p className="mt-3 text-2xl font-extrabold text-[var(--rm-ink)]">
              {summary
                ? formatFcfa(summary.roomRevenueXof + summary.extrasRevenueXof)
                : '—'}
            </p>
            <div className="mt-1.5 flex flex-wrap items-center justify-between gap-2 text-[11px] text-[var(--rm-ink-muted)]">
              <span>{t('hotelOverview.extras', { amount: formatFcfa(summary?.extrasRevenueXof ?? 0) })}</span>
              <span className="font-bold text-[#1F6F5C] dark:text-[#56C0A6]">
                {t('hotelOverview.balanceDue', { amount: formatFcfa(summary?.pendingBalanceXof ?? 0) })}
              </span>
            </div>
            {can('finance:read') && (
              <Link
                to="/app/hotel/finance"
                className="mt-2.5 inline-flex items-center gap-1 text-[11px] font-bold text-[#2E8A73] dark:text-[#56C0A6] hover:underline"
              >
                <span>{t('hotelOverview.openFinance')}</span>
              </Link>
            )}
          </div>
        </div>

        {/* Arrivées & Départs du jour */}
        <div className="grid grid-cols-1 lg:grid-cols-2 gap-4">
          <div className="rounded-2xl border border-[var(--rm-border)] bg-[var(--rm-surface)] p-5">
            <div className="flex items-center justify-between mb-4">
              <div className="flex items-center gap-2">
                <LogIn className="w-4 h-4 text-[#2E8A73] dark:text-[#56C0A6]" />
                <h2 className="text-sm font-extrabold text-[var(--rm-ink)]">
                  {t('hotelOverview.expectedArrivals', { count: summary?.todayArrivals.length ?? 0 })}
                </h2>
              </div>
              <Link
                to="/app/hotel/stays?status=RESERVED"
                className="text-xs font-semibold text-[#2E8A73] dark:text-[#56C0A6] hover:underline"
              >
                {t('hotelOverview.viewAll')}
              </Link>
            </div>
            {summary && summary.todayArrivals.length > 0 ? (
              <div className="space-y-2.5">
                {summary.todayArrivals.map((stay) => (
                  <div
                    key={stay.id}
                    className="flex flex-wrap items-center justify-between gap-3 rounded-xl border border-[var(--rm-border)] bg-[var(--rm-surface-soft)] p-3"
                  >
                    <div className="min-w-0">
                      <p className="text-sm font-bold text-[var(--rm-ink)] truncate">
                        {stay.guestName}
                      </p>
                      <p className="text-xs text-[var(--rm-ink-muted)]">
                        {t('hotelOverview.roomShort')} {stay.roomNumber} · {stay.roomTypeName} · {formatShortDateFr(stay.checkInDate)} → {formatShortDateFr(stay.checkOutDate)}
                      </p>
                    </div>
                    <div className="flex items-center gap-2">
                      {can('hotel:write') && (
                        <button
                          type="button"
                          disabled={busyId === stay.id}
                          onClick={() => void handleQuickCheckIn(stay.id)}
                          className="rounded-lg bg-[#2E8A73] px-3 py-1.5 text-xs font-bold text-white hover:bg-[#23725E] disabled:opacity-50 cursor-pointer"
                        >
                          {t('hotelOverview.checkIn')}
                        </button>
                      )}
                      <button
                        type="button"
                        onClick={() => navigate(`/app/hotel/stays?stayId=${stay.id}`)}
                        className="rounded-lg border border-[var(--rm-border)] bg-[var(--rm-surface)] px-2.5 py-1.5 text-xs font-semibold text-[var(--rm-ink)] hover:bg-[var(--rm-surface-muted)] cursor-pointer"
                      >
                        {t('hotelOverview.folio')}
                      </button>
                    </div>
                  </div>
                ))}
              </div>
            ) : (
              <div className="rounded-xl border border-dashed border-[var(--rm-border)] p-6 text-center text-xs text-[var(--rm-ink-muted)]">
                {t('hotelOverview.noArrivals')}
              </div>
            )}
          </div>

          <div className="rounded-2xl border border-[var(--rm-border)] bg-[var(--rm-surface)] p-5">
            <div className="flex items-center justify-between mb-4">
              <div className="flex items-center gap-2">
                <LogOut className="w-4 h-4 text-[#1F6F5C] dark:text-[#56C0A6]" />
                <h2 className="text-sm font-extrabold text-[var(--rm-ink)]">
                  {t('hotelOverview.expectedDepartures', { count: summary?.todayDepartures.length ?? 0 })}
                </h2>
              </div>
              <Link
                to="/app/hotel/stays?status=CHECKED_IN"
                className="text-xs font-semibold text-[#1F6F5C] dark:text-[#56C0A6] hover:underline"
              >
                {t('hotelOverview.activeStays')}
              </Link>
            </div>
            {summary && summary.todayDepartures.length > 0 ? (
              <div className="space-y-2.5">
                {summary.todayDepartures.map((stay) => (
                  <div
                    key={stay.id}
                    className="flex flex-wrap items-center justify-between gap-3 rounded-xl border border-[var(--rm-border)] bg-[var(--rm-surface-soft)] p-3"
                  >
                    <div className="min-w-0">
                      <p className="text-sm font-bold text-[var(--rm-ink)] truncate">
                        {stay.guestName}
                      </p>
                      <p className="text-xs text-[var(--rm-ink-muted)]">
                        {t('hotelOverview.roomShort')} {stay.roomNumber} · {t('hotelOverview.balanceDueLabel')}{' '}
                        <span className="font-bold text-[var(--rm-ink)]">
                          {formatFcfa(stay.balanceDueXof)}
                        </span>
                      </p>
                    </div>
                    <button
                      type="button"
                      onClick={() => navigate(`/app/hotel/cashier?stayId=${stay.id}`)}
                      className="rounded-lg bg-[#1F6F5C] px-3 py-1.5 text-xs font-bold text-white hover:bg-[#185849] cursor-pointer"
                    >
                      {t('hotelOverview.collectCheckout')}
                    </button>
                  </div>
                ))}
              </div>
            ) : (
              <div className="rounded-xl border border-dashed border-[var(--rm-border)] p-6 text-center text-xs text-[var(--rm-ink-muted)]">
                {t('hotelOverview.noDepartures')}
              </div>
            )}
          </div>
        </div>

        {/* Grille visuelle du statut des chambres */}
        <div className="rounded-2xl border border-[var(--rm-border)] bg-[var(--rm-surface)] p-5">
          <div className="flex flex-wrap items-center justify-between gap-3 mb-4">
            <div className="flex items-center gap-2">
              <DoorOpen className="w-4 h-4 text-[var(--rm-ink)]" />
              <h2 className="text-sm font-extrabold text-[var(--rm-ink)]">
                {t('hotelOverview.liveRoomsTitle')}
              </h2>
            </div>
            <div className="flex flex-wrap items-center gap-2">
              <Link
                to="/app/hotel/housekeeping"
                className="inline-flex items-center gap-1.5 rounded-lg border border-[var(--rm-border)] px-3 py-1.5 text-xs font-semibold text-[var(--rm-ink)] hover:bg-[var(--rm-surface-soft)]"
              >
                <Brush className="w-3.5 h-3.5 text-[#2E8A73] dark:text-[#56C0A6]" />
                <span>{t('hotelOverview.housekeeping')}</span>
              </Link>
              <Link
                to="/app/hotel/rooms"
                className="inline-flex items-center gap-1.5 rounded-lg border border-[var(--rm-border)] px-3 py-1.5 text-xs font-semibold text-[var(--rm-ink)] hover:bg-[var(--rm-surface-soft)]"
              >
                <Wrench className="w-3.5 h-3.5 text-[#1F6F5C] dark:text-[#56C0A6]" />
                <span>{t('hotelOverview.manageRooms')}</span>
              </Link>
            </div>
          </div>

          {summary && summary.rooms.length > 0 ? (
            <div className="grid grid-cols-2 sm:grid-cols-3 md:grid-cols-4 xl:grid-cols-5 gap-3">
              {summary.rooms.map((room) => (
                <button
                  key={room.id}
                  type="button"
                  onClick={() => {
                    if (room.currentStayId) {
                      navigate(`/app/hotel/stays?stayId=${room.currentStayId}`);
                    } else if (room.status === 'DIRTY' || room.status === 'CLEANING' || room.status === 'MAINTENANCE') {
                      navigate('/app/hotel/housekeeping');
                    } else {
                      navigate(`/app/hotel/stays?new=1&roomId=${room.id}`);
                    }
                  }}
                  className={`text-left rounded-xl border-2 p-3 bg-[var(--rm-surface-soft)] hover:shadow-md transition-all cursor-pointer ${ROOM_CARD_BORDER[room.status]}`}
                >
                  <div className="flex items-start justify-between gap-2">
                    <div>
                      <p className="text-base font-extrabold text-[var(--rm-ink)]">
                        {room.number}
                      </p>
                      <p className="text-[11px] text-[var(--rm-ink-muted)] truncate">
                        {room.roomTypeCode || room.roomTypeName} · {room.floor}
                      </p>
                    </div>
                    {room.status === 'AVAILABLE' && (
                      <CheckCircle2 className="w-4 h-4 text-emerald-500 shrink-0" />
                    )}
                  </div>
                  <div className="mt-2.5">
                    <span
                      className={`inline-block rounded-md border px-2 py-0.5 text-[10px] font-bold ${ROOM_STATUS_BADGE[room.status]}`}
                    >
                      {t(`hotelEnums.roomStatus.${room.status}`, { defaultValue: HOTEL_ROOM_STATUS_LABELS[room.status] })}
                    </span>
                  </div>
                  <p className="mt-2 text-[11px] font-medium text-[var(--rm-ink)] truncate">
                    {room.currentGuestName
                      ? room.currentGuestName
                      : room.housekeepingNote || formatFcfa(room.baseRateXof || 0) + t('hotelOverview.perNight')}
                  </p>
                </button>
              ))}
            </div>
          ) : (
            <div className="rounded-xl border border-dashed border-[var(--rm-border)] p-10 text-center space-y-3">
              <BedDouble className="w-8 h-8 text-[var(--rm-ink-muted)] mx-auto" />
              <p className="text-sm font-bold text-[var(--rm-ink)]">
                {t('hotelOverview.noRoomsTitle')}
              </p>
              <p className="text-xs text-[var(--rm-ink-muted)] max-w-md mx-auto">
                {t('hotelOverview.noRoomsDesc')}
              </p>
              {can('hotel:manage') && (
                <Link
                  to="/app/hotel/rooms"
                  className="inline-flex items-center gap-1.5 rounded-xl bg-[#1F6F5C] px-4 py-2 text-xs font-bold text-white hover:bg-[#185849]"
                >
                  <Plus className="w-3.5 h-3.5" />
                  <span>{t('hotelOverview.configureRooms')}</span>
                </Link>
              )}
            </div>
          )}
        </div>
      </div>
    </RestaurantLayout>
  );
}
