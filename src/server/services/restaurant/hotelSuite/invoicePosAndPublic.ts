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

function isRestaurantFolioItem(item: { category: string; linkedOrderId?: string | null }): boolean {
  return Boolean(item.linkedOrderId) || item.category === 'ROOM_SERVICE' || item.category === 'BREAKFAST' || item.category === 'MINIBAR';
}

const HOTEL_SERVICE_LABELS: Record<string, string> = {
  ROOM_SERVICE: 'Room Service',
  BREAKFAST: 'Petit-déjeuner',
  MINIBAR: 'Minibar',
  OTHER: 'Prestation Restaurant',
};

function isCityTaxFolioItem(item: { category: string; description?: string }): boolean {
  return (
    item.category === 'CITY_TAX' ||
    String(item.description || '').startsWith(CITY_TAX_LINE_PREFIX)
  );
}

export async function getStayInvoicePayload(rid: string, stayId: string) {
  assertTenantId(rid);
  const [stay, settings] = await Promise.all([
    getStayDetail(rid, stayId),
    getHotelSettings(rid),
  ]);
  const allItems = stay.folioItems || [];
  const cityTaxItems = allItems.filter(isCityTaxFolioItem);
  const restaurantItems = allItems.filter(isRestaurantFolioItem);
  const hotelItems = allItems.filter(
    (item) => !isRestaurantFolioItem(item) && !isCityTaxFolioItem(item),
  );
  const hotelSubtotalXof = hotelItems.reduce((sum, i) => sum + roundXof(Number(i.totalXof || 0)), 0);
  const restaurantSubtotalXof = restaurantItems.reduce(
    (sum, i) => sum + roundXof(Number(i.totalXof || 0)),
    0,
  );
  const folioCityTaxXof = cityTaxItems.reduce(
    (sum, i) => sum + roundXof(Number(i.totalXof || 0)),
    0,
  );

  // Certified taxable base strictly excludes CITY_TAX folio lines (no double-counting!)
  const taxableSubtotalXof = hotelSubtotalXof + restaurantSubtotalXof;
  const cityTaxTotal =
    folioCityTaxXof > 0
      ? folioCityTaxXof
      : Number(stay.cityTaxTotalXof || 0) > 0
        ? roundXof(Number(stay.cityTaxTotalXof))
        : roundXof(settings.cityTaxPerNightXof * stay.nightsCount);

  const vatRate =
    stay.vatRatePercent !== undefined && Number.isFinite(stay.vatRatePercent)
      ? Math.max(0, Number(stay.vatRatePercent))
      : settings.vatRatePercent;
  const htAmount =
    vatRate > 0 ? roundXof(taxableSubtotalXof / (1 + vatRate / 100)) : taxableSubtotalXof;
  const vatAmount = Math.max(0, taxableSubtotalXof - htAmount);
  const grandTotal = taxableSubtotalXof + cityTaxTotal;

  return {
    invoiceNumber: `${settings.invoicePrefix}-${stay.reference}`,
    issuedAt: new Date().toISOString(),
    settings,
    stay,
    hotelItems,
    restaurantItems,
    cityTaxItems,
    hotelSubtotalXof,
    restaurantSubtotalXof,
    baseSubtotalXof: roundXof(Number(stay.baseSubtotalXof || 0)),
    surchargeXof: roundXof(Number(stay.surchargeXof || 0)),
    roomTotalXof: roundXof(Number(stay.roomTotalXof || hotelSubtotalXof)),
    vatBaseXof: taxableSubtotalXof,
    htAmountXof: htAmount,
    vatRatePercent: vatRate,
    vatAmountXof: vatAmount,
    cityTaxTotalXof: cityTaxTotal,
    grandTotalXof: grandTotal,
    balanceWithTaxXof: Math.max(0, grandTotal - stay.totalPaidXof),
  };
}

// =========================================================================
// 12. SYNERGIE RESTAURANT POS <-> CHAMBRE (ROOM CHARGE & COMMANDE HÔTEL)
// =========================================================================

export async function listActiveOccupiedStaysForPos(rid: string): Promise<HotelStay[]> {
  assertTenantId(rid);
  return listStays(rid, { status: 'CHECKED_IN' });
}

