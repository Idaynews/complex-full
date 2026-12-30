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

import { assertNoRoomOverlap, generateStayReference, mapFolioItemRow, mapPaymentRow, mapRoomRow, mapStayRow, recalcStayTotals, settleLinkedRestaurantOrdersIfPaid } from './stayCore.ts';
import { listRooms } from './roomsAndBlocks.ts';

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

export async function updateStay(
  rid: string,
  auth: AuthContext,
  stayId: string,
  input: {
    roomId?: string;
    guestName?: string;
    guestPhone?: string;
    guestEmail?: string;
    guestIdType?: string;
    guestIdNumber?: string;
    adults?: number;
    children?: number;
    checkInDate?: string;
    checkOutDate?: string;
    nightlyRateXof?: number;
    overrideNightlyRateXof?: number | null;
    manualDiscountXof?: number;
    manualDiscountReason?: string;
    promoCode?: string;
    boardPlan?: 'RO' | 'BB' | 'HB' | 'FB';
    guestId?: string | null;
    companyId?: string | null;
    notes?: string;
    allowBlacklistedOverride?: boolean;
    blacklistOverrideReason?: string;
    allowCreditLimitOverride?: boolean;
    creditLimitOverrideReason?: string;
  },
): Promise<HotelStay> {
  assertTenantId(rid);
  const now = new Date().toISOString();

  try {
    await withTransaction(async (trx) => {
      const existing = await lockStayForUpdate(trx, rid, stayId);
      if (!existing) throw new AppError(404, 'Séjour introuvable.');

      const currentStatus = String(existing.status) as HotelStayStatus;
      assertStayEditable(currentStatus);

      let blacklistPatch: Record<string, unknown> = {};
      if (input.guestId && input.guestId !== (existing.guest_id ? String(existing.guest_id) : null)) {
        const blResult = await assertGuestNotBlacklistedInTrx(trx, rid, auth, input.guestId, {
          allowBlacklistedOverride: input.allowBlacklistedOverride,
          blacklistOverrideReason: input.blacklistOverrideReason,
          stayReferenceHint: String(existing.reference),
        });
        blacklistPatch = {
          blacklist_override_by_user_id: blResult.overrideByUserId,
          blacklist_override_reason: blResult.overrideReason,
          blacklist_override_at: blResult.overrideAt,
        };
      }
      if (input.companyId) {
        const company = await trx('hotel_companies')
          .where({ id: input.companyId, restaurant_id: rid })
          .first();
        if (!company) throw new AppError(404, 'Compte entreprise introuvable pour cet établissement.');
      }

      const nextRoomId = input.roomId || String(existing.room_id);
      const nextCheckIn = input.checkInDate || String(existing.check_in_date);
      const nextCheckOut = input.checkOutDate || String(existing.check_out_date);
      assertValidStayDates(nextCheckIn, nextCheckOut);

      const room = (await trx('hotel_rooms')
        .where({ id: nextRoomId, restaurant_id: rid })
        .first()) as Record<string, unknown> | undefined;
      if (!room) throw new AppError(404, 'Chambre cible introuvable.');
      if (nextRoomId !== String(existing.room_id)) {
        if (Number(room.active ?? 1) !== 1 || String(room.status) === 'MAINTENANCE') {
          throw new AppError(409, 'La chambre cible est en maintenance ou désactivée.');
        }
        if (
          currentStatus === 'CHECKED_IN' &&
          String(room.status) !== 'AVAILABLE'
        ) {
          throw new AppError(
            409,
            `Impossible de transférer vers la chambre ${String(room.number)} (${String(room.status)}).`,
          );
        }
      }

      await assertNoRoomOverlapOrBlock(trx, rid, {
        roomId: nextRoomId,
        checkInDate: nextCheckIn,
        checkOutDate: nextCheckOut,
        excludeStayId: stayId,
      });

      const nextCompanyId =
        input.companyId !== undefined
          ? input.companyId || null
          : existing.company_id
            ? String(existing.company_id)
            : null;
      const nextPromo =
        input.promoCode !== undefined
          ? input.promoCode
          : String(existing.promo_code || '');

      const pricingChanged =
        nextRoomId !== String(existing.room_id) ||
        nextCheckIn !== String(existing.check_in_date) ||
        nextCheckOut !== String(existing.check_out_date) ||
        input.nightlyRateXof !== undefined ||
        input.overrideNightlyRateXof !== undefined ||
        input.manualDiscountXof !== undefined ||
        input.promoCode !== undefined ||
        input.companyId !== undefined;

      const patch: Record<string, unknown> = {
        room_id: nextRoomId,
        room_type_id: String(room.room_type_id),
        check_in_date: nextCheckIn,
        check_out_date: nextCheckOut,
        updated_at: now,
        ...blacklistPatch,
      };
      if (input.guestName !== undefined) patch.guest_name = input.guestName.trim();
      if (input.guestPhone !== undefined) patch.guest_phone = input.guestPhone.trim();
      if (input.guestEmail !== undefined) patch.guest_email = input.guestEmail.trim();
      if (input.guestIdType !== undefined) patch.guest_id_type = input.guestIdType.trim();
      if (input.guestIdNumber !== undefined) {
        const rawStayIdNum = input.guestIdNumber.trim();
        patch.guest_id_number = maskIdNumber(rawStayIdNum);
        const targetGuestId =
          input.guestId !== undefined
            ? input.guestId || null
            : existing.guest_id
              ? String(existing.guest_id)
              : null;
        if (targetGuestId && rawStayIdNum && !rawStayIdNum.includes('••') && !rawStayIdNum.includes('****')) {
          await trx('hotel_guests')
            .where({ id: targetGuestId, restaurant_id: rid })
            .update({
              id_number: '',
              id_number_encrypted: encryptSensitiveField(rawStayIdNum),
              id_number_masked: maskIdNumber(rawStayIdNum),
              updated_at: now,
            });
        }
      }
      if (input.adults !== undefined) patch.adults = input.adults;
      if (input.children !== undefined) patch.children = input.children;
      if (input.notes !== undefined) patch.notes = input.notes.trim();
      if (input.boardPlan !== undefined) patch.board_plan = String(input.boardPlan).toUpperCase();
      if (input.guestId !== undefined) patch.guest_id = input.guestId || null;
      if (input.companyId !== undefined) patch.company_id = nextCompanyId;

      if (pricingChanged) {
        const overrideRate =
          input.overrideNightlyRateXof !== undefined
            ? input.overrideNightlyRateXof
            : input.nightlyRateXof !== undefined
              ? input.nightlyRateXof
              : null;
        const quote = await computeStayPriceQuoteInTrx(
          trx,
          rid,
          {
            roomTypeId: String(room.room_type_id),
            checkInDate: nextCheckIn,
            checkOutDate: nextCheckOut,
            promoCode: nextPromo,
            companyId: nextCompanyId,
            overrideNightlyRateXof: overrideRate,
            manualDiscountXof: input.manualDiscountXof ?? 0,
            manualDiscountReason: input.manualDiscountReason,
          },
          { actor: auth, enforceOverrideRbac: true },
        );
        if (nextCompanyId) {
          const alreadyPaid = Math.round(Number(existing.total_paid_xof || 0));
          await assertCompanyCreditLimitInTrx(
            trx,
            rid,
            auth,
            nextCompanyId,
            Math.max(0, quote.grandTotalXof - alreadyPaid),
            stayId,
            {
              allowCreditLimitOverride: input.allowCreditLimitOverride,
              creditLimitOverrideReason: input.creditLimitOverrideReason,
            },
          );
        }
        Object.assign(patch, buildPricingColumnValues(quote), {
          promo_code: quote.promoCode,
        });
        await trx('hotel_stays').where({ id: stayId, restaurant_id: rid }).update(patch);
        await syncStayPricingFolioLines(
          trx,
          rid,
          stayId,
          quote,
          String(room.number),
          auth.userId,
          now,
        );
        await recalcStayTotals(trx, rid, stayId);
      } else {
        await trx('hotel_stays').where({ id: stayId, restaurant_id: rid }).update(patch);
      }

      if (currentStatus === 'CHECKED_IN' && nextRoomId !== String(existing.room_id)) {
        await trx('hotel_rooms')
          .where({ id: String(existing.room_id), restaurant_id: rid })
          .update({ status: 'DIRTY', updated_at: now });
        await trx('hotel_rooms')
          .where({ id: nextRoomId, restaurant_id: rid })
          .update({ status: 'OCCUPIED', updated_at: now });
      }

      await recordAudit(trx, {
        actorUserId: auth.userId,
        actorEmail: auth.email,
        actorRole: auth.role,
        restaurantId: rid,
        action: 'HOTEL_STAY_UPDATED',
        targetType: 'HOTEL_STAY',
        targetId: stayId,
        details: `${String(existing.reference)} · ${nextCheckIn} → ${nextCheckOut} · Ch. ${String(room.number)}`,
      });
    });
  } catch (err) {
    mapBookingDbError(err);
  }

  broadcastRestaurantEvent(rid, 'hotel:updated', { scope: 'stays', id: stayId });
  return getStayDetail(rid, stayId);
}

