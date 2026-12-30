import test from 'node:test';
import assert from 'node:assert/strict';
import knex, { type Knex } from 'knex';
import { staticMigrationSource } from '../server/db/migrationSource.ts';
import * as m010Rls from '../server/migrations/0010b_multi_tenant_rls_and_fks.ts';
import * as m011 from '../server/migrations/0011_hotel_booking_reliability.ts';

const TEST_DATABASE_URL = process.env.TEST_DATABASE_URL || '';
const SKIP_REASON =
  'TEST_DATABASE_URL non défini (instance PostgreSQL requise pour les tests RLS).';

const NON_SUPER_ROLE = 'restomax_rls_app_test';
const NON_SUPER_PASSWORD = 'rls_app_test_password_2026';

test(
  'PostgreSQL RLS & multi-tenant isolation (0010 + 0011) with non-superuser NOBYPASSRLS role',
  { skip: !TEST_DATABASE_URL ? SKIP_REASON : false },
  async () => {
    const adminDb: Knex = knex({
      client: 'pg',
      connection: TEST_DATABASE_URL,
      pool: { min: 1, max: 4 },
    });

    let appDb: Knex | null = null;
    const now = new Date().toISOString();

    try {
      // 1. Run all migrations up to latest on PostgreSQL
      await adminDb.migrate.latest({ migrationSource: staticMigrationSource });

      // 2. Verify reversibility: down() then up() for 0011 and 0010_multi_tenant_rls_and_fks
      await m011.down(adminDb);
      await m010Rls.down(adminDb);
      await m010Rls.up(adminDb);
      await m011.up(adminDb);

      // 3. Verify relrowsecurity & relforcerowsecurity on all newly protected tables + hotel_room_blocks + auth_tokens + menu_item_recipes
      const expectedRlsTables = [
        ...m010Rls.NEWLY_PROTECTED_TENANT_TABLES,
        'hotel_room_blocks',
        'menu_item_recipes',
        'auth_tokens',
      ];
      const rlsRows = await adminDb('pg_class as c')
        .join('pg_namespace as n', 'n.oid', 'c.relnamespace')
        .select('c.relname', 'c.relrowsecurity', 'c.relforcerowsecurity')
        .where('n.nspname', 'public')
        .whereIn('c.relname', expectedRlsTables);

      const rlsByName = new Map(rlsRows.map((r) => [String(r.relname), r]));
      for (const tbl of expectedRlsTables) {
        const row = rlsByName.get(tbl);
        assert.ok(row, `Table ${tbl} introuvable dans pg_class`);
        assert.equal(row.relrowsecurity, true, `RLS non activé sur ${tbl}`);
        assert.equal(row.relforcerowsecurity, true, `FORCE RLS non activé sur ${tbl}`);
      }

      // 4. Create two tenants A and B + minimal parent graph using admin connection
      const tenantA = 'rls_tenant_a';
      const tenantB = 'rls_tenant_b';
      const tenantSuspended = 'rls_tenant_suspended';

      await adminDb('restaurants')
        .insert([
          {
            id: tenantA,
            name: 'Hôtel Tenant A',
            slug: 'rls-hotel-a',
            status: 'ACTIVE',
            currency: 'XOF',
            created_at: now,
            updated_at: now,
          },
          {
            id: tenantB,
            name: 'Hôtel Tenant B',
            slug: 'rls-hotel-b',
            status: 'ACTIVE',
            currency: 'XOF',
            created_at: now,
            updated_at: now,
          },
          {
            id: tenantSuspended,
            name: 'Hôtel Suspendu',
            slug: 'rls-hotel-suspended',
            status: 'SUSPENDED',
            currency: 'XOF',
            created_at: now,
            updated_at: now,
          },
        ])
        .onConflict('id')
        .ignore();

      await adminDb('hotel_room_types')
        .insert([
          {
            id: 'rt_rls_a',
            restaurant_id: tenantA,
            name: 'Standard A',
            code: 'STA',
            base_rate_xof: 50000,
            capacity_adults: 2,
            capacity_children: 0,
            amenities_json: '[]',
            active: 1,
            created_at: now,
            updated_at: now,
          },
          {
            id: 'rt_rls_b',
            restaurant_id: tenantB,
            name: 'Standard B',
            code: 'STB',
            base_rate_xof: 60000,
            capacity_adults: 2,
            capacity_children: 0,
            amenities_json: '[]',
            active: 1,
            created_at: now,
            updated_at: now,
          },
        ])
        .onConflict('id')
        .ignore();

      await adminDb('hotel_rooms')
        .insert([
          {
            id: 'rm_rls_a',
            restaurant_id: tenantA,
            room_type_id: 'rt_rls_a',
            number: 'A101',
            floor: '1',
            status: 'AVAILABLE',
            housekeeping_note: '',
            created_at: now,
            updated_at: now,
          },
          {
            id: 'rm_rls_b',
            restaurant_id: tenantB,
            room_type_id: 'rt_rls_b',
            number: 'B201',
            floor: '2',
            status: 'AVAILABLE',
            housekeeping_note: '',
            created_at: now,
            updated_at: now,
          },
        ])
        .onConflict('id')
        .ignore();

      await adminDb('hotel_stays')
        .insert([
          {
            id: 'stay_rls_a',
            restaurant_id: tenantA,
            room_id: 'rm_rls_a',
            room_type_id: 'rt_rls_a',
            guest_name: 'Client Tenant A',
            guest_phone: '+2250700000001',
            check_in_date: '2027-02-01',
            check_out_date: '2027-02-03',
            nights_count: 2,
            nightly_rate_xof: 50000,
            discount_xof: 0,
            status: 'RESERVED',
            source: 'DIRECT',
            created_at: now,
            updated_at: now,
          },
          {
            id: 'stay_rls_b',
            restaurant_id: tenantB,
            room_id: 'rm_rls_b',
            room_type_id: 'rt_rls_b',
            guest_name: 'Client Tenant B',
            guest_phone: '+2250700000002',
            check_in_date: '2027-02-01',
            check_out_date: '2027-02-03',
            nights_count: 2,
            nightly_rate_xof: 60000,
            discount_xof: 0,
            status: 'RESERVED',
            source: 'DIRECT',
            created_at: now,
            updated_at: now,
          },
        ])
        .onConflict('id')
        .ignore();

      await adminDb('hotel_room_blocks')
        .insert([
          {
            id: 'blk_rls_a',
            restaurant_id: tenantA,
            room_id: 'rm_rls_a',
            start_date: '2027-03-01',
            end_date: '2027-03-05',
            reason: 'Travaux A',
            status: 'ACTIVE',
            created_at: now,
            updated_at: now,
          },
          {
            id: 'blk_rls_b',
            restaurant_id: tenantB,
            room_id: 'rm_rls_b',
            start_date: '2027-03-01',
            end_date: '2027-03-05',
            reason: 'Travaux B',
            status: 'ACTIVE',
            created_at: now,
            updated_at: now,
          },
        ])
        .onConflict('id')
        .ignore();

      // 5. Composite FK rejection: Tenant A stay referencing Tenant B room must fail at SQL level
      await assert.rejects(
        () =>
          adminDb('hotel_stays').insert({
            id: 'stay_cross_fk_invalid',
            restaurant_id: tenantA,
            room_id: 'rm_rls_b',
            room_type_id: 'rt_rls_a',
            guest_name: 'Cross FK Attempt',
            check_in_date: '2027-04-01',
            check_out_date: '2027-04-02',
            nights_count: 1,
            nightly_rate_xof: 50000,
            discount_xof: 0,
            status: 'RESERVED',
            source: 'DIRECT',
            created_at: now,
            updated_at: now,
          }),
        /foreign key|violates/i,
      );

      // Composite FK rejection on hotel_room_blocks
      await assert.rejects(
        () =>
          adminDb('hotel_room_blocks').insert({
            id: 'blk_cross_fk_invalid',
            restaurant_id: tenantA,
            room_id: 'rm_rls_b',
            start_date: '2027-04-10',
            end_date: '2027-04-12',
            reason: 'Cross FK block',
            status: 'ACTIVE',
            created_at: now,
            updated_at: now,
          }),
        /foreign key|violates/i,
      );

      // 6. Create non-superuser NOBYPASSRLS application role
      await adminDb.raw(`
        DO $$
        BEGIN
          IF NOT EXISTS (SELECT 1 FROM pg_roles WHERE rolname = '${NON_SUPER_ROLE}') THEN
            CREATE ROLE "${NON_SUPER_ROLE}" LOGIN PASSWORD '${NON_SUPER_PASSWORD}' NOSUPERUSER NOBYPASSRLS NOCREATEDB NOCREATEROLE;
          ELSE
            ALTER ROLE "${NON_SUPER_ROLE}" NOSUPERUSER NOBYPASSRLS PASSWORD '${NON_SUPER_PASSWORD}';
          END IF;
        END $$;
      `);
      await adminDb.raw(`GRANT USAGE ON SCHEMA public TO "${NON_SUPER_ROLE}"`);
      await adminDb.raw(
        `GRANT SELECT, INSERT, UPDATE, DELETE ON ALL TABLES IN SCHEMA public TO "${NON_SUPER_ROLE}"`,
      );

      const appUrl = new URL(TEST_DATABASE_URL);
      appUrl.username = NON_SUPER_ROLE;
      appUrl.password = NON_SUPER_PASSWORD;

      appDb = knex({
        client: 'pg',
        connection: appUrl.toString(),
        pool: { min: 1, max: 4 },
      });

      // 7. Fail-closed: with no tenant context set, tenant A & B rows are invisible
      await appDb.transaction(async (trx) => {
        const stays = await trx('hotel_stays').select('id');
        assert.equal(stays.length, 0, 'Fail-closed: aucun séjour ne doit être visible sans tenant');
        const blocks = await trx('hotel_room_blocks').select('id');
        assert.equal(blocks.length, 0, 'Fail-closed: aucun blocage visible sans tenant');
        const tokens = await trx('auth_tokens').select('*');
        assert.equal(tokens.length, 0, 'auth_tokens ne doit jamais être exposé hors super-admin/bypass');
      });

      // 8. Tenant A sees ONLY Tenant A rows and cannot UPDATE/DELETE Tenant B or INSERT as Tenant B
      await appDb.transaction(async (trx) => {
        await trx.raw("SELECT set_config('app.current_tenant_id', ?, true)", [tenantA]);
        await trx.raw("SELECT set_config('app.is_super_admin', 'false', true)");
        await trx.raw("SELECT set_config('app.bypass_rls', 'false', true)");

        const stays = await trx('hotel_stays').select('id', 'restaurant_id');
        assert.deepEqual(
          stays.map((s) => s.id),
          ['stay_rls_a'],
        );

        const blocks = await trx('hotel_room_blocks').select('id');
        assert.deepEqual(
          blocks.map((b) => b.id),
          ['blk_rls_a'],
        );

        const updatedB = await trx('hotel_stays')
          .where({ id: 'stay_rls_b' })
          .update({ guest_name: 'Hacked By A' });
        assert.equal(updatedB, 0, 'Tenant A ne peut pas modifier un séjour de Tenant B');

        const deletedB = await trx('hotel_room_blocks').where({ id: 'blk_rls_b' }).delete();
        assert.equal(deletedB, 0, 'Tenant A ne peut pas supprimer un blocage de Tenant B');

        await assert.rejects(
          () =>
            trx('hotel_room_blocks').insert({
              id: 'blk_spoof_b',
              restaurant_id: tenantB,
              room_id: 'rm_rls_b',
              start_date: '2027-05-01',
              end_date: '2027-05-02',
              reason: 'Spoof B',
              status: 'ACTIVE',
              created_at: now,
              updated_at: now,
            }),
          /row-level security/i,
        );

        // auth_tokens remains completely inaccessible to regular tenant
        const tenantTokens = await trx('auth_tokens').select('*');
        assert.equal(tenantTokens.length, 0);
      });

      // 9. Public directory view exposes ACTIVE tenants without suspended tenants or secret columns
      const publicRows = await adminDb('public.public_restaurants_directory').select('*');
      const publicIds = publicRows.map((r) => String(r.id));
      assert.ok(publicIds.includes(tenantA));
      assert.ok(publicIds.includes(tenantB));
      assert.equal(publicIds.includes(tenantSuspended), false);
      if (publicRows.length > 0) {
        const keys = Object.keys(publicRows[0]);
        assert.equal(keys.includes('whatsapp_access_token'), false);
        assert.equal(keys.includes('webhook_secret'), false);
        assert.equal(keys.includes('email'), false);
      }

      // 10. Cleanup test records
      await adminDb('hotel_room_blocks').whereIn('restaurant_id', [tenantA, tenantB]).delete();
      await adminDb('hotel_stays').whereIn('restaurant_id', [tenantA, tenantB]).delete();
      await adminDb('hotel_rooms').whereIn('restaurant_id', [tenantA, tenantB]).delete();
      await adminDb('hotel_room_types').whereIn('restaurant_id', [tenantA, tenantB]).delete();
      await adminDb('restaurants').whereIn('id', [tenantA, tenantB, tenantSuspended]).delete();
    } finally {
      if (appDb) await appDb.destroy();
      await adminDb.destroy();
    }
  },
);
