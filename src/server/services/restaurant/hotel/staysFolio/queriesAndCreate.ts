import crypto from 'node:crypto';
import type { Knex } from 'knex';
import { type AuthContext, recordAudit } from '../../../../auth.ts';
import { withTransaction } from '../../../../knex.ts';
import { broadcastRestaurantEvent } from '../../../../ws.ts';
import { AppError } from '../../../errors.ts';
import { assertTenantId } from '../../shared.ts';
import { assertQuotaAvailableInTrx } from '../../../saasBillingService.ts';
import {
  assertNoRoomOverlapOrBlock,
  assertStayEditable,
  assertStayTransition,
  assertValidStayDates,
  lockStayForUpdate,
  mapBookingDbError,
} from '../../hotelStayStateMachine.ts';
import {
  buildPricingColumnValues,
  computeStayPriceQuoteInTrx,
  syncStayPricingFolioLines,
} from '../../hotelPricingService.ts';
import {
  assertCompanyCreditLimitInTrx,
  assertGuestNotBlacklistedInTrx,
  awardStayLoyaltyPointsInTrx,
  encryptSensitiveField,
  maskIdNumber,
  triggerAutomaticNotification,
} from '../../hotelCrmService.ts';
import {
  newId,
  resolveOrCreateGuestForStayInTrx,
  todayIsoDate,
} from '../../hotelSharedUtils.ts';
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
} from '../../../../../shared/hotel.ts';

import { assertNoRoomOverlap, generateStayReference, mapFolioItemRow, mapPaymentRow, mapRoomRow, mapStayRow, recalcStayTotals, settleLinkedRestaurantOrdersIfPaid } from '../stayCore.ts';
import { listRooms } from '../roomsAndBlocks.ts';


export async function listStays(
  rid: string,
  filters: {
    status?: HotelStayStatus;
    search?: string;
    from?: string;
    to?: string;
  } = {},
): Promise<HotelStay[]> {
  assertTenantId(rid);
  return withTransaction(async (trx) => {
    let query = trx('hotel_stays as s')
      .leftJoin('hotel_rooms as r', 'r.id', 's.room_id')
      .leftJoin('hotel_room_types as rt', 'rt.id', 's.room_type_id')
      .where('s.restaurant_id', rid)
      .select(
        's.*',
        'r.number as room_number',
        'r.floor as room_floor',
        'r.status as room_status',
        'rt.name as room_type_name',
      )
      .orderBy('s.check_in_date', 'desc')
      .orderBy('s.created_at', 'desc');

    if (filters.status) {
      query = query.andWhere('s.status', filters.status);
    }
    if (filters.from) {
      query = query.andWhere('s.check_out_date', '>=', filters.from);
    }
    if (filters.to) {
      query = query.andWhere('s.check_in_date', '<=', filters.to);
    }
    if (filters.search) {
      const pattern = `%${filters.search.trim().toLowerCase()}%`;
      query = query.andWhere((qb) => {
        qb.whereRaw('LOWER(s.guest_name) LIKE ?', [pattern])
          .orWhereRaw('LOWER(s.reference) LIKE ?', [pattern])
          .orWhereRaw('LOWER(s.guest_phone) LIKE ?', [pattern])
          .orWhereRaw('LOWER(r.number) LIKE ?', [pattern]);
      });
    }

    const rows = (await query) as Array<Record<string, unknown>>;
    return rows.map(mapStayRow);
  });
}

export async function getStayDetail(
  rid: string,
  stayId: string,
): Promise<HotelStay> {
  assertTenantId(rid);
  return withTransaction(async (trx) => {
    const row = (await trx('hotel_stays as s')
      .leftJoin('hotel_rooms as r', 'r.id', 's.room_id')
      .leftJoin('hotel_room_types as rt', 'rt.id', 's.room_type_id')
      .where({ 's.id': stayId, 's.restaurant_id': rid })
      .select(
        's.*',
        'r.number as room_number',
        'r.floor as room_floor',
        'r.status as room_status',
        'rt.name as room_type_name',
      )
      .first()) as Record<string, unknown> | undefined;

    if (!row) throw new AppError(404, 'Séjour introuvable.');

    const [folioRows, paymentRows] = await Promise.all([
      trx('hotel_folio_items')
        .where({ restaurant_id: rid, stay_id: stayId })
        .orderBy('created_at', 'asc'),
      trx('hotel_payments')
        .where({ restaurant_id: rid, stay_id: stayId })
        .orderBy('created_at', 'asc'),
    ]);

    const stay = mapStayRow(row);
    stay.folioItems = (folioRows as Array<Record<string, unknown>>).map(mapFolioItemRow);
    stay.payments = (paymentRows as Array<Record<string, unknown>>).map(mapPaymentRow);
    return stay;
  });
}

