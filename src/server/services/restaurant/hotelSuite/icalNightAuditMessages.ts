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

import { fetchIcalTextSafely, isSafeExternalUrl } from './crmAndPricing.ts';

function mapIcalRow(row: Record<string, unknown>): HotelIcalFeed {
  return {
    id: String(row.id),
    restaurantId: String(row.restaurant_id),
    roomId: String(row.room_id),
    roomNumber: row.room_number ? String(row.room_number) : undefined,
    provider: String(row.provider || 'BOOKING') as HotelIcalProvider,
    feedUrl: String(row.feed_url || ''),
    exportToken: String(row.export_token),
    lastSyncedAt: row.last_synced_at ? String(row.last_synced_at) : null,
    lastSyncStatus: String(row.last_sync_status || ''),
    createdAt: String(row.created_at || ''),
    updatedAt: String(row.updated_at || ''),
  };
}

export async function listIcalFeeds(rid: string): Promise<HotelIcalFeed[]> {
  assertTenantId(rid);
  return withTransaction(async (trx) => {
    const rows = (await trx('hotel_ical_feeds as f')
      .leftJoin('hotel_rooms as r', 'r.id', 'f.room_id')
      .where({ 'f.restaurant_id': rid })
      .select('f.*', 'r.number as room_number')
      .orderBy('f.created_at', 'desc')) as Record<string, unknown>[];
    return rows.map(mapIcalRow);
  });
}

export async function createIcalFeed(
  rid: string,
  auth: AuthContext,
  input: { roomId: string; provider: HotelIcalProvider; feedUrl?: string },
): Promise<HotelIcalFeed> {
  assertTenantId(rid);
  const cleanUrl = (input.feedUrl || '').trim();
  if (cleanUrl && !isSafeExternalUrl(cleanUrl)) {
    throw new AppError(400, 'URL iCal invalide ou non autorisée.');
  }
  const id = newId('hic');
  const exportToken = crypto.randomBytes(18).toString('hex');
  const now = new Date().toISOString();
  const row = await withTransaction(async (trx) => {
    const room = await trx('hotel_rooms').where({ id: input.roomId, restaurant_id: rid }).first();
    if (!room) throw new AppError(404, 'Chambre introuvable.');
    await trx('hotel_ical_feeds').insert({
      id,
      restaurant_id: rid,
      room_id: input.roomId,
      provider: input.provider,
      feed_url: cleanUrl,
      export_token: exportToken,
      last_synced_at: null,
      last_sync_status: 'En attente de synchronisation',
      created_at: now,
      updated_at: now,
    });
    await recordAudit(trx, {
      actorUserId: auth.userId,
      actorEmail: auth.email,
      actorRole: auth.role,
      restaurantId: rid,
      action: 'HOTEL_ICAL_FEED_CREATED',
      targetType: 'HOTEL_ICAL_FEED',
      targetId: id,
      details: `${input.provider} (${String((room as Record<string, unknown>).number)})`,
    });
    return (await trx('hotel_ical_feeds as f')
      .leftJoin('hotel_rooms as r', 'r.id', 'f.room_id')
      .where({ 'f.id': id, 'f.restaurant_id': rid })
      .select('f.*', 'r.number as room_number')
      .first()) as Record<string, unknown>;
  });
  return mapIcalRow(row);
}

export async function deleteIcalFeed(rid: string, auth: AuthContext, id: string): Promise<void> {
  assertTenantId(rid);
  await withTransaction(async (trx) => {
    const existing = await trx('hotel_ical_feeds').where({ id, restaurant_id: rid }).first();
    if (!existing) throw new AppError(404, 'Flux iCal introuvable.');
    await trx('hotel_ical_feeds').where({ id, restaurant_id: rid }).del();
    await recordAudit(trx, {
      actorUserId: auth.userId,
      actorEmail: auth.email,
      actorRole: auth.role,
      restaurantId: rid,
      action: 'HOTEL_ICAL_FEED_DELETED',
      targetType: 'HOTEL_ICAL_FEED',
      targetId: id,
      details: 'Flux iCal supprimé',
    });
  });
}

function parseIcalDate(raw: string): string | null {
  const m = raw.trim().match(/^(\d{4})(\d{2})(\d{2})/);
  if (!m) return null;
  return `${m[1]}-${m[2]}-${m[3]}`;
}