export async function chargeRestaurantOrderToRoom(
  rid: string,
  auth: AuthContext,
  input: {
    stayId: string;
    orderId?: string | null;
    description: string;
    amountXof: number;
    category?: 'ROOM_SERVICE' | 'BREAKFAST' | 'MINIBAR' | 'OTHER';
    signatureDataUrl?: string | null;
    signedByName?: string | null;
  },
): Promise<HotelStay> {
  assertTenantId(rid);
  const category = input.category || 'ROOM_SERVICE';
  const serviceLabel = HOTEL_SERVICE_LABELS[category] || 'Room Service';
  const stayBefore = await getStayDetail(rid, input.stayId);
  const roomNumber = stayBefore.roomNumber || '';

  let authoritativeAmountXof = Math.round(input.amountXof);
  let authoritativeDescription = input.description;
  let ord: Record<string, unknown> | undefined;

  if (input.orderId) {
    ord = await withTransaction(async (trx) => {
      return (await trx('orders')
        .where({ id: input.orderId, restaurant_id: rid })
        .first()) as Record<string, unknown> | undefined;
    });
    if (!ord) {
      throw new AppError(404, 'Commande restaurant introuvable.');
    }
    if (ord.hotel_stay_id && String(ord.hotel_charge_status || '') === 'CHARGED_TO_ROOM') {
      throw new AppError(409, 'Cette commande est déjà imputée sur une chambre.');
    }
    const orderTotal = Math.round(Number(ord.total_xof || 0));
    const orderPaid = Math.round(Number(ord.paid_xof || 0));
    const remaining = Math.max(0, orderTotal - orderPaid);
    if (remaining <= 0) {
      throw new AppError(409, 'Cette commande est déjà intégralement réglée.');
    }
    authoritativeAmountXof = remaining;
    if (!authoritativeDescription.trim()) {
      authoritativeDescription = `Addition restaurant ${String(ord.order_number || input.orderId)}`;
    }
  }

  const stay = await addFolioItem(rid, auth, input.stayId, {
    category,
    description: authoritativeDescription,
    quantity: 1,
    unitPriceXof: authoritativeAmountXof,
    linkedOrderId: input.orderId || null,
    signatureDataUrl: input.signatureDataUrl || null,
    signedByName: input.signedByName || null,
  });

  if (input.orderId && ord) {
    const sigTag = input.signatureDataUrl
      ? ` · Signé par ${(input.signedByName || stayBefore.guestName || 'Client').trim()}`
      : '';
    const tag = `[Hôtel · Ch. ${roomNumber || '?'} · ${serviceLabel} · Séjour ${stay.reference}${sigTag}]`;
    const existingNotes = String(ord.notes || '').trim();
    const nextNotes = existingNotes.includes(stay.reference)
      ? existingNotes
      : existingNotes
        ? `${existingNotes} | ${tag}`
        : tag;
    await withTransaction(async (trx) => {
      await trx('orders')
        .where({ id: input.orderId, restaurant_id: rid })
        .update({
          hotel_stay_id: input.stayId,
          hotel_room_number: roomNumber,
          hotel_service_label: serviceLabel,
          hotel_charge_status: 'CHARGED_TO_ROOM',
          notes: nextNotes,
          updated_at: new Date().toISOString(),
        });
    });
    broadcastRestaurantEvent(rid, 'order:updated', {
      id: input.orderId,
      hotelRoomNumber: roomNumber,
      hotelServiceLabel: serviceLabel,
      hotelChargeStatus: 'CHARGED_TO_ROOM',
    });
  }
  return stay;
}

