import crypto from 'node:crypto';
import type { Knex } from 'knex';
import { type AuthContext, recordAudit } from '../../../auth.ts';
import { hasPermission } from '../../../rbac.ts';
import { withTransaction } from '../../../knex.ts';
import { broadcastRestaurantEvent } from '../../../ws.ts';
import { AppError } from '../../errors.ts';
import { assertTenantId } from '../shared.ts';
import { recalcStayTotals } from '../hotelService.ts';
import {
  DEFAULT_HOUSEKEEPING_CHECKLIST,
  type HotelAssignableStaffMember,
  type HotelComplexServiceCatalogItem,
  type HotelComplexServiceCategory,
  type HotelComplexServiceOrder,
  type HotelComplexServiceOrderStatus,
  type HotelEmploymentStatus,
  type HotelFolioCategory,
  type HotelHousekeepingChecklistItem,
  type HotelHousekeepingLog,
  type HotelHousekeepingPriority,
  type HotelHousekeepingTask,
  type HotelHousekeepingTaskStatus,
  type HotelHousekeepingTaskType,
  type HotelLostAndFoundItem,
  type HotelLostItemCategory,
  type HotelLostItemStatus,
  type HotelOperationsSummary,
  type HotelOpsNotification,
  type HotelOpsNotificationSeverity,
  type HotelOpsNotificationTargetDept,
  type HotelRoomStatus,
  type HotelStaffDepartment,
} from '../../../../shared/hotel.ts';

import { newId, safeParseJson, toBool } from '../hotelSharedUtils.ts';
import {
  isManagerActor,
  resolveActorEmployee,
  logHousekeepingEvent,
  createOpsNotification,
  mapTaskRow,
  mapLogRow,
  mapLostItemRow,
  mapCatalogRow,
  mapComplexOrderRow,
  mapNotificationRow,
  mapComplexCategoryToFolioCategory,
} from './shared.ts';

export async function listAssignableHotelStaff(
  rid: string,
): Promise<HotelAssignableStaffMember[]> {
  assertTenantId(rid);
  return withTransaction(async (trx) => {
    if (!(await trx.schema.hasTable('hotel_employees'))) return [];
    const rows = (await trx('hotel_employees')
      .where({ restaurant_id: rid })
      .whereNot('employment_status', 'INACTIVE')
      .orderBy('department', 'asc')
      .orderBy('full_name', 'asc')) as Record<string, unknown>[];

    return rows.map((r) => ({
      id: String(r.id),
      fullName: String(r.full_name || ''),
      department: String(r.department || 'RECEPTION') as HotelStaffDepartment,
      jobTitle: String(r.job_title || ''),
      linkedUserId: r.linked_user_id ? String(r.linked_user_id) : null,
      employmentStatus: String(r.employment_status || 'ACTIVE') as HotelEmploymentStatus,
    }));
  });
}

