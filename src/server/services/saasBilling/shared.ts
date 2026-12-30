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

export function parseJsonArrayStrings(raw: unknown): string[] {
  try {
    const parsed = JSON.parse(String(raw || '[]'));
    return Array.isArray(parsed) ? parsed.map(String) : [];
  } catch {
    return [];
  }
}

export function extractPlanQuotas(planRow: Record<string, unknown> | undefined | null): SaasQuotas {
  const code = planRow?.code ?? planRow?.plan_code ?? null;
  const fallback = resolveDefaultQuotasForPlanCode(code ? String(code) : null);
  if (!planRow) return fallback;

  const numOr = (val: unknown, def: number): number => {
    const n = Number(val);
    return Number.isFinite(n) && n > 0 ? Math.round(n) : def;
  };
  const graceRaw = Number(planRow.grace_period_days);
  const gracePeriodDays =
    Number.isFinite(graceRaw) && graceRaw >= 0
      ? Math.round(graceRaw)
      : fallback.gracePeriodDays;

  const premiumRaw = planRow.premium_features_json;
  const premiumFeatures = premiumRaw
    ? parseJsonArrayStrings(premiumRaw)
    : fallback.premiumFeatures;

  return {
    maxEstablishments: numOr(planRow.max_establishments, fallback.maxEstablishments),
    maxRooms: numOr(planRow.max_rooms, fallback.maxRooms),
    maxUsers: numOr(planRow.max_users ?? planRow.max_staff, fallback.maxUsers),
    maxTables: numOr(planRow.max_tables, fallback.maxTables),
    maxMenuItems: numOr(planRow.max_menu_items, fallback.maxMenuItems),
    maxStorageMb: numOr(planRow.max_storage_mb, fallback.maxStorageMb),
    gracePeriodDays,
    premiumFeatures,
  };
}

export function slugifyName(name: string, fallback: string): string {
  const cleaned = name
    .trim()
    .toLowerCase()
    .normalize('NFD')
    .replace(/[\u0300-\u036f]/g, '')
    .replace(/[^a-z0-9]+/g, '-')
    .replace(/(^-|-$)/g, '');
  return cleaned || fallback;
}

export interface EvaluatedSubscriptionWithFeatures extends EffectiveSubscriptionSummary {
  planFeatures: PlanFeatureFlags | null;
}

/**
 * Shared real-time subscription evaluator used by resolveAuthContext() and login().
 * Supports both single-establishment and organization-shared subscriptions.
 * Never grants paid features for EXPIRED, CANCELLED, or SUSPENDED subscriptions,
 * even before the cron job executes.
 */
