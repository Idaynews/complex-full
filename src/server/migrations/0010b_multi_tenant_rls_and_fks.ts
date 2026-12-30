import type { Knex } from 'knex';
import { getDbClientType } from '../db.ts';

/**
 * Lot 1 — Multi-tenant PostgreSQL RLS, composite foreign keys & hardened policies.
 * Reversible (`up` / `down`). Safe on both PostgreSQL and SQLite (RLS DDL &
 * composite FK checks that require PG catalog introspection run only on PG;
 * portable unique indexes for composite FKs run on both engines).
 */
export const NEWLY_PROTECTED_TENANT_TABLES = [
  // 0003_hotel_pms
  'hotel_room_types',
  'hotel_rooms',
  'hotel_stays',
  'hotel_folio_items',
  'hotel_payments',
  // 0004_hotel_finance
  'hotel_expenses',
  // 0005_hotel_settings
  'hotel_settings',
  // 0006_hotel_suite
  'hotel_guests',
  'hotel_companies',
  'hotel_rate_rules',
  'hotel_maintenance_tickets',
  'hotel_inventory_items',
  'hotel_inventory_movements',
  'hotel_service_requests',
  'hotel_ical_feeds',
  'hotel_night_audits',
  'hotel_messages',
  // 0007_hotel_restaurant_bridge
  'hotel_suppliers',
  'hotel_purchase_orders',
  'hotel_cash_sessions',
  'hotel_payroll_entries',
  'hotel_b2b_invoices',
  // 0008_intercompany_complex
  'intercompany_settlements',
  'inter_entity_requests',
  // 0010_hotel_staff_separation (when present)
  'hotel_employees',
] as const;

const RESTAURANT_FK_TABLES_0007_0008 = [
  'hotel_suppliers',
  'hotel_purchase_orders',
  'hotel_cash_sessions',
  'hotel_payroll_entries',
  'hotel_b2b_invoices',
  'intercompany_settlements',
  'inter_entity_requests',
] as const;

const UNIQUE_PARENT_TABLES = [
  'orders',
  'hotel_room_types',
  'hotel_rooms',
  'hotel_stays',
  'hotel_guests',
  'hotel_companies',
  'hotel_inventory_items',
  'hotel_suppliers',
  'hotel_employees',
] as const;

interface CompositeFkDef {
  table: string;
  constraint: string;
  column: string;
  refTable: string;
  onDelete: 'RESTRICT' | 'CASCADE' | 'SET NULL';
}

