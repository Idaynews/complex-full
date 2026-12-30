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

const MAX_ICAL_RESPONSE_BYTES = 2_000_000;
const MAX_ICAL_REDIRECTS = 3;

function isDisallowedExternalHost(hostname: string): boolean {
  const host = normalizeNetworkHost(hostname);
  if (!host) return true;
  if (isDisallowedInternalHost(host)) return true;
  if (
    host === '::' ||
    host === '::1' ||
    host.startsWith('fc') ||
    host.startsWith('fd') ||
    host.startsWith('fe80:') ||
    host.endsWith('.local') ||
    host.endsWith('.internal') ||
    host.endsWith('.arpa') ||
    host.endsWith('.home')
  ) {
    return true;
  }
  const v4 = extractEmbeddedIpv4(host);
  if (v4) {
    return isPrivateOrReservedIpv4(v4);
  }
  if (/^\d+$/.test(host) || /^0x[0-9a-f]+$/i.test(host)) {
    return true;
  }
  return false;
}

export function isSafeExternalUrl(rawUrl: string): boolean {
  try {
    const parsed = new URL(rawUrl);
    if (parsed.protocol !== 'https:' && parsed.protocol !== 'http:') return false;
    if (parsed.username || parsed.password) return false;
    if (isDisallowedExternalHost(parsed.hostname)) return false;
    return true;
  } catch {
    return false;
  }
}

async function assertSafeExternalUrlWithDns(rawUrl: string): Promise<URL> {
  if (!isSafeExternalUrl(rawUrl)) {
    throw new AppError(400, 'URL iCal externe non autorisée.');
  }
  const parsed = new URL(rawUrl);
  const host = normalizeNetworkHost(parsed.hostname);
  if (net.isIP(host) === 0) {
    let resolved: Array<{ address: string }>;
    try {
      resolved = await dns.lookup(host, { all: true });
    } catch {
      throw new AppError(502, 'Résolution DNS impossible pour le flux iCal.');
    }
    if (
      !resolved.length ||
      resolved.some((entry) => isDisallowedExternalHost(entry.address))
    ) {
      throw new AppError(400, 'URL iCal pointant vers une adresse réseau interdite.');
    }
  }
  return parsed;
}

export async function fetchIcalTextSafely(initialUrl: string): Promise<string> {
  let currentUrl = initialUrl;
  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), 8000);
  try {
    for (let hop = 0; hop <= MAX_ICAL_REDIRECTS; hop += 1) {
      const target = await assertSafeExternalUrlWithDns(currentUrl);
      const resp = await fetch(target.toString(), {
        signal: controller.signal,
        redirect: 'manual',
      });
      if (resp.status >= 300 && resp.status < 400) {
        const location = resp.headers.get('location');
        if (!location || hop === MAX_ICAL_REDIRECTS) {
          throw new Error('Trop de redirections ou redirection invalide.');
        }
        currentUrl = new URL(location, target).toString();
        continue;
      }
      if (!resp.ok) throw new Error(`HTTP ${resp.status}`);
      const contentLength = Number(resp.headers.get('content-length') || 0);
      if (contentLength > MAX_ICAL_RESPONSE_BYTES) {
        throw new Error('Fichier iCal trop volumineux (max 2 Mo).');
      }
      if (!resp.body) {
        const text = await resp.text();
        if (Buffer.byteLength(text, 'utf8') > MAX_ICAL_RESPONSE_BYTES) {
          throw new Error('Fichier iCal trop volumineux (max 2 Mo).');
        }
        return text;
      }
      const reader = resp.body.getReader();
      const chunks: Uint8Array[] = [];
      let total = 0;
      while (true) {
        const { done, value } = await reader.read();
        if (done) break;
        if (value) {
          total += value.byteLength;
          if (total > MAX_ICAL_RESPONSE_BYTES) {
            await reader.cancel();
            throw new Error('Fichier iCal trop volumineux (max 2 Mo).');
          }
          chunks.push(value);
        }
      }
      return Buffer.concat(chunks).toString('utf8');
    }
    throw new Error('Trop de redirections HTTP.');
  } finally {
    clearTimeout(timer);
  }
}

// =========================================================================
// 1. CRM CLIENTS HÔTEL
// =========================================================================

function mapGuestRow(row: Record<string, unknown>, companyName?: string | null): HotelGuest {
  return mapGuestSafeRow(row, companyName);
}

export interface ListGuestsFilter {
  search?: string;
  segment?: string;
  vip?: boolean;
  blacklisted?: boolean;
  companyId?: string;
  retentionDue?: boolean;
}

