import crypto from 'node:crypto';
import type { Knex } from 'knex';
import { type AuthContext, recordAudit } from '../../../auth.ts';
import { withTransaction } from '../../../knex.ts';
import { broadcastRestaurantEvent } from '../../../ws.ts';
import { AppError } from '../../errors.ts';
import { assertTenantId } from '../shared.ts';
import { assertQuotaAvailableInTrx } from '../../saasBillingService.ts';
import {
  assertNoRoomOverlapOrBlock,
  assertStayEditable,
  assertStayTransition,
  assertValidStayDates,
  lockStayForUpdate,
  mapBookingDbError,
} from '../hotelStayStateMachine.ts';
import {
  buildPricingColumnValues,
  computeStayPriceQuoteInTrx,
  syncStayPricingFolioLines,
} from '../hotelPricingService.ts';
import {
  assertCompanyCreditLimitInTrx,
  assertGuestNotBlacklistedInTrx,
  awardStayLoyaltyPointsInTrx,
  encryptSensitiveField,
  maskIdNumber,
  triggerAutomaticNotification,
} from '../hotelCrmService.ts';
import {
  newId,
  resolveOrCreateGuestForStayInTrx,
  todayIsoDate,
} from '../hotelSharedUtils.ts';
import {
  type HotelDashboardSummary,
  type HotelFolioCategory,
  type HotelFolioItem,
  type HotelPayment,
  type HotelPaymentMethod,
  type HotelRoom,
  type HotelRoomBlock,
  type HotelRoomStatus,
  type HotelRoomType,
  type HotelStay,
  type HotelStayHistoryEntry,
  type HotelStayStatus,
} from '../../../../shared/hotel.ts';

import { mapRoomRow, mapRoomTypeRow } from './stayCore.ts';

export async function listRoomTypes(rid: string): Promise<HotelRoomType[]> {
  assertTenantId(rid);
  return withTransaction(async (trx) => {
    const rows = (await trx('hotel_room_types')
      .where({ restaurant_id: rid })
      .orderBy('name', 'asc')) as Array<Record<string, unknown>>;

    const roomStats = (await trx('hotel_rooms')
      .where({ restaurant_id: rid, active: 1 })
      .select('room_type_id', 'status')) as Array<{
      room_type_id: string;
      status: string;
    }>;

    const counts = new Map<string, { total: number; available: number }>();
    for (const r of roomStats) {
      const entry = counts.get(r.room_type_id) || { total: 0, available: 0 };
      entry.total += 1;
      if (r.status === 'AVAILABLE') entry.available += 1;
      counts.set(r.room_type_id, entry);
    }

    return rows.map((row) => {
      const mapped = mapRoomTypeRow(row);
      const stat = counts.get(mapped.id) || { total: 0, available: 0 };
      mapped.roomsCount = stat.total;
      mapped.availableRoomsCount = stat.available;
      return mapped;
    });
  });
}

export async function createRoomType(
  rid: string,
  auth: AuthContext,
  input: {
    name: string;
    code?: string;
    description?: string;
    baseRateXof: number;
    capacityAdults?: number;
    capacityChildren?: number;
    amenities?: string[];
    active?: boolean;
  },
): Promise<HotelRoomType> {
  assertTenantId(rid);
  const now = new Date().toISOString();
  const id = newId('hrt');
  const row = await withTransaction(async (trx) => {
    const record = {
      id,
      restaurant_id: rid,
      name: input.name.trim(),
      code: (input.code || input.name.slice(0, 6)).trim().toUpperCase(),
      description: (input.description || '').trim(),
      base_rate_xof: Math.round(input.baseRateXof),
      capacity_adults: input.capacityAdults ?? 2,
      capacity_children: input.capacityChildren ?? 0,
      amenities_json: JSON.stringify(input.amenities || []),
      active: input.active === false ? 0 : 1,
      created_at: now,
      updated_at: now,
    };
    await trx('hotel_room_types').insert(record);
    await recordAudit(trx, {
      actorUserId: auth.userId,
      actorEmail: auth.email,
      actorRole: auth.role,
      restaurantId: rid,
      action: 'HOTEL_ROOM_TYPE_CREATED',
      targetType: 'HOTEL_ROOM_TYPE',
      targetId: id,
      details: `${record.name} (${record.base_rate_xof} XOF)`,
    });
    return record;
  });
  broadcastRestaurantEvent(rid, 'hotel:updated', { scope: 'room_types', id });
  return mapRoomTypeRow(row);
}