export async function createHotelRestaurantOrder(
  rid: string,
  auth: AuthContext,
  stayId: string,
  input: {
    category: 'ROOM_SERVICE' | 'BREAKFAST' | 'MINIBAR' | 'OTHER';
    description: string;
    quantity: number;
    unitPriceXof: number;
    notes?: string;
  },
): Promise<{ stay: HotelStay; orderId: string; orderNumber: string }> {
  assertTenantId(rid);
  const now = new Date().toISOString();
  const serviceLabel = HOTEL_SERVICE_LABELS[input.category] || 'Room Service';
  const quantity = Math.max(1, Math.round(input.quantity));
  const unitPriceXof = Math.max(0, Math.round(input.unitPriceXof));
  const lineTotalXof = quantity * unitPriceXof;

  const orderId = newId('ord');
  const orderNumber = `HTL-${now.slice(2, 10).replace(/-/g, '')}-${crypto.randomInt(1000, 9999)}`;

  await withTransaction(async (trx) => {
    const stay = (await trx('hotel_stays as s')
      .leftJoin('hotel_rooms as r', 'r.id', 's.room_id')
      .where({ 's.id': stayId, 's.restaurant_id': rid })
      .select('s.*', 'r.number as room_number')
      .first()) as Record<string, unknown> | undefined;
    if (!stay) throw new AppError(404, 'Séjour introuvable.');
    if (String(stay.status) === 'CHECKED_OUT' || String(stay.status) === 'CANCELLED' || String(stay.status) === 'NO_SHOW') {
      throw new AppError(409, 'Impossible de commander au restaurant pour un séjour clôturé ou annulé.');
    }

    const roomNumber = String(stay.room_number || '');
    const stayRef = String(stay.reference || '');
    const guestName = String(stay.guest_name || 'Client Hôtel');
    const cleanDesc = input.description.trim();
    const extraNotes = (input.notes || '').trim();
    const fullNote = `[Hôtel · Ch. ${roomNumber || '?'} · ${serviceLabel} · Séjour ${stayRef}]${extraNotes ? ` ${extraNotes}` : ''}`;

    await trx('orders').insert({
      id: orderId,
      restaurant_id: rid,
      order_number: orderNumber,
      order_type: 'ROOM_SERVICE',
      table_id: null,
      customer_name: `${guestName} (Ch. ${roomNumber || '?'})`,
      customer_phone: String(stay.guest_phone || ''),
      status: 'PENDING',
      subtotal_xof: lineTotalXof,
      discount_xof: 0,
      tax_xof: 0,
      total_xof: lineTotalXof,
      paid_xof: 0,
      notes: fullNote,
      created_by_user_id: auth.userId,
      created_at: now,
      updated_at: now,
      service_status: 'OPEN',
      hotel_stay_id: stayId,
      hotel_room_number: roomNumber,
      hotel_service_label: serviceLabel,
      hotel_charge_status: 'CHARGED_TO_ROOM',
    });

    await trx('order_items').insert({
      id: newId('oi'),
      order_id: orderId,
      menu_item_id: 'HOTEL_CUSTOM',
      name: cleanDesc,
      station: 'KITCHEN',
      unit_price_xof: unitPriceXof,
      options_summary: `${serviceLabel} · Ch. ${roomNumber || '?'}`,
      options_delta_xof: 0,
      quantity,
      line_total_xof: lineTotalXof,
      notes: extraNotes,
      prep_status: 'PENDING',
    });

    await trx('hotel_folio_items').insert({
      id: newId('hfi'),
      restaurant_id: rid,
      stay_id: stayId,
      category: input.category,
      description: `${cleanDesc} (Cmd ${orderNumber})`,
      quantity,
      unit_price_xof: unitPriceXof,
      total_xof: lineTotalXof,
      linked_order_id: orderId,
      created_at: now,
    });

    await recalcStayTotals(trx, rid, stayId);

    await recordAudit(trx, {
      actorUserId: auth.userId,
      actorEmail: auth.email,
      actorRole: auth.role,
      restaurantId: rid,
      action: 'HOTEL_RESTAURANT_ORDER_CREATED',
      targetType: 'ORDER',
      targetId: orderId,
      details: `${orderNumber} · Ch. ${roomNumber || '?'} · ${serviceLabel} · ${cleanDesc} (${lineTotalXof} XOF)`,
    });
  });

  broadcastRestaurantEvent(rid, 'hotel:updated', { scope: 'folio', id: stayId });
  broadcastRestaurantEvent(rid, 'order:created', {
    id: orderId,
    orderNumber,
    hotelStayId: stayId,
    source: 'HOTEL',
  });

  const stay = await getStayDetail(rid, stayId);
  return { stay, orderId, orderNumber };
}

// =========================================================================
// 13. PORTAIL PUBLIC RÉSERVATION EN LIGNE & QR CHAMBRE
// =========================================================================