export async function listGuests(
  rid: string,
  searchOrFilter?: string | ListGuestsFilter,
): Promise<HotelGuest[]> {
  assertTenantId(rid);
  const filters: ListGuestsFilter =
    typeof searchOrFilter === 'string'
      ? { search: searchOrFilter }
      : searchOrFilter || {};
  const today = new Date().toISOString().slice(0, 10);

  const { rows, staysRows, companiesRows, complaintsRows, docsRows } = await withTransaction(async (trx) => {
    let query = trx('hotel_guests').where({ restaurant_id: rid }).orderBy('full_name', 'asc');
    if (filters.search && filters.search.trim()) {
      const like = `%${filters.search.trim().toLowerCase()}%`;
      query = query.andWhere((qb) => {
        qb.whereRaw('LOWER(full_name) LIKE ?', [like])
          .orWhereRaw('LOWER(phone) LIKE ?', [like])
          .orWhereRaw('LOWER(email) LIKE ?', [like])
          .orWhereRaw('LOWER(id_number_masked) LIKE ?', [like])
          .orWhereRaw('LOWER(nationality) LIKE ?', [like])
          .orWhereRaw('LOWER(tags_json) LIKE ?', [like]);
      });
    }
    if (filters.companyId) {
      query = query.andWhere('company_id', filters.companyId);
    }
    if (filters.blacklisted === true) {
      query = query.andWhere('blacklisted', 1);
    } else if (filters.blacklisted === false) {
      query = query.andWhere('blacklisted', 0);
    }
    if (filters.vip === true) {
      query = query.andWhere((qb) => {
        qb.where('vip_status', 1).orWhereNot('vip_tier', 'NONE');
      });
    }
    if (filters.retentionDue) {
      query = query.whereNull('anonymized_at').whereNotNull('retention_until').andWhere('retention_until', '<=', today);
    }
    const gRows = (await query) as Record<string, unknown>[];
    const sRows = (await trx('hotel_stays')
      .where({ restaurant_id: rid })
      .whereNotIn('status', ['CANCELLED', 'NO_SHOW'])
      .select('guest_id', 'total_charges_xof', 'total_paid_xof', 'nights_count', 'check_in_date')) as Record<
      string,
      unknown
    >[];
    const cRows = (await trx('hotel_companies')
      .where({ restaurant_id: rid })
      .select('id', 'name')) as Array<{ id: string; name: string }>;
    const compRows = (await trx('hotel_guest_complaints')
      .where({ restaurant_id: rid })
      .whereIn('status', ['OPEN', 'IN_PROGRESS'])
      .select('guest_id')) as Array<{ guest_id: string }>;
    const dRows = (await trx('hotel_guest_documents')
      .where({ restaurant_id: rid })
      .select('guest_id')) as Array<{ guest_id: string }>;
    return { rows: gRows, staysRows: sRows, companiesRows: cRows, complaintsRows: compRows, docsRows: dRows };
  });

  const companyNameById = new Map(companiesRows.map((c) => [c.id, c.name]));
  const openComplaintsByGuest = new Map<string, number>();
  for (const c of complaintsRows) {
    openComplaintsByGuest.set(c.guest_id, (openComplaintsByGuest.get(c.guest_id) || 0) + 1);
  }
  const docsByGuest = new Map<string, number>();
  for (const d of docsRows) {
    docsByGuest.set(d.guest_id, (docsByGuest.get(d.guest_id) || 0) + 1);
  }
  const statsByGuestId = new Map<
    string,
    { count: number; nights: number; total: number; outstanding: number; lastDate: string | null }
  >();
  for (const s of staysRows) {
    const gid = s.guest_id ? String(s.guest_id) : '';
    if (!gid) continue;
    const prev = statsByGuestId.get(gid) || { count: 0, nights: 0, total: 0, outstanding: 0, lastDate: null };
    const charges = Math.round(Number(s.total_charges_xof || 0));
    const paid = Math.round(Number(s.total_paid_xof || 0));
    prev.count += 1;
    prev.nights += Math.max(1, Math.round(Number(s.nights_count || 1)));
    prev.total += charges;
    prev.outstanding += Math.max(0, charges - paid);
    const d = String(s.check_in_date || '');
    if (!prev.lastDate || d > prev.lastDate) prev.lastDate = d;
    statsByGuestId.set(gid, prev);
  }

  let mapped = rows.map((row) => {
    const compName = row.company_id ? companyNameById.get(String(row.company_id)) || null : null;
    const g = mapGuestRow(row, compName);
    const st = statsByGuestId.get(g.id);
    if (st) {
      g.staysCount = st.count;
      g.nightsCount = st.nights;
      g.totalSpentXof = st.total;
      g.outstandingBalanceXof = st.outstanding;
      g.lastStayDate = st.lastDate;
    }
    g.openComplaintsCount = openComplaintsByGuest.get(g.id) || 0;
    g.documentsCount = docsByGuest.get(g.id) || 0;
    return g;
  });

  if (filters.segment) {
    const seg = filters.segment.toUpperCase();
    mapped = mapped.filter((g) => {
      if (seg === 'VIP') return g.vipStatus;
      if (seg === 'BLACKLISTED') return g.blacklisted;
      if (seg === 'CORPORATE') return Boolean(g.companyId);
      if (seg === 'LOYALTY' || seg === 'LOYALTY_GOLD' || seg === 'LOYALTY_GOLD_PLUS') {
        return g.loyaltyTier === 'GOLD' || g.loyaltyTier === 'PLATINUM' || (g.loyaltyPoints || 0) >= 500;
      }
      if (seg === 'CONSENTED') return Boolean(g.consentMarketing) && !g.anonymizedAt;
      if (seg === 'RETENTION_DUE') return Boolean(!g.anonymizedAt && g.retentionUntil && g.retentionUntil <= today);
      if (seg === 'COMPLAINTS') return (g.openComplaintsCount || 0) > 0;
      if (seg === 'ANONYMIZED') return Boolean(g.anonymizedAt);
      return true;
    });
  }

  return mapped;
}