export async function updateRoomType(
  rid: string,
  auth: AuthContext,
  id: string,
  input: {
    name?: string;
    code?: string;
    description?: string;
    baseRateXof?: number;
    capacityAdults?: number;
    capacityChildren?: number;
    amenities?: string[];
    active?: boolean;
  },
): Promise<HotelRoomType> {
  assertTenantId(rid);
  const updated = await withTransaction(async (trx) => {
    const existing = (await trx('hotel_room_types')
      .where({ id, restaurant_id: rid })
      .first()) as Record<string, unknown> | undefined;
    if (!existing) {
      throw new AppError(404, 'Type de chambre introuvable.');
    }

    const patch: Record<string, unknown> = { updated_at: new Date().toISOString() };
    if (input.name !== undefined) patch.name = input.name.trim();
    if (input.code !== undefined) patch.code = input.code.trim().toUpperCase();
    if (input.description !== undefined) patch.description = input.description.trim();
    if (input.baseRateXof !== undefined) patch.base_rate_xof = Math.round(input.baseRateXof);
    if (input.capacityAdults !== undefined) patch.capacity_adults = input.capacityAdults;
    if (input.capacityChildren !== undefined) patch.capacity_children = input.capacityChildren;
    if (input.amenities !== undefined) patch.amenities_json = JSON.stringify(input.amenities);
    if (input.active !== undefined) patch.active = input.active ? 1 : 0;

    await trx('hotel_room_types').where({ id, restaurant_id: rid }).update(patch);
    await recordAudit(trx, {
      actorUserId: auth.userId,
      actorEmail: auth.email,
      actorRole: auth.role,
      restaurantId: rid,
      action: 'HOTEL_ROOM_TYPE_UPDATED',
      targetType: 'HOTEL_ROOM_TYPE',
      targetId: id,
      details: String(patch.name || existing.name),
    });
    return (await trx('hotel_room_types')
      .where({ id, restaurant_id: rid })
      .first()) as Record<string, unknown>;
  });
  broadcastRestaurantEvent(rid, 'hotel:updated', { scope: 'room_types', id });
  return mapRoomTypeRow(updated);
}

export async function deleteRoomType(
  rid: string,
  auth: AuthContext,
  id: string,
): Promise<void> {
  assertTenantId(rid);
  await withTransaction(async (trx) => {
    const existing = await trx('hotel_room_types')
      .where({ id, restaurant_id: rid })
      .first();
    if (!existing) throw new AppError(404, 'Type de chambre introuvable.');

    const roomUsing = await trx('hotel_rooms')
      .where({ restaurant_id: rid, room_type_id: id })
      .first();
    if (roomUsing) {
      throw new AppError(
        409,
        'Impossible de supprimer ce type : des chambres y sont encore rattachées.',
      );
    }

    await trx('hotel_room_types').where({ id, restaurant_id: rid }).delete();
    await recordAudit(trx, {
      actorUserId: auth.userId,
      actorEmail: auth.email,
      actorRole: auth.role,
      restaurantId: rid,
      action: 'HOTEL_ROOM_TYPE_DELETED',
      targetType: 'HOTEL_ROOM_TYPE',
      targetId: id,
      details: String(existing.name),
    });
  });
  broadcastRestaurantEvent(rid, 'hotel:updated', { scope: 'room_types', id });
}

// =========================================================================
// CHAMBRES & HOUSEKEEPING
// =========================================================================

export async function listRooms(rid: string): Promise<HotelRoom[]> {
  assertTenantId(rid);
  return withTransaction(async (trx) => {
    const rows = (await trx('hotel_rooms as r')
      .leftJoin('hotel_room_types as rt', 'rt.id', 'r.room_type_id')
      .where('r.restaurant_id', rid)
      .select(
        'r.*',
        'rt.name as room_type_name',
        'rt.code as room_type_code',
        'rt.base_rate_xof',
      )
      .orderBy('r.floor', 'asc')
      .orderBy('r.number', 'asc')) as Array<Record<string, unknown>>;

    const activeStays = (await trx('hotel_stays')
      .where({ restaurant_id: rid, status: 'CHECKED_IN' })
      .select('id', 'room_id', 'guest_name', 'check_out_date')) as Array<{
      id: string;
      room_id: string;
      guest_name: string;
      check_out_date: string;
    }>;
    const stayByRoom = new Map(activeStays.map((s) => [s.room_id, s]));

    return rows.map((row) => {
      const mapped = mapRoomRow(row);
      const activeStay = stayByRoom.get(mapped.id);
      if (activeStay) {
        mapped.currentStayId = activeStay.id;
        mapped.currentGuestName = activeStay.guest_name;
        mapped.currentCheckOutDate = activeStay.check_out_date;
      }
      return mapped;
    });
  });
}

