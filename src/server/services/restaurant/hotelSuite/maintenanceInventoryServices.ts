import crypto from 'node:crypto';
import dns from 'node:dns/promises';
import net from 'node:net';
import type { Knex } from 'knex';
import { type AuthContext, recordAudit } from '../../../auth.ts';
import { runWithBypassRls, withTransaction } from '../../../knex.ts';
import { broadcastRestaurantEvent } from '../../../ws.ts';
import { AppError } from '../../errors.ts';
import {
  extractEmbeddedIpv4,
  isDisallowedInternalHost,
  isPrivateOrReservedIpv4,
  normalizeNetworkHost,
} from '../../printerRelay.ts';
import { assertTenantId, escapeCsvCell } from '../shared.ts';
import {
  newId,
  resolveOrCreateGuestForStayInTrx,
  toBool,
} from '../hotelSharedUtils.ts';
import { addFolioItem, getStayDetail, listStays, recalcStayTotals } from '../hotelService.ts';
import { getHotelSettings } from '../hotelSettingsService.ts';
import {
  assertNoRoomOverlapOrBlock,
  assertValidStayDates,
  mapBookingDbError,
} from '../hotelStayStateMachine.ts';
import {
  buildPricingColumnValues,
  calculateServerPriceQuote,
  CITY_TAX_LINE_PREFIX,
  computeStayPriceQuoteInTrx,
  roundXof,
  syncStayPricingFolioLines,
} from '../hotelPricingService.ts';
import {
  encryptSensitiveField,
  logSensitiveGuestAccess,
  mapCompanyExtendedRow,
  mapGuestSafeRow,
  maskIdNumber,
  normalizeNegotiatedRates,
} from '../hotelCrmService.ts';
import { hasPermission } from '../../../rbac.ts';
import { restaurantRepository } from '../../../repositories/restaurantRepository.ts';
import {
  computeHotelNights,
  HOTEL_SERVICE_REQUEST_TYPE_LABELS,
  type HotelCompany,
  type HotelGuest,
  type HotelIcalFeed,
  type HotelIcalProvider,
  type HotelIdType,
  type HotelInventoryCategory,
  type HotelInventoryItem,
  type HotelInventoryMovement,
  type HotelInventoryMovementType,
  type HotelMaintenanceCategory,
  type HotelMaintenancePriority,
  type HotelMaintenanceStatus,
  type HotelMaintenanceTicket,
  type HotelMessageChannel,
  type HotelMessageEventType,
  type HotelMessageLog,
  type HotelNightAudit,
  type HotelPriceQuote,
  type HotelRateModifierType,
  type HotelRateRule,
  type HotelRateRuleType,
  type HotelServiceRequest,
  type HotelServiceRequestStatus,
  type HotelServiceRequestType,
  type HotelStay,
} from '../../../../shared/hotel.ts';

import { mapMaintenanceRow, safeParseJsonArray } from './crmAndPricing.ts';

export async function listMaintenanceTickets(
  rid: string,
  status?: HotelMaintenanceStatus,
): Promise<HotelMaintenanceTicket[]> {
  assertTenantId(rid);
  return withTransaction(async (trx) => {
    let query = trx('hotel_maintenance_tickets as mt')
      .leftJoin('hotel_rooms as r', 'r.id', 'mt.room_id')
      .where({ 'mt.restaurant_id': rid })
      .select('mt.*', 'r.number as room_number')
      .orderBy('mt.created_at', 'desc');
    if (status) query = query.andWhere('mt.status', status);
    const rows = (await query) as Record<string, unknown>[];
    return rows.map(mapMaintenanceRow);
  });
}

export async function getRoomMaintenanceHistory(
  rid: string,
  roomId: string,
): Promise<HotelMaintenanceTicket[]> {
  assertTenantId(rid);
  return withTransaction(async (trx) => {
    const room = await trx('hotel_rooms').where({ id: roomId, restaurant_id: rid }).first();
    if (!room) throw new AppError(404, 'Chambre introuvable.');
    const rows = (await trx('hotel_maintenance_tickets as mt')
      .leftJoin('hotel_rooms as r', 'r.id', 'mt.room_id')
      .where({ 'mt.restaurant_id': rid, 'mt.room_id': roomId })
      .select('mt.*', 'r.number as room_number')
      .orderBy('mt.created_at', 'desc')) as Record<string, unknown>[];
    return rows.map(mapMaintenanceRow);
  });
}