export async function createGuest(
  rid: string,
  auth: AuthContext,
  input: Partial<HotelGuest> & { fullName: string },
): Promise<HotelGuest> {
  assertTenantId(rid);
  if (input.blacklisted && !hasPermission(auth.permissions, 'hotel:manage')) {
    throw new AppError(403, 'Droit hotel:manage requis pour inscrire un client sur liste noire.');
  }
  const id = newId('hgu');
  const now = new Date().toISOString();
  const rawIdNum = (input.idNumber || '').trim();
  const vipTier = input.vipTier || (input.vipStatus ? 'GOLD' : 'NONE');
  const vipStatus = Boolean(input.vipStatus || vipTier !== 'NONE');
  const isBlacklisted = Boolean(input.blacklisted);
  const retentionUntil =
    input.retentionUntil !== undefined
      ? input.retentionUntil
      : new Date(Date.now() + 3 * 365 * 86_400_000).toISOString().slice(0, 10);

  const row = {
    id,
    restaurant_id: rid,
    company_id: input.companyId || null,
    full_name: input.fullName.trim(),
    phone: (input.phone || '').trim(),
    email: (input.email || '').trim(),
    date_of_birth: input.dateOfBirth || null,
    address: (input.address || '').trim(),
    city: (input.city || '').trim(),
    country: (input.country || '').trim(),
    id_type: input.idType || 'CNI',
    // Never keep raw plaintext ID number in hotel_guests when encrypted version is stored
    id_number: '',
    id_number_encrypted: rawIdNum ? encryptSensitiveField(rawIdNum) : '',
    id_number_masked: maskIdNumber(rawIdNum),
    id_expiry_date: input.idExpiryDate || null,
    nationality: (input.nationality || '').trim(),
    vip_status: vipStatus ? 1 : 0,
    vip_tier: vipTier,
    vip_notes: (input.vipNotes || '').trim(),
    blacklisted: isBlacklisted ? 1 : 0,
    blacklist_reason: isBlacklisted ? (input.blacklistReason || '').trim() : '',
    blacklisted_at: isBlacklisted ? now : null,
    blacklisted_by_user_id: isBlacklisted ? auth.userId : null,
    preferences: (input.preferences || '').trim(),
    preferences_json: JSON.stringify(input.preferencesStructured || {}),
    loyalty_tier: 'BRONZE',
    loyalty_points: 0,
    consent_marketing: input.consentMarketing ? 1 : 0,
    consent_data_processing: input.consentDataProcessing !== undefined ? (input.consentDataProcessing ? 1 : 0) : 1,
    consent_updated_at: now,
    retention_until: retentionUntil || null,
    anonymized_at: null,
    tags_json: JSON.stringify((input.tags || []).map((t) => String(t).trim()).filter(Boolean)),
    notes: (input.notes || '').trim(),
    created_at: now,
    updated_at: now,
  };
  let companyName: string | null = null;
  await withTransaction(async (trx) => {
    if (row.company_id) {
      const comp = (await trx('hotel_companies')
        .where({ id: row.company_id, restaurant_id: rid })
        .first()) as Record<string, unknown> | undefined;
      if (!comp) throw new AppError(404, 'Compte entreprise introuvable pour cet établissement.');
      companyName = String(comp.name || '');
    }
    await trx('hotel_guests').insert(row);
    if (isBlacklisted) {
      await logSensitiveGuestAccess(trx, rid, auth, {
        guestId: id,
        accessType: 'UPDATE_BLACKLIST',
        resourceType: 'HOTEL_GUEST',
        resourceId: id,
        reason: row.blacklist_reason || 'Inscription liste noire',
      });
    }
    // PII-free audit entry (no raw phone/email/ID number)
    await recordAudit(trx, {
      actorUserId: auth.userId,
      actorEmail: auth.email,
      actorRole: auth.role,
      restaurantId: rid,
      action: 'HOTEL_GUEST_CREATED',
      targetType: 'HOTEL_GUEST',
      targetId: id,
      details: `Fiche client créée (${id})${vipStatus ? ` · VIP ${vipTier}` : ''}${isBlacklisted ? ' · Liste noire' : ''}`,
    });
  });
  return mapGuestRow(row, companyName);
}