export async function getStayHistory(
  rid: string,
  stayId: string,
): Promise<HotelStayHistoryEntry[]> {
  assertTenantId(rid);
  return withTransaction(async (trx) => {
    const stay = await trx('hotel_stays')
      .where({ id: stayId, restaurant_id: rid })
      .select('id')
      .first();
    if (!stay) throw new AppError(404, 'Séjour introuvable.');
    const rows = (await trx('audit_logs')
      .where({ restaurant_id: rid, target_type: 'HOTEL_STAY', target_id: stayId })
      .orderBy('created_at', 'desc')
      .limit(100)) as Array<Record<string, unknown>>;
    return rows.map((r) => ({
      id: String(r.id),
      action: String(r.action || ''),
      actorEmail: String(r.actor_email || ''),
      actorRole: String(r.actor_role || ''),
      details: String(r.details || ''),
      createdAt: String(r.created_at || ''),
    }));
  });
}

export async function createStay(
  rid: string,
  auth: AuthContext,
  input: {
    roomId: string;
    guestName: string;
    guestPhone?: string;
    guestEmail?: string;
    guestIdType?: string;
    guestIdNumber?: string;
    adults?: number;
    children?: number;
    checkInDate: string;
    checkOutDate: string;
    nightlyRateXof?: number;
    overrideNightlyRateXof?: number | null;
    manualDiscountXof?: number;
    manualDiscountReason?: string;
    source?: string;
    boardPlan?: 'RO' | 'BB' | 'HB' | 'FB';
    guestId?: string | null;
    companyId?: string | null;
    promoCode?: string;
    discountXof?: number;
    idempotencyKey?: string | null;
    groupReference?: string | null;
    notes?: string;
    checkInNow?: boolean;
    depositAmountXof?: number;
    depositMethod?: HotelPaymentMethod;
    allowBlacklistedOverride?: boolean;
    blacklistOverrideReason?: string;
    allowCreditLimitOverride?: boolean;
    creditLimitOverrideReason?: string;
  },
): Promise<HotelStay> {
  assertTenantId(rid);
  assertValidStayDates(input.checkInDate, input.checkOutDate);

  const cleanIdempotency = input.idempotencyKey
    ? String(input.idempotencyKey).trim().slice(0, 120)
    : null;
  let stayId = newId('hst');
  const now = new Date().toISOString();

  try {
    const existingIdempotentId = await withTransaction(async (trx) => {
      if (cleanIdempotency) {
        const existing = (await trx('hotel_stays')
          .where({ restaurant_id: rid, idempotency_key: cleanIdempotency })
          .select('id')
          .first()) as { id: string } | undefined;
        if (existing) return existing.id;
      }

      // Pre-FK tenant ownership & mandatory blacklist check
      let resolvedGuestName = input.guestName.trim();
      let resolvedGuestPhone = (input.guestPhone || '').trim();
      let resolvedGuestEmail = (input.guestEmail || '').trim();
      let resolvedGuestIdType = (input.guestIdType || '').trim();
      let resolvedGuestIdNumber = (input.guestIdNumber || '').trim();
      let resolvedCompanyId = input.companyId || null;
      let blacklistMeta = {
        overrideByUserId: null as string | null,
        overrideReason: '',
        overrideAt: null as string | null,
      };

      let resolvedGuestId = input.guestId || null;

      if (resolvedGuestId) {
        const blResult = await assertGuestNotBlacklistedInTrx(trx, rid, auth, resolvedGuestId, {
          allowBlacklistedOverride: input.allowBlacklistedOverride,
          blacklistOverrideReason: input.blacklistOverrideReason,
        });
        const g = blResult.guestRow;
        if (!resolvedGuestName) resolvedGuestName = String(g.full_name || '').trim();
        if (!resolvedGuestPhone) resolvedGuestPhone = String(g.phone || '').trim();
        if (!resolvedGuestEmail) resolvedGuestEmail = String(g.email || '').trim();
        if (!resolvedGuestIdType) resolvedGuestIdType = String(g.id_type || '').trim();
        if (!resolvedGuestIdNumber) {
          resolvedGuestIdNumber = String(g.id_number_masked || maskIdNumber(String(g.id_number || ''))).trim();
        } else if (
          !g.id_number_encrypted &&
          !resolvedGuestIdNumber.includes('••') &&
          !resolvedGuestIdNumber.includes('****')
        ) {
          await trx('hotel_guests')
            .where({ id: resolvedGuestId, restaurant_id: rid })
            .update({
              id_number: '',
              id_number_encrypted: encryptSensitiveField(resolvedGuestIdNumber),
              id_number_masked: maskIdNumber(resolvedGuestIdNumber),
              updated_at: now,
            });
        }
        if (!resolvedCompanyId && g.company_id) {
          resolvedCompanyId = String(g.company_id);
        }
        blacklistMeta = {
          overrideByUserId: blResult.overrideByUserId,
          overrideReason: blResult.overrideReason,
          overrideAt: blResult.overrideAt,
        };
      } else {
        const resolved = await resolveOrCreateGuestForStayInTrx(trx, rid, {
          fullName: resolvedGuestName,
          phone: resolvedGuestPhone,
          email: resolvedGuestEmail,
          idType: resolvedGuestIdType,
          idNumber: resolvedGuestIdNumber,
          companyId: resolvedCompanyId,
          now,
          sourceNote: 'Fiche créée automatiquement depuis une réservation.',
        });
        resolvedGuestId = resolved.guestId;
        if (resolvedGuestId) {
          const blResult = await assertGuestNotBlacklistedInTrx(trx, rid, auth, resolvedGuestId, {
            allowBlacklistedOverride: input.allowBlacklistedOverride,
            blacklistOverrideReason: input.blacklistOverrideReason,
          });
          blacklistMeta = {
            overrideByUserId: blResult.overrideByUserId,
            overrideReason: blResult.overrideReason,
            overrideAt: blResult.overrideAt,
          };
        }
      }

      const room = (await trx('hotel_rooms as r')
        .leftJoin('hotel_room_types as rt', 'rt.id', 'r.room_type_id')
        .where({ 'r.id': input.roomId, 'r.restaurant_id': rid })
        .select('r.*', 'rt.base_rate_xof', 'rt.name as room_type_name')
        .first()) as Record<string, unknown> | undefined;
      if (!room) throw new AppError(404, 'Chambre introuvable.');
      if (Number(room.active ?? 1) !== 1) {
        throw new AppError(409, 'Cette chambre est désactivée.');
      }
      const roomStatus = String(room.status);
      if (roomStatus === 'MAINTENANCE') {
        throw new AppError(409, 'Cette chambre est actuellement en maintenance.');
      }
      if (input.checkInNow && roomStatus !== 'AVAILABLE') {
        throw new AppError(
          409,
          `Check-in impossible : la chambre ${String(room.number)} n’est pas prête (${roomStatus}).`,
        );
      }

      await assertNoRoomOverlapOrBlock(trx, rid, {
        roomId: input.roomId,
        checkInDate: input.checkInDate,
        checkOutDate: input.checkOutDate,
      });

      const overrideRate =
        input.overrideNightlyRateXof !== undefined
          ? input.overrideNightlyRateXof
          : input.nightlyRateXof !== undefined
            ? input.nightlyRateXof
            : null;
      const manualDisc =
        input.manualDiscountXof !== undefined
          ? input.manualDiscountXof
          : input.discountXof !== undefined
            ? input.discountXof
            : 0;

      const quote = await computeStayPriceQuoteInTrx(
        trx,
        rid,
        {
          roomTypeId: String(room.room_type_id),
          checkInDate: input.checkInDate,
          checkOutDate: input.checkOutDate,
          promoCode: input.promoCode,
          companyId: resolvedCompanyId,
          overrideNightlyRateXof: overrideRate,
          manualDiscountXof: manualDisc,
          manualDiscountReason: input.manualDiscountReason,
        },
        { actor: auth, enforceOverrideRbac: true },
      );

      // Corporate credit-limit enforcement
      if (resolvedCompanyId) {
        const depositAmt = input.depositAmountXof && input.depositAmountXof > 0 ? Math.round(input.depositAmountXof) : 0;
        const additionalExposure = Math.max(0, quote.grandTotalXof - depositAmt);
        await assertCompanyCreditLimitInTrx(
          trx,
          rid,
          auth,
          resolvedCompanyId,
          additionalExposure,
          null,
          {
            allowCreditLimitOverride: input.allowCreditLimitOverride,
            creditLimitOverrideReason: input.creditLimitOverrideReason,
          },
        );
      }

      const status: HotelStayStatus = input.checkInNow ? 'CHECKED_IN' : 'RESERVED';
      const reference = await generateStayReference(trx, rid);
      const pricingCols = buildPricingColumnValues(quote);

      await trx('hotel_stays').insert({
        id: stayId,
        restaurant_id: rid,
        room_id: input.roomId,
        room_type_id: String(room.room_type_id),
        reference,
        guest_name: resolvedGuestName,
        guest_phone: resolvedGuestPhone,
        guest_email: resolvedGuestEmail,
        guest_id_type: resolvedGuestIdType,
        guest_id_number: maskIdNumber(resolvedGuestIdNumber),
        adults: input.adults ?? 1,
        children: input.children ?? 0,
        check_in_date: input.checkInDate,
        check_out_date: input.checkOutDate,
        actual_check_in_at: input.checkInNow ? now : null,
        actual_check_out_at: null,
        status,
        source: (input.source || 'DIRECT').trim().toUpperCase(),
        board_plan: (input.boardPlan || 'RO').trim().toUpperCase(),
        guest_id: resolvedGuestId,
        company_id: resolvedCompanyId,
        promo_code: quote.promoCode,
        idempotency_key: cleanIdempotency,
        group_reference: input.groupReference || null,
        cancellation_reason: '',
        notes: (input.notes || '').trim(),
        total_charges_xof: quote.grandTotalXof,
        total_paid_xof: 0,
        blacklist_override_by_user_id: blacklistMeta.overrideByUserId,
        blacklist_override_reason: blacklistMeta.overrideReason,
        blacklist_override_at: blacklistMeta.overrideAt,
        created_by_user_id: auth.userId,
        created_at: now,
        updated_at: now,
        ...pricingCols,
      });

      await syncStayPricingFolioLines(
        trx,
        rid,
        stayId,
        quote,
        String(room.number),
        auth.userId,
        now,
      );

      if (input.depositAmountXof && input.depositAmountXof > 0) {
        await trx('hotel_payments').insert({
          id: newId('hpy'),
          restaurant_id: rid,
          stay_id: stayId,
          amount_xof: Math.round(input.depositAmountXof),
          method: input.depositMethod || 'CASH',
          reference: `ACOMPTE-${reference}`,
          notes: 'Acompte à la réservation',
          received_by_user_id: auth.userId,
          created_at: now,
        });
      }

      if (input.checkInNow) {
        await trx('hotel_rooms')
          .where({ id: input.roomId, restaurant_id: rid })
          .update({ status: 'OCCUPIED', updated_at: now });
      }

      await recalcStayTotals(trx, rid, stayId);

      await triggerAutomaticNotification(trx, rid, input.checkInNow ? 'CHECK_IN_WELCOME' : 'BOOKING_CONFIRM', {
        guestId: resolvedGuestId,
        stayId,
        companyId: resolvedCompanyId,
        guestName: resolvedGuestName,
        guestEmail: resolvedGuestEmail,
        guestPhone: resolvedGuestPhone,
        reference,
        roomNumber: String(room.number),
        checkInDate: input.checkInDate,
        checkOutDate: input.checkOutDate,
      });

      // PII-free audit entry (no raw guest phone/email/ID number)
      await recordAudit(trx, {
        actorUserId: auth.userId,
        actorEmail: auth.email,
        actorRole: auth.role,
        restaurantId: rid,
        action: input.checkInNow ? 'HOTEL_STAY_CHECKED_IN' : 'HOTEL_STAY_CREATED',
        targetType: 'HOTEL_STAY',
        targetId: stayId,
        details: `${reference} · Chambre ${String(room.number)} · ${quote.grandTotalXof} XOF${blacklistMeta.overrideAt ? ' · Dérogation liste noire' : ''}`,
      });
      return null;
    });

    if (existingIdempotentId) {
      stayId = existingIdempotentId;
      return getStayDetail(rid, stayId);
    }
  } catch (err) {
    mapBookingDbError(err);
  }

  broadcastRestaurantEvent(rid, 'hotel:updated', { scope: 'stays', id: stayId });
  return getStayDetail(rid, stayId);
}

