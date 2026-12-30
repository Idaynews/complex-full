import crypto from 'node:crypto';
import type { Knex } from 'knex';
import { type AuthContext, recordAudit } from '../../auth.ts';
import { hasPermission } from '../../rbac.ts';
import { withTransaction } from '../../knex.ts';
import { broadcastRestaurantEvent } from '../../ws.ts';
import { AppError } from '../errors.ts';
import { assertTenantId } from './shared.ts';
import { recalcStayTotals } from './hotelService.ts';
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
} from '../../../shared/hotel.ts';

import { newId, safeParseJson, toBool } from './hotelSharedUtils.ts';

function isManagerActor(auth: AuthContext): boolean {
  return (
    auth.role === 'SUPER_ADMIN' ||
    auth.role === 'OWNER' ||
    auth.role === 'MANAGER' ||
    hasPermission(auth.permissions, 'hotel:manage')
  );
}

async function resolveActorEmployee(
  trx: Knex.Transaction,
  rid: string,
  auth: AuthContext,
): Promise<{ id: string; fullName: string; department: HotelStaffDepartment } | null> {
  if (!(await trx.schema.hasTable('hotel_employees'))) return null;
  const row = (await trx('hotel_employees')
    .where({ restaurant_id: rid, linked_user_id: auth.userId })
    .first()) as Record<string, unknown> | undefined;
  if (!row) return null;
  return {
    id: String(row.id),
    fullName: String(row.full_name || ''),
    department: String(row.department || 'RECEPTION') as HotelStaffDepartment,
  };
}

export async function logHousekeepingEvent(
  trx: Knex.Transaction,
  params: {
    restaurantId: string;
    roomId: string;
    taskId?: string | null;
    action: string;
    fromStatus?: string | null;
    toStatus?: string | null;
    durationMinutes?: number | null;
    qualityPassed?: boolean | null;
    notes?: string;
    auth: AuthContext;
  },
): Promise<void> {
  if (!(await trx.schema.hasTable('hotel_housekeeping_logs'))) return;
  await trx('hotel_housekeeping_logs').insert({
    id: newId('hkl'),
    restaurant_id: params.restaurantId,
    room_id: params.roomId,
    task_id: params.taskId || null,
    action: params.action,
    from_status: params.fromStatus || null,
    to_status: params.toStatus || null,
    duration_minutes:
      params.durationMinutes !== undefined && params.durationMinutes !== null
        ? Math.max(0, Math.round(params.durationMinutes))
        : null,
    quality_passed:
      params.qualityPassed === true ? 1 : params.qualityPassed === false ? 0 : null,
    notes: String(params.notes || '').trim().slice(0, 600),
    actor_user_id: params.auth.userId,
    actor_name: params.auth.fullName || params.auth.email || '',
    actor_role: params.auth.role,
    created_at: new Date().toISOString(),
  });
}

export async function createOpsNotification(
  trx: Knex.Transaction,
  params: {
    restaurantId: string;
    eventType: string;
    severity?: HotelOpsNotificationSeverity;
    title: string;
    message?: string;
    targetDepartment?: HotelOpsNotificationTargetDept;
    targetEmployeeId?: string | null;
    targetUserId?: string | null;
    entityType?: string;
    entityId?: string;
  },
): Promise<void> {
  if (!(await trx.schema.hasTable('hotel_ops_notifications'))) return;
  await trx('hotel_ops_notifications').insert({
    id: newId('hon'),
    restaurant_id: params.restaurantId,
    event_type: params.eventType,
    severity: params.severity || 'INFO',
    title: params.title.trim().slice(0, 200),
    message: String(params.message || '').trim().slice(0, 600),
    target_department: params.targetDepartment || 'ALL',
    target_employee_id: params.targetEmployeeId || null,
    target_user_id: params.targetUserId || null,
    entity_type: params.entityType || '',
    entity_id: params.entityId || '',
    is_read: 0,
    read_at: null,
    created_at: new Date().toISOString(),
  });
}