export async function updateGuest(
  rid: string,
  auth: AuthContext,
  id: string,
  input: Partial<HotelGuest>,
): Promise<HotelGuest> {
  assertTenantId(rid);
  const { updated, companyName } = await withTransaction(async (trx) => {
    const existing = (await trx('hotel_guests').where({ id, restaurant_id: rid }).first()) as
      | Record<string, unknown>
      | undefined;
    if (!existing) throw new AppError(404, 'Fiche client introuvable.');
    if (existing.anonymized_at) {
      throw new AppError(409, 'Cette fiche client est anonymisée et ne peut plus être modifiée.');
    }

    const now = new Date().toISOString();
    const patch: Record<string, unknown> = { updated_at: now };

    if (input.companyId !== undefined) {
      if (input.companyId) {
        const comp = await trx('hotel_companies')
          .where({ id: input.companyId, restaurant_id: rid })
          .first();
        if (!comp) throw new AppError(404, 'Compte entreprise introuvable pour cet établissement.');
        patch.company_id = input.companyId;
      } else {
        patch.company_id = null;
      }
    }
    if (input.fullName !== undefined) patch.full_name = input.fullName.trim();
    if (input.phone !== undefined) patch.phone = input.phone.trim();
    if (input.email !== undefined) patch.email = input.email.trim();
    if (input.dateOfBirth !== undefined) patch.date_of_birth = input.dateOfBirth || null;
    if (input.address !== undefined) patch.address = input.address.trim();
    if (input.city !== undefined) patch.city = input.city.trim();
    if (input.country !== undefined) patch.country = input.country.trim();
    if (input.idType !== undefined) patch.id_type = input.idType;
    if (input.idExpiryDate !== undefined) patch.id_expiry_date = input.idExpiryDate || null;
    if (input.idNumber !== undefined) {
      const trimmedId = input.idNumber.trim();
      // Ignore masked placeholder echoed back from UI edits
      if (!trimmedId.includes('•')) {
        patch.id_number = '';
        patch.id_number_encrypted = trimmedId ? encryptSensitiveField(trimmedId) : '';
        patch.id_number_masked = maskIdNumber(trimmedId);
      }
    }
    if (input.nationality !== undefined) patch.nationality = input.nationality.trim();

    if (input.vipTier !== undefined) {
      patch.vip_tier = input.vipTier;
      patch.vip_status = input.vipTier !== 'NONE' || input.vipStatus ? 1 : 0;
    } else if (input.vipStatus !== undefined) {
      patch.vip_status = input.vipStatus ? 1 : 0;
      if (input.vipStatus && String(existing.vip_tier || 'NONE') === 'NONE') {
        patch.vip_tier = 'GOLD';
      } else if (!input.vipStatus) {
        patch.vip_tier = 'NONE';
      }
    }
    if (input.vipNotes !== undefined) patch.vip_notes = input.vipNotes.trim();

    const prevBlacklisted = toBool(existing.blacklisted);
    if (input.blacklisted !== undefined && input.blacklisted !== prevBlacklisted) {
      if (!hasPermission(auth.permissions, 'hotel:manage')) {
        throw new AppError(403, 'Droit hotel:manage requis pour modifier le statut liste noire.');
      }
      patch.blacklisted = input.blacklisted ? 1 : 0;
      patch.blacklist_reason = input.blacklisted ? (input.blacklistReason || '').trim() : '';
      patch.blacklisted_at = input.blacklisted ? now : null;
      patch.blacklisted_by_user_id = input.blacklisted ? auth.userId : null;
      await logSensitiveGuestAccess(trx, rid, auth, {
        guestId: id,
        accessType: 'UPDATE_BLACKLIST',
        resourceType: 'HOTEL_GUEST',
        resourceId: id,
        reason: input.blacklisted
          ? (input.blacklistReason || 'Mise sur liste noire').trim()
          : 'Retrait de la liste noire',
      });
    } else if (input.blacklistReason !== undefined && prevBlacklisted) {
      if (!hasPermission(auth.permissions, 'hotel:manage')) {
        throw new AppError(403, 'Droit hotel:manage requis pour modifier le motif de liste noire.');
      }
      patch.blacklist_reason = input.blacklistReason.trim();
    }

    if (input.preferences !== undefined) patch.preferences = input.preferences.trim();
    if (input.preferencesStructured !== undefined) {
      patch.preferences_json = JSON.stringify(input.preferencesStructured || {});
    }
    if (input.consentMarketing !== undefined) {
      patch.consent_marketing = input.consentMarketing ? 1 : 0;
      patch.consent_updated_at = now;
    }
    if (input.consentDataProcessing !== undefined) {
      patch.consent_data_processing = input.consentDataProcessing ? 1 : 0;
      patch.consent_updated_at = now;
    }
    if (input.retentionUntil !== undefined) patch.retention_until = input.retentionUntil || null;
    if (input.tags !== undefined) {
      patch.tags_json = JSON.stringify(input.tags.map((t) => String(t).trim()).filter(Boolean));
    }
    if (input.notes !== undefined) patch.notes = input.notes.trim();

    await trx('hotel_guests').where({ id, restaurant_id: rid }).update(patch);
    const next = (await trx('hotel_guests').where({ id, restaurant_id: rid }).first()) as Record<
      string,
      unknown
    >;
    let compName: string | null = null;
    if (next.company_id) {
      const comp = (await trx('hotel_companies')
        .where({ id: String(next.company_id), restaurant_id: rid })
        .first()) as Record<string, unknown> | undefined;
      compName = comp ? String(comp.name || '') : null;
    }
    await recordAudit(trx, {
      actorUserId: auth.userId,
      actorEmail: auth.email,
      actorRole: auth.role,
      restaurantId: rid,
      action: 'HOTEL_GUEST_UPDATED',
      targetType: 'HOTEL_GUEST',
      targetId: id,
      details: `Fiche client mise à jour (${id})`,
    });
    return { updated: next, companyName: compName };
  });
  return mapGuestRow(updated, companyName);
}

