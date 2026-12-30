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

export function maskIdNumber(raw: string | null | undefined): string {
  const s = String(raw || '').trim();
  if (!s) return '';
  if (s.length <= 4) return '••••';
  return `${'•'.repeat(Math.min(8, s.length - 4))}${s.slice(-4)}`;
}

export function encryptSensitiveField(raw: string | null | undefined): string {
  const s = String(raw || '').trim();
  if (!s) return '';
  return encryptSecret(s);
}

export function decryptSensitiveField(value: string | null | undefined): string {
  const s = String(value || '').trim();
  if (!s) return '';
  return isEncryptedSecret(s) ? decryptSecret(s) : s;
}

export function parseJsonObject<T extends object>(raw: unknown, fallback: T): T {
  if (raw && typeof raw === 'object' && !Array.isArray(raw)) return raw as T;
  if (typeof raw === 'string' && raw.trim()) {
    try {
      const parsed = JSON.parse(raw);
      if (parsed && typeof parsed === 'object' && !Array.isArray(parsed)) {
        return parsed as T;
      }
    } catch {
      return fallback;
    }
  }
  return fallback;
}

export function parseJsonArray<T>(raw: unknown): T[] {
  if (Array.isArray(raw)) return raw as T[];
  if (typeof raw === 'string' && raw.trim()) {
    try {
      const parsed = JSON.parse(raw);
      if (Array.isArray(parsed)) return parsed as T[];
    } catch {
      return [];
    }
  }
  return [];
}

export function computeLoyaltyTier(points: number): HotelLoyaltyTier {
  const safe = Math.max(0, Math.round(points));
  if (safe >= HOTEL_LOYALTY_THRESHOLDS.PLATINUM) return 'PLATINUM';
  if (safe >= HOTEL_LOYALTY_THRESHOLDS.GOLD) return 'GOLD';
  if (safe >= HOTEL_LOYALTY_THRESHOLDS.SILVER) return 'SILVER';
  return 'BRONZE';
}

export const ALLOWED_DOCUMENT_MIMES = new Set([
  'image/png',
  'image/jpeg',
  'image/webp',
  'application/pdf',
  'text/plain',
]);
export const MAX_DOCUMENT_DATA_CHARS = 7_000_000; // ~5 MB base64

export function normalizeNegotiatedRates(raw: unknown): HotelNegotiatedRate[] {
  const arr = parseJsonArray<Record<string, unknown>>(raw);
  const out: HotelNegotiatedRate[] = [];
  for (const item of arr) {
    const roomTypeId = String(item.roomTypeId || '').trim();
    const rate = Math.round(Number(item.negotiatedRateXof || 0));
    if (!roomTypeId || !Number.isFinite(rate) || rate < 0) continue;
    const minNights = item.minNights !== undefined ? Math.max(1, Math.round(Number(item.minNights || 1))) : undefined;
    out.push({
      roomTypeId,
      roomTypeName: item.roomTypeName ? String(item.roomTypeName) : undefined,
      negotiatedRateXof: rate,
      minNights,
    });
  }
  return out;
}