export async function evaluateEffectiveSubscription(
  kx: Knex | Knex.Transaction,
  restaurantId: string | null,
  nowMs = Date.now(),
): Promise<EvaluatedSubscriptionWithFeatures> {
  const emptyQuotas = resolveDefaultQuotasForPlanCode(null);
  if (!restaurantId) {
    return {
      subscriptionId: null,
      organizationId: null,
      organizationName: null,
      ownerRestaurantId: null,
      planId: null,
      planCode: null,
      planName: null,
      planFeatures: null,
      billingCycle: null,
      rawStatus: null,
      effectiveStatus: 'EXPIRED',
      accessAllowed: false,
      isTrial: false,
      isInGracePeriod: false,
      isPastDue: false,
      trialEndsAt: null,
      currentPeriodStart: null,
      currentPeriodEnd: null,
      gracePeriodEndsAt: null,
      cancelledAt: null,
      suspendedAt: null,
      cancelAtPeriodEnd: false,
      daysRemaining: 0,
      quotas: emptyQuotas,
    };
  }

  const restRow = (await kx('restaurants')
    .select('id', 'name', 'organization_id', 'status')
    .where('id', restaurantId)
    .first()) as
    | { id: string; name: string; organization_id: string | null; status: string }
    | undefined;

  const organizationId = restRow?.organization_id || null;
  let organizationName: string | null = null;
  if (organizationId) {
    const orgRow = (await kx('organizations')
      .select('name')
      .where('id', organizationId)
      .first()) as { name: string } | undefined;
    organizationName = orgRow?.name || null;
  }

  const selectCols = [
    's.id as subscription_id',
    's.restaurant_id as owner_restaurant_id',
    's.organization_id as sub_organization_id',
    's.plan_id',
    's.billing_cycle',
    's.status',
    's.trial_ends_at',
    's.current_period_start',
    's.current_period_end',
    's.grace_period_ends_at',
    's.past_due_since',
    's.cancelled_at',
    's.suspended_at',
    's.cancel_at_period_end',
    's.created_at',
    'p.code as plan_code',
    'p.name as plan_name',
    'p.feature_flags_json',
    'p.max_establishments',
    'p.max_rooms',
    'p.max_users',
    'p.max_staff',
    'p.max_tables',
    'p.max_menu_items',
    'p.max_storage_mb',
    'p.grace_period_days',
    'p.premium_features_json',
  ];

  let subRow = (await kx('subscriptions as s')
    .join('plans as p', 'p.id', 's.plan_id')
    .select(selectCols)
    .where('s.restaurant_id', restaurantId)
    .orderBy('s.created_at', 'desc')
    .first()) as Record<string, unknown> | undefined;

  if (!subRow && organizationId) {
    subRow = (await kx('subscriptions as s')
      .join('plans as p', 'p.id', 's.plan_id')
      .select(selectCols)
      .where('s.organization_id', organizationId)
      .orderBy('s.created_at', 'desc')
      .first()) as Record<string, unknown> | undefined;
  }

  if (!subRow) {
    return {
      subscriptionId: null,
      organizationId,
      organizationName,
      ownerRestaurantId: null,
      planId: null,
      planCode: null,
      planName: null,
      planFeatures: null,
      billingCycle: null,
      rawStatus: null,
      effectiveStatus: 'EXPIRED',
      accessAllowed: false,
      isTrial: false,
      isInGracePeriod: false,
      isPastDue: false,
      trialEndsAt: null,
      currentPeriodStart: null,
      currentPeriodEnd: null,
      gracePeriodEndsAt: null,
      cancelledAt: null,
      suspendedAt: null,
      cancelAtPeriodEnd: false,
      daysRemaining: 0,
      quotas: emptyQuotas,
    };
  }

  const rawStatus = normalizeSubscriptionStatus(subRow.status);
  const quotas = extractPlanQuotas(subRow);
  const graceMs = quotas.gracePeriodDays * 86_400_000;

  const trialEndsAt = subRow.trial_ends_at ? String(subRow.trial_ends_at) : null;
  const currentPeriodStart = subRow.current_period_start
    ? String(subRow.current_period_start)
    : null;
  const currentPeriodEnd = subRow.current_period_end
    ? String(subRow.current_period_end)
    : null;
  const explicitGraceEnd = subRow.grace_period_ends_at
    ? String(subRow.grace_period_ends_at)
    : null;
  const pastDueSince = subRow.past_due_since ? String(subRow.past_due_since) : null;
  const cancelAtPeriodEnd = Boolean(Number(subRow.cancel_at_period_end || 0));

  let effectiveStatus: SaasSubscriptionStatus = rawStatus;
  let computedGraceEnd: string | null = explicitGraceEnd;

  if (rawStatus === 'TRIAL') {
    const deadlineRaw = trialEndsAt || currentPeriodEnd;
    if (deadlineRaw) {
      const deadlineMs = Date.parse(deadlineRaw);
      if (Number.isFinite(deadlineMs) && deadlineMs <= nowMs) {
        const graceEndMs = explicitGraceEnd
          ? Date.parse(explicitGraceEnd)
          : deadlineMs + graceMs;
        if (graceMs > 0 && Number.isFinite(graceEndMs) && graceEndMs > nowMs) {
          effectiveStatus = 'GRACE_PERIOD';
          computedGraceEnd = new Date(graceEndMs).toISOString();
        } else {
          effectiveStatus = 'EXPIRED';
        }
      }
    }
  } else if (rawStatus === 'ACTIVE') {
    if (currentPeriodEnd) {
      const endMs = Date.parse(currentPeriodEnd);
      if (Number.isFinite(endMs) && endMs <= nowMs) {
        if (cancelAtPeriodEnd) {
          effectiveStatus = 'CANCELLED';
        } else {
          const graceEndMs = explicitGraceEnd
            ? Date.parse(explicitGraceEnd)
            : endMs + graceMs;
          if (graceMs > 0 && Number.isFinite(graceEndMs) && graceEndMs > nowMs) {
            effectiveStatus = 'GRACE_PERIOD';
            computedGraceEnd = new Date(graceEndMs).toISOString();
          } else {
            effectiveStatus = 'EXPIRED';
          }
        }
      }
    }
  } else if (rawStatus === 'PAST_DUE' || rawStatus === 'GRACE_PERIOD') {
    const anchorRaw = explicitGraceEnd || pastDueSince || currentPeriodEnd || trialEndsAt;
    if (anchorRaw) {
      const anchorMs = Date.parse(anchorRaw);
      const graceEndMs = explicitGraceEnd
        ? anchorMs
        : anchorMs + graceMs;
      if (Number.isFinite(graceEndMs)) {
        computedGraceEnd = new Date(graceEndMs).toISOString();
        if (graceEndMs <= nowMs) {
          effectiveStatus = 'EXPIRED';
        }
      }
    }
  }

  // Respect explicit restaurant-level suspension
  if (restRow?.status === 'SUSPENDED' && effectiveStatus !== 'CANCELLED') {
    effectiveStatus = 'SUSPENDED';
  }

  const accessAllowed = isStatusAllowingAccess(effectiveStatus);
  const planCode = String(subRow.plan_code || '');
  const planFeatures = accessAllowed
    ? normalizePlanFeatureFlags(
        subRow.feature_flags_json as string | null,
        planCode,
      )
    : null;

  const deadlineForDays =
    effectiveStatus === 'TRIAL'
      ? trialEndsAt || currentPeriodEnd
      : effectiveStatus === 'GRACE_PERIOD' || effectiveStatus === 'PAST_DUE'
        ? computedGraceEnd || currentPeriodEnd
        : currentPeriodEnd;
  const daysRemaining = deadlineForDays
    ? Math.max(0, Math.ceil((Date.parse(deadlineForDays) - nowMs) / 86_400_000))
    : null;

  return {
    subscriptionId: String(subRow.subscription_id),
    organizationId: (subRow.sub_organization_id as string | null) || organizationId,
    organizationName,
    ownerRestaurantId: String(subRow.owner_restaurant_id),
    planId: String(subRow.plan_id),
    planCode,
    planName: String(subRow.plan_name || ''),
    planFeatures,
    billingCycle: subRow.billing_cycle === 'YEARLY' ? 'YEARLY' : 'MONTHLY',
    rawStatus,
    effectiveStatus,
    accessAllowed,
    isTrial: effectiveStatus === 'TRIAL',
    isInGracePeriod: effectiveStatus === 'GRACE_PERIOD',
    isPastDue: effectiveStatus === 'PAST_DUE',
    trialEndsAt,
    currentPeriodStart,
    currentPeriodEnd,
    gracePeriodEndsAt: computedGraceEnd,
    cancelledAt: subRow.cancelled_at ? String(subRow.cancelled_at) : null,
    suspendedAt: subRow.suspended_at ? String(subRow.suspended_at) : null,
    cancelAtPeriodEnd,
    daysRemaining,
    quotas,
  };
}