export async function checkInStay(
  rid: string,
  auth: AuthContext,
  stayId: string,
): Promise<HotelStay> {
  assertTenantId(rid);
  const now = new Date().toISOString();

  await withTransaction(async (trx) => {
    const stay = await lockStayForUpdate(trx, rid, stayId);
    if (!stay) throw new AppError(404, 'Séjour introuvable.');
    assertStayTransition(String(stay.status) as HotelStayStatus, 'CHECKED_IN');

    const room = (await trx('hotel_rooms')
      .where({ id: String(stay.room_id), restaurant_id: rid })
      .first()) as Record<string, unknown> | undefined;
    if (!room) throw new AppError(404, 'Chambre introuvable.');
    const roomStatus = String(room.status);
    if (Number(room.active ?? 1) !== 1) {
      throw new AppError(409, `La chambre ${String(room.number)} est désactivée.`);
    }
    if (roomStatus === 'OCCUPIED') {
      throw new AppError(
        409,
        `La chambre ${String(room.number)} est encore occupée. Effectuez d’abord le check-out précédent.`,
      );
    }
    if (roomStatus === 'DIRTY' || roomStatus === 'CLEANING' || roomStatus === 'INSPECTION') {
      throw new AppError(
        409,
        `La chambre ${String(room.number)} n’est pas prête pour le check-in (statut : ${roomStatus}).`,
      );
    }
    if (roomStatus === 'MAINTENANCE') {
      throw new AppError(409, `La chambre ${String(room.number)} est en maintenance.`);
    }

    // Re-verify blacklist status on check-in if no prior manager override exists
    if (stay.guest_id && !stay.blacklist_override_at) {
      await assertGuestNotBlacklistedInTrx(trx, rid, auth, String(stay.guest_id), {
        allowBlacklistedOverride: false,
        stayReferenceHint: String(stay.reference),
      });
    }

    await trx('hotel_stays')
      .where({ id: stayId, restaurant_id: rid })
      .update({
        status: 'CHECKED_IN',
        actual_check_in_at: now,
        updated_at: now,
      });

    await trx('hotel_rooms')
      .where({ id: String(stay.room_id), restaurant_id: rid })
      .update({ status: 'OCCUPIED', updated_at: now });

    await triggerAutomaticNotification(trx, rid, 'CHECK_IN_WELCOME', {
      guestId: stay.guest_id ? String(stay.guest_id) : null,
      stayId,
      companyId: stay.company_id ? String(stay.company_id) : null,
      guestName: String(stay.guest_name || ''),
      guestEmail: String(stay.guest_email || ''),
      guestPhone: String(stay.guest_phone || ''),
      reference: String(stay.reference || ''),
      roomNumber: String(room.number || ''),
      checkInDate: String(stay.check_in_date || ''),
      checkOutDate: String(stay.check_out_date || ''),
    });

    await recordAudit(trx, {
      actorUserId: auth.userId,
      actorEmail: auth.email,
      actorRole: auth.role,
      restaurantId: rid,
      action: 'HOTEL_STAY_CHECKED_IN',
      targetType: 'HOTEL_STAY',
      targetId: stayId,
      details: `${String(stay.reference)} · Chambre ${String(room.number)}`,
    });
  });

  broadcastRestaurantEvent(rid, 'hotel:updated', { scope: 'stays', id: stayId });
  return getStayDetail(rid, stayId);
}

