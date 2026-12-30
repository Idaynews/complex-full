import crypto from 'node:crypto';
import type { Knex } from 'knex';
import { type AuthContext, recordAudit } from '../../../auth.ts';
import { withTransaction } from '../../../knex.ts';
import { hasPermission } from '../../../rbac.ts';
import { decryptSecret, encryptSecret, isEncryptedSecret } from '../../../secrets.ts';
import { broadcastRestaurantEvent } from '../../../ws.ts';
import { AppError } from '../../errors.ts';
import { assertTenantId } from '../shared.ts';
import {
  HOTEL_COMPLAINT_STATUS_LABELS,
  HOTEL_FOLIO_CATEGORY_LABELS,
  HOTEL_LOYALTY_THRESHOLDS,
  type HotelCampaignSegment,
  type HotelCompany,
  type HotelCompanyContract,
  type HotelCompanyDetail360,
  type HotelComplaintCategory,
  type HotelComplaintSeverity,
  type HotelComplaintStatus,
  type HotelContractStatus,
  type HotelCrmAutomationRule,
  type HotelCrmCampaign,
  type HotelCrmOverview,
  type HotelFolioCategory,
  type HotelGuest,
  type HotelGuestAccessLog,
  type HotelGuestAccessType,
  type HotelGuestComplaint,
  type HotelGuestDocType,
  type HotelGuestDocumentMeta,
  type HotelGuestExpenseBreakdown,
  type HotelGuestPreferences,
  type HotelGuestProfile360,
  type HotelIdType,
  type HotelLoyaltyTier,
  type HotelLoyaltyTransaction,
  type HotelLoyaltyTxType,
  type HotelMessageChannel,
  type HotelMessageEventType,
  type HotelMessageLog,
  type HotelNegotiatedRate,
  type HotelPayment,
  type HotelPaymentMethod,
  type HotelStay,
  type HotelStayStatus,
  type HotelVipTier,
} from '../../../../shared/hotel.ts';

import { newId, toBool } from '../hotelSharedUtils.ts';
export { toBool };
import { computeLoyaltyTier, logSensitiveGuestAccess, mapCompanyExtendedRow, mapGuestSafeRow, normalizeNegotiatedRates, parseJsonArray, parseJsonObject } from './shared.ts';
import { mapAccessLogRow, mapLoyaltyRow, mapStayRowBasic } from './guestsAndDocs.ts';

// =========================================================================

export async function awardStayLoyaltyPointsInTrx(
  trx: Knex.Transaction,
  rid: string,
  auth: AuthContext,
  stayId: string,
  guestId: string,
  paidAmountXof: number,
  stayReference: string,
): Promise<{ pointsEarned: number; upgradedTo: HotelLoyaltyTier | null }> {
  const existingTx = await trx('hotel_loyalty_transactions')
    .where({ restaurant_id: rid, stay_id: stayId, tx_type: 'EARN' })
    .first();
  if (existingTx) {
    return { pointsEarned: 0, upgradedTo: null };
  }

  const pointsEarned = Math.floor(Math.max(0, paidAmountXof) / 1000);
  if (pointsEarned <= 0) {
    return { pointsEarned: 0, upgradedTo: null };
  }

  const guest = (await trx('hotel_guests')
    .where({ id: guestId, restaurant_id: rid })
    .first()) as Record<string, unknown> | undefined;
  if (!guest || guest.anonymized_at) {
    return { pointsEarned: 0, upgradedTo: null };
  }

  const prevPoints = Math.max(0, Math.round(Number(guest.loyalty_points || 0)));
  const prevTier = computeLoyaltyTier(prevPoints);
  const newPoints = prevPoints + pointsEarned;
  const newTier = computeLoyaltyTier(newPoints);
  const now = new Date().toISOString();

  await trx('hotel_guests')
    .where({ id: guestId, restaurant_id: rid })
    .update({ loyalty_points: newPoints, loyalty_tier: newTier, updated_at: now });

  await trx('hotel_loyalty_transactions').insert({
    id: newId('hlt'),
    restaurant_id: rid,
    guest_id: guestId,
    stay_id: stayId,
    tx_type: 'EARN',
    points_delta: pointsEarned,
    balance_after: newPoints,
    reason: `Points séjour ${stayReference}`,
    created_by_user_id: auth.userId,
    created_at: now,
  });

  const upgradedTo = newTier !== prevTier ? newTier : null;
  if (upgradedTo) {
    await triggerAutomaticNotification(trx, rid, 'LOYALTY_UPGRADE', {
      guestId,
      stayId,
      guestName: String(guest.full_name || ''),
      guestEmail: String(guest.email || ''),
      guestPhone: String(guest.phone || ''),
      loyaltyTier: upgradedTo,
      loyaltyPoints: newPoints,
    });
  }

  return { pointsEarned, upgradedTo };
}

export async function listLoyaltyTransactions(
  rid: string,
  guestId?: string,
): Promise<HotelLoyaltyTransaction[]> {
  assertTenantId(rid);
  return withTransaction(async (trx) => {
    let query = trx('hotel_loyalty_transactions as t')
      .leftJoin('hotel_guests as g', 'g.id', 't.guest_id')
      .where({ 't.restaurant_id': rid })
      .select('t.*', 'g.full_name as guest_name')
      .orderBy('t.created_at', 'desc')
      .limit(150);
    if (guestId) query = query.andWhere('t.guest_id', guestId);
    const rows = (await query) as Array<Record<string, unknown>>;
    return rows.map(mapLoyaltyRow);
  });
}