export async function createRoom(
  rid: string,
  auth: AuthContext,
  input: {
    roomTypeId: string;
    number: string;
    floor?: string;
    status?: HotelRoomStatus;
    housekeepingNote?: string;
    active?: boolean;
  },
): Promise<HotelRoom> {
  assertTenantId(rid);
  const now = new Date().toISOString();
  const id = newId('hrm');
  const created = await withTransaction(async (trx) => {
    const roomType = await trx('hotel_room_types')
      .where({ id: input.roomTypeId, restaurant_id: rid })
      .first();
    if (!roomType) {
      throw new AppError(404, 'Type de chambre introuvable.');
    }

    const dup = await trx('hotel_rooms')
      .where({ restaurant_id: rid, number: input.number.trim() })
      .first();
    if (dup) {
      throw new AppError(409, `Le numéro de chambre "${input.number.trim()}" existe déjà.`);
    }

    await assertQuotaAvailableInTrx(trx, rid, 'rooms', 1);

    await trx('hotel_rooms').insert({
      id,
      restaurant_id: rid,
      room_type_id: input.roomTypeId,
      number: input.number.trim(),
      floor: (input.floor || 'RDC').trim(),
      status: input.status || 'AVAILABLE',
      housekeeping_note: (input.housekeepingNote || '').trim(),
      last_cleaned_at: input.status === 'AVAILABLE' ? now : null,
      active: input.active === false ? 0 : 1,
      created_at: now,
      updated_at: now,
    });

    await recordAudit(trx, {
      actorUserId: auth.userId,
      actorEmail: auth.email,
      actorRole: auth.role,
      restaurantId: rid,
      action: 'HOTEL_ROOM_CREATED',
      targetType: 'HOTEL_ROOM',
      targetId: id,
      details: `Chambre ${input.number.trim()} (${String(roomType.name)})`,
    });

    return (await trx('hotel_rooms as r')
      .leftJoin('hotel_room_types as rt', 'rt.id', 'r.room_type_id')
      .where('r.id', id)
      .andWhere('r.restaurant_id', rid)
      .select(
        'r.*',
        'rt.name as room_type_name',
        'rt.code as room_type_code',
        'rt.base_rate_xof',
      )
      .first()) as Record<string, unknown>;
  });

  broadcastRestaurantEvent(rid, 'hotel:updated', { scope: 'rooms', id });
  return mapRoomRow(created);
}

export async function updateRoom(
  rid: string,
  auth: AuthContext,
  id: string,
  input: {
    roomTypeId?: string;
    number?: string;
    floor?: string;
    status?: HotelRoomStatus;
    housekeepingNote?: string;
    active?: boolean;
  },
): Promise<HotelRoom> {
  assertTenantId(rid);
  const updated = await withTransaction(async (trx) => {
    const existing = (await trx('hotel_rooms')
      .where({ id, restaurant_id: rid })
      .first()) as Record<string, unknown> | undefined;
    if (!existing) throw new AppError(404, 'Chambre introuvable.');

    const patch: Record<string, unknown> = { updated_at: new Date().toISOString() };
    if (input.roomTypeId !== undefined) {
      const rt = await trx('hotel_room_types')
        .where({ id: input.roomTypeId, restaurant_id: rid })
        .first();
      if (!rt) throw new AppError(404, 'Type de chambre introuvable.');
      patch.room_type_id = input.roomTypeId;
    }
    if (input.number !== undefined) {
      const cleanNumber = input.number.trim();
      const dup = await trx('hotel_rooms')
        .where({ restaurant_id: rid, number: cleanNumber })
        .andWhereNot('id', id)
        .first();
      if (dup) throw new AppError(409, `Le numéro de chambre "${cleanNumber}" existe déjà.`);
      patch.number = cleanNumber;
    }
    if (input.floor !== undefined) patch.floor = input.floor.trim();
    if (input.housekeepingNote !== undefined) {
      patch.housekeeping_note = input.housekeepingNote.trim();
    }
    if (input.status !== undefined) {
      patch.status = input.status;
      if (input.status === 'AVAILABLE') {
        patch.last_cleaned_at = new Date().toISOString();
      }
    }
    if (input.active !== undefined) patch.active = input.active ? 1 : 0;

    await trx('hotel_rooms').where({ id, restaurant_id: rid }).update(patch);
    await recordAudit(trx, {
      actorUserId: auth.userId,
      actorEmail: auth.email,
      actorRole: auth.role,
      restaurantId: rid,
      action: 'HOTEL_ROOM_UPDATED',
      targetType: 'HOTEL_ROOM',
      targetId: id,
      details: `Chambre ${String(patch.number || existing.number)}`,
    });

    return (await trx('hotel_rooms as r')
      .leftJoin('hotel_room_types as rt', 'rt.id', 'r.room_type_id')
      .where('r.id', id)
      .andWhere('r.restaurant_id', rid)
      .select(
        'r.*',
        'rt.name as room_type_name',
        'rt.code as room_type_code',
        'rt.base_rate_xof',
      )
      .first()) as Record<string, unknown>;
  });

  broadcastRestaurantEvent(rid, 'hotel:updated', { scope: 'rooms', id });
  return mapRoomRow(updated);
}

