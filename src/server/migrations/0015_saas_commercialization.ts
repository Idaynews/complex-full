import type { Knex } from 'knex';
import { getDbClientType } from '../knex.ts';

async function enableTenantRlsIfPg(knex: Knex, tableName: string, column = 'restaurant_id') {
  if (getDbClientType() !== 'pg') return;
  await knex.raw(`ALTER TABLE "${tableName}" ENABLE ROW LEVEL SECURITY`);
  await knex.raw(`ALTER TABLE "${tableName}" FORCE ROW LEVEL SECURITY`);
  await knex.raw(`DROP POLICY IF EXISTS "${tableName}_tenant_policy" ON "${tableName}"`);
  await knex.raw(`
    CREATE POLICY "${tableName}_tenant_policy" ON "${tableName}"
    USING (
      COALESCE(current_setting('app.bypass_rls', true), '') = 'on'
      OR COALESCE(current_setting('app.role', true), '') = 'SUPER_ADMIN'
      OR "${column}" IS NULL
      OR "${column}"::text = COALESCE(current_setting('app.tenant_id', true), '')
    )
    WITH CHECK (
      COALESCE(current_setting('app.bypass_rls', true), '') = 'on'
      OR COALESCE(current_setting('app.role', true), '') = 'SUPER_ADMIN'
      OR "${column}" IS NULL
      OR "${column}"::text = COALESCE(current_setting('app.tenant_id', true), '')
    )
  `);
}

function slugifyOrg(name: string, fallback: string): string {
  const cleaned = name
    .toLowerCase()
    .normalize('NFD')
    .replace(/[\u0300-\u036f]/g, '')
    .replace(/[^a-z0-9]+/g, '-')
    .replace(/(^-|-$)/g, '');
  return cleaned || fallback;
}

