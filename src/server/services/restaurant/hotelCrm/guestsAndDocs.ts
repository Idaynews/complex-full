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
import { ALLOWED_DOCUMENT_MIMES, MAX_DOCUMENT_DATA_CHARS, computeLoyaltyTier, decryptSensitiveField, encryptSensitiveField, logSensitiveGuestAccess, mapCompanyExtendedRow, mapGuestSafeRow, maskIdNumber, parseJsonArray, parseJsonObject } from './shared.ts';

export async function getCrmOverview(rid: string): Promise<HotelCrmOverview> {
  assertTenantId(rid);
  const today = new Date().toISOString().slice(0, 10);

  return withTransaction(async (trx) => {
    const guests = (await trx('hotel_guests')
      .where({ restaurant_id: rid })
      .select(
        'vip_status',
        'vip_tier',
        'blacklisted',
        'consent_marketing',
        'loyalty_tier',
        'loyalty_points',
        'retention_until',
        'anonymized_at',
      )) as Array<Record<string, unknown>>;

    let vipGuests = 0;
    let blacklistedGuests = 0;
    let consentedMarketingGuests = 0;
    let retentionDueCount = 0;
    let totalLoyaltyPoints = 0;
    const loyaltyByTier: Record<HotelLoyaltyTier, number> = {
      BRONZE: 0,
      SILVER: 0,
      GOLD: 0,
      PLATINUM: 0,
    };

    for (const g of guests) {
      const isAnon = Boolean(g.anonymized_at);
      if (!isAnon && (toBool(g.vip_status) || String(g.vip_tier || 'NONE') !== 'NONE')) {
        vipGuests += 1;
      }
      if (toBool(g.blacklisted)) blacklistedGuests += 1;
      if (!isAnon && toBool(g.consent_marketing)) consentedMarketingGuests += 1;
      if (!isAnon && g.retention_until && String(g.retention_until) <= today) {
        retentionDueCount += 1;
      }
      const pts = Math.max(0, Math.round(Number(g.loyalty_points || 0)));
      totalLoyaltyPoints += pts;
      const tier = String(g.loyalty_tier || computeLoyaltyTier(pts)).toUpperCase() as HotelLoyaltyTier;
      if (tier in loyaltyByTier) {
        loyaltyByTier[tier] += 1;
      } else {
        loyaltyByTier.BRONZE += 1;
      }
    }

    const companies = (await trx('hotel_companies')
      .where({ restaurant_id: rid, active: 1 })
      .select('id', 'credit_limit_xof')) as Array<{ id: string; credit_limit_xof: number }>;

    const companyStays = (await trx('hotel_stays')
      .where({ restaurant_id: rid })
      .whereNotNull('company_id')
      .whereNotIn('status', ['CANCELLED', 'NO_SHOW'])
      .select('company_id', 'total_charges_xof', 'total_paid_xof')) as Array<{
      company_id: string;
      total_charges_xof: number;
      total_paid_xof: number;
    }>;

    const outstandingByComp = new Map<string, number>();
    for (const s of companyStays) {
      const prev = outstandingByComp.get(s.company_id) || 0;
      outstandingByComp.set(
        s.company_id,
        prev + Math.max(0, Math.round(Number(s.total_charges_xof || 0) - Number(s.total_paid_xof || 0))),
      );
    }
    let creditExceededCompanies = 0;
    for (const c of companies) {
      const lim = Math.round(Number(c.credit_limit_xof || 0));
      if (lim > 0 && (outstandingByComp.get(c.id) || 0) > lim) {
        creditExceededCompanies += 1;
      }
    }

    const openComplaintsRow = (await trx('hotel_guest_complaints')
      .where({ restaurant_id: rid })
      .whereIn('status', ['OPEN', 'IN_PROGRESS'])
      .count<{ cnt: string | number }>('* as cnt')
      .first()) || { cnt: 0 };

    const campaignsSentRow = (await trx('hotel_crm_campaigns')
      .where({ restaurant_id: rid, status: 'SENT' })
      .count<{ cnt: string | number }>('* as cnt')
      .first()) || { cnt: 0 };

    const messagesRow = (await trx('hotel_messages')
      .where({ restaurant_id: rid })
      .count<{ cnt: string | number }>('* as cnt')
      .first()) || { cnt: 0 };

    return {
      totalGuests: guests.filter((g) => !g.anonymized_at).length,
      vipGuests,
      blacklistedGuests,
      consentedMarketingGuests,
      retentionDueCount,
      activeCompanies: companies.length,
      creditExceededCompanies,
      openComplaintsCount: Number(openComplaintsRow.cnt || 0),
      totalLoyaltyPoints,
      campaignsSentCount: Number(campaignsSentRow.cnt || 0),
      messagesCount: Number(messagesRow.cnt || 0),
      loyaltyByTier,
    };
  });
}

