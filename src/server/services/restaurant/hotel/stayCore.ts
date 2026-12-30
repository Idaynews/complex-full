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

function parseAmenities(raw: unknown): string[] {
  if (Array.isArray(raw)) return raw.filter((v): v is string => typeof v === 'string');
  if (typeof raw === 'string' && raw.trim()) {
    try {
      const parsed = JSON.parse(raw);
      return Array.isArray(parsed)
        ? parsed.filter((v): v is string => typeof v === 'string')
        : [];
    } catch {
      return [];
    }
  }
  return [];
}

export function mapRoomTypeRow(row: Record<string, unknown>): HotelRoomType {
  return {
    id: String(row.id),
    restaurantId: String(row.restaurant_id),
    name: String(row.name),
    code: String(row.code || ''),
    description: String(row.description || ''),
    baseRateXof: Number(row.base_rate_xof || 0),
    capacityAdults: Number(row.capacity_adults || 2),
    capacityChildren: Number(row.capacity_children || 0),
    amenities: parseAmenities(row.amenities_json),
    active: Number(row.active ?? 1) === 1,
    roomsCount: row.rooms_count !== undefined ? Number(row.rooms_count) : undefined,
    availableRoomsCount:
      row.available_rooms_count !== undefined
        ? Number(row.available_rooms_count)
        : undefined,
    createdAt: String(row.created_at || ''),
    updatedAt: String(row.updated_at || ''),
  };
}

export function mapRoomRow(row: Record<string, unknown>): HotelRoom {
  return {
    id: String(row.id),
    restaurantId: String(row.restaurant_id),
    roomTypeId: String(row.room_type_id),
    roomTypeName: row.room_type_name ? String(row.room_type_name) : undefined,
    roomTypeCode: row.room_type_code ? String(row.room_type_code) : undefined,
    baseRateXof: row.base_rate_xof !== undefined ? Number(row.base_rate_xof) : undefined,
    number: String(row.number),
    floor: String(row.floor || 'RDC'),
    status: String(row.status || 'AVAILABLE') as HotelRoomStatus,
    housekeepingNote: String(row.housekeeping_note || ''),
    lastCleanedAt: row.last_cleaned_at ? String(row.last_cleaned_at) : null,
    lastInspectedAt: row.last_inspected_at ? String(row.last_inspected_at) : null,
    lastInspectedBy: row.last_inspected_by ? String(row.last_inspected_by) : '',
    active: Number(row.active ?? 1) === 1,
    currentStayId: row.current_stay_id ? String(row.current_stay_id) : null,
    currentGuestName: row.current_guest_name ? String(row.current_guest_name) : null,
    currentCheckOutDate: row.current_check_out_date
      ? String(row.current_check_out_date)
      : null,
    createdAt: String(row.created_at || ''),
    updatedAt: String(row.updated_at || ''),
  };
}

export function mapFolioItemRow(row: Record<string, unknown>): HotelFolioItem {
  return {
    id: String(row.id),
    restaurantId: String(row.restaurant_id),
    stayId: String(row.stay_id),
    category: String(row.category || 'OTHER') as HotelFolioCategory,
    description: String(row.description),
    quantity: Number(row.quantity || 1),
    unitPriceXof: Number(row.unit_price_xof || 0),
    totalXof: Number(row.total_xof || 0),
    linkedOrderId: row.linked_order_id ? String(row.linked_order_id) : null,
    postedByUserId: row.posted_by_user_id ? String(row.posted_by_user_id) : null,
    signatureDataUrl: row.signature_data_url ? String(row.signature_data_url) : null,
    signedByName: row.signed_by_name ? String(row.signed_by_name) : null,
    signedAt: row.signed_at ? String(row.signed_at) : null,
    createdAt: String(row.created_at || ''),
  };
}

export function mapPaymentRow(row: Record<string, unknown>): HotelPayment {
  return {
    id: String(row.id),
    restaurantId: String(row.restaurant_id),
    stayId: String(row.stay_id),
    amountXof: Number(row.amount_xof || 0),
    method: String(row.method || 'CASH') as HotelPaymentMethod,
    reference: String(row.reference || ''),
    notes: String(row.notes || ''),
    receivedByUserId: row.received_by_user_id ? String(row.received_by_user_id) : null,
    createdAt: String(row.created_at || ''),
  };
}

