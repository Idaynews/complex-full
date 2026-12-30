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

import { extractPlanQuotas, logSaasEventInTrx, recordSaasNotificationInTrx, transitionSubscriptionStatusInTrx, upsertSaasTransactionInTrx } from './shared.ts';
import { computeOrganizationQuotaUsage } from './quotasAndOrgs.ts';

export async function runSaasLifecycleAndNotifications(
  nowMs = Date.now(),
  kx?: Knex,
) {
  const conn = kx || getKnex();
  const nowIso = new Date(nowMs).toISOString();

  let pastDueCount = 0;
  let graceCount = 0;
  let expiredCount = 0;
  let cancelledCount = 0;
  let suspendedCount = 0;
  let notificationsCreated = 0;

  await runWithBypassRls(() =>
    withTransaction(async (trx) => {
      const subs = (await trx('subscriptions as s')
        .leftJoin('plans as p', 'p.id', 's.plan_id')
        .select(
          's.id',
          's.restaurant_id',
          's.organization_id',
          's.status',
          's.trial_ends_at',
          's.current_period_end',
          's.grace_period_ends_at',
          's.past_due_since',
          's.cancel_at_period_end',
          'p.name as plan_name',
          'p.grace_period_days',
        )
        .whereIn('s.status', ['TRIAL', 'ACTIVE', 'PAST_DUE', 'GRACE_PERIOD'])) as Array<
        Record<string, unknown>
      >;

      for (const sub of subs) {
        const subId = String(sub.id);
        const rid = String(sub.restaurant_id);
        const orgId = (sub.organization_id as string | null) || null;
        const status = normalizeSubscriptionStatus(sub.status);
        const planName = String(sub.plan_name || 'Abonnement');
        const graceDays = Number.isFinite(Number(sub.grace_period_days))
          ? Math.max(0, Math.round(Number(sub.grace_period_days)))
          : 5;
        const graceMs = graceDays * 86_400_000;
        const cancelAtPeriodEnd = Boolean(Number(sub.cancel_at_period_end || 0));

        const deadlineRaw =
          status === 'TRIAL'
            ? (sub.trial_ends_at || sub.current_period_end) as string | null
            : sub.current_period_end as string | null;

        if (deadlineRaw && (status === 'TRIAL' || status === 'ACTIVE')) {
          const deadlineMs = Date.parse(deadlineRaw);
          if (Number.isFinite(deadlineMs)) {
            const daysLeft = Math.ceil((deadlineMs - nowMs) / 86_400_000);
            const dateTag = deadlineRaw.slice(0, 10);

            if (daysLeft === 7 || daysLeft === 3 || daysLeft === 1 || daysLeft === 0) {
              const type: SaasNotificationType =
                daysLeft === 0
                  ? 'DUE_TODAY'
                  : status === 'TRIAL'
                    ? daysLeft === 7
                      ? 'TRIAL_EXPIRING_7D'
                      : daysLeft === 3
                        ? 'TRIAL_EXPIRING_3D'
                        : 'TRIAL_EXPIRING_1D'
                    : daysLeft === 7
                      ? 'RENEWAL_DUE_7D'
                      : daysLeft === 3
                        ? 'RENEWAL_DUE_3D'
                        : 'RENEWAL_DUE_1D';

              const created = await recordSaasNotificationInTrx(trx, {
                organizationId: orgId,
                restaurantId: rid,
                subscriptionId: subId,
                type,
                title:
                  daysLeft === 0
                    ? `Échéance aujourd’hui · ${planName}`
                    : status === 'TRIAL'
                      ? `Essai gratuit : ${daysLeft} jour${daysLeft > 1 ? 's' : ''} restant${daysLeft > 1 ? 's' : ''}`
                      : `Renouvellement dans ${daysLeft} jour${daysLeft > 1 ? 's' : ''}`,
                message:
                  daysLeft === 0
                    ? `Votre formule ${planName} arrive à échéance aujourd’hui. Renouvelez dès maintenant pour éviter toute interruption.`
                    : `Votre formule ${planName} expire dans ${daysLeft} jour${daysLeft > 1 ? 's' : ''}. Pensez à renouveler depuis votre espace Abonnement.`,
                dedupeKey: `${type}_${subId}_${dateTag}`,
                now: nowIso,
              });
              if (created) notificationsCreated++;
            }

            if (deadlineMs <= nowMs) {
              if (status === 'ACTIVE' && cancelAtPeriodEnd) {
                await transitionSubscriptionStatusInTrx(trx, {
                  subscriptionId: subId,
                  toStatus: 'CANCELLED',
                  reason: 'Fin de période après demande de résiliation',
                  now: nowIso,
                });
                cancelledCount++;
                await recordSaasNotificationInTrx(trx, {
                  organizationId: orgId,
                  restaurantId: rid,
                  subscriptionId: subId,
                  type: 'SUBSCRIPTION_CANCELLED',
                  title: 'Abonnement résilié',
                  message: 'Votre abonnement a pris fin comme demandé.',
                  dedupeKey: `expired_cancel_${subId}_${dateTag}`,
                  now: nowIso,
                });
              } else if (graceMs <= 0) {
                await transitionSubscriptionStatusInTrx(trx, {
                  subscriptionId: subId,
                  toStatus: 'EXPIRED',
                  reason: 'Échéance dépassée (sans délai de grâce)',
                  now: nowIso,
                });
                expiredCount++;
                await recordSaasNotificationInTrx(trx, {
                  organizationId: orgId,
                  restaurantId: rid,
                  subscriptionId: subId,
                  type: 'SUBSCRIPTION_EXPIRED',
                  title: 'Abonnement expiré',
                  message: 'Votre abonnement est expiré. L’accès aux modules est suspendu jusqu’au renouvellement.',
                  dedupeKey: `expired_${subId}_${dateTag}`,
                  now: nowIso,
                });
              } else {
                const nextState: SaasSubscriptionStatus =
                  status === 'TRIAL' ? 'GRACE_PERIOD' : 'PAST_DUE';
                await transitionSubscriptionStatusInTrx(trx, {
                  subscriptionId: subId,
                  toStatus: nextState,
                  gracePeriodDays: graceDays,
                  reason: `Échéance dépassée, délai de grâce (${graceDays}j) ouvert`,
                  now: nowIso,
                });
                if (nextState === 'GRACE_PERIOD') graceCount++;
                else pastDueCount++;

                const created = await recordSaasNotificationInTrx(trx, {
                  organizationId: orgId,
                  restaurantId: rid,
                  subscriptionId: subId,
                  type: nextState === 'GRACE_PERIOD' ? 'GRACE_PERIOD_STARTED' : 'PAST_DUE_ALERT',
                  title:
                    nextState === 'GRACE_PERIOD'
                      ? 'Période de grâce démarrée'
                      : 'Paiement en retard',
                  message: `Votre formule ${planName} a dépassé son échéance. Vous disposez de ${graceDays} jours pour régulariser avant la coupure des modules.`,
                  dedupeKey: `${nextState}_${subId}_${dateTag}`,
                  now: nowIso,
                });
                if (created) notificationsCreated++;
              }
            }
          }
        } else if (status === 'PAST_DUE' || status === 'GRACE_PERIOD') {
          const anchorRaw = (sub.grace_period_ends_at ||
            sub.past_due_since ||
            sub.current_period_end ||
            sub.trial_ends_at) as string | null;
          if (!anchorRaw) continue;
          const anchorMs = Date.parse(anchorRaw);
          if (!Number.isFinite(anchorMs)) continue;
          const graceEndMs = sub.grace_period_ends_at ? anchorMs : anchorMs + graceMs;
          if (graceEndMs <= nowMs) {
            await transitionSubscriptionStatusInTrx(trx, {
              subscriptionId: subId,
              toStatus: 'EXPIRED',
              reason: 'Fin de période de grâce sans règlement',
              now: nowIso,
            });
            expiredCount++;
            const created = await recordSaasNotificationInTrx(trx, {
              organizationId: orgId,
              restaurantId: rid,
              subscriptionId: subId,
              type: 'SUBSCRIPTION_EXPIRED',
              title: 'Abonnement expiré',
              message: `Le délai de grâce pour ${planName} est écoulé. Renouvelez pour réactiver vos modules.`,
              dedupeKey: `expired_grace_${subId}_${anchorRaw.slice(0, 10)}`,
              now: nowIso,
            });
            if (created) notificationsCreated++;
          }
        }
      }
    }, conn),
  );

  return {
    pastDueCount,
    graceCount,
    expiredCount,
    cancelledCount,
    suspendedCount,
    notificationsCreated,
  };
}