// =========================================================================
// 4. FICHE CLIENT 360° & CONSULTATION SENSIBLE PROTÉGÉE
// =========================================================================

export function mapStayRowBasic(row: Record<string, unknown>): HotelStay {
  const charges = Math.round(Number(row.total_charges_xof || 0));
  const paid = Math.round(Number(row.total_paid_xof || 0));
  return {
    id: String(row.id),
    restaurantId: String(row.restaurant_id),
    roomId: String(row.room_id),
    roomNumber: row.room_number ? String(row.room_number) : undefined,
    roomTypeId: String(row.room_type_id),
    roomTypeName: row.room_type_name ? String(row.room_type_name) : undefined,
    reference: String(row.reference),
    guestName: String(row.guest_name),
    guestPhone: String(row.guest_phone || ''),
    guestEmail: String(row.guest_email || ''),
    guestIdType: String(row.guest_id_type || ''),
    guestIdNumber: maskIdNumber(String(row.guest_id_number || '')),
    adults: Math.round(Number(row.adults || 1)),
    children: Math.round(Number(row.children || 0)),
    checkInDate: String(row.check_in_date),
    checkOutDate: String(row.check_out_date),
    actualCheckInAt: row.actual_check_in_at ? String(row.actual_check_in_at) : null,
    actualCheckOutAt: row.actual_check_out_at ? String(row.actual_check_out_at) : null,
    nightlyRateXof: Math.round(Number(row.nightly_rate_xof || 0)),
    nightsCount: Math.max(1, Math.round(Number(row.nights_count || 1))),
    status: String(row.status) as HotelStayStatus,
    source: String(row.source || 'DIRECT'),
    boardPlan: String(row.board_plan || 'RO') as 'RO' | 'BB' | 'HB' | 'FB',
    guestId: row.guest_id ? String(row.guest_id) : null,
    companyId: row.company_id ? String(row.company_id) : null,
    promoCode: String(row.promo_code || ''),
    discountXof: Math.round(Number(row.discount_xof || 0)),
    notes: String(row.notes || ''),
    totalChargesXof: charges,
    totalPaidXof: paid,
    balanceDueXof: Math.max(0, charges - paid),
    blacklistOverrideByUserId: row.blacklist_override_by_user_id ? String(row.blacklist_override_by_user_id) : null,
    blacklistOverrideReason: String(row.blacklist_override_reason || ''),
    blacklistOverrideAt: row.blacklist_override_at ? String(row.blacklist_override_at) : null,
    createdByUserId: row.created_by_user_id ? String(row.created_by_user_id) : null,
    createdAt: String(row.created_at || ''),
    updatedAt: String(row.updated_at || ''),
  };
}

function mapDocumentMetaRow(row: Record<string, unknown>): HotelGuestDocumentMeta {
  const encDocNum = String(row.doc_number_encrypted || '').trim();
  return {
    id: String(row.id),
    restaurantId: String(row.restaurant_id),
    guestId: String(row.guest_id),
    docType: String(row.doc_type || 'CNI') as HotelGuestDocType,
    docNumberMasked: String(row.doc_number_masked || (encDocNum ? '••••' : '')),
    issuingCountry: String(row.issuing_country || ''),
    issuedDate: row.issued_date ? String(row.issued_date) : null,
    expiryDate: row.expiry_date ? String(row.expiry_date) : null,
    fileName: String(row.file_name || ''),
    mimeType: String(row.mime_type || ''),
    hasFile: Boolean(String(row.file_data_encrypted || '').trim()),
    verified: toBool(row.verified),
    notes: String(row.notes || ''),
    uploadedByUserId: row.uploaded_by_user_id ? String(row.uploaded_by_user_id) : null,
    createdAt: String(row.created_at || ''),
    updatedAt: String(row.updated_at || ''),
  };
}

function mapComplaintRow(row: Record<string, unknown>): HotelGuestComplaint {
  return {
    id: String(row.id),
    restaurantId: String(row.restaurant_id),
    guestId: String(row.guest_id),
    guestName: row.guest_name ? String(row.guest_name) : undefined,
    stayId: row.stay_id ? String(row.stay_id) : null,
    stayReference: row.stay_reference ? String(row.stay_reference) : null,
    roomId: row.room_id ? String(row.room_id) : null,
    roomNumber: row.room_number ? String(row.room_number) : null,
    category: String(row.category || 'OTHER') as HotelComplaintCategory,
    severity: String(row.severity || 'MEDIUM') as HotelComplaintSeverity,
    status: String(row.status || 'OPEN') as HotelComplaintStatus,
    subject: String(row.subject || ''),
    description: String(row.description || ''),
    resolutionNotes: String(row.resolution_notes || ''),
    compensationXof: Math.round(Number(row.compensation_xof || 0)),
    assignedTo: String(row.assigned_to || ''),
    reportedAt: String(row.reported_at || ''),
    resolvedAt: row.resolved_at ? String(row.resolved_at) : null,
    createdByUserId: row.created_by_user_id ? String(row.created_by_user_id) : null,
    createdAt: String(row.created_at || ''),
    updatedAt: String(row.updated_at || ''),
  };
}

