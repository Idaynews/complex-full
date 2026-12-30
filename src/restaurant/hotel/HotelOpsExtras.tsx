import React, { useCallback, useEffect, useState } from 'react';
import { useTranslation } from 'react-i18next';
import {
  AlertTriangle,
  BellRing,
  CheckCircle2,
  Package,
  Plus,
  Trash2,
  Wrench,
} from 'lucide-react';
import { apiFetch } from '../../services/api';
import { useToast } from '../../components/Toast';
import { formatTimeFr } from '../../utils/format';
import {
  HOTEL_INVENTORY_CATEGORY_LABELS,
  HOTEL_INVENTORY_MOVEMENT_LABELS,
  HOTEL_MAINTENANCE_CATEGORY_LABELS,
  HOTEL_MAINTENANCE_PRIORITY_LABELS,
  HOTEL_MAINTENANCE_STATUS_LABELS,
  HOTEL_SERVICE_REQUEST_STATUS_LABELS,
  HOTEL_SERVICE_REQUEST_TYPE_LABELS,
  type HotelInventoryCategory,
  type HotelInventoryItem,
  type HotelInventoryMovement,
  type HotelInventoryMovementType,
  type HotelMaintenanceCategory,
  type HotelMaintenancePriority,
  type HotelMaintenanceTicket,
  type HotelRoom,
  type HotelServiceRequest,
} from '../../shared/hotel';