export async function listPublicHotelProperties() {
  return runWithBypassRls(async () =>
    withTransaction(async (trx) => {
      const restaurants = (await trx('restaurants')
        .whereIn('status', ['ACTIVE', 'TRIAL'])
        .whereNull('deleted_at')
        .orderBy('name', 'asc')) as Record<string, unknown>[];

      const results: Array<{
        restaurantId: string;
        slug: string;
        hotelName: string;
        city: string;
        address: string;
        phone: string;
        starRating: number;
        defaultCheckInTime: string;
        defaultCheckOutTime: string;
        cancellationPolicy: string;
        cityTaxPerNightXof: number;
        roomTypesCount: number;
        totalRooms: number;
        minRateXof: number;
        roomTypeNames: string[];
      }> = [];

      for (const rest of restaurants) {
        const rid = String(rest.id);
        const roomTypes = (await trx('hotel_room_types')
          .where({ restaurant_id: rid, active: 1 })
          .orderBy('base_rate_xof', 'asc')) as Record<string, unknown>[];
        if (roomTypes.length === 0) continue;

        const rooms = (await trx('hotel_rooms')
          .where({ restaurant_id: rid, active: 1 })
          .whereNotIn('status', ['MAINTENANCE', 'DIRTY', 'CLEANING', 'INSPECTION'])) as Record<string, unknown>[];
        if (rooms.length === 0) continue;

        const settings = await getHotelSettings(rid);
        const validTypeIds = new Set(rooms.map((r) => String(r.room_type_id)));
        const bookableTypes = roomTypes.filter((rt) => validTypeIds.has(String(rt.id)));
        if (bookableTypes.length === 0) continue;

        const minRateXof = Math.min(
          ...bookableTypes.map((rt) => Math.round(Number(rt.base_rate_xof || 0))),
        );

        results.push({
          restaurantId: rid,
          slug: String(rest.slug),
          hotelName: settings.hotelName || String(rest.name),
          city: String(rest.city || ''),
          address: settings.hotelAddress || String(rest.address || ''),
          phone: settings.hotelPhone || String(rest.phone || ''),
          starRating: settings.starRating,
          defaultCheckInTime: settings.defaultCheckInTime,
          defaultCheckOutTime: settings.defaultCheckOutTime,
          cancellationPolicy: settings.cancellationPolicy,
          cityTaxPerNightXof: settings.cityTaxPerNightXof,
          roomTypesCount: bookableTypes.length,
          totalRooms: rooms.length,
          minRateXof,
          roomTypeNames: bookableTypes.slice(0, 4).map((rt) => String(rt.name)),
        });
      }

      return results;
    }),
  );
}

