import type { Knex } from 'knex';
import { getDbClientType } from '../db.ts';

/**
 * Lot 2 — Hotel booking reliability:
 * - Room blocks table (`hotel_room_blocks`) with tenant RLS & composite FK
 * - Idempotency key, cancellation reason, multi-room group reference on `hotel_stays`
 * - PostgreSQL GiST exclusion constraint preventing concurrent overlapping active stays
 */
export async function up(knex: Knex): Promise<void> {
  const isPg = getDbClientType(knex) === 'pg';

  // 1. Add booking reliability columns to hotel_stays
  const addColIfMissing = async (
    name: string,
    build: (t: Knex.AlterTableBuilder) => void,
  ) => {
    if (!(await knex.schema.hasColumn('hotel_stays', name))) {
      await knex.schema.alterTable('hotel_stays', build);
    }
  };

  if (await knex.schema.hasTable('hotel_stays')) {
    await addColIfMissing('idempotency_key', (t) => {
      t.string('idempotency_key', 120).nullable();
    });
    await addColIfMissing('cancellation_reason', (t) => {
      t.text('cancellation_reason').notNullable().defaultTo('');
    });
    await addColIfMissing('group_reference', (t) => {
      t.string('group_reference', 80).nullable().index();
    });
    await addColIfMissing('cancelled_at', (t) => {
      t.string('cancelled_at', 40).nullable();
    });
    await addColIfMissing('cancelled_by_user_id', (t) => {
      t.string('cancelled_by_user_id', 120).nullable();
    });

    // Unique index on idempotency key per tenant (partial where not null)
    await knex.raw(
      `CREATE UNIQUE INDEX IF NOT EXISTS "uq_hotel_stays_rest_idempotency" ON "hotel_stays" ("restaurant_id", "idempotency_key") WHERE "idempotency_key" IS NOT NULL`,
    );
  }

  // 2. Room blocks table for out-of-order / maintenance / blocked periods
  if (!(await knex.schema.hasTable('hotel_room_blocks'))) {
    await knex.schema.createTable('hotel_room_blocks', (table) => {
      table.string('id', 120).primary();
      table.string('restaurant_id', 120).notNullable().index();
      table.string('room_id', 120).notNullable().index();
      table.string('start_date', 10).notNullable();
      table.string('end_date', 10).notNullable();
      table.string('reason', 240).notNullable().defaultTo('Indisponibilité / blocage');
      table.string('status', 20).notNullable().defaultTo('ACTIVE'); // ACTIVE | RELEASED
      table.string('created_by_user_id', 120).nullable();
      table.string('created_at', 40).notNullable();
      table.string('updated_at', 40).notNullable();
      table.foreign('restaurant_id').references('restaurants.id').onDelete('CASCADE');
      table.foreign('room_id').references('hotel_rooms.id').onDelete('CASCADE');
      table.index(
        ['restaurant_id', 'room_id', 'start_date', 'end_date'],
        'idx_hotel_room_blocks_range',
      );
    });
  }

  if (isPg) {
    // Composite FK on hotel_room_blocks
    if (
      (await knex.schema.hasTable('hotel_room_blocks')) &&
      (await knex.schema.hasTable('hotel_rooms'))
    ) {
      await knex.raw(`
        DO $$
        BEGIN
          IF NOT EXISTS (
            SELECT 1 FROM pg_constraint c
            JOIN pg_class t ON t.oid = c.conrelid
            JOIN pg_namespace n ON n.oid = t.relnamespace
            WHERE c.conname = 'fk_hotel_room_blocks_rest_room'
              AND t.relname = 'hotel_room_blocks'
              AND n.nspname = current_schema()
          ) THEN
            ALTER TABLE "hotel_room_blocks"
              ADD CONSTRAINT "fk_hotel_room_blocks_rest_room"
              FOREIGN KEY ("restaurant_id", "room_id")
              REFERENCES "hotel_rooms"("restaurant_id", "id") ON DELETE CASCADE;
          END IF;
        END $$;
      `);
    }

    // Enable & FORCE RLS on hotel_room_blocks
    if (await knex.schema.hasTable('hotel_room_blocks')) {
      await knex.raw('ALTER TABLE "hotel_room_blocks" ENABLE ROW LEVEL SECURITY');
      await knex.raw('ALTER TABLE "hotel_room_blocks" FORCE ROW LEVEL SECURITY');
      await knex.raw('DROP POLICY IF EXISTS tenant_isolation_policy ON "hotel_room_blocks"');
      await knex.raw(`
        CREATE POLICY tenant_isolation_policy ON "hotel_room_blocks"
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

    // PostgreSQL GiST exclusion constraint to forbid overlapping active stays on same room
    await knex.raw('CREATE EXTENSION IF NOT EXISTS btree_gist');
    await knex.raw(`
      DO $$
      BEGIN
        IF NOT EXISTS (
          SELECT 1 FROM pg_constraint c
          JOIN pg_class t ON t.oid = c.conrelid
          JOIN pg_namespace n ON n.oid = t.relnamespace
          WHERE c.conname = 'excl_hotel_stays_no_room_overlap'
            AND t.relname = 'hotel_stays'
            AND n.nspname = current_schema()
        ) THEN
          ALTER TABLE "hotel_stays"
            ADD CONSTRAINT "excl_hotel_stays_no_room_overlap"
            EXCLUDE USING gist (
              "restaurant_id" WITH =,
              "room_id" WITH =,
              daterange("check_in_date"::date, "check_out_date"::date, '[)') WITH &&
            )
            WHERE ("status" IN ('RESERVED', 'CHECKED_IN'));
        END IF;
      END $$;
    `);
  }
}

export async function down(knex: Knex): Promise<void> {
  const isPg = getDbClientType(knex) === 'pg';

  if (isPg && (await knex.schema.hasTable('hotel_stays'))) {
    await knex.raw(
      'ALTER TABLE "hotel_stays" DROP CONSTRAINT IF EXISTS "excl_hotel_stays_no_room_overlap"',
    );
  }

  if (await knex.schema.hasTable('hotel_room_blocks')) {
    if (isPg) {
      await knex.raw('DROP POLICY IF EXISTS tenant_isolation_policy ON "hotel_room_blocks"');
      await knex.raw('ALTER TABLE "hotel_room_blocks" NO FORCE ROW LEVEL SECURITY');
      await knex.raw('ALTER TABLE "hotel_room_blocks" DISABLE ROW LEVEL SECURITY');
    }
    await knex.schema.dropTable('hotel_room_blocks');
  }

  await knex.raw('DROP INDEX IF EXISTS "uq_hotel_stays_rest_idempotency"');

  if (await knex.schema.hasTable('hotel_stays')) {
    const dropCols = [
      'cancelled_by_user_id',
      'cancelled_at',
      'group_reference',
      'cancellation_reason',
      'idempotency_key',
    ];
    for (const col of dropCols) {
      if (await knex.schema.hasColumn('hotel_stays', col)) {
        await knex.schema.alterTable('hotel_stays', (t) => {
          t.dropColumn(col);
        });
      }
    }
  }
}