export async function deleteGuest(rid: string, auth: AuthContext, id: string): Promise<void> {
  assertTenantId(rid);
  const now = new Date().toISOString();
  const anonLabel = `Client archivé #${id.slice(-6).toUpperCase()}`;
  await withTransaction(async (trx) => {
    const existing = (await trx('hotel_guests').where({ id, restaurant_id: rid }).first()) as
      | Record<string, unknown>
      | undefined;
    if (!existing) throw new AppError(404, 'Fiche client introuvable.');
    // Preserve stay linkage, financial history, and blacklist flags via anonymization instead of hard delete.
    await trx('hotel_guests').where({ id, restaurant_id: rid }).update({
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
      anonymized_at: existing.anonymized_at || now,
      updated_at: now,
    });
    await trx('hotel_guest_documents').where({ restaurant_id: rid, guest_id: id }).del();
    await trx('hotel_stays').where({ restaurant_id: rid, guest_id: id }).update({
      guest_name: anonLabel,
      guest_phone: '',
      guest_email: '',
      guest_id_number: '',
      updated_at: now,
    });
    await recordAudit(trx, {
      actorUserId: auth.userId,
      actorEmail: auth.email,
      actorRole: auth.role,
      restaurantId: rid,
      action: 'HOTEL_GUEST_ARCHIVED_ANONYMIZED',
      targetType: 'HOTEL_GUEST',
      targetId: id,
      details: 'Fiche client archivée et anonymisée (historique et alertes préservés).',
    });
  });
}

// =========================================================================
// 2. COMPTES ENTREPRISES & AGENCES
// =========================================================================

function mapCompanyRow(row: Record<string, unknown>): HotelCompany {
  return mapCompanyExtendedRow(row);
}

export async function listCompanies(rid: string): Promise<HotelCompany[]> {
  assertTenantId(rid);
  const { rows, stays, guests, contracts } = await withTransaction(async (trx) => {
    const cRows = (await trx('hotel_companies')
      .where({ restaurant_id: rid })
      .orderBy('name', 'asc')) as Record<string, unknown>[];
    const sRows = (await trx('hotel_stays')
      .where({ restaurant_id: rid })
      .whereNotNull('company_id')
      .whereNotIn('status', ['CANCELLED', 'NO_SHOW'])
      .select('company_id', 'total_charges_xof', 'total_paid_xof')) as Record<string, unknown>[];
    const gRows = (await trx('hotel_guests')
      .where({ restaurant_id: rid })
      .whereNotNull('company_id')
      .whereNull('anonymized_at')
      .select('company_id')) as Array<{ company_id: string }>;
    const ctRows = (await trx('hotel_company_contracts')
      .where({ restaurant_id: rid })
      .select('company_id')) as Array<{ company_id: string }>;
    return { rows: cRows, stays: sRows, guests: gRows, contracts: ctRows };
  });

  const agg = new Map<string, { count: number; billed: number; outstanding: number }>();
  for (const s of stays) {
    const cid = String(s.company_id || '');
    if (!cid) continue;
    const prev = agg.get(cid) || { count: 0, billed: 0, outstanding: 0 };
    const billed = Math.round(Number(s.total_charges_xof || 0));
    const paid = Math.round(Number(s.total_paid_xof || 0));
    prev.count += 1;
    prev.billed += billed;
    prev.outstanding += Math.max(0, billed - paid);
    agg.set(cid, prev);
  }
  const guestCountMap = new Map<string, number>();
  for (const g of guests) guestCountMap.set(g.company_id, (guestCountMap.get(g.company_id) || 0) + 1);
  const contractCountMap = new Map<string, number>();
  for (const ct of contracts) contractCountMap.set(ct.company_id, (contractCountMap.get(ct.company_id) || 0) + 1);

  return rows.map((row) => {
    const c = mapCompanyRow(row);
    const st = agg.get(c.id);
    if (st) {
      c.staysCount = st.count;
      c.totalBilledXof = st.billed;
      c.outstandingBalanceXof = st.outstanding;
    }
    c.guestsCount = guestCountMap.get(c.id) || 0;
    c.contractsCount = contractCountMap.get(c.id) || 0;
    c.creditExceeded = c.creditLimitXof > 0 && (c.outstandingBalanceXof || 0) > c.creditLimitXof;
    return c;
  });
}

