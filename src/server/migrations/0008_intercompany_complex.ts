import type { Knex } from 'knex';

async function addColIfMissing(
  knex: Knex,
  tableName: string,
  colName: string,
  build: (table: Knex.AlterTableBuilder) => void,
): Promise<void> {
  const exists = await knex.schema.hasColumn(tableName, colName);
  if (!exists) {
    await knex.schema.alterTable(tableName, build);
  }
}

export async function up(knex: Knex): Promise<void> {
  // Trace actual financial retrocession between Hotel & Restaurant on linked orders
  await addColIfMissing(knex, 'orders', 'hotel_retroceded_at', (t) => {
    t.string('hotel_retroceded_at').nullable();
  });

  // 1. Formal reciprocal settlements (rétrocessions) between Hotel & Restaurant entities
  if (!(await knex.schema.hasTable('intercompany_settlements'))) {
    await knex.schema.createTable('intercompany_settlements', (table) => {
      table.string('id').primary();
      table.string('restaurant_id').notNullable().index();
      table.string('reference').notNullable();
      table.string('direction').notNullable(); // HOTEL_TO_RESTAURANT | RESTAURANT_TO_HOTEL
      table.string('category').notNullable().defaultTo('ROOM_CHARGE_RETROCESSION');
      table.integer('amount_xof').notNullable().defaultTo(0);
      table.string('payment_method').notNullable().defaultTo('TRANSFER');
      table.text('linked_order_ids_json').notNullable().defaultTo('[]');
      table.text('notes').notNullable().defaultTo('');
      table.string('status').notNullable().defaultTo('POSTED');
      table.string('settled_by_user_id').nullable();
      table.string('settled_by_name').notNullable().defaultTo('');
      table.string('settlement_date').notNullable();
      table.string('hotel_entry_id').nullable();
      table.string('restaurant_entry_id').nullable();
      table.string('created_at').notNullable();
    });
  }

  // 2. Bidirectional operational requests & communications between Hotel and Restaurant
  if (!(await knex.schema.hasTable('inter_entity_requests'))) {
    await knex.schema.createTable('inter_entity_requests', (table) => {
      table.string('id').primary();
      table.string('restaurant_id').notNullable().index();
      table.string('direction').notNullable(); // HOTEL_TO_RESTAURANT | RESTAURANT_TO_HOTEL
      table.string('category').notNullable().defaultTo('GENERAL');
      table.string('priority').notNullable().defaultTo('NORMAL'); // NORMAL | HIGH | URGENT
      table.string('subject').notNullable();
      table.text('message').notNullable().defaultTo('');
      table.string('reference_code').notNullable().defaultTo(''); // room number, table, stay ref
      table.string('target_date').nullable(); // YYYY-MM-DD
      table.integer('headcount').nullable();
      table.string('status').notNullable().defaultTo('OPEN'); // OPEN | ACKNOWLEDGED | DONE | CANCELLED
      table.string('created_by_user_id').nullable();
      table.string('created_by_name').notNullable().defaultTo('');
      table.string('acknowledged_by_name').notNullable().defaultTo('');
      table.string('acknowledged_at').nullable();
      table.string('completed_at').nullable();
      table.string('created_at').notNullable();
      table.string('updated_at').notNullable();
    });
  }
}

export async function down(knex: Knex): Promise<void> {
  if (await knex.schema.hasTable('inter_entity_requests')) {
    await knex.schema.dropTable('inter_entity_requests');
  }
  if (await knex.schema.hasTable('intercompany_settlements')) {
    await knex.schema.dropTable('intercompany_settlements');
  }
}