function computePartsCost(
  parts: Array<{ name: string; quantity: number; unitCostXof: number }>,
): number {
  return parts.reduce(
    (sum, p) => sum + Math.max(0, Math.round(Number(p.quantity || 0) * Number(p.unitCostXof || 0))),
    0,
  );
}

export async function createMaintenanceTicket(
  rid: string,
  auth: AuthContext,
  input: {
    roomId: string;
    title: string;
    description?: string;
    category?: HotelMaintenanceCategory;
    priority?: HotelMaintenancePriority;
    assignedTo?: string;
    assignedEmployeeId?: string | null;
    photoUrl?: string;
    attachments?: Array<{ name: string; url: string; mimeType?: string }>;
    slaDueAt?: string | null;
    laborCostXof?: number;
    partsUsed?: Array<{ name: string; quantity: number; unitCostXof: number; inventoryItemId?: string | null }>;
    blockRoom?: boolean;
  },
): Promise<HotelMaintenanceTicket> {
  assertTenantId(rid);
  const id = newId('hmt');
  const now = new Date().toISOString();

  const row = await withTransaction(async (trx) => {
    const room = await trx('hotel_rooms').where({ id: input.roomId, restaurant_id: rid }).first();
    if (!room) throw new AppError(404, 'Chambre introuvable.');

    let assignedTo = (input.assignedTo || '').trim();
    let assignedUserId: string | null = null;
    if (input.assignedEmployeeId && (await trx.schema.hasTable('hotel_employees'))) {
      const emp = (await trx('hotel_employees')
        .where({ id: input.assignedEmployeeId, restaurant_id: rid })
        .first()) as Record<string, unknown> | undefined;
      if (!emp) throw new AppError(404, 'Technicien introuvable.');
      assignedTo = String(emp.full_name || assignedTo);
      assignedUserId = emp.linked_user_id ? String(emp.linked_user_id) : null;
    }

    const partsUsed = Array.isArray(input.partsUsed) ? input.partsUsed : [];
    const laborCostXof = Math.max(0, Math.round(Number(input.laborCostXof || 0)));
    const partsCostXof = computePartsCost(partsUsed);
    const totalCostXof = laborCostXof + partsCostXof;
    const attachments = Array.isArray(input.attachments)
      ? input.attachments.map((a) => ({ ...a, uploadedAt: now }))
      : [];
    const photoUrl = (input.photoUrl || attachments[0]?.url || '').trim();

    await trx('hotel_maintenance_tickets').insert({
      id,
      restaurant_id: rid,
      room_id: input.roomId,
      title: input.title.trim(),
      description: (input.description || '').trim(),
      category: input.category || 'OTHER',
      priority: input.priority || 'MEDIUM',
      status: 'OPEN',
      assigned_to: assignedTo,
      assigned_employee_id: input.assignedEmployeeId || null,
      photo_url: photoUrl,
      attachments_json: JSON.stringify(attachments),
      block_room: input.blockRoom ? 1 : 0,
      sla_due_at: input.slaDueAt || null,
      started_at: null,
      labor_cost_xof: laborCostXof,
      parts_cost_xof: partsCostXof,
      total_cost_xof: totalCostXof,
      parts_used_json: JSON.stringify(partsUsed),
      resolution_notes: '',
      validated_by_user_id: null,
      validated_by_name: '',
      validated_at: null,
      return_to_service_status: null,
      reported_at: now,
      resolved_at: null,
      created_at: now,
      updated_at: now,
    });

    if (input.blockRoom) {
      const activeStay = await trx('hotel_stays')
        .where({ restaurant_id: rid, room_id: input.roomId, status: 'CHECKED_IN' })
        .first();
      if (!activeStay) {
        await trx('hotel_rooms')
          .where({ id: input.roomId, restaurant_id: rid })
          .update({
            status: 'MAINTENANCE',
            housekeeping_note: `Maintenance : ${input.title.trim()}`,
            updated_at: now,
          });
      }
    }

    if (await trx.schema.hasTable('hotel_ops_notifications')) {
      await trx('hotel_ops_notifications').insert({
        id: newId('hon'),
        restaurant_id: rid,
        event_type: 'MAINTENANCE_ASSIGNED',
        severity:
          input.priority === 'URGENT' || input.priority === 'HIGH' ? 'URGENT' : 'INFO',
        title: `Maintenance Ch. ${String(room.number)} : ${input.title.trim()}`,
        message: assignedTo ? `Attribué à ${assignedTo}` : 'À attribuer à un technicien',
        target_department: 'MAINTENANCE',
        target_employee_id: input.assignedEmployeeId || null,
        target_user_id: assignedUserId,
        entity_type: 'MAINTENANCE_TICKET',
        entity_id: id,
        is_read: 0,
        read_at: null,
        created_at: now,
      });
    }

    await recordAudit(trx, {
      actorUserId: auth.userId,
      actorEmail: auth.email,
      actorRole: auth.role,
      restaurantId: rid,
      action: 'HOTEL_MAINTENANCE_CREATED',
      targetType: 'HOTEL_MAINTENANCE',
      targetId: id,
      details: `${input.title} (blocage: ${Boolean(input.blockRoom)}, coût: ${totalCostXof} XOF)`,
    });

    return (await trx('hotel_maintenance_tickets as mt')
      .leftJoin('hotel_rooms as r', 'r.id', 'mt.room_id')
      .where({ 'mt.id': id, 'mt.restaurant_id': rid })
      .select('mt.*', 'r.number as room_number')
      .first()) as Record<string, unknown>;
  });

  broadcastRestaurantEvent(rid, 'hotel:updated', { scope: 'maintenance', id });
  return mapMaintenanceRow(row);
}

