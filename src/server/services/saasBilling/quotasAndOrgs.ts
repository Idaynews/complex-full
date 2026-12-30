import crypto from 'node:crypto';
import type { Knex } from 'knex';
import { generateId, getKnex, withTransaction } from '../../db.ts';
import { runWithBypassRls } from '../../knex.ts';
import { type AuthContext, recordAudit } from '../../auth.ts';
import { AppError } from '../errors.ts';
import {
  normalizePlanFeatureFlags,
  type PlanFeatureFlags,
} from '../../../shared/planFeatures.ts';
import {
  SAAS_PAYMENT_PROVIDERS,
  SAAS_STATUS_LABELS,
  canTransitionSubscriptionStatus,
  isStatusAllowingAccess,
  normalizeSubscriptionStatus,
  resolveDefaultQuotasForPlanCode,
  type EffectiveSubscriptionSummary,
  type SaasNotificationType,
  type SaasPaymentProviderId,
  type SaasQuotaCheckResult,
  type SaasQuotaMetric,
  type SaasQuotaUsage,
  type SaasQuotas,
  type SaasSubscriptionStatus,
  type SaasTransactionStatus,
} from '../../../shared/saasBilling.ts';
import {
  confirmUniversalPaymentSession,
  createUniversalSubscriptionCheckout,
  normalizePaymentProvider,
} from '../paymentGatewayService.ts';
import { broadcastRestaurantEvent, broadcastSuperAdminEvent } from '../../ws.ts';

import { ensureOrganizationForRestaurantInTrx, evaluateEffectiveSubscription, logSaasEventInTrx, slugifyName } from './shared.ts';

export async function computeOrganizationQuotaUsage(
  kx: Knex | Knex.Transaction,
  restaurantId: string,
): Promise<{
  organizationId: string | null;
  establishmentIds: string[];
  usage: SaasQuotaUsage;
}> {
  const rest = (await kx('restaurants')
    .select('id', 'organization_id')
    .where('id', restaurantId)
    .first()) as { id: string; organization_id: string | null } | undefined;

  const orgId = rest?.organization_id || null;
  let establishmentIds = [restaurantId];

  if (orgId) {
    const rows = (await kx('restaurants')
      .select('id')
      .where('organization_id', orgId)
      .whereNull('deleted_at')
      .andWhereNot('status', 'DELETED')) as Array<{ id: string }>;
    if (rows.length > 0) {
      establishmentIds = rows.map((r) => String(r.id));
    }
  }

  const countTable = async (
    table: string,
    extra?: (q: Knex.QueryBuilder) => Knex.QueryBuilder,
  ): Promise<number> => {
    let q = kx(table).whereIn('restaurant_id', establishmentIds);
    if (extra) q = extra(q);
    const res = await q.count<{ c: number | string }>('* as c').first();
    return Number(res?.c || 0);
  };

  const roomsCount = (await kx.schema.hasTable('hotel_rooms'))
    ? await countTable('hotel_rooms', (q) => q.whereNot('status', 'ARCHIVED'))
    : 0;
  const tablesCount = await countTable('dining_tables');
  const menuItemsCount = await countTable('menu_items', (q) => q.whereNull('deleted_at'));

  // Count distinct active users across all establishments in the organization
  const usersRes = (await kx('restaurant_members')
    .whereIn('restaurant_id', establishmentIds)
    .where('status', 'ACTIVE')
    .countDistinct<{ c: number | string }>('user_id as c')
    .first()) as { c: number | string } | undefined;
  const usersCount = Number(usersRes?.c || 0);

  // Estimate storage used from encrypted guest documents
  let estimatedBytes = 0;
  if (await kx.schema.hasTable('hotel_guest_documents')) {
    const docSum = (await kx('hotel_guest_documents')
      .whereIn('restaurant_id', establishmentIds)
      .select(kx.raw("COALESCE(SUM(LENGTH(COALESCE(file_data_encrypted, '')) + 1024), 0) as bytes"))
      .first()) as { bytes?: number | string } | undefined;
    estimatedBytes += Number(docSum?.bytes || 0);
  }
  const storageUsedMb = Math.max(
    0,
    Number((estimatedBytes / (1024 * 1024)).toFixed(2)),
  );

  return {
    organizationId: orgId,
    establishmentIds,
    usage: {
      establishmentsCount: establishmentIds.length,
      roomsCount,
      usersCount,
      tablesCount,
      menuItemsCount,
      storageUsedMb,
    },
  };
}

