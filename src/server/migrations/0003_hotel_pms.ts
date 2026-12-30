import type { Knex } from 'knex';
import {
  deriveFeatureLabelsFromFlags,
  getDefaultPlanFeatureFlags,
  normalizePlanFeatureFlags,
} from '../../shared/planFeatures.ts';

export async function up(knex: Knex): Promise<void> {
  // 1. Types de chambres (catégories tarifaires)
  if (!(await knex.schema.hasTable('hotel_room_types'))) {
    await knex.schema.createTable('hotel_room_types', (table) => {
      table.string('id', 120).primary();
      table.string('restaurant_id', 120).notNullable().index();
      table.string('name', 120).notNullable();
      table.string('code', 40).notNullable().defaultTo('');
      table.text('description').notNullable().defaultTo('');
      table.integer('base_rate_xof').notNullable().defaultTo(0);
      table.integer('capacity_adults').notNullable().defaultTo(2);
      table.integer('capacity_children').notNullable().defaultTo(0);
      table.text('amenities_json').notNullable().defaultTo('[]');
      table.integer('active').notNullable().defaultTo(1);
      table.string('created_at', 40).notNullable();
      table.string('updated_at', 40).notNullable();
      table.foreign('restaurant_id').references('restaurants.id').onDelete('CASCADE');
      table.index(['restaurant_id', 'active'], 'idx_hotel_room_types_rest_active');
    });
  }

  // 2. Chambres physiques
  if (!(await knex.schema.hasTable('hotel_rooms'))) {
    await knex.schema.createTable('hotel_rooms', (table) => {
      table.string('id', 120).primary();
      table.string('restaurant_id', 120).notNullable().index();
      table.string('room_type_id', 120).notNullable().index();
      table.string('number', 40).notNullable();
      table.string('floor', 40).notNullable().defaultTo('RDC');
      table.string('status', 30).notNullable().defaultTo('AVAILABLE');
      table.text('housekeeping_note').notNullable().defaultTo('');
      table.string('last_cleaned_at', 40).nullable();
      table.integer('active').notNullable().defaultTo(1);
      table.string('created_at', 40).notNullable();
      table.string('updated_at', 40).notNullable();
      table.foreign('restaurant_id').references('restaurants.id').onDelete('CASCADE');
      table.foreign('room_type_id').references('hotel_room_types.id').onDelete('RESTRICT');
      table.unique(['restaurant_id', 'number'], { indexName: 'uq_hotel_rooms_rest_number' });
      table.index(['restaurant_id', 'status'], 'idx_hotel_rooms_rest_status');
    });
  }

  // 3. Réservations & Séjours (check-in / check-out)
  if (!(await knex.schema.hasTable('hotel_stays'))) {
    await knex.schema.createTable('hotel_stays', (table) => {
      table.string('id', 120).primary();
      table.string('restaurant_id', 120).notNullable().index();
      table.string('room_id', 120).notNullable().index();
      table.string('room_type_id', 120).notNullable();
      table.string('reference', 60).notNullable();
      table.string('guest_name', 160).notNullable();
      table.string('guest_phone', 60).notNullable().defaultTo('');
      table.string('guest_email', 160).notNullable().defaultTo('');
      table.string('guest_id_type', 40).notNullable().defaultTo('');
      table.string('guest_id_number', 80).notNullable().defaultTo('');
      table.integer('adults').notNullable().defaultTo(1);
      table.integer('children').notNullable().defaultTo(0);
      table.string('check_in_date', 10).notNullable();
      table.string('check_out_date', 10).notNullable();
      table.string('actual_check_in_at', 40).nullable();
      table.string('actual_check_out_at', 40).nullable();
      table.integer('nightly_rate_xof').notNullable().defaultTo(0);
      table.integer('nights_count').notNullable().defaultTo(1);
      table.string('status', 30).notNullable().defaultTo('RESERVED');
      table.string('source', 40).notNullable().defaultTo('DIRECT');
      table.text('notes').notNullable().defaultTo('');
      table.integer('total_charges_xof').notNullable().defaultTo(0);
      table.integer('total_paid_xof').notNullable().defaultTo(0);
      table.string('created_by_user_id', 120).nullable();
      table.string('created_at', 40).notNullable();
      table.string('updated_at', 40).notNullable();
      table.foreign('restaurant_id').references('restaurants.id').onDelete('CASCADE');
      table.foreign('room_id').references('hotel_rooms.id').onDelete('RESTRICT');
      table.foreign('room_type_id').references('hotel_room_types.id').onDelete('RESTRICT');
      table.unique(['restaurant_id', 'reference'], { indexName: 'uq_hotel_stays_rest_ref' });
      table.index(['restaurant_id', 'status'], 'idx_hotel_stays_rest_status');
      table.index(
        ['restaurant_id', 'room_id', 'check_in_date', 'check_out_date'],
        'idx_hotel_stays_room_dates',
      );
      table.index(['restaurant_id', 'check_in_date'], 'idx_hotel_stays_checkin');
      table.index(['restaurant_id', 'check_out_date'], 'idx_hotel_stays_checkout');
    });
  }

  // 4. Lignes de folio (nuitées, extras, room service restaurant, blanchisserie...)
  if (!(await knex.schema.hasTable('hotel_folio_items'))) {
    await knex.schema.createTable('hotel_folio_items', (table) => {
      table.string('id', 120).primary();
      table.string('restaurant_id', 120).notNullable().index();
      table.string('stay_id', 120).notNullable().index();
      table.string('category', 40).notNullable().defaultTo('OTHER');
      table.string('description', 200).notNullable();
      table.integer('quantity').notNullable().defaultTo(1);
      table.integer('unit_price_xof').notNullable().defaultTo(0);
      table.integer('total_xof').notNullable().defaultTo(0);
      table.string('linked_order_id', 120).nullable();
      table.string('posted_by_user_id', 120).nullable();
      table.string('created_at', 40).notNullable();
      table.foreign('restaurant_id').references('restaurants.id').onDelete('CASCADE');
      table.foreign('stay_id').references('hotel_stays.id').onDelete('CASCADE');
      table.index(['restaurant_id', 'stay_id'], 'idx_hotel_folio_rest_stay');
    });
  }

  // 5. Encaissements hôteliers (acompte, règlement partiel, solde départ)
  if (!(await knex.schema.hasTable('hotel_payments'))) {
    await knex.schema.createTable('hotel_payments', (table) => {
      table.string('id', 120).primary();
      table.string('restaurant_id', 120).notNullable().index();
      table.string('stay_id', 120).notNullable().index();
      table.integer('amount_xof').notNullable();
      table.string('method', 30).notNullable().defaultTo('CASH');
      table.string('reference', 120).notNullable().defaultTo('');
      table.text('notes').notNullable().defaultTo('');
      table.string('received_by_user_id', 120).nullable();
      table.string('created_at', 40).notNullable();
      table.foreign('restaurant_id').references('restaurants.id').onDelete('CASCADE');
      table.foreign('stay_id').references('hotel_stays.id').onDelete('CASCADE');
      table.index(['restaurant_id', 'stay_id'], 'idx_hotel_payments_rest_stay');
    });
  }

  // 6. Backfill du drapeau hotel_pms sur les plans existants (activé par défaut uniquement sur PREMIUM)
  const hasPlans = await knex.schema.hasTable('plans');
  if (hasPlans && (await knex.schema.hasColumn('plans', 'feature_flags_json'))) {
    const plans = (await knex('plans').select(
      'id',
      'code',
      'feature_flags_json',
    )) as Array<{ id: string; code: string; feature_flags_json: string | null }>;

    for (const plan of plans) {
      let parsed: Record<string, unknown> | null = null;
      try {
        const raw = JSON.parse(String(plan.feature_flags_json || '{}'));
        if (raw && typeof raw === 'object' && !Array.isArray(raw)) {
          parsed = raw as Record<string, unknown>;
        }
      } catch {
        parsed = null;
      }

      if (parsed && Object.prototype.hasOwnProperty.call(parsed, 'hotel_pms')) {
        continue;
      }

      const defaultFlags = getDefaultPlanFeatureFlags(plan.code);
      const merged = normalizePlanFeatureFlags(
        {
          ...(parsed || {}),
          hotel_pms: defaultFlags.hotel_pms,
        },
        plan.code,
      );

      await knex('plans')
        .where('id', plan.id)
        .update({
          feature_flags_json: JSON.stringify(merged),
          features_json: JSON.stringify(deriveFeatureLabelsFromFlags(merged)),
        });
    }
  }
}

export async function down(knex: Knex): Promise<void> {
  await knex.schema.dropTableIfExists('hotel_payments');
  await knex.schema.dropTableIfExists('hotel_folio_items');
  await knex.schema.dropTableIfExists('hotel_stays');
  await knex.schema.dropTableIfExists('hotel_rooms');
  await knex.schema.dropTableIfExists('hotel_room_types');
}