export async function adjustGuestLoyaltyPoints(
  rid: string,
  auth: AuthContext,
  guestId: string,
  input: { txType: HotelLoyaltyTxType; pointsDelta: number; reason: string; stayId?: string | null },
): Promise<{ guest: HotelGuest; transaction: HotelLoyaltyTransaction }> {
  assertTenantId(rid);
  if (!hasPermission(auth.permissions, 'hotel:manage')) {
    throw new AppError(403, 'Droit hotel:manage requis pour ajuster les points de fidélité.');
  }
  const now = new Date().toISOString();
  const txId = newId('hlt');

  return withTransaction(async (trx) => {
    const guestRow = (await trx('hotel_guests')
      .where({ id: guestId, restaurant_id: rid })
      .first()) as Record<string, unknown> | undefined;
    if (!guestRow) throw new AppError(404, 'Fiche client introuvable.');
    if (guestRow.anonymized_at) throw new AppError(409, 'Fiche client anonymisée.');

    const prevPoints = Math.max(0, Math.round(Number(guestRow.loyalty_points || 0)));
    let delta = Math.round(input.pointsDelta);
    if (input.txType === 'REDEEM' || input.txType === 'EXPIRE') {
      delta = -Math.abs(delta);
    } else if (input.txType === 'EARN' || input.txType === 'BONUS') {
      delta = Math.abs(delta);
    }
    if (delta === 0) {
      throw new AppError(400, 'Le nombre de points doit être différent de zéro.');
    }
    const newPoints = prevPoints + delta;
    if (newPoints < 0) {
      throw new AppError(409, `Solde insuffisant (${prevPoints} pts disponibles).`);
    }
    const newTier = computeLoyaltyTier(newPoints);

    await trx('hotel_guests')
      .where({ id: guestId, restaurant_id: rid })
      .update({ loyalty_points: newPoints, loyalty_tier: newTier, updated_at: now });

    const txRow = {
      id: txId,
      restaurant_id: rid,
      guest_id: guestId,
      stay_id: input.stayId || null,
      tx_type: input.txType,
      points_delta: delta,
      balance_after: newPoints,
      reason: input.reason.trim().slice(0, 240),
      created_by_user_id: auth.userId,
      created_at: now,
    };
    await trx('hotel_loyalty_transactions').insert(txRow);

    await recordAudit(trx, {
      actorUserId: auth.userId,
      actorEmail: auth.email,
      actorRole: auth.role,
      restaurantId: rid,
      action: 'HOTEL_LOYALTY_ADJUSTED',
      targetType: 'HOTEL_GUEST',
      targetId: guestId,
      details: `${input.txType} ${delta > 0 ? `+${delta}` : delta} pts (solde: ${newPoints}, palier: ${newTier})`,
    });

    const nextGuestRow = (await trx('hotel_guests')
      .where({ id: guestId, restaurant_id: rid })
      .first()) as Record<string, unknown>;

    return {
      guest: mapGuestSafeRow(nextGuestRow),
      transaction: mapLoyaltyRow({ ...txRow, guest_name: nextGuestRow.full_name }),
    };
  });
}

// =========================================================================
// 8. CONTRATS ENTREPRISES & TARIFS NÉGOCIÉS
// =========================================================================

function mapContractRow(row: Record<string, unknown>): HotelCompanyContract {
  return {
    id: String(row.id),
    restaurantId: String(row.restaurant_id),
    companyId: String(row.company_id),
    companyName: row.company_name ? String(row.company_name) : undefined,
    reference: String(row.reference || ''),
    title: String(row.title || ''),
    startDate: String(row.start_date || ''),
    endDate: String(row.end_date || ''),
    discountPercent: Number(row.discount_percent || 0),
    creditLimitXof: Math.round(Number(row.credit_limit_xof || 0)),
    paymentTermsDays: Math.max(0, Math.round(Number(row.payment_terms_days ?? 30))),
    status: String(row.status || 'ACTIVE') as HotelContractStatus,
    negotiatedRates: normalizeNegotiatedRates(row.negotiated_rates_json),
    notes: String(row.notes || ''),
    createdByUserId: row.created_by_user_id ? String(row.created_by_user_id) : null,
    createdAt: String(row.created_at || ''),
    updatedAt: String(row.updated_at || ''),
  };
}

export async function listCompanyContracts(
  rid: string,
  companyId: string,
): Promise<HotelCompanyContract[]> {
  assertTenantId(rid);
  return withTransaction(async (trx) => {
    const company = await trx('hotel_companies').where({ id: companyId, restaurant_id: rid }).first();
    if (!company) throw new AppError(404, 'Compte entreprise introuvable.');
    const rows = (await trx('hotel_company_contracts as cc')
      .leftJoin('hotel_companies as c', 'c.id', 'cc.company_id')
      .where({ 'cc.restaurant_id': rid, 'cc.company_id': companyId })
      .select('cc.*', 'c.name as company_name')
      .orderBy('cc.end_date', 'desc')) as Array<Record<string, unknown>>;
    return rows.map(mapContractRow);
  });
}