export function mapLoyaltyRow(row: Record<string, unknown>): HotelLoyaltyTransaction {
  return {
    id: String(row.id),
    restaurantId: String(row.restaurant_id),
    guestId: String(row.guest_id),
    guestName: row.guest_name ? String(row.guest_name) : undefined,
    stayId: row.stay_id ? String(row.stay_id) : null,
    txType: String(row.tx_type || 'ADJUST') as HotelLoyaltyTxType,
    pointsDelta: Math.round(Number(row.points_delta || 0)),
    balanceAfter: Math.round(Number(row.balance_after || 0)),
    reason: String(row.reason || ''),
    createdByUserId: row.created_by_user_id ? String(row.created_by_user_id) : null,
    createdAt: String(row.created_at || ''),
  };
}

export function mapAccessLogRow(row: Record<string, unknown>): HotelGuestAccessLog {
  return {
    id: String(row.id),
    restaurantId: String(row.restaurant_id),
    guestId: row.guest_id ? String(row.guest_id) : null,
    actorUserId: String(row.actor_user_id || ''),
    actorEmail: String(row.actor_email || ''),
    actorRole: String(row.actor_role || ''),
    accessType: String(row.access_type) as HotelGuestAccessType,
    resourceType: String(row.resource_type || ''),
    resourceId: String(row.resource_id || ''),
    reason: String(row.reason || ''),
    createdAt: String(row.created_at || ''),
  };
}

function mapMessageRowBasic(row: Record<string, unknown>): HotelMessageLog {
  return {
    id: String(row.id),
    restaurantId: String(row.restaurant_id),
    stayId: row.stay_id ? String(row.stay_id) : null,
    guestId: row.guest_id ? String(row.guest_id) : null,
    companyId: row.company_id ? String(row.company_id) : null,
    campaignId: row.campaign_id ? String(row.campaign_id) : null,
    channel: String(row.channel || 'WHATSAPP') as HotelMessageChannel,
    eventType: String(row.event_type || 'CUSTOM') as HotelMessageEventType,
    recipient: String(row.recipient || ''),
    subject: String(row.subject || ''),
    body: String(row.body || ''),
    status: String(row.status || 'LOGGED') as 'SENT' | 'LOGGED',
    createdAt: String(row.created_at || ''),
  };
}