export async function getSaasCommercialDashboard(kx?: Knex) {
  return runWithBypassRls(async () => {
    const conn = kx || getKnex();
    const nowMs = Date.now();
    const in7DaysIso = new Date(nowMs + 7 * 86_400_000).toISOString();

    const subs = (await conn('subscriptions as s')
      .leftJoin('plans as p', 'p.id', 's.plan_id')
      .select(
        's.id',
        's.status',
        's.billing_cycle',
        's.trial_ends_at',
        's.current_period_end',
        's.organization_id',
        's.restaurant_id',
        'p.code as plan_code',
        'p.name as plan_name',
        'p.price_monthly_xof',
        'p.price_yearly_xof',
      )) as Array<Record<string, unknown>>;

    const statusCounts: Record<SaasSubscriptionStatus, number> = {
      TRIAL: 0,
      ACTIVE: 0,
      PAST_DUE: 0,
      GRACE_PERIOD: 0,
      SUSPENDED: 0,
      CANCELLED: 0,
      EXPIRED: 0,
    };

    const planMap = new Map<string, { planCode: string; planName: string; count: number; mrrXof: number }>();
    let mrrXof = 0;
    let expiringSoonCount = 0;

    for (const s of subs) {
      const st = normalizeSubscriptionStatus(s.status);
      statusCounts[st]++;

      const monthlyEq =
        s.billing_cycle === 'YEARLY'
          ? Math.round(Number(s.price_yearly_xof || 0) / 12)
          : Math.round(Number(s.price_monthly_xof || 0));

      const pCode = String(s.plan_code || 'UNKNOWN');
      const pName = String(s.plan_name || pCode);
      const entry = planMap.get(pCode) || { planCode: pCode, planName: pName, count: 0, mrrXof: 0 };
      entry.count++;

      if (st === 'ACTIVE' || st === 'PAST_DUE' || st === 'GRACE_PERIOD') {
        mrrXof += monthlyEq;
        entry.mrrXof += monthlyEq;
      }
      planMap.set(pCode, entry);

      const deadline = String(st === 'TRIAL' ? s.trial_ends_at || s.current_period_end || '' : s.current_period_end || '');
      if (deadline && deadline > new Date(nowMs).toISOString() && deadline <= in7DaysIso) {
        expiringSoonCount++;
      }
    }

    const invoices = (await conn('platform_invoices').select(
      'status',
      'amount_xof',
    )) as Array<{ status: string; amount_xof: number }>;

    let collectedRevenueXof = 0;
    let pendingRevenueXof = 0;
    let failedRevenueXof = 0;
    for (const inv of invoices) {
      const amt = Math.round(Number(inv.amount_xof || 0));
      if (inv.status === 'PAID') collectedRevenueXof += amt;
      else if (inv.status === 'PENDING') pendingRevenueXof += amt;
      else if (inv.status === 'FAILED') failedRevenueXof += amt;
    }

    const totalSubs = subs.length;
    const paidBase = statusCounts.ACTIVE + statusCounts.PAST_DUE + statusCounts.GRACE_PERIOD;
    const churned = statusCounts.CANCELLED + statusCounts.EXPIRED;
    const conversionRate =
      paidBase + statusCounts.TRIAL > 0
        ? Number(((paidBase / (paidBase + statusCounts.TRIAL)) * 100).toFixed(1))
        : 0;
    const churnRate =
      paidBase + churned > 0
        ? Number(((churned / (paidBase + churned)) * 100).toFixed(1))
        : 0;

    const orgsCountRes = (await conn('organizations')
      .whereNot('status', 'DELETED')
      .count<{ c: number | string }>('* as c')
      .first()) as { c: number | string } | undefined;

    const recentTransactions = await conn('saas_payment_transactions as t')
      .leftJoin('restaurants as r', 'r.id', 't.restaurant_id')
      .select(
        't.id',
        't.invoice_id as invoiceId',
        't.provider',
        't.provider_reference as providerReference',
        't.payment_method as paymentMethod',
        't.amount_xof as amountXof',
        't.status',
        't.failure_reason as failureReason',
        't.verified_server_side as verifiedServerSide',
        't.created_at as createdAt',
        'r.name as restaurantName',
      )
      .orderBy('t.created_at', 'desc')
      .limit(20);

    const recentWebhookEvents = await conn('payment_webhook_events')
      .select(
        'id',
        'provider',
        'target_type as targetType',
        'target_id as targetId',
        'status',
        'amount_xof as amountXof',
        'currency',
        'error_message as errorMessage',
        'received_at as createdAt',
      )
      .orderBy('received_at', 'desc')
      .limit(20);

    return {
      kpis: {
        mrrXof,
        arrXof: mrrXof * 12,
        totalSubscribers: totalSubs,
        organizationsCount: Number(orgsCountRes?.c || 0),
        activeSubscribers: paidBase,
        trialSubscribers: statusCounts.TRIAL,
        expiringSoonCount,
        conversionRate,
        churnRate,
        collectedRevenueXof,
        pendingRevenueXof,
        failedRevenueXof,
      },
      statusBreakdown: statusCounts,
      planBreakdown: Array.from(planMap.values()).sort((a, b) => b.mrrXof - a.mrrXof),
      providers: SAAS_PAYMENT_PROVIDERS,
      recentTransactions,
      recentWebhookEvents,
    };
  });
}