export async function createCompanyContract(
  rid: string,
  auth: AuthContext,
  companyId: string,
  input: {
    reference: string;
    title: string;
    startDate: string;
    endDate: string;
    discountPercent?: number;
    creditLimitXof?: number;
    paymentTermsDays?: number;
    status?: HotelContractStatus;
    negotiatedRates?: HotelNegotiatedRate[];
    notes?: string;
  },
): Promise<HotelCompanyContract> {
  assertTenantId(rid);
  if (input.endDate < input.startDate) {
    throw new AppError(400, 'La date de fin du contrat doit être postérieure ou égale à la date de début.');
  }
  const id = newId('hcc');
  const now = new Date().toISOString();

  const row = await withTransaction(async (trx) => {
    const company = (await trx('hotel_companies')
      .where({ id: companyId, restaurant_id: rid })
      .first()) as Record<string, unknown> | undefined;
    if (!company) throw new AppError(404, 'Compte entreprise introuvable.');

    // Validate negotiated rate room types belong to this tenant
    const cleanRates = normalizeNegotiatedRates(input.negotiatedRates || []);
    if (cleanRates.length > 0) {
      const validTypes = (await trx('hotel_room_types')
        .where({ restaurant_id: rid })
        .select('id', 'name')) as Array<{ id: string; name: string }>;
      const mapTypes = new Map(validTypes.map((rt) => [rt.id, rt.name]));
      for (const r of cleanRates) {
        if (!mapTypes.has(r.roomTypeId)) {
          throw new AppError(400, `Type de chambre introuvable pour tarif négocié (${r.roomTypeId}).`);
        }
        r.roomTypeName = mapTypes.get(r.roomTypeId);
      }
    }

    await trx('hotel_company_contracts').insert({
      id,
      restaurant_id: rid,
      company_id: companyId,
      reference: input.reference.trim().slice(0, 80),
      title: input.title.trim().slice(0, 200),
      start_date: input.startDate,
      end_date: input.endDate,
      discount_percent: Math.max(0, Math.min(100, Number(input.discountPercent || 0))),
      credit_limit_xof: Math.max(0, Math.round(Number(input.creditLimitXof || 0))),
      payment_terms_days: Math.max(0, Math.round(Number(input.paymentTermsDays ?? 30))),
      status: input.status || 'ACTIVE',
      negotiated_rates_json: JSON.stringify(cleanRates),
      notes: (input.notes || '').trim(),
      created_by_user_id: auth.userId,
      created_at: now,
      updated_at: now,
    });

    // Keep company header in sync when activating a contract
    if ((input.status || 'ACTIVE') === 'ACTIVE') {
      const compPatch: Record<string, unknown> = {
        contract_status: 'ACTIVE',
        contract_reference: input.reference.trim().slice(0, 80),
        contract_start_date: input.startDate,
        contract_end_date: input.endDate,
        updated_at: now,
      };
      if (input.creditLimitXof !== undefined && input.creditLimitXof > 0) {
        compPatch.credit_limit_xof = Math.round(input.creditLimitXof);
      }
      if (input.discountPercent !== undefined) {
        compPatch.discount_percent = Math.max(0, Math.min(100, Number(input.discountPercent)));
      }
      if (cleanRates.length > 0) {
        compPatch.negotiated_rates_json = JSON.stringify(cleanRates);
      }
      await trx('hotel_companies').where({ id: companyId, restaurant_id: rid }).update(compPatch);
    }

    await recordAudit(trx, {
      actorUserId: auth.userId,
      actorEmail: auth.email,
      actorRole: auth.role,
      restaurantId: rid,
      action: 'HOTEL_COMPANY_CONTRACT_CREATED',
      targetType: 'HOTEL_COMPANY_CONTRACT',
      targetId: id,
      details: `Contrat ${input.reference} (${companyId})`,
    });

    return (await trx('hotel_company_contracts as cc')
      .leftJoin('hotel_companies as c', 'c.id', 'cc.company_id')
      .where({ 'cc.id': id, 'cc.restaurant_id': rid })
      .select('cc.*', 'c.name as company_name')
      .first()) as Record<string, unknown>;
  });

  return mapContractRow(row);
}