export async function updateMaintenanceTicket(
  rid: string,
  auth: AuthContext,
  id: string,
  input: {
    title?: string;
    description?: string;
    category?: HotelMaintenanceCategory;
    priority?: HotelMaintenancePriority;
    status?: HotelMaintenanceStatus;
    assignedTo?: string;
    assignedEmployeeId?: string | null;
    photoUrl?: string;
    attachments?: Array<{ name: string; url: string; mimeType?: string }>;
    slaDueAt?: string | null;
    laborCostXof?: number;
    partsUsed?: Array<{ name: string; quantity: number; unitCostXof: number; inventoryItemId?: string | null }>;
    resolutionNotes?: string;
    blockRoom?: boolean;
    releaseRoomStatus?: 'AVAILABLE' | 'DIRTY' | 'INSPECTION';
  },
): Promise<HotelMaintenanceTicket> {
  assertTenantId(rid);
  const now = new Date().toISOString();

  const row = await withTransaction(async (trx) => {
    const existing = (await trx('hotel_maintenance_tickets')
      .where({ id, restaurant_id: rid })
      .first()) as Record<string, unknown> | undefined;
    if (!existing) throw new AppError(404, 'Ticket de maintenance introuvable.');

    const patch: Record<string, unknown> = { updated_at: now };
    if (input.title !== undefined) patch.title = input.title.trim();
    if (input.description !== undefined) patch.description = input.description.trim();
    if (input.category !== undefined) patch.category = input.category;
    if (input.priority !== undefined) patch.priority = input.priority;
    if (input.slaDueAt !== undefined) patch.sla_due_at = input.slaDueAt;
    if (input.resolutionNotes !== undefined) patch.resolution_notes = input.resolutionNotes.trim();
    if (input.photoUrl !== undefined) patch.photo_url = input.photoUrl.trim();
    if (input.attachments !== undefined) {
      patch.attachments_json = JSON.stringify(
        input.attachments.map((a) => ({ ...a, uploadedAt: now })),
      );
    }

    if (input.assignedEmployeeId !== undefined) {
      if (input.assignedEmployeeId && (await trx.schema.hasTable('hotel_employees'))) {
        const emp = (await trx('hotel_employees')
          .where({ id: input.assignedEmployeeId, restaurant_id: rid })
          .first()) as Record<string, unknown> | undefined;
        if (!emp) throw new AppError(404, 'Technicien introuvable.');
        patch.assigned_employee_id = input.assignedEmployeeId;
        patch.assigned_to = String(emp.full_name || '');
      } else {
        patch.assigned_employee_id = null;
        if (input.assignedTo !== undefined) patch.assigned_to = input.assignedTo.trim();
      }
    } else if (input.assignedTo !== undefined) {
      patch.assigned_to = input.assignedTo.trim();
    }

    const nextLabor =
      input.laborCostXof !== undefined
        ? Math.max(0, Math.round(Number(input.laborCostXof || 0)))
        : Math.round(Number(existing.labor_cost_xof || 0));
    const nextParts =
      input.partsUsed !== undefined
        ? input.partsUsed
        : safeParseJsonArray<{ name: string; quantity: number; unitCostXof: number }>(
            existing.parts_used_json,
          );
    const nextPartsCost = computePartsCost(nextParts);
    if (input.laborCostXof !== undefined || input.partsUsed !== undefined) {
      patch.labor_cost_xof = nextLabor;
      patch.parts_cost_xof = nextPartsCost;
      patch.total_cost_xof = nextLabor + nextPartsCost;
      if (input.partsUsed !== undefined) {
        patch.parts_used_json = JSON.stringify(input.partsUsed);
      }
    }

    if (input.blockRoom !== undefined) patch.block_room = input.blockRoom ? 1 : 0;
    if (input.status !== undefined) {
      patch.status = input.status;
      if (input.status === 'IN_PROGRESS' && !existing.started_at) {
        patch.started_at = now;
      }
      if (input.status === 'RESOLVED') {
        patch.resolved_at = now;
        if (input.releaseRoomStatus) {
          patch.return_to_service_status = input.releaseRoomStatus;
        }
      } else {
        patch.resolved_at = null;
      }
    }

    await trx('hotel_maintenance_tickets').where({ id, restaurant_id: rid }).update(patch);

    const roomId = String(existing.room_id);
    if (input.status === 'RESOLVED') {
      const otherBlocking = await trx('hotel_maintenance_tickets')
        .where({ restaurant_id: rid, room_id: roomId })
        .andWhere('block_room', '!=', 0)
        .whereNot({ id })
        .whereNot({ status: 'RESOLVED' })
        .first();
      if (!otherBlocking && toBool(existing.block_room)) {
        await trx('hotel_rooms')
          .where({ id: roomId, restaurant_id: rid, status: 'MAINTENANCE' })
          .update({
            status: input.releaseRoomStatus || 'DIRTY',
            housekeeping_note: 'Maintenance terminée',
            updated_at: now,
          });
      }
    } else if (input.blockRoom === true) {
      const activeStay = await trx('hotel_stays')
        .where({ restaurant_id: rid, room_id: roomId, status: 'CHECKED_IN' })
        .first();
      if (!activeStay) {
        await trx('hotel_rooms')
          .where({ id: roomId, restaurant_id: rid })
          .update({ status: 'MAINTENANCE', updated_at: now });
      }
    }

    await recordAudit(trx, {
      actorUserId: auth.userId,
      actorEmail: auth.email,
      actorRole: auth.role,
      restaurantId: rid,
      action: 'HOTEL_MAINTENANCE_UPDATED',
      targetType: 'HOTEL_MAINTENANCE',
      targetId: id,
      details: `status=${input.status ?? String(existing.status)}`,
    });

    return (await trx('hotel_maintenance_tickets as mt')
      .leftJoin('hotel_rooms as r', 'r.id', 'mt.room_id')
      .where({ 'mt.id': id, 'mt.restaurant_id': rid })
      .select('mt.*', 'r.number as room_number')
      .first()) as Record<string, unknown>;
  });

  broadcastRestaurantEvent(rid, 'hotel:updated', { scope: 'maintenance', id });
  return mapMaintenanceRow(row);
}