const COMPOSITE_FKS: CompositeFkDef[] = [
  { table: 'orders', constraint: 'fk_orders_rest_hotel_stay', column: 'hotel_stay_id', refTable: 'hotel_stays', onDelete: 'SET NULL' },
  { table: 'hotel_rooms', constraint: 'fk_hotel_rooms_rest_room_type', column: 'room_type_id', refTable: 'hotel_room_types', onDelete: 'RESTRICT' },
  { table: 'hotel_stays', constraint: 'fk_hotel_stays_rest_room', column: 'room_id', refTable: 'hotel_rooms', onDelete: 'RESTRICT' },
  { table: 'hotel_stays', constraint: 'fk_hotel_stays_rest_room_type', column: 'room_type_id', refTable: 'hotel_room_types', onDelete: 'RESTRICT' },
  { table: 'hotel_stays', constraint: 'fk_hotel_stays_rest_guest', column: 'guest_id', refTable: 'hotel_guests', onDelete: 'SET NULL' },
  { table: 'hotel_stays', constraint: 'fk_hotel_stays_rest_company', column: 'company_id', refTable: 'hotel_companies', onDelete: 'SET NULL' },
  { table: 'hotel_folio_items', constraint: 'fk_hotel_folio_rest_stay', column: 'stay_id', refTable: 'hotel_stays', onDelete: 'CASCADE' },
  { table: 'hotel_folio_items', constraint: 'fk_hotel_folio_rest_order', column: 'linked_order_id', refTable: 'orders', onDelete: 'SET NULL' },
  { table: 'hotel_payments', constraint: 'fk_hotel_payments_rest_stay', column: 'stay_id', refTable: 'hotel_stays', onDelete: 'CASCADE' },
  { table: 'hotel_rate_rules', constraint: 'fk_hotel_rate_rules_rest_room_type', column: 'room_type_id', refTable: 'hotel_room_types', onDelete: 'CASCADE' },
  { table: 'hotel_maintenance_tickets', constraint: 'fk_hotel_maint_rest_room', column: 'room_id', refTable: 'hotel_rooms', onDelete: 'CASCADE' },
  { table: 'hotel_inventory_movements', constraint: 'fk_hotel_inv_mov_rest_item', column: 'item_id', refTable: 'hotel_inventory_items', onDelete: 'CASCADE' },
  { table: 'hotel_inventory_movements', constraint: 'fk_hotel_inv_mov_rest_room', column: 'room_id', refTable: 'hotel_rooms', onDelete: 'SET NULL' },
  { table: 'hotel_service_requests', constraint: 'fk_hotel_sr_rest_room', column: 'room_id', refTable: 'hotel_rooms', onDelete: 'CASCADE' },
  { table: 'hotel_service_requests', constraint: 'fk_hotel_sr_rest_stay', column: 'stay_id', refTable: 'hotel_stays', onDelete: 'SET NULL' },
  { table: 'hotel_ical_feeds', constraint: 'fk_hotel_ical_rest_room', column: 'room_id', refTable: 'hotel_rooms', onDelete: 'CASCADE' },
  { table: 'hotel_messages', constraint: 'fk_hotel_messages_rest_stay', column: 'stay_id', refTable: 'hotel_stays', onDelete: 'SET NULL' },
  { table: 'hotel_purchase_orders', constraint: 'fk_hotel_po_rest_supplier', column: 'supplier_id', refTable: 'hotel_suppliers', onDelete: 'SET NULL' },
  { table: 'hotel_b2b_invoices', constraint: 'fk_hotel_b2b_rest_company', column: 'company_id', refTable: 'hotel_companies', onDelete: 'SET NULL' },
  { table: 'hotel_b2b_invoices', constraint: 'fk_hotel_b2b_rest_stay', column: 'stay_id', refTable: 'hotel_stays', onDelete: 'SET NULL' },
  { table: 'hotel_payroll_entries', constraint: 'fk_hotel_payroll_rest_employee', column: 'employee_id', refTable: 'hotel_employees', onDelete: 'SET NULL' },
];

async function addPgConstraintIfMissing(
  knex: Knex,
  table: string,
  constraint: string,
  definitionSql: string,
): Promise<void> {
  await knex.raw(`
    DO $$
    BEGIN
      IF NOT EXISTS (
        SELECT 1
        FROM pg_constraint c
        JOIN pg_class t ON t.oid = c.conrelid
        JOIN pg_namespace n ON n.oid = t.relnamespace
        WHERE c.conname = '${constraint}'
          AND t.relname = '${table}'
          AND n.nspname = current_schema()
      ) THEN
        ALTER TABLE "${table}" ADD CONSTRAINT "${constraint}" ${definitionSql};
      END IF;
    END $$;
  `);
}

async function addPgUniqueRestIdIfMissing(knex: Knex, table: string): Promise<void> {
  const constraint = `uq_${table}_rest_id`;
  await knex.raw(`
    DO $$
    BEGIN
      IF NOT EXISTS (
        SELECT 1
        FROM pg_constraint c
        JOIN pg_class t ON t.oid = c.conrelid
        JOIN pg_namespace n ON n.oid = t.relnamespace
        WHERE c.conname = '${constraint}'
          AND t.relname = '${table}'
          AND n.nspname = current_schema()
      ) THEN
        ALTER TABLE "${table}" ADD CONSTRAINT "${constraint}" UNIQUE ("restaurant_id", "id");
      END IF;
    END $$;
  `);
}