export async function createCompany(
  rid: string,
  auth: AuthContext,
  input: Partial<HotelCompany> & { name: string },
): Promise<HotelCompany> {
  assertTenantId(rid);
  const id = newId('hcp');
  const now = new Date().toISOString();
  const row = {
    id,
    restaurant_id: rid,
    name: input.name.trim(),
    contact_name: (input.contactName || '').trim(),
    email: (input.email || '').trim(),
    phone: (input.phone || '').trim(),
    tax_id: (input.taxId || '').trim(),
    discount_percent: Number(input.discountPercent || 0),
    credit_limit_xof: Math.round(Number(input.creditLimitXof || 0)),
    credit_block_enabled: input.creditBlockEnabled !== undefined ? (input.creditBlockEnabled ? 1 : 0) : 1,
    payment_terms_days: Math.max(0, Math.round(Number(input.paymentTermsDays ?? 30))),
    contract_status: input.contractStatus || 'ACTIVE',
    contract_reference: (input.contractReference || '').trim(),
    contract_start_date: input.contractStartDate || null,
    contract_end_date: input.contractEndDate || null,
    negotiated_rates_json: JSON.stringify(normalizeNegotiatedRates(input.negotiatedRates || [])),
    billing_address: (input.billingAddress || '').trim(),
    notes: (input.notes || '').trim(),
    active: input.active !== undefined ? (input.active ? 1 : 0) : 1,
    created_at: now,
    updated_at: now,
  };
  await withTransaction(async (trx) => {
    await trx('hotel_companies').insert(row);
    await recordAudit(trx, {
      actorUserId: auth.userId,
      actorEmail: auth.email,
      actorRole: auth.role,
      restaurantId: rid,
      action: 'HOTEL_COMPANY_CREATED',
      targetType: 'HOTEL_COMPANY',
      targetId: id,
      details: row.name,
    });
  });
  return mapCompanyRow(row);
}

export async function updateCompany(
  rid: string,
  auth: AuthContext,
  id: string,
  input: Partial<HotelCompany>,
): Promise<HotelCompany> {
  assertTenantId(rid);
  const updated = await withTransaction(async (trx) => {
    const existing = await trx('hotel_companies').where({ id, restaurant_id: rid }).first();
    if (!existing) throw new AppError(404, 'Compte entreprise introuvable.');
    const patch: Record<string, unknown> = { updated_at: new Date().toISOString() };
    if (input.name !== undefined) patch.name = input.name.trim();
    if (input.contactName !== undefined) patch.contact_name = input.contactName.trim();
    if (input.email !== undefined) patch.email = input.email.trim();
    if (input.phone !== undefined) patch.phone = input.phone.trim();
    if (input.taxId !== undefined) patch.tax_id = input.taxId.trim();
    if (input.discountPercent !== undefined) patch.discount_percent = Number(input.discountPercent);
    if (input.creditLimitXof !== undefined) patch.credit_limit_xof = Math.round(input.creditLimitXof);
    if (input.creditBlockEnabled !== undefined) patch.credit_block_enabled = input.creditBlockEnabled ? 1 : 0;
    if (input.paymentTermsDays !== undefined) patch.payment_terms_days = Math.max(0, Math.round(input.paymentTermsDays));
    if (input.contractStatus !== undefined) patch.contract_status = input.contractStatus;
    if (input.contractReference !== undefined) patch.contract_reference = input.contractReference.trim();
    if (input.contractStartDate !== undefined) patch.contract_start_date = input.contractStartDate || null;
    if (input.contractEndDate !== undefined) patch.contract_end_date = input.contractEndDate || null;
    if (input.negotiatedRates !== undefined) {
      patch.negotiated_rates_json = JSON.stringify(normalizeNegotiatedRates(input.negotiatedRates));
    }
    if (input.billingAddress !== undefined) patch.billing_address = input.billingAddress.trim();
    if (input.notes !== undefined) patch.notes = input.notes.trim();
    if (input.active !== undefined) patch.active = input.active ? 1 : 0;
    await trx('hotel_companies').where({ id, restaurant_id: rid }).update(patch);
    const next = (await trx('hotel_companies').where({ id, restaurant_id: rid }).first()) as Record<
      string,
      unknown
    >;
    await recordAudit(trx, {
      actorUserId: auth.userId,
      actorEmail: auth.email,
      actorRole: auth.role,
      restaurantId: rid,
      action: 'HOTEL_COMPANY_UPDATED',
      targetType: 'HOTEL_COMPANY',
      targetId: id,
      details: String(next.name),
    });
    return next;
  });
  return mapCompanyRow(updated);
}

export async function deleteCompany(rid: string, auth: AuthContext, id: string): Promise<void> {
  assertTenantId(rid);
  const now = new Date().toISOString();
  await withTransaction(async (trx) => {
    const existing = await trx('hotel_companies').where({ id, restaurant_id: rid }).first();
    if (!existing) throw new AppError(404, 'Compte entreprise introuvable.');
    const [stayRow, guestRow, contractRow] = await Promise.all([
      trx('hotel_stays').where({ restaurant_id: rid, company_id: id }).count<{ c: string | number }>('id as c').first(),
      trx('hotel_guests').where({ restaurant_id: rid, company_id: id }).count<{ c: string | number }>('id as c').first(),
      trx('hotel_company_contracts').where({ restaurant_id: rid, company_id: id }).count<{ c: string | number }>('id as c').first(),
    ]);
    const linkedCount = Number(stayRow?.c || 0) + Number(guestRow?.c || 0) + Number(contractRow?.c || 0);
    if (linkedCount > 0) {
      await trx('hotel_companies')
        .where({ id, restaurant_id: rid })
        .update({ active: 0, updated_at: now });
      await recordAudit(trx, {
        actorUserId: auth.userId,
        actorEmail: auth.email,
        actorRole: auth.role,
        restaurantId: rid,
        action: 'HOTEL_COMPANY_DEACTIVATED',
        targetType: 'HOTEL_COMPANY',
        targetId: id,
        details: 'Compte entreprise désactivé (historique séjours/contrats préservé).',
      });
      return;
    }
    await trx('hotel_companies').where({ id, restaurant_id: rid }).del();
    await recordAudit(trx, {
      actorUserId: auth.userId,
      actorEmail: auth.email,
      actorRole: auth.role,
      restaurantId: rid,
      action: 'HOTEL_COMPANY_DELETED',
      targetType: 'HOTEL_COMPANY',
      targetId: id,
      details: 'Compte entreprise supprimé (aucun historique rattaché).',
    });
  });
}

