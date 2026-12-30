import type { Knex } from 'knex';
import { encryptSecret, isEncryptedSecret } from '../secrets.ts';

function maskIdValue(raw: string): string {
  const clean = String(raw || '').trim();
  if (!clean) return '';
  if (clean.includes('••') || clean.includes('****')) return clean;
  if (clean.length <= 4) return '••••';
  return `${clean.slice(0, 2)}${'•'.repeat(Math.min(Math.max(clean.length - 4, 2), 10))}${clean.slice(-2)}`;
}

/**
 * Security migration:
 * Moves any remaining plaintext ID document numbers from hotel_stays.guest_id_number
 * into the encrypted hotel_guests.id_number_encrypted field (when linked and missing),
 * then masks hotel_stays.guest_id_number so plaintext identity numbers are never retained on stays.
 */
export async function up(knex: Knex): Promise<void> {
  const hasStays = await knex.schema.hasTable('hotel_stays');
  if (!hasStays) return;

  const hasGuests = await knex.schema.hasTable('hotel_guests');
  const stays = (await knex('hotel_stays')
    .whereNotNull('guest_id_number')
    .whereNot('guest_id_number', '')
    .select('id', 'restaurant_id', 'guest_id', 'guest_id_number')) as Array<{
    id: string;
    restaurant_id: string;
    guest_id: string | null;
    guest_id_number: string;
  }>;

  const now = new Date().toISOString();
  for (const stay of stays) {
    const raw = String(stay.guest_id_number || '').trim();
    if (!raw || raw.includes('••') || raw.includes('****')) {
      continue;
    }

    if (hasGuests && stay.guest_id) {
      const guest = (await knex('hotel_guests')
        .where({ id: stay.guest_id, restaurant_id: stay.restaurant_id })
        .select('id', 'id_number_encrypted')
        .first()) as { id: string; id_number_encrypted?: string } | undefined;
      if (guest && !guest.id_number_encrypted) {
        await knex('hotel_guests')
          .where({ id: guest.id, restaurant_id: stay.restaurant_id })
          .update({
            id_number: '',
            id_number_encrypted: isEncryptedSecret(raw) ? raw : encryptSecret(raw),
            id_number_masked: maskIdValue(raw),
            updated_at: now,
          });
      }
    }

    await knex('hotel_stays')
      .where({ id: stay.id, restaurant_id: stay.restaurant_id })
      .update({
        guest_id_number: maskIdValue(raw),
        updated_at: now,
      });
  }
}

export async function down(): Promise<void> {
  // Intentionally no-op: do not restore plaintext identity document numbers.
}