function mapTaskRow(row: Record<string, unknown>): HotelHousekeepingTask {
  return {
    id: String(row.id),
    restaurantId: String(row.restaurant_id),
    roomId: String(row.room_id),
    roomNumber: row.room_number ? String(row.room_number) : undefined,
    roomFloor: row.room_floor ? String(row.room_floor) : undefined,
    roomStatus: row.room_status ? (String(row.room_status) as HotelRoomStatus) : undefined,
    roomTypeName: row.room_type_name ? String(row.room_type_name) : undefined,
    scheduledDate: String(row.scheduled_date || ''),
    taskType: String(row.task_type || 'CHECKOUT') as HotelHousekeepingTaskType,
    priority: String(row.priority || 'NORMAL') as HotelHousekeepingPriority,
    status: String(row.status || 'DIRTY') as HotelHousekeepingTaskStatus,
    assignedEmployeeId: row.assigned_employee_id ? String(row.assigned_employee_id) : null,
    assignedUserId: row.assigned_user_id ? String(row.assigned_user_id) : null,
    assignedName: String(row.assigned_name || ''),
    startedAt: row.started_at ? String(row.started_at) : null,
    completedAt: row.completed_at ? String(row.completed_at) : null,
    durationMinutes:
      row.duration_minutes !== null && row.duration_minutes !== undefined
        ? Number(row.duration_minutes)
        : null,
    checklist: safeParseJson<HotelHousekeepingChecklistItem[]>(row.checklist_json, []),
    qualityScore:
      row.quality_score !== null && row.quality_score !== undefined
        ? Number(row.quality_score)
        : null,
    qualityPassed:
      row.quality_passed === null || row.quality_passed === undefined
        ? null
        : toBool(row.quality_passed),
    inspectedByUserId: row.inspected_by_user_id ? String(row.inspected_by_user_id) : null,
    inspectedByName: String(row.inspected_by_name || ''),
    inspectedAt: row.inspected_at ? String(row.inspected_at) : null,
    inspectionNotes: String(row.inspection_notes || ''),
    anomalyReported: toBool(row.anomaly_reported),
    anomalyNotes: String(row.anomaly_notes || ''),
    notes: String(row.notes || ''),
    createdAt: String(row.created_at || ''),
    updatedAt: String(row.updated_at || ''),
  };
}

function mapLogRow(row: Record<string, unknown>): HotelHousekeepingLog {
  return {
    id: String(row.id),
    restaurantId: String(row.restaurant_id),
    roomId: String(row.room_id),
    roomNumber: row.room_number ? String(row.room_number) : undefined,
    taskId: row.task_id ? String(row.task_id) : null,
    action: String(row.action || ''),
    fromStatus: row.from_status ? String(row.from_status) : null,
    toStatus: row.to_status ? String(row.to_status) : null,
    durationMinutes:
      row.duration_minutes !== null && row.duration_minutes !== undefined
        ? Number(row.duration_minutes)
        : null,
    qualityPassed:
      row.quality_passed === null || row.quality_passed === undefined
        ? null
        : toBool(row.quality_passed),
    notes: String(row.notes || ''),
    actorUserId: row.actor_user_id ? String(row.actor_user_id) : null,
    actorName: String(row.actor_name || ''),
    actorRole: String(row.actor_role || ''),
    createdAt: String(row.created_at || ''),
  };
}

function mapLostItemRow(row: Record<string, unknown>): HotelLostAndFoundItem {
  return {
    id: String(row.id),
    restaurantId: String(row.restaurant_id),
    roomId: row.room_id ? String(row.room_id) : null,
    roomNumber: row.room_number ? String(row.room_number) : undefined,
    category: String(row.category || 'OTHER') as HotelLostItemCategory,
    itemName: String(row.item_name || ''),
    description: String(row.description || ''),
    storageLocation: String(row.storage_location || ''),
    status: String(row.status || 'FOUND') as HotelLostItemStatus,
    foundByName: String(row.found_by_name || ''),
    foundAt: String(row.found_at || ''),
    guestName: String(row.guest_name || ''),
    claimedAt: row.claimed_at ? String(row.claimed_at) : null,
    claimedNotes: String(row.claimed_notes || ''),
    photoUrl: String(row.photo_url || ''),
    createdAt: String(row.created_at || ''),
    updatedAt: String(row.updated_at || ''),
  };
}

function mapCatalogRow(row: Record<string, unknown>): HotelComplexServiceCatalogItem {
  return {
    id: String(row.id),
    restaurantId: String(row.restaurant_id),
    category: String(row.category || 'OTHER') as HotelComplexServiceCategory,
    name: String(row.name || ''),
    description: String(row.description || ''),
    unitPriceXof: Math.round(Number(row.unit_price_xof || 0)),
    unitLabel: String(row.unit_label || 'prestation'),
    active: toBool(row.active),
    createdAt: String(row.created_at || ''),
    updatedAt: String(row.updated_at || ''),
  };
}

