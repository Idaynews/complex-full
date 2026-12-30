import { useCallback, useEffect, useMemo, useState } from 'react';
import { useTranslation } from 'react-i18next';
import { useSearchParams } from 'react-router-dom';
import {
  Brush,
  CheckCircle2,
  ClipboardCheck,
  RefreshCw,
  Sparkles,
  Wrench,
} from 'lucide-react';
import { RestaurantLayout } from '../RestaurantLayout';
import { useAuth } from '../../app/providers/AuthProvider';
import { useToast } from '../../components/Toast';
import { apiFetch } from '../../services/api';
import { formatFcfa } from '../../utils/format';
import {
  HOTEL_OPS_ROLE_VIEW_LABELS,
  HOTEL_ROOM_STATUS_LABELS,
  type HotelAssignableStaffMember,
  type HotelOperationsSummary,
  type HotelOpsNotification,
  type HotelOpsRoleView,
  type HotelRoom,
  type HotelRoomStatus,
  type HotelStay,
} from '../../shared/hotel';
import { ROOM_CARD_BORDER, ROOM_STATUS_BADGE } from './hotelUi';
import { HotelInventoryPanel, RoomServiceRequestsPanel } from './HotelOpsExtras';
import { OpsNotificationsBar } from './OpsNotificationsBar';
import { HousekeepingProPanel } from './HousekeepingProPanel';
import { MaintenanceProPanel } from './MaintenanceProPanel';
import { ComplexOperationsPanel } from './ComplexOperationsPanel';

type OpsTab =
  | 'housekeeping'
  | 'rooms'
  | 'maintenance'
  | 'complex'
  | 'inventory'
  | 'requests';

const STATUS_FILTERS: Array<{ value: 'ALL' | HotelRoomStatus; label: string }> = [
  { value: 'ALL', label: 'Toutes' },
  { value: 'DIRTY', label: 'À nettoyer' },
  { value: 'CLEANING', label: 'En cours' },
  { value: 'INSPECTION', label: 'À contrôler' },
  { value: 'AVAILABLE', label: 'Propres & libres' },
  { value: 'OCCUPIED', label: 'Occupées' },
  { value: 'MAINTENANCE', label: 'Maintenance' },
];

const ALL_TABS: Array<{ id: OpsTab; label: string }> = [
  { id: 'housekeeping', label: 'Planning ménage' },
  { id: 'rooms', label: 'État chambres' },
  { id: 'maintenance', label: 'Maintenance' },
  { id: 'complex', label: 'Prestations complexe' },
  { id: 'inventory', label: 'Stocks & linge' },
  { id: 'requests', label: 'Demandes QR' },
];

const ROLE_DEFAULT_TAB: Record<HotelOpsRoleView, OpsTab> = {
  DIRECTION: 'housekeeping',
  GOUVERNANTE: 'housekeeping',
  AGENT: 'housekeeping',
  TECHNICIEN: 'maintenance',
  RECEPTION: 'rooms',
};

const ROLE_VISIBLE_TABS: Record<HotelOpsRoleView, OpsTab[]> = {
  DIRECTION: ['housekeeping', 'rooms', 'maintenance', 'complex', 'inventory', 'requests'],
  GOUVERNANTE: ['housekeeping', 'rooms', 'inventory', 'maintenance'],
  AGENT: ['housekeeping'],
  TECHNICIEN: ['maintenance', 'rooms'],
  RECEPTION: ['rooms', 'requests', 'complex', 'housekeeping'],
};