export function buildQuotaChecks(
  quotas: SaasQuotas,
  usage: SaasQuotaUsage,
): Record<SaasQuotaMetric, SaasQuotaCheckResult> {
  const mk = (
    metric: SaasQuotaMetric,
    current: number,
    limit: number,
  ): SaasQuotaCheckResult => ({
    allowed: current <= limit,
    metric,
    current,
    limit,
    remaining: Math.max(0, limit - current),
    percentUsed: limit > 0 ? Math.min(100, Math.round((current / limit) * 100)) : 100,
  });

  return {
    establishments: mk('establishments', usage.establishmentsCount, quotas.maxEstablishments),
    rooms: mk('rooms', usage.roomsCount, quotas.maxRooms),
    users: mk('users', usage.usersCount, quotas.maxUsers),
    tables: mk('tables', usage.tablesCount, quotas.maxTables),
    menuItems: mk('menuItems', usage.menuItemsCount, quotas.maxMenuItems),
    storageMb: mk('storageMb', usage.storageUsedMb, quotas.maxStorageMb),
  };
}

export const QUOTA_LABELS_FR: Record<SaasQuotaMetric, string> = {
  establishments: 'établissements',
  rooms: 'chambres',
  users: 'utilisateurs actifs',
  tables: 'tables',
  menuItems: 'articles au menu',
  storageMb: 'stockage (Mo)',
};

export async function assertQuotaAvailableInTrx(
  trx: Knex | Knex.Transaction,
  restaurantId: string,
  metric: SaasQuotaMetric,
  increment = 1,
) {
  const evaluated = await evaluateEffectiveSubscription(trx, restaurantId);
  if (!evaluated.accessAllowed) {
    throw new AppError(
      403,
      `Abonnement ${SAAS_STATUS_LABELS[evaluated.effectiveStatus].toLowerCase()}. Veuillez régulariser votre abonnement pour continuer.`,
    );
  }
  const { usage } = await computeOrganizationQuotaUsage(trx, restaurantId);
  const checks = buildQuotaChecks(evaluated.quotas, usage);
  const check = checks[metric];
  if (check.current + increment > check.limit) {
    const label = QUOTA_LABELS_FR[metric];
    const deLabel = /^[aeiouyéèêëàâîïôùû]/i.test(label) ? `d’${label}` : `de ${label}`;
    throw new AppError(
      403,
      `Quota ${deLabel} atteint (${check.current}/${check.limit}). Passez à une formule supérieure pour ajouter davantage ${deLabel}.`,
    );
  }
}

export async function getOrganizationOverview(rid: string) {
  return runWithBypassRls(async () => {
    const conn = getKnex();
    const evaluated = await evaluateEffectiveSubscription(conn, rid);
    const { organizationId, establishmentIds, usage } =
      await computeOrganizationQuotaUsage(conn, rid);

    const org = organizationId
      ? ((await conn('organizations').where('id', organizationId).first()) as
          | Record<string, unknown>
          | undefined)
      : undefined;

    const establishments = (await conn('restaurants')
      .select('id', 'name', 'slug', 'city', 'phone', 'status', 'created_at as createdAt')
      .whereIn('id', establishmentIds)
      .orderBy('created_at', 'asc')) as Array<Record<string, unknown>>;

    return {
      organization: org
        ? {
            id: String(org.id),
            name: String(org.name),
            slug: String(org.slug),
            billingEmail: org.billing_email ? String(org.billing_email) : null,
            billingPhone: org.billing_phone ? String(org.billing_phone) : null,
            taxId: org.tax_id ? String(org.tax_id) : null,
            billingAddress: org.billing_address ? String(org.billing_address) : null,
            country: String(org.country || "Côte d'Ivoire"),
            currency: String(org.currency || 'XOF'),
            status: String(org.status || 'ACTIVE'),
          }
        : null,
      subscription: evaluated,
      usage,
      quotas: evaluated.quotas,
      quotaChecks: buildQuotaChecks(evaluated.quotas, usage),
      establishments,
    };
  });
}