function mapComplexOrderRow(row: Record<string, unknown>): HotelComplexServiceOrder {
  return {
    id: String(row.id),
    restaurantId: String(row.restaurant_id),
    catalogItemId: row.catalog_item_id ? String(row.catalog_item_id) : null,
    category: String(row.category || 'OTHER') as HotelComplexServiceCategory,
    roomId: row.room_id ? String(row.room_id) : null,
    roomNumber: row.room_number ? String(row.room_number) : undefined,
    stayId: row.stay_id ? String(row.stay_id) : null,
    stayReference: row.stay_reference ? String(row.stay_reference) : undefined,
    guestName: String(row.guest_name || ''),
    title: String(row.title || ''),
    notes: String(row.notes || ''),
    quantity: Math.max(1, Math.round(Number(row.quantity || 1))),
    unitPriceXof: Math.round(Number(row.unit_price_xof || 0)),
    totalXof: Math.round(Number(row.total_xof || 0)),
    scheduledAt: row.scheduled_at ? String(row.scheduled_at) : null,
    assignedTo: String(row.assigned_to || ''),
    status: String(row.status || 'PENDING') as HotelComplexServiceOrderStatus,
    billedToFolio: toBool(row.billed_to_folio),
    folioItemId: row.folio_item_id ? String(row.folio_item_id) : null,
    createdAt: String(row.created_at || ''),
    updatedAt: String(row.updated_at || ''),
  };
}

function mapNotificationRow(row: Record<string, unknown>): HotelOpsNotification {
  return {
    id: String(row.id),
    restaurantId: String(row.restaurant_id),
    eventType: String(row.event_type || ''),
    severity: String(row.severity || 'INFO') as HotelOpsNotificationSeverity,
    title: String(row.title || ''),
    message: String(row.message || ''),
    targetDepartment: String(row.target_department || 'ALL') as HotelOpsNotificationTargetDept,
    targetEmployeeId: row.target_employee_id ? String(row.target_employee_id) : null,
    targetUserId: row.target_user_id ? String(row.target_user_id) : null,
    entityType: String(row.entity_type || ''),
    entityId: String(row.entity_id || ''),
    isRead: toBool(row.is_read),
    readAt: row.read_at ? String(row.read_at) : null,
    createdAt: String(row.created_at || ''),
  };
}

function mapComplexCategoryToFolioCategory(cat: HotelComplexServiceCategory): HotelFolioCategory {
  if (cat === 'ROOM_SERVICE') return 'ROOM_SERVICE';
  if (cat === 'LAUNDRY') return 'LAUNDRY';
  return 'OTHER';
}

// =========================================================================
// 1. PERSONNEL ASSIGNABLE & RÉSUMÉ OPÉRATIONS
// =========================================================================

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

export async function listLostAndFound(
  rid: string,
  status?: HotelLostItemStatus,
): Promise<HotelLostAndFoundItem[]> {
  assertTenantId(rid);
  return withTransaction(async (trx) => {
    let q = trx('hotel_lost_and_found as l')
      .leftJoin('hotel_rooms as r', 'r.id', 'l.room_id')
      .where('l.restaurant_id', rid)
      .select('l.*', 'r.number as room_number')
      .orderBy('l.created_at', 'desc');
    if (status) q = q.andWhere('l.status', status);
    const rows = (await q) as Record<string, unknown>[];
    return rows.map(mapLostItemRow);
  });
}