export async function getGuestProfile360(
  rid: string,
  auth: AuthContext,
  guestId: string,
): Promise<HotelGuestProfile360> {
  assertTenantId(rid);
  const canManage = hasPermission(auth.permissions, 'hotel:manage');

  return withTransaction(async (trx) => {
    const guestRow = (await trx('hotel_guests')
      .where({ id: guestId, restaurant_id: rid })
      .first()) as Record<string, unknown> | undefined;
    if (!guestRow) {
      throw new AppError(404, 'Fiche client introuvable pour cet établissement.');
    }

    let company: HotelCompany | null = null;
    if (guestRow.company_id) {
      const compRow = (await trx('hotel_companies')
        .where({ id: String(guestRow.company_id), restaurant_id: rid })
        .first()) as Record<string, unknown> | undefined;
      if (compRow) {
        company = mapCompanyExtendedRow(compRow);
      }
    }

    const stayRows = (await trx('hotel_stays as s')
      .leftJoin('hotel_rooms as r', 'r.id', 's.room_id')
      .leftJoin('hotel_room_types as rt', 'rt.id', 's.room_type_id')
      .where({ 's.restaurant_id': rid, 's.guest_id': guestId })
      .select('s.*', 'r.number as room_number', 'rt.name as room_type_name')
      .orderBy('s.check_in_date', 'desc')) as Array<Record<string, unknown>>;

    const stayIds = stayRows.map((s) => String(s.id));
    const stays = stayRows.map(mapStayRowBasic);

    let folioRows: Array<Record<string, unknown>> = [];
    let paymentRows: Array<Record<string, unknown>> = [];
    const stayRefMap = new Map(stays.map((s) => [s.id, s.reference]));
    if (stayIds.length > 0) {
      folioRows = (await trx('hotel_folio_items')
        .where({ restaurant_id: rid })
        .whereIn('stay_id', stayIds)) as Array<Record<string, unknown>>;
      paymentRows = (await trx('hotel_payments')
        .where({ restaurant_id: rid })
        .whereIn('stay_id', stayIds)
        .orderBy('created_at', 'desc')) as Array<Record<string, unknown>>;
    }

    const expMap = new Map<HotelFolioCategory, { amountXof: number; count: number }>();
    for (const f of folioRows) {
      const cat = String(f.category || 'OTHER') as HotelFolioCategory;
      const prev = expMap.get(cat) || { amountXof: 0, count: 0 };
      prev.amountXof += Math.round(Number(f.total_xof || 0));
      prev.count += 1;
      expMap.set(cat, prev);
    }
    const expensesByCategory: HotelGuestExpenseBreakdown[] = Array.from(expMap.entries())
      .map(([category, v]) => ({
        category,
        label: HOTEL_FOLIO_CATEGORY_LABELS[category] || category,
        amountXof: v.amountXof,
        count: v.count,
      }))
      .sort((a, b) => b.amountXof - a.amountXof);

    const payments: Array<HotelPayment & { stayReference?: string }> = paymentRows.map((p) => ({
      id: String(p.id),
      restaurantId: String(p.restaurant_id),
      stayId: String(p.stay_id),
      stayReference: stayRefMap.get(String(p.stay_id)),
      amountXof: Math.round(Number(p.amount_xof || 0)),
      method: String(p.method || 'CASH') as HotelPaymentMethod,
      reference: String(p.reference || ''),
      notes: String(p.notes || ''),
      receivedByUserId: p.received_by_user_id ? String(p.received_by_user_id) : null,
      createdAt: String(p.created_at || ''),
    }));

    const docRows = (await trx('hotel_guest_documents')
      .where({ restaurant_id: rid, guest_id: guestId })
      .orderBy('created_at', 'desc')) as Array<Record<string, unknown>>;
    const documents = docRows.map(mapDocumentMetaRow);

    const complaintRows = (await trx('hotel_guest_complaints as c')
      .leftJoin('hotel_stays as s', 's.id', 'c.stay_id')
      .leftJoin('hotel_rooms as r', 'r.id', 'c.room_id')
      .where({ 'c.restaurant_id': rid, 'c.guest_id': guestId })
      .select('c.*', 's.reference as stay_reference', 'r.number as room_number')
      .orderBy('c.reported_at', 'desc')) as Array<Record<string, unknown>>;
    const complaints = complaintRows.map(mapComplaintRow);

    const loyaltyRows = (await trx('hotel_loyalty_transactions')
      .where({ restaurant_id: rid, guest_id: guestId })
      .orderBy('created_at', 'desc')
      .limit(100)) as Array<Record<string, unknown>>;
    const loyaltyTransactions = loyaltyRows.map(mapLoyaltyRow);

    let msgQuery = trx('hotel_messages')
      .where({ restaurant_id: rid })
      .andWhere((qb) => {
        qb.where('guest_id', guestId);
        if (stayIds.length > 0) {
          qb.orWhereIn('stay_id', stayIds);
        }
      })
      .orderBy('created_at', 'desc')
      .limit(100);
    const msgRows = (await msgQuery) as Array<Record<string, unknown>>;
    const messages = msgRows.map(mapMessageRowBasic);

    let accessLogs: HotelGuestAccessLog[] | undefined;
    if (canManage) {
      const logRows = (await trx('hotel_guest_access_logs')
        .where({ restaurant_id: rid, guest_id: guestId })
        .orderBy('created_at', 'desc')
        .limit(100)) as Array<Record<string, unknown>>;
      accessLogs = logRows.map(mapAccessLogRow);
    }

    const activeStays = stays.filter((s) => s.status !== 'CANCELLED' && s.status !== 'NO_SHOW');
    const completedStays = stays.filter((s) => s.status === 'CHECKED_OUT');
    const cancelledCount = stays.filter((s) => s.status === 'CANCELLED').length;
    const noShowCount = stays.filter((s) => s.status === 'NO_SHOW').length;
    const totalNights = activeStays.reduce((sum, s) => sum + s.nightsCount, 0);
    const totalSpentXof = activeStays.reduce((sum, s) => sum + s.totalChargesXof, 0);
    const totalPaidXof = activeStays.reduce((sum, s) => sum + s.totalPaidXof, 0);
    const outstandingBalanceXof = activeStays.reduce((sum, s) => sum + s.balanceDueXof, 0);
    const roomTypeCounts = new Map<string, number>();
    for (const s of activeStays) {
      if (s.roomTypeName) {
        roomTypeCounts.set(s.roomTypeName, (roomTypeCounts.get(s.roomTypeName) || 0) + 1);
      }
    }
    let favoriteRoomTypeName: string | null = null;
    let bestCount = 0;
    for (const [name, cnt] of roomTypeCounts.entries()) {
      if (cnt > bestCount) {
        bestCount = cnt;
        favoriteRoomTypeName = name;
      }
    }

    const guest = mapGuestSafeRow(guestRow, company?.name || null);
    guest.staysCount = activeStays.length;
    guest.nightsCount = totalNights;
    guest.totalSpentXof = totalSpentXof;
    guest.outstandingBalanceXof = outstandingBalanceXof;
    guest.openComplaintsCount = complaints.filter((c) => c.status === 'OPEN' || c.status === 'IN_PROGRESS').length;
    guest.documentsCount = documents.length;
    guest.lastStayDate = activeStays[0]?.checkInDate || null;

    return {
      guest,
      company,
      stats: {
        staysCount: activeStays.length,
        completedStaysCount: completedStays.length,
        cancelledCount,
        noShowCount,
        totalNights,
        totalSpentXof,
        totalPaidXof,
        outstandingBalanceXof,
        avgSpendPerStayXof: activeStays.length > 0 ? Math.round(totalSpentXof / activeStays.length) : 0,
        lastStayDate: activeStays[0]?.checkInDate || null,
        favoriteRoomTypeName,
      },
      stays,
      expensesByCategory,
      payments,
      documents,
      complaints,
      loyaltyTransactions,
      messages,
      accessLogs,
    };
  });
}