export async function getOperationsSummary(
  rid: string,
  auth: AuthContext,
  date?: string,
): Promise<HotelOperationsSummary> {
  assertTenantId(rid);
  const targetDate = date || new Date().toISOString().slice(0, 10);
  const nowIso = new Date().toISOString();

  return withTransaction(async (trx) => {
    const rooms = (await trx('hotel_rooms')
      .where({ restaurant_id: rid, active: 1 })
      .select('status')) as Array<{ status: string }>;

    const roomsByStatus: Record<HotelRoomStatus, number> = {
      AVAILABLE: 0,
      OCCUPIED: 0,
      DIRTY: 0,
      CLEANING: 0,
      INSPECTION: 0,
      MAINTENANCE: 0,
    };
    for (const r of rooms) {
      const s = r.status as HotelRoomStatus;
      if (s in roomsByStatus) roomsByStatus[s] += 1;
    }

    const tasks = (await trx('hotel_housekeeping_tasks')
      .where({ restaurant_id: rid, scheduled_date: targetDate })
      .whereNot('status', 'CANCELLED')) as Record<string, unknown>[];

    const tasksTodayTotal = tasks.length;
    const tasksTodayCompleted = tasks.filter((t) => String(t.status) === 'AVAILABLE').length;
    const tasksPendingInspection = tasks.filter((t) => String(t.status) === 'INSPECTION').length;
    const tasksWithAnomalies = tasks.filter((t) => toBool(t.anomaly_reported)).length;
    const durations = tasks
      .map((t) => Number(t.duration_minutes))
      .filter((n) => Number.isFinite(n) && n > 0);
    const avgCleaningMinutes =
      durations.length > 0
        ? Math.round(durations.reduce((a, b) => a + b, 0) / durations.length)
        : 0;

    const maintTickets = (await trx('hotel_maintenance_tickets')
      .where({ restaurant_id: rid })
      .select('status', 'sla_due_at', 'total_cost_xof')) as Array<Record<string, unknown>>;

    const openTickets = maintTickets.filter((t) => String(t.status) !== 'RESOLVED');
    const overdueMaintenanceTickets = openTickets.filter(
      (t) => t.sla_due_at && String(t.sla_due_at) < nowIso,
    ).length;
    const maintenanceTotalCostXof = maintTickets.reduce(
      (sum, t) => sum + Math.round(Number(t.total_cost_xof || 0)),
      0,
    );

    const lostRow = await trx('hotel_lost_and_found')
      .where({ restaurant_id: rid, status: 'FOUND' })
      .count<{ cnt: string | number }[]>('id as cnt')
      .first();

    const complexOrders = (await trx('hotel_complex_service_orders')
      .where({ restaurant_id: rid })
      .select('status', 'total_xof')) as Array<Record<string, unknown>>;
    const complexServicesPendingCount = complexOrders.filter(
      (o) => String(o.status) === 'PENDING' || String(o.status) === 'IN_PROGRESS',
    ).length;
    const complexServicesRevenueXof = complexOrders
      .filter((o) => String(o.status) !== 'CANCELLED')
      .reduce((sum, o) => sum + Math.round(Number(o.total_xof || 0)), 0);

    const emp = await resolveActorEmployee(trx, rid, auth);
    const manager = isManagerActor(auth);
    let notifQuery = trx('hotel_ops_notifications').where({
      restaurant_id: rid,
      is_read: 0,
    });
    if (!manager) {
      notifQuery = notifQuery.andWhere((qb) => {
        qb.where('target_user_id', auth.userId).orWhere('target_department', 'ALL');
        if (emp) {
          qb.orWhere('target_employee_id', emp.id).orWhere('target_department', emp.department);
        }
      });
    }
    const notifRow = await notifQuery.count<{ cnt: string | number }[]>('id as cnt').first();

    return {
      date: targetDate,
      roomsByStatus,
      tasksTodayTotal,
      tasksTodayCompleted,
      tasksPendingInspection,
      tasksWithAnomalies,
      avgCleaningMinutes,
      openMaintenanceTickets: openTickets.length,
      overdueMaintenanceTickets,
      maintenanceTotalCostXof,
      lostItemsOpenCount: Number(lostRow?.cnt || 0),
      complexServicesPendingCount,
      complexServicesRevenueXof,
      unreadNotificationsCount: Number(notifRow?.cnt || 0),
    };
  });
}

// =========================================================================
// 2. HOUSEKEEPING : PLANNING, AFFECTATIONS, QUALITÉ, ANOMALIES & HISTORIQUE
// =========================================================================

export async function listHousekeepingTasks(
  rid: string,
  auth: AuthContext,
  filters: {
    date?: string;
    status?: HotelHousekeepingTaskStatus;
    roomId?: string;
    assignedEmployeeId?: string;
    mineOnly?: boolean;
  } = {},
): Promise<HotelHousekeepingTask[]> {
  assertTenantId(rid);
  return withTransaction(async (trx) => {
    const emp = await resolveActorEmployee(trx, rid, auth);
    const manager = isManagerActor(auth);

    let q = trx('hotel_housekeeping_tasks as t')
      .leftJoin('hotel_rooms as r', 'r.id', 't.room_id')
      .leftJoin('hotel_room_types as rt', 'rt.id', 'r.room_type_id')
      .where('t.restaurant_id', rid)
      .select(
        't.*',
        'r.number as room_number',
        'r.floor as room_floor',
        'r.status as room_status',
        'rt.name as room_type_name',
      )
      .orderBy('t.scheduled_date', 'desc')
      .orderByRaw(
        `CASE t.priority
          WHEN 'ARRIVAL_URGENT' THEN 1
          WHEN 'VIP' THEN 2
          WHEN 'HIGH' THEN 3
          WHEN 'NORMAL' THEN 4
          ELSE 5
        END ASC`,
      )
      .orderBy('r.number', 'asc');

    if (filters.date) q = q.andWhere('t.scheduled_date', filters.date);
    if (filters.status) q = q.andWhere('t.status', filters.status);
    if (filters.roomId) q = q.andWhere('t.room_id', filters.roomId);
    if (filters.assignedEmployeeId) {
      q = q.andWhere('t.assigned_employee_id', filters.assignedEmployeeId);
    }

    // Strict scoping for cleaning agents / restricted employees: see ONLY their assigned tasks
    const restrictToSelf =
      filters.mineOnly || (!manager && emp?.department === 'HOUSEKEEPING' && !emp.fullName.toLowerCase().includes('gouvernante'));
    if (restrictToSelf) {
      q = q.andWhere((qb) => {
        qb.where('t.assigned_user_id', auth.userId);
        if (emp) qb.orWhere('t.assigned_employee_id', emp.id);
      });
    }

    const rows = (await q) as Record<string, unknown>[];
    return rows.map(mapTaskRow);
  });
}