export async function getPublicHotelContext(
  slug: string,
  dateRange?: { checkInDate?: string; checkOutDate?: string },
) {
  return withTransaction(async (trx) => {
    const rest = (await trx('restaurants')
      .where({ slug })
      .whereIn('status', ['ACTIVE', 'TRIAL'])
      .whereNull('deleted_at')
      .first()) as Record<string, unknown> | undefined;
    if (!rest) return null;
    const rid = String(rest.id);
    const settings = await getHotelSettings(rid);
    const roomTypes = (await trx('hotel_room_types')
      .where({ restaurant_id: rid, active: 1 })
      .orderBy('base_rate_xof', 'asc')) as Record<string, unknown>[];
    const rooms = (await trx('hotel_rooms')
      .where({ restaurant_id: rid, active: 1 })
      .whereNotIn('status', ['MAINTENANCE', 'DIRTY', 'CLEANING', 'INSPECTION'])) as Record<string, unknown>[];

    const hasValidRange = Boolean(
      dateRange?.checkInDate &&
        dateRange?.checkOutDate &&
        dateRange.checkOutDate > dateRange.checkInDate,
    );
    const busyRoomIds = new Set<string>();
    if (hasValidRange && dateRange?.checkInDate && dateRange?.checkOutDate) {
      const overlapping = (await trx('hotel_stays')
        .where({ restaurant_id: rid })
        .whereIn('status', ['RESERVED', 'CHECKED_IN'])
        .andWhere('check_in_date', '<', dateRange.checkOutDate)
        .andWhere('check_out_date', '>', dateRange.checkInDate)
        .select('room_id')) as Array<{ room_id: string }>;
      for (const row of overlapping) {
        busyRoomIds.add(String(row.room_id));
      }
      const hasBlocksTable = await trx.schema.hasTable('hotel_room_blocks');
      if (hasBlocksTable) {
        const blocks = (await trx('hotel_room_blocks')
          .where({ restaurant_id: rid, status: 'ACTIVE' })
          .andWhere('start_date', '<', dateRange.checkOutDate)
          .andWhere('end_date', '>', dateRange.checkInDate)
          .select('room_id')) as Array<{ room_id: string }>;
        for (const b of blocks) {
          busyRoomIds.add(String(b.room_id));
        }
      }
    }

    return {
      restaurantId: rid,
      slug: String(rest.slug),
      hotelName: settings.hotelName || String(rest.name),
      city: String(rest.city || ''),
      phone: settings.hotelPhone || String(rest.phone || ''),
      email: settings.hotelEmail || String(rest.email || ''),
      address: settings.hotelAddress || String(rest.address || ''),
      starRating: settings.starRating,
      defaultCheckInTime: settings.defaultCheckInTime,
      defaultCheckOutTime: settings.defaultCheckOutTime,
      cancellationPolicy: settings.cancellationPolicy,
      cityTaxPerNightXof: settings.cityTaxPerNightXof,
      acceptedPaymentMethods: settings.acceptedPaymentMethods,
      roomTypes: roomTypes.map((rt) => {
        let amenities: string[] = [];
        try {
          const parsed = JSON.parse(String(rt.amenities_json || '[]'));
          if (Array.isArray(parsed)) amenities = parsed.map(String);
        } catch {
          amenities = [];
        }
        const matchingRooms = rooms.filter(
          (r) => String(r.room_type_id) === String(rt.id),
        );
        const availableRooms = hasValidRange
          ? matchingRooms.filter((r) => !busyRoomIds.has(String(r.id))).length
          : matchingRooms.length;
        return {
          id: String(rt.id),
          name: String(rt.name),
          code: String(rt.code || ''),
          description: String(rt.description || ''),
          baseRateXof: Math.round(Number(rt.base_rate_xof || 0)),
          capacityAdults: Number(rt.capacity_adults || 2),
          capacityChildren: Number(rt.capacity_children || 0),
          amenities,
          totalRooms: matchingRooms.length,
          availableRooms,
        };
      }),
    };
  });
}