// =========================================================================
// 3. TARIFICATION DYNAMIQUE, SAISONS & CODES PROMO
// =========================================================================

function mapRateRuleRow(row: Record<string, unknown>): HotelRateRule {
  let days: number[] = [];
  try {
    const parsed = JSON.parse(String(row.days_of_week_json || '[]'));
    if (Array.isArray(parsed)) days = parsed.map((n) => Number(n)).filter((n) => n >= 0 && n <= 6);
  } catch {
    days = [];
  }
  return {
    id: String(row.id),
    restaurantId: String(row.restaurant_id),
    name: String(row.name),
    ruleType: String(row.rule_type || 'SEASON') as HotelRateRuleType,
    roomTypeId: row.room_type_id ? String(row.room_type_id) : null,
    roomTypeName: row.room_type_name ? String(row.room_type_name) : undefined,
    startDate: row.start_date ? String(row.start_date) : null,
    endDate: row.end_date ? String(row.end_date) : null,
    daysOfWeek: days,
    minNights: Number(row.min_nights || 1),
    promoCode: String(row.promo_code || ''),
    modifierType: String(row.modifier_type || 'PERCENT') as HotelRateModifierType,
    modifierValue: Number(row.modifier_value || 0),
    active: toBool(row.active, true),
    createdAt: String(row.created_at || ''),
    updatedAt: String(row.updated_at || ''),
  };
}

export async function listRateRules(rid: string): Promise<HotelRateRule[]> {
  assertTenantId(rid);
  return withTransaction(async (trx) => {
    const rows = (await trx('hotel_rate_rules as rr')
      .leftJoin('hotel_room_types as rt', 'rt.id', 'rr.room_type_id')
      .where({ 'rr.restaurant_id': rid })
      .select('rr.*', 'rt.name as room_type_name')
      .orderBy('rr.created_at', 'desc')) as Record<string, unknown>[];
    return rows.map(mapRateRuleRow);
  });
}

export async function createRateRule(
  rid: string,
  auth: AuthContext,
  input: Partial<HotelRateRule> & { name: string; ruleType: HotelRateRuleType; modifierValue: number },
): Promise<HotelRateRule> {
  assertTenantId(rid);
  const id = newId('hrr');
  const now = new Date().toISOString();
  const row = {
    id,
    restaurant_id: rid,
    name: input.name.trim(),
    rule_type: input.ruleType,
    room_type_id: input.roomTypeId || null,
    start_date: input.startDate || null,
    end_date: input.endDate || null,
    days_of_week_json: JSON.stringify(input.daysOfWeek || []),
    min_nights: Math.max(1, Number(input.minNights || 1)),
    promo_code: (input.promoCode || '').trim().toUpperCase(),
    modifier_type: input.modifierType || 'PERCENT',
    modifier_value: Number(input.modifierValue),
    active: input.active !== undefined ? (input.active ? 1 : 0) : 1,
    created_at: now,
    updated_at: now,
  };
  await withTransaction(async (trx) => {
    if (row.room_type_id) {
      const rt = await trx('hotel_room_types')
        .where({ id: row.room_type_id, restaurant_id: rid })
        .first();
      if (!rt) throw new AppError(404, 'Type de chambre introuvable pour cet établissement.');
    }
    await trx('hotel_rate_rules').insert(row);
    await recordAudit(trx, {
      actorUserId: auth.userId,
      actorEmail: auth.email,
      actorRole: auth.role,
      restaurantId: rid,
      action: 'HOTEL_RATE_RULE_CREATED',
      targetType: 'HOTEL_RATE_RULE',
      targetId: id,
      details: row.name,
    });
  });
  return mapRateRuleRow(row);
}