export async function syncIcalFeed(
  rid: string,
  auth: AuthContext,
  id: string,
): Promise<{ imported: number; skipped: number; feed: HotelIcalFeed }> {
  assertTenantId(rid);
  // Phase 1: short read transaction for feed metadata
  const feedRow = await withTransaction(async (trx) => {
    const row = (await trx('hotel_ical_feeds').where({ id, restaurant_id: rid }).first()) as
      | Record<string, unknown>
      | undefined;
    if (!row) throw new AppError(404, 'Flux iCal introuvable.');
    return row;
  });

  const feedUrl = String(feedRow.feed_url || '').trim();
  if (!feedUrl) {
    throw new AppError(400, 'Aucune URL d’import configurée sur ce flux (export uniquement).');
  }
  if (!isSafeExternalUrl(feedUrl)) {
    throw new AppError(400, 'URL iCal externe non autorisée.');
  }

  // Phase 2: hardened external HTTP fetch strictly outside database transaction
  let icsText = '';
  try {
    icsText = await fetchIcalTextSafely(feedUrl);
  } catch (err) {
    const msg = `Échec import : ${err instanceof Error ? err.message : 'réseau indisponible'}`;
    await withTransaction(async (trx) => {
      await trx('hotel_ical_feeds')
        .where({ id, restaurant_id: rid })
        .update({
          last_synced_at: new Date().toISOString(),
          last_sync_status: msg,
          updated_at: new Date().toISOString(),
        });
    });
    throw new AppError(502, msg);
  }

  // Phase 3: write transaction with overlap/block guard & certified pricing
  const events = icsText.split('BEGIN:VEVENT').slice(1);
  const { imported, skipped, updated } = await withTransaction(async (trx) => {
    let imp = 0;
    let skip = 0;
    const roomId = String(feedRow.room_id);
    const room = (await trx('hotel_rooms as r')
      .leftJoin('hotel_room_types as rt', 'rt.id', 'r.room_type_id')
      .where({ 'r.id': roomId, 'r.restaurant_id': rid })
      .select('r.*', 'rt.base_rate_xof')
      .first()) as Record<string, unknown> | undefined;
    if (!room) throw new AppError(404, 'Chambre liée introuvable.');

    for (const chunk of events) {
      const body = chunk.split('END:VEVENT')[0] || '';
      const uid = (body.match(/^UID[^:]*:(.+)$/m)?.[1] || '').trim();
      const dtStartRaw = (body.match(/^DTSTART[^:]*:(.+)$/m)?.[1] || '').trim();
      const dtEndRaw = (body.match(/^DTEND[^:]*:(.+)$/m)?.[1] || '').trim();
      const summary = (body.match(/^SUMMARY[^:]*:(.+)$/m)?.[1] || 'Réservation OTA').trim();
      const checkIn = parseIcalDate(dtStartRaw);
      const checkOut = parseIcalDate(dtEndRaw);
      if (!checkIn || !checkOut || checkOut <= checkIn) {
        skip += 1;
        continue;
      }
      if (uid) {
        const dup = await trx('hotel_stays')
          .where({ restaurant_id: rid, external_uid: uid })
          .first();
        if (dup) {
          skip += 1;
          continue;
        }
      }
      try {
        await assertNoRoomOverlapOrBlock(trx, rid, {
          roomId,
          checkInDate: checkIn,
          checkOutDate: checkOut,
        });
      } catch {
        skip += 1;
        continue;
      }

      const quote = await computeStayPriceQuoteInTrx(
        trx,
        rid,
        {
          roomTypeId: String(room.room_type_id),
          checkInDate: checkIn,
          checkOutDate: checkOut,
        },
        { enforceOverrideRbac: false },
      );

      const stayId = newId('hst');
      const now = new Date().toISOString();
      const cleanedSummary = summary.trim();
      const isGenericBlock =
        !cleanedSummary ||
        /^(reserved|blocked|not available|unavailable|closed|indisponible|occup[ée])/i.test(
          cleanedSummary,
        );
      let linkedGuestId: string | null = null;
      if (!isGenericBlock) {
        const guestFullName = cleanedSummary.slice(0, 120);
        const existingIcalGuest = (await trx('hotel_guests')
          .where({ restaurant_id: rid, email: '', phone: '' })
          .whereNull('anonymized_at')
          .whereRaw('LOWER(full_name) = ?', [guestFullName.toLowerCase()])
          .andWhere('notes', 'like', '%iCal%')
          .select('id')
          .first()) as { id: string } | undefined;
        if (existingIcalGuest) {
          linkedGuestId = String(existingIcalGuest.id);
        } else {
          const resolved = await resolveOrCreateGuestForStayInTrx(trx, rid, {
            fullName: guestFullName,
            phone: '',
            email: '',
            now,
            sourceNote: `Fiche créée automatiquement via import iCal (${String(feedRow.provider)}).`,
          });
          linkedGuestId = resolved.guestId;
        }
      }

      await trx('hotel_stays').insert({
        id: stayId,
        restaurant_id: rid,
        room_id: roomId,
        room_type_id: String(room.room_type_id),
        guest_id: linkedGuestId,
        reference: `OTA-${Date.now().toString(36).toUpperCase()}-${imp + 1}`,
        guest_name: `${summary} (${String(feedRow.provider)})`.slice(0, 160),
        guest_phone: '',
        guest_email: '',
        guest_id_type: '',
        guest_id_number: '',
        adults: 1,
        children: 0,
        check_in_date: checkIn,
        check_out_date: checkOut,
        actual_check_in_at: null,
        actual_check_out_at: null,
        ...buildPricingColumnValues(quote),
        status: 'RESERVED',
        source: 'ICAL',
        board_plan: 'RO',
        external_uid: uid,
        notes: `Importé via iCal (${String(feedRow.provider)})`,
        total_charges_xof: quote.grandTotalXof,
        total_paid_xof: 0,
        created_by_user_id: auth.userId,
        created_at: now,
        updated_at: now,
      });
      await syncStayPricingFolioLines(
        trx,
        rid,
        stayId,
        quote,
        String(room.number || ''),
        auth.userId,
        now,
      );
      imp += 1;
    }

    const now = new Date().toISOString();
    const statusMsg = `${imp} importée(s), ${skip} ignorée(s)`;
    await trx('hotel_ical_feeds')
      .where({ id, restaurant_id: rid })
      .update({ last_synced_at: now, last_sync_status: statusMsg, updated_at: now });

    const updatedFeed = (await trx('hotel_ical_feeds as f')
      .leftJoin('hotel_rooms as r', 'r.id', 'f.room_id')
      .where({ 'f.id': id, 'f.restaurant_id': rid })
      .select('f.*', 'r.number as room_number')
      .first()) as Record<string, unknown>;
    return { imported: imp, skipped: skip, updated: updatedFeed };
  });

  broadcastRestaurantEvent(rid, 'hotel:updated', { scope: 'ical', id });
  return { imported, skipped, feed: mapIcalRow(updated) };
}