export async function revealGuestSensitiveData(
  rid: string,
  auth: AuthContext,
  guestId: string,
  reason: string,
): Promise<{ guestId: string; idType: HotelIdType; idNumber: string; idExpiryDate: string | null }> {
  assertTenantId(rid);
  if (!hasPermission(auth.permissions, 'hotel:manage')) {
    throw new AppError(403, 'Droit hotel:manage requis pour consulter un numéro de pièce complet.');
  }
  const cleanReason = reason.trim().slice(0, 240);
  if (cleanReason.length < 3) {
    throw new AppError(400, 'Veuillez indiquer le motif de consultation.');
  }

  return withTransaction(async (trx) => {
    const row = (await trx('hotel_guests')
      .where({ id: guestId, restaurant_id: rid })
      .first()) as Record<string, unknown> | undefined;
    if (!row) throw new AppError(404, 'Fiche client introuvable.');

    const enc = String(row.id_number_encrypted || '').trim();
    const raw = enc ? decryptSensitiveField(enc) : String(row.id_number || '').trim();

    await logSensitiveGuestAccess(trx, rid, auth, {
      guestId,
      accessType: 'VIEW_ID_NUMBER',
      resourceType: 'HOTEL_GUEST',
      resourceId: guestId,
      reason: cleanReason,
    });
    // Record PII-free audit event (never log the revealed ID number)
    await recordAudit(trx, {
      actorUserId: auth.userId,
      actorEmail: auth.email,
      actorRole: auth.role,
      restaurantId: rid,
      action: 'HOTEL_GUEST_ID_REVEALED',
      targetType: 'HOTEL_GUEST',
      targetId: guestId,
      details: `Consultation n° pièce autorisée — motif: ${cleanReason}`,
    });

    return {
      guestId,
      idType: String(row.id_type || 'CNI') as HotelIdType,
      idNumber: raw,
      idExpiryDate: row.id_expiry_date ? String(row.id_expiry_date) : null,
    };
  });
}

// =========================================================================
// 5. DOCUMENTS D'IDENTITÉ PROTÉGÉS
// =========================================================================

export async function listGuestDocuments(rid: string, guestId: string): Promise<HotelGuestDocumentMeta[]> {
  assertTenantId(rid);
  return withTransaction(async (trx) => {
    const guest = await trx('hotel_guests').where({ id: guestId, restaurant_id: rid }).first();
    if (!guest) throw new AppError(404, 'Fiche client introuvable.');
    const rows = (await trx('hotel_guest_documents')
      .where({ restaurant_id: rid, guest_id: guestId })
      .orderBy('created_at', 'desc')) as Array<Record<string, unknown>>;
    return rows.map(mapDocumentMetaRow);
  });
}