export function mapStayRow(row: Record<string, unknown>): HotelStay {
  const totalChargesXof = Number(row.total_charges_xof || 0);
  const totalPaidXof = Number(row.total_paid_xof || 0);
  return {
    id: String(row.id),
    restaurantId: String(row.restaurant_id),
    roomId: String(row.room_id),
    roomNumber: row.room_number ? String(row.room_number) : undefined,
    roomFloor: row.room_floor ? String(row.room_floor) : undefined,
    roomStatus: row.room_status ? (String(row.room_status) as HotelRoomStatus) : undefined,
    roomTypeId: String(row.room_type_id),
    roomTypeName: row.room_type_name ? String(row.room_type_name) : undefined,
    reference: String(row.reference),
    guestName: String(row.guest_name),
    guestPhone: String(row.guest_phone || ''),
    guestEmail: String(row.guest_email || ''),
    guestIdType: String(row.guest_id_type || ''),
    guestIdNumber: String(row.guest_id_number || ''),
    adults: Number(row.adults || 1),
    children: Number(row.children || 0),
    checkInDate: String(row.check_in_date),
    checkOutDate: String(row.check_out_date),
    actualCheckInAt: row.actual_check_in_at ? String(row.actual_check_in_at) : null,
    actualCheckOutAt: row.actual_check_out_at ? String(row.actual_check_out_at) : null,
    nightlyRateXof: Number(row.nightly_rate_xof || 0),
    nightsCount: Number(row.nights_count || 1),
    status: String(row.status || 'RESERVED') as HotelStayStatus,
    source: String(row.source || 'DIRECT'),
    boardPlan: (row.board_plan ? String(row.board_plan) : 'RO') as 'RO' | 'BB' | 'HB' | 'FB',
    guestId: row.guest_id ? String(row.guest_id) : null,
    companyId: row.company_id ? String(row.company_id) : null,
    promoCode: row.promo_code ? String(row.promo_code) : '',
    discountXof: Math.round(Number(row.discount_xof || 0)),
    baseSubtotalXof: Math.round(Number(row.base_subtotal_xof || 0)),
    surchargeXof: Math.round(Number(row.surcharge_xof || 0)),
    roomTotalXof: Math.round(Number(row.room_total_xof || 0)),
    cityTaxTotalXof: Math.round(Number(row.city_tax_total_xof || 0)),
    vatRatePercent: Number(row.vat_rate_percent ?? 18),
    vatAmountXof: Math.round(Number(row.vat_amount_xof || 0)),
    pricingSnapshotJson: row.pricing_snapshot_json ? String(row.pricing_snapshot_json) : '{}',
    idempotencyKey: row.idempotency_key ? String(row.idempotency_key) : null,
    cancellationReason: row.cancellation_reason ? String(row.cancellation_reason) : '',
    groupReference: row.group_reference ? String(row.group_reference) : null,
    cancelledAt: row.cancelled_at ? String(row.cancelled_at) : null,
    cancelledByUserId: row.cancelled_by_user_id ? String(row.cancelled_by_user_id) : null,
    notes: String(row.notes || ''),
    totalChargesXof,
    totalPaidXof,
    balanceDueXof: Math.max(0, totalChargesXof - totalPaidXof),
    blacklistOverrideByUserId: row.blacklist_override_by_user_id
      ? String(row.blacklist_override_by_user_id)
      : null,
    blacklistOverrideReason: row.blacklist_override_reason
      ? String(row.blacklist_override_reason)
      : '',
    blacklistOverrideAt: row.blacklist_override_at ? String(row.blacklist_override_at) : null,
    createdByUserId: row.created_by_user_id ? String(row.created_by_user_id) : null,
    createdAt: String(row.created_at || ''),
    updatedAt: String(row.updated_at || ''),
  };
}