export async function buildIcsByExportToken(exportToken: string): Promise<string | null> {
  return runWithBypassRls(async () =>
    withTransaction(async (trx) => {
      const feed = (await trx('hotel_ical_feeds as f')
        .leftJoin('hotel_rooms as r', 'r.id', 'f.room_id')
        .where({ 'f.export_token': exportToken })
        .select('f.*', 'r.number as room_number')
        .first()) as Record<string, unknown> | undefined;
      if (!feed) return null;

      const stays = (await trx('hotel_stays')
        .where({ restaurant_id: String(feed.restaurant_id), room_id: String(feed.room_id) })
        .whereIn('status', ['RESERVED', 'CHECKED_IN'])) as Record<string, unknown>[];

      const lines = [
        'BEGIN:VCALENDAR',
        'VERSION:2.0',
        'PRODID:-//RestoMAX Hotel PMS//FR',
        `X-WR-CALNAME:Chambre ${String(feed.room_number || '')}`,
      ];
      for (const s of stays) {
        const start = String(s.check_in_date).replace(/-/g, '');
        const end = String(s.check_out_date).replace(/-/g, '');
        lines.push(
          'BEGIN:VEVENT',
          `UID:${String(s.id)}@restomax-hotel`,
          `DTSTART;VALUE=DATE:${start}`,
          `DTEND;VALUE=DATE:${end}`,
          `SUMMARY:Réservé — ${String(s.reference)}`,
          'END:VEVENT',
        );
      }
      lines.push('END:VCALENDAR');
      return lines.join('\r\n');
    }),
  );
}