export async function createGuestDocument(
  rid: string,
  auth: AuthContext,
  guestId: string,
  input: {
    docType: HotelGuestDocType;
    docNumber?: string;
    issuingCountry?: string;
    issuedDate?: string | null;
    expiryDate?: string | null;
    fileName?: string;
    mimeType?: string;
    fileDataUrl?: string;
    verified?: boolean;
    notes?: string;
  },
): Promise<HotelGuestDocumentMeta> {
  assertTenantId(rid);
  const fileData = (input.fileDataUrl || '').trim();
  const mime = (input.mimeType || '').trim().toLowerCase();
  if (fileData) {
    if (fileData.length > MAX_DOCUMENT_DATA_CHARS) {
      throw new AppError(400, 'Le document dépasse la taille maximale autorisée (5 Mo).');
    }
    const isDataUrl = fileData.startsWith('data:');
    if (isDataUrl) {
      const semiIdx = fileData.indexOf(';');
      const detectedMime = semiIdx > 5 ? fileData.slice(5, semiIdx).toLowerCase() : '';
      if (!ALLOWED_DOCUMENT_MIMES.has(detectedMime)) {
        throw new AppError(400, 'Format de fichier non autorisé (PNG, JPEG, WebP, PDF ou texte uniquement).');
      }
    } else if (mime && !ALLOWED_DOCUMENT_MIMES.has(mime)) {
      throw new AppError(400, 'Format de fichier non autorisé (PNG, JPEG, WebP, PDF ou texte uniquement).');
    }
  }

  const now = new Date().toISOString();
  const id = newId('hgd');
  const rawDocNum = (input.docNumber || '').trim();
  const row = {
    id,
    restaurant_id: rid,
    guest_id: guestId,
    doc_type: input.docType,
    doc_number_encrypted: rawDocNum ? encryptSensitiveField(rawDocNum) : '',
    doc_number_masked: maskIdNumber(rawDocNum),
    issuing_country: (input.issuingCountry || '').trim().slice(0, 80),
    issued_date: input.issuedDate || null,
    expiry_date: input.expiryDate || null,
    file_name: (input.fileName || '').trim().slice(0, 200),
    mime_type: mime,
    file_data_encrypted: fileData ? encryptSensitiveField(fileData) : '',
    verified: input.verified ? 1 : 0,
    notes: (input.notes || '').trim().slice(0, 500),
    uploaded_by_user_id: auth.userId,
    created_at: now,
    updated_at: now,
  };

  await withTransaction(async (trx) => {
    const guest = await trx('hotel_guests').where({ id: guestId, restaurant_id: rid }).first();
    if (!guest) throw new AppError(404, 'Fiche client introuvable.');
    await trx('hotel_guest_documents').insert(row);
    // Record PII-free audit entry
    await recordAudit(trx, {
      actorUserId: auth.userId,
      actorEmail: auth.email,
      actorRole: auth.role,
      restaurantId: rid,
      action: 'HOTEL_GUEST_DOCUMENT_ADDED',
      targetType: 'HOTEL_GUEST_DOCUMENT',
      targetId: id,
      details: `Document ${input.docType} ajouté pour fiche ${guestId}`,
    });
  });

  return mapDocumentMetaRow(row);
}

export async function accessGuestDocument(
  rid: string,
  auth: AuthContext,
  guestId: string,
  docId: string,
  input: { mode: 'VIEW' | 'DOWNLOAD'; reason: string },
): Promise<{
  document: HotelGuestDocumentMeta;
  docNumber: string;
  fileDataUrl: string;
}> {
  assertTenantId(rid);
  if (!hasPermission(auth.permissions, 'hotel:manage')) {
    throw new AppError(403, 'Droit hotel:manage requis pour consulter ou télécharger un document d’identité.');
  }
  const cleanReason = input.reason.trim().slice(0, 240);
  if (cleanReason.length < 3) {
    throw new AppError(400, 'Veuillez préciser le motif de consultation du document.');
  }

  return withTransaction(async (trx) => {
    const row = (await trx('hotel_guest_documents')
      .where({ id: docId, guest_id: guestId, restaurant_id: rid })
      .first()) as Record<string, unknown> | undefined;
    if (!row) throw new AppError(404, 'Document introuvable pour ce client.');

    await logSensitiveGuestAccess(trx, rid, auth, {
      guestId,
      accessType: input.mode === 'DOWNLOAD' ? 'DOWNLOAD_DOCUMENT' : 'VIEW_DOCUMENT',
      resourceType: 'HOTEL_GUEST_DOCUMENT',
      resourceId: docId,
      reason: cleanReason,
    });
    await recordAudit(trx, {
      actorUserId: auth.userId,
      actorEmail: auth.email,
      actorRole: auth.role,
      restaurantId: rid,
      action: 'HOTEL_GUEST_DOCUMENT_ACCESSED',
      targetType: 'HOTEL_GUEST_DOCUMENT',
      targetId: docId,
      details: `Accès ${input.mode} (${String(row.doc_type)}) — motif: ${cleanReason}`,
    });

    return {
      document: mapDocumentMetaRow(row),
      docNumber: decryptSensitiveField(String(row.doc_number_encrypted || '')),
      fileDataUrl: decryptSensitiveField(String(row.file_data_encrypted || '')),
    };
  });
}