async function fetchTaskRow(
  trx: Knex.Transaction,
  rid: string,
  id: string,
): Promise<Record<string, unknown> | undefined> {
  return (await trx('hotel_housekeeping_tasks as t')
    .leftJoin('hotel_rooms as r', 'r.id', 't.room_id')
    .leftJoin('hotel_room_types as rt', 'rt.id', 'r.room_type_id')
    .where({ 't.id': id, 't.restaurant_id': rid })
    .select(
      't.*',
      'r.number as room_number',
      'r.floor as room_floor',
      'r.status as room_status',
      'rt.name as room_type_name',
    )
    .first()) as Record<string, unknown> | undefined;
}

export async function createHousekeepingTask(
  rid: string,
  auth: AuthContext,
  input: {
    roomId: string;
    scheduledDate?: string;
    taskType?: HotelHousekeepingTaskType;
    priority?: HotelHousekeepingPriority;
    assignedEmployeeId?: string | null;
    assignedName?: string;
    notes?: string;
    checklist?: HotelHousekeepingChecklistItem[];
  },
): Promise<HotelHousekeepingTask> {
  assertTenantId(rid);
  const id = newId('hkt');
  const now = new Date().toISOString();
  const scheduledDate = input.scheduledDate || now.slice(0, 10);

  const row = await withTransaction(async (trx) => {
    const room = (await trx('hotel_rooms')
      .where({ id: input.roomId, restaurant_id: rid })
      .first()) as Record<string, unknown> | undefined;
    if (!room) throw new AppError(404, 'Chambre introuvable.');

    let assignedUserId: string | null = null;
    let assignedName = (input.assignedName || '').trim();
    if (input.assignedEmployeeId) {
      const emp = (await trx('hotel_employees')
        .where({ id: input.assignedEmployeeId, restaurant_id: rid })
        .first()) as Record<string, unknown> | undefined;
      if (!emp) throw new AppError(404, 'Employé hôtel introuvable.');
      assignedName = String(emp.full_name || assignedName);
      assignedUserId = emp.linked_user_id ? String(emp.linked_user_id) : null;
    }

    const checklist =
      input.checklist && input.checklist.length > 0
        ? input.checklist
        : DEFAULT_HOUSEKEEPING_CHECKLIST.map((item) => ({ ...item }));

    await trx('hotel_housekeeping_tasks').insert({
      id,
      restaurant_id: rid,
      room_id: input.roomId,
      scheduled_date: scheduledDate,
      task_type: input.taskType || 'CHECKOUT',
      priority: input.priority || 'NORMAL',
      status: 'DIRTY',
      assigned_employee_id: input.assignedEmployeeId || null,
      assigned_user_id: assignedUserId,
      assigned_name: assignedName,
      started_at: null,
      completed_at: null,
      duration_minutes: null,
      checklist_json: JSON.stringify(checklist),
      quality_score: null,
      quality_passed: null,
      inspected_by_user_id: null,
      inspected_by_name: '',
      inspected_at: null,
      inspection_notes: '',
      anomaly_reported: 0,
      anomaly_notes: '',
      notes: (input.notes || '').trim(),
      created_by_user_id: auth.userId,
      created_at: now,
      updated_at: now,
    });

    await logHousekeepingEvent(trx, {
      restaurantId: rid,
      roomId: input.roomId,
      taskId: id,
      action: 'ASSIGNED',
      fromStatus: String(room.status),
      toStatus: 'DIRTY',
      notes: `Tâche ${input.taskType || 'CHECKOUT'} (${input.priority || 'NORMAL'})${
        assignedName ? ` assignée à ${assignedName}` : ''
      }`,
      auth,
    });

    await createOpsNotification(trx, {
      restaurantId: rid,
      eventType: 'HOUSEKEEPING_ASSIGNED',
      severity:
        input.priority === 'ARRIVAL_URGENT' || input.priority === 'VIP' ? 'URGENT' : 'INFO',
      title: `Ménage ch. ${String(room.number)} (${input.priority || 'NORMAL'})`,
      message: assignedName
        ? `Assigné à ${assignedName} pour le ${scheduledDate}.`
        : `Tâche créée pour le ${scheduledDate}.`,
      targetDepartment: 'HOUSEKEEPING',
      targetEmployeeId: input.assignedEmployeeId || null,
      targetUserId: assignedUserId,
      entityType: 'HOUSEKEEPING_TASK',
      entityId: id,
    });

    await recordAudit(trx, {
      actorUserId: auth.userId,
      actorEmail: auth.email,
      actorRole: auth.role,
      restaurantId: rid,
      action: 'HOTEL_HK_TASK_CREATED',
      targetType: 'HOTEL_HOUSEKEEPING_TASK',
      targetId: id,
      details: `Chambre ${String(room.number)} -> ${assignedName || 'non assignée'}`,
    });

    return (await fetchTaskRow(trx, rid, id))!;
  });

  broadcastRestaurantEvent(rid, 'hotel:updated', { scope: 'housekeeping', id });
  return mapTaskRow(row);
}