export async function validateMaintenanceReturnToService(
  rid: string,
  auth: AuthContext,
  id: string,
  input: {
    releaseRoomStatus: 'DIRTY' | 'INSPECTION' | 'AVAILABLE';
    resolutionNotes?: string;
  },
): Promise<HotelMaintenanceTicket> {
  assertTenantId(rid);
  const now = new Date().toISOString();

  const row = await withTransaction(async (trx) => {
    const existing = (await trx('hotel_maintenance_tickets')
      .where({ id, restaurant_id: rid })
      .first()) as Record<string, unknown> | undefined;
    if (!existing) throw new AppError(404, 'Ticket de maintenance introuvable.');

    const roomId = String(existing.room_id);
    const otherBlocking = await trx('hotel_maintenance_tickets')
      .where({ restaurant_id: rid, room_id: roomId })
      .andWhere('block_room', '!=', 0)
      .whereNot({ id })
      .whereNot({ status: 'RESOLVED' })
      .first();
    if (otherBlocking) {
      throw new AppError(
        409,
        `Impossible de remettre la chambre en service : un autre ticket bloquant est ouvert (${String(otherBlocking.title)}).`,
      );
    }

    const activeStay = await trx('hotel_stays')
      .where({ restaurant_id: rid, room_id: roomId, status: 'CHECKED_IN' })
      .first();
    if (activeStay && input.releaseRoomStatus === 'AVAILABLE') {
      throw new AppError(409, 'Chambre occupée : effectuez d’abord le check-out.');
    }

    await trx('hotel_maintenance_tickets')
      .where({ id, restaurant_id: rid })
      .update({
        status: 'RESOLVED',
        resolved_at: existing.resolved_at || now,
        resolution_notes:
          input.resolutionNotes !== undefined
            ? input.resolutionNotes.trim()
            : String(existing.resolution_notes || ''),
        validated_by_user_id: auth.userId,
        validated_by_name: auth.fullName || auth.email || '',
        validated_at: now,
        return_to_service_status: input.releaseRoomStatus,
        updated_at: now,
      });

    if (!activeStay) {
      await trx('hotel_rooms')
        .where({ id: roomId, restaurant_id: rid })
        .update({
          status: input.releaseRoomStatus,
          housekeeping_note: `Remise en service validée (${input.releaseRoomStatus})`,
          ...(input.releaseRoomStatus === 'AVAILABLE'
            ? { last_cleaned_at: now, last_inspected_at: now, last_inspected_by: auth.fullName || auth.email || '' }
            : {}),
          updated_at: now,
        });
    }

    const room = (await trx('hotel_rooms')
      .where({ id: roomId, restaurant_id: rid })
      .first()) as Record<string, unknown> | undefined;

    if (await trx.schema.hasTable('hotel_ops_notifications')) {
      await trx('hotel_ops_notifications').insert({
        id: newId('hon'),
        restaurant_id: rid,
        event_type: 'MAINTENANCE_RESOLVED',
        severity: 'SUCCESS',
        title: `Remise en service Ch. ${String(room?.number || '')}`,
        message: `Ticket "${String(existing.title)}" validé → ${input.releaseRoomStatus}`,
        target_department: input.releaseRoomStatus === 'AVAILABLE' ? 'RECEPTION' : 'HOUSEKEEPING',
        target_employee_id: null,
        target_user_id: null,
        entity_type: 'MAINTENANCE_TICKET',
        entity_id: id,
        is_read: 0,
        read_at: null,
        created_at: now,
      });
    }

    await recordAudit(trx, {
      actorUserId: auth.userId,
      actorEmail: auth.email,
      actorRole: auth.role,
      restaurantId: rid,
      action: 'HOTEL_MAINTENANCE_VALIDATED',
      targetType: 'HOTEL_MAINTENANCE',
      targetId: id,
      details: `Remise en service → ${input.releaseRoomStatus}`,
    });

    return (await trx('hotel_maintenance_tickets as mt')
      .leftJoin('hotel_rooms as r', 'r.id', 'mt.room_id')
      .where({ 'mt.id': id, 'mt.restaurant_id': rid })
      .select('mt.*', 'r.number as room_number')
      .first()) as Record<string, unknown>;
  });

  broadcastRestaurantEvent(rid, 'hotel:updated', { scope: 'maintenance', id });
  return mapMaintenanceRow(row);
}