export async function createLostAndFound(
  rid: string,
  auth: AuthContext,
  input: {
    roomId?: string | null;
    category?: HotelLostItemCategory;
    itemName: string;
    description?: string;
    storageLocation?: string;
    guestName?: string;
    photoUrl?: string;
  },
): Promise<HotelLostAndFoundItem> {
  assertTenantId(rid);
  const id = newId('hlf');
  const now = new Date().toISOString();

  const row = await withTransaction(async (trx) => {
    let roomNumber = '';
    if (input.roomId) {
      const room = (await trx('hotel_rooms')
        .where({ id: input.roomId, restaurant_id: rid })
        .first()) as Record<string, unknown> | undefined;
      if (!room) throw new AppError(404, 'Chambre introuvable.');
      roomNumber = String(room.number || '');
    }

    await trx('hotel_lost_and_found').insert({
      id,
      restaurant_id: rid,
      room_id: input.roomId || null,
      category: input.category || 'OTHER',
      item_name: input.itemName.trim(),
      description: (input.description || '').trim(),
      storage_location: (input.storageLocation || 'Réception — Consigne').trim(),
      status: 'FOUND',
      found_by_name: auth.fullName || auth.email || '',
      found_by_user_id: auth.userId,
      found_at: now,
      guest_name: (input.guestName || '').trim(),
      claimed_at: null,
      claimed_notes: '',
      photo_url: (input.photoUrl || '').trim(),
      created_at: now,
      updated_at: now,
    });

    if (input.roomId) {
      await logHousekeepingEvent(trx, {
        restaurantId: rid,
        roomId: input.roomId,
        action: 'LOST_ITEM',
        notes: `Objet oublié : ${input.itemName.trim()}`,
        auth,
      });
    }

    await createOpsNotification(trx, {
      restaurantId: rid,
      eventType: 'LOST_ITEM_FOUND',
      severity: 'INFO',
      title: `Objet oublié : ${input.itemName.trim()}`,
      message: `${roomNumber ? `Chambre ${roomNumber} — ` : ''}Conservé à : ${
        input.storageLocation || 'Réception — Consigne'
      }.`,
      targetDepartment: 'RECEPTION',
      entityType: 'LOST_ITEM',
      entityId: id,
    });

    return (await trx('hotel_lost_and_found as l')
      .leftJoin('hotel_rooms as r', 'r.id', 'l.room_id')
      .where({ 'l.id': id, 'l.restaurant_id': rid })
      .select('l.*', 'r.number as room_number')
      .first()) as Record<string, unknown>;
  });

  broadcastRestaurantEvent(rid, 'hotel:updated', { scope: 'lost_and_found', id });
  return mapLostItemRow(row);
}

export async function updateLostAndFound(
  rid: string,
  auth: AuthContext,
  id: string,
  input: {
    status?: HotelLostItemStatus;
    storageLocation?: string;
    guestName?: string;
    claimedNotes?: string;
  },
): Promise<HotelLostAndFoundItem> {
  assertTenantId(rid);
  const now = new Date().toISOString();

  const row = await withTransaction(async (trx) => {
    const existing = await trx('hotel_lost_and_found')
      .where({ id, restaurant_id: rid })
      .first();
    if (!existing) throw new AppError(404, 'Objet oublié introuvable.');

    const patch: Record<string, unknown> = { updated_at: now };
    if (input.status !== undefined) {
      patch.status = input.status;
      if (input.status === 'CLAIMED') patch.claimed_at = now;
    }
    if (input.storageLocation !== undefined) patch.storage_location = input.storageLocation.trim();
    if (input.guestName !== undefined) patch.guest_name = input.guestName.trim();
    if (input.claimedNotes !== undefined) patch.claimed_notes = input.claimedNotes.trim();

    await trx('hotel_lost_and_found').where({ id, restaurant_id: rid }).update(patch);

    await recordAudit(trx, {
      actorUserId: auth.userId,
      actorEmail: auth.email,
      actorRole: auth.role,
      restaurantId: rid,
      action: 'HOTEL_LOST_ITEM_UPDATED',
      targetType: 'HOTEL_LOST_ITEM',
      targetId: id,
      details: `status=${input.status ?? String(existing.status)}`,
    });

    return (await trx('hotel_lost_and_found as l')
      .leftJoin('hotel_rooms as r', 'r.id', 'l.room_id')
      .where({ 'l.id': id, 'l.restaurant_id': rid })
      .select('l.*', 'r.number as room_number')
      .first()) as Record<string, unknown>;
  });

  broadcastRestaurantEvent(rid, 'hotel:updated', { scope: 'lost_and_found', id });
  return mapLostItemRow(row);
}

// =========================================================================
// 4. OPÉRATIONS DU COMPLEXE & FACTURATION SUR LE FOLIO CLIENT
// =========================================================================