export async function up(knex: Knex): Promise<void> {
  const isPg = getDbClientType(knex) === 'pg';

  // 1. Portable UNIQUE(restaurant_id, id) indexes on parent tables
  for (const tbl of UNIQUE_PARENT_TABLES) {
    if (!(await knex.schema.hasTable(tbl))) continue;
    if (!(await knex.schema.hasColumn(tbl, 'restaurant_id'))) continue;
    if (isPg) {
      await addPgUniqueRestIdIfMissing(knex, tbl);
    } else {
      await knex.raw(
        `CREATE UNIQUE INDEX IF NOT EXISTS "uq_${tbl}_rest_id" ON "${tbl}" ("restaurant_id", "id")`,
      );
    }
  }

  if (!isPg) {
    // SQLite lacks RLS, pg_constraint introspection, and dynamic security views.
    return;
  }

  // 2. Simple FK restaurant_id -> restaurants(id) on 0007 & 0008 tables
  for (const tbl of RESTAURANT_FK_TABLES_0007_0008) {
    if (!(await knex.schema.hasTable(tbl))) continue;
    await addPgConstraintIfMissing(
      knex,
      tbl,
      `fk_${tbl}_restaurant`,
      `FOREIGN KEY ("restaurant_id") REFERENCES "restaurants"("id") ON DELETE CASCADE`,
    );
  }

  // 3. Composite FKs (restaurant_id, fk_id) -> parent(restaurant_id, id)
  for (const fk of COMPOSITE_FKS) {
    if (!(await knex.schema.hasTable(fk.table))) continue;
    if (!(await knex.schema.hasTable(fk.refTable))) continue;
    if (!(await knex.schema.hasColumn(fk.table, fk.column))) continue;
    await addPgConstraintIfMissing(
      knex,
      fk.table,
      fk.constraint,
      `FOREIGN KEY ("restaurant_id", "${fk.column}") REFERENCES "${fk.refTable}"("restaurant_id", "id") ON DELETE ${fk.onDelete}`,
    );
  }

  // 4. Enable & FORCE ROW LEVEL SECURITY on all unprotected hotel & intercompany tables
  for (const tbl of NEWLY_PROTECTED_TENANT_TABLES) {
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

  // 5. Harden menu_item_recipes: require menu_item_recipes, menu_items AND stocks to match tenant
  if (await knex.schema.hasTable('menu_item_recipes')) {
    await knex.raw('ALTER TABLE "menu_item_recipes" ENABLE ROW LEVEL SECURITY');
    await knex.raw('ALTER TABLE "menu_item_recipes" FORCE ROW LEVEL SECURITY');
    await knex.raw('DROP POLICY IF EXISTS tenant_isolation_policy ON "menu_item_recipes"');
    await knex.raw(`
      CREATE POLICY tenant_isolation_policy ON "menu_item_recipes"
      USING (
        app_bypass_rls()
        OR app_is_super_admin()
        OR (
          app_current_tenant_id() IS NOT NULL
          AND restaurant_id = app_current_tenant_id()
          AND EXISTS (
            SELECT 1 FROM menu_items mi
            WHERE mi.id = menu_item_recipes.menu_item_id
              AND mi.restaurant_id = app_current_tenant_id()
          )
          AND EXISTS (
            SELECT 1 FROM stocks s
            WHERE s.id = menu_item_recipes.stock_id
              AND s.restaurant_id = app_current_tenant_id()
          )
        )
      )
      WITH CHECK (
        app_bypass_rls()
        OR app_is_super_admin()
        OR (
          app_current_tenant_id() IS NOT NULL
          AND restaurant_id = app_current_tenant_id()
          AND EXISTS (
            SELECT 1 FROM menu_items mi
            WHERE mi.id = menu_item_recipes.menu_item_id
              AND mi.restaurant_id = app_current_tenant_id()
          )
          AND EXISTS (
            SELECT 1 FROM stocks s
            WHERE s.id = menu_item_recipes.stock_id
              AND s.restaurant_id = app_current_tenant_id()
          )
        )
      )
    `);
  }

  // 6. Restrict auth_tokens strictly to bypass/superadmin contexts
  if (await knex.schema.hasTable('auth_tokens')) {
    await knex.raw('ALTER TABLE "auth_tokens" ENABLE ROW LEVEL SECURITY');
    await knex.raw('ALTER TABLE "auth_tokens" FORCE ROW LEVEL SECURITY');
    await knex.raw('DROP POLICY IF EXISTS tenant_isolation_policy ON "auth_tokens"');
    await knex.raw(`
      CREATE POLICY tenant_isolation_policy ON "auth_tokens"
      USING (app_bypass_rls() OR app_is_super_admin())
      WITH CHECK (app_bypass_rls() OR app_is_super_admin())
    `);
  }

  // 7. Public directory view exposing zero secrets (no API keys, webhook secrets, WhatsApp tokens, email)
  await knex.raw('DROP VIEW IF EXISTS public.public_restaurants_directory');
  await knex.raw(`
    CREATE VIEW public.public_restaurants_directory AS
    SELECT
      id,
      name,
      slug,
      city,
      country,
      currency,
      timezone,
      opening_hours,
      reservation_enabled,
      reservation_deposit_xof,
      reservation_conditions,
      storefront_enabled,
      logo_url,
      status,
      created_at
    FROM public.restaurants
    WHERE deleted_at IS NULL
      AND status IN ('ACTIVE', 'TRIAL')
  `);
}

export async function down(knex: Knex): Promise<void> {
  const isPg = getDbClientType(knex) === 'pg';

  if (isPg) {
    await knex.raw('DROP VIEW IF EXISTS public.public_restaurants_directory');

    // Restore prior auth_tokens policy from 0001
    if (await knex.schema.hasTable('auth_tokens')) {
      await knex.raw('DROP POLICY IF EXISTS tenant_isolation_policy ON "auth_tokens"');
      await knex.raw(`
        CREATE POLICY tenant_isolation_policy ON "auth_tokens"
        USING (app_bypass_rls() OR app_is_super_admin() OR (app_current_tenant_id() IS NOT NULL AND EXISTS (SELECT 1 FROM restaurant_members rm WHERE rm.user_id = auth_tokens.user_id AND rm.restaurant_id = app_current_tenant_id())))
        WITH CHECK (app_bypass_rls() OR app_is_super_admin() OR (app_current_tenant_id() IS NOT NULL AND EXISTS (SELECT 1 FROM restaurant_members rm WHERE rm.user_id = auth_tokens.user_id AND rm.restaurant_id = app_current_tenant_id())))
      `);
    }

    // Restore prior menu_item_recipes policy from 0001
    if (await knex.schema.hasTable('menu_item_recipes')) {
      await knex.raw('DROP POLICY IF EXISTS tenant_isolation_policy ON "menu_item_recipes"');
      await knex.raw(`
        CREATE POLICY tenant_isolation_policy ON "menu_item_recipes"
        USING (app_bypass_rls() OR app_is_super_admin() OR (app_current_tenant_id() IS NOT NULL AND EXISTS (SELECT 1 FROM menu_items mi WHERE mi.id = menu_item_recipes.menu_item_id AND mi.restaurant_id = app_current_tenant_id())))
        WITH CHECK (app_bypass_rls() OR app_is_super_admin() OR (app_current_tenant_id() IS NOT NULL AND EXISTS (SELECT 1 FROM menu_items mi WHERE mi.id = menu_item_recipes.menu_item_id AND mi.restaurant_id = app_current_tenant_id())))
      `);
    }

    // Disable RLS and drop policy on newly protected tables
    for (const tbl of [...NEWLY_PROTECTED_TENANT_TABLES].reverse()) {
      if (!(await knex.schema.hasTable(tbl))) continue;
      await knex.raw(`DROP POLICY IF EXISTS tenant_isolation_policy ON "${tbl}"`);
      await knex.raw(`ALTER TABLE "${tbl}" NO FORCE ROW LEVEL SECURITY`);
      await knex.raw(`ALTER TABLE "${tbl}" DISABLE ROW LEVEL SECURITY`);
    }

    // Drop composite FKs
    for (const fk of [...COMPOSITE_FKS].reverse()) {
      if (!(await knex.schema.hasTable(fk.table))) continue;
      await knex.raw(`ALTER TABLE "${fk.table}" DROP CONSTRAINT IF EXISTS "${fk.constraint}"`);
    }

    // Drop simple restaurant FKs on 0007/0008
    for (const tbl of [...RESTAURANT_FK_TABLES_0007_0008].reverse()) {
      if (!(await knex.schema.hasTable(tbl))) continue;
      await knex.raw(`ALTER TABLE "${tbl}" DROP CONSTRAINT IF EXISTS "fk_${tbl}_restaurant"`);
    }

    // Drop UNIQUE(restaurant_id, id) constraints
    for (const tbl of [...UNIQUE_PARENT_TABLES].reverse()) {
      if (!(await knex.schema.hasTable(tbl))) continue;
      await knex.raw(`ALTER TABLE "${tbl}" DROP CONSTRAINT IF EXISTS "uq_${tbl}_rest_id"`);
    }
  } else {
    for (const tbl of [...UNIQUE_PARENT_TABLES].reverse()) {
      if (!(await knex.schema.hasTable(tbl))) continue;
      await knex.raw(`DROP INDEX IF EXISTS "uq_${tbl}_rest_id"`);
    }
  }
}