export async function deleteMaintenanceTicket(
  rid: string,
  auth: AuthContext,
  id: string,
): Promise<void> {
  assertTenantId(rid);
  await withTransaction(async (trx) => {
    const existing = await trx('hotel_maintenance_tickets').where({ id, restaurant_id: rid }).first();
    if (!existing) throw new AppError(404, 'Ticket de maintenance introuvable.');
    await trx('hotel_maintenance_tickets').where({ id, restaurant_id: rid }).del();
    await recordAudit(trx, {
      actorUserId: auth.userId,
      actorEmail: auth.email,
      actorRole: auth.role,
      restaurantId: rid,
      action: 'HOTEL_MAINTENANCE_DELETED',
      targetType: 'HOTEL_MAINTENANCE',
      targetId: id,
      details: 'Ticket supprimé',
    });
  });
  broadcastRestaurantEvent(rid, 'hotel:updated', { scope: 'maintenance', id });
}

// =========================================================================
// 5. STOCKS HÔTEL, LINGE & MINIBAR
// =========================================================================

function mapInventoryItem(row: Record<string, unknown>): HotelInventoryItem {
  const quantity = Math.round(Number(row.quantity || 0));
  const minThreshold = Math.round(Number(row.min_threshold || 0));
  return {
    id: String(row.id),
    restaurantId: String(row.restaurant_id),
    name: String(row.name),
    category: String(row.category || 'AMENITIES') as HotelInventoryCategory,
    unit: String(row.unit || 'unité'),
    quantity,
    minThreshold,
    unitCostXof: Math.round(Number(row.unit_cost_xof || 0)),
    notes: String(row.notes || ''),
    lowStock: quantity <= minThreshold,
    updatedAt: String(row.updated_at || ''),
  };
}

export async function listInventoryItems(rid: string): Promise<HotelInventoryItem[]> {
  assertTenantId(rid);
  return withTransaction(async (trx) => {
    const rows = (await trx('hotel_inventory_items')
      .where({ restaurant_id: rid })
      .orderBy('category', 'asc')
      .orderBy('name', 'asc')) as Record<string, unknown>[];
    return rows.map(mapInventoryItem);
  });
}