export async function updateCompanyContract(
  rid: string,
  auth: AuthContext,
  companyId: string,
  contractId: string,
  input: Partial<{
    reference: string;
    title: string;
    startDate: string;
    endDate: string;
    discountPercent: number;
    creditLimitXof: number;
    paymentTermsDays: number;
    status: HotelContractStatus;
    negotiatedRates: HotelNegotiatedRate[];
    notes: string;
  }>,
): Promise<HotelCompanyContract> {
  assertTenantId(rid);
  const now = new Date().toISOString();

  const row = await withTransaction(async (trx) => {
    const existing = (await trx('hotel_company_contracts')
      .where({ id: contractId, company_id: companyId, restaurant_id: rid })
      .first()) as Record<string, unknown> | undefined;
    if (!existing) throw new AppError(404, 'Contrat entreprise introuvable.');

    const nextStart = input.startDate || String(existing.start_date);
    const nextEnd = input.endDate || String(existing.end_date);
    if (nextEnd < nextStart) {
      throw new AppError(400, 'La date de fin du contrat doit être postérieure ou égale à la date de début.');
    }

    const patch: Record<string, unknown> = { updated_at: now };
    if (input.reference !== undefined) patch.reference = input.reference.trim().slice(0, 80);
    if (input.title !== undefined) patch.title = input.title.trim().slice(0, 200);
    if (input.startDate !== undefined) patch.start_date = input.startDate;
    if (input.endDate !== undefined) patch.end_date = input.endDate;
    if (input.discountPercent !== undefined) patch.discount_percent = Math.max(0, Math.min(100, input.discountPercent));
    if (input.creditLimitXof !== undefined) patch.credit_limit_xof = Math.max(0, Math.round(input.creditLimitXof));
    if (input.paymentTermsDays !== undefined) patch.payment_terms_days = Math.max(0, Math.round(input.paymentTermsDays));
    if (input.status !== undefined) patch.status = input.status;
    if (input.notes !== undefined) patch.notes = input.notes.trim();
    if (input.negotiatedRates !== undefined) {
      const cleanRates = normalizeNegotiatedRates(input.negotiatedRates);
      const validTypes = (await trx('hotel_room_types')
        .where({ restaurant_id: rid })
        .select('id', 'name')) as Array<{ id: string; name: string }>;
      const mapTypes = new Map(validTypes.map((rt) => [rt.id, rt.name]));
      for (const r of cleanRates) {
        if (!mapTypes.has(r.roomTypeId)) {
          throw new AppError(400, `Type de chambre introuvable (${r.roomTypeId}).`);
        }
        r.roomTypeName = mapTypes.get(r.roomTypeId);
      }
      patch.negotiated_rates_json = JSON.stringify(cleanRates);
    }

    await trx('hotel_company_contracts')
      .where({ id: contractId, company_id: companyId, restaurant_id: rid })
      .update(patch);

    await recordAudit(trx, {
      actorUserId: auth.userId,
      actorEmail: auth.email,
      actorRole: auth.role,
      restaurantId: rid,
      action: 'HOTEL_COMPANY_CONTRACT_UPDATED',
      targetType: 'HOTEL_COMPANY_CONTRACT',
      targetId: contractId,
      details: `Contrat ${contractId} mis à jour`,
    });

    return (await trx('hotel_company_contracts as cc')
      .leftJoin('hotel_companies as c', 'c.id', 'cc.company_id')
      .where({ 'cc.id': contractId, 'cc.restaurant_id': rid })
      .select('cc.*', 'c.name as company_name')
      .first()) as Record<string, unknown>;
  });

  return mapContractRow(row);
}

export async function deleteCompanyContract(
  rid: string,
  auth: AuthContext,
  companyId: string,
  contractId: string,
): Promise<void> {
  assertTenantId(rid);
  await withTransaction(async (trx) => {
    const existing = await trx('hotel_company_contracts')
      .where({ id: contractId, company_id: companyId, restaurant_id: rid })
      .first();
    if (!existing) throw new AppError(404, 'Contrat introuvable.');
    await trx('hotel_company_contracts')
      .where({ id: contractId, company_id: companyId, restaurant_id: rid })
      .del();
    await recordAudit(trx, {
      actorUserId: auth.userId,
      actorEmail: auth.email,
      actorRole: auth.role,
      restaurantId: rid,
      action: 'HOTEL_COMPANY_CONTRACT_DELETED',
      targetType: 'HOTEL_COMPANY_CONTRACT',
      targetId: contractId,
      details: `Contrat supprimé (${companyId})`,
    });
  });
}

export async function getCompanyDetail360(
  rid: string,
  companyId: string,
): Promise<HotelCompanyDetail360> {
  assertTenantId(rid);
  return withTransaction(async (trx) => {
    const compRow = (await trx('hotel_companies')
      .where({ id: companyId, restaurant_id: rid })
      .first()) as Record<string, unknown> | undefined;
    if (!compRow) throw new AppError(404, 'Compte entreprise introuvable.');

    const contractRows = (await trx('hotel_company_contracts as cc')
      .leftJoin('hotel_companies as c', 'c.id', 'cc.company_id')
      .where({ 'cc.restaurant_id': rid, 'cc.company_id': companyId })
      .select('cc.*', 'c.name as company_name')
      .orderBy('cc.end_date', 'desc')) as Array<Record<string, unknown>>;

    const guestRows = (await trx('hotel_guests')
      .where({ restaurant_id: rid, company_id: companyId })
      .orderBy('full_name', 'asc')) as Array<Record<string, unknown>>;

    const stayRows = (await trx('hotel_stays as s')
      .leftJoin('hotel_rooms as r', 'r.id', 's.room_id')
      .leftJoin('hotel_room_types as rt', 'rt.id', 's.room_type_id')
      .where({ 's.restaurant_id': rid, 's.company_id': companyId })
      .select('s.*', 'r.number as room_number', 'rt.name as room_type_name')
      .orderBy('s.check_in_date', 'desc')) as Array<Record<string, unknown>>;

    const stays = stayRows.map(mapStayRowBasic);
    const activeStays = stays.filter((s) => s.status !== 'CANCELLED' && s.status !== 'NO_SHOW');
    const outstandingBalanceXof = activeStays.reduce((sum, s) => sum + s.balanceDueXof, 0);
    const totalBilledXof = activeStays.reduce((sum, s) => sum + s.totalChargesXof, 0);

    const company = mapCompanyExtendedRow(compRow);
    company.staysCount = activeStays.length;
    company.guestsCount = guestRows.length;
    company.contractsCount = contractRows.length;
    company.outstandingBalanceXof = outstandingBalanceXof;
    company.totalBilledXof = totalBilledXof;
    company.creditExceeded = company.creditLimitXof > 0 && outstandingBalanceXof > company.creditLimitXof;

    return {
      company,
      contracts: contractRows.map(mapContractRow),
      guests: guestRows.map((g) => mapGuestSafeRow(g, company.name)),
      stays,
    };
  });
}

