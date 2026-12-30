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

export function isManagerActor(auth: AuthContext): boolean {
  return (
    auth.role === 'SUPER_ADMIN' ||
    auth.role === 'OWNER' ||
    auth.role === 'MANAGER' ||
    hasPermission(auth.permissions, 'hotel:manage')
  );
}

export async function resolveActorEmployee(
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

export function mapTaskRow(row: Record<string, unknown>): HotelHousekeepingTask {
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

export function mapLogRow(row: Record<string, unknown>): HotelHousekeepingLog {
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

export function mapLostItemRow(row: Record<string, unknown>): HotelLostAndFoundItem {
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

export function mapCatalogRow(row: Record<string, unknown>): HotelComplexServiceCatalogItem {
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

export function mapComplexOrderRow(row: Record<string, unknown>): HotelComplexServiceOrder {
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

export function mapNotificationRow(row: Record<string, unknown>): HotelOpsNotification {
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

export function mapComplexCategoryToFolioCategory(cat: HotelComplexServiceCategory): HotelFolioCategory {
  if (cat === 'ROOM_SERVICE') return 'ROOM_SERVICE';
  if (cat === 'LAUNDRY') return 'LAUNDRY';
  return 'OTHER';
}

// =========================================================================
// 1. PERSONNEL ASSIGNABLE & RÉSUMÉ OPÉRATIONS
// =========================================================================