export async function listSubscribersAdmin(
  filters?: { status?: string; search?: string; planId?: string },
  kx?: Knex,
) {
  return runWithBypassRls(async () => {
    const conn = kx || getKnex();
    let q = conn('subscriptions as s')
      .join('restaurants as r', 'r.id', 's.restaurant_id')
      .join('plans as p', 'p.id', 's.plan_id')
      .leftJoin('organizations as o', 'o.id', 's.organization_id')
      .select(
        's.id',
        's.restaurant_id as restaurantId',
        's.organization_id as organizationId',
        's.plan_id as planId',
        's.billing_cycle as billingCycle',
        's.status',
        's.trial_ends_at as trialEndsAt',
        's.current_period_start as currentPeriodStart',
        's.current_period_end as currentPeriodEnd',
        's.grace_period_ends_at as gracePeriodEndsAt',
        's.auto_renew as autoRenew',
        's.cancel_at_period_end as cancelAtPeriodEnd',
        's.last_payment_status as lastPaymentStatus',
        's.failed_renewal_count as failedRenewalCount',
        'r.name as restaurantName',
        'r.city as restaurantCity',
        'o.name as organizationName',
        'p.code as planCode',
        'p.name as planName',
        'p.price_monthly_xof as priceMonthlyXof',
        'p.price_yearly_xof as priceYearlyXof',
        'p.max_establishments as maxEstablishments',
        'p.max_rooms as maxRooms',
        'p.max_users as maxUsers',
      )
      .orderBy('s.created_at', 'desc');

    if (filters?.status && filters.status !== 'ALL') {
      q = q.where('s.status', String(filters.status).toUpperCase());
    }
    if (filters?.planId && filters.planId !== 'ALL') {
      q = q.where('s.plan_id', filters.planId);
    }

    const rows = (await q) as Array<Record<string, unknown>>;
    const search = String(filters?.search || '').trim().toLowerCase();

    const filtered = search
      ? rows.filter((r) =>
          `${r.restaurantName || ''} ${r.organizationName || ''} ${r.planName || ''}`
            .toLowerCase()
            .includes(search),
        )
      : rows;

    const enriched = [];
    for (const row of filtered) {
      const { usage } = await computeOrganizationQuotaUsage(
        conn,
        String(row.restaurantId),
      );
      enriched.push({
        ...row,
        autoRenew: Boolean(Number(row.autoRenew || 0)),
        cancelAtPeriodEnd: Boolean(Number(row.cancelAtPeriodEnd || 0)),
        usage,
      });
    }

    return enriched;
  });
}

