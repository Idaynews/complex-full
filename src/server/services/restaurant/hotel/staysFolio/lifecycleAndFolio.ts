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

import { getStayDetail } from './queriesAndCreate.ts';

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