// =========================================================================
// 8. CLÔTURE DE NUIT (NIGHT AUDIT)
// =========================================================================

function mapNightAuditRow(row: Record<string, unknown>): HotelNightAudit {
  return {
    id: String(row.id),
    restaurantId: String(row.restaurant_id),
    auditDate: String(row.audit_date),
    noShowsMarked: Math.round(Number(row.no_shows_marked || 0)),
    pendingBalancesCount: Math.round(Number(row.pending_balances_count || 0)),
    pendingBalancesTotalXof: Math.round(Number(row.pending_balances_total_xof || 0)),
    occupiedRoomsCount: Math.round(Number(row.occupied_rooms_count || 0)),
    totalRoomsCount: Math.round(Number(row.total_rooms_count || 0)),
    occupancyRatePercent: Number(row.occupancy_rate_percent || 0),
    nightRevenueXof: Math.round(Number(row.night_revenue_xof || 0)),
    notes: String(row.notes || ''),
    createdByUserId: row.created_by_user_id ? String(row.created_by_user_id) : null,
    createdAt: String(row.created_at || ''),
  };
}

export async function listNightAudits(rid: string): Promise<HotelNightAudit[]> {
  assertTenantId(rid);
  return withTransaction(async (trx) => {
    const rows = (await trx('hotel_night_audits')
      .where({ restaurant_id: rid })
      .orderBy('audit_date', 'desc')
      .limit(60)) as Record<string, unknown>[];
    return rows.map(mapNightAuditRow);
  });
}

export async function runNightAudit(
  rid: string,
  auth: AuthContext,
  input: { auditDate?: string; markNoShows?: boolean; notes?: string },
): Promise<HotelNightAudit> {
  assertTenantId(rid);
  const auditDate = input.auditDate || new Date().toISOString().slice(0, 10);
  const now = new Date().toISOString();
  let savedRow!: Record<string, unknown>;

  await withTransaction(async (trx) => {
    let noShowsMarked = 0;
    if (input.markNoShows !== false) {
      const overdue = (await trx('hotel_stays')
        .where({ restaurant_id: rid, status: 'RESERVED' })
        .andWhere('check_in_date', '<=', auditDate)) as Record<string, unknown>[];
      for (const s of overdue) {
        await trx('hotel_stays')
          .where({ id: String(s.id), restaurant_id: rid })
          .update({
            status: 'NO_SHOW',
            cancellation_reason: 'No-show constaté lors de la clôture de nuit',
            cancelled_at: now,
            cancelled_by_user_id: auth.userId,
            updated_at: now,
          });
        await recordAudit(trx, {
          actorUserId: auth.userId,
          actorEmail: auth.email,
          actorRole: auth.role,
          restaurantId: rid,
          action: 'HOTEL_STAY_NO_SHOW',
          targetType: 'HOTEL_STAY',
          targetId: String(s.id),
          details: `Clôture de nuit ${auditDate}`,
        });
        noShowsMarked += 1;
      }
    }

    const activeRooms = (await trx('hotel_rooms')
      .where({ restaurant_id: rid, active: 1 })
      .whereNot({ status: 'MAINTENANCE' })) as Record<string, unknown>[];
    const checkedInStays = (await trx('hotel_stays')
      .where({ restaurant_id: rid, status: 'CHECKED_IN' })) as Record<string, unknown>[];

    const occupiedCount = checkedInStays.length;
    const totalCount = activeRooms.length;
    const occRate =
      totalCount > 0 ? Math.round((occupiedCount / totalCount) * 1000) / 10 : 0;
    const nightRevenue = checkedInStays.reduce((sum, s) => {
      const roomTotal = Number(s.room_total_xof || 0);
      const nights = Math.max(1, Number(s.nights_count || 1));
      const perNight = roomTotal > 0 ? roundXof(roomTotal / nights) : roundXof(Number(s.nightly_rate_xof || 0));
      return sum + perNight;
    }, 0);

    const openBalances = (await trx('hotel_stays')
      .where({ restaurant_id: rid })
      .whereIn('status', ['CHECKED_IN', 'CHECKED_OUT'])
      .select('total_charges_xof', 'total_paid_xof')) as Record<string, unknown>[];
    let pendingCount = 0;
    let pendingTotal = 0;
    for (const b of openBalances) {
      const due = Math.max(0, Number(b.total_charges_xof || 0) - Number(b.total_paid_xof || 0));
      if (due > 0) {
        pendingCount += 1;
        pendingTotal += Math.round(due);
      }
    }

    const existing = await trx('hotel_night_audits')
      .where({ restaurant_id: rid, audit_date: auditDate })
      .first();
    const payload = {
      no_shows_marked: noShowsMarked,
      pending_balances_count: pendingCount,
      pending_balances_total_xof: pendingTotal,
      occupied_rooms_count: occupiedCount,
      total_rooms_count: totalCount,
      occupancy_rate_percent: occRate,
      night_revenue_xof: nightRevenue,
      notes: (input.notes || '').trim(),
      created_by_user_id: auth.userId,
      created_at: now,
    };

    if (existing) {
      await trx('hotel_night_audits')
        .where({ id: String((existing as Record<string, unknown>).id), restaurant_id: rid })
        .update(payload);
      savedRow = (await trx('hotel_night_audits')
        .where({ id: String((existing as Record<string, unknown>).id), restaurant_id: rid })
        .first()) as Record<string, unknown>;
    } else {
      const id = newId('hna');
      await trx('hotel_night_audits').insert({ id, restaurant_id: rid, audit_date: auditDate, ...payload });
      savedRow = (await trx('hotel_night_audits')
        .where({ id, restaurant_id: rid })
        .first()) as Record<string, unknown>;
    }

    await recordAudit(trx, {
      actorUserId: auth.userId,
      actorEmail: auth.email,
      actorRole: auth.role,
      restaurantId: rid,
      action: 'HOTEL_NIGHT_AUDIT_RUN',
      targetType: 'HOTEL_NIGHT_AUDIT',
      targetId: String(savedRow.id),
      details: `${auditDate}: occ=${occRate}%, noShows=${noShowsMarked}`,
    });
  });

  broadcastRestaurantEvent(rid, 'hotel:updated', { scope: 'night_audit' });
  return mapNightAuditRow(savedRow);
}