export async function updateHousekeepingTask(
  rid: string,
  auth: AuthContext,
  id: string,
  input: {
    status?: HotelHousekeepingTaskStatus;
    priority?: HotelHousekeepingPriority;
    taskType?: HotelHousekeepingTaskType;
    scheduledDate?: string;
    assignedEmployeeId?: string | null;
    assignedName?: string;
    checklist?: HotelHousekeepingChecklistItem[];
    notes?: string;
  },
): Promise<HotelHousekeepingTask> {
  assertTenantId(rid);
  const now = new Date().toISOString();

  const row = await withTransaction(async (trx) => {
    const existing = (await trx('hotel_housekeeping_tasks')
      .where({ id, restaurant_id: rid })
      .first()) as Record<string, unknown> | undefined;
    if (!existing) throw new AppError(404, 'Tâche de ménage introuvable.');

    const manager = isManagerActor(auth);
    const emp = await resolveActorEmployee(trx, rid, auth);
    const isAssignedToActor =
      (existing.assigned_user_id && String(existing.assigned_user_id) === auth.userId) ||
      (emp && existing.assigned_employee_id && String(existing.assigned_employee_id) === emp.id);

    if (!manager && !isAssignedToActor && existing.assigned_employee_id) {
      throw new AppError(403, 'Vous ne pouvez modifier que les tâches qui vous sont assignées.');
    }

    const roomId = String(existing.room_id);
    const room = (await trx('hotel_rooms')
      .where({ id: roomId, restaurant_id: rid })
      .first()) as Record<string, unknown> | undefined;
    if (!room) throw new AppError(404, 'Chambre introuvable.');

    const activeStay = await trx('hotel_stays')
      .where({ restaurant_id: rid, room_id: roomId, status: 'CHECKED_IN' })
      .first();

    const prevStatus = String(existing.status) as HotelHousekeepingTaskStatus;
    const nextStatus = input.status ?? prevStatus;

    if (
      activeStay &&
      (nextStatus === 'AVAILABLE' || nextStatus === 'INSPECTION') &&
      String(existing.task_type) !== 'STAYOVER'
    ) {
      throw new AppError(
        409,
        `Chambre occupée par ${String(activeStay.guest_name)} : impossible de la libérer avant le check-out.`,
      );
    }

    if (String(room.status) === 'MAINTENANCE' && nextStatus === 'AVAILABLE') {
      throw new AppError(
        409,
        'Chambre en maintenance : validez d’abord la remise en service technique.',
      );
    }

    const patch: Record<string, unknown> = { updated_at: now };
    if (input.priority !== undefined) patch.priority = input.priority;
    if (input.taskType !== undefined) patch.task_type = input.taskType;
    if (input.scheduledDate !== undefined) patch.scheduled_date = input.scheduledDate;
    if (input.notes !== undefined) patch.notes = input.notes.trim();
    if (input.checklist !== undefined) patch.checklist_json = JSON.stringify(input.checklist);

    if (input.assignedEmployeeId !== undefined) {
      if (input.assignedEmployeeId) {
        const assignedEmp = (await trx('hotel_employees')
          .where({ id: input.assignedEmployeeId, restaurant_id: rid })
          .first()) as Record<string, unknown> | undefined;
        if (!assignedEmp) throw new AppError(404, 'Employé hôtel introuvable.');
        patch.assigned_employee_id = input.assignedEmployeeId;
        patch.assigned_user_id = assignedEmp.linked_user_id
          ? String(assignedEmp.linked_user_id)
          : null;
        patch.assigned_name = String(assignedEmp.full_name || '');
      } else {
        patch.assigned_employee_id = null;
        patch.assigned_user_id = null;
        patch.assigned_name = (input.assignedName || '').trim();
      }
    } else if (input.assignedName !== undefined) {
      patch.assigned_name = input.assignedName.trim();
    }

    let durationMinutes: number | null =
      existing.duration_minutes !== null && existing.duration_minutes !== undefined
        ? Number(existing.duration_minutes)
        : null;

    if (input.status !== undefined) {
      patch.status = nextStatus;
      if (nextStatus === 'CLEANING' && !existing.started_at) {
        patch.started_at = now;
      }
      if (nextStatus === 'INSPECTION' || nextStatus === 'AVAILABLE') {
        const startMs = existing.started_at ? Date.parse(String(existing.started_at)) : NaN;
        if (Number.isFinite(startMs)) {
          durationMinutes = Math.max(1, Math.round((Date.parse(now) - startMs) / 60_000));
          patch.duration_minutes = durationMinutes;
        } else if (!existing.started_at) {
          patch.started_at = now;
          durationMinutes = 1;
          patch.duration_minutes = 1;
        }
        patch.completed_at = now;
      }
    }

    await trx('hotel_housekeeping_tasks').where({ id, restaurant_id: rid }).update(patch);

    // Sync room status when not occupied (or for DIRTY/CLEANING)
    if (input.status !== undefined && nextStatus !== 'CANCELLED') {
      if (!activeStay && String(room.status) !== 'MAINTENANCE') {
        const roomPatch: Record<string, unknown> = { status: nextStatus, updated_at: now };
        if (nextStatus === 'AVAILABLE') roomPatch.last_cleaned_at = now;
        await trx('hotel_rooms').where({ id: roomId, restaurant_id: rid }).update(roomPatch);
      }

      await logHousekeepingEvent(trx, {
        restaurantId: rid,
        roomId,
        taskId: id,
        action: 'STATUS_CHANGED',
        fromStatus: prevStatus,
        toStatus: nextStatus,
        durationMinutes,
        notes: input.notes || '',
        auth,
      });

      if (nextStatus === 'INSPECTION') {
        await createOpsNotification(trx, {
          restaurantId: rid,
          eventType: 'INSPECTION_REQUIRED',
          severity: 'INFO',
          title: `Contrôle qualité requis — Ch. ${String(room.number)}`,
          message: `${String(existing.assigned_name || auth.fullName || 'Agent')} a terminé le ménage${
            durationMinutes ? ` en ${durationMinutes} min` : ''
          }.`,
          targetDepartment: 'HOUSEKEEPING',
          entityType: 'HOUSEKEEPING_TASK',
          entityId: id,
        });
      }
    }

    return (await fetchTaskRow(trx, rid, id))!;
  });

  broadcastRestaurantEvent(rid, 'hotel:updated', { scope: 'housekeeping', id });
  return mapTaskRow(row);
}

