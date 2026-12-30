import crypto from 'node:crypto';
import QRCode from 'qrcode';
import { withTransaction } from '../../knex.ts';
import { recordAudit } from '../../auth.ts';
import { publicRepository } from '../../repositories/publicRepository.ts';
import { restaurantRepository } from '../../repositories/restaurantRepository.ts';
import { broadcastRestaurantEvent } from '../../ws.ts';
import { logStructured } from '../../logger.ts';
import { AppError } from '../errors.ts';
import { getHotelSettings } from '../restaurant/hotelSettingsService.ts';
import { autoPostOperationalSourceInTx } from '../restaurant/accountingService.ts';
import { dispatchCriticalStockAlert } from '../restaurant/stocksService.ts';
import {
  assertRestaurantOpen,
  assertRestaurantPlanFeature,
  buildPublicOrderLines,
  computeRequestFingerprint,
  mapPublicCatalog,
} from './shared.ts';
import {
  hasPlanFeature,
  normalizePlanFeatureFlags,
} from '../../../shared/planFeatures.ts';

function newId(prefix: string): string {
  return `${prefix}_${crypto.randomUUID().replace(/-/g, '').slice(0, 16)}`;
}

async function resolveActiveRoomBySlugAndNumber(slug: string, roomNumber: string) {
  const cleanSlug = String(slug || '').trim();
  const cleanRoomNumber = String(roomNumber || '').trim();
  if (!cleanSlug || !cleanRoomNumber) {
    throw new AppError(404, 'Chambre introuvable.');
  }

  return withTransaction(async (trx) => {
    const rest = (await trx('restaurants')
      .where({ slug: cleanSlug })
      .whereNot({ status: 'DELETED' })
      .whereNull('deleted_at')
      .first()) as Record<string, unknown> | undefined;
    if (!rest) {
      throw new AppError(404, 'Établissement introuvable.');
    }
    assertRestaurantOpen(rest);

    const rid = String(rest.id);
    const room = (await trx('hotel_rooms as r')
      .leftJoin('hotel_room_types as rt', 'rt.id', 'r.room_type_id')
      .where({ 'r.restaurant_id': rid, 'r.number': cleanRoomNumber })
      .andWhere('r.active', '!=', 0)
      .select(
        'r.id',
        'r.number',
        'r.floor',
        'r.status',
        'rt.name as room_type_name',
        'rt.description as room_type_description',
      )
      .first()) as Record<string, unknown> | undefined;

    if (!room) {
      throw new AppError(404, 'Chambre introuvable ou inactive.');
    }

    return { rest, rid, room };
  });
}

async function findLinkedRoomTableAndQr(
  rid: string,
  roomNumber: string,
): Promise<{ tableId: string | null; qrToken: string | null }> {
  const normalized = roomNumber.trim().toLowerCase();
  const candidateLabels = new Set([
    normalized,
    `chambre ${normalized}`,
    `ch. ${normalized}`,
    `ch ${normalized}`,
    `room ${normalized}`,
    `rm ${normalized}`,
  ]);

  const tables = (await withTransaction((trx) =>
    trx('dining_tables as t')
      .leftJoin('qr_codes as q', function joinActiveQr() {
        this.on('q.table_id', '=', 't.id').andOnVal('q.status', '=', 'ACTIVE');
      })
      .where('t.restaurant_id', rid)
      .select('t.id', 't.label', 'q.token')
      .orderBy('q.version', 'desc'),
  )) as Array<{
    id: string;
    label: string;
    token?: string | null;
  }>;

  const matched = tables.find((t) =>
    candidateLabels.has(String(t.label || '').trim().toLowerCase()),
  );
  return {
    tableId: matched ? String(matched.id) : null,
    qrToken: matched?.token ? String(matched.token) : null,
  };
}

export async function generateHotelRoomQrSvg(
  slug: string,
  roomNumber: string,
  baseUrl: string,
): Promise<string> {
  const { rest, room } = await resolveActiveRoomBySlugAndNumber(slug, roomNumber);
  try {
    const cleanBase = baseUrl.replace(/\/+$/, '');
    const targetUrl = `${cleanBase}/hotel/${encodeURIComponent(
      String(rest.slug),
    )}/room/${encodeURIComponent(String(room.number))}`;
    return await QRCode.toString(targetUrl, {
      type: 'svg',
      margin: 2,
      color: { dark: '#182333', light: '#FFFFFF' },
    });
  } catch {
    throw new AppError(500, 'Impossible de générer le QR code de la chambre.');
  }
}