// =========================================================================
// 9. CAMPAGNES DE COMMUNICATION (RESPECT DU CONSENTEMENT MARKETING)
// =========================================================================

function mapCampaignRow(row: Record<string, unknown>): HotelCrmCampaign {
  return {
    id: String(row.id),
    restaurantId: String(row.restaurant_id),
    name: String(row.name || ''),
    channel: String(row.channel || 'WHATSAPP') as HotelMessageChannel,
    targetSegment: String(row.target_segment || 'CONSENTED_ONLY') as HotelCampaignSegment,
    subject: String(row.subject || ''),
    body: String(row.body || ''),
    status: String(row.status || 'DRAFT') as 'DRAFT' | 'SCHEDULED' | 'SENT',
    scheduledAt: row.scheduled_at ? String(row.scheduled_at) : null,
    sentAt: row.sent_at ? String(row.sent_at) : null,
    recipientsCount: Math.round(Number(row.recipients_count || 0)),
    skippedNoConsentCount: Math.round(Number(row.skipped_no_consent_count || 0)),
    createdByUserId: row.created_by_user_id ? String(row.created_by_user_id) : null,
    createdAt: String(row.created_at || ''),
    updatedAt: String(row.updated_at || ''),
  };
}

export async function listCampaigns(rid: string): Promise<HotelCrmCampaign[]> {
  assertTenantId(rid);
  return withTransaction(async (trx) => {
    const rows = (await trx('hotel_crm_campaigns')
      .where({ restaurant_id: rid })
      .orderBy('created_at', 'desc')) as Array<Record<string, unknown>>;
    return rows.map(mapCampaignRow);
  });
}

export async function createCampaign(
  rid: string,
  auth: AuthContext,
  input: {
    name: string;
    channel: HotelMessageChannel;
    targetSegment: HotelCampaignSegment;
    subject?: string;
    body: string;
    scheduledAt?: string | null;
  },
): Promise<HotelCrmCampaign> {
  assertTenantId(rid);
  const id = newId('hcpn');
  const now = new Date().toISOString();
  const row = {
    id,
    restaurant_id: rid,
    name: input.name.trim().slice(0, 180),
    channel: input.channel,
    target_segment: input.targetSegment,
    subject: (input.subject || '').trim().slice(0, 200),
    body: input.body.trim(),
    status: input.scheduledAt ? 'SCHEDULED' : 'DRAFT',
    scheduled_at: input.scheduledAt || null,
    sent_at: null,
    recipients_count: 0,
    skipped_no_consent_count: 0,
    created_by_user_id: auth.userId,
    created_at: now,
    updated_at: now,
  };
  await withTransaction(async (trx) => {
    await trx('hotel_crm_campaigns').insert(row);
    await recordAudit(trx, {
      actorUserId: auth.userId,
      actorEmail: auth.email,
      actorRole: auth.role,
      restaurantId: rid,
      action: 'HOTEL_CRM_CAMPAIGN_CREATED',
      targetType: 'HOTEL_CRM_CAMPAIGN',
      targetId: id,
      details: `Campagne "${row.name}" (${row.target_segment})`,
    });
  });
  return mapCampaignRow(row);
}