export async function updateRateRule(
  rid: string,
  auth: AuthContext,
  id: string,
  input: Partial<HotelRateRule>,
): Promise<HotelRateRule> {
  assertTenantId(rid);
  const updated = await withTransaction(async (trx) => {
    const existing = await trx('hotel_rate_rules').where({ id, restaurant_id: rid }).first();
    if (!existing) throw new AppError(404, 'Règle tarifaire introuvable.');
    if (input.roomTypeId) {
      const rt = await trx('hotel_room_types')
        .where({ id: input.roomTypeId, restaurant_id: rid })
        .first();
      if (!rt) throw new AppError(404, 'Type de chambre introuvable pour cet établissement.');
    }
    const patch: Record<string, unknown> = { updated_at: new Date().toISOString() };
    if (input.name !== undefined) patch.name = input.name.trim();
    if (input.ruleType !== undefined) patch.rule_type = input.ruleType;
    if (input.roomTypeId !== undefined) patch.room_type_id = input.roomTypeId || null;
    if (input.startDate !== undefined) patch.start_date = input.startDate || null;
    if (input.endDate !== undefined) patch.end_date = input.endDate || null;
    if (input.daysOfWeek !== undefined) patch.days_of_week_json = JSON.stringify(input.daysOfWeek);
    if (input.minNights !== undefined) patch.min_nights = Math.max(1, input.minNights);
    if (input.promoCode !== undefined) patch.promo_code = input.promoCode.trim().toUpperCase();
    if (input.modifierType !== undefined) patch.modifier_type = input.modifierType;
    if (input.modifierValue !== undefined) patch.modifier_value = input.modifierValue;
    if (input.active !== undefined) patch.active = input.active ? 1 : 0;
    await trx('hotel_rate_rules').where({ id, restaurant_id: rid }).update(patch);
    const next = (await trx('hotel_rate_rules').where({ id, restaurant_id: rid }).first()) as Record<
      string,
      unknown
    >;
    await recordAudit(trx, {
      actorUserId: auth.userId,
      actorEmail: auth.email,
      actorRole: auth.role,
      restaurantId: rid,
      action: 'HOTEL_RATE_RULE_UPDATED',
      targetType: 'HOTEL_RATE_RULE',
      targetId: id,
      details: String(next.name),
    });
    return next;
  });
  return mapRateRuleRow(updated);
}

export async function deleteRateRule(rid: string, auth: AuthContext, id: string): Promise<void> {
  assertTenantId(rid);
  await withTransaction(async (trx) => {
    const existing = await trx('hotel_rate_rules').where({ id, restaurant_id: rid }).first();
    if (!existing) throw new AppError(404, 'Règle tarifaire introuvable.');
    await trx('hotel_rate_rules').where({ id, restaurant_id: rid }).del();
    await recordAudit(trx, {
      actorUserId: auth.userId,
      actorEmail: auth.email,
      actorRole: auth.role,
      restaurantId: rid,
      action: 'HOTEL_RATE_RULE_DELETED',
      targetType: 'HOTEL_RATE_RULE',
      targetId: id,
      details: 'Règle tarifaire supprimée',
    });
  });
}

export async function calculatePriceQuote(
  rid: string,
  params: {
    roomTypeId: string;
    checkInDate: string;
    checkOutDate: string;
    promoCode?: string;
    companyId?: string;
    overrideNightlyRateXof?: number | null;
    manualDiscountXof?: number | null;
    manualDiscountReason?: string | null;
  },
  actor?: AuthContext,
): Promise<HotelPriceQuote> {
  return calculateServerPriceQuote(rid, params, actor);
}

// =========================================================================
// 4. TICKETS DE MAINTENANCE
// =========================================================================

export function safeParseJsonArray<T>(raw: unknown): T[] {
  if (Array.isArray(raw)) return raw as T[];
  if (typeof raw !== 'string' || !raw.trim()) return [];
  try {
    const parsed = JSON.parse(raw);
    return Array.isArray(parsed) ? (parsed as T[]) : [];
  } catch {
    return [];
  }
}

export function mapMaintenanceRow(row: Record<string, unknown>): HotelMaintenanceTicket {
  const laborCostXof = Math.round(Number(row.labor_cost_xof || 0));
  const partsCostXof = Math.round(Number(row.parts_cost_xof || 0));
  const totalCostXof = Math.round(Number(row.total_cost_xof || laborCostXof + partsCostXof));
  return {
    id: String(row.id),
    restaurantId: String(row.restaurant_id),
    roomId: String(row.room_id),
    roomNumber: row.room_number ? String(row.room_number) : undefined,
    title: String(row.title),
    description: String(row.description || ''),
    category: String(row.category || 'OTHER') as HotelMaintenanceCategory,
    priority: String(row.priority || 'MEDIUM') as HotelMaintenancePriority,
    status: String(row.status || 'OPEN') as HotelMaintenanceStatus,
    assignedTo: String(row.assigned_to || ''),
    assignedEmployeeId: row.assigned_employee_id ? String(row.assigned_employee_id) : null,
    photoUrl: String(row.photo_url || ''),
    attachments: safeParseJsonArray(row.attachments_json),
    blockRoom: toBool(row.block_room),
    slaDueAt: row.sla_due_at ? String(row.sla_due_at) : null,
    startedAt: row.started_at ? String(row.started_at) : null,
    laborCostXof,
    partsCostXof,
    totalCostXof,
    partsUsed: safeParseJsonArray(row.parts_used_json),
    resolutionNotes: String(row.resolution_notes || ''),
    validatedByUserId: row.validated_by_user_id ? String(row.validated_by_user_id) : null,
    validatedByName: String(row.validated_by_name || ''),
    validatedAt: row.validated_at ? String(row.validated_at) : null,
    returnToServiceStatus: row.return_to_service_status
      ? String(row.return_to_service_status)
      : null,
    reportedAt: String(row.reported_at || ''),
    resolvedAt: row.resolved_at ? String(row.resolved_at) : null,
    createdAt: String(row.created_at || ''),
    updatedAt: String(row.updated_at || ''),
  };
}