export function MaintenanceTicketsPanel({
  rooms,
  canWrite,
  onRoomsChanged,
}: {
  rooms: HotelRoom[];
  canWrite: boolean;
  onRoomsChanged: () => void;
}) {
  const { t } = useTranslation();
  const { notify } = useToast();
  const [tickets, setTickets] = useState<HotelMaintenanceTicket[]>([]);
  const [form, setForm] = useState({
    roomId: rooms[0]?.id || '',
    title: '',
    description: '',
    category: 'PLUMBING' as HotelMaintenanceCategory,
    priority: 'MEDIUM' as HotelMaintenancePriority,
    assignedTo: '',
    blockRoom: true,
  });

  const load = useCallback(async () => {
    try {
      const res = await apiFetch<{ tickets: HotelMaintenanceTicket[] }>(
        '/api/restaurant/hotel/maintenance',
      );
      setTickets(res.tickets || []);
    } catch {
      // ignore
    }
  }, []);

  useEffect(() => {
    void load();
  }, [load]);

  useEffect(() => {
    if (!form.roomId && rooms[0]?.id) {
      setForm((prev) => ({ ...prev, roomId: rooms[0].id }));
    }
  }, [rooms, form.roomId]);

  const handleCreate = async (e: React.FormEvent) => {
    e.preventDefault();
    try {
      await apiFetch('/api/restaurant/hotel/maintenance', {
        method: 'POST',
        body: JSON.stringify(form),
      });
      notify(t('hotelOpsExtras.ticketCreated'), 'success');
      setForm((prev) => ({ ...prev, title: '', description: '', assignedTo: '' }));
      await load();
      onRoomsChanged();
    } catch (err) {
      notify(err instanceof Error ? err.message : t('hotelOpsExtras.ticketCreateError'), 'error');
    }
  };

  const resolveTicket = async (tkt: HotelMaintenanceTicket) => {
    try {
      await apiFetch(`/api/restaurant/hotel/maintenance/${tkt.id}`, {
        method: 'PATCH',
        body: JSON.stringify({ status: 'RESOLVED', releaseRoomStatus: 'DIRTY' }),
      });
      notify(t('hotelOpsExtras.ticketResolved'), 'success');
      await load();
      onRoomsChanged();
    } catch (err) {
      notify(err instanceof Error ? err.message : t('hotelOpsExtras.actionImpossible'), 'error');
    }
  };

  return (
    <div className="space-y-4">
      {canWrite && (
        <form
          onSubmit={handleCreate}
          className="rounded-2xl border border-[var(--rm-border)] bg-[var(--rm-surface)] p-4 grid grid-cols-1 md:grid-cols-6 gap-2.5 text-xs"
        >
          <select
            required
            value={form.roomId}
            onChange={(e) => setForm({ ...form, roomId: e.target.value })}
            className="rounded-xl border border-[var(--rm-border)] bg-[var(--rm-bg)] px-2.5 py-2"
          >
            {rooms.map((r) => (
              <option key={r.id} value={r.id}>
                {t('hotelOpsExtras.roomShort', { number: r.number })}
              </option>
            ))}
          </select>
          <input
            required
            placeholder={t('hotelOpsExtras.issuePlaceholder')}
            value={form.title}
            onChange={(e) => setForm({ ...form, title: e.target.value })}
            className="md:col-span-2 rounded-xl border border-[var(--rm-border)] bg-[var(--rm-bg)] px-3 py-2"
          />
          <select
            value={form.category}
            onChange={(e) =>
              setForm({ ...form, category: e.target.value as HotelMaintenanceCategory })
            }
            className="rounded-xl border border-[var(--rm-border)] bg-[var(--rm-bg)] px-2.5 py-2"
          >
            {Object.entries(HOTEL_MAINTENANCE_CATEGORY_LABELS).map(([k, v]) => (
              <option key={k} value={k}>
                {t(`hotelEnums.maintenanceCategory.${k}`, { defaultValue: v })}
              </option>
            ))}
          </select>
          <select
            value={form.priority}
            onChange={(e) =>
              setForm({ ...form, priority: e.target.value as HotelMaintenancePriority })
            }
            className="rounded-xl border border-[var(--rm-border)] bg-[var(--rm-bg)] px-2.5 py-2"
          >
            {Object.entries(HOTEL_MAINTENANCE_PRIORITY_LABELS).map(([k, v]) => (
              <option key={k} value={k}>
                {t(`hotelEnums.maintenancePriority.${k}`, { defaultValue: v })}
              </option>
            ))}
          </select>
          <button
            type="submit"
            className="inline-flex items-center justify-center gap-1 rounded-xl bg-[#2E8A73] px-3 py-2 font-bold text-white"
          >
            <Plus className="w-3.5 h-3.5" /> {t('hotelOpsExtras.report')}
          </button>
          <div className="md:col-span-6 flex flex-wrap items-center gap-4">
            <input
              placeholder={t('hotelOpsExtras.assignedToPlaceholder')}
              value={form.assignedTo}
              onChange={(e) => setForm({ ...form, assignedTo: e.target.value })}
              className="rounded-xl border border-[var(--rm-border)] bg-[var(--rm-bg)] px-3 py-1.5"
            />
            <label className="inline-flex items-center gap-1.5 font-semibold">
              <input
                type="checkbox"
                checked={form.blockRoom}
                onChange={(e) => setForm({ ...form, blockRoom: e.target.checked })}
                className="accent-rose-600"
              />
              {t('hotelOpsExtras.autoBlockRoom')}
            </label>
          </div>
        </form>
      )}

      <div className="rounded-2xl border border-[var(--rm-border)] bg-[var(--rm-surface)] divide-y divide-[var(--rm-border)]">
        {tickets.length === 0 ? (
          <div className="p-8 text-center text-xs text-[var(--rm-ink-muted)]">
            <Wrench className="w-6 h-6 mx-auto mb-2 opacity-40" />
            {t('hotelOpsExtras.noTickets')}
          </div>
        ) : (
          tickets.map((tkt) => (
            <div key={tkt.id} className="flex flex-wrap items-center justify-between gap-3 p-4 text-xs">
              <div>
                <div className="flex items-center gap-2 font-extrabold">
                  <span>{t('hotelOpsExtras.roomShort', { number: tkt.roomNumber })}</span>
                  <span>— {tkt.title}</span>
                  <span
                    className={`rounded px-1.5 py-0.5 text-[10px] font-bold ${
                      tkt.priority === 'URGENT' || tkt.priority === 'HIGH'
                        ? 'bg-rose-500/15 text-rose-700'
                        : 'bg-amber-500/15 text-amber-700'
                    }`}
                  >
                    {t(`hotelEnums.maintenancePriority.${tkt.priority}`, { defaultValue: HOTEL_MAINTENANCE_PRIORITY_LABELS[tkt.priority] })}
                  </span>
                </div>
                <div className="text-[11px] text-[var(--rm-ink-muted)]">
                  {t(`hotelEnums.maintenanceCategory.${tkt.category}`, { defaultValue: HOTEL_MAINTENANCE_CATEGORY_LABELS[tkt.category] })} •{' '}
                  {t(`hotelEnums.maintenanceStatus.${tkt.status}`, { defaultValue: HOTEL_MAINTENANCE_STATUS_LABELS[tkt.status] })}
                  {tkt.assignedTo ? ` • ${t('hotelOpsExtras.assignedLabel', { name: tkt.assignedTo })}` : ''}
                </div>
              </div>
              {tkt.status !== 'RESOLVED' && canWrite && (
                <button
                  type="button"
                  onClick={() => void resolveTicket(tkt)}
                  className="inline-flex items-center gap-1 rounded-xl bg-emerald-600 px-3 py-1.5 font-bold text-white"
                >
                  <CheckCircle2 className="w-3.5 h-3.5" /> {t('hotelOpsExtras.markResolved')}
                </button>
              )}
            </div>
          ))
        )}
      </div>
    </div>
  );
}