export async function deleteGuestDocument(
  rid: string,
  auth: AuthContext,
  guestId: string,
  docId: string,
): Promise<void> {
  assertTenantId(rid);
  if (!hasPermission(auth.permissions, 'hotel:manage')) {
    throw new AppError(403, 'Droit hotel:manage requis pour supprimer un document protégé.');
  }
  await withTransaction(async (trx) => {
    const existing = await trx('hotel_guest_documents')
      .where({ id: docId, guest_id: guestId, restaurant_id: rid })
      .first();
    if (!existing) throw new AppError(404, 'Document introuvable.');
    await trx('hotel_guest_documents')
      .where({ id: docId, guest_id: guestId, restaurant_id: rid })
      .del();
    await recordAudit(trx, {
      actorUserId: auth.userId,
      actorEmail: auth.email,
      actorRole: auth.role,
      restaurantId: rid,
      action: 'HOTEL_GUEST_DOCUMENT_DELETED',
      targetType: 'HOTEL_GUEST_DOCUMENT',
      targetId: docId,
      details: `Document supprimé pour fiche ${guestId}`,
    });
  });
}

// =========================================================================
// 6. RÉCLAMATIONS CLIENTS
// =========================================================================

export async function listGuestComplaints(
  rid: string,
  filters: { guestId?: string; status?: string; severity?: string } = {},
): Promise<HotelGuestComplaint[]> {
  assertTenantId(rid);
  return withTransaction(async (trx) => {
    let query = trx('hotel_guest_complaints as c')
      .leftJoin('hotel_guests as g', 'g.id', 'c.guest_id')
      .leftJoin('hotel_stays as s', 's.id', 'c.stay_id')
      .leftJoin('hotel_rooms as r', 'r.id', 'c.room_id')
      .where({ 'c.restaurant_id': rid })
      .select('c.*', 'g.full_name as guest_name', 's.reference as stay_reference', 'r.number as room_number')
      .orderBy('c.reported_at', 'desc');
    if (filters.guestId) query = query.andWhere('c.guest_id', filters.guestId);
    if (filters.status) query = query.andWhere('c.status', filters.status);
    if (filters.severity) query = query.andWhere('c.severity', filters.severity);
    const rows = (await query) as Array<Record<string, unknown>>;
    return rows.map(mapComplaintRow);
  });
}

export async function createGuestComplaint(
  rid: string,
  auth: AuthContext,
  input: {
    guestId: string;
    stayId?: string | null;
    roomId?: string | null;
    category: HotelComplaintCategory;
    severity?: HotelComplaintSeverity;
    subject: string;
    description?: string;
    compensationXof?: number;
    assignedTo?: string;
  },
): Promise<HotelGuestComplaint> {
  assertTenantId(rid);
  const now = new Date().toISOString();
  const id = newId('hcm');
  const row = await withTransaction(async (trx) => {
    const guest = await trx('hotel_guests').where({ id: input.guestId, restaurant_id: rid }).first();
    if (!guest) throw new AppError(404, 'Fiche client introuvable.');
    if (input.stayId) {
      const stay = await trx('hotel_stays').where({ id: input.stayId, restaurant_id: rid }).first();
      if (!stay) throw new AppError(404, 'Séjour introuvable.');
    }
    if (input.roomId) {
      const room = await trx('hotel_rooms').where({ id: input.roomId, restaurant_id: rid }).first();
      if (!room) throw new AppError(404, 'Chambre introuvable.');
    }

    await trx('hotel_guest_complaints').insert({
      id,
      restaurant_id: rid,
      guest_id: input.guestId,
      stay_id: input.stayId || null,
      room_id: input.roomId || null,
      category: input.category,
      severity: input.severity || 'MEDIUM',
      status: 'OPEN',
      subject: input.subject.trim().slice(0, 200),
      description: (input.description || '').trim(),
      resolution_notes: '',
      compensation_xof: Math.max(0, Math.round(input.compensationXof || 0)),
      assigned_to: (input.assignedTo || '').trim().slice(0, 160),
      reported_at: now,
      resolved_at: null,
      created_by_user_id: auth.userId,
      created_at: now,
      updated_at: now,
    });
    await recordAudit(trx, {
      actorUserId: auth.userId,
      actorEmail: auth.email,
      actorRole: auth.role,
      restaurantId: rid,
      action: 'HOTEL_COMPLAINT_CREATED',
      targetType: 'HOTEL_COMPLAINT',
      targetId: id,
      details: `Réclamation ${input.category} (${input.severity || 'MEDIUM'}) — fiche ${input.guestId}`,
    });
    return (await trx('hotel_guest_complaints as c')
      .leftJoin('hotel_guests as g', 'g.id', 'c.guest_id')
      .leftJoin('hotel_stays as s', 's.id', 'c.stay_id')
      .leftJoin('hotel_rooms as r', 'r.id', 'c.room_id')
      .where({ 'c.id': id, 'c.restaurant_id': rid })
      .select('c.*', 'g.full_name as guest_name', 's.reference as stay_reference', 'r.number as room_number')
      .first()) as Record<string, unknown>;
  });

  broadcastRestaurantEvent(rid, 'hotel:updated', { scope: 'crm', id });
  return mapComplaintRow(row);
}