export async function updateHousekeepingStatus(
  rid: string,
  auth: AuthContext,
  id: string,
  input: {
    status: 'AVAILABLE' | 'DIRTY' | 'CLEANING' | 'INSPECTION' | 'MAINTENANCE';
    housekeepingNote?: string;
  },
): Promise<HotelRoom> {
  assertTenantId(rid);
  const now = new Date().toISOString();
  const updated = await withTransaction(async (trx) => {
    const existing = (await trx('hotel_rooms')
      .where({ id, restaurant_id: rid })
      .first()) as Record<string, unknown> | undefined;
    if (!existing) throw new AppError(404, 'Chambre introuvable.');

    const activeStay = await trx('hotel_stays')
      .where({ restaurant_id: rid, room_id: id, status: 'CHECKED_IN' })
      .first();
    if (
      activeStay &&
      (input.status === 'AVAILABLE' ||
        input.status === 'INSPECTION' ||
        input.status === 'MAINTENANCE')
    ) {
      throw new AppError(
        409,
        `Chambre occupée par ${String(activeStay.guest_name)} : effectuez d’abord le check-out.`,
      );
    }

    const patch: Record<string, unknown> = {
      status: input.status,
      updated_at: now,
    };
    if (input.housekeepingNote !== undefined) {
      patch.housekeeping_note = input.housekeepingNote.trim();
    }
    if (input.status === 'AVAILABLE') {
      patch.last_cleaned_at = now;
    }

    await trx('hotel_rooms').where({ id, restaurant_id: rid }).update(patch);

    if (await trx.schema.hasTable('hotel_housekeeping_logs')) {
      await trx('hotel_housekeeping_logs').insert({
        id: newId('hkl'),
        restaurant_id: rid,
        room_id: id,
        task_id: null,
        action: 'STATUS_CHANGED',
        from_status: String(existing.status || ''),
        to_status: input.status,
        duration_minutes: null,
        quality_passed: null,
        notes: (input.housekeepingNote || '').trim(),
        actor_user_id: auth.userId,
        actor_name: auth.fullName || auth.email || '',
        actor_role: auth.role,
        created_at: now,
      });
    }

    await recordAudit(trx, {
      actorUserId: auth.userId,
      actorEmail: auth.email,
      actorRole: auth.role,
      restaurantId: rid,
      action: 'HOTEL_HOUSEKEEPING_UPDATED',
      targetType: 'HOTEL_ROOM',
      targetId: id,
      details: `Chambre ${String(existing.number)} → ${input.status}`,
    });

    return (await trx('hotel_rooms as r')
      .leftJoin('hotel_room_types as rt', 'rt.id', 'r.room_type_id')
      .where('r.id', id)
      .andWhere('r.restaurant_id', rid)
      .select(
        'r.*',
        'rt.name as room_type_name',
        'rt.code as room_type_code',
        'rt.base_rate_xof',
      )
      .first()) as Record<string, unknown>;
  });

  broadcastRestaurantEvent(rid, 'hotel:updated', { scope: 'housekeeping', id });
  return mapRoomRow(updated);
}

