import type { Knex } from 'knex';

/**
 * Lot 3 — Certified server-side hotel pricing traceability columns on `hotel_stays`.
 * Reversible (`up` / `down`).
 */
export async function up(knex: Knex): Promise<void> {
  if (!(await knex.schema.hasTable('hotel_stays'))) return;

  const addColIfMissing = async (
    name: string,
    build: (t: Knex.AlterTableBuilder) => void,
  ) => {
    if (!(await knex.schema.hasColumn('hotel_stays', name))) {
      await knex.schema.alterTable('hotel_stays', build);
    }
  };

  await addColIfMissing('base_subtotal_xof', (t) => {
    t.integer('base_subtotal_xof').notNullable().defaultTo(0);
  });
  await addColIfMissing('surcharge_xof', (t) => {
    t.integer('surcharge_xof').notNullable().defaultTo(0);
  });
  await addColIfMissing('room_total_xof', (t) => {
    t.integer('room_total_xof').notNullable().defaultTo(0);
  });
  await addColIfMissing('city_tax_total_xof', (t) => {
    t.integer('city_tax_total_xof').notNullable().defaultTo(0);
  });
  await addColIfMissing('vat_rate_percent', (t) => {
    t.double('vat_rate_percent').notNullable().defaultTo(18);
  });
  await addColIfMissing('vat_amount_xof', (t) => {
    t.integer('vat_amount_xof').notNullable().defaultTo(0);
  });
  await addColIfMissing('pricing_snapshot_json', (t) => {
    t.text('pricing_snapshot_json').notNullable().defaultTo('{}');
  });
}

export async function down(knex: Knex): Promise<void> {
  if (!(await knex.schema.hasTable('hotel_stays'))) return;
  const cols = [
    'pricing_snapshot_json',
    'vat_amount_xof',
    'vat_rate_percent',
    'city_tax_total_xof',
    'room_total_xof',
    'surcharge_xof',
    'base_subtotal_xof',
  ];
  for (const col of cols) {
    if (await knex.schema.hasColumn('hotel_stays', col)) {
      await knex.schema.alterTable('hotel_stays', (t) => {
        t.dropColumn(col);
      });
    }
  }
}