// =========================================================================
// 9. NOTIFICATIONS AUTOMATISÉES (WHATSAPP / SMS / EMAIL)
// =========================================================================

function mapMessageRow(row: Record<string, unknown>): HotelMessageLog {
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

export async function listHotelMessages(
  rid: string,
  filtersOrStayId?: string | { stayId?: string; guestId?: string; companyId?: string; campaignId?: string },
): Promise<HotelMessageLog[]> {
  assertTenantId(rid);
  const filters =
    typeof filtersOrStayId === 'string'
      ? { stayId: filtersOrStayId }
      : filtersOrStayId || {};
  return withTransaction(async (trx) => {
    let query = trx('hotel_messages')
      .where({ restaurant_id: rid })
      .orderBy('created_at', 'desc')
      .limit(150);
    if (filters.stayId) query = query.andWhere('stay_id', filters.stayId);
    if (filters.guestId) query = query.andWhere('guest_id', filters.guestId);
    if (filters.companyId) query = query.andWhere('company_id', filters.companyId);
    if (filters.campaignId) query = query.andWhere('campaign_id', filters.campaignId);
    const rows = (await query) as Record<string, unknown>[];
    return rows.map(mapMessageRow);
  });
}

export async function sendHotelMessage(
  rid: string,
  auth: AuthContext,
  input: {
    stayId?: string | null;
    guestId?: string | null;
    companyId?: string | null;
    channel: HotelMessageChannel;
    eventType: HotelMessageEventType;
    recipient: string;
    subject?: string;
    body: string;
  },
): Promise<HotelMessageLog> {
  assertTenantId(rid);
  const id = newId('hmg');
  const now = new Date().toISOString();
  const row = {
    id,
    restaurant_id: rid,
    stay_id: input.stayId || null,
    guest_id: input.guestId || null,
    company_id: input.companyId || null,
    campaign_id: null,
    channel: input.channel,
    event_type: input.eventType,
    recipient: input.recipient.trim(),
    subject: (input.subject || '').trim(),
    body: input.body.trim(),
    status: 'LOGGED',
    created_at: now,
  };
  await withTransaction(async (trx) => {
    if (row.stay_id) {
      const stay = (await trx('hotel_stays')
        .where({ id: row.stay_id, restaurant_id: rid })
        .first()) as Record<string, unknown> | undefined;
      if (!stay) throw new AppError(404, 'Séjour introuvable pour cet établissement.');
      if (!row.guest_id && stay.guest_id) row.guest_id = String(stay.guest_id);
      if (!row.company_id && stay.company_id) row.company_id = String(stay.company_id);
    }
    if (row.guest_id) {
      const guest = (await trx('hotel_guests')
        .where({ id: row.guest_id, restaurant_id: rid })
        .first()) as Record<string, unknown> | undefined;
      if (!guest) throw new AppError(404, 'Fiche client introuvable pour cet établissement.');
      if (guest.anonymized_at) throw new AppError(409, 'Impossible d’envoyer un message à une fiche anonymisée.');
      if (input.eventType === 'CAMPAIGN' && !toBool(guest.consent_marketing)) {
        throw new AppError(403, 'Le client n’a pas consenti aux communications marketing.');
      }
    }
    if (row.company_id) {
      const comp = await trx('hotel_companies')
        .where({ id: row.company_id, restaurant_id: rid })
        .first();
      if (!comp) throw new AppError(404, 'Compte entreprise introuvable pour cet établissement.');
    }
    await trx('hotel_messages').insert(row);
    // Record PII-free audit entry (no raw guest recipient in audit log)
    await recordAudit(trx, {
      actorUserId: auth.userId,
      actorEmail: auth.email,
      actorRole: auth.role,
      restaurantId: rid,
      action: 'HOTEL_MESSAGE_LOGGED',
      targetType: 'HOTEL_MESSAGE',
      targetId: id,
      details: `${input.channel} · ${input.eventType}`,
    });
  });
  return mapMessageRow(row);
}

// =========================================================================
// 10. REGISTRE / FICHES DE POLICE (CSV)
// =========================================================================

export async function exportPoliceRegisterCsv(
  rid: string,
  filters: { from?: string; to?: string },
  auth?: AuthContext,
): Promise<{ filename: string; content: string }> {
  assertTenantId(rid);
  const stays = await listStays(rid, filters);
  if (auth) {
    await withTransaction(async (trx) => {
      await logSensitiveGuestAccess(trx, rid, auth, {
        guestId: null,
        accessType: 'EXPORT_POLICE',
        resourceType: 'HOTEL_POLICE_REGISTER',
        resourceId: rid,
        reason: `${stays.length} fiche(s) (${filters.from || 'début'} → ${filters.to || 'fin'})`,
      });
      await recordAudit(trx, {
        actorUserId: auth.userId,
        actorEmail: auth.email,
        actorRole: auth.role,
        restaurantId: rid,
        action: 'HOTEL_POLICE_REGISTER_EXPORTED',
        targetType: 'HOTEL_POLICE_REGISTER',
        targetId: rid,
        details: `${stays.length} fiche(s) exportée(s) (${filters.from || 'début'} → ${filters.to || 'fin'})`,
      });
    });
  }
  const headers = [
    'Référence',
    'Chambre',
    'Nom complet',
    'Téléphone',
    'Email',
    'Type pièce',
    'N° pièce identité',
    'Arrivée',
    'Départ',
    'Adultes',
    'Enfants',
    'Formule',
    'Statut',
    'Origine',
  ];
  const lines = [
    headers.map(escapeCsvCell).join(';'),
    ...stays.map((s) =>
      [
        s.reference,
        s.roomNumber || '',
        s.guestName,
        s.guestPhone,
        s.guestEmail,
        s.guestIdType,
        s.guestIdNumber,
        s.checkInDate,
        s.checkOutDate,
        String(s.adults),
        String(s.children),
        s.boardPlan || 'RO',
        s.status,
        s.source,
      ]
        .map(escapeCsvCell)
        .join(';'),
    ),
  ];
  const stamp = new Date().toISOString().slice(0, 10);
  return {
    filename: `registre-voyageurs-${stamp}.csv`,
    content: `\uFEFF${lines.join('\r\n')}`,
  };
}

// =========================================================================
// 11. FACTURE FOLIO IMPRIMABLE / PDF DATA
// =========================================================================
