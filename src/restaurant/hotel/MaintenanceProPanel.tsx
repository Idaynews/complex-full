import React, { useCallback, useEffect, useMemo, useState } from 'react';
import { useTranslation } from 'react-i18next';
import {
  CheckCircle2,
  History,
  Paperclip,
  Plus,
  Trash2,
  Wrench,
  X,
} from 'lucide-react';
import { apiFetch } from '../../services/api';
import { useToast } from '../../components/Toast';
import {
  HOTEL_MAINTENANCE_CATEGORY_LABELS,
  HOTEL_MAINTENANCE_PRIORITY_LABELS,
  HOTEL_MAINTENANCE_STATUS_LABELS,
  type HotelAssignableStaffMember,
  type HotelMaintenanceCategory,
  type HotelMaintenancePart,
  type HotelMaintenancePriority,
  type HotelMaintenanceTicket,
  type HotelRoom,
  type HotelTicketAttachment,
} from '../../shared/hotel';

interface MaintenanceProPanelProps {
  rooms: HotelRoom[];
  staff: HotelAssignableStaffMember[];
  canWrite: boolean;
  canValidateReturn: boolean;
  refreshTick: number;
  onRoomsChanged: () => void;
}

export function MaintenanceProPanel({
  rooms,
  staff,
  canWrite,
  canValidateReturn,
  refreshTick,
  onRoomsChanged,
}: MaintenanceProPanelProps) {
  const { t, i18n } = useTranslation();
  const numLocale = i18n.language.startsWith('en') ? 'en-US' : 'fr-FR';
  const { notify } = useToast();
  const [tickets, setTickets] = useState<HotelMaintenanceTicket[]>([]);
  const [showCreate, setShowCreate] = useState(false);
  const [statusFilter, setStatusFilter] = useState<'ALL' | 'OPEN' | 'IN_PROGRESS' | 'RESOLVED'>('ALL');
  const [busyId, setBusyId] = useState<string | null>(null);

  const [form, setForm] = useState({
    roomId: rooms[0]?.id || '',
    title: '',
    description: '',
    category: 'PLUMBING' as HotelMaintenanceCategory,
    priority: 'MEDIUM' as HotelMaintenancePriority,
    assignedEmployeeId: '',
    slaDueAt: '',
    laborCostXof: 0,
    blockRoom: true,
    photoUrl: '',
  });
  const [formParts, setFormParts] = useState<HotelMaintenancePart[]>([]);
  const [formAttachments, setFormAttachments] = useState<HotelTicketAttachment[]>([]);

  // Return-to-service validation modal
  const [validateTarget, setValidateTarget] = useState<HotelMaintenanceTicket | null>(null);
  const [releaseStatus, setReleaseStatus] = useState<'DIRTY' | 'INSPECTION' | 'AVAILABLE'>('DIRTY');
  const [resolutionNotes, setResolutionNotes] = useState('');
  const [closeLaborCost, setCloseLaborCost] = useState(0);
  const [closeParts, setCloseParts] = useState<HotelMaintenancePart[]>([]);

  // Room history modal
  const [historyRoom, setHistoryRoom] = useState<HotelRoom | null>(null);
  const [roomHistory, setRoomHistory] = useState<HotelMaintenanceTicket[]>([]);

  const technicians = useMemo(
    () =>
      staff.filter((s) => s.department === 'MAINTENANCE').length > 0
        ? staff.filter((s) => s.department === 'MAINTENANCE')
        : staff,
    [staff],
  );

  const load = useCallback(async () => {
    try {
      const res = await apiFetch<{ tickets: HotelMaintenanceTicket[] }>(
        '/api/restaurant/hotel/maintenance',
      );
      setTickets(res.tickets || []);
    } catch (err) {
      notify(
        err instanceof Error
          ? err.message
          : t('maintenancePro.loadError'),
        'error',
      );
    }
  }, [notify, t]);

  useEffect(() => {
    void load();
  }, [load, refreshTick]);

  useEffect(() => {
    if (!form.roomId && rooms[0]?.id) {
      setForm((p) => ({ ...p, roomId: rooms[0].id }));
    }
  }, [rooms, form.roomId]);

  const handleFileAttach = (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    if (!file) return;
    if (file.size > 1_200_000) {
      notify(t('maintenancePro.fileTooLarge'), 'error');
      return;
    }
    const reader = new FileReader();
    reader.onload = () => {
      if (typeof reader.result === 'string') {
        setFormAttachments((prev) => [
          ...prev,
          { name: file.name, url: reader.result as string, mimeType: file.type },
        ]);
      }
    };
    reader.readAsDataURL(file);
  };

  const handleCreate = async (e: React.FormEvent) => {
    e.preventDefault();
    try {
      setBusyId('create');
      await apiFetch('/api/restaurant/hotel/maintenance', {
        method: 'POST',
        body: JSON.stringify({
          roomId: form.roomId,
          title: form.title,
          description: form.description,
          category: form.category,
          priority: form.priority,
          assignedEmployeeId: form.assignedEmployeeId || null,
          slaDueAt: form.slaDueAt ? new Date(form.slaDueAt).toISOString() : null,
          laborCostXof: form.laborCostXof,
          partsUsed: formParts.filter((p) => p.name.trim()),
          attachments: formAttachments,
          photoUrl: form.photoUrl || formAttachments[0]?.url || '',
          blockRoom: form.blockRoom,
        }),
      });
      notify(t('maintenancePro.created'), 'success');
      setShowCreate(false);
      setForm((p) => ({
        ...p,
        title: '',
        description: '',
        assignedEmployeeId: '',
        slaDueAt: '',
        laborCostXof: 0,
        photoUrl: '',
      }));
      setFormParts([]);
      setFormAttachments([]);
      await load();
      onRoomsChanged();
    } catch (err) {
      notify(err instanceof Error ? err.message : t('maintenancePro.createError'), 'error');
    } finally {
      setBusyId(null);
    }
  };

  const startTicket = async (ticket: HotelMaintenanceTicket) => {
    try {
      setBusyId(ticket.id);
      await apiFetch(`/api/restaurant/hotel/maintenance/${ticket.id}`, {
        method: 'PATCH',
        body: JSON.stringify({ status: 'IN_PROGRESS' }),
      });
      notify(t('maintenancePro.started', { room: ticket.roomNumber }), 'success');
      await load();
    } catch (err) {
      notify(err instanceof Error ? err.message : t('maintenancePro.actionError'), 'error');
    } finally {
      setBusyId(null);
    }
  };

  const openValidateModal = (ticket: HotelMaintenanceTicket) => {
    setValidateTarget(ticket);
    setReleaseStatus('DIRTY');
    setResolutionNotes(ticket.resolutionNotes || '');
    setCloseLaborCost(ticket.laborCostXof || 0);
    setCloseParts(ticket.partsUsed ? ticket.partsUsed.map((p) => ({ ...p })) : []);
  };

  const submitValidation = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!validateTarget) return;
    try {
      setBusyId(validateTarget.id);
      await apiFetch(`/api/restaurant/hotel/maintenance/${validateTarget.id}`, {
        method: 'PATCH',
        body: JSON.stringify({
          laborCostXof: closeLaborCost,
          partsUsed: closeParts.filter((p) => p.name.trim()),
          resolutionNotes,
        }),
      });
      await apiFetch(`/api/restaurant/hotel/maintenance/${validateTarget.id}/validate-return`, {
        method: 'POST',
        body: JSON.stringify({
          releaseRoomStatus: releaseStatus,
          resolutionNotes,
        }),
      });
      notify(t('maintenancePro.validated'), 'success');
      setValidateTarget(null);
      await load();
      onRoomsChanged();
    } catch (err) {
      notify(err instanceof Error ? err.message : t('maintenancePro.validateError'), 'error');
    } finally {
      setBusyId(null);
    }
  };

  const openRoomHistory = async (roomId: string) => {
    const room = rooms.find((r) => r.id === roomId);
    if (!room) return;
    setHistoryRoom(room);
    try {
      const res = await apiFetch<{ tickets: HotelMaintenanceTicket[] }>(
        `/api/restaurant/hotel/maintenance/rooms/${roomId}/history`,
      );
      setRoomHistory(res.tickets || []);
    } catch {
      setRoomHistory([]);
    }
  };

  const visibleTickets = useMemo(
    () => (statusFilter === 'ALL' ? tickets : tickets.filter((tkt) => tkt.status === statusFilter)),
    [statusFilter, tickets],
  );

  const nowIso = new Date().toISOString();

  return (
    <div className="space-y-5">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div className="flex flex-wrap items-center gap-1 rounded-xl bg-[var(--rm-surface-muted)] p-1">
          {([
            { id: 'ALL', label: t('maintenancePro.filterAll', { count: tickets.length }) },
            { id: 'OPEN', label: t('maintenancePro.filterOpen') },
            { id: 'IN_PROGRESS', label: t('maintenancePro.filterInProgress') },
            { id: 'RESOLVED', label: t('maintenancePro.filterResolved') },
          ] as const).map((item) => (
            <button
              key={item.id}
              type="button"
              onClick={() => setStatusFilter(item.id)}
              className={`min-h-[36px] rounded-lg px-3 py-1.5 text-xs font-semibold cursor-pointer ${
                statusFilter === item.id
                  ? 'bg-[var(--rm-surface)] text-[var(--rm-ink)] shadow-sm'
                  : 'text-[var(--rm-ink-muted)] hover:text-[var(--rm-ink)]'
              }`}
            >
              {item.label}
            </button>
          ))}
        </div>

        {canWrite && (
          <button
            type="button"
            onClick={() => setShowCreate((v) => !v)}
            className="inline-flex min-h-[42px] items-center gap-2 rounded-xl bg-[#1D2623] px-4 py-2 text-xs font-semibold text-white dark:bg-[#2E8A73] cursor-pointer"
          >
            <Plus className="h-4 w-4" />
            <span>{t('maintenancePro.newTicket')}</span>
          </button>
        )}
      </div>

      {showCreate && canWrite && (
        <form
          onSubmit={handleCreate}
          className="rounded-2xl border border-[var(--rm-border)] bg-[var(--rm-surface)] p-4 sm:p-5 space-y-4 text-xs"
        >
          <div className="flex items-center justify-between">
            <h3 className="text-sm font-semibold text-[var(--rm-ink)]">
              {t('maintenancePro.reportTitle')}
            </h3>
            <button
              type="button"
              onClick={() => setShowCreate(false)}
              className="rounded-lg p-1.5 text-[var(--rm-ink-muted)] cursor-pointer"
            >
              <X className="h-4 w-4" />
            </button>
          </div>

          <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-3">
            <select
              required
              value={form.roomId}
              onChange={(e) => setForm((p) => ({ ...p, roomId: e.target.value }))}
              className="min-h-[42px] rounded-xl border border-[var(--rm-border)] bg-[var(--rm-bg)] px-3 py-2 text-[var(--rm-ink)]"
            >
              {rooms.map((r) => (
                <option key={r.id} value={r.id}>
                  {t('maintenancePro.roomFloorOption', { number: r.number, floor: r.floor })}
                </option>
              ))}
            </select>
            <input
              required
              placeholder={t('maintenancePro.titlePlaceholder')}
              value={form.title}
              onChange={(e) => setForm((p) => ({ ...p, title: e.target.value }))}
              className="lg:col-span-2 min-h-[42px] rounded-xl border border-[var(--rm-border)] bg-[var(--rm-bg)] px-3 py-2 text-[var(--rm-ink)]"
            />
            <select
              value={form.category}
              onChange={(e) => setForm((p) => ({ ...p, category: e.target.value as HotelMaintenanceCategory }))}
              className="min-h-[42px] rounded-xl border border-[var(--rm-border)] bg-[var(--rm-bg)] px-3 py-2 text-[var(--rm-ink)]"
            >
              {Object.entries(HOTEL_MAINTENANCE_CATEGORY_LABELS).map(([k, v]) => (
                <option key={k} value={k}>
                  {t(`hotelEnums.maintenanceCategory.${k}`, { defaultValue: v })}
                </option>
              ))}
            </select>
            <select
              value={form.priority}
              onChange={(e) => setForm((p) => ({ ...p, priority: e.target.value as HotelMaintenancePriority }))}
              className="min-h-[42px] rounded-xl border border-[var(--rm-border)] bg-[var(--rm-bg)] px-3 py-2 text-[var(--rm-ink)]"
            >
              {Object.entries(HOTEL_MAINTENANCE_PRIORITY_LABELS).map(([k, v]) => (
                <option key={k} value={k}>
                  {t(`hotelEnums.maintenancePriority.${k}`, { defaultValue: v })}
                </option>
              ))}
            </select>
            <select
              value={form.assignedEmployeeId}
              onChange={(e) => setForm((p) => ({ ...p, assignedEmployeeId: e.target.value }))}
              className="min-h-[42px] rounded-xl border border-[var(--rm-border)] bg-[var(--rm-bg)] px-3 py-2 text-[var(--rm-ink)]"
            >
              <option value="">{t('maintenancePro.unassignedTech')}</option>
              {technicians.map((s) => (
                <option key={s.id} value={s.id}>
                  {s.fullName} — {s.jobTitle}
                </option>
              ))}
            </select>
            <input
              type="datetime-local"
              value={form.slaDueAt}
              onChange={(e) => setForm((p) => ({ ...p, slaDueAt: e.target.value }))}
              title={t('maintenancePro.slaTitle')}
              className="min-h-[42px] rounded-xl border border-[var(--rm-border)] bg-[var(--rm-bg)] px-3 py-2 text-[var(--rm-ink)]"
            />
            <input
              type="number"
              min={0}
              placeholder={t('maintenancePro.laborPlaceholder')}
              value={form.laborCostXof || ''}
              onChange={(e) => setForm((p) => ({ ...p, laborCostXof: Number(e.target.value || 0) }))}
              className="min-h-[42px] rounded-xl border border-[var(--rm-border)] bg-[var(--rm-bg)] px-3 py-2 tabular-nums text-[var(--rm-ink)]"
            />
          </div>

          <textarea
            rows={2}
            placeholder={t('maintenancePro.descriptionPlaceholder')}
            value={form.description}
            onChange={(e) => setForm((p) => ({ ...p, description: e.target.value }))}
            className="w-full rounded-xl border border-[var(--rm-border)] bg-[var(--rm-bg)] p-3 text-[var(--rm-ink)]"
          />

          <div className="flex flex-wrap items-center justify-between gap-3">
            <div className="flex flex-wrap items-center gap-4">
              <label className="inline-flex items-center gap-2 font-medium text-[var(--rm-ink)]">
                <input
                  type="checkbox"
                  checked={form.blockRoom}
                  onChange={(e) => setForm((p) => ({ ...p, blockRoom: e.target.checked }))}
                  className="h-4 w-4 accent-rose-600"
                />
                {t('maintenancePro.blockRoom')}
              </label>
              <label className="inline-flex items-center gap-1.5 font-semibold text-[var(--rm-accent)] cursor-pointer">
                <Paperclip className="h-3.5 w-3.5" />
                <span>{t('maintenancePro.attachPhoto', { count: formAttachments.length })}</span>
                <input type="file" accept="image/*" onChange={handleFileAttach} className="hidden" />
              </label>
            </div>
            <div className="flex items-center gap-2 shrink-0">
              <button
                type="button"
                onClick={() => setShowCreate(false)}
                className="min-h-[42px] px-4 py-2 rounded-xl border border-[var(--rm-border)] bg-[var(--rm-surface)] text-xs font-medium text-[var(--rm-ink-muted)] hover:text-[var(--rm-ink)] hover:bg-[var(--rm-surface-hover)] cursor-pointer transition-colors whitespace-nowrap"
              >
                {t('maintenancePro.cancel')}
              </button>
              <button
                type="submit"
                disabled={busyId === 'create'}
                className="min-h-[42px] rounded-xl bg-[#2E8A73] px-5 py-2 font-semibold text-white cursor-pointer whitespace-nowrap"
              >
                {t('maintenancePro.createBtn')}
              </button>
            </div>
          </div>
        </form>
      )}

      <div className="rounded-2xl border border-[var(--rm-border)] bg-[var(--rm-surface)] divide-y divide-[var(--rm-border)]">
        {visibleTickets.length === 0 ? (
          <div className="p-10 text-center text-xs text-[var(--rm-ink-muted)]">
            <Wrench className="mx-auto mb-2 h-5 w-5 opacity-40" />
            {t('maintenancePro.empty')}
          </div>
        ) : (
          visibleTickets.map((tkt) => {
            const overdue = Boolean(tkt.status !== 'RESOLVED' && tkt.slaDueAt && tkt.slaDueAt < nowIso);
            const totalCost = Math.round(Number(tkt.totalCostXof || 0));
            return (
              <div
                key={tkt.id}
                className="p-4 sm:p-5 flex flex-col lg:flex-row lg:items-center justify-between gap-4 text-xs"
              >
                <div className="space-y-1 min-w-0">
                  <div className="flex flex-wrap items-baseline gap-x-2 gap-y-0.5">
                    <span className="text-base font-semibold text-[var(--rm-ink)] tabular-nums">
                      {t('maintenancePro.roomTitleLine', {
                        room: tkt.roomNumber || '—',
                        title: tkt.title,
                      })}
                    </span>
                    <span
                      className={`font-semibold ${
                        tkt.priority === 'URGENT' || tkt.priority === 'HIGH'
                          ? 'text-rose-700 dark:text-rose-300'
                          : 'text-[var(--rm-ink-muted)]'
                      }`}
                    >
                      {t(`hotelEnums.maintenancePriority.${tkt.priority}`, {
                        defaultValue: HOTEL_MAINTENANCE_PRIORITY_LABELS[tkt.priority],
                      })}
                    </span>
                    {overdue && (
                      <span className="font-semibold text-rose-700 dark:text-rose-300">
                        {t('maintenancePro.slaOverdue')}
                      </span>
                    )}
                  </div>
                  <div className="flex flex-wrap items-center gap-x-2 gap-y-0.5 text-[var(--rm-ink-muted)]">
                    <span>
                      {t(`hotelEnums.maintenanceCategory.${tkt.category}`, {
                        defaultValue: HOTEL_MAINTENANCE_CATEGORY_LABELS[tkt.category],
                      })}
                    </span>
                    <span aria-hidden="true">·</span>
                    <span>
                      {t(`hotelEnums.maintenanceStatus.${tkt.status}`, {
                        defaultValue: HOTEL_MAINTENANCE_STATUS_LABELS[tkt.status],
                      })}
                    </span>
                    {tkt.assignedTo && (
                      <>
                        <span aria-hidden="true">·</span>
                        <span>{t('maintenancePro.technician', { name: tkt.assignedTo })}</span>
                      </>
                    )}
                    {totalCost > 0 && (
                      <>
                        <span aria-hidden="true">·</span>
                        <span className="tabular-nums font-medium text-[var(--rm-ink)]">
                          {totalCost.toLocaleString(numLocale)} XOF
                        </span>
                      </>
                    )}
                    {tkt.attachments && tkt.attachments.length > 0 && (
                      <>
                        <span aria-hidden="true">·</span>
                        <span>
                          {t('maintenancePro.attachmentsCount', {
                            count: tkt.attachments.length,
                          })}
                        </span>
                      </>
                    )}
                    {tkt.validatedByName && (
                      <>
                        <span aria-hidden="true">·</span>
                        <span>
                          {t('maintenancePro.validatedBy', { name: tkt.validatedByName })}
                        </span>
                      </>
                    )}
                  </div>
                  {tkt.description && (
                    <p className="text-[var(--rm-ink-muted)] leading-relaxed">{tkt.description}</p>
                  )}
                </div>

                <div className="flex flex-wrap items-center gap-2 shrink-0">
                  <button
                    type="button"
                    onClick={() => void openRoomHistory(tkt.roomId)}
                    className="inline-flex min-h-[40px] items-center gap-1.5 rounded-xl border border-[var(--rm-border)] px-3 py-1.5 font-semibold text-[var(--rm-ink-muted)] hover:text-[var(--rm-ink)] cursor-pointer"
                  >
                    <History className="h-3.5 w-3.5" />
                    <span>{t('maintenancePro.history')}</span>
                  </button>
                  {canWrite && tkt.status === 'OPEN' && (
                    <button
                      type="button"
                      disabled={busyId === tkt.id}
                      onClick={() => void startTicket(tkt)}
                      className="min-h-[40px] rounded-xl bg-amber-600 px-3.5 py-1.5 font-semibold text-white cursor-pointer"
                    >
                      {t('maintenancePro.startBtn')}
                    </button>
                  )}
                  {canValidateReturn && tkt.status !== 'RESOLVED' && (
                    <button
                      type="button"
                      disabled={busyId === tkt.id}
                      onClick={() => openValidateModal(tkt)}
                      className="inline-flex min-h-[40px] items-center gap-1.5 rounded-xl bg-emerald-700 px-3.5 py-1.5 font-semibold text-white cursor-pointer"
                    >
                      <CheckCircle2 className="h-3.5 w-3.5" />
                      <span>{t('maintenancePro.closeValidateBtn')}</span>
                    </button>
                  )}
                </div>
              </div>
            );
          })
        )}
      </div>

      {/* Validation & Costs Modal */}
      {validateTarget && (
        <div className="fixed inset-0 z-50 flex items-center justify-center bg-black/50 p-4">
          <form
            onSubmit={submitValidation}
            className="w-full max-w-lg rounded-2xl border border-[var(--rm-border)] bg-[var(--rm-surface)] p-5 space-y-4 text-xs"
          >
            <div className="flex items-start justify-between">
              <div>
                <h3 className="text-base font-semibold text-[var(--rm-ink)]">
                  {t('maintenancePro.returnTitle', { room: validateTarget.roomNumber })}
                </h3>
                <p className="text-[var(--rm-ink-muted)]">{validateTarget.title}</p>
              </div>
              <button
                type="button"
                onClick={() => setValidateTarget(null)}
                className="rounded-lg p-1.5 text-[var(--rm-ink-muted)] cursor-pointer"
              >
                <X className="h-4 w-4" />
              </button>
            </div>

            <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
              <label className="space-y-1">
                <span className="font-medium text-[var(--rm-ink-muted)]">
                  {t('maintenancePro.laborLabel')}
                </span>
                <input
                  type="number"
                  min={0}
                  value={closeLaborCost}
                  onChange={(e) => setCloseLaborCost(Number(e.target.value || 0))}
                  className="w-full min-h-[42px] rounded-xl border border-[var(--rm-border)] bg-[var(--rm-bg)] px-3 py-2 tabular-nums text-[var(--rm-ink)]"
                />
              </label>
              <label className="space-y-1">
                <span className="font-medium text-[var(--rm-ink-muted)]">
                  {t('maintenancePro.releaseStatusLabel')}
                </span>
                <select
                  value={releaseStatus}
                  onChange={(e) =>
                    setReleaseStatus(e.target.value as 'DIRTY' | 'INSPECTION' | 'AVAILABLE')
                  }
                  className="w-full min-h-[42px] rounded-xl border border-[var(--rm-border)] bg-[var(--rm-bg)] px-3 py-2 text-[var(--rm-ink)]"
                >
                  <option value="DIRTY">{t('maintenancePro.releaseDirty')}</option>
                  <option value="INSPECTION">{t('maintenancePro.releaseInspection')}</option>
                  <option value="AVAILABLE">{t('maintenancePro.releaseAvailable')}</option>
                </select>
              </label>
            </div>

            <div className="space-y-2">
              <div className="flex items-center justify-between">
                <span className="font-medium text-[var(--rm-ink-muted)]">
                  {t('maintenancePro.partsUsed')}
                </span>
                <button
                  type="button"
                  onClick={() =>
                    setCloseParts((p) => [...p, { name: '', quantity: 1, unitCostXof: 0 }])
                  }
                  className="font-semibold text-[var(--rm-accent)] hover:underline cursor-pointer"
                >
                  {t('maintenancePro.addPart')}
                </button>
              </div>
              {closeParts.map((part, idx) => (
                <div key={idx} className="grid grid-cols-12 gap-2 items-center">
                  <input
                    placeholder={t('maintenancePro.partNamePlaceholder')}
                    value={part.name}
                    onChange={(e) =>
                      setCloseParts((p) =>
                        p.map((it, i) => (i === idx ? { ...it, name: e.target.value } : it)),
                      )
                    }
                    className="col-span-6 min-h-[38px] rounded-lg border border-[var(--rm-border)] bg-[var(--rm-bg)] px-2.5 text-[var(--rm-ink)]"
                  />
                  <input
                    type="number"
                    min={1}
                    value={part.quantity}
                    onChange={(e) =>
                      setCloseParts((p) =>
                        p.map((it, i) =>
                          i === idx ? { ...it, quantity: Number(e.target.value || 1) } : it,
                        ),
                      )
                    }
                    className="col-span-2 min-h-[38px] rounded-lg border border-[var(--rm-border)] bg-[var(--rm-bg)] px-2 tabular-nums text-[var(--rm-ink)]"
                  />
                  <input
                    type="number"
                    min={0}
                    placeholder={t('maintenancePro.partUnitCostPlaceholder')}
                    value={part.unitCostXof}
                    onChange={(e) =>
                      setCloseParts((p) =>
                        p.map((it, i) =>
                          i === idx ? { ...it, unitCostXof: Number(e.target.value || 0) } : it,
                        ),
                      )
                    }
                    className="col-span-3 min-h-[38px] rounded-lg border border-[var(--rm-border)] bg-[var(--rm-bg)] px-2 tabular-nums text-[var(--rm-ink)]"
                  />
                  <button
                    type="button"
                    onClick={() => setCloseParts((p) => p.filter((_, i) => i !== idx))}
                    className="col-span-1 text-[var(--rm-ink-muted)] hover:text-rose-600 cursor-pointer"
                  >
                    <Trash2 className="h-3.5 w-3.5" />
                  </button>
                </div>
              ))}
              <p className="text-right font-semibold tabular-nums text-[var(--rm-ink)]">
                {t('maintenancePro.totalIntervention', {
                  amount: (
                    closeLaborCost +
                    closeParts.reduce((s, p) => s + p.quantity * p.unitCostXof, 0)
                  ).toLocaleString(numLocale),
                })}
              </p>
            </div>

            <textarea
              rows={2}
              placeholder={t('maintenancePro.resolutionPlaceholder')}
              value={resolutionNotes}
              onChange={(e) => setResolutionNotes(e.target.value)}
              className="w-full rounded-xl border border-[var(--rm-border)] bg-[var(--rm-bg)] p-3 text-[var(--rm-ink)]"
            />

            <div className="flex justify-end gap-2">
              <button
                type="button"
                onClick={() => setValidateTarget(null)}
                className="min-h-[42px] rounded-xl border border-[var(--rm-border)] px-4 py-2 font-semibold text-[var(--rm-ink)] cursor-pointer"
              >
                {t('maintenancePro.cancel')}
              </button>
              <button
                type="submit"
                disabled={busyId === validateTarget.id}
                className="min-h-[42px] rounded-xl bg-emerald-700 px-4 py-2 font-semibold text-white cursor-pointer"
              >
                {t('maintenancePro.validateReturnBtn')}
              </button>
            </div>
          </form>
        </div>
      )}

      {/* Room Maintenance History Modal */}
      {historyRoom && (
        <div className="fixed inset-0 z-50 flex items-center justify-center bg-black/50 p-4">
          <div className="w-full max-w-lg rounded-2xl border border-[var(--rm-border)] bg-[var(--rm-surface)] p-5 space-y-4">
            <div className="flex items-center justify-between">
              <h3 className="text-base font-semibold text-[var(--rm-ink)]">
                {t('maintenancePro.roomHistoryTitle', { room: historyRoom.number })}
              </h3>
              <button
                type="button"
                onClick={() => setHistoryRoom(null)}
                className="rounded-lg p-1.5 text-[var(--rm-ink-muted)] cursor-pointer"
              >
                <X className="h-4 w-4" />
              </button>
            </div>
            <div className="max-h-80 overflow-y-auto divide-y divide-[var(--rm-border)] text-xs">
              {roomHistory.length === 0 ? (
                <p className="py-8 text-center text-[var(--rm-ink-muted)]">
                  {t('maintenancePro.roomHistoryEmpty')}
                </p>
              ) : (
                roomHistory.map((h) => (
                  <div key={h.id} className="py-3 space-y-0.5">
                    <div className="flex items-baseline justify-between gap-2">
                      <span className="font-semibold text-[var(--rm-ink)]">{h.title}</span>
                      <span className="tabular-nums text-[var(--rm-ink-muted)]">
                        {h.reportedAt.slice(0, 10)}
                      </span>
                    </div>
                    <p className="text-[var(--rm-ink-muted)]">
                      {t(`hotelEnums.maintenanceCategory.${h.category}`, {
                        defaultValue: HOTEL_MAINTENANCE_CATEGORY_LABELS[h.category],
                      })}{' '}
                      ·{' '}
                      {t(`hotelEnums.maintenanceStatus.${h.status}`, {
                        defaultValue: HOTEL_MAINTENANCE_STATUS_LABELS[h.status],
                      })}{' '}
                      · {Math.round(Number(h.totalCostXof || 0)).toLocaleString(numLocale)} XOF
                    </p>
                    {h.resolutionNotes && (
                      <p className="text-[var(--rm-ink)]">{h.resolutionNotes}</p>
                    )}
                  </div>
                ))
              )}
            </div>
          </div>
        </div>
      )}
    </div>
  );
}