export async function createOrganizationEstablishment(
  auth: AuthContext,
  body: Record<string, unknown>,
) {
  if (auth.role !== 'OWNER' && auth.role !== 'SUPER_ADMIN') {
    throw new AppError(
      403,
      'Seul le propriétaire de l’organisation peut ajouter un nouvel établissement.',
    );
  }
  const sourceRid = auth.restaurantId;
  if (!sourceRid) {
    throw new AppError(400, 'Établissement source manquant.');
  }

  const name = typeof body?.name === 'string' ? body.name.trim() : '';
  const city =
    typeof body?.city === 'string' && body.city.trim() ? body.city.trim() : 'Abidjan';
  const address = String(body?.address || '').trim();
  const phone = String(body?.phone || '').trim();
  if (name.length < 2) {
    throw new AppError(400, 'Nom du nouvel établissement requis (min. 2 caractères).');
  }

  const slug = `${slugifyName(name, 'site')}-${crypto.randomInt(1000, 10000)}`;
  const newRid = generateId('rest');
  const now = new Date().toISOString();

  let orgId = '';
  let sharedSubId: string | null = null;

  await runWithBypassRls(() =>
    withTransaction(async (trx) => {
      orgId = await ensureOrganizationForRestaurantInTrx(trx, sourceRid, {
        ownerUserId: auth.userId,
      });

      const evaluated = await evaluateEffectiveSubscription(trx, sourceRid);
      if (!evaluated.accessAllowed) {
        throw new AppError(
          403,
          `Impossible d’ajouter un établissement : abonnement ${SAAS_STATUS_LABELS[evaluated.effectiveStatus].toLowerCase()}.`,
        );
      }
      sharedSubId = evaluated.subscriptionId;

      // Enforce organization max_establishments quota
      await assertQuotaAvailableInTrx(trx, sourceRid, 'establishments', 1);

      await trx('tenants')
        .insert({
          id: newRid,
          name,
          slug,
          email: auth.email,
          status: evaluated.isTrial ? 'TRIAL' : 'ACTIVE',
          created_at: now,
        })
        .onConflict('id')
        .merge({
          name,
          slug,
          email: auth.email,
          status: evaluated.isTrial ? 'TRIAL' : 'ACTIVE',
        });

      await trx('restaurants').insert({
        id: newRid,
        organization_id: orgId,
        name,
        slug,
        email: auth.email,
        phone,
        address,
        city,
        country: "Côte d'Ivoire",
        currency: 'XOF',
        timezone: 'Africa/Abidjan',
        status: evaluated.isTrial ? 'TRIAL' : 'ACTIVE',
        created_at: now,
      });

      await trx('restaurant_members').insert({
        id: generateId('mem'),
        restaurant_id: newRid,
        user_id: auth.userId,
        role: 'OWNER',
        custom_permissions_json: '[]',
        status: 'ACTIVE',
        created_at: now,
      });

      // Starter categories & tables (NO rogue independent subscription spawned — shares org subscription!)
      await trx('menu_categories').insert([
        {
          id: generateId('cat'),
          restaurant_id: newRid,
          name: 'Plats Principaux',
          station: 'KITCHEN',
          sort_order: 1,
          active: 1,
        },
        {
          id: generateId('cat'),
          restaurant_id: newRid,
          name: 'Boissons & Bar',
          station: 'BAR',
          sort_order: 2,
          active: 1,
        },
      ]);

      for (let i = 1; i <= 4; i++) {
        const tblId = generateId('tbl');
        await trx('dining_tables').insert({
          id: tblId,
          restaurant_id: newRid,
          zone: 'Salle principale',
          label: `Table 0${i}`,
          capacity: 4,
          status: 'AVAILABLE',
          pos_x: 60 + ((i - 1) % 2) * 180,
          pos_y: 60 + Math.floor((i - 1) / 2) * 160,
          shape: 'ROUND',
        });
        await trx('qr_codes').insert({
          id: generateId('qr'),
          restaurant_id: newRid,
          table_id: tblId,
          token: `${slug}-t${i}-v1`,
          version: 1,
          status: 'ACTIVE',
          created_at: now,
        });
      }

      await logSaasEventInTrx(trx, {
        subscriptionId: sharedSubId,
        organizationId: orgId,
        restaurantId: newRid,
        eventType: 'ESTABLISHMENT_ADDED',
        actorUserId: auth.userId,
        actorRole: auth.role,
        reason: `Établissement ajouté à l’organisation : ${name}`,
        metadata: { city, sharedSubscriptionId: sharedSubId },
        now,
      });

      await recordAudit(trx, {
        actorUserId: auth.userId,
        actorEmail: auth.email,
        actorRole: auth.role,
        restaurantId: newRid,
        action: 'ORGANIZATION_ESTABLISHMENT_ADDED',
        targetType: 'RESTAURANT',
        targetId: newRid,
        details: `Nouvel établissement rattaché à ${orgId} sous l’abonnement partagé ${sharedSubId || 'N/A'}`,
      });
    }),
  );

  return {
    restaurantId: newRid,
    organizationId: orgId,
    sharedSubscriptionId: sharedSubId,
    name,
    slug,
    city,
    status: 'ACTIVE',
    role: 'OWNER',
  };
}
