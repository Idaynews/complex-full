import type { Knex } from 'knex';
import {
  deriveFeatureLabelsFromFlags,
  getDefaultPlanFeatureFlags,
} from '../../shared/planFeatures.ts';

export async function up(knex: Knex): Promise<void> {
  const hasPlans = await knex.schema.hasTable('plans');
  if (!hasPlans) return;

  const hasColumn = await knex.schema.hasColumn('plans', 'feature_flags_json');
  if (!hasColumn) {
    await knex.schema.alterTable('plans', (table) => {
      table.text('feature_flags_json').notNullable().defaultTo('{}');
    });
  }

  const plans = (await knex('plans').select(
    'id',
    'code',
    'feature_flags_json',
  )) as Array<{ id: string; code: string; feature_flags_json: string | null }>;

  for (const plan of plans) {
    const raw = String(plan.feature_flags_json || '').trim();
    const isEmpty = !raw || raw === '{}' || raw === 'null';
    if (!isEmpty) continue;

    const flags = getDefaultPlanFeatureFlags(plan.code);
    await knex('plans')
      .where('id', plan.id)
      .update({
        feature_flags_json: JSON.stringify(flags),
        features_json: JSON.stringify(deriveFeatureLabelsFromFlags(flags)),
      });
  }
}

export async function down(knex: Knex): Promise<void> {
  const hasPlans = await knex.schema.hasTable('plans');
  if (!hasPlans) return;

  const hasColumn = await knex.schema.hasColumn('plans', 'feature_flags_json');
  if (hasColumn) {
    await knex.schema.alterTable('plans', (table) => {
      table.dropColumn('feature_flags_json');
    });
  }
}