export async function listInventoryMovements(rid: string): Promise<HotelInventoryMovement[]> {
  assertTenantId(rid);
  return withTransaction(async (trx) => {
    const rows = (await trx('hotel_inventory_movements as m')
      .leftJoin('hotel_inventory_items as i', 'i.id', 'm.item_id')
      .leftJoin('hotel_rooms as r', 'r.id', 'm.room_id')
      .where({ 'm.restaurant_id': rid })
      .select('m.*', 'i.name as item_name', 'r.number as room_number')
      .orderBy('m.created_at', 'desc')
      .limit(100)) as Record<string, unknown>[];
    return rows.map((row) => ({
      id: String(row.id),
      restaurantId: String(row.restaurant_id),
      itemId: String(row.item_id),
      itemName: row.item_name ? String(row.item_name) : undefined,
      movementType: String(row.movement_type) as HotelInventoryMovementType,
      quantityDelta: Math.round(Number(row.quantity_delta || 0)),
      reason: String(row.reason || ''),
      roomId: row.room_id ? String(row.room_id) : null,
      roomNumber: row.room_number ? String(row.room_number) : null,
      createdByUserId: row.created_by_user_id ? String(row.created_by_user_id) : null,
      createdAt: String(row.created_at || ''),
    }));
  });
}

export async function createInventoryItem(
  rid: string,
  auth: AuthContext,
  input: Partial<HotelInventoryItem> & { name: string },
): Promise<HotelInventoryItem> {
  assertTenantId(rid);
  const id = newId('hiv');
  const now = new Date().toISOString();
  const row = {
    id,
    restaurant_id: rid,
    name: input.name.trim(),
    category: input.category || 'AMENITIES',
    unit: (input.unit || 'unité').trim(),
    quantity: Math.max(0, Math.round(input.quantity || 0)),
    min_threshold: Math.max(0, Math.round(input.minThreshold ?? 5)),
    unit_cost_xof: Math.max(0, Math.round(input.unitCostXof || 0)),
    notes: (input.notes || '').trim(),
    updated_at: now,
  };
  await withTransaction(async (trx) => {
    await trx('hotel_inventory_items').insert(row);
    await recordAudit(trx, {
      actorUserId: auth.userId,
      actorEmail: auth.email,
      actorRole: auth.role,
      restaurantId: rid,
      action: 'HOTEL_INVENTORY_CREATED',
      targetType: 'HOTEL_INVENTORY',
      targetId: id,
      details: `${row.name} (${row.quantity} ${row.unit})`,
    });
  });
  return mapInventoryItem(row);
}

export async function updateInventoryItem(
  rid: string,
  auth: AuthContext,
  id: string,
  input: Partial<HotelInventoryItem>,
): Promise<HotelInventoryItem> {
  assertTenantId(rid);
  const updated = await withTransaction(async (trx) => {
    const existing = await trx('hotel_inventory_items').where({ id, restaurant_id: rid }).first();
    if (!existing) throw new AppError(404, 'Article introuvable.');
    const patch: Record<string, unknown> = { updated_at: new Date().toISOString() };
    if (input.name !== undefined) patch.name = input.name.trim();
    if (input.category !== undefined) patch.category = input.category;
    if (input.unit !== undefined) patch.unit = input.unit.trim();
    if (input.quantity !== undefined) patch.quantity = Math.max(0, Math.round(input.quantity));
    if (input.minThreshold !== undefined) {
      patch.min_threshold = Math.max(0, Math.round(input.minThreshold));
    }
    if (input.unitCostXof !== undefined) {
      patch.unit_cost_xof = Math.max(0, Math.round(input.unitCostXof));
    }
    if (input.notes !== undefined) patch.notes = input.notes.trim();
    await trx('hotel_inventory_items').where({ id, restaurant_id: rid }).update(patch);
    return (await trx('hotel_inventory_items')
      .where({ id, restaurant_id: rid })
      .first()) as Record<string, unknown>;
  });
  return mapInventoryItem(updated);
}

export async function deleteInventoryItem(
  rid: string,
  auth: AuthContext,
  id: string,
): Promise<void> {
  assertTenantId(rid);
  await withTransaction(async (trx) => {
    const existing = await trx('hotel_inventory_items').where({ id, restaurant_id: rid }).first();
    if (!existing) throw new AppError(404, 'Article introuvable.');
    await trx('hotel_inventory_items').where({ id, restaurant_id: rid }).del();
    await recordAudit(trx, {
      actorUserId: auth.userId,
      actorEmail: auth.email,
      actorRole: auth.role,
      restaurantId: rid,
      action: 'HOTEL_INVENTORY_DELETED',
      targetType: 'HOTEL_INVENTORY',
      targetId: id,
      details: 'Article stock hôtel supprimé',
    });
  });
}