export async function checkOutStay(
  rid: string,
  auth: AuthContext,
  stayId: string,
  input: {
    paymentAmountXof?: number;
    paymentMethod?: HotelPaymentMethod;
    paymentReference?: string;
    allowPendingBalance?: boolean;
    notes?: string;
  } = {},
): Promise<HotelStay> {
  assertTenantId(rid);
  const now = new Date().toISOString();

  let settledOrderIds: string[] = [];
  await withTransaction(async (trx) => {
    const stay = await lockStayForUpdate(trx, rid, stayId);
    if (!stay) throw new AppError(404, 'Séjour introuvable.');
    assertStayTransition(String(stay.status) as HotelStayStatus, 'CHECKED_OUT');

    if (input.paymentAmountXof && input.paymentAmountXof > 0) {
      await trx('hotel_payments').insert({
        id: newId('hpy'),
        restaurant_id: rid,
        stay_id: stayId,
        amount_xof: Math.round(input.paymentAmountXof),
        method: input.paymentMethod || 'CASH',
        reference: (input.paymentReference || '').trim(),
        notes: (input.notes || 'Règlement au check-out').trim(),
        received_by_user_id: auth.userId,
        created_at: now,
      });
    }

    const totals = await recalcStayTotals(trx, rid, stayId);
    if (totals.balanceDueXof > 0 && !input.allowPendingBalance) {
      throw new AppError(
        409,
        `Solde restant dû : ${totals.balanceDueXof.toLocaleString('fr-FR')} FCFA. Encaissez le solde ou confirmez un départ avec solde en attente.`,
      );
    }

    settledOrderIds = await settleLinkedRestaurantOrdersIfPaid(
      trx,
      rid,
      auth,
      stayId,
      String(stay.reference),
      totals.balanceDueXof,
      now,
    );

    await trx('hotel_stays')
      .where({ id: stayId, restaurant_id: rid })
      .update({
        status: 'CHECKED_OUT',
        actual_check_out_at: now,
        updated_at: now,
      });

    await trx('hotel_rooms')
      .where({ id: String(stay.room_id), restaurant_id: rid })
      .update({
        status: 'DIRTY',
        housekeeping_note: `Départ client (${String(stay.guest_name)}) — à remettre en état`,
        updated_at: now,
      });

    // Award loyalty points & trigger check-out receipt notification
    if (stay.guest_id) {
      await awardStayLoyaltyPointsInTrx(
        trx,
        rid,
        auth,
        stayId,
        String(stay.guest_id),
        totals.totalPaidXof,
        String(stay.reference),
      );
    }

    await triggerAutomaticNotification(trx, rid, 'CHECK_OUT_RECEIPT', {
      guestId: stay.guest_id ? String(stay.guest_id) : null,
      stayId,
      companyId: stay.company_id ? String(stay.company_id) : null,
      guestName: String(stay.guest_name || ''),
      guestEmail: String(stay.guest_email || ''),
      guestPhone: String(stay.guest_phone || ''),
      reference: String(stay.reference || ''),
      checkInDate: String(stay.check_in_date || ''),
      checkOutDate: String(stay.check_out_date || ''),
    });

    await recordAudit(trx, {
      actorUserId: auth.userId,
      actorEmail: auth.email,
      actorRole: auth.role,
      restaurantId: rid,
      action: 'HOTEL_STAY_CHECKED_OUT',
      targetType: 'HOTEL_STAY',
      targetId: stayId,
      details: `${String(stay.reference)} · Solde restant: ${totals.balanceDueXof} XOF`,
    });
  });

  broadcastRestaurantEvent(rid, 'hotel:updated', { scope: 'stays', id: stayId });
  for (const oid of settledOrderIds) {
    broadcastRestaurantEvent(rid, 'order:updated', { id: oid, hotelChargeStatus: 'SETTLED_BY_HOTEL' });
  }
  return getStayDetail(rid, stayId);
}