export async function sendCampaign(
  rid: string,
  auth: AuthContext,
  campaignId: string,
): Promise<HotelCrmCampaign> {
  assertTenantId(rid);
  const now = new Date().toISOString();
  const cutoff30 = new Date(Date.now() - 30 * 86_400_000).toISOString().slice(0, 10);
  const cutoff90 = new Date(Date.now() - 90 * 86_400_000).toISOString().slice(0, 10);

  return withTransaction(async (trx) => {
    const campaign = (await trx('hotel_crm_campaigns')
      .where({ id: campaignId, restaurant_id: rid })
      .first()) as Record<string, unknown> | undefined;
    if (!campaign) throw new AppError(404, 'Campagne introuvable.');
    if (String(campaign.status) === 'SENT') {
      throw new AppError(409, 'Cette campagne a déjà été envoyée.');
    }

    const guests = (await trx('hotel_guests')
      .where({ restaurant_id: rid })
      .whereNull('anonymized_at')) as Array<Record<string, unknown>>;

    const stays = (await trx('hotel_stays')
      .where({ restaurant_id: rid })
      .whereNotNull('guest_id')
      .whereNotIn('status', ['CANCELLED'])
      .select('guest_id', 'check_in_date')) as Array<{ guest_id: string; check_in_date: string }>;

    const lastStayByGuest = new Map<string, string>();
    for (const s of stays) {
      const prev = lastStayByGuest.get(s.guest_id);
      if (!prev || s.check_in_date > prev) lastStayByGuest.set(s.guest_id, s.check_in_date);
    }

    const segment = String(campaign.target_segment || 'CONSENTED_ONLY') as HotelCampaignSegment;
    const channel = String(campaign.channel || 'WHATSAPP') as HotelMessageChannel;
    const bodyTemplate = String(campaign.body || '');
    const subjectTemplate = String(campaign.subject || campaign.name || '');

    let recipientsCount = 0;
    let skippedNoConsentCount = 0;

    for (const g of guests) {
      if (toBool(g.blacklisted)) continue;
      const gid = String(g.id);
      const lastDate = lastStayByGuest.get(gid) || null;
      const isVip = toBool(g.vip_status) || String(g.vip_tier || 'NONE') !== 'NONE';
      const tier = String(g.loyalty_tier || 'BRONZE').toUpperCase();
      const matchesSegment =
        segment === 'ALL' ||
        segment === 'CONSENTED_ONLY' ||
        (segment === 'VIP' && isVip) ||
        (segment === 'LOYALTY_GOLD_PLUS' && (tier === 'GOLD' || tier === 'PLATINUM')) ||
        (segment === 'CORPORATE' && Boolean(g.company_id)) ||
        (segment === 'RECENT_30D' && Boolean(lastDate && lastDate >= cutoff30)) ||
        (segment === 'INACTIVE_90D' && (!lastDate || lastDate < cutoff90));
      if (!matchesSegment) continue;

      if (!toBool(g.consent_marketing)) {
        skippedNoConsentCount += 1;
        continue;
      }

      const recipient =
        channel === 'EMAIL' ? String(g.email || '').trim() : String(g.phone || '').trim();
      if (!recipient) continue;

      const personalizedBody = bodyTemplate
        .replace(/\{\{nom\}\}/gi, String(g.full_name || 'Client'))
        .replace(/\{\{palier\}\}/gi, tier)
        .replace(/\{\{points\}\}/gi, String(g.loyalty_points || 0));

      await trx('hotel_messages').insert({
        id: newId('hmg'),
        restaurant_id: rid,
        stay_id: null,
        guest_id: gid,
        company_id: g.company_id ? String(g.company_id) : null,
        campaign_id: campaignId,
        channel,
        event_type: 'CAMPAIGN',
        recipient,
        subject: subjectTemplate,
        body: personalizedBody,
        status: 'LOGGED',
        created_at: now,
      });
      recipientsCount += 1;
    }

    await trx('hotel_crm_campaigns')
      .where({ id: campaignId, restaurant_id: rid })
      .update({
        status: 'SENT',
        sent_at: now,
        recipients_count: recipientsCount,
        skipped_no_consent_count: skippedNoConsentCount,
        updated_at: now,
      });

    await recordAudit(trx, {
      actorUserId: auth.userId,
      actorEmail: auth.email,
      actorRole: auth.role,
      restaurantId: rid,
      action: 'HOTEL_CRM_CAMPAIGN_SENT',
      targetType: 'HOTEL_CRM_CAMPAIGN',
      targetId: campaignId,
      details: `Campagne envoyée : ${recipientsCount} destinataire(s), ${skippedNoConsentCount} ignoré(s) sans consentement`,
    });

    const next = (await trx('hotel_crm_campaigns')
      .where({ id: campaignId, restaurant_id: rid })
      .first()) as Record<string, unknown>;
    return mapCampaignRow(next);
  });
}

// =========================================================================
// 10. NOTIFICATIONS AUTOMATIQUES
// =========================================================================

function mapAutomationRow(row: Record<string, unknown>): HotelCrmAutomationRule {
  return {
    id: String(row.id),
    restaurantId: String(row.restaurant_id),
    eventType: String(row.event_type) as HotelMessageEventType,
    channel: String(row.channel || 'WHATSAPP') as HotelMessageChannel,
    enabled: toBool(row.enabled, true),
    offsetHours: Math.round(Number(row.offset_hours || 0)),
    subjectTemplate: String(row.subject_template || ''),
    bodyTemplate: String(row.body_template || ''),
    requireMarketingConsent: toBool(row.require_marketing_consent, false),
    createdAt: String(row.created_at || ''),
    updatedAt: String(row.updated_at || ''),
  };
}

export async function listAutomationRules(rid: string): Promise<HotelCrmAutomationRule[]> {
  assertTenantId(rid);
  return withTransaction(async (trx) => {
    const rows = (await trx('hotel_crm_automation_rules')
      .where({ restaurant_id: rid })
      .orderBy('event_type', 'asc')) as Array<Record<string, unknown>>;
    return rows.map(mapAutomationRow);
  });
}

