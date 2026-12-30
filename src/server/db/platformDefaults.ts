import type { Knex } from 'knex';
import { applyPgRlsSettings, runWithBypassRls, withTransaction } from '../knex.ts';
import { isProductionLikeRuntime } from '../runtime.ts';
import {
  deriveFeatureLabelsFromFlags,
  getDefaultPlanFeatureFlags,
} from '../../shared/planFeatures.ts';

/**
 * Initialise de façon idempotente les données de référence plateforme indispensables
 * au démarrage en production (offres SaaS par défaut et paramètres globaux neutres),
 * sans jamais créer de restaurants ou de comptes de démonstration.
 * Les modifications effectuées ensuite par le Super-Admin ne sont jamais écrasées.
 */
export async function ensurePlatformDefaults(kx: Knex): Promise<void> {
  const isProd = isProductionLikeRuntime();
  const now = new Date().toISOString();

  await runWithBypassRls(() =>
    withTransaction(async (trx) => {
      await applyPgRlsSettings(trx, {
        tenantId: null,
        globalRole: null,
        bypassRls: true,
      });
      const hasSettings = await trx.schema.hasTable('platform_settings');
      if (hasSettings) {
        await trx('platform_settings')
          .insert([
            { key: 'contact_email', value: 'contact@restomax.ci', updated_at: now },
            { key: 'commercial_region', value: 'Abidjan, Côte d’Ivoire · Zone UEMOA', updated_at: now },
            { key: 'default_trial_days', value: '14', updated_at: now },
            { key: 'platform_currency', value: 'XOF', updated_at: now },
          ])
          .onConflict('key')
          .ignore();
      }

      const hasPlans = await trx.schema.hasTable('plans');
      if (hasPlans) {
        const hasFeatureFlagsCol = await trx.schema.hasColumn('plans', 'feature_flags_json');
        const essentielFlags = getDefaultPlanFeatureFlags('ESSENTIEL');
        const proFlags = getDefaultPlanFeatureFlags('PROFESSIONNEL');
        const premiumFlags = getDefaultPlanFeatureFlags('PREMIUM');
        const plans = [
          {
            id: 'plan_essentiel',
            code: 'ESSENTIEL',
            name: 'Essentiel',
            tagline: 'Pour les maquis, cafés et petits restaurants en lancement',
            price_monthly_xof: 25000,
            price_yearly_xof: 250000,
            trial_days: 14,
            max_tables: 15,
            max_staff: 6,
            max_menu_items: 80,
            max_establishments: 1,
            max_rooms: 10,
            max_users: 6,
            max_storage_mb: 500,
            grace_period_days: 5,
            premium_features_json: JSON.stringify([]),
            is_demo_pricing: isProd ? 0 : 1,
            is_featured: 0,
            features_json: JSON.stringify(deriveFeatureLabelsFromFlags(essentielFlags)),
            ...(hasFeatureFlagsCol ? { feature_flags_json: JSON.stringify(essentielFlags) } : {}),
            active: 1,
            created_at: now,
          },
          {
            id: 'plan_pro',
            code: 'PROFESSIONNEL',
            name: 'Professionnel',
            tagline: 'Pour les restaurants structurés, lounges et brasseries',
            price_monthly_xof: 55000,
            price_yearly_xof: 550000,
            trial_days: 14,
            max_tables: 60,
            max_staff: 25,
            max_menu_items: 350,
            max_establishments: 3,
            max_rooms: 40,
            max_users: 25,
            max_storage_mb: 2048,
            grace_period_days: 5,
            premium_features_json: JSON.stringify(['analytics_pro', 'api_webhooks']),
            is_demo_pricing: isProd ? 0 : 1,
            is_featured: 1,
            features_json: JSON.stringify(deriveFeatureLabelsFromFlags(proFlags)),
            ...(hasFeatureFlagsCol ? { feature_flags_json: JSON.stringify(proFlags) } : {}),
            active: 1,
            created_at: now,
          },
          {
            id: 'plan_premium',
            code: 'PREMIUM',
            name: 'Premium',
            tagline: 'Pour les groupes multi-sites et établissements à fort volume',
            price_monthly_xof: 110000,
            price_yearly_xof: 1100000,
            trial_days: 14,
            max_tables: 250,
            max_staff: 100,
            max_menu_items: 1500,
            max_establishments: 15,
            max_rooms: 250,
            max_users: 100,
            max_storage_mb: 10240,
            grace_period_days: 7,
            premium_features_json: JSON.stringify(['analytics_pro', 'api_webhooks', 'multi_site', 'priority_support']),
            is_demo_pricing: isProd ? 0 : 1,
            is_featured: 0,
            features_json: JSON.stringify(deriveFeatureLabelsFromFlags(premiumFlags)),
            ...(hasFeatureFlagsCol ? { feature_flags_json: JSON.stringify(premiumFlags) } : {}),
            active: 1,
            created_at: now,
          },
        ];
        await trx('plans').insert(plans).onConflict('id').ignore();
      }
    }, kx),
  );
}
