import type { Knex } from 'knex';
import { getDbClientType } from '../db.ts';

/**
 * Migration 0013 — Professional Housekeeping, Maintenance & Complex Operations.
 * Dual-engine (PostgreSQL + SQLite), reversible (`up` / `down`).
 * Enables & forces PostgreSQL RLS + composite FKs on every new tenant table.
 */

const NEW_RLS_TABLES = [
  'hotel_housekeeping_tasks',
  'hotel_housekeeping_logs',
  'hotel_lost_and_found',
  'hotel_complex_services_catalog',
  'hotel_complex_service_orders',
  'hotel_ops_notifications',
] as const;

async function addColIfMissing(
  knex: Knex,
  table: string,
  col: string,
  build: (t: Knex.AlterTableBuilder) => void,
) {
  if ((await knex.schema.hasTable(table)) && !(await knex.schema.hasColumn(table, col))) {
    await knex.schema.alterTable(table, build);
  }
}

async function addPgCompositeFkIfMissing(
  knex: Knex,
  table: string,
  constraint: string,
  column: string,
  refTable: string,
  onDelete: 'CASCADE' | 'SET NULL' | 'RESTRICT',
) {
  await knex.raw(`
    DO $$
    BEGIN
      IF NOT EXISTS (
        SELECT 1 FROM pg_constraint c
        JOIN pg_class t ON t.oid = c.conrelid
        JOIN pg_namespace n ON n.oid = t.relnamespace
        WHERE c.conname = '${constraint}'
          AND t.relname = '${table}'
          AND n.nspname = current_schema()
      ) THEN
        ALTER TABLE "${table}"
          ADD CONSTRAINT "${constraint}"
          FOREIGN KEY ("restaurant_id", "${column}")
          REFERENCES "${refTable}"("restaurant_id", "id") ON DELETE ${onDelete};
      END IF;
    END $$;
  `);
}