export async function upsertAutomationRule(
  rid: string,
  auth: AuthContext,
  eventType: HotelMessageEventType,
  input: {
    channel: HotelMessageChannel;
    enabled: boolean;
    offsetHours?: number;
    subjectTemplate?: string;
    bodyTemplate: string;
    requireMarketingConsent?: boolean;
  },
): Promise<HotelCrmAutomationRule> {
  assertTenantId(rid);
  const now = new Date().toISOString();

  const row = await withTransaction(async (trx) => {
    const existing = (await trx('hotel_crm_automation_rules')
      .where({ restaurant_id: rid, event_type: eventType })
      .first()) as Record<string, unknown> | undefined;

    if (existing) {
      await trx('hotel_crm_automation_rules')
        .where({ id: String(existing.id), restaurant_id: rid })
        .update({
          channel: input.channel,
          enabled: input.enabled ? 1 : 0,
          offset_hours: Math.round(input.offsetHours || 0),
          subject_template: (input.subjectTemplate || '').trim().slice(0, 200),
          body_template: input.bodyTemplate.trim(),
          require_marketing_consent: input.requireMarketingConsent ? 1 : 0,
          updated_at: now,
        });
    } else {
      await trx('hotel_crm_automation_rules').insert({
        id: newId('har'),
        restaurant_id: rid,
        event_type: eventType,
        channel: input.channel,
        enabled: input.enabled ? 1 : 0,
        offset_hours: Math.round(input.offsetHours || 0),
        subject_template: (input.subjectTemplate || '').trim().slice(0, 200),
        body_template: input.bodyTemplate.trim(),
        require_marketing_consent: input.requireMarketingConsent ? 1 : 0,
        created_at: now,
        updated_at: now,
      });
    }

    await recordAudit(trx, {
      actorUserId: auth.userId,
      actorEmail: auth.email,
      actorRole: auth.role,
      restaurantId: rid,
      action: 'HOTEL_CRM_AUTOMATION_UPDATED',
      targetType: 'HOTEL_CRM_AUTOMATION',
      targetId: eventType,
      details: `Règle ${eventType} (${input.enabled ? 'active' : 'inactive'}, ${input.channel})`,
    });

    return (await trx('hotel_crm_automation_rules')
      .where({ restaurant_id: rid, event_type: eventType })
      .first()) as Record<string, unknown>;
  });

  return mapAutomationRow(row);
}

export async function triggerAutomaticNotification(
  trx: Knex.Transaction,
  rid: string,
  eventType: HotelMessageEventType,
  ctx: {
    guestId?: string | null;
    stayId?: string | null;
    companyId?: string | null;
    guestName?: string;
    guestEmail?: string;
    guestPhone?: string;
    reference?: string;
    roomNumber?: string;
    checkInDate?: string;
    checkOutDate?: string;
    loyaltyTier?: string;
    loyaltyPoints?: number;
  },
): Promise<void> {
  if (!(await trx.schema.hasTable('hotel_crm_automation_rules'))) return;
  const rule = (await trx('hotel_crm_automation_rules')
    .where({ restaurant_id: rid, event_type: eventType })
    .first()) as Record<string, unknown> | undefined;
  if (!rule || !toBool(rule.enabled)) return;

  if (ctx.guestId) {
    const guest = (await trx('hotel_guests')
      .where({ id: ctx.guestId, restaurant_id: rid })
      .first()) as Record<string, unknown> | undefined;
    if (!guest || guest.anonymized_at) return;
    if (toBool(rule.require_marketing_consent) && !toBool(guest.consent_marketing)) {
      return;
    }
  }

  const channel = String(rule.channel || 'WHATSAPP') as HotelMessageChannel;
  const recipient = channel === 'EMAIL' ? (ctx.guestEmail || '').trim() : (ctx.guestPhone || '').trim();
  if (!recipient) return;

  const interpolate = (tpl: string) =>
    tpl
      .replace(/\{\{nom\}\}/gi, ctx.guestName || 'Client')
      .replace(/\{\{reference\}\}/gi, ctx.reference || '')
      .replace(/\{\{chambre\}\}/gi, ctx.roomNumber || '')
      .replace(/\{\{arrivee\}\}/gi, ctx.checkInDate || '')
      .replace(/\{\{depart\}\}/gi, ctx.checkOutDate || '')
      .replace(/\{\{palier\}\}/gi, ctx.loyaltyTier || '')
      .replace(/\{\{points\}\}/gi, String(ctx.loyaltyPoints ?? ''));

  await trx('hotel_messages').insert({
    id: newId('hmg'),
    restaurant_id: rid,
    stay_id: ctx.stayId || null,
    guest_id: ctx.guestId || null,
    company_id: ctx.companyId || null,
    campaign_id: null,
    channel,
    event_type: eventType,
    recipient,
    subject: interpolate(String(rule.subject_template || '')),
    body: interpolate(String(rule.body_template || '')),
    status: 'LOGGED',
    created_at: new Date().toISOString(),
  });
}

// =========================================================================
// 11. CONSENTEMENTS, RÉTENTION & ANONYMISATION RGPD
// =========================================================================