export function mapGuestSafeRow(row: Record<string, unknown>, companyName?: string | null): HotelGuest {
  const encrypted = String(row.id_number_encrypted || '').trim();
  const legacyRaw = String(row.id_number || '').trim();
  const masked =
    String(row.id_number_masked || '').trim() ||
    maskIdNumber(encrypted && !isEncryptedSecret(encrypted) ? encrypted : legacyRaw);
  const hasProtectedId = Boolean(encrypted || legacyRaw || masked);
  const vipStatus = toBool(row.vip_status);
  const vipTierRaw = String(row.vip_tier || (vipStatus ? 'GOLD' : 'NONE')).toUpperCase() as HotelVipTier;
  const vipTier: HotelVipTier = ['NONE', 'SILVER', 'GOLD', 'PLATINUM'].includes(vipTierRaw)
    ? vipTierRaw
    : vipStatus
      ? 'GOLD'
      : 'NONE';
  const loyaltyPoints = Math.max(0, Math.round(Number(row.loyalty_points || 0)));
  const loyaltyTierRaw = String(row.loyalty_tier || computeLoyaltyTier(loyaltyPoints)).toUpperCase() as HotelLoyaltyTier;
  const loyaltyTier: HotelLoyaltyTier = ['BRONZE', 'SILVER', 'GOLD', 'PLATINUM'].includes(loyaltyTierRaw)
    ? loyaltyTierRaw
    : computeLoyaltyTier(loyaltyPoints);

  return {
    id: String(row.id),
    restaurantId: String(row.restaurant_id),
    companyId: row.company_id ? String(row.company_id) : null,
    companyName: companyName !== undefined ? companyName : row.company_name ? String(row.company_name) : null,
    fullName: String(row.full_name || ''),
    phone: String(row.phone || ''),
    email: String(row.email || ''),
    dateOfBirth: row.date_of_birth ? String(row.date_of_birth) : null,
    address: String(row.address || ''),
    city: String(row.city || ''),
    country: String(row.country || ''),
    idType: String(row.id_type || 'CNI') as HotelIdType,
    // Always return masked ID number in standard list/profile reads
    idNumber: masked,
    idNumberMasked: masked,
    hasProtectedId,
    idExpiryDate: row.id_expiry_date ? String(row.id_expiry_date) : null,
    nationality: String(row.nationality || ''),
    vipStatus: vipStatus || vipTier !== 'NONE',
    vipTier,
    vipNotes: String(row.vip_notes || ''),
    blacklisted: toBool(row.blacklisted),
    blacklistReason: String(row.blacklist_reason || ''),
    blacklistedAt: row.blacklisted_at ? String(row.blacklisted_at) : null,
    blacklistedByUserId: row.blacklisted_by_user_id ? String(row.blacklisted_by_user_id) : null,
    preferences: String(row.preferences || ''),
    preferencesStructured: parseJsonObject<HotelGuestPreferences>(row.preferences_json, {}),
    loyaltyTier,
    loyaltyPoints,
    consentMarketing: toBool(row.consent_marketing, false),
    consentDataProcessing: toBool(row.consent_data_processing, true),
    consentUpdatedAt: row.consent_updated_at ? String(row.consent_updated_at) : null,
    retentionUntil: row.retention_until ? String(row.retention_until) : null,
    anonymizedAt: row.anonymized_at ? String(row.anonymized_at) : null,
    tags: parseJsonArray<string>(row.tags_json).map((t) => String(t).trim()).filter(Boolean),
    notes: String(row.notes || ''),
    staysCount: Number(row.stays_count ?? 0),
    nightsCount: Number(row.nights_count ?? 0),
    totalSpentXof: Math.round(Number(row.total_spent_xof ?? 0)),
    outstandingBalanceXof: Math.round(Number(row.outstanding_balance_xof ?? 0)),
    openComplaintsCount: Number(row.open_complaints_count ?? 0),
    documentsCount: Number(row.documents_count ?? 0),
    lastStayDate: row.last_stay_date ? String(row.last_stay_date) : null,
    createdAt: String(row.created_at || ''),
    updatedAt: String(row.updated_at || ''),
  };
}

export function mapCompanyExtendedRow(row: Record<string, unknown>): HotelCompany {
  const statusRaw = String(row.contract_status || 'ACTIVE').toUpperCase() as HotelContractStatus;
  const contractStatus: HotelContractStatus = ['DRAFT', 'ACTIVE', 'EXPIRED', 'SUSPENDED'].includes(statusRaw)
    ? statusRaw
    : 'ACTIVE';
  return {
    id: String(row.id),
    restaurantId: String(row.restaurant_id),
    name: String(row.name),
    contactName: String(row.contact_name || ''),
    email: String(row.email || ''),
    phone: String(row.phone || ''),
    taxId: String(row.tax_id || ''),
    discountPercent: Number(row.discount_percent || 0),
    creditLimitXof: Math.round(Number(row.credit_limit_xof || 0)),
    creditBlockEnabled: toBool(row.credit_block_enabled, true),
    paymentTermsDays: Math.max(0, Math.round(Number(row.payment_terms_days ?? 30))),
    contractStatus,
    contractReference: String(row.contract_reference || ''),
    contractStartDate: row.contract_start_date ? String(row.contract_start_date) : null,
    contractEndDate: row.contract_end_date ? String(row.contract_end_date) : null,
    negotiatedRates: normalizeNegotiatedRates(row.negotiated_rates_json),
    billingAddress: String(row.billing_address || ''),
    notes: String(row.notes || ''),
    active: toBool(row.active, true),
    staysCount: 0,
    guestsCount: 0,
    contractsCount: 0,
    outstandingBalanceXof: 0,
    totalBilledXof: 0,
    creditExceeded: false,
    createdAt: String(row.created_at || ''),
    updatedAt: String(row.updated_at || ''),
  };
}

