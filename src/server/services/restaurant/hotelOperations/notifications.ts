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