export async function createMultiRoomStay(
  rid: string,
  auth: AuthContext,
  input: {
    roomIds: string[];
    guestName: string;
    guestPhone?: string;
    guestEmail?: string;
    guestIdType?: string;
    guestIdNumber?: string;
    adults?: number;
    children?: number;
    checkInDate: string;
    checkOutDate: string;
    overrideNightlyRateXof?: number | null;
    manualDiscountXof?: number;
    manualDiscountReason?: string;
    source?: string;
    boardPlan?: 'RO' | 'BB' | 'HB' | 'FB';
    guestId?: string | null;
    companyId?: string | null;
    promoCode?: string;
    idempotencyKey?: string | null;
    notes?: string;
    depositAmountXof?: number;
    depositMethod?: HotelPaymentMethod;
    allowBlacklistedOverride?: boolean;
    blacklistOverrideReason?: string;
    allowCreditLimitOverride?: boolean;
    creditLimitOverrideReason?: string;
  },
): Promise<{ groupReference: string; stays: HotelStay[] }> {
  assertTenantId(rid);
  assertValidStayDates(input.checkInDate, input.checkOutDate);
  const uniqueRoomIds = Array.from(new Set(input.roomIds));
  if (uniqueRoomIds.length < 2) {
    throw new AppError(400, 'Veuillez sélectionner au moins 2 chambres distinctes.');
  }

  const groupReference = `GRP-${new Date().getUTCFullYear()}-${crypto
    .randomBytes(3)
    .toString('hex')
    .toUpperCase()}`;
  const now = new Date().toISOString();
  const baseKey = input.idempotencyKey ? String(input.idempotencyKey).trim().slice(0, 90) : null;
  const createdIds: string[] = [];

  try {
    await withTransaction(async (trx) => {
      if (baseKey) {
        const existingGroup = (await trx('hotel_stays')
          .where({ restaurant_id: rid })
          .andWhere('idempotency_key', 'like', `${baseKey}:%`)
          .select('id', 'group_reference')) as Array<{ id: string; group_reference: string | null }>;
        if (existingGroup.length > 0) {
          for (const g of existingGroup) createdIds.push(g.id);
          return;
        }
      }

      let resolvedGuestName = input.guestName.trim();
      let resolvedGuestPhone = (input.guestPhone || '').trim();
      let resolvedGuestEmail = (input.guestEmail || '').trim();
      let resolvedGuestIdType = (input.guestIdType || '').trim();
      let resolvedGuestIdNumber = (input.guestIdNumber || '').trim();
      let resolvedCompanyId = input.companyId || null;
      let blacklistMeta = {
        overrideByUserId: null as string | null,
        overrideReason: '',
        overrideAt: null as string | null,
      };

      let resolvedGuestId = input.guestId || null;

      if (resolvedGuestId) {
        const blResult = await assertGuestNotBlacklistedInTrx(trx, rid, auth, resolvedGuestId, {
          allowBlacklistedOverride: input.allowBlacklistedOverride,
          blacklistOverrideReason: input.blacklistOverrideReason,
          stayReferenceHint: groupReference,
        });
        const g = blResult.guestRow;
        if (!resolvedGuestName) resolvedGuestName = String(g.full_name || '').trim();
        if (!resolvedGuestPhone) resolvedGuestPhone = String(g.phone || '').trim();
        if (!resolvedGuestEmail) resolvedGuestEmail = String(g.email || '').trim();
        if (!resolvedGuestIdType) resolvedGuestIdType = String(g.id_type || '').trim();
        if (!resolvedGuestIdNumber) {
          resolvedGuestIdNumber = String(g.id_number_masked || maskIdNumber(String(g.id_number || ''))).trim();
        } else if (
          !g.id_number_encrypted &&
          !resolvedGuestIdNumber.includes('••') &&
          !resolvedGuestIdNumber.includes('****')
        ) {
          await trx('hotel_guests')
            .where({ id: resolvedGuestId, restaurant_id: rid })
            .update({
              id_number: '',
              id_number_encrypted: encryptSensitiveField(resolvedGuestIdNumber),
              id_number_masked: maskIdNumber(resolvedGuestIdNumber),
              updated_at: now,
            });
        }
        if (!resolvedCompanyId && g.company_id) {
          resolvedCompanyId = String(g.company_id);
        }
        blacklistMeta = {
          overrideByUserId: blResult.overrideByUserId,
          overrideReason: blResult.overrideReason,
          overrideAt: blResult.overrideAt,
        };
      } else {
        const resolved = await resolveOrCreateGuestForStayInTrx(trx, rid, {
          fullName: resolvedGuestName,
          phone: resolvedGuestPhone,
          email: resolvedGuestEmail,
          idType: resolvedGuestIdType,
          idNumber: resolvedGuestIdNumber,
          companyId: resolvedCompanyId,
          now,
          sourceNote: 'Fiche créée automatiquement depuis une réservation groupe.',
        });
        resolvedGuestId = resolved.guestId;
        if (resolvedGuestId) {
          const blResult = await assertGuestNotBlacklistedInTrx(trx, rid, auth, resolvedGuestId, {
            allowBlacklistedOverride: input.allowBlacklistedOverride,
            blacklistOverrideReason: input.blacklistOverrideReason,
            stayReferenceHint: groupReference,
          });
          blacklistMeta = {
            overrideByUserId: blResult.overrideByUserId,
            overrideReason: blResult.overrideReason,
            overrideAt: blResult.overrideAt,
          };
        }
      }

      const perRoomDeposit =
        input.depositAmountXof && input.depositAmountXof > 0
          ? Math.floor(input.depositAmountXof / uniqueRoomIds.length)
          : 0;
      const depositRemainder =
        input.depositAmountXof && input.depositAmountXof > 0
          ? Math.round(input.depositAmountXof) - perRoomDeposit * uniqueRoomIds.length
          : 0;

      const prepared: Array<{ room: Record<string, unknown>; quote: Awaited<ReturnType<typeof computeStayPriceQuoteInTrx>>; idx: number }> = [];
      for (let idx = 0; idx < uniqueRoomIds.length; idx += 1) {
        const roomId = uniqueRoomIds[idx];
        const room = (await trx('hotel_rooms as r')
          .leftJoin('hotel_room_types as rt', 'rt.id', 'r.room_type_id')
          .where({ 'r.id': roomId, 'r.restaurant_id': rid })
          .select('r.*', 'rt.base_rate_xof', 'rt.name as room_type_name')
          .first()) as Record<string, unknown> | undefined;
        if (!room) throw new AppError(404, `Chambre introuvable (${roomId}).`);
        if (Number(room.active ?? 1) !== 1 || String(room.status) === 'MAINTENANCE') {
          throw new AppError(409, `Chambre ${String(room.number)} indisponible ou en maintenance.`);
        }

        await assertNoRoomOverlapOrBlock(trx, rid, {
          roomId,
          checkInDate: input.checkInDate,
          checkOutDate: input.checkOutDate,
        });

        const quote = await computeStayPriceQuoteInTrx(
          trx,
          rid,
          {
            roomTypeId: String(room.room_type_id),
            checkInDate: input.checkInDate,
            checkOutDate: input.checkOutDate,
            promoCode: input.promoCode,
            companyId: resolvedCompanyId,
            overrideNightlyRateXof: input.overrideNightlyRateXof ?? null,
            manualDiscountXof: idx === 0 ? input.manualDiscountXof || 0 : 0,
            manualDiscountReason: input.manualDiscountReason,
          },
          { actor: auth, enforceOverrideRbac: true },
        );
        prepared.push({ room, quote, idx });
      }

      if (resolvedCompanyId) {
        const totalGroupCharges = prepared.reduce((sum, p) => sum + p.quote.grandTotalXof, 0);
        const totalDeposit = input.depositAmountXof && input.depositAmountXof > 0 ? Math.round(input.depositAmountXof) : 0;
        await assertCompanyCreditLimitInTrx(
          trx,
          rid,
          auth,
          resolvedCompanyId,
          Math.max(0, totalGroupCharges - totalDeposit),
          null,
          {
            allowCreditLimitOverride: input.allowCreditLimitOverride,
            creditLimitOverrideReason: input.creditLimitOverrideReason,
          },
        );
      }

      for (const { room, quote, idx } of prepared) {
        const roomId = String(room.id);
        const stayId = newId('hst');
        const reference = await generateStayReference(trx, rid);
        const pricingCols = buildPricingColumnValues(quote);
        createdIds.push(stayId);

        await trx('hotel_stays').insert({
          id: stayId,
          restaurant_id: rid,
          room_id: roomId,
          room_type_id: String(room.room_type_id),
          reference,
          guest_name: resolvedGuestName,
          guest_phone: resolvedGuestPhone,
          guest_email: resolvedGuestEmail,
          guest_id_type: resolvedGuestIdType,
          guest_id_number: maskIdNumber(resolvedGuestIdNumber),
          adults: input.adults ?? 1,
          children: input.children ?? 0,
          check_in_date: input.checkInDate,
          check_out_date: input.checkOutDate,
          actual_check_in_at: null,
          actual_check_out_at: null,
          status: 'RESERVED',
          source: (input.source || 'DIRECT').trim().toUpperCase(),
          board_plan: (input.boardPlan || 'RO').trim().toUpperCase(),
          guest_id: resolvedGuestId,
          company_id: resolvedCompanyId,
          promo_code: quote.promoCode,
          idempotency_key: baseKey ? `${baseKey}:${idx}` : null,
          group_reference: groupReference,
          cancellation_reason: '',
          notes: (input.notes || '').trim(),
          total_charges_xof: quote.grandTotalXof,
          total_paid_xof: 0,
          blacklist_override_by_user_id: blacklistMeta.overrideByUserId,
          blacklist_override_reason: blacklistMeta.overrideReason,
          blacklist_override_at: blacklistMeta.overrideAt,
          created_by_user_id: auth.userId,
          created_at: now,
          updated_at: now,
          ...pricingCols,
        });

        await syncStayPricingFolioLines(
          trx,
          rid,
          stayId,
          quote,
          String(room.number),
          auth.userId,
          now,
        );

        const roomDeposit = perRoomDeposit + (idx === 0 ? depositRemainder : 0);
        if (roomDeposit > 0) {
          await trx('hotel_payments').insert({
            id: newId('hpy'),
            restaurant_id: rid,
            stay_id: stayId,
            amount_xof: roomDeposit,
            method: input.depositMethod || 'CASH',
            reference: `ACOMPTE-${groupReference}`,
            notes: `Acompte groupe multi-chambres (${groupReference})`,
            received_by_user_id: auth.userId,
            created_at: now,
          });
        }

        await recalcStayTotals(trx, rid, stayId);
        await recordAudit(trx, {
          actorUserId: auth.userId,
          actorEmail: auth.email,
          actorRole: auth.role,
          restaurantId: rid,
          action: 'HOTEL_STAY_CREATED',
          targetType: 'HOTEL_STAY',
          targetId: stayId,
          details: `${reference} (Groupe ${groupReference}) · Chambre ${String(room.number)}`,
        });
      }
    });
  } catch (err) {
    mapBookingDbError(err);
  }

  broadcastRestaurantEvent(rid, 'hotel:updated', { scope: 'stays', id: groupReference });
  const stays = await Promise.all(createdIds.map((id) => getStayDetail(rid, id)));
  return {
    groupReference: stays[0]?.groupReference || groupReference,
    stays,
  };
}