export function HotelInventoryPanel({ canWrite }: { canWrite: boolean }) {
  const { t } = useTranslation();
  const { notify } = useToast();
  const [items, setItems] = useState<HotelInventoryItem[]>([]);
  const [movements, setMovements] = useState<HotelInventoryMovement[]>([]);
  const [form, setForm] = useState({
    name: '',
    category: 'LINEN' as HotelInventoryCategory,
    unit: t('hotelOpsExtras.defaultUnit'),
    quantity: 10,
    minThreshold: 5,
  });

  const load = useCallback(async () => {
    try {
      const res = await apiFetch<{
        items: HotelInventoryItem[];
        movements: HotelInventoryMovement[];
      }>('/api/restaurant/hotel/inventory');
      setItems(res.items || []);
      setMovements(res.movements || []);
    } catch {
      // ignore
    }
  }, []);

  useEffect(() => {
    void load();
  }, [load]);

  const handleAdd = async (e: React.FormEvent) => {
    e.preventDefault();
    try {
      await apiFetch('/api/restaurant/hotel/inventory', {
        method: 'POST',
        body: JSON.stringify(form),
      });
      notify(t('hotelOpsExtras.itemAdded'), 'success');
      setForm({ ...form, name: '' });
      await load();
    } catch (err) {
      notify(err instanceof Error ? err.message : t('hotelOpsExtras.itemAddError'), 'error');
    }
  };

  const quickMove = async (
    item: HotelInventoryItem,
    movementType: HotelInventoryMovementType,
    qty: number,
  ) => {
    try {
      await apiFetch(`/api/restaurant/hotel/inventory/${item.id}/movements`, {
        method: 'POST',
        body: JSON.stringify({
          movementType,
          quantityDelta: qty,
          reason: t(`hotelEnums.inventoryMovement.${movementType}`, { defaultValue: HOTEL_INVENTORY_MOVEMENT_LABELS[movementType] }),
        }),
      });
      notify(t('hotelOpsExtras.itemUpdated', { name: item.name }), 'success');
      await load();
    } catch (err) {
      notify(err instanceof Error ? err.message : t('hotelOpsExtras.moveError'), 'error');
    }
  };

  return (
    <div className="space-y-4">
      {canWrite && (
        <form
          onSubmit={handleAdd}
          className="rounded-2xl border border-[var(--rm-border)] bg-[var(--rm-surface)] p-4 grid grid-cols-1 md:grid-cols-6 gap-2.5 text-xs"
        >
          <input
            required
            placeholder={t('hotelOpsExtras.itemPlaceholder')}
            value={form.name}
            onChange={(e) => setForm({ ...form, name: e.target.value })}
            className="md:col-span-2 rounded-xl border border-[var(--rm-border)] bg-[var(--rm-bg)] px-3 py-2"
          />
          <select
            value={form.category}
            onChange={(e) =>
              setForm({ ...form, category: e.target.value as HotelInventoryCategory })
            }
            className="rounded-xl border border-[var(--rm-border)] bg-[var(--rm-bg)] px-2.5 py-2"
          >
            {Object.entries(HOTEL_INVENTORY_CATEGORY_LABELS).map(([k, v]) => (
              <option key={k} value={k}>
                {t(`hotelEnums.inventoryCategory.${k}`, { defaultValue: v })}
              </option>
            ))}
          </select>
          <input
            type="number"
            min={0}
            placeholder={t('hotelOpsExtras.qtyPlaceholder')}
            value={form.quantity}
            onChange={(e) => setForm({ ...form, quantity: Number(e.target.value || 0) })}
            className="rounded-xl border border-[var(--rm-border)] bg-[var(--rm-bg)] px-3 py-2"
          />
          <input
            placeholder={t('hotelOpsExtras.unitPlaceholder')}
            value={form.unit}
            onChange={(e) => setForm({ ...form, unit: e.target.value })}
            className="rounded-xl border border-[var(--rm-border)] bg-[var(--rm-bg)] px-3 py-2"
          />
          <button
            type="submit"
            className="inline-flex items-center justify-center gap-1 rounded-xl bg-[#2E8A73] px-3 py-2 font-bold text-white"
          >
            <Plus className="w-3.5 h-3.5" /> {t('hotelOpsExtras.add')}
          </button>
        </form>
      )}

      <div className="rounded-2xl border border-[var(--rm-border)] bg-[var(--rm-surface)] overflow-x-auto">
        <table className="w-full text-left text-xs">
          <thead className="bg-[var(--rm-surface-muted)] text-[11px] font-bold uppercase text-[var(--rm-ink-muted)]">
            <tr>
              <th className="px-4 py-3">{t('hotelOpsExtras.colItem')}</th>
              <th className="px-4 py-3">{t('hotelOpsExtras.colCategory')}</th>
              <th className="px-4 py-3 text-right">{t('hotelOpsExtras.colStock')}</th>
              <th className="px-4 py-3 text-right">{t('hotelOpsExtras.colQuickMoves')}</th>
            </tr>
          </thead>
          <tbody className="divide-y divide-[var(--rm-border)]">
            {items.length === 0 ? (
              <tr>
                <td colSpan={4} className="p-8 text-center text-[var(--rm-ink-muted)]">
                  <Package className="w-6 h-6 mx-auto mb-2 opacity-40" />
                  {t('hotelOpsExtras.noItems')}
                </td>
              </tr>
            ) : (
              items.map((item) => (
                <tr key={item.id}>
                  <td className="px-4 py-3 font-extrabold">
                    {item.name}
                    {item.lowStock && (
                      <span className="ml-2 inline-flex items-center gap-0.5 rounded bg-rose-500/15 px-1.5 py-0.5 text-[10px] text-rose-700">
                        <AlertTriangle className="w-3 h-3" /> {t('hotelOpsExtras.lowStock')}
                      </span>
                    )}
                  </td>
                  <td className="px-4 py-3 text-[var(--rm-ink-muted)]">
                    {t(`hotelEnums.inventoryCategory.${item.category}`, { defaultValue: HOTEL_INVENTORY_CATEGORY_LABELS[item.category] })}
                  </td>
                  <td className="px-4 py-3 text-right font-extrabold">
                    {item.quantity} {item.unit}
                  </td>
                  <td className="px-4 py-3 text-right">
                    {canWrite && (
                      <div className="inline-flex gap-1.5">
                        <button
                          type="button"
                          onClick={() => void quickMove(item, 'IN', 5)}
                          className="rounded-lg bg-emerald-500/15 px-2 py-1 text-[10px] font-bold text-emerald-700"
                        >
                          {t('hotelOpsExtras.quickIn')}
                        </button>
                        <button
                          type="button"
                          onClick={() => void quickMove(item, 'OUT', 1)}
                          className="rounded-lg bg-amber-500/15 px-2 py-1 text-[10px] font-bold text-amber-700"
                        >
                          {t('hotelOpsExtras.quickOut')}
                        </button>
                        {item.category === 'LINEN' && (
                          <button
                            type="button"
                            onClick={() => void quickMove(item, 'LAUNDRY_OUT', 1)}
                            className="rounded-lg bg-sky-500/15 px-2 py-1 text-[10px] font-bold text-sky-700"
                          >
                            {t('hotelOpsExtras.laundry')}
                          </button>
                        )}
                      </div>
                    )}
                  </td>
                </tr>
              ))
            )}
          </tbody>
        </table>
      </div>

      {movements.length > 0 && (
        <div className="rounded-2xl border border-[var(--rm-border)] bg-[var(--rm-surface)] p-4 text-xs space-y-1.5">
          <div className="font-extrabold">{t('hotelOpsExtras.recentMoves')}</div>
          {movements.slice(0, 6).map((m) => (
            <div key={m.id} className="flex justify-between text-[var(--rm-ink-muted)]">
              <span>
                {m.itemName} — {t(`hotelEnums.inventoryMovement.${m.movementType}`, { defaultValue: HOTEL_INVENTORY_MOVEMENT_LABELS[m.movementType] })}
              </span>
              <span className="font-bold text-[var(--rm-ink)]">
                {m.quantityDelta > 0 ? `+${m.quantityDelta}` : m.quantityDelta}
              </span>
            </div>
          ))}
        </div>
      )}
    </div>
  );
}