export async function cancelStay(
  rid: string,
  auth: AuthContext,
  stayId: string,
  nextStatus: 'CANCELLED' | 'NO_SHOW' = 'CANCELLED',
  reason = '',
): Promise<HotelStay> {
  assertTenantId(rid);
  const now = new Date().toISOString();
  const cleanReason = String(reason || '').trim().slice(0, 400);

  await withTransaction(async (trx) => {
    const stay = await lockStayForUpdate(trx, rid, stayId);
    if (!stay) throw new AppError(404, 'Séjour introuvable.');
    assertStayTransition(String(stay.status) as HotelStayStatus, nextStatus);

    await trx('hotel_stays')
      .where({ id: stayId, restaurant_id: rid })
      .update({
        status: nextStatus,
        cancellation_reason: cleanReason,
        cancelled_at: now,
        cancelled_by_user_id: auth.userId,
        updated_at: now,
      });

    await recordAudit(trx, {
      actorUserId: auth.userId,
      actorEmail: auth.email,
      actorRole: auth.role,
      restaurantId: rid,
      action: nextStatus === 'NO_SHOW' ? 'HOTEL_STAY_NO_SHOW' : 'HOTEL_STAY_CANCELLED',
      targetType: 'HOTEL_STAY',
      targetId: stayId,
      details: `${String(stay.reference)}${cleanReason ? ` · Motif: ${cleanReason}` : ''}`,
    });
  });

  broadcastRestaurantEvent(rid, 'hotel:updated', { scope: 'stays', id: stayId });
  return getStayDetail(rid, stayId);
}