// =========================================================================
// 1. JOURNALISATION D'ACCÈS AUX DONNÉES SENSIBLES (SANS PII)
// =========================================================================

export async function logSensitiveGuestAccess(
  trx: Knex.Transaction,
  rid: string,
  auth: AuthContext,
  params: {
    guestId: string | null;
    accessType: HotelGuestAccessType;
    resourceType: string;
    resourceId: string;
    reason?: string;
  },
): Promise<void> {
  if (!(await trx.schema.hasTable('hotel_guest_access_logs'))) return;
  await trx('hotel_guest_access_logs').insert({
    id: newId('hga'),
    restaurant_id: rid,
    guest_id: params.guestId,
    actor_user_id: auth.userId,
    actor_email: auth.email || '',
    actor_role: auth.role || '',
    access_type: params.accessType,
    resource_type: params.resourceType,
    resource_id: params.resourceId,
    reason: String(params.reason || '').trim().slice(0, 240),
    created_at: new Date().toISOString(),
  });
}

// =========================================================================
// 2. CONTRÔLES OBLIGATOIRES : LISTE NOIRE & PLAFOND DE CRÉDIT ENTREPRISE
// =========================================================================

export interface BlacklistOverrideOptions {
  allowBlacklistedOverride?: boolean;
  blacklistOverrideReason?: string;
  stayReferenceHint?: string;
}

export interface BlacklistOverrideResult {
  guestRow: Record<string, unknown>;
  overridden: boolean;
  overrideByUserId: string | null;
  overrideReason: string;
  overrideAt: string | null;
}

export async function assertGuestNotBlacklistedInTrx(
  trx: Knex.Transaction,
  rid: string,
  auth: AuthContext,
  guestId: string,
  options: BlacklistOverrideOptions = {},
): Promise<BlacklistOverrideResult> {
  const guest = (await trx('hotel_guests')
    .where({ id: guestId, restaurant_id: rid })
    .first()) as Record<string, unknown> | undefined;
  if (!guest) {
    throw new AppError(404, 'Fiche client introuvable pour cet établissement.');
  }
  if (guest.anonymized_at) {
    throw new AppError(409, 'Cette fiche client a été anonymisée et ne peut plus être utilisée.');
  }

  const isBlacklisted = toBool(guest.blacklisted);
  if (!isBlacklisted) {
    return {
      guestRow: guest,
      overridden: false,
      overrideByUserId: null,
      overrideReason: '',
      overrideAt: null,
    };
  }

  const blReason = String(guest.blacklist_reason || '').trim();
  const canManage = hasPermission(auth.permissions, 'hotel:manage');

  if (!canManage) {
    throw new AppError(
      403,
      `Réservation bloquée : ce client est sur liste noire${blReason ? ` (${blReason})` : ''}. Seul un responsable (hotel:manage) peut autoriser une dérogation.`,
    );
  }

  if (!options.allowBlacklistedOverride) {
    throw new AppError(
      409,
      `Client sur liste noire${blReason ? ` (${blReason})` : ''}. Activez une dérogation manager motivée pour poursuivre.`,
    );
  }

  const cleanReason = String(options.blacklistOverrideReason || '').trim().slice(0, 240);
  if (cleanReason.length < 5) {
    throw new AppError(
      400,
      'Un motif de dérogation d’au moins 5 caractères est obligatoire pour un client sur liste noire.',
    );
  }

  const now = new Date().toISOString();
  await logSensitiveGuestAccess(trx, rid, auth, {
    guestId,
    accessType: 'OVERRIDE_BLACKLIST',
    resourceType: 'HOTEL_GUEST',
    resourceId: guestId,
    reason: cleanReason,
  });
  await recordAudit(trx, {
    actorUserId: auth.userId,
    actorEmail: auth.email,
    actorRole: auth.role,
    restaurantId: rid,
    action: 'HOTEL_BLACKLIST_OVERRIDE',
    targetType: 'HOTEL_GUEST',
    targetId: guestId,
    details: `Dérogation liste noire accordée${options.stayReferenceHint ? ` (${options.stayReferenceHint})` : ''} — motif: ${cleanReason}`,
  });

  return {
    guestRow: guest,
    overridden: true,
    overrideByUserId: auth.userId,
    overrideReason: cleanReason,
    overrideAt: now,
  };
}