export async function inspectHousekeepingTask(
  rid: string,
  auth: AuthContext,
  id: string,
  input: {
    passed: boolean;
    qualityScore?: number;
    inspectionNotes?: string;
    checklist?: HotelHousekeepingChecklistItem[];
  },
): Promise<HotelHousekeepingTask> {
  assertTenantId(rid);
  if (!isManagerActor(auth) && !hasPermission(auth.permissions, 'hotel:write')) {
    throw new AppError(403, 'Droit insuffisant pour valider le contrôle qualité.');
  }
  const now = new Date().toISOString();

  const row = await withTransaction(async (trx) => {
    const existing = (await trx('hotel_housekeeping_tasks')
      .where({ id, restaurant_id: rid })
      .first()) as Record<string, unknown> | undefined;
    if (!existing) throw new AppError(404, 'Tâche de ménage introuvable.');

    const roomId = String(existing.room_id);
    const room = (await trx('hotel_rooms')
      .where({ id: roomId, restaurant_id: rid })
      .first()) as Record<string, unknown> | undefined;
    if (!room) throw new AppError(404, 'Chambre introuvable.');

    const activeStay = await trx('hotel_stays')
      .where({ restaurant_id: rid, room_id: roomId, status: 'CHECKED_IN' })
      .first();
    if (input.passed && activeStay) {
      throw new AppError(
        409,
        `Chambre occupée par ${String(activeStay.guest_name)} : impossible de la passer en Libre & propre.`,
      );
    }
    if (input.passed && String(room.status) === 'MAINTENANCE') {
      throw new AppError(
        409,
        'Chambre en maintenance : validez d’abord la remise en service technique.',
      );
    }

    const nextStatus: HotelHousekeepingTaskStatus = input.passed ? 'AVAILABLE' : 'DIRTY';
    const score =
      input.qualityScore !== undefined
        ? Math.max(0, Math.min(100, Math.round(input.qualityScore)))
        : input.passed
          ? 100
          : 50;

    const patch: Record<string, unknown> = {
      status: nextStatus,
      quality_passed: input.passed ? 1 : 0,
      quality_score: score,
      inspected_by_user_id: auth.userId,
      inspected_by_name: auth.fullName || auth.email || '',
      inspected_at: now,
      inspection_notes: (input.inspectionNotes || '').trim(),
      updated_at: now,
    };
    if (input.checklist) {
      patch.checklist_json = JSON.stringify(input.checklist);
    }
    if (!input.passed) {
      patch.anomaly_reported = 1;
      patch.anomaly_notes = (input.inspectionNotes || 'Contrôle qualité non conforme').trim();
    }

    await trx('hotel_housekeeping_tasks').where({ id, restaurant_id: rid }).update(patch);

    if (!activeStay && String(room.status) !== 'MAINTENANCE') {
      await trx('hotel_rooms')
        .where({ id: roomId, restaurant_id: rid })
        .update({
          status: nextStatus,
          ...(input.passed
            ? { last_cleaned_at: now, last_inspected_at: now, last_inspected_by: auth.fullName || auth.email || '' }
            : {}),
          housekeeping_note: input.passed
            ? 'Contrôle qualité validé'
            : `Reprise ménage : ${(input.inspectionNotes || 'non conforme').trim()}`,
          updated_at: now,
        });
    }

    await logHousekeepingEvent(trx, {
      restaurantId: rid,
      roomId,
      taskId: id,
      action: 'INSPECTED',
      fromStatus: String(existing.status),
      toStatus: nextStatus,
      qualityPassed: input.passed,
      notes: `Score ${score}/100${input.inspectionNotes ? ` — ${input.inspectionNotes}` : ''}`,
      auth,
    });

    await createOpsNotification(trx, {
      restaurantId: rid,
      eventType: input.passed ? 'INSPECTION_PASSED' : 'INSPECTION_FAILED',
      severity: input.passed ? 'SUCCESS' : 'WARNING',
      title: input.passed
        ? `Ch. ${String(room.number)} validée & prête (${score}/100)`
        : `Reprise requise — Ch. ${String(room.number)} (${score}/100)`,
      message: (input.inspectionNotes || '').trim(),
      targetDepartment: input.passed ? 'RECEPTION' : 'HOUSEKEEPING',
      targetEmployeeId: existing.assigned_employee_id ? String(existing.assigned_employee_id) : null,
      targetUserId: existing.assigned_user_id ? String(existing.assigned_user_id) : null,
      entityType: 'HOUSEKEEPING_TASK',
      entityId: id,
    });

    return (await fetchTaskRow(trx, rid, id))!;
  });

  broadcastRestaurantEvent(rid, 'hotel:updated', { scope: 'housekeeping', id });
  return mapTaskRow(row);
}