export async function up(knex: Knex): Promise<void> {
  // 1. Organizations table (supports multi-establishment hotel/restaurant groups under one subscription)
  if (!(await knex.schema.hasTable('organizations'))) {
    await knex.schema.createTable('organizations', (t) => {
      t.string('id', 80).primary();
      t.string('name', 160).notNullable();
      t.string('slug', 160).notNullable();
      t.string('owner_user_id', 80).nullable();
      t.string('billing_email', 160).nullable();
      t.string('billing_phone', 60).nullable();
      t.string('tax_id', 80).nullable();
      t.text('billing_address').nullable();
      t.string('country', 80).notNullable().defaultTo("Côte d'Ivoire");
      t.string('currency', 10).notNullable().defaultTo('XOF');
      t.string('status', 30).notNullable().defaultTo('ACTIVE');
      t.string('created_at', 40).notNullable();
      t.string('updated_at', 40).notNullable();
      t.index(['owner_user_id'], 'idx_orgs_owner_user');
      t.index(['slug'], 'idx_orgs_slug');
    });
  }

  // 2. Subscription lifecycle events (immutable business event trail)
  if (!(await knex.schema.hasTable('saas_subscription_events'))) {
    await knex.schema.createTable('saas_subscription_events', (t) => {
      t.string('id', 80).primary();
      t.string('subscription_id', 80).nullable();
      t.string('organization_id', 80).nullable();
      t.string('restaurant_id', 80).nullable();
      t.string('event_type', 60).notNullable();
      t.string('from_status', 30).nullable();
      t.string('to_status', 30).nullable();
      t.string('actor_user_id', 80).nullable();
      t.string('actor_role', 40).nullable();
      t.text('reason').nullable();
      t.text('metadata_json').notNullable().defaultTo('{}');
      t.string('created_at', 40).notNullable();
      t.index(['subscription_id', 'created_at'], 'idx_saas_sub_ev_sub');
      t.index(['organization_id', 'created_at'], 'idx_saas_sub_ev_org');
      t.index(['restaurant_id', 'created_at'], 'idx_saas_sub_ev_rest');
    });
    await enableTenantRlsIfPg(knex, 'saas_subscription_events');
  }

  // 3. Payment transactions (server-side verified, idempotent, reconcilable)
  if (!(await knex.schema.hasTable('saas_payment_transactions'))) {
    await knex.schema.createTable('saas_payment_transactions', (t) => {
      t.string('id', 80).primary();
      t.string('invoice_id', 80).nullable();
      t.string('subscription_id', 80).nullable();
      t.string('organization_id', 80).nullable();
      t.string('restaurant_id', 80).nullable();
      t.string('provider', 40).notNullable();
      t.string('provider_reference', 160).nullable();
      t.string('payment_method', 40).notNullable();
      t.integer('amount_xof').notNullable().defaultTo(0);
      t.string('currency', 10).notNullable().defaultTo('XOF');
      t.string('status', 30).notNullable().defaultTo('PENDING');
      t.text('failure_reason').nullable();
      t.integer('verified_server_side').notNullable().defaultTo(0);
      t.string('reconciled_at', 40).nullable();
      t.string('reconciled_by_user_id', 80).nullable();
      t.string('idempotency_key', 160).notNullable().unique();
      t.text('raw_summary_json').notNullable().defaultTo('{}');
      t.string('created_at', 40).notNullable();
      t.string('updated_at', 40).notNullable();
      t.index(['invoice_id'], 'idx_saas_tx_inv');
      t.index(['organization_id', 'created_at'], 'idx_saas_tx_org');
      t.index(['restaurant_id', 'created_at'], 'idx_saas_tx_rest');
      t.index(['provider_reference'], 'idx_saas_tx_pref');
      t.index(['status'], 'idx_saas_tx_status');
    });
    await enableTenantRlsIfPg(knex, 'saas_payment_transactions');
  }

  // 4. Expiry / billing notifications (deduplicated per milestone)
  if (!(await knex.schema.hasTable('saas_notifications'))) {
    await knex.schema.createTable('saas_notifications', (t) => {
      t.string('id', 80).primary();
      t.string('organization_id', 80).nullable();
      t.string('restaurant_id', 80).nullable();
      t.string('subscription_id', 80).nullable();
      t.string('type', 50).notNullable();
      t.string('channel', 30).notNullable().defaultTo('IN_APP');
      t.string('title', 180).notNullable();
      t.text('message').notNullable();
      t.string('dedupe_key', 180).notNullable().unique();
      t.string('sent_at', 40).notNullable();
      t.string('read_at', 40).nullable();
      t.string('created_at', 40).notNullable();
      t.index(['organization_id', 'created_at'], 'idx_saas_notif_org');
      t.index(['restaurant_id', 'created_at'], 'idx_saas_notif_rest');
    });
    await enableTenantRlsIfPg(knex, 'saas_notifications');
  }

  // 5. Extend restaurants with organization_id
  if (!(await knex.schema.hasColumn('restaurants', 'organization_id'))) {
    await knex.schema.alterTable('restaurants', (t) => {
      t.string('organization_id', 80).nullable();
      t.index(['organization_id'], 'idx_rest_org_id');
    });
  }

  // 6. Extend plans with commercial quotas & grace period
  const planCols: Array<{ name: string; add: (t: Knex.AlterTableBuilder) => void }> = [
    { name: 'max_establishments', add: (t) => t.integer('max_establishments').notNullable().defaultTo(1) },
    { name: 'max_rooms', add: (t) => t.integer('max_rooms').notNullable().defaultTo(20) },
    { name: 'max_users', add: (t) => t.integer('max_users').notNullable().defaultTo(10) },
    { name: 'max_storage_mb', add: (t) => t.integer('max_storage_mb').notNullable().defaultTo(500) },
    { name: 'grace_period_days', add: (t) => t.integer('grace_period_days').notNullable().defaultTo(5) },
    { name: 'premium_features_json', add: (t) => t.text('premium_features_json').notNullable().defaultTo('[]') },
    { name: 'description', add: (t) => t.text('description').nullable() },
  ];
  for (const col of planCols) {
    if (!(await knex.schema.hasColumn('plans', col.name))) {
      await knex.schema.alterTable('plans', col.add);
    }
  }

  // 7. Extend subscriptions with full lifecycle columns
  const subCols: Array<{ name: string; add: (t: Knex.AlterTableBuilder) => void }> = [
    { name: 'organization_id', add: (t) => t.string('organization_id', 80).nullable() },
    { name: 'grace_period_ends_at', add: (t) => t.string('grace_period_ends_at', 40).nullable() },
    { name: 'cancelled_at', add: (t) => t.string('cancelled_at', 40).nullable() },
    { name: 'cancel_reason', add: (t) => t.text('cancel_reason').nullable() },
    { name: 'cancel_at_period_end', add: (t) => t.integer('cancel_at_period_end').notNullable().defaultTo(0) },
    { name: 'suspended_at', add: (t) => t.string('suspended_at', 40).nullable() },
    { name: 'suspension_reason', add: (t) => t.text('suspension_reason').nullable() },
    { name: 'reactivated_at', add: (t) => t.string('reactivated_at', 40).nullable() },
    { name: 'last_payment_status', add: (t) => t.string('last_payment_status', 30).nullable() },
    { name: 'last_payment_failed_at', add: (t) => t.string('last_payment_failed_at', 40).nullable() },
    { name: 'failed_renewal_count', add: (t) => t.integer('failed_renewal_count').notNullable().defaultTo(0) },
  ];
  for (const col of subCols) {
    if (!(await knex.schema.hasColumn('subscriptions', col.name))) {
      await knex.schema.alterTable('subscriptions', col.add);
    }
  }

  // 8. Extend platform_invoices with reconciliation & organization metadata
  const invCols: Array<{ name: string; add: (t: Knex.AlterTableBuilder) => void }> = [
    { name: 'organization_id', add: (t) => t.string('organization_id', 80).nullable() },
    { name: 'provider', add: (t) => t.string('provider', 40).nullable() },
    { name: 'provider_reference', add: (t) => t.string('provider_reference', 160).nullable() },
    { name: 'subtotal_xof', add: (t) => t.integer('subtotal_xof').nullable() },
    { name: 'tax_xof', add: (t) => t.integer('tax_xof').notNullable().defaultTo(0) },
    { name: 'due_at', add: (t) => t.string('due_at', 40).nullable() },
    { name: 'failure_reason', add: (t) => t.text('failure_reason').nullable() },
    { name: 'reconciled_at', add: (t) => t.string('reconciled_at', 40).nullable() },
    { name: 'notes', add: (t) => t.text('notes').nullable() },
    { name: 'line_items_json', add: (t) => t.text('line_items_json').notNullable().defaultTo('[]') },
    { name: 'type', add: (t) => t.string('type', 30).notNullable().defaultTo('SUBSCRIPTION') },
  ];
  for (const col of invCols) {
    if (!(await knex.schema.hasColumn('platform_invoices', col.name))) {
      await knex.schema.alterTable('platform_invoices', col.add);
    }
  }

  // 9. Safe backfill of default quotas on existing plans
  const existingPlans = (await knex('plans').select('id', 'code', 'max_establishments', 'max_rooms', 'max_users', 'max_storage_mb')) as Array<{
    id: string;
    code: string;
    max_establishments: number;
    max_rooms: number;
    max_users: number;
    max_storage_mb: number;
  }>;
  for (const p of existingPlans) {
    const code = String(p.code || '').toUpperCase();
    if (code === 'ESSENTIEL') {
      await knex('plans').where('id', p.id).update({
        max_establishments: 1,
        max_rooms: 10,
        max_users: 5,
        max_storage_mb: 500,
        grace_period_days: 5,
        premium_features_json: JSON.stringify([]),
      });
    } else if (code === 'PROFESSIONNEL') {
      await knex('plans').where('id', p.id).update({
        max_establishments: 3,
        max_rooms: 40,
        max_users: 20,
        max_storage_mb: 2048,
        grace_period_days: 5,
        premium_features_json: JSON.stringify(['analytics_pro', 'api_webhooks']),
      });
    } else if (code === 'PREMIUM') {
      await knex('plans').where('id', p.id).update({
        max_establishments: 15,
        max_rooms: 250,
        max_users: 100,
        max_storage_mb: 10240,
        grace_period_days: 7,
        premium_features_json: JSON.stringify([
          'analytics_pro',
          'api_webhooks',
          'multi_site',
          'priority_support',
          'white_label',
        ]),
      });
    }
  }

  // 10. Safe backfill of organizations for existing restaurants so NO existing SaaS account breaks
  const nowIso = new Date().toISOString();
  const restaurants = (await knex('restaurants').select(
    'id',
    'name',
    'slug',
    'email',
    'phone',
    'address',
    'country',
    'currency',
    'status',
    'organization_id',
    'created_at',
  )) as Array<Record<string, unknown>>;

  for (const r of restaurants) {
    if (r.organization_id) continue;
    const rid = String(r.id);
    const orgId = `org_${rid}`;
    const ownerMember = (await knex('restaurant_members')
      .select('user_id')
      .where({ restaurant_id: rid, role: 'OWNER' })
      .orderBy('created_at', 'asc')
      .first()) as { user_id: string } | undefined;

    const existingOrg = await knex('organizations').where('id', orgId).first();
    if (!existingOrg) {
      await knex('organizations').insert({
        id: orgId,
        name: String(r.name || 'Organisation'),
        slug: slugifyOrg(String(r.slug || r.name || rid), `org-${rid}`),
        owner_user_id: ownerMember?.user_id || null,
        billing_email: r.email ? String(r.email) : null,
        billing_phone: r.phone ? String(r.phone) : null,
        billing_address: r.address ? String(r.address) : null,
        country: String(r.country || "Côte d'Ivoire"),
        currency: String(r.currency || 'XOF'),
        status: String(r.status || 'ACTIVE') === 'DELETED' ? 'DELETED' : 'ACTIVE',
        created_at: String(r.created_at || nowIso),
        updated_at: nowIso,
      });
    }

    await knex('restaurants').where('id', rid).update({ organization_id: orgId });
    await knex('subscriptions')
      .where('restaurant_id', rid)
      .whereNull('organization_id')
      .update({ organization_id: orgId });
    await knex('platform_invoices')
      .where('restaurant_id', rid)
      .whereNull('organization_id')
      .update({ organization_id: orgId });
  }
}