export async function addFolioItem(
  rid: string,
  auth: AuthContext,
  stayId: string,
  input: {
    category: HotelFolioCategory;
    description: string;
    quantity?: number;
    unitPriceXof: number;
    linkedOrderId?: string | null;
    signatureDataUrl?: string | null;
    signedByName?: string | null;
  },
): Promise<HotelStay> {
  assertTenantId(rid);
  const now = new Date().toISOString();

  await withTransaction(async (trx) => {
    const stay = (await trx('hotel_stays')
      .where({ id: stayId, restaurant_id: rid })
      .first()) as Record<string, unknown> | undefined;
    if (!stay) throw new AppError(404, 'Séjour introuvable.');
    if (String(stay.status) === 'CANCELLED' || String(stay.status) === 'NO_SHOW') {
      throw new AppError(409, 'Impossible d’ajouter une prestation sur un séjour annulé.');
    }

    if (input.linkedOrderId) {
      const order = await trx('orders')
        .where({ id: input.linkedOrderId, restaurant_id: rid })
        .first();
      if (!order) {
        throw new AppError(404, 'Commande restaurant liée introuvable.');
      }
    }

    const quantity = Math.max(1, Math.round(input.quantity ?? 1));
    const unitPriceXof = Math.round(input.unitPriceXof);
    const totalXof = quantity * unitPriceXof;
    const cleanSignature = input.signatureDataUrl?.trim() || null;
    const cleanSigner = cleanSignature
      ? (input.signedByName?.trim() || String(stay.guest_name || 'Client')).slice(0, 160)
      : null;

    await trx('hotel_folio_items').insert({
      id: newId('hfi'),
      restaurant_id: rid,
      stay_id: stayId,
      category: input.category,
      description: input.description.trim(),
      quantity,
      unit_price_xof: unitPriceXof,
      total_xof: totalXof,
      linked_order_id: input.linkedOrderId || null,
      posted_by_user_id: auth.userId,
      signature_data_url: cleanSignature,
      signed_by_name: cleanSigner,
      signed_at: cleanSignature ? now : null,
      created_at: now,
    });

    await recalcStayTotals(trx, rid, stayId);
    await recordAudit(trx, {
      actorUserId: auth.userId,
      actorEmail: auth.email,
      actorRole: auth.role,
      restaurantId: rid,
      action: 'HOTEL_FOLIO_ITEM_ADDED',
      targetType: 'HOTEL_STAY',
      targetId: stayId,
      details: `${input.category}: ${input.description.trim()} (${totalXof} XOF)${
        cleanSignature ? ` · signé par ${cleanSigner}` : ''
      }`,
    });
  });

  broadcastRestaurantEvent(rid, 'hotel:updated', { scope: 'folio', id: stayId });
  return getStayDetail(rid, stayId);
}

