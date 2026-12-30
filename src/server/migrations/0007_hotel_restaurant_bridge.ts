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
  // 1. Bridge columns on restaurant orders so every order sent from/to a hotel room
  //    is explicitly traced with stay ID, room number, service label, and settlement status.
  await addColIfMissing(knex, 'orders', 'hotel_stay_id', (t) => {
    t.string('hotel_stay_id').nullable().index();
  });
  await addColIfMissing(knex, 'orders', 'hotel_room_number', (t) => {
    t.string('hotel_room_number').nullable();
  });
  await addColIfMissing(knex, 'orders', 'hotel_service_label', (t) => {
    t.string('hotel_service_label').nullable();
  });
  await addColIfMissing(knex, 'orders', 'hotel_charge_status', (t) => {
    t.string('hotel_charge_status').notNullable().defaultTo('');
  });

  // 2. Hotel-only Suppliers (strictly isolated from restaurant suppliers)
  if (!(await knex.schema.hasTable('hotel_suppliers'))) {
    await knex.schema.createTable('hotel_suppliers', (table) => {
      table.string('id').primary();
      table.string('restaurant_id').notNullable().index();
      table.string('name').notNullable();
      table.string('category').notNullable().defaultTo('OTHER');
      table.string('contact_name').notNullable().defaultTo('');
      table.string('phone').notNullable().defaultTo('');
      table.string('email').notNullable().defaultTo('');
      table.string('tax_id').notNullable().defaultTo('');
      table.text('notes').notNullable().defaultTo('');
      table.integer('active').notNullable().defaultTo(1);
      table.string('created_at').notNullable();
      table.string('updated_at').notNullable();
    });
  }

  // 3. Hotel-only Purchase Orders (strictly isolated from restaurant purchases)
  if (!(await knex.schema.hasTable('hotel_purchase_orders'))) {
    await knex.schema.createTable('hotel_purchase_orders', (table) => {
      table.string('id').primary();
      table.string('restaurant_id').notNullable().index();
      table.string('supplier_id').nullable();
      table.string('reference').notNullable();
      table.string('description').notNullable();
      table.integer('amount_xof').notNullable().defaultTo(0);
      table.integer('paid_xof').notNullable().defaultTo(0);
      table.string('status').notNullable().defaultTo('ORDERED');
      table.string('order_date').notNullable();
      table.text('notes').notNullable().defaultTo('');
      table.string('created_at').notNullable();
      table.string('updated_at').notNullable();
    });
  }

  // 4. Hotel-only Reception Cash Register Sessions (strictly isolated from restaurant POS registers)
  if (!(await knex.schema.hasTable('hotel_cash_sessions'))) {
    await knex.schema.createTable('hotel_cash_sessions', (table) => {
      table.string('id').primary();
      table.string('restaurant_id').notNullable().index();
      table.string('opened_by_name').notNullable().defaultTo('');
      table.string('closed_by_name').notNullable().defaultTo('');
      table.integer('opening_float_xof').notNullable().defaultTo(0);
      table.integer('expected_cash_xof').notNullable().defaultTo(0);
      table.integer('counted_cash_xof').nullable();
      table.integer('variance_xof').notNullable().defaultTo(0);
      table.string('status').notNullable().defaultTo('OPEN');
      table.text('notes').notNullable().defaultTo('');
      table.string('opened_at').notNullable();
      table.string('closed_at').nullable();
    });
  }

  // 5. Hotel-only Staff Payroll Entries (strictly isolated from restaurant payroll)
  if (!(await knex.schema.hasTable('hotel_payroll_entries'))) {
    await knex.schema.createTable('hotel_payroll_entries', (table) => {
      table.string('id').primary();
      table.string('restaurant_id').notNullable().index();
      table.string('staff_name').notNullable();
      table.string('role_label').notNullable().defaultTo('Réception');
      table.string('period_month').notNullable();
      table.integer('base_salary_xof').notNullable().defaultTo(0);
      table.integer('bonus_xof').notNullable().defaultTo(0);
      table.integer('deduction_xof').notNullable().defaultTo(0);
      table.integer('net_xof').notNullable().defaultTo(0);
      table.string('status').notNullable().defaultTo('DRAFT');
      table.string('payment_method').notNullable().defaultTo('TRANSFER');
      table.string('paid_at').nullable();
      table.text('notes').notNullable().defaultTo('');
      table.string('created_at').notNullable();
      table.string('updated_at').notNullable();
    });
  }

  // 6. Hotel-only B2B Invoices / Proformas / FNE Documents
  if (!(await knex.schema.hasTable('hotel_b2b_invoices'))) {
    await knex.schema.createTable('hotel_b2b_invoices', (table) => {
      table.string('id').primary();
      table.string('restaurant_id').notNullable().index();
      table.string('company_id').nullable();
      table.string('stay_id').nullable();
      table.string('doc_number').notNullable();
      table.string('doc_type').notNullable().defaultTo('INVOICE');
      table.string('client_name').notNullable();
      table.string('client_company').notNullable().defaultTo('');
      table.string('client_tax_id').notNullable().defaultTo('');
      table.string('client_email').notNullable().defaultTo('');
      table.string('client_phone').notNullable().defaultTo('');
      table.integer('subtotal_xof').notNullable().defaultTo(0);
      table.double('tax_rate_percent').notNullable().defaultTo(18);
      table.integer('tax_xof').notNullable().defaultTo(0);
      table.integer('city_tax_xof').notNullable().defaultTo(0);
      table.integer('total_xof').notNullable().defaultTo(0);
      table.integer('paid_xof').notNullable().defaultTo(0);
      table.string('status').notNullable().defaultTo('ISSUED');
      table.string('fne_reference').notNullable().defaultTo('');
      table.string('due_date').notNullable().defaultTo('');
      table.text('lines_json').notNullable().defaultTo('[]');
      table.text('notes').notNullable().defaultTo('');
      table.string('created_at').notNullable();
      table.string('updated_at').notNullable();
    });
  }
}

export async function down(knex: Knex): Promise<void> {
  for (const tbl of [
    'hotel_b2b_invoices',
    'hotel_payroll_entries',
    'hotel_cash_sessions',
    'hotel_purchase_orders',
    'hotel_suppliers',
  ]) {
    if (await knex.schema.hasTable(tbl)) {
      await knex.schema.dropTable(tbl);
    }
  }
}
