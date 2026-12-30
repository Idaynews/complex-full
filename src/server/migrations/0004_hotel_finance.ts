import type { Knex } from 'knex';

export async function up(knex: Knex): Promise<void> {
  if (!(await knex.schema.hasTable('hotel_expenses'))) {
    await knex.schema.createTable('hotel_expenses', (table) => {
      table.string('id', 120).primary();
      table.string('restaurant_id', 120).notNullable().index();
      table.string('category', 40).notNullable().defaultTo('OTHER');
      table.string('description', 240).notNullable();
      table.string('supplier', 160).notNullable().defaultTo('');
      table.integer('amount_xof').notNullable();
      table.string('payment_method', 30).notNullable().defaultTo('CASH');
      table.string('reference', 120).notNullable().defaultTo('');
      table.string('expense_date', 10).notNullable();
      table.text('notes').notNullable().defaultTo('');
      table.string('created_by_user_id', 120).nullable();
      table.string('created_at', 40).notNullable();
      table.string('updated_at', 40).notNullable();
      table.foreign('restaurant_id').references('restaurants.id').onDelete('CASCADE');
      table.index(['restaurant_id', 'expense_date'], 'idx_hotel_expenses_rest_date');
      table.index(['restaurant_id', 'category'], 'idx_hotel_expenses_rest_cat');
    });
  }
}

export async function down(knex: Knex): Promise<void> {
  await knex.schema.dropTableIfExists('hotel_expenses');
}