export async function removeFolioItem(
  rid: string,
  auth: AuthContext,
  stayId: string,
  itemId: string,
): Promise<HotelStay> {
  assertTenantId(rid);
  await withTransaction(async (trx) => {
    const item = (await trx('hotel_folio_items')
      .where({ id: itemId, stay_id: stayId, restaurant_id: rid })
      .first()) as Record<string, unknown> | undefined;
    if (!item) throw new AppError(404, 'Ligne de folio introuvable.');

    const stay = (await trx('hotel_stays')
      .where({ id: stayId, restaurant_id: rid })
      .first()) as Record<string, unknown> | undefined;
    if (!stay || String(stay.status) === 'CHECKED_OUT') {
      throw new AppError(409, 'Impossible de supprimer une prestation sur un séjour clôturé.');
    }

    await trx('hotel_folio_items')
      .where({ id: itemId, stay_id: stayId, restaurant_id: rid })
      .delete();

    await recalcStayTotals(trx, rid, stayId);
    await recordAudit(trx, {
      actorUserId: auth.userId,
      actorEmail: auth.email,
      actorRole: auth.role,
      restaurantId: rid,
      action: 'HOTEL_FOLIO_ITEM_REMOVED',
      targetType: 'HOTEL_STAY',
      targetId: stayId,
      details: String(item.description),
    });
  });

  broadcastRestaurantEvent(rid, 'hotel:updated', { scope: 'folio', id: stayId });
  return getStayDetail(rid, stayId);
}

export async function addHotelPayment(
  rid: string,
  auth: AuthContext,
  stayId: string,
  input: {
    amountXof: number;
    method: HotelPaymentMethod;
    reference?: string;
    notes?: string;
  },
): Promise<HotelStay> {
  assertTenantId(rid);
  const now = new Date().toISOString();

  let settledOrderIds: string[] = [];
  await withTransaction(async (trx) => {
    const stay = (await trx('hotel_stays')
      .where({ id: stayId, restaurant_id: rid })
      .first()) as Record<string, unknown> | undefined;
    if (!stay) throw new AppError(404, 'Séjour introuvable.');

    const amountXof = Math.round(input.amountXof);
    await trx('hotel_payments').insert({
      id: newId('hpy'),
      restaurant_id: rid,
      stay_id: stayId,
      amount_xof: amountXof,
      method: input.method,
      reference: (input.reference || '').trim(),
      notes: (input.notes || '').trim(),
      received_by_user_id: auth.userId,
      created_at: now,
    });

    const totals = await recalcStayTotals(trx, rid, stayId);
    settledOrderIds = await settleLinkedRestaurantOrdersIfPaid(
      trx,
      rid,
      auth,
      stayId,
      String(stay.reference),
      totals.balanceDueXof,
      now,
    );

    await recordAudit(trx, {
      actorUserId: auth.userId,
      actorEmail: auth.email,
      actorRole: auth.role,
      restaurantId: rid,
      action: 'HOTEL_PAYMENT_RECORDED',
      targetType: 'HOTEL_STAY',
      targetId: stayId,
      details: `${amountXof} XOF via ${input.method}`,
    });
  });

  broadcastRestaurantEvent(rid, 'hotel:updated', { scope: 'payments', id: stayId });
  for (const oid of settledOrderIds) {
    broadcastRestaurantEvent(rid, 'order:updated', { id: oid, hotelChargeStatus: 'SETTLED_BY_HOTEL' });
  }
  return getStayDetail(rid, stayId);
}