export async function listComplexCatalog(
  rid: string,
  category?: HotelComplexServiceCategory,
): Promise<HotelComplexServiceCatalogItem[]> {
  assertTenantId(rid);
  return withTransaction(async (trx) => {
    let q = trx('hotel_complex_services_catalog')
      .where({ restaurant_id: rid, active: 1 })
      .orderBy('category', 'asc')
      .orderBy('name', 'asc');
    if (category) q = q.andWhere('category', category);
    const rows = (await q) as Record<string, unknown>[];
    return rows.map(mapCatalogRow);
  });
}

export async function upsertComplexCatalogItem(
  rid: string,
  auth: AuthContext,
  input: {
    id?: string;
    category: HotelComplexServiceCategory;
    name: string;
    description?: string;
    unitPriceXof: number;
    unitLabel?: string;
  },
): Promise<HotelComplexServiceCatalogItem> {
  assertTenantId(rid);
  const now = new Date().toISOString();
  const id = input.id || newId('hcc');

  const row = await withTransaction(async (trx) => {
    const existing = input.id
      ? await trx('hotel_complex_services_catalog').where({ id: input.id, restaurant_id: rid }).first()
      : null;

    if (existing) {
      await trx('hotel_complex_services_catalog')
        .where({ id, restaurant_id: rid })
        .update({
          category: input.category,
          name: input.name.trim(),
          description: (input.description || '').trim(),
          unit_price_xof: Math.max(0, Math.round(input.unitPriceXof)),
          unit_label: (input.unitLabel || 'prestation').trim(),
          updated_at: now,
        });
    } else {
      await trx('hotel_complex_services_catalog').insert({
        id,
        restaurant_id: rid,
        category: input.category,
        name: input.name.trim(),
        description: (input.description || '').trim(),
        unit_price_xof: Math.max(0, Math.round(input.unitPriceXof)),
        unit_label: (input.unitLabel || 'prestation').trim(),
        active: 1,
        created_at: now,
        updated_at: now,
      });
    }

    await recordAudit(trx, {
      actorUserId: auth.userId,
      actorEmail: auth.email,
      actorRole: auth.role,
      restaurantId: rid,
      action: existing ? 'HOTEL_COMPLEX_CATALOG_UPDATED' : 'HOTEL_COMPLEX_CATALOG_CREATED',
      targetType: 'HOTEL_COMPLEX_CATALOG',
      targetId: id,
      details: `${input.category} — ${input.name} (${input.unitPriceXof} XOF)`,
    });

    return (await trx('hotel_complex_services_catalog')
      .where({ id, restaurant_id: rid })
      .first()) as Record<string, unknown>;
  });

  return mapCatalogRow(row);
}

export async function deleteComplexCatalogItem(
  rid: string,
  id: string,
): Promise<void> {
  assertTenantId(rid);
  await withTransaction(async (trx) => {
    const existing = await trx('hotel_complex_services_catalog')
      .where({ id, restaurant_id: rid })
      .first();
    if (!existing) throw new AppError(404, 'Prestation catalogue introuvable.');
    await trx('hotel_complex_services_catalog')
      .where({ id, restaurant_id: rid })
      .update({ active: 0, updated_at: new Date().toISOString() });
  });
}

export async function listComplexServiceOrders(
  rid: string,
  filters: {
    category?: HotelComplexServiceCategory;
    status?: HotelComplexServiceOrderStatus;
    stayId?: string;
  } = {},
): Promise<HotelComplexServiceOrder[]> {
  assertTenantId(rid);
  return withTransaction(async (trx) => {
    let q = trx('hotel_complex_service_orders as o')
      .leftJoin('hotel_rooms as r', 'r.id', 'o.room_id')
      .leftJoin('hotel_stays as s', 's.id', 'o.stay_id')
      .where('o.restaurant_id', rid)
      .select('o.*', 'r.number as room_number', 's.reference as stay_reference')
      .orderBy('o.created_at', 'desc');
    if (filters.category) q = q.andWhere('o.category', filters.category);
    if (filters.status) q = q.andWhere('o.status', filters.status);
    if (filters.stayId) q = q.andWhere('o.stay_id', filters.stayId);
    const rows = (await q) as Record<string, unknown>[];
    return rows.map(mapComplexOrderRow);
  });
}