export async function createPublicHotelBooking(
  slug: string,
  input: {
    roomTypeId: string;
    guestName: string;
    guestPhone: string;
    guestEmail?: string;
    adults: number;
    children: number;
    checkInDate: string;
    checkOutDate: string;
    boardPlan?: 'RO' | 'BB' | 'HB' | 'FB';
    promoCode?: string;
    notes?: string;
  },
) {
  assertValidStayDates(input.checkInDate, input.checkOutDate);
  const todayIso = new Date().toISOString().slice(0, 10);
  if (input.checkInDate < todayIso) {
    throw new AppError(400, 'La date d’arrivée ne peut pas être antérieure à aujourd’hui.');
  }

  const ctx = await getPublicHotelContext(slug);
  if (!ctx) throw new AppError(404, 'Établissement introuvable.');
  const rid = ctx.restaurantId;

  const selectedType = ctx.roomTypes.find((rt) => rt.id === input.roomTypeId);
  if (!selectedType) {
    throw new AppError(404, 'Catégorie de chambre introuvable pour cet établissement.');
  }

  const stayId = newId('hst');
  const reference = `WEB-${Date.now().toString(36).toUpperCase().slice(-6)}`;
  const now = new Date().toISOString();

  let bookingResult!: {
    chosenRoom: Record<string, unknown>;
    quote: Awaited<ReturnType<typeof computeStayPriceQuoteInTrx>>;
  };

  try {
    bookingResult = await withTransaction(async (trx: Knex.Transaction) => {
      const candidateRooms = (await trx('hotel_rooms')
        .where({ restaurant_id: rid, room_type_id: input.roomTypeId, active: 1 })
        .whereNotIn('status', ['MAINTENANCE', 'DIRTY', 'CLEANING', 'INSPECTION'])
        .orderBy('number', 'asc')) as Record<string, unknown>[];

      let availableRoom: Record<string, unknown> | undefined;
      for (const r of candidateRooms) {
        try {
          await assertNoRoomOverlapOrBlock(trx, rid, {
            roomId: String(r.id),
            checkInDate: input.checkInDate,
            checkOutDate: input.checkOutDate,
          });
          availableRoom = r;
          break;
        } catch {
          continue;
        }
      }
      if (!availableRoom) {
        throw new AppError(
          409,
          'Aucune chambre disponible pour ces dates sur cette catégorie.',
        );
      }

      const quote = await computeStayPriceQuoteInTrx(
        trx,
        rid,
        {
          roomTypeId: input.roomTypeId,
          checkInDate: input.checkInDate,
          checkOutDate: input.checkOutDate,
          promoCode: input.promoCode,
        },
        { enforceOverrideRbac: false },
      );

      const resolvedGuest = await resolveOrCreateGuestForStayInTrx(trx, rid, {
        fullName: input.guestName.trim(),
        phone: input.guestPhone.trim(),
        email: (input.guestEmail || '').trim(),
        now,
        sourceNote: 'Fiche créée automatiquement depuis la réservation en ligne.',
      });
      if (resolvedGuest.blacklisted) {
        throw new AppError(
          403,
          'Votre réservation en ligne ne peut pas être finalisée pour le moment. Veuillez contacter la réception.',
        );
      }

      await trx('hotel_stays').insert({
        id: stayId,
        restaurant_id: rid,
        room_id: String(availableRoom.id),
        room_type_id: input.roomTypeId,
        guest_id: resolvedGuest.guestId,
        reference,
        guest_name: input.guestName.trim(),
        guest_phone: input.guestPhone.trim(),
        guest_email: (input.guestEmail || '').trim(),
        guest_id_type: '',
        guest_id_number: '',
        adults: input.adults,
        children: input.children,
        check_in_date: input.checkInDate,
        check_out_date: input.checkOutDate,
        actual_check_in_at: null,
        actual_check_out_at: null,
        ...buildPricingColumnValues(quote),
        status: 'RESERVED',
        source: 'ONLINE',
        board_plan: input.boardPlan || 'RO',
        promo_code: quote.promoCode,
        notes: (input.notes || '').trim(),
        total_charges_xof: quote.grandTotalXof,
        total_paid_xof: 0,
        created_by_user_id: null,
        created_at: now,
        updated_at: now,
      });

      await syncStayPricingFolioLines(
        trx,
        rid,
        stayId,
        quote,
        String(availableRoom.number),
        null,
        now,
      );

      await trx('hotel_messages').insert({
        id: newId('hmg'),
        restaurant_id: rid,
        stay_id: stayId,
        channel: 'WHATSAPP',
        event_type: 'BOOKING_CONFIRM',
        recipient: input.guestPhone.trim(),
        subject: `Confirmation ${reference}`,
        body: `Bonjour ${input.guestName.trim()}, votre réservation ${reference} (${input.checkInDate} → ${input.checkOutDate}) à ${ctx.hotelName} est confirmée. Montant total TTC + taxes : ${quote.grandTotalXof} FCFA.`,
        status: 'LOGGED',
        created_at: now,
      });

      return { chosenRoom: availableRoom, quote };
    });
  } catch (err) {
    throw mapBookingDbError(err);
  }

  broadcastRestaurantEvent(rid, 'hotel:updated', { scope: 'online_booking', id: stayId });
  return {
    id: stayId,
    reference,
    roomNumber: String(bookingResult.chosenRoom.number),
    roomTypeName: selectedType.name,
    checkInDate: input.checkInDate,
    checkOutDate: input.checkOutDate,
    nightsCount: bookingResult.quote.nightsCount,
    totalXof: bookingResult.quote.roomTotalXof,
    cityTaxTotalXof: bookingResult.quote.cityTaxTotalXof,
    grandTotalXof: bookingResult.quote.grandTotalXof,
    discountXof: bookingResult.quote.discountXof,
    hotelName: ctx.hotelName,
    slug: ctx.slug,
  };
}