// =========================================================================
// DASHBOARD HÔTEL
// =========================================================================

export async function getHotelDashboard(
  rid: string,
  dateParam?: string,
): Promise<HotelDashboardSummary> {
  assertTenantId(rid);
  const date = dateParam || todayIsoDate();

  const [rooms, [staysRows, folioSums, paymentsSum]] = await Promise.all([
    listRooms(rid),
    withTransaction((trx) =>
      Promise.all([
        trx('hotel_stays as s')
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
          .orderBy('s.check_in_date', 'asc'),
        trx('hotel_folio_items as f')
          .join('hotel_stays as s', 's.id', 'f.stay_id')
          .where('f.restaurant_id', rid)
          .whereNotIn('s.status', ['CANCELLED', 'NO_SHOW'])
          .select('f.category')
          .sum<{ category: string; total: string | number | null }[]>('f.total_xof as total')
          .groupBy('f.category'),
        trx('hotel_payments')
          .where({ restaurant_id: rid })
          .sum<{ total: string | number | null }[]>('amount_xof as total')
          .first(),
      ]),
    ),
  ]);

  const activeRooms = rooms.filter((r) => r.active);
  const totalRooms = activeRooms.length;
  const availableRooms = activeRooms.filter((r) => r.status === 'AVAILABLE').length;
  const occupiedRooms = activeRooms.filter((r) => r.status === 'OCCUPIED').length;
  const dirtyRooms = activeRooms.filter((r) => r.status === 'DIRTY').length;
  const cleaningRooms = activeRooms.filter((r) => r.status === 'CLEANING').length;
  const inspectionRooms = activeRooms.filter((r) => r.status === 'INSPECTION').length;
  const maintenanceRooms = activeRooms.filter((r) => r.status === 'MAINTENANCE').length;
  const sellableRooms = Math.max(0, totalRooms - maintenanceRooms);
  const occupancyRatePercent =
    sellableRooms > 0 ? Math.round((occupiedRooms / sellableRooms) * 100) : 0;

  const stays = (staysRows as Array<Record<string, unknown>>).map(mapStayRow);
  const todayArrivals = stays.filter(
    (s) => s.status === 'RESERVED' && s.checkInDate <= date,
  );
  const todayDepartures = stays.filter(
    (s) => s.status === 'CHECKED_IN' && s.checkOutDate <= date,
  );
  const activeStaysCount = stays.filter((s) => s.status === 'CHECKED_IN').length;
  const reservedUpcomingCount = stays.filter((s) => s.status === 'RESERVED').length;
  const pendingBalanceXof = stays
    .filter((s) => s.status === 'RESERVED' || s.status === 'CHECKED_IN' || s.status === 'CHECKED_OUT')
    .reduce((acc, s) => acc + s.balanceDueXof, 0);

  let roomRevenueXof = 0;
  let extrasRevenueXof = 0;
  for (const row of folioSums as Array<{ category: string; total: string | number | null }>) {
    const amount = Math.round(Number(row.total || 0));
    if (row.category === 'ROOM_NIGHT') {
      roomRevenueXof += amount;
    } else {
      extrasRevenueXof += amount;
    }
  }

  return {
    date,
    totalRooms,
    availableRooms,
    occupiedRooms,
    dirtyRooms,
    cleaningRooms,
    inspectionRooms,
    maintenanceRooms,
    occupancyRatePercent,
    arrivalsToday: todayArrivals.length,
    departuresToday: todayDepartures.length,
    activeStaysCount,
    reservedUpcomingCount,
    roomRevenueXof,
    extrasRevenueXof,
    totalCollectedXof: Math.round(Number(paymentsSum?.total || 0)),
    pendingBalanceXof,
    todayArrivals,
    todayDepartures,
    rooms: activeRooms,
  };
}
