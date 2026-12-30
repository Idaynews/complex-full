import type { Knex } from 'knex';

export async function up(knex: Knex): Promise<void> {
  // 1. Enrich hotel_stays with board plan, CRM guest, company, promo, source & iCal UID
  if (await knex.schema.hasTable('hotel_stays')) {
    const addCol = async (name: string, fn: (t: Knex.AlterTableBuilder) => void) => {
      if (!(await knex.schema.hasColumn('hotel_stays', name))) {
        await knex.schema.alterTable('hotel_stays', fn);
      }
    };
    await addCol('board_plan', (t) => t.string('board_plan', 10).notNullable().defaultTo('RO'));
    await addCol('guest_id', (t) => t.string('guest_id', 120).nullable().index());
    await addCol('company_id', (t) => t.string('company_id', 120).nullable().index());
    await addCol('promo_code', (t) => t.string('promo_code', 60).notNullable().defaultTo(''));
    await addCol('discount_xof', (t) => t.integer('discount_xof').notNullable().defaultTo(0));
    await addCol('source', (t) => t.string('source', 20).notNullable().defaultTo('DIRECT'));
    await addCol('external_uid', (t) => t.string('external_uid', 200).notNullable().defaultTo(''));
  }

  // 2. CRM Clients hôtel
  if (!(await knex.schema.hasTable('hotel_guests'))) {
    await knex.schema.createTable('hotel_guests', (table) => {
      table.string('id', 120).primary();
      table.string('restaurant_id', 120).notNullable().index();
      table.string('full_name', 160).notNullable();
      table.string('phone', 60).notNullable().defaultTo('');
      table.string('email', 160).notNullable().defaultTo('');
      table.string('id_type', 30).notNullable().defaultTo('CNI');
      table.string('id_number', 100).notNullable().defaultTo('');
      table.string('nationality', 80).notNullable().defaultTo('');
      table.boolean('vip_status').notNullable().defaultTo(false);
      table.boolean('blacklisted').notNullable().defaultTo(false);
      table.text('preferences').notNullable().defaultTo('');
      table.text('notes').notNullable().defaultTo('');
      table.string('created_at', 40).notNullable();
      table.string('updated_at', 40).notNullable();
      table.foreign('restaurant_id').references('restaurants.id').onDelete('CASCADE');
      table.index(['restaurant_id', 'full_name'], 'idx_hotel_guests_rest_name');
    });
  }

  // 3. Comptes entreprises & agences
  if (!(await knex.schema.hasTable('hotel_companies'))) {
    await knex.schema.createTable('hotel_companies', (table) => {
      table.string('id', 120).primary();
      table.string('restaurant_id', 120).notNullable().index();
      table.string('name', 160).notNullable();
      table.string('contact_name', 160).notNullable().defaultTo('');
      table.string('email', 160).notNullable().defaultTo('');
      table.string('phone', 60).notNullable().defaultTo('');
      table.string('tax_id', 80).notNullable().defaultTo('');
      table.float('discount_percent').notNullable().defaultTo(0);
      table.integer('credit_limit_xof').notNullable().defaultTo(0);
      table.string('billing_address', 240).notNullable().defaultTo('');
      table.text('notes').notNullable().defaultTo('');
      table.boolean('active').notNullable().defaultTo(true);
      table.string('created_at', 40).notNullable();
      table.string('updated_at', 40).notNullable();
      table.foreign('restaurant_id').references('restaurants.id').onDelete('CASCADE');
    });
  }

  // 4. Tarification saisonnière, week-end, longs séjours & codes promo
  if (!(await knex.schema.hasTable('hotel_rate_rules'))) {
    await knex.schema.createTable('hotel_rate_rules', (table) => {
      table.string('id', 120).primary();
      table.string('restaurant_id', 120).notNullable().index();
      table.string('name', 160).notNullable();
      table.string('rule_type', 20).notNullable().defaultTo('SEASON');
      table.string('room_type_id', 120).nullable();
      table.string('start_date', 10).nullable();
      table.string('end_date', 10).nullable();
      table.text('days_of_week_json').notNullable().defaultTo('[]');
      table.integer('min_nights').notNullable().defaultTo(1);
      table.string('promo_code', 60).notNullable().defaultTo('');
      table.string('modifier_type', 20).notNullable().defaultTo('PERCENT');
      table.float('modifier_value').notNullable().defaultTo(0);
      table.boolean('active').notNullable().defaultTo(true);
      table.string('created_at', 40).notNullable();
      table.string('updated_at', 40).notNullable();
      table.foreign('restaurant_id').references('restaurants.id').onDelete('CASCADE');
    });
  }

  // 5. Tickets de maintenance
  if (!(await knex.schema.hasTable('hotel_maintenance_tickets'))) {
    await knex.schema.createTable('hotel_maintenance_tickets', (table) => {
      table.string('id', 120).primary();
      table.string('restaurant_id', 120).notNullable().index();
      table.string('room_id', 120).notNullable().index();
      table.string('title', 200).notNullable();
      table.text('description').notNullable().defaultTo('');
      table.string('category', 30).notNullable().defaultTo('OTHER');
      table.string('priority', 20).notNullable().defaultTo('MEDIUM');
      table.string('status', 20).notNullable().defaultTo('OPEN');
      table.string('assigned_to', 120).notNullable().defaultTo('');
      table.text('photo_url').notNullable().defaultTo('');
      table.boolean('block_room').notNullable().defaultTo(false);
      table.string('reported_at', 40).notNullable();
      table.string('resolved_at', 40).nullable();
      table.string('created_at', 40).notNullable();
      table.string('updated_at', 40).notNullable();
      table.foreign('restaurant_id').references('restaurants.id').onDelete('CASCADE');
      table.index(['restaurant_id', 'status'], 'idx_hotel_maint_rest_status');
    });
  }

  // 6. Stocks hôtel, linge & minibar
  if (!(await knex.schema.hasTable('hotel_inventory_items'))) {
    await knex.schema.createTable('hotel_inventory_items', (table) => {
      table.string('id', 120).primary();
      table.string('restaurant_id', 120).notNullable().index();
      table.string('name', 160).notNullable();
      table.string('category', 30).notNullable().defaultTo('AMENITIES');
      table.string('unit', 40).notNullable().defaultTo('unité');
      table.integer('quantity').notNullable().defaultTo(0);
      table.integer('min_threshold').notNullable().defaultTo(5);
      table.integer('unit_cost_xof').notNullable().defaultTo(0);
      table.text('notes').notNullable().defaultTo('');
      table.string('updated_at', 40).notNullable();
      table.foreign('restaurant_id').references('restaurants.id').onDelete('CASCADE');
    });
  }

  if (!(await knex.schema.hasTable('hotel_inventory_movements'))) {
    await knex.schema.createTable('hotel_inventory_movements', (table) => {
      table.string('id', 120).primary();
      table.string('restaurant_id', 120).notNullable().index();
      table.string('item_id', 120).notNullable().index();
      table.string('movement_type', 20).notNullable();
      table.integer('quantity_delta').notNullable();
      table.string('reason', 240).notNullable().defaultTo('');
      table.string('room_id', 120).nullable();
      table.string('created_by_user_id', 120).nullable();
      table.string('created_at', 40).notNullable();
      table.foreign('restaurant_id').references('restaurants.id').onDelete('CASCADE');
      table.foreign('item_id').references('hotel_inventory_items.id').onDelete('CASCADE');
    });
  }

  // 7. Demandes QR code en chambre (room service, ménage, réveil, maintenance)
  if (!(await knex.schema.hasTable('hotel_service_requests'))) {
    await knex.schema.createTable('hotel_service_requests', (table) => {
      table.string('id', 120).primary();
      table.string('restaurant_id', 120).notNullable().index();
      table.string('room_id', 120).notNullable().index();
      table.string('stay_id', 120).nullable();
      table.string('request_type', 30).notNullable().defaultTo('HOUSEKEEPING');
      table.text('message').notNullable().defaultTo('');
      table.string('wake_up_time', 20).nullable();
      table.string('status', 20).notNullable().defaultTo('PENDING');
      table.string('created_at', 40).notNullable();
      table.string('updated_at', 40).notNullable();
      table.foreign('restaurant_id').references('restaurants.id').onDelete('CASCADE');
      table.index(['restaurant_id', 'status'], 'idx_hotel_srvreq_rest_status');
    });
  }

  // 8. Flux iCal (Booking.com, Airbnb, Expedia)
  if (!(await knex.schema.hasTable('hotel_ical_feeds'))) {
    await knex.schema.createTable('hotel_ical_feeds', (table) => {
      table.string('id', 120).primary();
      table.string('restaurant_id', 120).notNullable().index();
      table.string('room_id', 120).notNullable().index();
      table.string('provider', 20).notNullable().defaultTo('BOOKING');
      table.text('feed_url').notNullable().defaultTo('');
      table.string('export_token', 80).notNullable().unique();
      table.string('last_synced_at', 40).nullable();
      table.string('last_sync_status', 240).notNullable().defaultTo('');
      table.string('created_at', 40).notNullable();
      table.string('updated_at', 40).notNullable();
      table.foreign('restaurant_id').references('restaurants.id').onDelete('CASCADE');
    });
  }

  // 9. Clôtures de nuit (Night Audit)
  if (!(await knex.schema.hasTable('hotel_night_audits'))) {
    await knex.schema.createTable('hotel_night_audits', (table) => {
      table.string('id', 120).primary();
      table.string('restaurant_id', 120).notNullable().index();
      table.string('audit_date', 10).notNullable();
      table.integer('no_shows_marked').notNullable().defaultTo(0);
      table.integer('pending_balances_count').notNullable().defaultTo(0);
      table.integer('pending_balances_total_xof').notNullable().defaultTo(0);
      table.integer('occupied_rooms_count').notNullable().defaultTo(0);
      table.integer('total_rooms_count').notNullable().defaultTo(0);
      table.float('occupancy_rate_percent').notNullable().defaultTo(0);
      table.integer('night_revenue_xof').notNullable().defaultTo(0);
      table.text('notes').notNullable().defaultTo('');
      table.string('created_by_user_id', 120).nullable();
      table.string('created_at', 40).notNullable();
      table.foreign('restaurant_id').references('restaurants.id').onDelete('CASCADE');
      table.unique(['restaurant_id', 'audit_date'], 'uq_hotel_night_audit_rest_date');
    });
  }

  // 10. Journal notifications automatisées (WhatsApp / SMS / Email)
  if (!(await knex.schema.hasTable('hotel_messages'))) {
    await knex.schema.createTable('hotel_messages', (table) => {
      table.string('id', 120).primary();
      table.string('restaurant_id', 120).notNullable().index();
      table.string('stay_id', 120).nullable().index();
      table.string('channel', 20).notNullable().defaultTo('WHATSAPP');
      table.string('event_type', 30).notNullable().defaultTo('CUSTOM');
      table.string('recipient', 160).notNullable().defaultTo('');
      table.string('subject', 200).notNullable().defaultTo('');
      table.text('body').notNullable().defaultTo('');
      table.string('status', 20).notNullable().defaultTo('LOGGED');
      table.string('created_at', 40).notNullable();
      table.foreign('restaurant_id').references('restaurants.id').onDelete('CASCADE');
    });
  }
}

export async function down(knex: Knex): Promise<void> {
  await knex.schema.dropTableIfExists('hotel_messages');
  await knex.schema.dropTableIfExists('hotel_night_audits');
  await knex.schema.dropTableIfExists('hotel_ical_feeds');
  await knex.schema.dropTableIfExists('hotel_service_requests');
  await knex.schema.dropTableIfExists('hotel_inventory_movements');
  await knex.schema.dropTableIfExists('hotel_inventory_items');
  await knex.schema.dropTableIfExists('hotel_maintenance_tickets');
  await knex.schema.dropTableIfExists('hotel_rate_rules');
  await knex.schema.dropTableIfExists('hotel_companies');
  await knex.schema.dropTableIfExists('hotel_guests');
}
