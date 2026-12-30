import type { Knex } from 'knex';

export async function up(knex: Knex): Promise<void> {
  const hasTable = await knex.schema.hasTable('hotel_folio_items');
  if (!hasTable) return;

  const hasSig = await knex.schema.hasColumn('hotel_folio_items', 'signature_data_url');
  const hasSigner = await knex.schema.hasColumn('hotel_folio_items', 'signed_by_name');
  const hasSignedAt = await knex.schema.hasColumn('hotel_folio_items', 'signed_at');

  await knex.schema.alterTable('hotel_folio_items', (table) => {
    if (!hasSig) {
      table.text('signature_data_url').nullable();
    }
    if (!hasSigner) {
      table.string('signed_by_name', 160).nullable();
    }
    if (!hasSignedAt) {
      table.string('signed_at', 64).nullable();
    }
  });
}

export async function down(knex: Knex): Promise<void> {
  const hasTable = await knex.schema.hasTable('hotel_folio_items');
  if (!hasTable) return;

  const hasSig = await knex.schema.hasColumn('hotel_folio_items', 'signature_data_url');
  const hasSigner = await knex.schema.hasColumn('hotel_folio_items', 'signed_by_name');
  const hasSignedAt = await knex.schema.hasColumn('hotel_folio_items', 'signed_at');

  await knex.schema.alterTable('hotel_folio_items', (table) => {
    if (hasSig) table.dropColumn('signature_data_url');
    if (hasSigner) table.dropColumn('signed_by_name');
    if (hasSignedAt) table.dropColumn('signed_at');
  });
}