export async function up(knex: Knex): Promise<void> {
  const isPg = getDbClientType(knex) === 'pg';

  // 1. Extend hotel_rooms with inspection metadata
  await addColIfMissing(knex, 'hotel_rooms', 'last_inspected_at', (t) => {
    t.string('last_inspected_at', 40).nullable();
  });
  await addColIfMissing(knex, 'hotel_rooms', 'last_inspected_by', (t) => {
    t.string('last_inspected_by', 160).notNullable().defaultTo('');
  });

  // 2. Extend hotel_maintenance_tickets with SLA, costs, parts, attachments & validation
  await addColIfMissing(knex, 'hotel_maintenance_tickets', 'assigned_employee_id', (t) => {
    t.string('assigned_employee_id', 120).nullable().index();
  });
  await addColIfMissing(knex, 'hotel_maintenance_tickets', 'sla_due_at', (t) => {
    t.string('sla_due_at', 40).nullable();
  });
  await addColIfMissing(knex, 'hotel_maintenance_tickets', 'started_at', (t) => {
    t.string('started_at', 40).nullable();
  });
  await addColIfMissing(knex, 'hotel_maintenance_tickets', 'attachments_json', (t) => {
    t.text('attachments_json').notNullable().defaultTo('[]');
  });
  await addColIfMissing(knex, 'hotel_maintenance_tickets', 'labor_cost_xof', (t) => {
    t.integer('labor_cost_xof').notNullable().defaultTo(0);
  });
  await addColIfMissing(knex, 'hotel_maintenance_tickets', 'parts_cost_xof', (t) => {
    t.integer('parts_cost_xof').notNullable().defaultTo(0);
  });
  await addColIfMissing(knex, 'hotel_maintenance_tickets', 'total_cost_xof', (t) => {
    t.integer('total_cost_xof').notNullable().defaultTo(0);
  });
  await addColIfMissing(knex, 'hotel_maintenance_tickets', 'parts_used_json', (t) => {
    t.text('parts_used_json').notNullable().defaultTo('[]');
  });
  await addColIfMissing(knex, 'hotel_maintenance_tickets', 'resolution_notes', (t) => {
    t.text('resolution_notes').notNullable().defaultTo('');
  });
  await addColIfMissing(knex, 'hotel_maintenance_tickets', 'validated_by_user_id', (t) => {
    t.string('validated_by_user_id', 120).nullable();
  });
  await addColIfMissing(knex, 'hotel_maintenance_tickets', 'validated_by_name', (t) => {
    t.string('validated_by_name', 160).notNullable().defaultTo('');
  });
  await addColIfMissing(knex, 'hotel_maintenance_tickets', 'validated_at', (t) => {
    t.string('validated_at', 40).nullable();
  });
  await addColIfMissing(knex, 'hotel_maintenance_tickets', 'return_to_service_status', (t) => {
    t.string('return_to_service_status', 20).nullable();
  });

  // 3. Housekeeping tasks & daily planning
  if (!(await knex.schema.hasTable('hotel_housekeeping_tasks'))) {
    await knex.schema.createTable('hotel_housekeeping_tasks', (table) => {
      table.string('id', 120).primary();
      table.string('restaurant_id', 120).notNullable().index();
      table.string('room_id', 120).notNullable().index();
      table.string('scheduled_date', 10).notNullable().index();
      table.string('task_type', 24).notNullable().defaultTo('CHECKOUT'); // CHECKOUT | STAYOVER | DEEP_CLEAN | TURNDOWN | INSPECTION
      table.string('priority', 24).notNullable().defaultTo('NORMAL'); // LOW | NORMAL | HIGH | VIP | ARRIVAL_URGENT
      table.string('status', 24).notNullable().defaultTo('DIRTY'); // DIRTY | CLEANING | INSPECTION | AVAILABLE | CANCELLED
      table.string('assigned_employee_id', 120).nullable().index();
      table.string('assigned_user_id', 120).nullable().index();
      table.string('assigned_name', 160).notNullable().defaultTo('');
      table.string('started_at', 40).nullable();
      table.string('completed_at', 40).nullable();
      table.integer('duration_minutes').nullable();
      table.text('checklist_json').notNullable().defaultTo('[]');
      table.integer('quality_score').nullable();
      table.integer('quality_passed').nullable(); // 1 | 0 | null
      table.string('inspected_by_user_id', 120).nullable();
      table.string('inspected_by_name', 160).notNullable().defaultTo('');
      table.string('inspected_at', 40).nullable();
      table.text('inspection_notes').notNullable().defaultTo('');
      table.integer('anomaly_reported').notNullable().defaultTo(0);
      table.text('anomaly_notes').notNullable().defaultTo('');
      table.text('notes').notNullable().defaultTo('');
      table.string('created_by_user_id', 120).nullable();
      table.string('created_at', 40).notNullable();
      table.string('updated_at', 40).notNullable();
      table.foreign('restaurant_id').references('restaurants.id').onDelete('CASCADE');
      table.foreign('room_id').references('hotel_rooms.id').onDelete('CASCADE');
      table.index(
        ['restaurant_id', 'scheduled_date', 'status'],
        'idx_hotel_hk_tasks_rest_date_status',
      );
    });
  }

  // 4. Housekeeping cleaning & quality history
  if (!(await knex.schema.hasTable('hotel_housekeeping_logs'))) {
    await knex.schema.createTable('hotel_housekeeping_logs', (table) => {
      table.string('id', 120).primary();
      table.string('restaurant_id', 120).notNullable().index();
      table.string('room_id', 120).notNullable().index();
      table.string('task_id', 120).nullable().index();
      table.string('action', 40).notNullable(); // STATUS_CHANGED | ASSIGNED | INSPECTED | ANOMALY | LOST_ITEM
      table.string('from_status', 24).nullable();
      table.string('to_status', 24).nullable();
      table.integer('duration_minutes').nullable();
      table.integer('quality_passed').nullable();
      table.text('notes').notNullable().defaultTo('');
      table.string('actor_user_id', 120).nullable();
      table.string('actor_name', 160).notNullable().defaultTo('');
      table.string('actor_role', 40).notNullable().defaultTo('');
      table.string('created_at', 40).notNullable();
      table.foreign('restaurant_id').references('restaurants.id').onDelete('CASCADE');
      table.foreign('room_id').references('hotel_rooms.id').onDelete('CASCADE');
      table.index(['restaurant_id', 'room_id', 'created_at'], 'idx_hotel_hk_logs_room_time');
    });
  }

  // 5. Lost & Found registry
  if (!(await knex.schema.hasTable('hotel_lost_and_found'))) {
    await knex.schema.createTable('hotel_lost_and_found', (table) => {
      table.string('id', 120).primary();
      table.string('restaurant_id', 120).notNullable().index();
      table.string('room_id', 120).nullable().index();
      table.string('category', 40).notNullable().defaultTo('OTHER'); // ELECTRONICS | CLOTHING | DOCUMENTS | JEWELRY | LUGGAGE | OTHER
      table.string('item_name', 200).notNullable();
      table.text('description').notNullable().defaultTo('');
      table.string('storage_location', 160).notNullable().defaultTo('Réception — Consigne');
      table.string('status', 20).notNullable().defaultTo('FOUND'); // FOUND | CLAIMED | DISPOSED
      table.string('found_by_name', 160).notNullable().defaultTo('');
      table.string('found_by_user_id', 120).nullable();
      table.string('found_at', 40).notNullable();
      table.string('guest_name', 160).notNullable().defaultTo('');
      table.string('claimed_at', 40).nullable();
      table.text('claimed_notes').notNullable().defaultTo('');
      table.text('photo_url').notNullable().defaultTo('');
      table.string('created_at', 40).notNullable();
      table.string('updated_at', 40).notNullable();
      table.foreign('restaurant_id').references('restaurants.id').onDelete('CASCADE');
      table.foreign('room_id').references('hotel_rooms.id').onDelete('SET NULL');
      table.index(['restaurant_id', 'status'], 'idx_hotel_laf_rest_status');
    });
  }

  // 6. Complex services catalog (room service, laundry, spa, pool, activities, events, annexes)
  if (!(await knex.schema.hasTable('hotel_complex_services_catalog'))) {
    await knex.schema.createTable('hotel_complex_services_catalog', (table) => {
      table.string('id', 120).primary();
      table.string('restaurant_id', 120).notNullable().index();
      table.string('category', 30).notNullable().defaultTo('OTHER');
      table.string('name', 180).notNullable();
      table.text('description').notNullable().defaultTo('');
      table.integer('unit_price_xof').notNullable().defaultTo(0);
      table.string('unit_label', 40).notNullable().defaultTo('prestation');
      table.integer('active').notNullable().defaultTo(1);
      table.string('created_at', 40).notNullable();
      table.string('updated_at', 40).notNullable();
      table.foreign('restaurant_id').references('restaurants.id').onDelete('CASCADE');
      table.index(['restaurant_id', 'category'], 'idx_hotel_cs_cat_rest');
    });
  }

  // 7. Complex service orders & folio billing link
  if (!(await knex.schema.hasTable('hotel_complex_service_orders'))) {
    await knex.schema.createTable('hotel_complex_service_orders', (table) => {
      table.string('id', 120).primary();
      table.string('restaurant_id', 120).notNullable().index();
      table.string('catalog_item_id', 120).nullable();
      table.string('category', 30).notNullable().defaultTo('OTHER');
      table.string('room_id', 120).nullable().index();
      table.string('stay_id', 120).nullable().index();
      table.string('guest_name', 160).notNullable().defaultTo('');
      table.string('title', 200).notNullable();
      table.text('notes').notNullable().defaultTo('');
      table.integer('quantity').notNullable().defaultTo(1);
      table.integer('unit_price_xof').notNullable().defaultTo(0);
      table.integer('total_xof').notNullable().defaultTo(0);
      table.string('scheduled_at', 40).nullable();
      table.string('assigned_to', 160).notNullable().defaultTo('');
      table.string('status', 20).notNullable().defaultTo('PENDING'); // PENDING | IN_PROGRESS | COMPLETED | CANCELLED
      table.integer('billed_to_folio').notNullable().defaultTo(0);
      table.string('folio_item_id', 120).nullable();
      table.string('created_by_user_id', 120).nullable();
      table.string('created_at', 40).notNullable();
      table.string('updated_at', 40).notNullable();
      table.foreign('restaurant_id').references('restaurants.id').onDelete('CASCADE');
      table.foreign('room_id').references('hotel_rooms.id').onDelete('SET NULL');
      table.foreign('stay_id').references('hotel_stays.id').onDelete('SET NULL');
      table.index(['restaurant_id', 'status'], 'idx_hotel_cs_ord_rest_status');
    });
  }

  // 8. Staff operations notifications
  if (!(await knex.schema.hasTable('hotel_ops_notifications'))) {
    await knex.schema.createTable('hotel_ops_notifications', (table) => {
      table.string('id', 120).primary();
      table.string('restaurant_id', 120).notNullable().index();
      table.string('event_type', 40).notNullable();
      table.string('severity', 20).notNullable().defaultTo('INFO'); // INFO | WARNING | URGENT | SUCCESS
      table.string('title', 200).notNullable();
      table.text('message').notNullable().defaultTo('');
      table.string('target_department', 40).notNullable().defaultTo('ALL'); // ALL | RECEPTION | HOUSEKEEPING | MAINTENANCE | DIRECTION
      table.string('target_employee_id', 120).nullable().index();
      table.string('target_user_id', 120).nullable().index();
      table.string('entity_type', 40).notNullable().defaultTo('');
      table.string('entity_id', 120).notNullable().defaultTo('');
      table.integer('is_read').notNullable().defaultTo(0);
      table.string('read_at', 40).nullable();
      table.string('created_at', 40).notNullable();
      table.foreign('restaurant_id').references('restaurants.id').onDelete('CASCADE');
      table.index(['restaurant_id', 'is_read', 'created_at'], 'idx_hotel_ops_notif_rest_read');
    });
  }

  // 9. PostgreSQL RLS & composite foreign keys
  if (isPg) {
    if (await knex.schema.hasTable('hotel_rooms')) {
      await addPgCompositeFkIfMissing(
        knex,
        'hotel_housekeeping_tasks',
        'fk_hotel_hk_tasks_rest_room',
        'room_id',
        'hotel_rooms',
        'CASCADE',
      );
      await addPgCompositeFkIfMissing(
        knex,
        'hotel_housekeeping_logs',
        'fk_hotel_hk_logs_rest_room',
        'room_id',
        'hotel_rooms',
        'CASCADE',
      );
      await addPgCompositeFkIfMissing(
        knex,
        'hotel_lost_and_found',
        'fk_hotel_laf_rest_room',
        'room_id',
        'hotel_rooms',
        'SET NULL',
      );
      await addPgCompositeFkIfMissing(
        knex,
        'hotel_complex_service_orders',
        'fk_hotel_cs_ord_rest_room',
        'room_id',
        'hotel_rooms',
        'SET NULL',
      );
    }
    if (await knex.schema.hasTable('hotel_stays')) {
      await addPgCompositeFkIfMissing(
        knex,
        'hotel_complex_service_orders',
        'fk_hotel_cs_ord_rest_stay',
        'stay_id',
        'hotel_stays',
        'SET NULL',
      );
    }

    for (const tbl of NEW_RLS_TABLES) {
      if (!(await knex.schema.hasTable(tbl))) continue;
      await knex.raw(`ALTER TABLE "${tbl}" ENABLE ROW LEVEL SECURITY`);
      await knex.raw(`ALTER TABLE "${tbl}" FORCE ROW LEVEL SECURITY`);
      await knex.raw(`DROP POLICY IF EXISTS tenant_isolation_policy ON "${tbl}"`);
      await knex.raw(`
        CREATE POLICY tenant_isolation_policy ON "${tbl}"
        USING (
          app_bypass_rls()
          OR app_is_super_admin()
          OR (app_current_tenant_id() IS NOT NULL AND restaurant_id = app_current_tenant_id())
        )
        WITH CHECK (
          app_bypass_rls()
          OR app_is_super_admin()
          OR (app_current_tenant_id() IS NOT NULL AND restaurant_id = app_current_tenant_id())
        )
      `);
    }
  }
}