export async function updateGuestComplaint(
  rid: string,
  auth: AuthContext,
  id: string,
  input: Partial<{
    category: HotelComplaintCategory;
    severity: HotelComplaintSeverity;
    status: HotelComplaintStatus;
    subject: string;
    description: string;
    resolutionNotes: string;
    compensationXof: number;
    assignedTo: string;
  }>,
): Promise<HotelGuestComplaint> {
  assertTenantId(rid);
  const now = new Date().toISOString();
  const row = await withTransaction(async (trx) => {
    const existing = (await trx('hotel_guest_complaints')
      .where({ id, restaurant_id: rid })
      .first()) as Record<string, unknown> | undefined;
    if (!existing) throw new AppError(404, 'Réclamation introuvable.');

    const patch: Record<string, unknown> = { updated_at: now };
    if (input.category !== undefined) patch.category = input.category;
    if (input.severity !== undefined) patch.severity = input.severity;
    if (input.subject !== undefined) patch.subject = input.subject.trim().slice(0, 200);
    if (input.description !== undefined) patch.description = input.description.trim();
    if (input.resolutionNotes !== undefined) patch.resolution_notes = input.resolutionNotes.trim();
    if (input.compensationXof !== undefined) patch.compensation_xof = Math.max(0, Math.round(input.compensationXof));
    if (input.assignedTo !== undefined) patch.assigned_to = input.assignedTo.trim().slice(0, 160);
    if (input.status !== undefined) {
      patch.status = input.status;
      if ((input.status === 'RESOLVED' || input.status === 'CLOSED') && !existing.resolved_at) {
        patch.resolved_at = now;
      } else if (input.status === 'OPEN' || input.status === 'IN_PROGRESS') {
        patch.resolved_at = null;
      }
    }

    await trx('hotel_guest_complaints').where({ id, restaurant_id: rid }).update(patch);
    await recordAudit(trx, {
      actorUserId: auth.userId,
      actorEmail: auth.email,
      actorRole: auth.role,
      restaurantId: rid,
      action: 'HOTEL_COMPLAINT_UPDATED',
      targetType: 'HOTEL_COMPLAINT',
      targetId: id,
      details: `Statut: ${HOTEL_COMPLAINT_STATUS_LABELS[(input.status || String(existing.status)) as HotelComplaintStatus] || String(existing.status)}`,
    });
    return (await trx('hotel_guest_complaints as c')
      .leftJoin('hotel_guests as g', 'g.id', 'c.guest_id')
      .leftJoin('hotel_stays as s', 's.id', 'c.stay_id')
      .leftJoin('hotel_rooms as r', 'r.id', 'c.room_id')
      .where({ 'c.id': id, 'c.restaurant_id': rid })
      .select('c.*', 'g.full_name as guest_name', 's.reference as stay_reference', 'r.number as room_number')
      .first()) as Record<string, unknown>;
  });

  broadcastRestaurantEvent(rid, 'hotel:updated', { scope: 'crm', id });
  return mapComplaintRow(row);
}

export async function deleteGuestComplaint(rid: string, auth: AuthContext, id: string): Promise<void> {
  assertTenantId(rid);
  await withTransaction(async (trx) => {
    const existing = await trx('hotel_guest_complaints').where({ id, restaurant_id: rid }).first();
    if (!existing) throw new AppError(404, 'Réclamation introuvable.');
    await trx('hotel_guest_complaints').where({ id, restaurant_id: rid }).del();
    await recordAudit(trx, {
      actorUserId: auth.userId,
      actorEmail: auth.email,
      actorRole: auth.role,
      restaurantId: rid,
      action: 'HOTEL_COMPLAINT_DELETED',
      targetType: 'HOTEL_COMPLAINT',
      targetId: id,
      details: 'Réclamation supprimée',
    });
  });
}

// =========================================================================
// 7. PROGRAMME DE FIDÉLITÉ