export async function logSaasEventInTrx(
  trx: Knex | Knex.Transaction,
  params: {
    subscriptionId?: string | null;
    organizationId?: string | null;
    restaurantId?: string | null;
    eventType: string;
    fromStatus?: string | null;
    toStatus?: string | null;
    actorUserId?: string | null;
    actorRole?: string | null;
    reason?: string | null;
    metadata?: Record<string, unknown>;
    now?: string;
  },
) {
  await trx('saas_subscription_events').insert({
    id: generateId('saev'),
    subscription_id: params.subscriptionId || null,
    organization_id: params.organizationId || null,
    restaurant_id: params.restaurantId || null,
    event_type: params.eventType,
    from_status: params.fromStatus || null,
    to_status: params.toStatus || null,
    actor_user_id: params.actorUserId || null,
    actor_role: params.actorRole || null,
    reason: params.reason || null,
    metadata_json: JSON.stringify(params.metadata || {}),
    created_at: params.now || new Date().toISOString(),
  });
}

export async function recordSaasNotificationInTrx(
  trx: Knex | Knex.Transaction,
  params: {
    organizationId?: string | null;
    restaurantId?: string | null;
    subscriptionId?: string | null;
    type: SaasNotificationType;
    channel?: 'IN_APP' | 'EMAIL' | 'WHATSAPP';
    title: string;
    message: string;
    dedupeKey: string;
    now?: string;
  },
): Promise<boolean> {
  const existing = await trx('saas_notifications')
    .select('id')
    .where('dedupe_key', params.dedupeKey)
    .first();
  if (existing) return false;

  const now = params.now || new Date().toISOString();
  await trx('saas_notifications').insert({
    id: generateId('sntf'),
    organization_id: params.organizationId || null,
    restaurant_id: params.restaurantId || null,
    subscription_id: params.subscriptionId || null,
    type: params.type,
    channel: params.channel || 'IN_APP',
    title: params.title.slice(0, 180),
    message: params.message,
    dedupe_key: params.dedupeKey.slice(0, 180),
    sent_at: now,
    read_at: null,
    created_at: now,
  });
  return true;
}