export async function down(knex: Knex): Promise<void> {
  const dropCols = async (table: string, cols: string[]) => {
    for (const c of cols) {
      if (await knex.schema.hasColumn(table, c)) {
        await knex.schema.alterTable(table, (t) => {
          t.dropColumn(c);
        });
      }
    }
  };

  await dropCols('platform_invoices', [
    'organization_id',
    'provider',
    'provider_reference',
    'subtotal_xof',
    'tax_xof',
    'due_at',
    'failure_reason',
    'reconciled_at',
    'notes',
    'line_items_json',
    'type',
  ]);
  await dropCols('subscriptions', [
    'organization_id',
    'grace_period_ends_at',
    'cancelled_at',
    'cancel_reason',
    'cancel_at_period_end',
    'suspended_at',
    'suspension_reason',
    'reactivated_at',
    'last_payment_status',
    'last_payment_failed_at',
    'failed_renewal_count',
  ]);
  await dropCols('plans', [
    'max_establishments',
    'max_rooms',
    'max_users',
    'max_storage_mb',
    'grace_period_days',
    'premium_features_json',
    'description',
  ]);
  await dropCols('restaurants', ['organization_id']);

  await knex.schema.dropTableIfExists('saas_notifications');
  await knex.schema.dropTableIfExists('saas_payment_transactions');
  await knex.schema.dropTableIfExists('saas_subscription_events');
  await knex.schema.dropTableIfExists('organizations');
}
