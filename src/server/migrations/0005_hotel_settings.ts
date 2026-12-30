import type { Knex } from 'knex';

export async function up(knex: Knex): Promise<void> {
  if (!(await knex.schema.hasTable('hotel_settings'))) {
    await knex.schema.createTable('hotel_settings', (table) => {
      table.string('restaurant_id', 120).primary();
      table.string('hotel_name', 160).notNullable().defaultTo('');
      table.string('hotel_phone', 60).notNullable().defaultTo('');
      table.string('hotel_email', 160).notNullable().defaultTo('');
      table.string('hotel_address', 240).notNullable().defaultTo('');
      table.integer('star_rating').notNullable().defaultTo(3);
      table.string('default_check_in_time', 5).notNullable().defaultTo('14:00');
      table.string('default_check_out_time', 5).notNullable().defaultTo('12:00');
      table.integer('late_check_out_fee_percent').notNullable().defaultTo(50);
      table.boolean('require_guest_id_on_check_in').notNullable().defaultTo(true);
      table.boolean('allow_pending_balance_check_out').notNullable().defaultTo(false);
      table.boolean('auto_dirty_on_check_out').notNullable().defaultTo(true);
      table.integer('city_tax_per_night_xof').notNullable().defaultTo(0);
      table.float('vat_rate_percent').notNullable().defaultTo(18);
      table.string('invoice_prefix', 16).notNullable().defaultTo('HTL');
      table.text('receipt_footer').notNullable().defaultTo('');
      table.text('cancellation_policy').notNullable().defaultTo('');
      table
        .text('accepted_payment_methods_json')
        .notNullable()
        .defaultTo('["CASH","WAVE","ORANGE_MONEY","MTN_MOMO","CARD"]');
      table.string('updated_at', 40).notNullable();
      table.foreign('restaurant_id').references('restaurants.id').onDelete('CASCADE');
    });
  }
}

export async function down(knex: Knex): Promise<void> {
  await knex.schema.dropTableIfExists('hotel_settings');
}