export async function updateGuestConsent(
  rid: string,
  auth: AuthContext,
  guestId: string,
  input: {
    consentMarketing?: boolean;
    consentDataProcessing?: boolean;
    retentionUntil?: string | null;
  },
): Promise<HotelGuest> {
  assertTenantId(rid);
  const now = new Date().toISOString();

  const row = await withTransaction(async (trx) => {
    const existing = (await trx('hotel_guests')
      .where({ id: guestId, restaurant_id: rid })
      .first()) as Record<string, unknown> | undefined;
    if (!existing) throw new AppError(404, 'Fiche client introuvable.');
    if (existing.anonymized_at) throw new AppError(409, 'Cette fiche est déjà anonymisée.');

    const patch: Record<string, unknown> = {
      consent_updated_at: now,
      updated_at: now,
    };
    if (input.consentMarketing !== undefined) patch.consent_marketing = input.consentMarketing ? 1 : 0;
    if (input.consentDataProcessing !== undefined) patch.consent_data_processing = input.consentDataProcessing ? 1 : 0;
    if (input.retentionUntil !== undefined) patch.retention_until = input.retentionUntil || null;

    await trx('hotel_guests').where({ id: guestId, restaurant_id: rid }).update(patch);
    await recordAudit(trx, {
      actorUserId: auth.userId,
      actorEmail: auth.email,
      actorRole: auth.role,
      restaurantId: rid,
      action: 'HOTEL_GUEST_CONSENT_UPDATED',
      targetType: 'HOTEL_GUEST',
      targetId: guestId,
      details: `Consentements mis à jour (marketing=${patch.consent_marketing ?? existing.consent_marketing})`,
    });
    return (await trx('hotel_guests').where({ id: guestId, restaurant_id: rid }).first()) as Record<
      string,
      unknown
    >;
  });
  return mapGuestSafeRow(row);
}

export async function listRetentionCandidates(rid: string): Promise<HotelGuest[]> {
  assertTenantId(rid);
  const today = new Date().toISOString().slice(0, 10);
  return withTransaction(async (trx) => {
    const rows = (await trx('hotel_guests')
      .where({ restaurant_id: rid })
      .whereNull('anonymized_at')
      .whereNotNull('retention_until')
      .andWhere('retention_until', '<=', today)
      .orderBy('retention_until', 'asc')) as Array<Record<string, unknown>>;
    return rows.map((r) => mapGuestSafeRow(r));
  });
}

export async function anonymizeGuest(
  rid: string,
  auth: AuthContext,
  guestId: string,
  reason: string,
): Promise<HotelGuest> {
  assertTenantId(rid);
  if (!hasPermission(auth.permissions, 'hotel:manage')) {
    throw new AppError(403, 'Droit hotel:manage requis pour anonymiser une fiche client.');
  }
  const cleanReason = reason.trim().slice(0, 240);
  if (cleanReason.length < 5) {
    throw new AppError(400, 'Veuillez fournir un motif d’au moins 5 caractères.');
  }
  const now = new Date().toISOString();
  const anonLabel = `Client anonymisé #${guestId.slice(-6).toUpperCase()}`;

  const next = await withTransaction(async (trx) => {
    const existing = (await trx('hotel_guests')
      .where({ id: guestId, restaurant_id: rid })
      .first()) as Record<string, unknown> | undefined;
    if (!existing) throw new AppError(404, 'Fiche client introuvable.');
    if (existing.anonymized_at) throw new AppError(409, 'Cette fiche client est déjà anonymisée.');

    await trx('hotel_guests').where({ id: guestId, restaurant_id: rid }).update({
      full_name: anonLabel,
      phone: '',
      email: '',
      date_of_birth: null,
      address: '',
      city: '',
      country: '',
      id_number: '',
      id_number_encrypted: '',
      id_number_masked: '',
      id_expiry_date: null,
      nationality: '',
      preferences: '',
      preferences_json: '{}',
      vip_notes: '',
      notes: '',
      tags_json: '[]',
      consent_marketing: 0,
      consent_data_processing: 0,
      consent_updated_at: now,
      anonymized_at: now,
      updated_at: now,
    });

    // Remove protected identity documents
    await trx('hotel_guest_documents').where({ restaurant_id: rid, guest_id: guestId }).del();

    // Scrub direct PII on historical stays while preserving financial amounts & dates
    await trx('hotel_stays').where({ restaurant_id: rid, guest_id: guestId }).update({
      guest_name: anonLabel,
      guest_phone: '',
      guest_email: '',
      guest_id_number: '',
      updated_at: now,
    });

    // Scrub recipient PII from logged messages
    await trx('hotel_messages').where({ restaurant_id: rid, guest_id: guestId }).update({
      recipient: 'anonymise',
    });

    await logSensitiveGuestAccess(trx, rid, auth, {
      guestId,
      accessType: 'ANONYMIZE_GUEST',
      resourceType: 'HOTEL_GUEST',
      resourceId: guestId,
      reason: cleanReason,
    });
    await recordAudit(trx, {
      actorUserId: auth.userId,
      actorEmail: auth.email,
      actorRole: auth.role,
      restaurantId: rid,
      action: 'HOTEL_GUEST_ANONYMIZED',
      targetType: 'HOTEL_GUEST',
      targetId: guestId,
      details: `Anonymisation RGPD exécutée — motif: ${cleanReason}`,
    });

    return (await trx('hotel_guests').where({ id: guestId, restaurant_id: rid }).first()) as Record<
      string,
      unknown
    >;
  });

  return mapGuestSafeRow(next);
}

export async function listSensitiveAccessLogs(
  rid: string,
  guestId?: string,
): Promise<HotelGuestAccessLog[]> {
  assertTenantId(rid);
  return withTransaction(async (trx) => {
    let query = trx('hotel_guest_access_logs')
      .where({ restaurant_id: rid })
      .orderBy('created_at', 'desc')
      .limit(200);
    if (guestId) query = query.andWhere('guest_id', guestId);
    const rows = (await query) as Array<Record<string, unknown>>;
    return rows.map(mapAccessLogRow);
  });
}
