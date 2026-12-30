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