export function HotelHousekeepingPage() {
  const { t } = useTranslation();
  const { can } = useAuth();
  const { notify } = useToast();
  const [searchParams, setSearchParams] = useSearchParams();

  const canWrite = can('hotel:write');
  const canManage = can('hotel:manage');

  const availableRoleViews = useMemo<HotelOpsRoleView[]>(() => {
    if (canManage) {
      return ['DIRECTION', 'GOUVERNANTE', 'RECEPTION', 'TECHNICIEN', 'AGENT'];
    }
    return ['RECEPTION', 'GOUVERNANTE', 'TECHNICIEN', 'AGENT'];
  }, [canManage]);

  const initialRoleView: HotelOpsRoleView = canManage ? 'DIRECTION' : 'RECEPTION';
  const [roleView, setRoleView] = useState<HotelOpsRoleView>(initialRoleView);

  const initialTab = (() => {
    const raw = searchParams.get('tab');
    if (
      raw === 'housekeeping' ||
      raw === 'rooms' ||
      raw === 'maintenance' ||
      raw === 'complex' ||
      raw === 'inventory' ||
      raw === 'requests'
    ) {
      return raw;
    }
    return ROLE_DEFAULT_TAB[initialRoleView];
  })();

  const [tab, setTab] = useState<OpsTab>(initialTab);
  const [refreshTick, setRefreshTick] = useState(0);
  const [rooms, setRooms] = useState<HotelRoom[]>([]);
  const [activeStays, setActiveStays] = useState<HotelStay[]>([]);
  const [staff, setStaff] = useState<HotelAssignableStaffMember[]>([]);
  const [summary, setSummary] = useState<HotelOperationsSummary | null>(null);
  const [notifications, setNotifications] = useState<HotelOpsNotification[]>([]);
  const [loading, setLoading] = useState(true);
  const [filter, setFilter] = useState<'ALL' | HotelRoomStatus>('ALL');
  const [notesDraft, setNotesDraft] = useState<Record<string, string>>({});
  const [busyId, setBusyId] = useState<string | null>(null);

  const loadAll = useCallback(async () => {
    try {
      setLoading(true);
      const [roomsRes, staysRes, staffRes, summaryRes, notifRes] = await Promise.all([
        apiFetch<{ rooms: HotelRoom[] }>('/api/restaurant/hotel/rooms'),
        apiFetch<{ stays: HotelStay[] }>('/api/restaurant/hotel/stays?status=CHECKED_IN').catch(() => ({
          stays: [] as HotelStay[],
        })),
        apiFetch<{ staff: HotelAssignableStaffMember[] }>(
          '/api/restaurant/hotel/operations/assignable-staff',
        ).catch(() => ({ staff: [] as HotelAssignableStaffMember[] })),
        apiFetch<{ summary: HotelOperationsSummary }>(
          '/api/restaurant/hotel/operations/summary',
        ).catch(() => ({ summary: null })),
        apiFetch<{ notifications: HotelOpsNotification[] }>(
          '/api/restaurant/hotel/operations/notifications',
        ).catch(() => ({ notifications: [] as HotelOpsNotification[] })),
      ]);

      const activeRooms = (roomsRes.rooms || []).filter((r) => r.active);
      setRooms(activeRooms);
      setNotesDraft((prev) => {
        const next = { ...prev };
        for (const r of activeRooms) {
          if (next[r.id] === undefined) next[r.id] = r.housekeepingNote || '';
        }
        return next;
      });
      setActiveStays(staysRes.stays || []);
      setStaff(staffRes.staff || []);
      setSummary(summaryRes.summary);
      setNotifications(notifRes.notifications || []);
    } catch (err) {
      notify(err instanceof Error ? err.message : t('hotelHousekeeping.loadError'), 'error');
    } finally {
      setLoading(false);
    }
  }, [notify, t]);

  useEffect(() => {
    void loadAll();
  }, [loadAll]);

  const handleRealtime = useCallback(
    (eventType: string) => {
      if (eventType === 'hotel:updated') {
        void loadAll();
        setRefreshTick((tick) => tick + 1);
      }
    },
    [loadAll],
  );

  const selectRoleView = (nextRole: HotelOpsRoleView) => {
    setRoleView(nextRole);
    const allowed = ROLE_VISIBLE_TABS[nextRole];
    if (!allowed.includes(tab)) {
      const nextTab = ROLE_DEFAULT_TAB[nextRole];
      setTab(nextTab);
      const next = new URLSearchParams(searchParams);
      if (nextTab === 'housekeeping') next.delete('tab');
      else next.set('tab', nextTab);
      setSearchParams(next, { replace: true });
    }
  };

  const selectTab = (nextTab: OpsTab) => {
    setTab(nextTab);
    const next = new URLSearchParams(searchParams);
    if (nextTab === 'housekeeping') next.delete('tab');
    else next.set('tab', nextTab);
    setSearchParams(next, { replace: true });
  };

  const updateRoomStatus = async (
    room: HotelRoom,
    nextStatus: 'AVAILABLE' | 'DIRTY' | 'CLEANING' | 'INSPECTION' | 'MAINTENANCE',
  ) => {
    try {
      setBusyId(room.id);
      const note = notesDraft[room.id] ?? room.housekeepingNote;
      await apiFetch(`/api/restaurant/hotel/rooms/${room.id}/housekeeping`, {
        method: 'PATCH',
        body: JSON.stringify({
          status: nextStatus,
          housekeepingNote: note,
        }),
      });
      notify(
        t('hotelHousekeeping.statusUpdated', {
          number: room.number,
          status: t(`hotelEnums.roomStatus.${nextStatus}`, { defaultValue: HOTEL_ROOM_STATUS_LABELS[nextStatus] }),
        }),
        'success',
      );
      await loadAll();
      setRefreshTick((tk) => tk + 1);
    } catch (err) {
      notify(err instanceof Error ? err.message : t('hotelHousekeeping.updateError'), 'error');
    } finally {
      setBusyId(null);
    }
  };

  const counts = useMemo(() => {
    const map: Record<string, number> = { ALL: rooms.length };
    for (const r of rooms) {
      map[r.status] = (map[r.status] || 0) + 1;
    }
    return map;
  }, [rooms]);

  const filteredRooms = useMemo(
    () => (filter === 'ALL' ? rooms : rooms.filter((r) => r.status === filter)),
    [rooms, filter],
  );

  const unreadCount = useMemo(
    () => notifications.filter((n) => !n.isRead).length,
    [notifications],
  );

  const visibleTabs = useMemo(
    () => ALL_TABS.filter((item) => ROLE_VISIBLE_TABS[roleView].includes(item.id)),
    [roleView],
  );

  const handleDataChanged = useCallback(() => {
    void loadAll();
    setRefreshTick((t) => t + 1);
  }, [loadAll]);

  return (
    <RestaurantLayout
      title={t('hotelHousekeeping.title')}
      onRealtimeEvent={handleRealtime}
      actions={
        <div className="flex items-center gap-2">
          <OpsNotificationsBar
            notifications={notifications}
            unreadCount={unreadCount}
            onRefresh={() => void loadAll()}
          />
          <button
            type="button"
            onClick={() => handleDataChanged()}
            className="inline-flex min-h-[40px] items-center gap-1.5 rounded-xl border border-[var(--rm-border)] bg-[var(--rm-surface)] px-3 py-2 text-xs font-semibold text-[var(--rm-ink)] hover:bg-[var(--rm-surface-soft)] cursor-pointer"
          >
            <RefreshCw className={`h-3.5 w-3.5 ${loading ? 'animate-spin' : ''}`} />
            <span className="hidden sm:inline">{t('hotelHousekeeping.refresh')}</span>
          </button>
        </div>
      }
    >
      <div className="space-y-5">
        {/* Sélecteur de vue métier */}
        <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3">
          <div className="flex flex-wrap items-center gap-1 rounded-xl border border-[var(--rm-border)] bg-[var(--rm-surface)] p-1">
            {availableRoleViews.map((rv) => (
              <button
                key={rv}
                type="button"
                onClick={() => selectRoleView(rv)}
                className={`min-h-[38px] rounded-lg px-3 text-xs font-semibold transition-colors cursor-pointer ${
                  roleView === rv
                    ? 'bg-[#1D2623] text-white dark:bg-[#2E8A73]'
                    : 'text-[var(--rm-ink-muted)] hover:text-[var(--rm-ink)]'
                }`}
              >
                {t(`hotelEnums.opsRoleView.${rv}`, { defaultValue: HOTEL_OPS_ROLE_VIEW_LABELS[rv] })}
              </button>
            ))}
          </div>

          {summary && roleView === 'DIRECTION' && (
            <div className="flex flex-wrap items-center gap-x-2 gap-y-1 text-xs text-[var(--rm-ink-muted)] tabular-nums">
              <span>
                {t('hotelHousekeeping.tasksToday')}{' '}
                <strong className="text-[var(--rm-ink)]">
                  {summary.tasksTodayCompleted}/{summary.tasksTodayTotal}
                </strong>
              </span>
              <span>·</span>
              <span>
                {t('hotelHousekeeping.avgTime')}{' '}
                <strong className="text-[var(--rm-ink)]">{summary.avgCleaningMinutes} min</strong>
              </span>
              <span>·</span>
              <span>
                {t('hotelHousekeeping.maintenanceLabel')}{' '}
                <strong className="text-[var(--rm-ink)]">
                  {formatFcfa(summary.maintenanceTotalCostXof)}
                </strong>
              </span>
            </div>
          )}
        </div>

        {/* Synthèse KPI Direction */}
        {summary && roleView === 'DIRECTION' && (
          <div className="grid grid-cols-2 md:grid-cols-3 xl:grid-cols-6 gap-3">
            <div className="rounded-2xl border border-[var(--rm-border)] bg-[var(--rm-surface)] p-3.5">
              <p className="text-[11px] font-semibold text-[var(--rm-ink-muted)]">{t('hotelHousekeeping.kpiToClean')}</p>
              <p className="mt-1 text-xl font-bold text-rose-700 dark:text-rose-300 tabular-nums">
                {summary.roomsByStatus.DIRTY || 0}
              </p>
              <p className="text-[11px] text-[var(--rm-ink-muted)] tabular-nums">
                {t('hotelHousekeeping.kpiInProgress', { count: summary.roomsByStatus.CLEANING || 0 })}
              </p>
            </div>
            <div className="rounded-2xl border border-[var(--rm-border)] bg-[var(--rm-surface)] p-3.5">
              <p className="text-[11px] font-semibold text-[var(--rm-ink-muted)]">{t('hotelHousekeeping.kpiQuality')}</p>
              <p className="mt-1 text-xl font-bold text-sky-700 dark:text-sky-300 tabular-nums">
                {summary.tasksPendingInspection}
              </p>
              <p className="text-[11px] text-[var(--rm-ink-muted)] tabular-nums">
                {t('hotelHousekeeping.kpiAnomalies', { count: summary.tasksWithAnomalies })}
              </p>
            </div>
            <div className="rounded-2xl border border-[var(--rm-border)] bg-[var(--rm-surface)] p-3.5">
              <p className="text-[11px] font-semibold text-[var(--rm-ink-muted)]">{t('hotelHousekeeping.kpiCleanFree')}</p>
              <p className="mt-1 text-xl font-bold text-emerald-700 dark:text-emerald-300 tabular-nums">
                {summary.roomsByStatus.AVAILABLE || 0}
              </p>
              <p className="text-[11px] text-[var(--rm-ink-muted)] tabular-nums">
                {t('hotelHousekeeping.kpiOccupied', { count: summary.roomsByStatus.OCCUPIED || 0 })}
              </p>
            </div>
            <div className="rounded-2xl border border-[var(--rm-border)] bg-[var(--rm-surface)] p-3.5">
              <p className="text-[11px] font-semibold text-[var(--rm-ink-muted)]">{t('hotelHousekeeping.kpiOpenTickets')}</p>
              <p className="mt-1 text-xl font-bold text-[var(--rm-ink)] tabular-nums">
                {summary.openMaintenanceTickets}
              </p>
              <p className="text-[11px] text-rose-700 dark:text-rose-300 tabular-nums">
                {t('hotelHousekeeping.kpiOverdue', { count: summary.overdueMaintenanceTickets })}
              </p>
            </div>
            <div className="rounded-2xl border border-[var(--rm-border)] bg-[var(--rm-surface)] p-3.5">
              <p className="text-[11px] font-semibold text-[var(--rm-ink-muted)]">{t('hotelHousekeeping.kpiLostItems')}</p>
              <p className="mt-1 text-xl font-bold text-[var(--rm-ink)] tabular-nums">
                {summary.lostItemsOpenCount}
              </p>
              <p className="text-[11px] text-[var(--rm-ink-muted)]">{t('hotelHousekeeping.kpiInStorage')}</p>
            </div>
            <div className="rounded-2xl border border-[var(--rm-border)] bg-[var(--rm-surface)] p-3.5">
              <p className="text-[11px] font-semibold text-[var(--rm-ink-muted)]">{t('hotelHousekeeping.kpiComplexRevenue')}</p>
              <p className="mt-1 text-lg font-bold text-[var(--rm-ink)] tabular-nums">
                {formatFcfa(summary.complexServicesRevenueXof)}
              </p>
              <p className="text-[11px] text-[var(--rm-ink-muted)] tabular-nums">
                {t('hotelHousekeeping.kpiPending', { count: summary.complexServicesPendingCount })}
              </p>
            </div>
          </div>
        )}

        {/* Navigation par onglets adaptée au rôle */}
        {visibleTabs.length > 1 && (
          <div className="inline-flex flex-wrap rounded-xl border border-[var(--rm-border)] bg-[var(--rm-surface)] p-1 gap-1">
            {visibleTabs.map((item) => {
              const tabLabel = t(`hotelHousekeeping.tabs.${item.id}`, { defaultValue: item.label });
              return (
                <button
                  key={item.id}
                  type="button"
                  onClick={() => selectTab(item.id)}
                  className={`min-h-[38px] rounded-lg px-3.5 py-2 text-xs font-semibold transition-colors cursor-pointer ${
                    tab === item.id
                      ? 'bg-[#1D2623] text-white dark:bg-[#2E8A73]'
                      : 'text-[var(--rm-ink-muted)] hover:text-[var(--rm-ink)]'
                  }`}
                >
                  {item.id === 'rooms' ? `${tabLabel} (${rooms.length})` : tabLabel}
                </button>
              );
            })}
          </div>
        )}

        {tab === 'housekeeping' ? (
          <HousekeepingProPanel
            rooms={rooms}
            staff={staff}
            canWrite={canWrite}
            canInspect={roleView !== 'AGENT' && (canManage || roleView === 'GOUVERNANTE')}
            agentOnly={roleView === 'AGENT'}
            refreshTick={refreshTick}
            onChanged={handleDataChanged}
          />
        ) : tab === 'maintenance' ? (
          <MaintenanceProPanel
            rooms={rooms}
            staff={staff}
            canWrite={canWrite}
            canValidateReturn={canManage || roleView === 'GOUVERNANTE' || roleView === 'TECHNICIEN'}
            refreshTick={refreshTick}
            onRoomsChanged={handleDataChanged}
          />
        ) : tab === 'complex' ? (
          <ComplexOperationsPanel
            rooms={rooms}
            activeStays={activeStays}
            canWrite={canWrite}
            canManage={canManage}
            refreshTick={refreshTick}
            onChanged={handleDataChanged}
          />
        ) : tab === 'inventory' ? (
          <HotelInventoryPanel canWrite={canWrite} />
        ) : tab === 'requests' ? (
          <RoomServiceRequestsPanel canWrite={canWrite} refreshTick={refreshTick} />
        ) : (
          <>
            <div className="flex flex-wrap gap-2">
              {STATUS_FILTERS.map((item) => {
                const active = filter === item.value;
                return (
                  <button
                    key={item.value}
                    type="button"
                    onClick={() => setFilter(item.value)}
                    className={`min-h-[38px] rounded-xl border px-3 py-2 text-xs font-semibold transition-colors cursor-pointer ${
                      active
                        ? 'bg-[#1D2623] text-white border-[#1D2623] dark:bg-[#1F6F5C] dark:border-[#3BA38A]'
                        : 'bg-[var(--rm-surface)] text-[var(--rm-ink)] border-[var(--rm-border)] hover:bg-[var(--rm-surface-soft)]'
                    }`}
                  >
                    {t(`hotelHousekeeping.filters.${item.value}`, { defaultValue: item.label })}{' '}
                    <span className="ml-1 opacity-75 tabular-nums">({counts[item.value] || 0})</span>
                  </button>
                );
              })}
            </div>

            {filteredRooms.length > 0 ? (
              <div className="grid grid-cols-1 md:grid-cols-2 xl:grid-cols-3 gap-4">
                {filteredRooms.map((room) => {
                  const isOccupied = room.status === 'OCCUPIED';
                  const isBusy = busyId === room.id;
                  return (
                    <div
                      key={room.id}
                      className={`rounded-2xl border bg-[var(--rm-surface)] p-4 space-y-3 ${ROOM_CARD_BORDER[room.status]}`}
                    >
                      <div className="flex items-start justify-between gap-2">
                        <div>
                          <div className="flex items-center gap-2">
                            <p className="text-lg font-bold text-[var(--rm-ink)] tabular-nums">
                              {t('hotelHousekeeping.roomLabel', { number: room.number })}
                            </p>
                            <span className="text-xs font-semibold text-[var(--rm-ink-muted)]">
                              {room.floor}
                            </span>
                          </div>
                          <p className="text-xs text-[var(--rm-ink-muted)]">
                            {room.roomTypeName}
                            {room.currentGuestName ? ` · ${room.currentGuestName}` : ''}
                          </p>
                        </div>
                        <span
                          className={`rounded-md border px-2 py-0.5 text-[11px] font-semibold shrink-0 ${ROOM_STATUS_BADGE[room.status]}`}
                        >
                          {t(`hotelEnums.roomStatus.${room.status}`, { defaultValue: HOTEL_ROOM_STATUS_LABELS[room.status] })}
                        </span>
                      </div>

                      <div>
                        <label className="block text-[11px] font-semibold text-[var(--rm-ink-muted)] mb-1">
                          {t('hotelHousekeeping.noteLabel')}
                        </label>
                        <input
                          type="text"
                          value={notesDraft[room.id] ?? ''}
                          onChange={(e) =>
                            setNotesDraft((prev) => ({
                              ...prev,
                              [room.id]: e.target.value,
                            }))
                          }
                          disabled={!canWrite}
                          placeholder={t('hotelHousekeeping.notePlaceholder')}
                          className="min-h-[40px] w-full rounded-xl border border-[var(--rm-border)] bg-[var(--rm-surface-soft)] px-3 py-2 text-xs text-[var(--rm-ink)] outline-none focus:border-[#2E8A73]"
                        />
                      </div>

                      {canWrite && (
                        <div className="flex flex-wrap gap-2 pt-1">
                          {!isOccupied && room.status !== 'CLEANING' && (
                            <button
                              type="button"
                              disabled={isBusy}
                              onClick={() => void updateRoomStatus(room, 'CLEANING')}
                              className="inline-flex min-h-[38px] items-center gap-1 rounded-lg bg-amber-500 px-2.5 py-1.5 text-xs font-semibold text-white hover:bg-amber-600 disabled:opacity-50 cursor-pointer"
                            >
                              <Brush className="h-3.5 w-3.5" />
                              <span>{t('hotelHousekeeping.btnCleaning')}</span>
                            </button>
                          )}
                          {!isOccupied && room.status !== 'INSPECTION' && (
                            <button
                              type="button"
                              disabled={isBusy}
                              onClick={() => void updateRoomStatus(room, 'INSPECTION')}
                              className="inline-flex min-h-[38px] items-center gap-1 rounded-lg bg-sky-600 px-2.5 py-1.5 text-xs font-semibold text-white hover:bg-sky-700 disabled:opacity-50 cursor-pointer"
                            >
                              <ClipboardCheck className="h-3.5 w-3.5" />
                              <span>{t('hotelHousekeeping.btnInspect')}</span>
                            </button>
                          )}
                          {!isOccupied && room.status !== 'AVAILABLE' && (
                            <button
                              type="button"
                              disabled={isBusy}
                              onClick={() => void updateRoomStatus(room, 'AVAILABLE')}
                              className="inline-flex min-h-[38px] items-center gap-1 rounded-lg bg-emerald-600 px-2.5 py-1.5 text-xs font-semibold text-white hover:bg-emerald-700 disabled:opacity-50 cursor-pointer"
                            >
                              <CheckCircle2 className="h-3.5 w-3.5" />
                              <span>{t('hotelHousekeeping.btnAvailable')}</span>
                            </button>
                          )}
                          {room.status !== 'DIRTY' && (
                            <button
                              type="button"
                              disabled={isBusy}
                              onClick={() => void updateRoomStatus(room, 'DIRTY')}
                              className="inline-flex min-h-[38px] items-center gap-1 rounded-lg border border-rose-300 bg-rose-50 dark:bg-rose-950/30 px-2.5 py-1.5 text-xs font-semibold text-rose-700 dark:text-rose-300 hover:bg-rose-100 disabled:opacity-50 cursor-pointer"
                            >
                              <Sparkles className="h-3.5 w-3.5" />
                              <span>{t('hotelHousekeeping.btnDirty')}</span>
                            </button>
                          )}
                          {!isOccupied && room.status !== 'MAINTENANCE' && (
                            <button
                              type="button"
                              disabled={isBusy}
                              onClick={() => void updateRoomStatus(room, 'MAINTENANCE')}
                              className="inline-flex min-h-[38px] items-center gap-1 rounded-lg border border-[var(--rm-border)] bg-[var(--rm-surface-soft)] px-2.5 py-1.5 text-xs font-semibold text-[var(--rm-ink)] hover:bg-[var(--rm-surface-muted)] disabled:opacity-50 cursor-pointer"
                            >
                              <Wrench className="h-3.5 w-3.5" />
                              <span>{t('hotelHousekeeping.btnMaintenance')}</span>
                            </button>
                          )}
                        </div>
                      )}
                    </div>
                  );
                })}
              </div>
            ) : (
              <div className="rounded-2xl border border-dashed border-[var(--rm-border)] bg-[var(--rm-surface)] p-10 text-center text-sm text-[var(--rm-ink-muted)]">
                {t('hotelHousekeeping.noRoomsFilter')}
              </div>
            )}
          </>
        )}
      </div>
    </RestaurantLayout>
  );
}