export async function upsertSaasTransactionInTrx(
  trx: Knex | Knex.Transaction,
  params: {
    idempotencyKey: string;
    invoiceId?: string | null;
    subscriptionId?: string | null;
    organizationId?: string | null;
    restaurantId?: string | null;
    provider: string;
    providerReference?: string | null;
    paymentMethod: string;
    amountXof: number;
    currency?: string;
    status: SaasTransactionStatus;
    failureReason?: string | null;
    verifiedServerSide?: boolean;
    reconciledAt?: string | null;
    reconciledByUserId?: string | null;
    rawSummary?: Record<string, unknown>;
    now?: string;
  },
) {
  const now = params.now || new Date().toISOString();
  const existing = (await trx('saas_payment_transactions')
    .select('id', 'status', 'verified_server_side')
    .where('idempotency_key', params.idempotencyKey)
    .first()) as { id: string; status: string; verified_server_side: number } | undefined;

  if (existing) {
    // Never downgrade a VERIFIED transaction back to PENDING/FAILED
    if (existing.status === 'VERIFIED' && params.status !== 'REFUNDED') {
      return existing.id;
    }
    await trx('saas_payment_transactions')
      .where('id', existing.id)
      .update({
        status: params.status,
        provider_reference: params.providerReference || undefined,
        failure_reason: params.failureReason ?? null,
        verified_server_side: params.verifiedServerSide ? 1 : existing.verified_server_side,
        reconciled_at: params.reconciledAt ?? undefined,
        reconciled_by_user_id: params.reconciledByUserId ?? undefined,
        raw_summary_json: JSON.stringify(params.rawSummary || {}),
        updated_at: now,
      });
    return existing.id;
  }

  const txId = generateId('stx');
  await trx('saas_payment_transactions').insert({
    id: txId,
    invoice_id: params.invoiceId || null,
    subscription_id: params.subscriptionId || null,
    organization_id: params.organizationId || null,
    restaurant_id: params.restaurantId || null,
    provider: params.provider,
    provider_reference: params.providerReference || null,
    payment_method: params.paymentMethod,
    amount_xof: Math.max(0, Math.round(params.amountXof)),
    currency: (params.currency || 'XOF').toUpperCase(),
    status: params.status,
    failure_reason: params.failureReason || null,
    verified_server_side: params.verifiedServerSide ? 1 : 0,
    reconciled_at: params.reconciledAt || null,
    reconciled_by_user_id: params.reconciledByUserId || null,
    idempotency_key: params.idempotencyKey,
    raw_summary_json: JSON.stringify(params.rawSummary || {}),
    created_at: now,
    updated_at: now,
  });
  return txId;
}

export async function ensureOrganizationForRestaurantInTrx(
  trx: Knex | Knex.Transaction,
  restaurantId: string,
  opts?: { organizationName?: string; ownerUserId?: string },
): Promise<string> {
  const rest = (await trx('restaurants')
    .select('id', 'name', 'slug', 'email', 'phone', 'address', 'country', 'currency', 'organization_id', 'created_at')
    .where('id', restaurantId)
    .first()) as Record<string, unknown> | undefined;
  if (!rest) {
    throw new AppError(404, 'Établissement introuvable.');
  }
  if (rest.organization_id) {
    return String(rest.organization_id);
  }

  const orgId = `org_${restaurantId}`;
  const now = new Date().toISOString();
  const orgName = String(opts?.organizationName || rest.name || 'Organisation').trim();
  const existing = await trx('organizations').where('id', orgId).first();
  if (!existing) {
    await trx('organizations').insert({
      id: orgId,
      name: orgName,
      slug: slugifyName(orgName, `org-${restaurantId}`),
      owner_user_id: opts?.ownerUserId || null,
      billing_email: rest.email ? String(rest.email) : null,
      billing_phone: rest.phone ? String(rest.phone) : null,
      billing_address: rest.address ? String(rest.address) : null,
      country: String(rest.country || "Côte d'Ivoire"),
      currency: String(rest.currency || 'XOF'),
      status: 'ACTIVE',
      created_at: String(rest.created_at || now),
      updated_at: now,
    });
  }

  await trx('restaurants').where('id', restaurantId).update({ organization_id: orgId });
  await trx('subscriptions')
    .where('restaurant_id', restaurantId)
    .whereNull('organization_id')
    .update({ organization_id: orgId });
  await trx('platform_invoices')
    .where('restaurant_id', restaurantId)
    .whereNull('organization_id')
    .update({ organization_id: orgId });

  return orgId;
}