export async function createComplexServiceOrder(
  rid: string,
  auth: AuthContext,
  input: {
    catalogItemId?: string | null;
    category: HotelComplexServiceCategory;
    roomId?: string | null;
    stayId?: string | null;
    guestName?: string;
    title: string;
    notes?: string;
    quantity: number;
    unitPriceXof: number;
    scheduledAt?: string | null;
    assignedTo?: string;
    billToFolioNow?: boolean;
  },
): Promise<HotelComplexServiceOrder> {
  assertTenantId(rid);
  const id = newId('hco');
  const now = new Date().toISOString();
  const quantity = Math.max(1, Math.round(input.quantity || 1));
  const unitPriceXof = Math.max(0, Math.round(input.unitPriceXof || 0));
  const totalXof = quantity * unitPriceXof;

  const row = await withTransaction(async (trx) => {
    let roomId = input.roomId || null;
    let stayId = input.stayId || null;
    let guestName = (input.guestName || '').trim();

    if (stayId) {
      const stay = (await trx('hotel_stays')
        .where({ id: stayId, restaurant_id: rid })
        .first()) as Record<string, unknown> | undefined;
      if (!stay) throw new AppError(404, 'Séjour client introuvable.');
      if (!roomId) roomId = String(stay.room_id);
      if (!guestName) guestName = String(stay.guest_name || '');
    } else if (roomId) {
      const room = await trx('hotel_rooms').where({ id: roomId, restaurant_id: rid }).first();
      if (!room) throw new AppError(404, 'Chambre introuvable.');
      const activeStay = (await trx('hotel_stays')
        .where({ restaurant_id: rid, room_id: roomId, status: 'CHECKED_IN' })
        .first()) as Record<string, unknown> | undefined;
      if (activeStay) {
        stayId = String(activeStay.id);
        if (!guestName) guestName = String(activeStay.guest_name || '');
      }
    }

    let billedToFolio = 0;
    let folioItemId: string | null = null;
    if (input.billToFolioNow) {
      if (!stayId) {
        throw new AppError(
          400,
          'Sélectionnez un séjour actif pour facturer cette prestation sur le folio client.',
        );
      }
      if (totalXof <= 0) {
        throw new AppError(400, 'Le montant doit être supérieur à 0 XOF pour facturer au folio.');
      }
      folioItemId = newId('hfi');
      await trx('hotel_folio_items').insert({
        id: folioItemId,
        restaurant_id: rid,
        stay_id: stayId,
        category: mapComplexCategoryToFolioCategory(input.category),
        description: `${input.title.trim()} (${input.category})`,
        quantity,
        unit_price_xof: unitPriceXof,
        total_xof: totalXof,
        linked_order_id: null,
        posted_by_user_id: auth.userId,
        created_at: now,
      });
      await recalcStayTotals(trx, rid, stayId);
      billedToFolio = 1;
    }

    await trx('hotel_complex_service_orders').insert({
      id,
      restaurant_id: rid,
      catalog_item_id: input.catalogItemId || null,
      category: input.category,
      room_id: roomId,
      stay_id: stayId,
      guest_name: guestName,
      title: input.title.trim(),
      notes: (input.notes || '').trim(),
      quantity,
      unit_price_xof: unitPriceXof,
      total_xof: totalXof,
      scheduled_at: input.scheduledAt || null,
      assigned_to: (input.assignedTo || '').trim(),
      status: 'PENDING',
      billed_to_folio: billedToFolio,
      folio_item_id: folioItemId,
      created_by_user_id: auth.userId,
      created_at: now,
      updated_at: now,
    });

    await createOpsNotification(trx, {
      restaurantId: rid,
      eventType: 'COMPLEX_SERVICE_NEW',
      severity: 'INFO',
      title: `Nouvelle prestation : ${input.title.trim()}`,
      message: `${guestName || 'Client'}${billedToFolio ? ' — facturée au folio' : ''} (${totalXof.toLocaleString('fr-FR')} XOF)`,
      targetDepartment: 'RECEPTION',
      entityType: 'COMPLEX_SERVICE_ORDER',
      entityId: id,
    });

    return (await trx('hotel_complex_service_orders as o')
      .leftJoin('hotel_rooms as r', 'r.id', 'o.room_id')
      .leftJoin('hotel_stays as s', 's.id', 'o.stay_id')
      .where({ 'o.id': id, 'o.restaurant_id': rid })
      .select('o.*', 'r.number as room_number', 's.reference as stay_reference')
      .first()) as Record<string, unknown>;
  });

  broadcastRestaurantEvent(rid, 'hotel:updated', { scope: 'complex_services', id });
  return mapComplexOrderRow(row);
}

