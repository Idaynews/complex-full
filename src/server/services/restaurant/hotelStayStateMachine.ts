import type { Knex } from 'knex';
import { getDbClientType } from '../../db.ts';
import { AppError } from '../errors.ts';
import type { HotelStayStatus } from '../../../shared/hotel.ts';

export const ALLOWED_STAY_TRANSITIONS: Record<HotelStayStatus, readonly HotelStayStatus[]> = {
  RESERVED: ['CHECKED_IN', 'CANCELLED', 'NO_SHOW'],
  CHECKED_IN: ['CHECKED_OUT'],
  CHECKED_OUT: [],
  CANCELLED: [],
  NO_SHOW: [],
};

export const CLOSED_STAY_STATUSES: readonly HotelStayStatus[] = [
  'CHECKED_OUT',
  'CANCELLED',
  'NO_SHOW',
];

const ISO_DATE_RE = /^\d{4}-\d{2}-\d{2}$/;

export function isValidIsoCalendarDate(value: string): boolean {
  if (!ISO_DATE_RE.test(value)) return false;
  const [yStr, mStr, dStr] = value.split('-');
  const y = Number(yStr);
  const m = Number(mStr);
  const d = Number(dStr);
  if (!Number.isInteger(y) || !Number.isInteger(m) || !Number.isInteger(d)) return false;
  if (m < 1 || m > 12 || d < 1 || d > 31) return false;
  const dt = new Date(Date.UTC(y, m - 1, d));
  return (
    dt.getUTCFullYear() === y &&
    dt.getUTCMonth() === m - 1 &&
    dt.getUTCDate() === d
  );
}

export function assertValidStayDates(checkInDate: string, checkOutDate: string): number {
  const ci = String(checkInDate || '').trim();
  const co = String(checkOutDate || '').trim();
  if (!isValidIsoCalendarDate(ci)) {
    throw new AppError(400, `Date d’arrivée invalide (${ci}). Format attendu : AAAA-MM-JJ.`);
  }
  if (!isValidIsoCalendarDate(co)) {
    throw new AppError(400, `Date de départ invalide (${co}). Format attendu : AAAA-MM-JJ.`);
  }
  const msIn = Date.parse(`${ci}T00:00:00.000Z`);
  const msOut = Date.parse(`${co}T00:00:00.000Z`);
  const nights = Math.round((msOut - msIn) / 86_400_000);
  if (nights <= 0) {
    throw new AppError(
      400,
      'La date de départ doit être strictement postérieure à la date d’arrivée (minimum 1 nuit).',
    );
  }
  return nights;
}

export function isClosedStayStatus(status: string): boolean {
  return CLOSED_STAY_STATUSES.includes(status as HotelStayStatus);
}

export function assertStayTransition(
  currentStatus: HotelStayStatus,
  nextStatus: HotelStayStatus,
): void {
  const allowed = ALLOWED_STAY_TRANSITIONS[currentStatus] || [];
  if (!allowed.includes(nextStatus)) {
    if (isClosedStayStatus(currentStatus)) {
      throw new AppError(
        409,
        `Séjour clôturé (${currentStatus}) : la transition vers ${nextStatus} est interdite.`,
      );
    }
    throw new AppError(
      409,
      `Transition de statut invalide : ${currentStatus} → ${nextStatus}.`,
    );
  }
}

export function assertStayEditable(currentStatus: HotelStayStatus): void {
  if (isClosedStayStatus(currentStatus)) {
    throw new AppError(
      409,
      `Impossible de modifier un séjour clôturé, annulé ou no-show (${currentStatus}).`,
    );
  }
}

export async function lockStayForUpdate(
  trx: Knex.Transaction,
  rid: string,
  stayId: string,
): Promise<Record<string, unknown> | undefined> {
  let query = trx('hotel_stays').where({ id: stayId, restaurant_id: rid });
  if (getDbClientType(trx) === 'pg') {
    query = query.forUpdate();
  }
  return (await query.first()) as Record<string, unknown> | undefined;
}

export async function assertNoRoomOverlapOrBlock(
  trx: Knex.Transaction,
  rid: string,
  params: {
    roomId: string;
    checkInDate: string;
    checkOutDate: string;
    excludeStayId?: string;
  },
): Promise<void> {
  let stayQuery = trx('hotel_stays')
    .where({ restaurant_id: rid, room_id: params.roomId })
    .whereIn('status', ['RESERVED', 'CHECKED_IN'])
    .andWhere('check_in_date', '<', params.checkOutDate)
    .andWhere('check_out_date', '>', params.checkInDate);

  if (params.excludeStayId) {
    stayQuery = stayQuery.whereNot('id', params.excludeStayId);
  }

  const conflictStay = (await stayQuery
    .select('id', 'reference', 'guest_name', 'check_in_date', 'check_out_date', 'status')
    .first()) as Record<string, unknown> | undefined;

  if (conflictStay) {
    throw new AppError(
      409,
      `Conflit de réservation : cette chambre est déjà occupée ou réservée (${String(
        conflictStay.reference || conflictStay.id,
      )} du ${String(conflictStay.check_in_date)} au ${String(conflictStay.check_out_date)}).`,
    );
  }

  if (await trx.schema.hasTable('hotel_room_blocks')) {
    const conflictBlock = (await trx('hotel_room_blocks')
      .where({ restaurant_id: rid, room_id: params.roomId, status: 'ACTIVE' })
      .andWhere('start_date', '<', params.checkOutDate)
      .andWhere('end_date', '>', params.checkInDate)
      .select('id', 'reason', 'start_date', 'end_date')
      .first()) as Record<string, unknown> | undefined;

    if (conflictBlock) {
      throw new AppError(
        409,
        `Chambre bloquée du ${String(conflictBlock.start_date)} au ${String(
          conflictBlock.end_date,
        )} : ${String(conflictBlock.reason || 'indisponible')}.`,
      );
    }
  }
}

export function mapBookingDbError(err: unknown): never {
  if (err instanceof AppError) {
    throw err;
  }
  const pgCode =
    err && typeof err === 'object' && 'code' in err
      ? String((err as { code?: unknown }).code || '')
      : '';
  const msg = err instanceof Error ? err.message : String(err);

  // PostgreSQL exclusion constraint violation (overlapping stay)
  if (pgCode === '23P01' || msg.includes('excl_hotel_stays_no_room_overlap')) {
    throw new AppError(
      409,
      'Conflit concurrent : cette chambre vient d’être réservée sur la même période.',
    );
  }
  // Unique violation (idempotency or duplicate reference/number)
  if (
    pgCode === '23505' ||
    msg.includes('UNIQUE constraint failed') ||
    msg.includes('uq_hotel_stays_rest_idempotency')
  ) {
    throw new AppError(
      409,
      'Doublon détecté : une réservation identique ou portant cette référence existe déjà.',
    );
  }
  // Foreign key / cross-tenant reference rejection
  if (pgCode === '23503' || msg.includes('FOREIGN KEY constraint failed')) {
    throw new AppError(
      400,
      'Référence invalide : la chambre, le type, le client ou l’entreprise n’appartient pas à cet établissement.',
    );
  }
  throw err instanceof Error ? err : new Error(msg);
}