export async function recordInventoryMovement(
  rid: string,
  auth: AuthContext,
  itemId: string,
  input: {
    movementType: HotelInventoryMovementType;
    quantityDelta: number;
    reason?: string;
    roomId?: string | null;
  },
): Promise<HotelInventoryItem> {
  assertTenantId(rid);
  const now = new Date().toISOString();
  let signedDelta = Math.round(input.quantityDelta);
  if (
    (input.movementType === 'OUT' || input.movementType === 'LAUNDRY_OUT') &&
    signedDelta > 0
  ) {
    signedDelta = -signedDelta;
  }
  if (
    (input.movementType === 'IN' || input.movementType === 'LAUNDRY_IN') &&
    signedDelta < 0
  ) {
    signedDelta = Math.abs(signedDelta);
  }

  let updatedRow!: Record<string, unknown>;
  await withTransaction(async (trx) => {
    const item = (await trx('hotel_inventory_items')
      .where({ id: itemId, restaurant_id: rid })
      .first()) as Record<string, unknown> | undefined;
    if (!item) throw new AppError(404, 'Article introuvable.');
    const nextQty =
      input.movementType === 'ADJUST'
        ? Math.max(0, Math.round(input.quantityDelta))
        : Math.max(0, Math.round(Number(item.quantity || 0)) + signedDelta);
    const effectiveDelta = nextQty - Math.round(Number(item.quantity || 0));

    await trx('hotel_inventory_items')
      .where({ id: itemId, restaurant_id: rid })
      .update({ quantity: nextQty, updated_at: now });

    await trx('hotel_inventory_movements').insert({
      id: newId('him'),
      restaurant_id: rid,
      item_id: itemId,
      movement_type: input.movementType,
      quantity_delta: effectiveDelta,
      reason: (input.reason || '').trim(),
      room_id: input.roomId || null,
      created_by_user_id: auth.userId,
      created_at: now,
    });

    updatedRow = (await trx('hotel_inventory_items')
      .where({ id: itemId, restaurant_id: rid })
      .first()) as Record<string, unknown>;
  });

  return mapInventoryItem(updatedRow);
}

// =========================================================================
// 6. DEMANDES QR EN CHAMBRE
// =========================================================================

function mapServiceRequestRow(row: Record<string, unknown>): HotelServiceRequest {
  return {
    id: String(row.id),
    restaurantId: String(row.restaurant_id),
    roomId: String(row.room_id),
    roomNumber: row.room_number ? String(row.room_number) : undefined,
    stayId: row.stay_id ? String(row.stay_id) : null,
    guestName: row.guest_name ? String(row.guest_name) : null,
    requestType: String(row.request_type || 'HOUSEKEEPING') as HotelServiceRequestType,
    message: String(row.message || ''),
    wakeUpTime: row.wake_up_time ? String(row.wake_up_time) : null,
    status: String(row.status || 'PENDING') as HotelServiceRequestStatus,
    createdAt: String(row.created_at || ''),
    updatedAt: String(row.updated_at || ''),
  };
}

export async function listServiceRequests(
  rid: string,
  status?: HotelServiceRequestStatus,
): Promise<HotelServiceRequest[]> {
  assertTenantId(rid);
  return withTransaction(async (trx) => {
    let query = trx('hotel_service_requests as sr')
      .leftJoin('hotel_rooms as r', 'r.id', 'sr.room_id')
      .leftJoin('hotel_stays as s', 's.id', 'sr.stay_id')
      .where({ 'sr.restaurant_id': rid })
      .select('sr.*', 'r.number as room_number', 's.guest_name as guest_name')
      .orderBy('sr.created_at', 'desc')
      .limit(100);
    if (status) query = query.andWhere('sr.status', status);
    const rows = (await query) as Record<string, unknown>[];
    return rows.map(mapServiceRequestRow);
  });
}