export async function updateComplexServiceOrder(
  rid: string,
  auth: AuthContext,
  id: string,
  input: {
    status?: HotelComplexServiceOrderStatus;
    assignedTo?: string;
    notes?: string;
    scheduledAt?: string | null;
  },
): Promise<HotelComplexServiceOrder> {
  assertTenantId(rid);
  const now = new Date().toISOString();

  const row = await withTransaction(async (trx) => {
    const existing = await trx('hotel_complex_service_orders')
      .where({ id, restaurant_id: rid })
      .first();
    if (!existing) throw new AppError(404, 'Prestation introuvable.');

    const patch: Record<string, unknown> = { updated_at: now };
    if (input.status !== undefined) patch.status = input.status;
    if (input.assignedTo !== undefined) patch.assigned_to = input.assignedTo.trim();
    if (input.notes !== undefined) patch.notes = input.notes.trim();
    if (input.scheduledAt !== undefined) patch.scheduled_at = input.scheduledAt;

    await trx('hotel_complex_service_orders').where({ id, restaurant_id: rid }).update(patch);

    await recordAudit(trx, {
      actorUserId: auth.userId,
      actorEmail: auth.email,
      actorRole: auth.role,
      restaurantId: rid,
      action: 'HOTEL_COMPLEX_ORDER_UPDATED',
      targetType: 'HOTEL_COMPLEX_SERVICE_ORDER',
      targetId: id,
      details: `status=${input.status ?? String(existing.status)}`,
    });

    return (await trx('hotel_complex_service_orders as o')
      .leftJoin('hotel_rooms as r', 'r.id', 'o.room_id')
      .leftJoin('hotel_stays as s', 's.id', 'o.stay_id')
      .where({ 'o.id': id, 'o.restaurant_id': rid })
      .select('o.*', 'r.number as room_number', 's.reference as stay_reference')
      .first()) as Record<string, unknown>;
  });

  broadcastRestaurantEvent(rid, 'hotel:updated', { scope: 'complex_services', id });
  return mapComplexOrderRow(row);
}

export async function billComplexOrderToFolio(
  rid: string,
  auth: AuthContext,
  orderId: string,
  stayIdOverride?: string,
): Promise<HotelComplexServiceOrder> {
  assertTenantId(rid);
  const now = new Date().toISOString();

  const row = await withTransaction(async (trx) => {
    const order = (await trx('hotel_complex_service_orders')
      .where({ id: orderId, restaurant_id: rid })
      .first()) as Record<string, unknown> | undefined;
    if (!order) throw new AppError(404, 'Prestation introuvable.');
    if (toBool(order.billed_to_folio)) {
      throw new AppError(409, 'Cette prestation a déjà été facturée sur un folio client.');
    }

    const stayId = stayIdOverride || (order.stay_id ? String(order.stay_id) : '');
    if (!stayId) {
      throw new AppError(400, 'Veuillez associer un séjour client avant de facturer au folio.');
    }

    const stay = (await trx('hotel_stays')
      .where({ id: stayId, restaurant_id: rid })
      .first()) as Record<string, unknown> | undefined;
    if (!stay) throw new AppError(404, 'Séjour client introuvable.');
    if (String(stay.status) === 'CANCELLED' || String(stay.status) === 'NO_SHOW') {
      throw new AppError(409, 'Impossible de facturer sur un séjour annulé ou no-show.');
    }

    const totalXof = Math.round(Number(order.total_xof || 0));
    if (totalXof <= 0) {
      throw new AppError(400, 'Le montant de la prestation doit être positif.');
    }

    const folioItemId = newId('hfi');
    await trx('hotel_folio_items').insert({
      id: folioItemId,
      restaurant_id: rid,
      stay_id: stayId,
      category: mapComplexCategoryToFolioCategory(
        String(order.category || 'OTHER') as HotelComplexServiceCategory,
      ),
      description: `${String(order.title)} (${String(order.category)})`,
      quantity: Math.max(1, Math.round(Number(order.quantity || 1))),
      unit_price_xof: Math.round(Number(order.unit_price_xof || 0)),
      total_xof: totalXof,
      linked_order_id: null,
      posted_by_user_id: auth.userId,
      created_at: now,
    });

    await recalcStayTotals(trx, rid, stayId);

    await trx('hotel_complex_service_orders')
      .where({ id: orderId, restaurant_id: rid })
      .update({
        stay_id: stayId,
        billed_to_folio: 1,
        folio_item_id: folioItemId,
        updated_at: now,
      });

    await recordAudit(trx, {
      actorUserId: auth.userId,
      actorEmail: auth.email,
      actorRole: auth.role,
      restaurantId: rid,
      action: 'HOTEL_COMPLEX_ORDER_BILLED_FOLIO',
      targetType: 'HOTEL_COMPLEX_SERVICE_ORDER',
      targetId: orderId,
      details: `${String(order.title)} (${totalXof} XOF) → séjour ${String(stay.reference)}`,
    });

    return (await trx('hotel_complex_service_orders as o')
      .leftJoin('hotel_rooms as r', 'r.id', 'o.room_id')
      .leftJoin('hotel_stays as s', 's.id', 'o.stay_id')
      .where({ 'o.id': orderId, 'o.restaurant_id': rid })
      .select('o.*', 'r.number as room_number', 's.reference as stay_reference')
      .first()) as Record<string, unknown>;
  });

  broadcastRestaurantEvent(rid, 'hotel:updated', { scope: 'complex_services', id: orderId });
  return mapComplexOrderRow(row);
}