export async function deleteRoom(
  rid: string,
  auth: AuthContext,
  id: string,
): Promise<void> {
  assertTenantId(rid);
  await withTransaction(async (trx) => {
    const existing = await trx('hotel_rooms')
      .where({ id, restaurant_id: rid })
      .first();
    if (!existing) throw new AppError(404, 'Chambre introuvable.');

    const stayUsing = await trx('hotel_stays')
      .where({ restaurant_id: rid, room_id: id })
      .first();
    if (stayUsing) {
      throw new AppError(
        409,
        'Impossible de supprimer cette chambre : un historique de séjours y est rattaché. Désactivez-la plutôt.',
      );
    }

    await trx('hotel_rooms').where({ id, restaurant_id: rid }).delete();
    await recordAudit(trx, {
      actorUserId: auth.userId,
      actorEmail: auth.email,
      actorRole: auth.role,
      restaurantId: rid,
      action: 'HOTEL_ROOM_DELETED',
      targetType: 'HOTEL_ROOM',
      targetId: id,
      details: `Chambre ${String(existing.number)}`,
    });
  });
  broadcastRestaurantEvent(rid, 'hotel:updated', { scope: 'rooms', id });
}

// =========================================================================
// DISPONIBILITÉ
// =========================================================================

export async function checkAvailability(
  rid: string,
  params: { checkIn: string; checkOut: string; roomTypeId?: string },
): Promise<HotelRoom[]> {
  assertTenantId(rid);
  assertValidStayDates(params.checkIn, params.checkOut);
  return withTransaction(async (trx) => {
    let roomsQuery = trx('hotel_rooms as r')
      .leftJoin('hotel_room_types as rt', 'rt.id', 'r.room_type_id')
      .where({ 'r.restaurant_id': rid, 'r.active': 1 })
      .whereNotIn('r.status', ['MAINTENANCE', 'DIRTY', 'CLEANING', 'INSPECTION'])
      .select(
        'r.*',
        'rt.name as room_type_name',
        'rt.code as room_type_code',
        'rt.base_rate_xof',
      )
      .orderBy('r.floor', 'asc')
      .orderBy('r.number', 'asc');

    if (params.roomTypeId) {
      roomsQuery = roomsQuery.andWhere('r.room_type_id', params.roomTypeId);
    }

    const rooms = (await roomsQuery) as Array<Record<string, unknown>>;
    const conflicts = (await trx('hotel_stays')
      .where({ restaurant_id: rid })
      .whereIn('status', ['RESERVED', 'CHECKED_IN'])
      .andWhere('check_in_date', '<', params.checkOut)
      .andWhere('check_out_date', '>', params.checkIn)
      .select('room_id')) as Array<{ room_id: string }>;

    const busyIds = new Set(conflicts.map((c) => c.room_id));

    if (await trx.schema.hasTable('hotel_room_blocks')) {
      const blocks = (await trx('hotel_room_blocks')
        .where({ restaurant_id: rid, status: 'ACTIVE' })
        .andWhere('start_date', '<', params.checkOut)
        .andWhere('end_date', '>', params.checkIn)
        .select('room_id')) as Array<{ room_id: string }>;
      for (const b of blocks) busyIds.add(b.room_id);
    }

    return rooms
      .filter((r) => !busyIds.has(String(r.id)))
      .map(mapRoomRow);
  });
}

export async function checkAvailabilityConflict(
  rid: string,
  params: {
    roomId: string;
    checkIn: string;
    checkOut: string;
    excludeStayId?: string;
  },
): Promise<{ available: boolean; conflictMessage: string | null }> {
  assertTenantId(rid);
  assertValidStayDates(params.checkIn, params.checkOut);
  return withTransaction(async (trx) => {
    const room = (await trx('hotel_rooms')
      .where({ id: params.roomId, restaurant_id: rid })
      .first()) as Record<string, unknown> | undefined;
    if (!room) {
      return { available: false, conflictMessage: 'Chambre introuvable.' };
    }
    if (Number(room.active ?? 1) !== 1) {
      return { available: false, conflictMessage: 'Chambre désactivée / non commercialisable.' };
    }
    if (String(room.status) === 'MAINTENANCE') {
      return { available: false, conflictMessage: 'Chambre actuellement en maintenance.' };
    }
    try {
      await assertNoRoomOverlapOrBlock(trx, rid, {
        roomId: params.roomId,
        checkInDate: params.checkIn,
        checkOutDate: params.checkOut,
        excludeStayId: params.excludeStayId,
      });
      return { available: true, conflictMessage: null };
    } catch (err) {
      return {
        available: false,
        conflictMessage:
          err instanceof Error ? err.message : 'Chambre indisponible sur cette période.',
      };
    }
  });
}