export async function transitionSubscriptionStatusInTrx(
  trx: Knex | Knex.Transaction,
  params: {
    subscriptionId: string;
    toStatus: SaasSubscriptionStatus;
    actorUserId?: string | null;
    actorEmail?: string;
    actorRole?: string;
    reason?: string;
    gracePeriodDays?: number;
    suspendRestaurants?: boolean;
    now?: string;
  },
) {
  const now = params.now || new Date().toISOString();
  const sub = (await trx('subscriptions')
    .where('id', params.subscriptionId)
    .first()) as Record<string, unknown> | undefined;
  if (!sub) {
    throw new AppError(404, 'Abonnement introuvable.');
  }
  const fromStatus = normalizeSubscriptionStatus(sub.status);
  if (!canTransitionSubscriptionStatus(fromStatus, params.toStatus)) {
    throw new AppError(
      409,
      `Transition d’abonnement invalide : ${SAAS_STATUS_LABELS[fromStatus]} → ${SAAS_STATUS_LABELS[params.toStatus]}.`,
    );
  }

  const patch: Record<string, unknown> = { status: params.toStatus };
  if (params.toStatus === 'PAST_DUE') {
    patch.past_due_since = sub.past_due_since || now;
    const graceDays = params.gracePeriodDays ?? 5;
    if (!sub.grace_period_ends_at) {
      patch.grace_period_ends_at = new Date(
        Date.parse(now) + graceDays * 86_400_000,
      ).toISOString();
    }
  } else if (params.toStatus === 'GRACE_PERIOD') {
    const graceDays = params.gracePeriodDays ?? 5;
    patch.grace_period_ends_at =
      sub.grace_period_ends_at ||
      new Date(Date.parse(now) + graceDays * 86_400_000).toISOString();
  } else if (params.toStatus === 'SUSPENDED') {
    patch.suspended_at = now;
    patch.suspension_reason = params.reason || 'Suspension abonnement';
  } else if (params.toStatus === 'CANCELLED') {
    patch.cancelled_at = now;
    patch.cancel_reason = params.reason || 'Résiliation abonnement';
    patch.auto_renew = 0;
  } else if (params.toStatus === 'EXPIRED') {
    patch.expired_at = now;
  } else if (params.toStatus === 'ACTIVE') {
    patch.past_due_since = null;
    patch.grace_period_ends_at = null;
    patch.suspended_at = null;
    patch.suspension_reason = null;
    patch.expired_at = null;
    patch.cancel_at_period_end = 0;
    if (fromStatus === 'SUSPENDED' || fromStatus === 'CANCELLED' || fromStatus === 'EXPIRED') {
      patch.reactivated_at = now;
    }
  }

  await trx('subscriptions').where('id', params.subscriptionId).update(patch);

  const rid = String(sub.restaurant_id);
  const orgId = (sub.organization_id as string | null) || null;

  if (params.toStatus === 'SUSPENDED' && params.suspendRestaurants) {
    const q = orgId
      ? trx('restaurants').where('organization_id', orgId)
      : trx('restaurants').where('id', rid);
    await q.whereNot('status', 'DELETED').update({ status: 'SUSPENDED' });
  } else if (params.toStatus === 'ACTIVE' || params.toStatus === 'TRIAL') {
    const q = orgId
      ? trx('restaurants').where('organization_id', orgId)
      : trx('restaurants').where('id', rid);
    await q.whereNot('status', 'DELETED').update({ status: params.toStatus });
  }

  await logSaasEventInTrx(trx, {
    subscriptionId: params.subscriptionId,
    organizationId: orgId,
    restaurantId: rid,
    eventType: `STATUS_${params.toStatus}`,
    fromStatus,
    toStatus: params.toStatus,
    actorUserId: params.actorUserId || null,
    actorRole: params.actorRole || 'SYSTEM',
    reason: params.reason || null,
    now,
  });

  await recordAudit(trx, {
    actorUserId: params.actorUserId || null,
    actorEmail: params.actorEmail || 'system@restomax.ci',
    actorRole: params.actorRole || 'SYSTEM',
    restaurantId: rid,
    action: `SAAS_SUBSCRIPTION_${params.toStatus}`,
    targetType: 'SUBSCRIPTION',
    targetId: params.subscriptionId,
    details: `${fromStatus} → ${params.toStatus}${params.reason ? ` · ${params.reason}` : ''}`,
  });

  return { fromStatus, toStatus: params.toStatus, restaurantId: rid, organizationId: orgId };
}