export async function createServiceRequest(
  rid: string,
  input: {
    roomId?: string;
    roomNumber?: string;
    requestType: HotelServiceRequestType;
    message?: string;
    wakeUpTime?: string | null;
  },
): Promise<HotelServiceRequest> {
  assertTenantId(rid);
  const id = newId('hsr');
  const now = new Date().toISOString();
  const cleanMessage = (input.message || '').trim();
  const row = await withTransaction(async (trx) => {
    const room = (await trx('hotel_rooms')
      .where({ restaurant_id: rid })
      .andWhere((qb) => {
        if (input.roomId) qb.where({ id: input.roomId });
        else if (input.roomNumber) qb.where({ number: input.roomNumber });
        else qb.whereRaw('1 = 0');
      })
      .first()) as Record<string, unknown> | undefined;
    if (!room) throw new AppError(404, 'Chambre introuvable.');

    const activeStay = (await trx('hotel_stays')
      .where({ restaurant_id: rid, room_id: String(room.id), status: 'CHECKED_IN' })
      .first()) as Record<string, unknown> | undefined;

    await trx('hotel_service_requests').insert({
      id,
      restaurant_id: rid,
      room_id: String(room.id),
      stay_id: activeStay ? String(activeStay.id) : null,
      request_type: input.requestType,
      message: cleanMessage,
      wake_up_time: input.wakeUpTime || null,
      status: 'PENDING',
      created_at: now,
      updated_at: now,
    });

    return (await trx('hotel_service_requests as sr')
      .leftJoin('hotel_rooms as r', 'r.id', 'sr.room_id')
      .leftJoin('hotel_stays as s', 's.id', 'sr.stay_id')
      .where({ 'sr.id': id, 'sr.restaurant_id': rid })
      .select('sr.*', 'r.number as room_number', 's.guest_name as guest_name')
      .first()) as Record<string, unknown>;
  });
  const mappedRequest = mapServiceRequestRow(row);

  const typeLabel =
    HOTEL_SERVICE_REQUEST_TYPE_LABELS[input.requestType] || input.requestType;
  const guestLabel = mappedRequest.guestName
    ? `${mappedRequest.guestName}`
    : 'Client en chambre';
  const wakeUpSuffix = input.wakeUpTime ? ` (${input.wakeUpTime})` : '';
  const notifMessage = (
    cleanMessage
      ? `${guestLabel} — ${cleanMessage}`
      : `${guestLabel} demande : ${typeLabel}${wakeUpSuffix}`
  ).slice(0, 400);

  const createdNotification = await restaurantRepository.createNotification({
    rid,
    type: 'HOTEL_SERVICE_REQUEST',
    title: `Chambre ${mappedRequest.roomNumber} · ${typeLabel}${wakeUpSuffix}`,
    message: notifMessage,
    stockId: null,
    targetUserId: null,
    orderId: null,
    tableId: null,
    emailDispatched: false,
    emailRecipients: '',
    emailStatus: 'SKIPPED',
  });
  const notification = { ...createdNotification, orderDetails: null };

  broadcastRestaurantEvent(rid, 'hotel:updated', { scope: 'service_request', id });
  broadcastRestaurantEvent(rid, 'hotel:service_request', {
    request: mappedRequest,
    notification,
  });
  broadcastRestaurantEvent(rid, 'notifications:updated', {
    id: notification.id,
  });
  return mappedRequest;
}

export async function updateServiceRequestStatus(
  rid: string,
  auth: AuthContext,
  id: string,
  status: HotelServiceRequestStatus,
): Promise<HotelServiceRequest> {
  assertTenantId(rid);
  const row = await withTransaction(async (trx) => {
    const existing = await trx('hotel_service_requests').where({ id, restaurant_id: rid }).first();
    if (!existing) throw new AppError(404, 'Demande introuvable.');
    await trx('hotel_service_requests')
      .where({ id, restaurant_id: rid })
      .update({ status, updated_at: new Date().toISOString() });
    await recordAudit(trx, {
      actorUserId: auth.userId,
      actorEmail: auth.email,
      actorRole: auth.role,
      restaurantId: rid,
      action: 'HOTEL_SERVICE_REQUEST_UPDATED',
      targetType: 'HOTEL_SERVICE_REQUEST',
      targetId: id,
      details: `status=${status}`,
    });
    return (await trx('hotel_service_requests as sr')
      .leftJoin('hotel_rooms as r', 'r.id', 'sr.room_id')
      .leftJoin('hotel_stays as s', 's.id', 'sr.stay_id')
      .where({ 'sr.id': id, 'sr.restaurant_id': rid })
      .select('sr.*', 'r.number as room_number', 's.guest_name as guest_name')
      .first()) as Record<string, unknown>;
  });
  broadcastRestaurantEvent(rid, 'hotel:updated', { scope: 'service_request', id });
  return mapServiceRequestRow(row);
}

// =========================================================================
// 7. SYNCHRONISATION iCal (Booking, Airbnb, Expedia)
// =========================================================================