export async function down(knex: Knex): Promise<void> {
  const isPg = getDbClientType(knex) === 'pg';

  if (isPg) {
    for (const tbl of [...NEW_RLS_TABLES].reverse()) {
      if (!(await knex.schema.hasTable(tbl))) continue;
      await knex.raw(`DROP POLICY IF EXISTS tenant_isolation_policy ON "${tbl}"`);
      await knex.raw(`ALTER TABLE "${tbl}" NO FORCE ROW LEVEL SECURITY`);
      await knex.raw(`ALTER TABLE "${tbl}" DISABLE ROW LEVEL SECURITY`);
    }
  }

  for (const tbl of [...NEW_RLS_TABLES].reverse()) {
    await knex.schema.dropTableIfExists(tbl);
  }

  const dropColIfPresent = async (table: string, col: string) => {
    if ((await knex.schema.hasTable(table)) && (await knex.schema.hasColumn(table, col))) {
      await knex.schema.alterTable(table, (t) => {
        t.dropColumn(col);
      });
    }
  };

  for (const col of [
    'return_to_service_status',
    'validated_at',
    'validated_by_name',
    'validated_by_user_id',
    'resolution_notes',
    'parts_used_json',
    'total_cost_xof',
    'parts_cost_xof',
    'labor_cost_xof',
    'attachments_json',
    'started_at',
    'sla_due_at',
    'assigned_employee_id',
  ]) {
    await dropColIfPresent('hotel_maintenance_tickets', col);
  }

  await dropColIfPresent('hotel_rooms', 'last_inspected_by');
  await dropColIfPresent('hotel_rooms', 'last_inspected_at');
}
