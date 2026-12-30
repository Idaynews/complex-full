import crypto from 'node:crypto';
import type { Knex } from 'knex';
import { getDbClientType } from '../knex.ts';
import { encryptSecret } from '../secrets.ts';

function maskId(raw: string): string {
  const clean = raw.trim();
  if (!clean) return '';
  if (clean.length <= 4) return '••••';
  return `${'•'.repeat(Math.min(8, clean.length - 4))}${clean.slice(-4)}`;
}

function normalizePhone(raw: string): string {
  return raw.replace(/\D/g, '');
}

function makeGuestKey(rid: string, fullName: string, phone: string, email: string): string {
  const normEmail = email.trim().toLowerCase();
  if (normEmail) return `${rid}::email::${normEmail}`;
  const normPhone = normalizePhone(phone);
  if (normPhone.length >= 6) return `${rid}::phone::${normPhone}`;
  return `${rid}::name::${fullName.trim().toLowerCase()}`;
}

function newGuestId(): string {
  return `hgu_${crypto.randomUUID().replace(/-/g, '').slice(0, 16)}`;
}

/**
 * Rattrapage idempotent : rattache chaque séjour hôtelier sans guest_id
 * à une fiche client CRM (hotel_guests) du même établissement.
 * Évite d'afficher « 0 clients actifs » lorsque des séjours existent déjà.
 */
