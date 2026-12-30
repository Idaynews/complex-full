import crypto from 'node:crypto';
import type { Knex } from 'knex';
import { encryptSecret, isEncryptedSecret } from '../../secrets.ts';

export function newId(prefix: string): string {
  return `${prefix}_${crypto.randomUUID().replace(/-/g, '').slice(0, 16)}`;
}

export function toBool(v: unknown, fallback = false): boolean {
  if (v === undefined || v === null) return fallback;
  if (typeof v === 'boolean') return v;
  if (typeof v === 'number') return v !== 0;
  return String(v) === '1' || String(v).toLowerCase() === 'true';
}

export function todayIsoDate(): string {
  return new Date().toISOString().slice(0, 10);
}

export function safeParseJson<T>(raw: unknown, fallback: T): T {
  if (raw === null || raw === undefined || raw === '') return fallback;
  if (typeof raw === 'object') return raw as T;
  try {
    return JSON.parse(String(raw)) as T;
  } catch {
    return fallback;
  }
}

export function maskIdNumber(raw: string): string {
  const clean = String(raw || '').trim();
  if (!clean) return '';
  if (clean.includes('••') || clean.includes('****')) return clean;
  if (clean.length <= 4) return '••••';
  return `${clean.slice(0, 2)}${'•'.repeat(Math.min(Math.max(clean.length - 4, 2), 10))}${clean.slice(-2)}`;
}

export function encryptSensitiveField(raw: string): string {
  const clean = String(raw || '').trim();
  if (!clean) return '';
  return isEncryptedSecret(clean) ? clean : encryptSecret(clean);
}

/**
 * Matches an existing non-anonymized guest strictly by email or normalized phone (>= 6 digits).
 * Intentionally does NOT match by full name alone to avoid homonym merges or false blacklist blocks.
 */
export async function findGuestByContactInTrx(
  trx: Knex.Transaction,
  rid: string,
  info: { email?: string; phone?: string },
): Promise<{ id: string; blacklisted: number; full_name: string } | undefined> {
  const email = String(info.email || '').trim().toLowerCase();
  const digits = String(info.phone || '').replace(/\D/g, '');

  if (email) {
    const byEmail = (await trx('hotel_guests')
      .where({ restaurant_id: rid })
      .whereNull('anonymized_at')
      .whereRaw('LOWER(email) = ?', [email])
      .select('id', 'blacklisted', 'full_name')
      .first()) as { id: string; blacklisted: number; full_name: string } | undefined;
    if (byEmail) return byEmail;
  }

  if (digits.length >= 6) {
    const candidates = (await trx('hotel_guests')
      .where({ restaurant_id: rid })
      .whereNull('anonymized_at')
      .whereNot('phone', '')
      .select('id', 'phone', 'blacklisted', 'full_name')) as Array<{
      id: string;
      phone: string;
      blacklisted: number;
      full_name: string;
    }>;
    const byPhone = candidates.find(
      (c) => String(c.phone || '').replace(/\D/g, '') === digits,
    );
    if (byPhone) return byPhone;
  }

  return undefined;
}

export async function resolveOrCreateGuestForStayInTrx(
  trx: Knex.Transaction,
  rid: string,
  info: {
    fullName: string;
    phone: string;
    email: string;
    idType?: string;
    idNumber?: string;
    companyId?: string | null;
    now: string;
    sourceNote?: string;
  },
): Promise<{ guestId: string | null; blacklisted: boolean }> {
  const fullName = info.fullName.trim();
  if (!fullName) return { guestId: null, blacklisted: false };

  const email = info.email.trim();
  const phone = info.phone.trim();
  const existing = await findGuestByContactInTrx(trx, rid, { email, phone });
  if (existing) {
    const rawIdNum = String(info.idNumber || '').trim();
    if (rawIdNum && !rawIdNum.includes('••') && !rawIdNum.includes('****')) {
      const guestRow = (await trx('hotel_guests')
        .where({ id: existing.id, restaurant_id: rid })
        .select('id_number_encrypted')
        .first()) as { id_number_encrypted?: string } | undefined;
      if (!guestRow?.id_number_encrypted) {
        await trx('hotel_guests')
          .where({ id: existing.id, restaurant_id: rid })
          .update({
            id_number: '',
            id_number_encrypted: encryptSensitiveField(rawIdNum),
            id_number_masked: maskIdNumber(rawIdNum),
            updated_at: info.now,
          });
      }
    }
    return {
      guestId: String(existing.id),
      blacklisted: toBool(existing.blacklisted, false),
    };
  }

  const guestId = newId('hgu');
  const rawIdNum = String(info.idNumber || '').trim();
  const idTypeRaw = String(info.idType || '').trim().toUpperCase();
  const validIdType = ['CNI', 'PASSPORT', 'DRIVER_LICENSE', 'RESIDENCE_PERMIT', 'OTHER'].includes(
    idTypeRaw,
  )
    ? idTypeRaw
    : 'CNI';
  const retentionUntil = new Date(Date.now() + 3 * 365 * 86_400_000).toISOString().slice(0, 10);

  await trx('hotel_guests').insert({
    id: guestId,
    restaurant_id: rid,
    company_id: info.companyId || null,
    full_name: fullName,
    phone,
    email,
    id_type: validIdType,
    id_number: '',
    id_number_encrypted:
      rawIdNum && !rawIdNum.includes('••') && !rawIdNum.includes('****')
        ? encryptSensitiveField(rawIdNum)
        : '',
    id_number_masked: maskIdNumber(rawIdNum),
    nationality: '',
    vip_status: 0,
    vip_tier: 'NONE',
    vip_notes: '',
    blacklisted: 0,
    blacklist_reason: '',
    preferences: '',
    preferences_json: '{}',
    tags_json: '[]',
    loyalty_points: 0,
    loyalty_tier: 'BRONZE',
    consent_marketing: 0,
    consent_data_processing: 1,
    consent_updated_at: info.now,
    retention_until: retentionUntil,
    anonymized_at: null,
    notes: info.sourceNote || 'Fiche créée automatiquement depuis un séjour.',
    created_at: info.now,
    updated_at: info.now,
  });

  return { guestId, blacklisted: false };
}