export interface CreditOverrideOptions {
  allowCreditLimitOverride?: boolean;
  creditLimitOverrideReason?: string;
}

export async function assertCompanyCreditLimitInTrx(
  trx: Knex.Transaction,
  rid: string,
  auth: AuthContext,
  companyId: string,
  additionalExposureXof: number,
  excludeStayId?: string | null,
  options: CreditOverrideOptions = {},
): Promise<{ companyRow: Record<string, unknown>; outstandingXof: number; projectedXof: number; overridden: boolean }> {
  const company = (await trx('hotel_companies')
    .where({ id: companyId, restaurant_id: rid })
    .first()) as Record<string, unknown> | undefined;
  if (!company) {
    throw new AppError(404, 'Compte entreprise introuvable pour cet établissement.');
  }
  if (!toBool(company.active, true)) {
    throw new AppError(409, 'Ce compte entreprise est désactivé.');
  }

  let balanceQuery = trx('hotel_stays')
    .where({ restaurant_id: rid, company_id: companyId })
    .whereNotIn('status', ['CANCELLED', 'NO_SHOW']);
  if (excludeStayId) {
    balanceQuery = balanceQuery.whereNot({ id: excludeStayId });
  }
  const stays = (await balanceQuery.select('total_charges_xof', 'total_paid_xof')) as Array<{
    total_charges_xof: number;
    total_paid_xof: number;
  }>;

  const outstandingXof = stays.reduce(
    (sum, s) => sum + Math.max(0, Math.round(Number(s.total_charges_xof || 0) - Number(s.total_paid_xof || 0))),
    0,
  );
  const additional = Math.max(0, Math.round(additionalExposureXof));
  const projectedXof = outstandingXof + additional;
  const limitXof = Math.max(0, Math.round(Number(company.credit_limit_xof || 0)));
  const blockEnabled = toBool(company.credit_block_enabled, true);

  if (limitXof > 0 && blockEnabled && projectedXof > limitXof) {
    const canManage = hasPermission(auth.permissions, 'hotel:manage');
    const msg = `Plafond de crédit dépassé pour ${String(company.name)} : encours projeté ${projectedXof.toLocaleString('fr-FR')} FCFA > plafond ${limitXof.toLocaleString('fr-FR')} FCFA.`;
    if (!canManage) {
      throw new AppError(409, `${msg} Autorisation manager (hotel:manage) requise.`);
    }
    if (!options.allowCreditLimitOverride) {
      throw new AppError(409, `${msg} Activez une dérogation manager motivée pour confirmer.`);
    }
    const cleanReason = String(options.creditLimitOverrideReason || '').trim().slice(0, 240);
    if (cleanReason.length < 5) {
      throw new AppError(
        400,
        'Un motif de dérogation d’au moins 5 caractères est requis pour dépasser le plafond de crédit.',
      );
    }
    await logSensitiveGuestAccess(trx, rid, auth, {
      guestId: null,
      accessType: 'OVERRIDE_CREDIT_LIMIT',
      resourceType: 'HOTEL_COMPANY',
      resourceId: companyId,
      reason: cleanReason,
    });
    await recordAudit(trx, {
      actorUserId: auth.userId,
      actorEmail: auth.email,
      actorRole: auth.role,
      restaurantId: rid,
      action: 'HOTEL_COMPANY_CREDIT_OVERRIDE',
      targetType: 'HOTEL_COMPANY',
      targetId: companyId,
      details: `Dérogation plafond crédit (${projectedXof}/${limitXof} FCFA) — motif: ${cleanReason}`,
    });
    return { companyRow: company, outstandingXof, projectedXof, overridden: true };
  }

  return { companyRow: company, outstandingXof, projectedXof, overridden: false };
}

// =========================================================================
// 3. VUE D'ENSEMBLE CRM
// =========================================================================