export async function reportHousekeepingAnomaly(
  rid: string,
  auth: AuthContext,
  id: string,
  input: {
    anomalyNotes: string;
    createMaintenanceTicket?: boolean;
    maintenanceCategory?: 'PLUMBING' | 'ELECTRICAL' | 'AC' | 'LOCK' | 'FURNITURE' | 'OTHER';
    maintenancePriority?: 'LOW' | 'MEDIUM' | 'HIGH' | 'URGENT';
    blockRoom?: boolean;
  },
): Promise<{ task: HotelHousekeepingTask; ticketId: string | null }> {
  assertTenantId(rid);
  const now = new Date().toISOString();

  const result = await withTransaction(async (trx) => {
    const existing = (await trx('hotel_housekeeping_tasks')
      .where({ id, restaurant_id: rid })
      .first()) as Record<string, unknown> | undefined;
    if (!existing) throw new AppError(404, 'Tâche de ménage introuvable.');

    const roomId = String(existing.room_id);
    const room = (await trx('hotel_rooms')
      .where({ id: roomId, restaurant_id: rid })
      .first()) as Record<string, unknown> | undefined;
    if (!room) throw new AppError(404, 'Chambre introuvable.');

    await trx('hotel_housekeeping_tasks')
      .where({ id, restaurant_id: rid })
      .update({
        anomaly_reported: 1,
        anomaly_notes: input.anomalyNotes.trim(),
        updated_at: now,
      });

    let ticketId: string | null = null;
    if (input.createMaintenanceTicket) {
      ticketId = newId('hmt');
      await trx('hotel_maintenance_tickets').insert({
        id: ticketId,
        restaurant_id: rid,
        room_id: roomId,
        title: `Anomalie ménage ch. ${String(room.number)}`,
        description: input.anomalyNotes.trim(),
        category: input.maintenanceCategory || 'OTHER',
        priority: input.maintenancePriority || 'HIGH',
        status: 'OPEN',
        assigned_to: '',
        photo_url: '',
        block_room: input.blockRoom ? 1 : 0,
        reported_at: now,
        resolved_at: null,
        created_at: now,
        updated_at: now,
      });
      if (input.blockRoom) {
        const activeStay = await trx('hotel_stays')
          .where({ restaurant_id: rid, room_id: roomId, status: 'CHECKED_IN' })
          .first();
        if (!activeStay) {
          await trx('hotel_rooms')
            .where({ id: roomId, restaurant_id: rid })
            .update({
              status: 'MAINTENANCE',
              housekeeping_note: `Anomalie : ${input.anomalyNotes.trim()}`,
              updated_at: now,
            });
        }
      }
    }

    await logHousekeepingEvent(trx, {
      restaurantId: rid,
      roomId,
      taskId: id,
      action: 'ANOMALY',
      fromStatus: String(existing.status),
      toStatus: input.blockRoom ? 'MAINTENANCE' : String(existing.status),
      notes: input.anomalyNotes.trim(),
      auth,
    });

    await createOpsNotification(trx, {
      restaurantId: rid,
      eventType: 'ANOMALY_REPORTED',
      severity: 'URGENT',
      title: `Anomalie signalée — Ch. ${String(room.number)}`,
      message: input.anomalyNotes.trim(),
      targetDepartment: input.createMaintenanceTicket ? 'MAINTENANCE' : 'HOUSEKEEPING',
      entityType: ticketId ? 'MAINTENANCE_TICKET' : 'HOUSEKEEPING_TASK',
      entityId: ticketId || id,
    });

    const row = (await fetchTaskRow(trx, rid, id))!;
    return { task: mapTaskRow(row), ticketId };
  });

  broadcastRestaurantEvent(rid, 'hotel:updated', { scope: 'housekeeping', id });
  return result;
}

export async function listHousekeepingLogs(
  rid: string,
  filters: { roomId?: string; limit?: number } = {},
): Promise<HotelHousekeepingLog[]> {
  assertTenantId(rid);
  return withTransaction(async (trx) => {
    let q = trx('hotel_housekeeping_logs as l')
      .leftJoin('hotel_rooms as r', 'r.id', 'l.room_id')
      .where('l.restaurant_id', rid)
      .select('l.*', 'r.number as room_number')
      .orderBy('l.created_at', 'desc')
      .limit(Math.min(200, Math.max(1, filters.limit || 80)));
    if (filters.roomId) q = q.andWhere('l.room_id', filters.roomId);
    const rows = (await q) as Record<string, unknown>[];
    return rows.map(mapLogRow);
  });
}

// =========================================================================
// 3. OBJETS OUBLIÉS (LOST & FOUND)
// =========================================================================