export async function adminTransitionSubscription(
  auth: AuthContext,
  subscriptionId: string,
  targetStatus: SaasSubscriptionStatus,
  reason?: string,
) {
  return runWithBypassRls(async () => {
    const res = await withTransaction(async (trx) => {
      const outcome = await transitionSubscriptionStatusInTrx(trx, {
        subscriptionId,
        toStatus: targetStatus,
        actorUserId: auth.userId,
        actorEmail: auth.email,
        actorRole: auth.role,
        reason,
        suspendRestaurants: targetStatus === 'SUSPENDED',
      });

      const notifType: SaasNotificationType | null =
        targetStatus === 'SUSPENDED'
          ? 'SUBSCRIPTION_SUSPENDED'
          : targetStatus === 'ACTIVE'
            ? 'SUBSCRIPTION_REACTIVATED'
            : targetStatus === 'CANCELLED'
              ? 'SUBSCRIPTION_CANCELLED'
              : targetStatus === 'EXPIRED'
                ? 'SUBSCRIPTION_EXPIRED'
                : null;

      if (notifType) {
        await recordSaasNotificationInTrx(trx, {
          organizationId: outcome.organizationId,
          restaurantId: outcome.restaurantId,
          subscriptionId,
          type: notifType,
          title: `Abonnement : ${SAAS_STATUS_LABELS[targetStatus]}`,
          message: reason || `Statut mis à jour par l’administration : ${SAAS_STATUS_LABELS[targetStatus]}.`,
          dedupeKey: `admin_${targetStatus}_${subscriptionId}_${Date.now()}`,
        });
      }
      return outcome;
    });

    broadcastRestaurantEvent(res.restaurantId, 'subscription:updated', {
      subscriptionId,
      status: targetStatus,
    });
    broadcastSuperAdminEvent('billing:updated', { subscriptionId, status: targetStatus });
    return { ok: true, subscriptionId, status: targetStatus };
  });
}