export async function getPublicHotelRoomContext(slug: string, roomNumber: string) {
  const { rest, rid, room } = await resolveActiveRoomBySlugAndNumber(slug, roomNumber);
  const settings = await getHotelSettings(rid);

  const planRow = (await withTransaction((trx) =>
    trx('subscriptions as s')
      .join('plans as p', 'p.id', 's.plan_id')
      .select('p.code', 'p.feature_flags_json')
      .where('s.restaurant_id', rid)
      .orderBy('s.created_at', 'desc')
      .first(),
  )) as { code?: string; feature_flags_json?: string } | undefined;

  const flags = normalizePlanFeatureFlags(
    planRow?.feature_flags_json,
    planRow?.code || 'ESSENTIEL',
  );
  const menuEnabled = hasPlanFeature(flags, 'qr_menu');

  const [catalog, linkedTable] = await Promise.all([
    menuEnabled ? mapPublicCatalog(rid) : Promise.resolve({ categories: [], items: [], combos: [] }),
    findLinkedRoomTableAndQr(rid, String(room.number)),
  ]);

  return {
    hotel: {
      slug: String(rest.slug),
      name: settings.hotelName || String(rest.name),
      restaurantName: String(rest.name),
      logoUrl: rest.logo_url ? String(rest.logo_url) : null,
      city: String(rest.city || ''),
      address: settings.hotelAddress || String(rest.address || ''),
      phone: settings.hotelPhone || String(rest.phone || ''),
      currency: String(rest.currency || 'XOF'),
      taxRatePercent: Number(rest.tax_rate_percent || 18),
      openingHours: String(rest.opening_hours || ''),
      starRating: settings.starRating,
      defaultCheckInTime: settings.defaultCheckInTime,
      defaultCheckOutTime: settings.defaultCheckOutTime,
    },
    room: {
      number: String(room.number),
      floor: String(room.floor || ''),
      roomTypeName: String(room.room_type_name || 'Chambre'),
      roomTypeDescription: String(room.room_type_description || ''),
    },
    menuEnabled,
    linkedQrToken: linkedTable.qrToken,
    categories: catalog.categories,
    items: catalog.items,
    combos: catalog.combos,
  };
}