export async function recalcStayTotals(
  trx: Knex.Transaction,
  rid: string,
  stayId: string,
): Promise<{ totalChargesXof: number; totalPaidXof: number; balanceDueXof: number }> {
  const chargesRow = await trx('hotel_folio_items')
    .where({ restaurant_id: rid, stay_id: stayId })
    .sum<{ total: string | number | null }[]>('total_xof as total')
    .first();
  const paymentsRow = await trx('hotel_payments')
    .where({ restaurant_id: rid, stay_id: stayId })
    .sum<{ total: string | number | null }[]>('amount_xof as total')
    .first();

  const totalChargesXof = Math.round(Number(chargesRow?.total || 0));
  const totalPaidXof = Math.round(Number(paymentsRow?.total || 0));
  const balanceDueXof = Math.max(0, totalChargesXof - totalPaidXof);

  await trx('hotel_stays')
    .where({ id: stayId, restaurant_id: rid })
    .update({
      total_charges_xof: totalChargesXof,
      total_paid_xof: totalPaidXof,
      updated_at: new Date().toISOString(),
    });

  return { totalChargesXof, totalPaidXof, balanceDueXof };
}

export async function settleLinkedRestaurantOrdersIfPaid(
  trx: Knex.Transaction,
  rid: string,
  auth: AuthContext,
  stayId: string,
  stayReference: string,
  balanceDueXof: number,
  now: string,
): Promise<string[]> {
  if (balanceDueXof > 0) return [];
  const linkedOrders = (await trx('orders')
    .where({ restaurant_id: rid, hotel_stay_id: stayId })
    .andWhere('hotel_charge_status', 'CHARGED_TO_ROOM')
    .select('id', 'total_xof', 'paid_xof', 'order_number')) as Array<Record<string, unknown>>;

  const settledIds: string[] = [];
  for (const ord of linkedOrders) {
    const orderId = String(ord.id);
    const totalXof = Math.round(Number(ord.total_xof || 0));
    const alreadyPaidXof = Math.round(Number(ord.paid_xof || 0));
    const remaining = Math.max(0, totalXof - alreadyPaidXof);

    await trx('orders')
      .where({ id: orderId, restaurant_id: rid })
      .update({
        hotel_charge_status: 'SETTLED_BY_HOTEL',
        paid_xof: totalXof,
        updated_at: now,
      });

    if (remaining > 0) {
      const ref = `HOTEL-${stayReference}`;
      const existingTrace = await trx('payments')
        .where({ restaurant_id: rid, order_id: orderId, method: 'HOTEL_TRANSFER', reference: ref })
        .first();
      if (!existingTrace) {
        await trx('payments').insert({
          id: newId('pay'),
          restaurant_id: rid,
          order_id: orderId,
          amount_xof: remaining,
          method: 'HOTEL_TRANSFER',
          status: 'PAID',
          mode: 'LIVE',
          reference: ref,
          created_by_user_id: auth.userId,
          created_at: now,
          currency: 'XOF',
          provider: 'HOTEL_PMS',
          refunded_amount_xof: 0,
          refund_reason: '',
          confirmed_at: now,
          updated_at: now,
        });
      }
    }

    await recordAudit(trx, {
      actorUserId: auth.userId,
      actorEmail: auth.email,
      actorRole: auth.role,
      restaurantId: rid,
      action: 'HOTEL_RESTAURANT_ORDER_SETTLED',
      targetType: 'ORDER',
      targetId: orderId,
      details: `Commande ${String(ord.order_number || orderId)} réglée via séjour ${stayReference} (${remaining} XOF)`,
    });
    settledIds.push(orderId);
  }
  return settledIds;
}

export async function assertNoRoomOverlap(
  trx: Knex.Transaction,
  rid: string,
  roomId: string,
  checkInDate: string,
  checkOutDate: string,
  excludeStayId?: string,
): Promise<void> {
  return assertNoRoomOverlapOrBlock(trx, rid, {
    roomId,
    checkInDate,
    checkOutDate,
    excludeStayId,
  });
}

export async function generateStayReference(
  trx: Knex.Transaction,
  rid: string,
): Promise<string> {
  const year = new Date().getUTCFullYear();
  const suffix = crypto.randomBytes(3).toString('hex').toUpperCase();
  const candidate = `HTL-${year}-${suffix}`;
  const existing = await trx('hotel_stays')
    .where({ restaurant_id: rid, reference: candidate })
    .first();
  if (!existing) return candidate;
  return `HTL-${year}-${Date.now().toString(36).toUpperCase().slice(-6)}`;
}

// =========================================================================
// TYPES DE CHAMBRES
// =========================================================================
