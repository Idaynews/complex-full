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