export async function listAllSaasTransactionsAdmin(filters?: { status?: string; provider?: string }) {
  return runWithBypassRls(async () => {
    const conn = getKnex();
    let q = conn('saas_payment_transactions as t')
      .leftJoin('restaurants as r', 'r.id', 't.restaurant_id')
      .leftJoin('platform_invoices as inv', 'inv.id', 't.invoice_id')
      .select(
        't.id',
        't.invoice_id as invoiceId',
        'inv.invoice_number as invoiceNumber',
        't.subscription_id as subscriptionId',
        't.organization_id as organizationId',
        't.restaurant_id as restaurantId',
        'r.name as restaurantName',
        't.provider',
        't.provider_reference as providerReference',
        't.payment_method as paymentMethod',
        't.amount_xof as amountXof',
        't.currency',
        't.status',
        't.failure_reason as failureReason',
        't.verified_server_side as verifiedServerSide',
        't.reconciled_at as reconciledAt',
        't.created_at as createdAt',
      )
      .orderBy('t.created_at', 'desc')
      .limit(100);

    if (filters?.status && filters.status !== 'ALL') {
      q = q.where('t.status', filters.status.toUpperCase());
    }
    if (filters?.provider && filters.provider !== 'ALL') {
      q = q.where('t.provider', filters.provider.toUpperCase());
    }
    return q;
  });
}

export async function listWebhookEventsAdmin() {
  return runWithBypassRls(async () => {
    const conn = getKnex();
    return conn('payment_webhook_events')
      .select(
        'id',
        'provider',
        'target_type as targetType',
        'target_id as targetId',
        'restaurant_id as restaurantId',
        'status',
        'amount_xof as amountXof',
        'currency',
        'error_message as errorMessage',
        'received_at as createdAt',
      )
      .orderBy('received_at', 'desc')
      .limit(100);
  });
}
