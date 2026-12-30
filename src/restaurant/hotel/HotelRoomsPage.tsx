import React, { useCallback, useEffect, useMemo, useState } from 'react';
import { useTranslation } from 'react-i18next';
import {
  BedDouble,
  Edit3,
  Layers,
  Plus,
  QrCode,
  RefreshCw,
  Trash2,
  Users,
  X,
} from 'lucide-react';
import { RestaurantLayout } from '../RestaurantLayout';
import { useAuth } from '../../app/providers/AuthProvider';
import { useToast } from '../../components/Toast';
import { apiFetch } from '../../services/api';
import { formatFcfa } from '../../utils/format';
import {
  HOTEL_ROOM_STATUS_LABELS,
  type HotelRoom,
  type HotelRoomStatus,
  type HotelRoomType,
} from '../../shared/hotel';
import { ROOM_STATUS_BADGE } from './hotelUi';
import { DynamicRatesPanel, IcalSyncPanel } from './HotelRatesIcalPanels';
import { HotelRoomQrPanel } from './HotelRoomQrPanel';

export function HotelRoomsPage() {
  const { t } = useTranslation();
  const { can } = useAuth();
  const { notify } = useToast();
  const canManage = can('hotel:manage');

  const [tab, setTab] = useState<'rooms' | 'types' | 'rates' | 'qr' | 'ical'>('rooms');
  const [highlightQrRoomId, setHighlightQrRoomId] = useState<string | null>(null);
  const [rooms, setRooms] = useState<HotelRoom[]>([]);
  const [roomTypes, setRoomTypes] = useState<HotelRoomType[]>([]);
  const [loading, setLoading] = useState(true);
  const [statusFilter, setStatusFilter] = useState<'ALL' | HotelRoomStatus>('ALL');

  // Modals
  const [typeModalOpen, setTypeModalOpen] = useState(false);
  const [editingType, setEditingType] = useState<HotelRoomType | null>(null);
  const [typeForm, setTypeForm] = useState({
    name: '',
    code: '',
    description: '',
    baseRateXof: 35000,
    capacityAdults: 2,
    capacityChildren: 0,
    amenitiesText: t('hotelRooms.defaultAmenities'),
    active: true,
  });

  const [roomModalOpen, setRoomModalOpen] = useState(false);
  const [editingRoom, setEditingRoom] = useState<HotelRoom | null>(null);
  const [roomForm, setRoomForm] = useState({
    roomTypeId: '',
    number: '',
    floor: t('hotelRooms.defaultFloor'),
    status: 'AVAILABLE' as HotelRoomStatus,
    housekeepingNote: '',
    active: true,
  });

  const [confirmDelete, setConfirmDelete] = useState<
    { kind: 'room' | 'type'; id: string; label: string } | null
  >(null);
  const [saving, setSaving] = useState(false);

  const loadAll = useCallback(async () => {
    try {
      setLoading(true);
      const [typesRes, roomsRes] = await Promise.all([
        apiFetch<{ roomTypes: HotelRoomType[] }>('/api/restaurant/hotel/room-types'),
        apiFetch<{ rooms: HotelRoom[] }>('/api/restaurant/hotel/rooms'),
      ]);
      setRoomTypes(typesRes.roomTypes);
      setRooms(roomsRes.rooms);
    } catch (err) {
      notify(err instanceof Error ? err.message : t('hotelRooms.loadError'), 'error');
    } finally {
      setLoading(false);
    }
  }, [notify, t]);

  useEffect(() => {
    void loadAll();
  }, [loadAll]);

  const filteredRooms = useMemo(
    () =>
      statusFilter === 'ALL'
        ? rooms
        : rooms.filter((r) => r.status === statusFilter),
    [rooms, statusFilter],
  );

  const openNewType = () => {
    setEditingType(null);
    setTypeForm({
      name: '',
      code: '',
      description: '',
      baseRateXof: 35000,
      capacityAdults: 2,
      capacityChildren: 0,
      amenitiesText: t('hotelRooms.defaultAmenities'),
      active: true,
    });
    setTypeModalOpen(true);
  };

  const openEditType = (rt: HotelRoomType) => {
    setEditingType(rt);
    setTypeForm({
      name: rt.name,
      code: rt.code,
      description: rt.description,
      baseRateXof: rt.baseRateXof,
      capacityAdults: rt.capacityAdults,
      capacityChildren: rt.capacityChildren,
      amenitiesText: rt.amenities.join(', '),
      active: rt.active,
    });
    setTypeModalOpen(true);
  };

  const submitType = async (e: React.FormEvent) => {
    e.preventDefault();
    try {
      setSaving(true);
      const amenities = typeForm.amenitiesText
        .split(',')
        .map((s) => s.trim())
        .filter(Boolean);
      const payload = {
        name: typeForm.name,
        code: typeForm.code,
        description: typeForm.description,
        baseRateXof: Number(typeForm.baseRateXof),
        capacityAdults: Number(typeForm.capacityAdults),
        capacityChildren: Number(typeForm.capacityChildren),
        amenities,
        active: typeForm.active,
      };
      if (editingType) {
        await apiFetch(`/api/restaurant/hotel/room-types/${editingType.id}`, {
          method: 'PATCH',
          body: JSON.stringify(payload),
        });
        notify(t('hotelRooms.typeUpdated'), 'success');
      } else {
        await apiFetch('/api/restaurant/hotel/room-types', {
          method: 'POST',
          body: JSON.stringify(payload),
        });
        notify(t('hotelRooms.typeCreated'), 'success');
      }
      setTypeModalOpen(false);
      await loadAll();
    } catch (err) {
      notify(err instanceof Error ? err.message : t('hotelRooms.saveError'), 'error');
    } finally {
      setSaving(false);
    }
  };

  const openNewRoom = () => {
    if (roomTypes.length === 0) {
      notify(t('hotelRooms.createTypeFirst'), 'error');
      setTab('types');
      return;
    }
    setEditingRoom(null);
    setRoomForm({
      roomTypeId: roomTypes[0].id,
      number: '',
      floor: t('hotelRooms.defaultFloor'),
      status: 'AVAILABLE',
      housekeepingNote: '',
      active: true,
    });
    setRoomModalOpen(true);
  };

  const openEditRoom = (room: HotelRoom) => {
    setEditingRoom(room);
    setRoomForm({
      roomTypeId: room.roomTypeId,
      number: room.number,
      floor: room.floor,
      status: room.status,
      housekeepingNote: room.housekeepingNote,
      active: room.active,
    });
    setRoomModalOpen(true);
  };

  const submitRoom = async (e: React.FormEvent) => {
    e.preventDefault();
    try {
      setSaving(true);
      if (editingRoom) {
        await apiFetch(`/api/restaurant/hotel/rooms/${editingRoom.id}`, {
          method: 'PATCH',
          body: JSON.stringify(roomForm),
        });
        notify(t('hotelRooms.roomUpdated'), 'success');
      } else {
        await apiFetch('/api/restaurant/hotel/rooms', {
          method: 'POST',
          body: JSON.stringify(roomForm),
        });
        notify(t('hotelRooms.roomCreated'), 'success');
      }
      setRoomModalOpen(false);
      await loadAll();
    } catch (err) {
      notify(err instanceof Error ? err.message : t('hotelRooms.saveError'), 'error');
    } finally {
      setSaving(false);
    }
  };

  const handleConfirmDelete = async () => {
    if (!confirmDelete) return;
    try {
      setSaving(true);
      const endpoint =
        confirmDelete.kind === 'room'
          ? `/api/restaurant/hotel/rooms/${confirmDelete.id}`
          : `/api/restaurant/hotel/room-types/${confirmDelete.id}`;
      await apiFetch(endpoint, { method: 'DELETE' });
      notify(t('hotelRooms.deleted'), 'success');
      setConfirmDelete(null);
      await loadAll();
    } catch (err) {
      notify(err instanceof Error ? err.message : t('hotelRooms.deleteError'), 'error');
    } finally {
      setSaving(false);
    }
  };

  return (
    <RestaurantLayout
      title={t('hotelRooms.pageTitle')}
      actions={
        <div className="flex flex-wrap items-center gap-2">
          <button
            type="button"
            onClick={() => void loadAll()}
            className="inline-flex items-center gap-1.5 rounded-xl border border-[var(--rm-border)] bg-[var(--rm-surface)] px-3 py-2 text-xs font-semibold text-[var(--rm-ink)] hover:bg-[var(--rm-surface-soft)] cursor-pointer"
          >
            <RefreshCw className={`w-3.5 h-3.5 ${loading ? 'animate-spin' : ''}`} />
            <span>{t('hotelRooms.refresh')}</span>
          </button>
          {canManage && tab === 'types' && (
            <button
              type="button"
              onClick={openNewType}
              className="inline-flex items-center gap-1.5 rounded-xl bg-[#2E8A73] px-3.5 py-2 text-xs font-bold text-white hover:bg-[#23725E] cursor-pointer"
            >
              <Plus className="w-3.5 h-3.5" />
              <span>{t('hotelRooms.newType')}</span>
            </button>
          )}
          {canManage && tab === 'rooms' && (
            <button
              type="button"
              onClick={openNewRoom}
              className="inline-flex items-center gap-1.5 rounded-xl bg-[#1F6F5C] px-3.5 py-2 text-xs font-bold text-white hover:bg-[#185849] cursor-pointer"
            >
              <Plus className="w-3.5 h-3.5" />
              <span>{t('hotelRooms.newRoom')}</span>
            </button>
          )}
        </div>
      }
    >
      <div className="space-y-5">
        {/* Tabs */}
        <div className="qr-chevalet-screen-only inline-flex flex-wrap rounded-xl border border-[var(--rm-border)] bg-[var(--rm-surface)] p-1">
          <button
            type="button"
            onClick={() => setTab('rooms')}
            className={`inline-flex items-center gap-2 rounded-lg px-4 py-2 text-xs font-bold cursor-pointer ${
              tab === 'rooms'
                ? 'bg-[#1D2623] text-white dark:bg-[#1F6F5C]'
                : 'text-[var(--rm-ink-muted)] hover:text-[var(--rm-ink)]'
            }`}
          >
            <BedDouble className="w-3.5 h-3.5" />
            <span>{t('hotelRooms.tabRooms', { count: rooms.length })}</span>
          </button>
          <button
            type="button"
            onClick={() => setTab('types')}
            className={`inline-flex items-center gap-2 rounded-lg px-4 py-2 text-xs font-bold cursor-pointer ${
              tab === 'types'
                ? 'bg-[#1D2623] text-white dark:bg-[#2E8A73]'
                : 'text-[var(--rm-ink-muted)] hover:text-[var(--rm-ink)]'
            }`}
          >
            <Layers className="w-3.5 h-3.5" />
            <span>{t('hotelRooms.tabTypes', { count: roomTypes.length })}</span>
          </button>
          <button
            type="button"
            onClick={() => setTab('rates')}
            className={`inline-flex items-center gap-2 rounded-lg px-4 py-2 text-xs font-bold cursor-pointer ${
              tab === 'rates'
                ? 'bg-[#1D2623] text-white dark:bg-[#2E8A73]'
                : 'text-[var(--rm-ink-muted)] hover:text-[var(--rm-ink)]'
            }`}
          >
            <span>{t('hotelRooms.tabRates')}</span>
          </button>
          <button
            type="button"
            onClick={() => {
              setHighlightQrRoomId(null);
              setTab('qr');
            }}
            className={`inline-flex items-center gap-2 rounded-lg px-4 py-2 text-xs font-bold cursor-pointer ${
              tab === 'qr'
                ? 'bg-[#1D2623] text-white dark:bg-[#2E8A73]'
                : 'text-[var(--rm-ink-muted)] hover:text-[var(--rm-ink)]'
            }`}
          >
            <QrCode className="w-3.5 h-3.5" />
            <span>{t('hotelRooms.tabQr')}</span>
          </button>
          <button
            type="button"
            onClick={() => setTab('ical')}
            className={`inline-flex items-center gap-2 rounded-lg px-4 py-2 text-xs font-bold cursor-pointer ${
              tab === 'ical'
                ? 'bg-[#1D2623] text-white dark:bg-[#2E8A73]'
                : 'text-[var(--rm-ink-muted)] hover:text-[var(--rm-ink)]'
            }`}
          >
            <span>{t('hotelRooms.tabIcal')}</span>
          </button>
        </div>

        {tab === 'rates' ? (
          <DynamicRatesPanel roomTypes={roomTypes} canManage={canManage} />
        ) : tab === 'qr' ? (
          <HotelRoomQrPanel rooms={rooms} highlightRoomId={highlightQrRoomId} />
        ) : tab === 'ical' ? (
          <IcalSyncPanel rooms={rooms} canManage={canManage} />
        ) : tab === 'rooms' ? (
          <div className="space-y-4">
            <div className="flex flex-wrap gap-2">
              {(['ALL', 'AVAILABLE', 'OCCUPIED', 'DIRTY', 'CLEANING', 'MAINTENANCE'] as const).map(
                (st) => (
                  <button
                    key={st}
                    type="button"
                    onClick={() => setStatusFilter(st)}
                    className={`rounded-lg border px-3 py-1.5 text-xs font-semibold cursor-pointer ${
                      statusFilter === st
                        ? 'bg-[#1F6F5C] text-white border-[#1F6F5C]'
                        : 'bg-[var(--rm-surface)] text-[var(--rm-ink)] border-[var(--rm-border)] hover:bg-[var(--rm-surface-soft)]'
                    }`}
                  >
                    {st === 'ALL'
                      ? t('hotelRooms.filterAll')
                      : t(`hotelEnums.roomStatus.${st}`, {
                          defaultValue: HOTEL_ROOM_STATUS_LABELS[st],
                        })}
                  </button>
                ),
              )}
            </div>

            <div className="rounded-2xl border border-[var(--rm-border)] bg-[var(--rm-surface)] overflow-hidden">
              <div className="overflow-x-auto">
                <table className="w-full text-left text-xs">
                  <thead className="bg-[var(--rm-surface-soft)] text-[var(--rm-ink-muted)] border-b border-[var(--rm-border)]">
                    <tr>
                      <th className="px-4 py-3 font-bold">{t('hotelRooms.colNumber')}</th>
                      <th className="px-4 py-3 font-bold">{t('hotelRooms.colFloor')}</th>
                      <th className="px-4 py-3 font-bold">{t('hotelRooms.colType')}</th>
                      <th className="px-4 py-3 font-bold">{t('hotelRooms.colRate')}</th>
                      <th className="px-4 py-3 font-bold">{t('hotelRooms.colStatus')}</th>
                      <th className="px-4 py-3 font-bold">{t('hotelRooms.colGuestNote')}</th>
                      <th className="px-4 py-3 font-bold text-right">{t('hotelRooms.colActions')}</th>
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-[var(--rm-border)]">
                    {filteredRooms.length > 0 ? (
                      filteredRooms.map((room) => (
                        <tr key={room.id} className="hover:bg-[var(--rm-surface-soft)]/50">
                          <td className="px-4 py-3 font-extrabold text-[var(--rm-ink)]">
                            {room.number}
                          </td>
                          <td className="px-4 py-3 text-[var(--rm-ink-muted)]">{room.floor}</td>
                          <td className="px-4 py-3 font-semibold text-[var(--rm-ink)]">
                            {room.roomTypeName}
                            {!room.active && (
                              <span className="ml-2 text-[10px] text-rose-500 font-bold">
                                {t('hotelRooms.disabledTag')}
                              </span>
                            )}
                          </td>
                          <td className="px-4 py-3 font-bold text-[var(--rm-ink)]">
                            {formatFcfa(room.baseRateXof || 0)}
                          </td>
                          <td className="px-4 py-3">
                            <span
                              className={`inline-block rounded-md border px-2 py-0.5 text-[11px] font-bold ${ROOM_STATUS_BADGE[room.status]}`}
                            >
                              {t(`hotelEnums.roomStatus.${room.status}`, {
                                defaultValue: HOTEL_ROOM_STATUS_LABELS[room.status],
                              })}
                            </span>
                          </td>
                          <td className="px-4 py-3 text-[var(--rm-ink-muted)] max-w-xs truncate">
                            {room.currentGuestName || room.housekeepingNote || '—'}
                          </td>
                          <td className="px-4 py-3 text-right">
                            <div className="inline-flex items-center gap-1.5">
                              <button
                                type="button"
                                onClick={() => {
                                  setHighlightQrRoomId(room.id);
                                  setTab('qr');
                                }}
                                className="inline-flex items-center gap-1 rounded-lg border border-[#2E8A73]/40 bg-[#2E8A73]/10 px-2 py-1.5 text-[11px] font-bold text-[#1B5B4B] dark:text-[#5EEAD4] hover:bg-[#2E8A73]/20 cursor-pointer"
                                title={t('hotelRooms.qrTooltip')}
                                aria-label={t('hotelRooms.qrAria', { number: room.number })}
                              >
                                <QrCode className="w-3.5 h-3.5" />
                                <span>QR</span>
                              </button>
                              {canManage && (
                                <>
                                  <button
                                    type="button"
                                    onClick={() => openEditRoom(room)}
                                    className="rounded-lg border border-[var(--rm-border)] p-1.5 text-[var(--rm-ink)] hover:bg-[var(--rm-surface-muted)] cursor-pointer"
                                    aria-label={t('hotelRooms.editRoomAria')}
                                  >
                                    <Edit3 className="w-3.5 h-3.5" />
                                  </button>
                                  <button
                                    type="button"
                                    onClick={() =>
                                      setConfirmDelete({
                                        kind: 'room',
                                        id: room.id,
                                        label: t('hotelRooms.deleteRoomLabel', {
                                          number: room.number,
                                        }),
                                      })
                                    }
                                    className="rounded-lg border border-rose-200 p-1.5 text-rose-600 hover:bg-rose-50 cursor-pointer"
                                    aria-label={t('hotelRooms.deleteRoomAria')}
                                  >
                                    <Trash2 className="w-3.5 h-3.5" />
                                  </button>
                                </>
                              )}
                            </div>
                          </td>
                        </tr>
                      ))
                    ) : (
                      <tr>
                        <td
                          colSpan={7}
                          className="px-4 py-8 text-center text-[var(--rm-ink-muted)]"
                        >
                          {t('hotelRooms.emptyRooms')}
                        </td>
                      </tr>
                    )}
                  </tbody>
                </table>
              </div>
            </div>
          </div>
        ) : (
          <div className="grid grid-cols-1 md:grid-cols-2 xl:grid-cols-3 gap-4">
            {roomTypes.length > 0 ? (
              roomTypes.map((rt) => (
                <div
                  key={rt.id}
                  className="rounded-2xl border border-[var(--rm-border)] bg-[var(--rm-surface)] p-5 space-y-3"
                >
                  <div className="flex items-start justify-between gap-2">
                    <div>
                      <div className="flex items-center gap-2">
                        <h3 className="text-sm font-extrabold text-[var(--rm-ink)]">
                          {rt.name}
                        </h3>
                        <span className="rounded-md bg-[var(--rm-surface-soft)] border border-[var(--rm-border)] px-1.5 py-0.5 text-[10px] font-mono font-bold text-[var(--rm-ink-muted)]">
                          {rt.code}
                        </span>
                      </div>
                      <p className="mt-1 text-lg font-extrabold text-[#1F6F5C] dark:text-[#56C0A6]">
                        {formatFcfa(rt.baseRateXof)}{' '}
                        <span className="text-xs font-medium text-[var(--rm-ink-muted)]">
                          {t('hotelRooms.perNight')}
                        </span>
                      </p>
                    </div>
                    {canManage && (
                      <div className="flex items-center gap-1">
                        <button
                          type="button"
                          onClick={() => openEditType(rt)}
                          className="rounded-lg border border-[var(--rm-border)] p-1.5 text-[var(--rm-ink)] hover:bg-[var(--rm-surface-muted)] cursor-pointer"
                          aria-label={t('hotelRooms.editTypeAria')}
                        >
                          <Edit3 className="w-3.5 h-3.5" />
                        </button>
                        <button
                          type="button"
                          onClick={() =>
                            setConfirmDelete({
                              kind: 'type',
                              id: rt.id,
                              label: t('hotelRooms.deleteTypeLabel', { name: rt.name }),
                            })
                          }
                          className="rounded-lg border border-rose-200 p-1.5 text-rose-600 hover:bg-rose-50 cursor-pointer"
                          aria-label={t('hotelRooms.deleteTypeAria')}
                        >
                          <Trash2 className="w-3.5 h-3.5" />
                        </button>
                      </div>
                    )}
                  </div>

                  {rt.description && (
                    <p className="text-xs text-[var(--rm-ink-muted)] leading-relaxed">
                      {rt.description}
                    </p>
                  )}

                  <div className="flex items-center gap-4 text-xs text-[var(--rm-ink)]">
                    <span className="inline-flex items-center gap-1 font-semibold">
                      <Users className="w-3.5 h-3.5 text-[#2E8A73] dark:text-[#56C0A6]" />
                      {t('hotelRooms.adultsShort', { count: rt.capacityAdults })}
                      {rt.capacityChildren > 0
                        ? ` ${t('hotelRooms.childrenShort', { count: rt.capacityChildren })}`
                        : ''}
                    </span>
                    <span className="inline-flex items-center gap-1 font-semibold">
                      <BedDouble className="w-3.5 h-3.5 text-[#1F6F5C] dark:text-[#56C0A6]" />
                      {t('hotelRooms.roomCount', { count: rt.roomsCount ?? 0 })} (
                      {t('hotelRooms.freeCount', { count: rt.availableRoomsCount ?? 0 })})
                    </span>
                  </div>

                  {rt.amenities.length > 0 && (
                    <div className="flex flex-wrap gap-1.5 pt-1">
                      {rt.amenities.map((amenity) => (
                        <span
                          key={amenity}
                          className="rounded-md bg-[var(--rm-surface-soft)] border border-[var(--rm-border)] px-2 py-0.5 text-[10px] font-semibold text-[var(--rm-ink-muted)]"
                        >
                          {amenity}
                        </span>
                      ))}
                    </div>
                  )}
                </div>
              ))
            ) : (
              <div className="md:col-span-2 xl:col-span-3 rounded-2xl border border-dashed border-[var(--rm-border)] bg-[var(--rm-surface)] p-10 text-center space-y-3">
                <p className="text-sm font-bold text-[var(--rm-ink)]">
                  {t('hotelRooms.emptyTypes')}
                </p>
                {canManage && (
                  <button
                    type="button"
                    onClick={openNewType}
                    className="inline-flex items-center gap-1.5 rounded-xl bg-[#2E8A73] px-4 py-2 text-xs font-bold text-white cursor-pointer"
                  >
                    <Plus className="w-3.5 h-3.5" />
                    <span>{t('hotelRooms.createTypeBtn')}</span>
                  </button>
                )}
              </div>
            )}
          </div>
        )}
      </div>

      {/* Modal Type de chambre */}
      {typeModalOpen && (
        <div className="fixed inset-0 z-50 flex items-center justify-center bg-black/50 p-4">
          <div className="w-full max-w-lg rounded-2xl border border-[var(--rm-border)] bg-[var(--rm-surface)] shadow-2xl">
            <div className="flex items-center justify-between px-5 py-4 border-b border-[var(--rm-border)]">
              <h3 className="text-sm font-extrabold text-[var(--rm-ink)]">
                {editingType ? t('hotelRooms.editTypeTitle') : t('hotelRooms.newTypeTitle')}
              </h3>
              <button
                type="button"
                onClick={() => setTypeModalOpen(false)}
                className="p-1 text-[var(--rm-ink-muted)] hover:text-[var(--rm-ink)] cursor-pointer"
              >
                <X className="w-4 h-4" />
              </button>
            </div>
            <form onSubmit={submitType} className="p-5 space-y-3.5 text-xs">
              <div className="grid grid-cols-1 sm:grid-cols-3 gap-3">
                <div className="sm:col-span-2">
                  <label className="block font-semibold text-[var(--rm-ink)] mb-1">
                    {t('hotelRooms.categoryName')}
                  </label>
                  <input
                    required
                    type="text"
                    value={typeForm.name}
                    onChange={(e) => setTypeForm({ ...typeForm, name: e.target.value })}
                    placeholder={t('hotelRooms.categoryNamePlaceholder')}
                    className="w-full rounded-xl border border-[var(--rm-border)] bg-[var(--rm-surface-soft)] px-3 py-2 text-[var(--rm-ink)]"
                  />
                </div>
                <div>
                  <label className="block font-semibold text-[var(--rm-ink)] mb-1">
                    {t('hotelRooms.shortCode')}
                  </label>
                  <input
                    type="text"
                    value={typeForm.code}
                    onChange={(e) => setTypeForm({ ...typeForm, code: e.target.value })}
                    placeholder={t('hotelRooms.codePlaceholder')}
                    className="w-full rounded-xl border border-[var(--rm-border)] bg-[var(--rm-surface-soft)] px-3 py-2 text-[var(--rm-ink)] uppercase"
                  />
                </div>
              </div>
              <div className="grid grid-cols-3 gap-3">
                <div>
                  <label className="block font-semibold text-[var(--rm-ink)] mb-1">
                    {t('hotelRooms.ratePerNightLabel')}
                  </label>
                  <input
                    required
                    min={0}
                    type="number"
                    value={typeForm.baseRateXof}
                    onChange={(e) =>
                      setTypeForm({ ...typeForm, baseRateXof: Number(e.target.value) })
                    }
                    className="w-full rounded-xl border border-[var(--rm-border)] bg-[var(--rm-surface-soft)] px-3 py-2 text-[var(--rm-ink)]"
                  />
                </div>
                <div>
                  <label className="block font-semibold text-[var(--rm-ink)] mb-1">
                    {t('hotelRooms.maxAdults')}
                  </label>
                  <input
                    min={1}
                    max={20}
                    type="number"
                    value={typeForm.capacityAdults}
                    onChange={(e) =>
                      setTypeForm({ ...typeForm, capacityAdults: Number(e.target.value) })
                    }
                    className="w-full rounded-xl border border-[var(--rm-border)] bg-[var(--rm-surface-soft)] px-3 py-2 text-[var(--rm-ink)]"
                  />
                </div>
                <div>
                  <label className="block font-semibold text-[var(--rm-ink)] mb-1">
                    {t('hotelRooms.maxChildren')}
                  </label>
                  <input
                    min={0}
                    max={20}
                    type="number"
                    value={typeForm.capacityChildren}
                    onChange={(e) =>
                      setTypeForm({ ...typeForm, capacityChildren: Number(e.target.value) })
                    }
                    className="w-full rounded-xl border border-[var(--rm-border)] bg-[var(--rm-surface-soft)] px-3 py-2 text-[var(--rm-ink)]"
                  />
                </div>
              </div>
              <div>
                <label className="block font-semibold text-[var(--rm-ink)] mb-1">
                  {t('hotelRooms.description')}
                </label>
                <textarea
                  rows={2}
                  value={typeForm.description}
                  onChange={(e) => setTypeForm({ ...typeForm, description: e.target.value })}
                  className="w-full rounded-xl border border-[var(--rm-border)] bg-[var(--rm-surface-soft)] px-3 py-2 text-[var(--rm-ink)]"
                />
              </div>
              <div>
                <label className="block font-semibold text-[var(--rm-ink)] mb-1">
                  {t('hotelRooms.amenitiesLabel')}
                </label>
                <input
                  type="text"
                  value={typeForm.amenitiesText}
                  onChange={(e) =>
                    setTypeForm({ ...typeForm, amenitiesText: e.target.value })
                  }
                  className="w-full rounded-xl border border-[var(--rm-border)] bg-[var(--rm-surface-soft)] px-3 py-2 text-[var(--rm-ink)]"
                />
              </div>
              <div className="flex justify-end gap-2 pt-2">
                <button
                  type="button"
                  onClick={() => setTypeModalOpen(false)}
                  className="rounded-xl border border-[var(--rm-border)] px-4 py-2 font-semibold text-[var(--rm-ink)] cursor-pointer"
                >
                  {t('hotelRooms.cancel')}
                </button>
                <button
                  type="submit"
                  disabled={saving}
                  className="rounded-xl bg-[#2E8A73] px-4 py-2 font-bold text-white hover:bg-[#23725E] disabled:opacity-50 cursor-pointer"
                >
                  {saving ? t('hotelRooms.saving') : t('hotelRooms.save')}
                </button>
              </div>
            </form>
          </div>
        </div>
      )}

      {/* Modal Chambre */}
      {roomModalOpen && (
        <div className="fixed inset-0 z-50 flex items-center justify-center bg-black/50 p-4">
          <div className="w-full max-w-md rounded-2xl border border-[var(--rm-border)] bg-[var(--rm-surface)] shadow-2xl">
            <div className="flex items-center justify-between px-5 py-4 border-b border-[var(--rm-border)]">
              <h3 className="text-sm font-extrabold text-[var(--rm-ink)]">
                {editingRoom ? t('hotelRooms.editRoomTitle') : t('hotelRooms.newRoomTitle')}
              </h3>
              <button
                type="button"
                onClick={() => setRoomModalOpen(false)}
                className="p-1 text-[var(--rm-ink-muted)] hover:text-[var(--rm-ink)] cursor-pointer"
              >
                <X className="w-4 h-4" />
              </button>
            </div>
            <form onSubmit={submitRoom} className="p-5 space-y-3.5 text-xs">
              <div className="grid grid-cols-2 gap-3">
                <div>
                  <label className="block font-semibold text-[var(--rm-ink)] mb-1">
                    {t('hotelRooms.numberLabel')}
                  </label>
                  <input
                    required
                    type="text"
                    value={roomForm.number}
                    onChange={(e) => setRoomForm({ ...roomForm, number: e.target.value })}
                    placeholder={t('hotelRooms.numberPlaceholder')}
                    className="w-full rounded-xl border border-[var(--rm-border)] bg-[var(--rm-surface-soft)] px-3 py-2 text-[var(--rm-ink)]"
                  />
                </div>
                <div>
                  <label className="block font-semibold text-[var(--rm-ink)] mb-1">
                    {t('hotelRooms.floorLabel')}
                  </label>
                  <input
                    type="text"
                    value={roomForm.floor}
                    onChange={(e) => setRoomForm({ ...roomForm, floor: e.target.value })}
                    placeholder={t('hotelRooms.floorPlaceholder')}
                    className="w-full rounded-xl border border-[var(--rm-border)] bg-[var(--rm-surface-soft)] px-3 py-2 text-[var(--rm-ink)]"
                  />
                </div>
              </div>
              <div>
                <label className="block font-semibold text-[var(--rm-ink)] mb-1">
                  {t('hotelRooms.roomTypeLabel')}
                </label>
                <select
                  required
                  value={roomForm.roomTypeId}
                  onChange={(e) => setRoomForm({ ...roomForm, roomTypeId: e.target.value })}
                  className="w-full rounded-xl border border-[var(--rm-border)] bg-[var(--rm-surface-soft)] px-3 py-2 text-[var(--rm-ink)]"
                >
                  {roomTypes.map((rt) => (
                    <option key={rt.id} value={rt.id}>
                      {t('hotelRooms.roomTypeOption', {
                        name: rt.name,
                        rate: formatFcfa(rt.baseRateXof),
                      })}
                    </option>
                  ))}
                </select>
              </div>
              <div>
                <label className="block font-semibold text-[var(--rm-ink)] mb-1">
                  {t('hotelRooms.initialStatusLabel')}
                </label>
                <select
                  value={roomForm.status}
                  onChange={(e) =>
                    setRoomForm({
                      ...roomForm,
                      status: e.target.value as HotelRoomStatus,
                    })
                  }
                  className="w-full rounded-xl border border-[var(--rm-border)] bg-[var(--rm-surface-soft)] px-3 py-2 text-[var(--rm-ink)]"
                >
                  {(['AVAILABLE', 'DIRTY', 'CLEANING', 'MAINTENANCE'] as const).map((st) => (
                    <option key={st} value={st}>
                      {t(`hotelEnums.roomStatus.${st}`, {
                        defaultValue: HOTEL_ROOM_STATUS_LABELS[st],
                      })}
                    </option>
                  ))}
                </select>
              </div>
              <div>
                <label className="block font-semibold text-[var(--rm-ink)] mb-1">
                  {t('hotelRooms.internalNoteLabel')}
                </label>
                <input
                  type="text"
                  value={roomForm.housekeepingNote}
                  onChange={(e) =>
                    setRoomForm({ ...roomForm, housekeepingNote: e.target.value })
                  }
                  className="w-full rounded-xl border border-[var(--rm-border)] bg-[var(--rm-surface-soft)] px-3 py-2 text-[var(--rm-ink)]"
                />
              </div>
              <label className="inline-flex items-center gap-2 font-semibold text-[var(--rm-ink)]">
                <input
                  type="checkbox"
                  checked={roomForm.active}
                  onChange={(e) => setRoomForm({ ...roomForm, active: e.target.checked })}
                />
                <span>{t('hotelRooms.activeBookable')}</span>
              </label>
              <div className="flex justify-end gap-2 pt-2">
                <button
                  type="button"
                  onClick={() => setRoomModalOpen(false)}
                  className="rounded-xl border border-[var(--rm-border)] px-4 py-2 font-semibold text-[var(--rm-ink)] cursor-pointer"
                >
                  {t('hotelRooms.cancel')}
                </button>
                <button
                  type="submit"
                  disabled={saving}
                  className="rounded-xl bg-[#1F6F5C] px-4 py-2 font-bold text-white hover:bg-[#185849] disabled:opacity-50 cursor-pointer"
                >
                  {saving ? t('hotelRooms.saving') : t('hotelRooms.save')}
                </button>
              </div>
            </form>
          </div>
        </div>
      )}

      {/* Modal confirmation suppression */}
      {confirmDelete && (
        <div className="fixed inset-0 z-50 flex items-center justify-center bg-black/50 p-4">
          <div className="w-full max-w-sm rounded-2xl border border-[var(--rm-border)] bg-[var(--rm-surface)] p-5 space-y-4 shadow-2xl">
            <h3 className="text-sm font-extrabold text-[var(--rm-ink)]">
              {t('hotelRooms.confirmDeleteTitle')}
            </h3>
            <p className="text-xs text-[var(--rm-ink-muted)]">
              {t('hotelRooms.confirmDeleteBody', { label: confirmDelete.label })}
            </p>
            <div className="flex justify-end gap-2">
              <button
                type="button"
                onClick={() => setConfirmDelete(null)}
                className="rounded-xl border border-[var(--rm-border)] px-4 py-2 text-xs font-semibold text-[var(--rm-ink)] cursor-pointer"
              >
                {t('hotelRooms.cancel')}
              </button>
              <button
                type="button"
                disabled={saving}
                onClick={() => void handleConfirmDelete()}
                className="rounded-xl bg-rose-600 px-4 py-2 text-xs font-bold text-white hover:bg-rose-700 disabled:opacity-50 cursor-pointer"
              >
                {t('hotelRooms.deleteBtn')}
              </button>
            </div>
          </div>
        </div>
      )}
    </RestaurantLayout>
  );
}