export async function up(knex: Knex): Promise<void> {
  const hasStays = await knex.schema.hasTable('hotel_stays');
  const hasGuests = await knex.schema.hasTable('hotel_guests');
  if (!hasStays || !hasGuests) return;

  const isPg = getDbClientType() === 'pg';
  const boolFalse = isPg ? false : 0;
  const now = new Date().toISOString();
  const retentionUntil = new Date(Date.now() + 3 * 365 * 86_400_000).toISOString().slice(0, 10);

  const hasEncryptedCol = await knex.schema.hasColumn('hotel_guests', 'id_number_encrypted');
  const hasMaskedCol = await knex.schema.hasColumn('hotel_guests', 'id_number_masked');
  const hasCompanyCol = await knex.schema.hasColumn('hotel_guests', 'company_id');
  const hasVipTierCol = await knex.schema.hasColumn('hotel_guests', 'vip_tier');
  const hasLoyaltyTierCol = await knex.schema.hasColumn('hotel_guests', 'loyalty_tier');
  const hasLoyaltyPtsCol = await knex.schema.hasColumn('hotel_guests', 'loyalty_points');
  const hasConsentMktCol = await knex.schema.hasColumn('hotel_guests', 'consent_marketing');
  const hasConsentDataCol = await knex.schema.hasColumn('hotel_guests', 'consent_data_processing');
  const hasConsentUpdCol = await knex.schema.hasColumn('hotel_guests', 'consent_updated_at');
  const hasRetentionCol = await knex.schema.hasColumn('hotel_guests', 'retention_until');
  const hasPrefsJsonCol = await knex.schema.hasColumn('hotel_guests', 'preferences_json');
  const hasTagsJsonCol = await knex.schema.hasColumn('hotel_guests', 'tags_json');
  const hasAnonCol = await knex.schema.hasColumn('hotel_guests', 'anonymized_at');

  const existingGuestsQuery = knex('hotel_guests').select('id', 'restaurant_id', 'full_name', 'phone', 'email');
  if (hasAnonCol) existingGuestsQuery.whereNull('anonymized_at');
  const existingGuests = (await existingGuestsQuery) as Array<{
    id: string;
    restaurant_id: string;
    full_name: string;
    phone: string;
    email: string;
  }>;

  const guestIdByEmail = new Map<string, string>();
  const guestIdByPhone = new Map<string, string>();
  const guestIdByName = new Map<string, string>();
  const guestIdByKey = new Map<string, string>();

  const indexGuest = (id: string, rid: string, fullName: string, phone: string, email: string) => {
    const normEmail = email.trim().toLowerCase();
    const normPhone = normalizePhone(phone);
    const normName = fullName.trim().toLowerCase();
    if (normEmail) guestIdByEmail.set(`${rid}::${normEmail}`, id);
    if (normPhone.length >= 6) guestIdByPhone.set(`${rid}::${normPhone}`, id);
    if (normName) guestIdByName.set(`${rid}::${normName}`, id);
    guestIdByKey.set(makeGuestKey(rid, fullName, phone, email), id);
  };

  for (const g of existingGuests) {
    indexGuest(
      String(g.id),
      String(g.restaurant_id),
      String(g.full_name || ''),
      String(g.phone || ''),
      String(g.email || ''),
    );
  }

  const orphanStays = (await knex('hotel_stays')
    .where((qb) => {
      qb.whereNull('guest_id').orWhere('guest_id', '');
    })
    .orderBy('created_at', 'asc')
    .select(
      'id',
      'restaurant_id',
      'guest_name',
      'guest_phone',
      'guest_email',
      'guest_id_type',
      'guest_id_number',
      'company_id',
      'created_at',
    )) as Array<Record<string, unknown>>;

  for (const stay of orphanStays) {
    const rid = String(stay.restaurant_id || '').trim();
    const fullName = String(stay.guest_name || '').trim();
    if (!rid || !fullName) continue;

    const phone = String(stay.guest_phone || '').trim();
    const email = String(stay.guest_email || '').trim();
    const rawIdType = String(stay.guest_id_type || '').trim() || 'CNI';
    const rawIdNumber = String(stay.guest_id_number || '').trim();
    const companyId = stay.company_id ? String(stay.company_id) : null;
    const createdAt = String(stay.created_at || now);

    const normEmail = email.toLowerCase();
    const normPhone = normalizePhone(phone);
    const normName = fullName.toLowerCase();
    const key = makeGuestKey(rid, fullName, phone, email);

    let guestId =
      guestIdByKey.get(key) ||
      (normEmail ? guestIdByEmail.get(`${rid}::${normEmail}`) : undefined) ||
      (normPhone.length >= 6 ? guestIdByPhone.get(`${rid}::${normPhone}`) : undefined) ||
      guestIdByName.get(`${rid}::${normName}`);

    if (!guestId) {
      guestId = newGuestId();
      const validIdType = ['CNI', 'PASSPORT', 'DRIVER_LICENSE', 'RESIDENCE_PERMIT', 'OTHER'].includes(
        rawIdType.toUpperCase(),
      )
        ? rawIdType.toUpperCase()
        : 'CNI';

      const insertRow: Record<string, unknown> = {
        id: guestId,
        restaurant_id: rid,
        full_name: fullName,
        phone,
        email,
        id_type: validIdType,
        id_number: '',
        nationality: '',
        vip_status: boolFalse,
        blacklisted: boolFalse,
        preferences: '',
        notes: 'Fiche créée automatiquement depuis un séjour existant.',
        created_at: createdAt,
        updated_at: now,
      };
      if (hasCompanyCol) insertRow.company_id = companyId;
      if (hasEncryptedCol) {
        insertRow.id_number_encrypted = rawIdNumber ? encryptSecret(rawIdNumber) : '';
      }
      if (hasMaskedCol) insertRow.id_number_masked = maskId(rawIdNumber);
      if (hasVipTierCol) insertRow.vip_tier = 'NONE';
      if (hasLoyaltyTierCol) insertRow.loyalty_tier = 'BRONZE';
      if (hasLoyaltyPtsCol) insertRow.loyalty_points = 0;
      if (hasConsentMktCol) insertRow.consent_marketing = 0;
      if (hasConsentDataCol) insertRow.consent_data_processing = 1;
      if (hasConsentUpdCol) insertRow.consent_updated_at = now;
      if (hasRetentionCol) insertRow.retention_until = retentionUntil;
      if (hasPrefsJsonCol) insertRow.preferences_json = '{}';
      if (hasTagsJsonCol) insertRow.tags_json = '[]';

      await knex('hotel_guests').insert(insertRow);
      indexGuest(guestId, rid, fullName, phone, email);
    }

    await knex('hotel_stays')
      .where({ id: String(stay.id), restaurant_id: rid })
      .update({ guest_id: guestId });
  }
}

export async function down(): Promise<void> {
  // Data backfill is non-destructive and intentionally left intact on rollback.
}