export async function listRoomBlocks(
  rid: string,
  params: { roomId?: string; status?: 'ACTIVE' | 'RELEASED' } = {},
): Promise<HotelRoomBlock[]> {
  assertTenantId(rid);
  return withTransaction(async (trx) => {
    if (!(await trx.schema.hasTable('hotel_room_blocks'))) return [];
    let q = trx('hotel_room_blocks as b')
      .leftJoin('hotel_rooms as r', 'r.id', 'b.room_id')
      .where('b.restaurant_id', rid)
      .select('b.*', 'r.number as room_number')
      .orderBy('b.start_date', 'desc');
    if (params.roomId) q = q.andWhere('b.room_id', params.roomId);
    if (params.status) q = q.andWhere('b.status', params.status);
    const rows = (await q) as Array<Record<string, unknown>>;
    return rows.map((row) => ({
      id: String(row.id),
      restaurantId: String(row.restaurant_id),
      roomId: String(row.room_id),
      roomNumber: row.room_number ? String(row.room_number) : undefined,
      startDate: String(row.start_date),
      endDate: String(row.end_date),
      reason: String(row.reason || ''),
      status: String(row.status || 'ACTIVE') as 'ACTIVE' | 'RELEASED',
      createdByUserId: row.created_by_user_id ? String(row.created_by_user_id) : null,
      createdAt: String(row.created_at || ''),
      updatedAt: String(row.updated_at || ''),
    }));
  });
}

export async function createRoomBlock(
  rid: string,
  auth: AuthContext,
  input: { roomId: string; startDate: string; endDate: string; reason: string },
): Promise<HotelRoomBlock> {
  assertTenantId(rid);
  assertValidStayDates(input.startDate, input.endDate);
  const id = newId('hrb');
  const now = new Date().toISOString();

  await withTransaction(async (trx) => {
    const room = await trx('hotel_rooms')
      .where({ id: input.roomId, restaurant_id: rid })
      .first();
    if (!room) throw new AppError(404, 'Chambre introuvable.');

    await assertNoRoomOverlapOrBlock(trx, rid, {
      roomId: input.roomId,
      checkInDate: input.startDate,
      checkOutDate: input.endDate,
    });

    await trx('hotel_room_blocks').insert({
      id,
      restaurant_id: rid,
      room_id: input.roomId,
      start_date: input.startDate,
      end_date: input.endDate,
      reason: input.reason.trim().slice(0, 240),
      status: 'ACTIVE',
      created_by_user_id: auth.userId,
      created_at: now,
      updated_at: now,
    });

    await recordAudit(trx, {
      actorUserId: auth.userId,
      actorEmail: auth.email,
      actorRole: auth.role,
      restaurantId: rid,
      action: 'HOTEL_ROOM_BLOCK_CREATED',
      targetType: 'HOTEL_ROOM',
      targetId: input.roomId,
      details: `${input.startDate} → ${input.endDate} · ${input.reason.trim()}`,
    });
  });

  broadcastRestaurantEvent(rid, 'hotel:updated', { scope: 'rooms', id: input.roomId });
  return {
    id,
    restaurantId: rid,
    roomId: input.roomId,
    startDate: input.startDate,
    endDate: input.endDate,
    reason: input.reason.trim(),
    status: 'ACTIVE',
    createdByUserId: auth.userId,
    createdAt: now,
    updatedAt: now,
  };
}

export async function releaseRoomBlock(
  rid: string,
  auth: AuthContext,
  blockId: string,
): Promise<void> {
  assertTenantId(rid);
  const now = new Date().toISOString();
  await withTransaction(async (trx) => {
    const existing = await trx('hotel_room_blocks')
      .where({ id: blockId, restaurant_id: rid })
      .first();
    if (!existing) throw new AppError(404, 'Blocage introuvable.');
    await trx('hotel_room_blocks')
      .where({ id: blockId, restaurant_id: rid })
      .update({ status: 'RELEASED', updated_at: now });
    await recordAudit(trx, {
      actorUserId: auth.userId,
      actorEmail: auth.email,
      actorRole: auth.role,
      restaurantId: rid,
      action: 'HOTEL_ROOM_BLOCK_RELEASED',
      targetType: 'HOTEL_ROOM',
      targetId: String(existing.room_id),
      details: `Blocage ${blockId} levé`,
    });
  });
  broadcastRestaurantEvent(rid, 'hotel:updated', { scope: 'rooms', id: blockId });
}

// =========================================================================
// SÉJOURS, CHECK-IN, CHECK-OUT, FOLIO & PAIEMENTS
// =========================================================================