export async function submitPublicHotelRoomOrder(
  slug: string,
  roomNumber: string,
  body: {
    customerName?: string;
    customerPhone?: string;
    notes?: string;
    billingPreference?: 'ROOM_FOLIO' | 'ON_DELIVERY';
    idempotencyKey?: string;
    items?: Array<{
      menuItemId?: string;
      comboId?: string;
      portionId?: string;
      quantity: number;
      optionIds?: string[];
      notes?: string;
    }>;
    combos?: Array<{
      comboId: string;
      quantity: number;
      notes?: string;
    }>;
  },
) {
  const { rest, rid, room } = await resolveActiveRoomBySlugAndNumber(slug, roomNumber);
  await assertRestaurantPlanFeature(
    rid,
    'qr_menu',
    'La commande Room Service via Menu QR n’est pas activée sur la formule de cet établissement.',
  );

  const rawItems = Array.isArray(body.items) ? body.items : [];
  const rawCombos = Array.isArray(body.combos) ? body.combos : [];
  if (rawItems.length === 0 && rawCombos.length === 0) {
    throw new AppError(400, 'Votre panier est vide.');
  }

  const roomLabel = String(room.number);
  const billingPref =
    body.billingPreference === 'ON_DELIVERY' ? 'ON_DELIVERY' : 'ROOM_FOLIO';
  const cleanGuestName = String(body.customerName || '').trim().slice(0, 60);
  const cleanPhone = String(body.customerPhone || '').replace(/[^\d+\s-]/g, '').trim().slice(0, 30);
  const cleanNotes = String(body.notes || '').trim().slice(0, 220);
  const billingNote =
    billingPref === 'ROOM_FOLIO'
      ? 'À porter sur la note de la chambre'
      : 'Règlement à la livraison / réception';
  const fullNotes = `[Room Service · Ch. ${roomLabel}] ${billingNote}${
    cleanNotes ? ` — ${cleanNotes}` : ''
  }`.slice(0, 300);

  const linkedTable = await findLinkedRoomTableAndQr(rid, roomLabel);
  const cleanIdempotencyKey = body.idempotencyKey
    ? `room:${roomLabel}:${String(body.idempotencyKey).trim().slice(0, 80)}`
    : null;
  const idempotencyFingerprint = computeRequestFingerprint({
    roomNumber: roomLabel,
    billingPref,
    items: rawItems,
    combos: rawCombos,
    notes: cleanNotes,
  });

  const now = new Date().toISOString();
  const taxRate = Number(rest.tax_rate_percent || 18);

  const result = await withTransaction(async (trx) => {
    if (cleanIdempotencyKey) {
      const existing = (await trx('orders')
        .where({ restaurant_id: rid, idempotency_key: cleanIdempotencyKey })
        .first()) as Record<string, unknown> | undefined;
      if (existing) {
        return {
          deduplicated: true,
          orderId: String(existing.id),
          orderNumber: String(existing.order_number),
          totalXof: Math.round(Number(existing.total_xof || 0)),
          requestId: null as string | null,
          serviceRequestPayload: null,
          notification: null,
          lowStocksTriggered: [] as Array<{
            id: string;
            name: string;
            quantity: number;
            minThreshold: number;
            unit: string;
            supplierName?: string | null;
          }>,
        };
      }
    }

    const { grossXof, preparedLines, recipeDeductItems } = await buildPublicOrderLines({
      kx: trx,
      restaurantId: rid,
      rawItems,
      rawCombos,
    });

    const seq = await restaurantRepository.allocateNextSequence(rid, 'order', trx);
    const orderNumber = `CMD-${seq}`;
    const orderId = newId('ord');
    const ht = Math.round(grossXof / (1 + taxRate / 100));
    const taxXof = grossXof - ht;

    await publicRepository.insertPublicOrderTransaction(
      {
        orderId,
        restaurantId: rid,
        orderNumber,
        orderType: 'QR_TABLE',
        tableId: linkedTable.tableId,
        customerName: cleanGuestName
          ? `${cleanGuestName} (Ch. ${roomLabel})`
          : `Chambre ${roomLabel} (Room Service)`,
        customerPhone: cleanPhone,
        deliveryAddress: `Chambre ${roomLabel}`,
        deliveryZone: 'ROOM_SERVICE',
        deliveryFeeXof: 0,
        scheduledSlot: '',
        promoCode: '',
        loyaltyPointsUsed: 0,
        subtotalHtXof: ht,
        discountXof: 0,
        taxXof,
        totalXof: grossXof,
        notes: fullNotes,
        idempotencyKey: cleanIdempotencyKey,
        idempotencyFingerprint,
        now,
        lines: preparedLines,
      },
      trx,
    );

    const deductionResult = await restaurantRepository.deductStocksForOrderItems(
      {
        rid,
        orderId,
        orderNumber,
        items: recipeDeductItems,
        userId: null,
        now,
      },
      trx,
    );
    const sellableDeducted = await restaurantRepository.deductSellableMenuStocks(
      {
        rid,
        orderId,
        orderNumber,
        items: recipeDeductItems,
        userId: null,
        now,
      },
      trx,
    );
    const lowStocksTriggered = [
      ...deductionResult.lowStocksTriggered,
      ...sellableDeducted.lowStocksTriggered,
    ];

    await autoPostOperationalSourceInTx(
      {
        rid,
        actorUserId: null,
        sourceType: 'ORDER',
        sourceId: orderId,
      },
      trx,
    );

    const activeStay = (await trx('hotel_stays')
      .where({ restaurant_id: rid, room_id: String(room.id), status: 'CHECKED_IN' })
      .first()) as Record<string, unknown> | undefined;

    const requestId = newId('hsr');
    const summaryText = preparedLines
      .map((l) => `${l.quantity}x ${l.name}`)
      .join(', ')
      .slice(0, 600);
    const requestMessage = `${orderNumber} (${grossXof} FCFA · ${billingNote}) : ${summaryText}${
      cleanNotes ? ` — ${cleanNotes}` : ''
    }`;
    const stayId = activeStay ? String(activeStay.id) : null;
    const guestName = activeStay?.guest_name
      ? String(activeStay.guest_name)
      : cleanGuestName || null;

    await trx('hotel_service_requests').insert({
      id: requestId,
      restaurant_id: rid,
      room_id: String(room.id),
      stay_id: stayId,
      request_type: 'ROOM_SERVICE',
      message: requestMessage,
      wake_up_time: null,
      status: 'PENDING',
      created_at: now,
      updated_at: now,
    });

    const createdNotification = await restaurantRepository.createNotification(
      {
        rid,
        type: 'HOTEL_SERVICE_REQUEST',
        title: `Chambre ${roomLabel} · Room Service (${orderNumber})`,
        message: `${grossXof.toLocaleString('fr-FR')} FCFA · ${summaryText}${cleanNotes ? ` — ${cleanNotes}` : ''}`.slice(0, 400),
        stockId: null,
        targetUserId: null,
        orderId,
        tableId: linkedTable.tableId,
        emailDispatched: false,
        emailRecipients: '',
        emailStatus: 'SKIPPED',
      },
      trx,
    );
    const orderDetailsMap = await restaurantRepository.findNotificationOrderDetailsMap(
      rid,
      [orderId],
      trx,
    );
    const notification = {
      ...createdNotification,
      orderDetails: orderDetailsMap.get(orderId) ?? null,
    };
    const serviceRequestPayload = {
      id: requestId,
      restaurantId: rid,
      roomId: String(room.id),
      roomNumber: roomLabel,
      stayId,
      guestName,
      requestType: 'ROOM_SERVICE' as const,
      message: requestMessage,
      wakeUpTime: null,
      status: 'PENDING' as const,
      createdAt: now,
      updatedAt: now,
    };

    await recordAudit(trx, {
      actorUserId: null,
      actorEmail: 'client-qr@chambre',
      actorRole: 'GUEST_QR',
      restaurantId: rid,
      action: 'HOTEL_ROOM_SERVICE_ORDER_CREATED',
      targetType: 'ORDER',
      targetId: orderId,
      details: `${orderNumber} · Chambre ${roomLabel} · ${grossXof} FCFA (${billingPref})`,
    });

    return {
      deduplicated: false,
      orderId,
      orderNumber,
      totalXof: grossXof,
      requestId,
      serviceRequestPayload,
      notification,
      lowStocksTriggered,
    };
  });

  if (!result.deduplicated) {
    broadcastRestaurantEvent(rid, 'order:created', {
      orderId: result.orderId,
      orderNumber: result.orderNumber,
      source: 'HOTEL_ROOM_QR',
      roomNumber: roomLabel,
    });
    broadcastRestaurantEvent(rid, 'hotel:updated', {
      scope: 'service_request',
      id: result.requestId,
    });
    if (result.serviceRequestPayload && result.notification) {
      broadcastRestaurantEvent(rid, 'hotel:service_request', {
        request: result.serviceRequestPayload,
        notification: result.notification,
      });
      broadcastRestaurantEvent(rid, 'notifications:updated', {
        id: result.notification.id,
      });
    }
    for (const low of result.lowStocksTriggered) {
      void dispatchCriticalStockAlert({
        restaurantId: rid,
        stockId: low.id,
        stockName: low.name,
        quantity: low.quantity,
        minThreshold: low.minThreshold,
        unit: low.unit,
        supplierName: low.supplierName || '',
      }).catch((err: unknown) => {
        logStructured('warn', 'hotel_room_qr.critical_stock_alert_failed', {
          restaurantId: rid,
          stockId: low.id,
          error: err instanceof Error ? err.message : String(err),
        });
      });
    }
  }

  return {
    orderId: result.orderId,
    orderNumber: result.orderNumber,
    totalXof: result.totalXof,
    roomNumber: roomLabel,
    billingPreference: billingPref,
  };
}
