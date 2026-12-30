import type { Knex } from 'knex';
import { getDbClientType } from '../db.ts';

/**
 * Migration 0014 — Hotel CRM Pro (360° guest profile, protected documents,
 * complaints, corporate contracts & negotiated rates, credit limits, loyalty,
 * campaigns, automation rules, consent/retention & sensitive access audit logs).
 *
 * Dual-engine (PostgreSQL + SQLite), reversible (`up` / `down`).
 * Enables & forces PostgreSQL RLS + composite foreign keys on every new tenant table.
 */

const NEW_RLS_TABLES = [
  'hotel_guest_documents',
  'hotel_guest_complaints',
  'hotel_loyalty_transactions',
  'hotel_company_contracts',
  'hotel_crm_campaigns',
  'hotel_crm_automation_rules',
  'hotel_guest_access_logs',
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

  // 1. Extend hotel_guests with 360° CRM, privacy, consent, retention, VIP & blacklist metadata
  await addColIfMissing(knex, 'hotel_guests', 'company_id', (t) => {
    t.string('company_id', 120).nullable().index();
  });
  await addColIfMissing(knex, 'hotel_guests', 'date_of_birth', (t) => {
    t.string('date_of_birth', 10).nullable();
  });
  await addColIfMissing(knex, 'hotel_guests', 'address', (t) => {
    t.string('address', 240).notNullable().defaultTo('');
  });
  await addColIfMissing(knex, 'hotel_guests', 'city', (t) => {
    t.string('city', 100).notNullable().defaultTo('');
  });
  await addColIfMissing(knex, 'hotel_guests', 'country', (t) => {
    t.string('country', 80).notNullable().defaultTo('');
  });
  await addColIfMissing(knex, 'hotel_guests', 'vip_tier', (t) => {
    t.string('vip_tier', 20).notNullable().defaultTo('NONE'); // NONE | SILVER | GOLD | PLATINUM
  });
  await addColIfMissing(knex, 'hotel_guests', 'vip_notes', (t) => {
    t.text('vip_notes').notNullable().defaultTo('');
  });
  await addColIfMissing(knex, 'hotel_guests', 'blacklist_reason', (t) => {
    t.text('blacklist_reason').notNullable().defaultTo('');
  });
  await addColIfMissing(knex, 'hotel_guests', 'blacklisted_at', (t) => {
    t.string('blacklisted_at', 40).nullable();
  });
  await addColIfMissing(knex, 'hotel_guests', 'blacklisted_by_user_id', (t) => {
    t.string('blacklisted_by_user_id', 120).nullable();
  });
  await addColIfMissing(knex, 'hotel_guests', 'id_number_encrypted', (t) => {
    t.text('id_number_encrypted').notNullable().defaultTo('');
  });
  await addColIfMissing(knex, 'hotel_guests', 'id_number_masked', (t) => {
    t.string('id_number_masked', 80).notNullable().defaultTo('');
  });
  await addColIfMissing(knex, 'hotel_guests', 'id_expiry_date', (t) => {
    t.string('id_expiry_date', 10).nullable();
  });
  await addColIfMissing(knex, 'hotel_guests', 'preferences_json', (t) => {
    t.text('preferences_json').notNullable().defaultTo('{}');
  });
  await addColIfMissing(knex, 'hotel_guests', 'loyalty_tier', (t) => {
    t.string('loyalty_tier', 20).notNullable().defaultTo('BRONZE'); // BRONZE | SILVER | GOLD | PLATINUM
  });
  await addColIfMissing(knex, 'hotel_guests', 'loyalty_points', (t) => {
    t.integer('loyalty_points').notNullable().defaultTo(0);
  });
  await addColIfMissing(knex, 'hotel_guests', 'consent_marketing', (t) => {
    t.integer('consent_marketing').notNullable().defaultTo(0);
  });
  await addColIfMissing(knex, 'hotel_guests', 'consent_data_processing', (t) => {
    t.integer('consent_data_processing').notNullable().defaultTo(1);
  });
  await addColIfMissing(knex, 'hotel_guests', 'consent_updated_at', (t) => {
    t.string('consent_updated_at', 40).nullable();
  });
  await addColIfMissing(knex, 'hotel_guests', 'retention_until', (t) => {
    t.string('retention_until', 10).nullable();
  });
  await addColIfMissing(knex, 'hotel_guests', 'anonymized_at', (t) => {
    t.string('anonymized_at', 40).nullable();
  });
  await addColIfMissing(knex, 'hotel_guests', 'tags_json', (t) => {
    t.text('tags_json').notNullable().defaultTo('[]');
  });

  // Backfill masked ID numbers for existing rows without exposing plaintext in bulk lists
  if (await knex.schema.hasTable('hotel_guests')) {
    const existingGuests = (await knex('hotel_guests').select(
      'id',
      'id_number',
      'id_number_masked',
      'vip_status',
      'vip_tier',
    )) as Array<Record<string, unknown>>;
    for (const g of existingGuests) {
      const raw = String(g.id_number || '').trim();
      const masked = String(g.id_number_masked || '').trim();
      const patch: Record<string, unknown> = {};
      if (raw && !masked) {
        patch.id_number_masked =
          raw.length <= 4 ? '••••' : `${'•'.repeat(Math.min(8, raw.length - 4))}${raw.slice(-4)}`;
      }
      if ((g.vip_status === 1 || g.vip_status === true) && String(g.vip_tier || 'NONE') === 'NONE') {
        patch.vip_tier = 'GOLD';
      }
      if (Object.keys(patch).length > 0) {
        await knex('hotel_guests').where({ id: String(g.id) }).update(patch);
      }
    }
  }

  // 2. Extend hotel_companies with corporate contracts, negotiated rates & credit block flag
  await addColIfMissing(knex, 'hotel_companies', 'contract_status', (t) => {
    t.string('contract_status', 20).notNullable().defaultTo('ACTIVE');
  });
  await addColIfMissing(knex, 'hotel_companies', 'contract_reference', (t) => {
    t.string('contract_reference', 80).notNullable().defaultTo('');
  });
  await addColIfMissing(knex, 'hotel_companies', 'contract_start_date', (t) => {
    t.string('contract_start_date', 10).nullable();
  });
  await addColIfMissing(knex, 'hotel_companies', 'contract_end_date', (t) => {
    t.string('contract_end_date', 10).nullable();
  });
  await addColIfMissing(knex, 'hotel_companies', 'payment_terms_days', (t) => {
    t.integer('payment_terms_days').notNullable().defaultTo(30);
  });
  await addColIfMissing(knex, 'hotel_companies', 'credit_block_enabled', (t) => {
    t.integer('credit_block_enabled').notNullable().defaultTo(1);
  });
  await addColIfMissing(knex, 'hotel_companies', 'negotiated_rates_json', (t) => {
    t.text('negotiated_rates_json').notNullable().defaultTo('[]');
  });

  // 3. Extend hotel_stays with blacklist override traceability
  await addColIfMissing(knex, 'hotel_stays', 'blacklist_override_by_user_id', (t) => {
    t.string('blacklist_override_by_user_id', 120).nullable();
  });
  await addColIfMissing(knex, 'hotel_stays', 'blacklist_override_reason', (t) => {
    t.text('blacklist_override_reason').notNullable().defaultTo('');
  });
  await addColIfMissing(knex, 'hotel_stays', 'blacklist_override_at', (t) => {
    t.string('blacklist_override_at', 40).nullable();
  });

  // 4. Extend hotel_messages with CRM guest, company & campaign references
  await addColIfMissing(knex, 'hotel_messages', 'guest_id', (t) => {
    t.string('guest_id', 120).nullable().index();
  });
  await addColIfMissing(knex, 'hotel_messages', 'company_id', (t) => {
    t.string('company_id', 120).nullable().index();
  });
  await addColIfMissing(knex, 'hotel_messages', 'campaign_id', (t) => {
    t.string('campaign_id', 120).nullable().index();
  });

  // 5. Protected identity documents table
  if (!(await knex.schema.hasTable('hotel_guest_documents'))) {
    await knex.schema.createTable('hotel_guest_documents', (table) => {
      table.string('id', 120).primary();
      table.string('restaurant_id', 120).notNullable().index();
      table.string('guest_id', 120).notNullable().index();
      table.string('doc_type', 30).notNullable().defaultTo('CNI');
      table.text('doc_number_encrypted').notNullable().defaultTo('');
      table.string('doc_number_masked', 80).notNullable().defaultTo('');
      table.string('issuing_country', 80).notNullable().defaultTo('');
      table.string('issued_date', 10).nullable();
      table.string('expiry_date', 10).nullable();
      table.string('file_name', 200).notNullable().defaultTo('');
      table.string('mime_type', 80).notNullable().defaultTo('');
      table.text('file_data_encrypted').notNullable().defaultTo('');
      table.integer('verified').notNullable().defaultTo(0);
      table.text('notes').notNullable().defaultTo('');
      table.string('uploaded_by_user_id', 120).nullable();
      table.string('created_at', 40).notNullable();
      table.string('updated_at', 40).notNullable();
      table.foreign('restaurant_id').references('restaurants.id').onDelete('CASCADE');
      table.foreign('guest_id').references('hotel_guests.id').onDelete('CASCADE');
      table.index(['restaurant_id', 'guest_id'], 'idx_hotel_guest_docs_rest_guest');
    });
  }

  // 6. Guest complaints / incidents table
  if (!(await knex.schema.hasTable('hotel_guest_complaints'))) {
    await knex.schema.createTable('hotel_guest_complaints', (table) => {
      table.string('id', 120).primary();
      table.string('restaurant_id', 120).notNullable().index();
      table.string('guest_id', 120).notNullable().index();
      table.string('stay_id', 120).nullable().index();
      table.string('room_id', 120).nullable();
      table.string('category', 30).notNullable().defaultTo('OTHER');
      table.string('severity', 20).notNullable().defaultTo('MEDIUM');
      table.string('status', 20).notNullable().defaultTo('OPEN');
      table.string('subject', 200).notNullable();
      table.text('description').notNullable().defaultTo('');
      table.text('resolution_notes').notNullable().defaultTo('');
      table.integer('compensation_xof').notNullable().defaultTo(0);
      table.string('assigned_to', 160).notNullable().defaultTo('');
      table.string('reported_at', 40).notNullable();
      table.string('resolved_at', 40).nullable();
      table.string('created_by_user_id', 120).nullable();
      table.string('created_at', 40).notNullable();
      table.string('updated_at', 40).notNullable();
      table.foreign('restaurant_id').references('restaurants.id').onDelete('CASCADE');
      table.foreign('guest_id').references('hotel_guests.id').onDelete('CASCADE');
      table.foreign('stay_id').references('hotel_stays.id').onDelete('SET NULL');
      table.index(['restaurant_id', 'status'], 'idx_hotel_complaints_rest_status');
      table.index(['restaurant_id', 'guest_id'], 'idx_hotel_complaints_rest_guest');
    });
  }

  // 7. Loyalty transactions ledger
  if (!(await knex.schema.hasTable('hotel_loyalty_transactions'))) {
    await knex.schema.createTable('hotel_loyalty_transactions', (table) => {
      table.string('id', 120).primary();
      table.string('restaurant_id', 120).notNullable().index();
      table.string('guest_id', 120).notNullable().index();
      table.string('stay_id', 120).nullable().index();
      table.string('tx_type', 20).notNullable(); // EARN | REDEEM | BONUS | ADJUST | EXPIRE
      table.integer('points_delta').notNullable();
      table.integer('balance_after').notNullable().defaultTo(0);
      table.string('reason', 240).notNullable().defaultTo('');
      table.string('created_by_user_id', 120).nullable();
      table.string('created_at', 40).notNullable();
      table.foreign('restaurant_id').references('restaurants.id').onDelete('CASCADE');
      table.foreign('guest_id').references('hotel_guests.id').onDelete('CASCADE');
      table.foreign('stay_id').references('hotel_stays.id').onDelete('SET NULL');
      table.index(['restaurant_id', 'guest_id', 'created_at'], 'idx_hotel_loyalty_rest_guest');
    });
  }

  // 8. Corporate contracts & negotiated rates
  if (!(await knex.schema.hasTable('hotel_company_contracts'))) {
    await knex.schema.createTable('hotel_company_contracts', (table) => {
      table.string('id', 120).primary();
      table.string('restaurant_id', 120).notNullable().index();
      table.string('company_id', 120).notNullable().index();
      table.string('reference', 80).notNullable();
      table.string('title', 200).notNullable();
      table.string('start_date', 10).notNullable();
      table.string('end_date', 10).notNullable();
      table.float('discount_percent').notNullable().defaultTo(0);
      table.integer('credit_limit_xof').notNullable().defaultTo(0);
      table.integer('payment_terms_days').notNullable().defaultTo(30);
      table.string('status', 20).notNullable().defaultTo('ACTIVE'); // DRAFT | ACTIVE | EXPIRED | SUSPENDED
      table.text('negotiated_rates_json').notNullable().defaultTo('[]');
      table.text('notes').notNullable().defaultTo('');
      table.string('created_by_user_id', 120).nullable();
      table.string('created_at', 40).notNullable();
      table.string('updated_at', 40).notNullable();
      table.foreign('restaurant_id').references('restaurants.id').onDelete('CASCADE');
      table.foreign('company_id').references('hotel_companies.id').onDelete('CASCADE');
      table.index(['restaurant_id', 'company_id', 'status'], 'idx_hotel_contracts_rest_comp');
    });
  }

  // 9. CRM communication campaigns
  if (!(await knex.schema.hasTable('hotel_crm_campaigns'))) {
    await knex.schema.createTable('hotel_crm_campaigns', (table) => {
      table.string('id', 120).primary();
      table.string('restaurant_id', 120).notNullable().index();
      table.string('name', 180).notNullable();
      table.string('channel', 20).notNullable().defaultTo('WHATSAPP');
      table.string('target_segment', 40).notNullable().defaultTo('CONSENTED_ONLY');
      table.string('subject', 200).notNullable().defaultTo('');
      table.text('body').notNullable();
      table.string('status', 20).notNullable().defaultTo('DRAFT'); // DRAFT | SCHEDULED | SENT
      table.string('scheduled_at', 40).nullable();
      table.string('sent_at', 40).nullable();
      table.integer('recipients_count').notNullable().defaultTo(0);
      table.integer('skipped_no_consent_count').notNullable().defaultTo(0);
      table.string('created_by_user_id', 120).nullable();
      table.string('created_at', 40).notNullable();
      table.string('updated_at', 40).notNullable();
      table.foreign('restaurant_id').references('restaurants.id').onDelete('CASCADE');
      table.index(['restaurant_id', 'status'], 'idx_hotel_campaigns_rest_status');
    });
  }

  // 10. Automatic notification rules
  if (!(await knex.schema.hasTable('hotel_crm_automation_rules'))) {
    await knex.schema.createTable('hotel_crm_automation_rules', (table) => {
      table.string('id', 120).primary();
      table.string('restaurant_id', 120).notNullable().index();
      table.string('event_type', 40).notNullable();
      table.string('channel', 20).notNullable().defaultTo('WHATSAPP');
      table.integer('enabled').notNullable().defaultTo(1);
      table.integer('offset_hours').notNullable().defaultTo(0);
      table.string('subject_template', 200).notNullable().defaultTo('');
      table.text('body_template').notNullable();
      table.integer('require_marketing_consent').notNullable().defaultTo(0);
      table.string('created_at', 40).notNullable();
      table.string('updated_at', 40).notNullable();
      table.foreign('restaurant_id').references('restaurants.id').onDelete('CASCADE');
      table.unique(['restaurant_id', 'event_type'], { indexName: 'uq_hotel_crm_auto_rest_event' });
    });
  }

  // 11. Sensitive data access audit log (PII-free!)
  if (!(await knex.schema.hasTable('hotel_guest_access_logs'))) {
    await knex.schema.createTable('hotel_guest_access_logs', (table) => {
      table.string('id', 120).primary();
      table.string('restaurant_id', 120).notNullable().index();
      table.string('guest_id', 120).nullable().index();
      table.string('actor_user_id', 120).notNullable();
      table.string('actor_email', 160).notNullable().defaultTo('');
      table.string('actor_role', 40).notNullable().defaultTo('');
      table.string('access_type', 40).notNullable(); // VIEW_ID_NUMBER | VIEW_DOCUMENT | DOWNLOAD_DOCUMENT | EXPORT_POLICE | UPDATE_BLACKLIST | OVERRIDE_BLACKLIST | OVERRIDE_CREDIT_LIMIT | ANONYMIZE_GUEST
      table.string('resource_type', 40).notNullable();
      table.string('resource_id', 120).notNullable();
      table.string('reason', 240).notNullable().defaultTo('');
      table.string('created_at', 40).notNullable();
      table.foreign('restaurant_id').references('restaurants.id').onDelete('CASCADE');
      table.foreign('guest_id').references('hotel_guests.id').onDelete('SET NULL');
      table.index(['restaurant_id', 'created_at'], 'idx_hotel_guest_access_rest_time');
      table.index(['restaurant_id', 'guest_id'], 'idx_hotel_guest_access_rest_guest');
    });
  }

  // 12. PostgreSQL RLS & composite foreign keys
  if (isPg) {
    if (await knex.schema.hasTable('hotel_guests')) {
      await addPgCompositeFkIfMissing(knex, 'hotel_guest_documents', 'fk_hotel_gdocs_rest_guest', 'guest_id', 'hotel_guests', 'CASCADE');
      await addPgCompositeFkIfMissing(knex, 'hotel_guest_complaints', 'fk_hotel_gcomp_rest_guest', 'guest_id', 'hotel_guests', 'CASCADE');
      await addPgCompositeFkIfMissing(knex, 'hotel_loyalty_transactions', 'fk_hotel_loy_rest_guest', 'guest_id', 'hotel_guests', 'CASCADE');
      await addPgCompositeFkIfMissing(knex, 'hotel_guest_access_logs', 'fk_hotel_gacc_rest_guest', 'guest_id', 'hotel_guests', 'SET NULL');
    }
    if (await knex.schema.hasTable('hotel_companies')) {
      await addPgCompositeFkIfMissing(knex, 'hotel_guests', 'fk_hotel_guests_rest_company', 'company_id', 'hotel_companies', 'SET NULL');
      await addPgCompositeFkIfMissing(knex, 'hotel_company_contracts', 'fk_hotel_ccon_rest_company', 'company_id', 'hotel_companies', 'CASCADE');
    }
    if (await knex.schema.hasTable('hotel_stays')) {
      await addPgCompositeFkIfMissing(knex, 'hotel_guest_complaints', 'fk_hotel_gcomp_rest_stay', 'stay_id', 'hotel_stays', 'SET NULL');
      await addPgCompositeFkIfMissing(knex, 'hotel_loyalty_transactions', 'fk_hotel_loy_rest_stay', 'stay_id', 'hotel_stays', 'SET NULL');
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

  for (const col of ['campaign_id', 'company_id', 'guest_id']) {
    await dropColIfPresent('hotel_messages', col);
  }
  for (const col of ['blacklist_override_at', 'blacklist_override_reason', 'blacklist_override_by_user_id']) {
    await dropColIfPresent('hotel_stays', col);
  }
  for (const col of [
    'negotiated_rates_json',
    'credit_block_enabled',
    'payment_terms_days',
    'contract_end_date',
    'contract_start_date',
    'contract_reference',
    'contract_status',
  ]) {
    await dropColIfPresent('hotel_companies', col);
  }
  for (const col of [
    'tags_json',
    'anonymized_at',
    'retention_until',
    'consent_updated_at',
    'consent_data_processing',
    'consent_marketing',
    'loyalty_points',
    'loyalty_tier',
    'preferences_json',
    'id_expiry_date',
    'id_number_masked',
    'id_number_encrypted',
    'blacklisted_by_user_id',
    'blacklisted_at',
    'blacklist_reason',
    'vip_notes',
    'vip_tier',
    'country',
    'city',
    'address',
    'date_of_birth',
    'company_id',
  ]) {
    await dropColIfPresent('hotel_guests', col);
  }
}