export function RoomServiceRequestsPanel({
  canWrite,
  refreshTick = 0,
}: {
  canWrite: boolean;
  refreshTick?: number;
}) {
  const { t } = useTranslation();
  const { notify } = useToast();
  const [requests, setRequests] = useState<HotelServiceRequest[]>([]);

  const load = useCallback(async () => {
    try {
      const res = await apiFetch<{ requests: HotelServiceRequest[] }>(
        '/api/restaurant/hotel/service-requests',
      );
      setRequests(res.requests || []);
    } catch {
      // ignore
    }
  }, []);

  useEffect(() => {
    void load();
  }, [load, refreshTick]);

  const setStatus = async (id: string, status: 'IN_PROGRESS' | 'DONE' | 'CANCELLED') => {
    try {
      await apiFetch(`/api/restaurant/hotel/service-requests/${id}`, {
        method: 'PATCH',
        body: JSON.stringify({ status }),
      });
      notify(t('hotelOpsExtras.requestUpdated'), 'success');
      await load();
    } catch (err) {
      notify(err instanceof Error ? err.message : t('hotelOpsExtras.genericError'), 'error');
    }
  };

  const statusBadgeClass = (status: HotelServiceRequest['status']) => {
    if (status === 'PENDING') {
      return 'bg-amber-100 text-amber-800 border-amber-200 dark:bg-amber-950/40 dark:text-amber-300 dark:border-amber-500/30';
    }
    if (status === 'IN_PROGRESS') {
      return 'bg-sky-100 text-sky-800 border-sky-200 dark:bg-sky-950/40 dark:text-sky-300 dark:border-sky-500/30';
    }
    if (status === 'DONE') {
      return 'bg-emerald-100 text-emerald-800 border-emerald-200 dark:bg-emerald-950/40 dark:text-emerald-300 dark:border-emerald-500/30';
    }
    return 'bg-slate-100 text-slate-600 border-slate-200 dark:bg-slate-800 dark:text-slate-300 dark:border-slate-700';
  };

  return (
    <div className="rounded-2xl border border-[var(--rm-border)] bg-[var(--rm-surface)] divide-y divide-[var(--rm-border)]">
      {requests.length === 0 ? (
        <div className="p-8 text-center text-xs text-[var(--rm-ink-muted)]">
          <BellRing className="w-6 h-6 mx-auto mb-2 opacity-40" />
          {t('hotelOpsExtras.noRequests')}
        </div>
      ) : (
        requests.map((r) => (
          <div key={r.id} className="flex flex-wrap items-center justify-between gap-3 p-4 text-xs">
            <div className="space-y-1 min-w-0">
              <div className="flex flex-wrap items-center gap-2">
                <span className="font-extrabold text-[var(--rm-ink)]">
                  {t('hotelOpsExtras.roomShort', { number: r.roomNumber })} — {t(`hotelEnums.serviceRequestType.${r.requestType}`, { defaultValue: HOTEL_SERVICE_REQUEST_TYPE_LABELS[r.requestType] })}
                  {r.wakeUpTime ? ` (${r.wakeUpTime})` : ''}
                </span>
                <span
                  className={`inline-flex items-center rounded-md border px-2 py-0.5 text-[10px] font-bold ${statusBadgeClass(r.status)}`}
                >
                  {t(`hotelEnums.serviceRequestStatus.${r.status}`, { defaultValue: HOTEL_SERVICE_REQUEST_STATUS_LABELS[r.status] })}
                </span>
                <span className="text-[11px] font-mono text-[var(--rm-ink-muted)]">
                  {formatTimeFr(r.createdAt)}
                </span>
              </div>
              <div className="text-[11px] text-[var(--rm-ink-muted)]">
                {r.guestName || t('hotelOpsExtras.inRoomGuest')}
                {r.message ? ` — ${r.message}` : ''}
              </div>
            </div>
            {canWrite && r.status !== 'DONE' && r.status !== 'CANCELLED' && (
              <div className="flex flex-wrap items-center gap-1.5">
                {r.status === 'PENDING' && (
                  <button
                    type="button"
                    onClick={() => void setStatus(r.id, 'IN_PROGRESS')}
                    className="inline-flex items-center gap-1 rounded-lg bg-sky-600 px-3 py-1.5 font-bold text-white hover:bg-sky-700 cursor-pointer"
                  >
                    {t('hotelOpsExtras.takeCharge')}
                  </button>
                )}
                <button
                  type="button"
                  onClick={() => void setStatus(r.id, 'DONE')}
                  className="inline-flex items-center gap-1 rounded-lg bg-emerald-600 px-3 py-1.5 font-bold text-white hover:bg-emerald-700 cursor-pointer"
                >
                  <CheckCircle2 className="w-3.5 h-3.5" /> {t('hotelOpsExtras.done')}
                </button>
                <button
                  type="button"
                  onClick={() => void setStatus(r.id, 'CANCELLED')}
                  className="rounded-lg border border-rose-200 dark:border-rose-500/30 p-1.5 text-rose-600 dark:text-rose-400 hover:bg-rose-50 dark:hover:bg-rose-950/30 cursor-pointer"
                  title={t('hotelOpsExtras.cancel')}
                >
                  <Trash2 className="w-3.5 h-3.5" />
                </button>
              </div>
            )}
          </div>
        ))
      )}
    </div>
  );
}