// =========================================================================
// 5. NOTIFICATIONS OPÉRATIONS DU PERSONNEL
// =========================================================================

export async function listOpsNotifications(
  rid: string,
  auth: AuthContext,
  options: { unreadOnly?: boolean; department?: HotelOpsNotificationTargetDept; limit?: number } = {},
): Promise<HotelOpsNotification[]> {
  assertTenantId(rid);
  return withTransaction(async (trx) => {
    const emp = await resolveActorEmployee(trx, rid, auth);
    const manager = isManagerActor(auth);

    let q = trx('hotel_ops_notifications')
      .where('restaurant_id', rid)
      .orderBy('created_at', 'desc')
      .limit(Math.min(100, Math.max(1, options.limit || 40)));

    if (options.unreadOnly) q = q.andWhere('is_read', 0);
    if (options.department && options.department !== 'ALL') {
      q = q.andWhere('target_department', options.department);
    }

    if (!manager) {
      q = q.andWhere((qb) => {
        qb.where('target_user_id', auth.userId).orWhere('target_department', 'ALL');
        if (emp) {
          qb.orWhere('target_employee_id', emp.id).orWhere('target_department', emp.department);
        }
      });
    }

    const rows = (await q) as Record<string, unknown>[];
    return rows.map(mapNotificationRow);
  });
}

export async function markOpsNotificationRead(
  rid: string,
  auth: AuthContext,
  id: string,
): Promise<void> {
  assertTenantId(rid);
  const now = new Date().toISOString();
  await withTransaction(async (trx) => {
    const existing = await trx('hotel_ops_notifications')
      .where({ id, restaurant_id: rid })
      .first();
    if (!existing) throw new AppError(404, 'Notification introuvable.');
    await trx('hotel_ops_notifications')
      .where({ id, restaurant_id: rid })
      .update({ is_read: 1, read_at: now });
    await recordAudit(trx, {
      actorUserId: auth.userId,
      actorEmail: auth.email,
      actorRole: auth.role,
      restaurantId: rid,
      action: 'HOTEL_OPS_NOTIFICATION_READ',
      targetType: 'HOTEL_OPS_NOTIFICATION',
      targetId: id,
      details: 'Notification marquée comme lue',
    });
  });
}

export async function markAllOpsNotificationsRead(
  rid: string,
  auth: AuthContext,
): Promise<number> {
  assertTenantId(rid);
  const now = new Date().toISOString();
  return withTransaction(async (trx) => {
    const emp = await resolveActorEmployee(trx, rid, auth);
    const manager = isManagerActor(auth);
    let q = trx('hotel_ops_notifications').where({ restaurant_id: rid, is_read: 0 });
    if (!manager) {
      q = q.andWhere((qb) => {
        qb.where('target_user_id', auth.userId).orWhere('target_department', 'ALL');
        if (emp) {
          qb.orWhere('target_employee_id', emp.id).orWhere('target_department', emp.department);
        }
      });
    }
    const updated = await q.update({ is_read: 1, read_at: now });
    return Number(updated || 0);
  });
}
