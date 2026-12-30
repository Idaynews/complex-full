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

import { ensureOrganizationForRestaurantInTrx, evaluateEffectiveSubscription, extractPlanQuotas, logSaasEventInTrx, recordSaasNotificationInTrx, transitionSubscriptionStatusInTrx, upsertSaasTransactionInTrx } from './shared.ts';
import { QUOTA_LABELS_FR, computeOrganizationQuotaUsage, buildQuotaChecks } from './quotasAndOrgs.ts';

export async function changeSubscriptionPlan(
  auth: AuthContext,
  body: Record<string, unknown>,
  baseUrl = '',
) {
  const rid = auth.restaurantId!;
  const planId = typeof body?.planId === 'string' ? body.planId.trim() : '';
  const billingCycle: 'MONTHLY' | 'YEARLY' =
    body?.billingCycle === 'YEARLY' ? 'YEARLY' : 'MONTHLY';
  const paymentMethod = String(body?.paymentMethod || 'WAVE').toUpperCase();
  const requestedProvider = body?.provider
    ? normalizePaymentProvider(String(body.provider))
    : undefined;

  if (!planId) {
    throw new AppError(400, 'Formule cible requise.');
  }
  const validMethods = [
    'WAVE',
    'ORANGE_MONEY',
    'MTN_MOMO',
    'MOOV_MONEY',
    'CARD',
    'BANK_TRANSFER',
  ];
  if (!validMethods.includes(paymentMethod)) {
    throw new AppError(400, 'Moyen de paiement invalide.');
  }

  return runWithBypassRls(async () => {
    const conn = getKnex();
    const targetPlan = (await conn('plans')
      .where({ id: planId, active: 1 })
      .first()) as Record<string, unknown> | undefined;
    if (!targetPlan) {
      throw new AppError(404, 'Formule tarifaire introuvable ou inactive.');
    }

    const evaluated = await evaluateEffectiveSubscription(conn, rid);
    const { usage } = await computeOrganizationQuotaUsage(conn, rid);
    const targetQuotas = extractPlanQuotas(targetPlan);
    const targetChecks = buildQuotaChecks(targetQuotas, usage);

    // Block downgrade when current org usage exceeds the target plan quotas
    const exceeded = Object.values(targetChecks).filter((c) => !c.allowed);
    if (exceeded.length > 0) {
      const details = exceeded
        .map((c) => `${QUOTA_LABELS_FR[c.metric]} (${c.current}/${c.limit})`)
        .join(', ');
      throw new AppError(
        409,
        `Changement vers la formule ${String(targetPlan.name)} impossible : votre utilisation actuelle dépasse les quotas (${details}).`,
      );
    }

    const amountXof =
      billingCycle === 'YEARLY'
        ? Math.round(Number(targetPlan.price_yearly_xof || 0))
        : Math.round(Number(targetPlan.price_monthly_xof || 0));

    const resto = (await conn('restaurants').select('name').where('id', rid).first()) as
      | { name: string }
      | undefined;
    const now = new Date();
    const nowIso = now.toISOString();
    const invoiceId = generateId('inv');
    const invoiceNumber = `INV-${now.getFullYear()}-${crypto.randomInt(10000, 99999)}`;
    const days = billingCycle === 'YEARLY' ? 365 : 30;
    const periodEnd = new Date(now.getTime() + days * 86_400_000).toISOString();

    const isManual = paymentMethod === 'BANK_TRANSFER' || requestedProvider === 'MANUAL';

    let gatewayInit: Awaited<ReturnType<typeof createUniversalSubscriptionCheckout>> | null =
      null;
    if (!isManual) {
      const effectiveBaseUrl = (
        baseUrl ||
        process.env.APP_URL ||
        (process.env.NODE_ENV === 'production' ? '' : 'http://localhost:3000')
      ).trim();
      if (!effectiveBaseUrl) {
        throw new AppError(503, 'URL publique de l’application non configurée.');
      }
      gatewayInit = await createUniversalSubscriptionCheckout({
        invoiceId,
        invoiceNumber,
        restaurantId: rid,
        restaurantName: String(resto?.name || 'Établissement'),
        planId: String(targetPlan.id),
        planName: String(targetPlan.name),
        billingCycle,
        amountXof,
        paymentMethod,
        baseUrl: effectiveBaseUrl,
        isRenewal: false,
      });
    }

    const isPending = isManual || (!gatewayInit?.simulated && Boolean(gatewayInit?.checkoutUrl));
    const providerName: SaasPaymentProviderId = isManual
      ? 'MANUAL'
      : (normalizePaymentProvider(gatewayInit?.provider) as SaasPaymentProviderId);

    const outcome = await withTransaction(async (trx) => {
      const orgId = await ensureOrganizationForRestaurantInTrx(trx, rid, {
        ownerUserId: auth.userId,
      });
      const currentSubId = evaluated.subscriptionId;

      await trx('platform_invoices').insert({
        id: invoiceId,
        invoice_number: invoiceNumber,
        restaurant_id: rid,
        organization_id: orgId,
        subscription_id: currentSubId,
        amount_xof: amountXof,
        subtotal_xof: amountXof,
        tax_xof: 0,
        status: isPending ? 'PENDING' : 'PAID',
        payment_method: paymentMethod,
        provider: providerName,
        provider_reference: gatewayInit?.paymentToken || invoiceNumber,
        mode: gatewayInit?.mode || 'LIVE',
        payment_token: gatewayInit?.paymentToken || `manual_${invoiceId}`,
        checkout_url: gatewayInit?.checkoutUrl || '',
        plan_id: String(targetPlan.id),
        billing_cycle: billingCycle,
        is_renewal: 0,
        type: 'UPGRADE',
        due_at: new Date(now.getTime() + 7 * 86_400_000).toISOString(),
        paid_at: isPending ? null : nowIso,
        reconciled_at: isPending ? null : nowIso,
        line_items_json: JSON.stringify([
          {
            label: `Changement de formule vers ${String(targetPlan.name)} (${billingCycle === 'YEARLY' ? 'Annuel' : 'Mensuel'})`,
            amountXof,
            quantity: 1,
          },
        ]),
        created_at: nowIso,
      });

      await upsertSaasTransactionInTrx(trx, {
        idempotencyKey: `plan_change_${invoiceId}`,
        invoiceId,
        subscriptionId: currentSubId,
        organizationId: orgId,
        restaurantId: rid,
        provider: providerName,
        providerReference: gatewayInit?.paymentToken || invoiceNumber,
        paymentMethod,
        amountXof,
        currency: 'XOF',
        status: isPending ? 'PENDING' : 'VERIFIED',
        verifiedServerSide: !isPending,
        reconciledAt: isPending ? null : nowIso,
        now: nowIso,
      });

      if (!isPending) {
        if (currentSubId) {
          await trx('subscriptions').where('id', currentSubId).update({
            plan_id: String(targetPlan.id),
            billing_cycle: billingCycle,
            status: 'ACTIVE',
            organization_id: orgId,
            current_period_start: nowIso,
            current_period_end: periodEnd,
            past_due_since: null,
            grace_period_ends_at: null,
            suspended_at: null,
            suspension_reason: null,
            expired_at: null,
            cancel_at_period_end: 0,
            last_payment_status: 'PAID',
          });
        } else {
          await trx('subscriptions').insert({
            id: generateId('sub'),
            restaurant_id: rid,
            organization_id: orgId,
            plan_id: String(targetPlan.id),
            billing_cycle: billingCycle,
            status: 'ACTIVE',
            current_period_start: nowIso,
            current_period_end: periodEnd,
            auto_renew: 1,
            preferred_payment_method: paymentMethod,
            last_payment_status: 'PAID',
            created_at: nowIso,
          });
        }

        await trx('restaurants')
          .where('organization_id', orgId)
          .whereNot('status', 'DELETED')
          .update({ status: 'ACTIVE' });

        await logSaasEventInTrx(trx, {
          subscriptionId: currentSubId,
          organizationId: orgId,
          restaurantId: rid,
          eventType: 'PLAN_CHANGED',
          fromStatus: evaluated.effectiveStatus,
          toStatus: 'ACTIVE',
          actorUserId: auth.userId,
          actorRole: auth.role,
          reason: `Passage de ${evaluated.planName || 'aucune'} vers ${String(targetPlan.name)} (${billingCycle})`,
          metadata: { fromPlanId: evaluated.planId, toPlanId: targetPlan.id, amountXof },
          now: nowIso,
        });

        await recordSaasNotificationInTrx(trx, {
          organizationId: orgId,
          restaurantId: rid,
          subscriptionId: currentSubId,
          type: 'PLAN_CHANGED',
          title: `Formule mise à jour : ${String(targetPlan.name)}`,
          message: `Votre organisation est désormais sur la formule ${String(targetPlan.name)} (${billingCycle === 'YEARLY' ? 'annuel' : 'mensuel'}). Facture ${invoiceNumber} réglée.`,
          dedupeKey: `plan_changed_${invoiceId}`,
          now: nowIso,
        });
      }

      await recordAudit(trx, {
        actorUserId: auth.userId,
        actorEmail: auth.email,
        actorRole: auth.role,
        restaurantId: rid,
        action: isPending ? 'SAAS_PLAN_CHANGE_PENDING' : 'SAAS_PLAN_CHANGED',
        targetType: 'INVOICE',
        targetId: invoiceId,
        details: `${String(targetPlan.name)} (${billingCycle}) · ${amountXof} FCFA · ${providerName}`,
      });

      return {
        status: isPending ? 'PENDING_PAYMENT' : 'PAID',
        invoiceId,
        invoiceNumber,
        provider: providerName,
        paymentToken: gatewayInit?.paymentToken || null,
        checkoutUrl: gatewayInit?.checkoutUrl || null,
        planId: String(targetPlan.id),
        planName: String(targetPlan.name),
        billingCycle,
        amountXof,
        currentPeriodEnd: isPending ? evaluated.currentPeriodEnd : periodEnd,
      };
    });

    if (outcome.status === 'PAID') {
      broadcastRestaurantEvent(rid, 'subscription:updated', {
        status: 'ACTIVE',
        planId: outcome.planId,
        planName: outcome.planName,
      });
      broadcastSuperAdminEvent('billing:updated', { invoiceId, status: 'PAID' });
    }

    return outcome;
  });
}

export async function cancelSubscription(
  auth: AuthContext,
  body: Record<string, unknown>,
) {
  const rid = auth.restaurantId!;
  const reason = String(body?.reason || 'Résiliation demandée par le propriétaire').trim().slice(0, 500);
  const immediate = Boolean(body?.immediate);

  return runWithBypassRls(() =>
    withTransaction(async (trx) => {
      const evaluated = await evaluateEffectiveSubscription(trx, rid);
      if (!evaluated.subscriptionId) {
        throw new AppError(404, 'Aucun abonnement actif à résilier.');
      }
      const now = new Date().toISOString();

      if (immediate) {
        await transitionSubscriptionStatusInTrx(trx, {
          subscriptionId: evaluated.subscriptionId,
          toStatus: 'CANCELLED',
          actorUserId: auth.userId,
          actorEmail: auth.email,
          actorRole: auth.role,
          reason,
          suspendRestaurants: false,
          now,
        });
      } else {
        await trx('subscriptions').where('id', evaluated.subscriptionId).update({
          cancel_at_period_end: 1,
          auto_renew: 0,
          cancel_reason: reason,
        });
        await logSaasEventInTrx(trx, {
          subscriptionId: evaluated.subscriptionId,
          organizationId: evaluated.organizationId,
          restaurantId: rid,
          eventType: 'CANCEL_SCHEDULED',
          fromStatus: evaluated.effectiveStatus,
          toStatus: evaluated.effectiveStatus,
          actorUserId: auth.userId,
          actorRole: auth.role,
          reason,
          now,
        });
      }

      await recordSaasNotificationInTrx(trx, {
        organizationId: evaluated.organizationId,
        restaurantId: rid,
        subscriptionId: evaluated.subscriptionId,
        type: 'SUBSCRIPTION_CANCELLED',
        title: immediate ? 'Abonnement résilié' : 'Résiliation programmée',
        message: immediate
          ? `Votre abonnement a été résilié immédiatement. Motif : ${reason}`
          : `Le renouvellement automatique a été désactivé. Votre accès restera actif jusqu’à la fin de la période en cours.`,
        dedupeKey: `cancel_${evaluated.subscriptionId}_${immediate ? 'now' : 'end'}_${now.slice(0, 10)}`,
        now,
      });

      broadcastRestaurantEvent(rid, 'subscription:updated', {
        subscriptionId: evaluated.subscriptionId,
        status: immediate ? 'CANCELLED' : evaluated.effectiveStatus,
        cancelAtPeriodEnd: !immediate,
      });

      return {
        ok: true,
        subscriptionId: evaluated.subscriptionId,
        status: immediate ? 'CANCELLED' : evaluated.effectiveStatus,
        cancelAtPeriodEnd: !immediate,
      };
    }),
  );
}

export async function reactivateSubscription(
  auth: AuthContext,
  body: Record<string, unknown>,
  baseUrl = '',
) {
  const rid = auth.restaurantId!;
  return runWithBypassRls(async () => {
    const conn = getKnex();
    const evaluated = await evaluateEffectiveSubscription(conn, rid);
    if (!evaluated.subscriptionId || !evaluated.planId) {
      throw new AppError(404, 'Aucun abonnement à réactiver.');
    }

    // If still within period and only scheduled to cancel at period end, simply undo
    if (evaluated.accessAllowed && evaluated.cancelAtPeriodEnd) {
      await withTransaction(async (trx) => {
        await trx('subscriptions').where('id', evaluated.subscriptionId!).update({
          cancel_at_period_end: 0,
          auto_renew: 1,
          cancel_reason: null,
        });
        await logSaasEventInTrx(trx, {
          subscriptionId: evaluated.subscriptionId,
          organizationId: evaluated.organizationId,
          restaurantId: rid,
          eventType: 'REACTIVATED',
          fromStatus: evaluated.effectiveStatus,
          toStatus: evaluated.effectiveStatus,
          actorUserId: auth.userId,
          actorRole: auth.role,
          reason: 'Annulation de la résiliation programmée',
        });
      });
      return {
        status: 'ACTIVE',
        reactivated: true,
        subscriptionId: evaluated.subscriptionId,
      };
    }

    // Otherwise require a verified payment via changeSubscriptionPlan on the same plan
    return changeSubscriptionPlan(
      auth,
      {
        planId: body?.planId || evaluated.planId,
        billingCycle: body?.billingCycle || evaluated.billingCycle || 'MONTHLY',
        paymentMethod: body?.paymentMethod || 'WAVE',
        provider: body?.provider,
      },
      baseUrl,
    );
  });
}

/**
 * Reconciles a subscription invoice strictly via server-side verification
 * against the payment provider OR explicit SuperAdmin manual reconciliation.
 * Never trusts a frontend redirect URL alone.
 */
export async function reconcileSaasInvoice(
  auth: AuthContext,
  invoiceId: string,
  options?: { manualReference?: string; notes?: string },
) {
  return runWithBypassRls(async () => {
    const conn = getKnex();
    const inv = (await conn('platform_invoices').where('id', invoiceId).first()) as
      | Record<string, unknown>
      | undefined;
    if (!inv) {
      throw new AppError(404, 'Facture d’abonnement introuvable.');
    }

    const invRid = String(inv.restaurant_id);
    if (auth.role !== 'SUPER_ADMIN' && auth.restaurantId !== invRid) {
      throw new AppError(403, 'Accès refusé à cette facture.');
    }

    if (String(inv.status) === 'PAID') {
      return {
        status: 'PAID',
        alreadyPaid: true,
        invoiceId,
        invoiceNumber: String(inv.invoice_number),
      };
    }

    const isSuperAdminManual =
      auth.role === 'SUPER_ADMIN' && Boolean(options?.manualReference);

    let confirmedAmountXof = Number(inv.amount_xof);
    let providerRef = String(inv.provider_reference || inv.payment_token || '');

    if (!isSuperAdminManual) {
      const token = String(inv.payment_token || '');
      if (!token || String(inv.provider || '').toUpperCase() === 'MANUAL') {
        return {
          status: 'PENDING_PAYMENT',
          verified: false,
          invoiceId,
          message:
            'Paiement manuel en attente de rapprochement comptable par l’administrateur plateforme.',
        };
      }

      const verify = await confirmUniversalPaymentSession(token);
      if (!verify.completed) {
        if (verify.status === 'failed' || verify.status === 'cancelled') {
          const termStatus = verify.status === 'failed' ? 'FAILED' : 'CANCELLED';
          await withTransaction(async (trx) => {
            await trx('platform_invoices')
              .where('id', invoiceId)
              .where('status', 'PENDING')
              .update({
                status: termStatus,
                failure_reason: verify.providerMessage || 'Paiement refusé ou annulé',
              });
            await upsertSaasTransactionInTrx(trx, {
              idempotencyKey: `reconcile_${invoiceId}_${token}`,
              invoiceId,
              subscriptionId: (inv.subscription_id as string | null) || null,
              organizationId: (inv.organization_id as string | null) || null,
              restaurantId: invRid,
              provider: String(inv.provider || 'UNIVERSAL_API'),
              providerReference: token,
              paymentMethod: String(inv.payment_method || 'WAVE'),
              amountXof: Number(inv.amount_xof),
              status: termStatus,
              failureReason: verify.providerMessage || null,
              verifiedServerSide: true,
            });
          });
          return {
            status: termStatus,
            verified: true,
            invoiceId,
            message: verify.providerMessage || 'Paiement échoué ou annulé.',
          };
        }
        return {
          status: 'PENDING_PAYMENT',
          verified: false,
          invoiceId,
          message:
            verify.providerMessage ||
            'Transaction encore en attente côté passerelle. Une redirection seule ne valide pas le paiement.',
        };
      }

      if (verify.currency && verify.currency !== 'XOF') {
        throw new AppError(400, 'Devise incohérente détectée lors de la vérification serveur.');
      }
      if (verify.amountXof !== undefined && Math.round(verify.amountXof) < Math.round(Number(inv.amount_xof))) {
        throw new AppError(400, 'Montant vérifié inférieur au montant facturé.');
      }
      confirmedAmountXof = verify.amountXof ?? confirmedAmountXof;
    } else {
      providerRef = String(options!.manualReference).trim();
    }

    const now = new Date();
    const nowIso = now.toISOString();

    const result = await withTransaction(async (trx) => {
      const locked = (await trx('platform_invoices').where('id', invoiceId).first()) as
        | Record<string, unknown>
        | undefined;
      if (!locked || String(locked.status) === 'PAID') {
        return { alreadyPaid: true, subscriptionId: String(inv.subscription_id || ''), periodEnd: null };
      }

      const orgId = await ensureOrganizationForRestaurantInTrx(trx, invRid);
      const cycle: 'MONTHLY' | 'YEARLY' =
        locked.billing_cycle === 'YEARLY' ? 'YEARLY' : 'MONTHLY';
      const days = cycle === 'YEARLY' ? 365 : 30;
      const existingSub = (await trx('subscriptions')
        .where('restaurant_id', invRid)
        .orderBy('created_at', 'desc')
        .first()) as Record<string, unknown> | undefined;

      const isRenewal = Boolean(Number(locked.is_renewal || 0));
      const baseMs =
        isRenewal && existingSub?.current_period_end
          ? Math.max(now.getTime(), Date.parse(String(existingSub.current_period_end)))
          : now.getTime();
      const periodEnd = new Date(baseMs + days * 86_400_000).toISOString();
      const planId = String(locked.plan_id || existingSub?.plan_id || 'plan_essentiel');

      await trx('platform_invoices').where('id', invoiceId).update({
        status: 'PAID',
        paid_at: nowIso,
        reconciled_at: nowIso,
        provider_reference: providerRef,
        notes: options?.notes || locked.notes || null,
      });

      let subId = existingSub ? String(existingSub.id) : '';
      if (subId) {
        await trx('subscriptions').where('id', subId).update({
          plan_id: planId,
          billing_cycle: cycle,
          status: 'ACTIVE',
          organization_id: orgId,
          current_period_start: nowIso,
          current_period_end: periodEnd,
          past_due_since: null,
          grace_period_ends_at: null,
          suspended_at: null,
          suspension_reason: null,
          expired_at: null,
          cancel_at_period_end: 0,
          reactivated_at: nowIso,
          last_payment_status: 'PAID',
          failed_renewal_count: 0,
        });
      } else {
        subId = generateId('sub');
        await trx('subscriptions').insert({
          id: subId,
          restaurant_id: invRid,
          organization_id: orgId,
          plan_id: planId,
          billing_cycle: cycle,
          status: 'ACTIVE',
          current_period_start: nowIso,
          current_period_end: periodEnd,
          auto_renew: 1,
          preferred_payment_method: String(locked.payment_method || 'WAVE'),
          last_payment_status: 'PAID',
          created_at: nowIso,
        });
      }

      await trx('restaurants')
        .where('organization_id', orgId)
        .whereNot('status', 'DELETED')
        .update({ status: 'ACTIVE' });

      await upsertSaasTransactionInTrx(trx, {
        idempotencyKey: `reconcile_${invoiceId}_${providerRef || 'verified'}`,
        invoiceId,
        subscriptionId: subId,
        organizationId: orgId,
        restaurantId: invRid,
        provider: String(locked.provider || 'UNIVERSAL_API'),
        providerReference: providerRef || null,
        paymentMethod: String(locked.payment_method || 'WAVE'),
        amountXof: confirmedAmountXof,
        currency: 'XOF',
        status: 'VERIFIED',
        verifiedServerSide: true,
        reconciledAt: nowIso,
        reconciledByUserId: auth.userId,
        rawSummary: { manual: isSuperAdminManual, notes: options?.notes || null },
        now: nowIso,
      });

      await logSaasEventInTrx(trx, {
        subscriptionId: subId,
        organizationId: orgId,
        restaurantId: invRid,
        eventType: isSuperAdminManual ? 'MANUAL_RECONCILIATION_PAID' : 'PAYMENT_VERIFIED',
        fromStatus: existingSub ? String(existingSub.status) : null,
        toStatus: 'ACTIVE',
        actorUserId: auth.userId,
        actorRole: auth.role,
        reason: isSuperAdminManual
          ? `Rapprochement manuel réf. ${providerRef}`
          : 'Vérification serveur de la transaction réussie',
        now: nowIso,
      });

      await recordSaasNotificationInTrx(trx, {
        organizationId: orgId,
        restaurantId: invRid,
        subscriptionId: subId,
        type: 'PAYMENT_CONFIRMED',
        title: 'Paiement confirmé',
        message: `Votre facture ${String(locked.invoice_number)} (${confirmedAmountXof.toLocaleString('fr-FR')} FCFA) a été vérifiée et votre abonnement est actif.`,
        dedupeKey: `paid_${invoiceId}`,
        now: nowIso,
      });

      await recordAudit(trx, {
        actorUserId: auth.userId,
        actorEmail: auth.email,
        actorRole: auth.role,
        restaurantId: invRid,
        action: isSuperAdminManual
          ? 'SAAS_INVOICE_MANUAL_RECONCILED'
          : 'SAAS_INVOICE_VERIFIED_SERVER_SIDE',
        targetType: 'INVOICE',
        targetId: invoiceId,
        details: `Facture ${String(locked.invoice_number)} · ${confirmedAmountXof} FCFA · Réf ${providerRef || 'N/A'}`,
      });

      return { alreadyPaid: false, subscriptionId: subId, periodEnd };
    });

    if (!result.alreadyPaid) {
      broadcastRestaurantEvent(invRid, 'subscription:updated', {
        subscriptionId: result.subscriptionId,
        status: 'ACTIVE',
      });
      broadcastSuperAdminEvent('billing:updated', { invoiceId, status: 'PAID' });
    }

    return {
      status: 'PAID',
      verified: true,
      alreadyPaid: result.alreadyPaid,
      invoiceId,
      subscriptionId: result.subscriptionId,
      currentPeriodEnd: result.periodEnd,
    };
  });
}

export async function listSaasBillingHistory(rid: string) {
  return runWithBypassRls(async () => {
    const conn = getKnex();
    const rest = (await conn('restaurants')
      .select('organization_id')
      .where('id', rid)
      .first()) as { organization_id: string | null } | undefined;
    const orgId = rest?.organization_id || null;

    const scopeWhere = (q: Knex.QueryBuilder) =>
      orgId
        ? q.where((b) => b.where('organization_id', orgId).orWhere('restaurant_id', rid))
        : q.where('restaurant_id', rid);

    const transactions = await scopeWhere(conn('saas_payment_transactions'))
      .select(
        'id',
        'invoice_id as invoiceId',
        'subscription_id as subscriptionId',
        'provider',
        'provider_reference as providerReference',
        'payment_method as paymentMethod',
        'amount_xof as amountXof',
        'currency',
        'status',
        'failure_reason as failureReason',
        'verified_server_side as verifiedServerSide',
        'reconciled_at as reconciledAt',
        'created_at as createdAt',
      )
      .orderBy('created_at', 'desc')
      .limit(50);

    const events = await scopeWhere(conn('saas_subscription_events'))
      .select(
        'id',
        'event_type as eventType',
        'from_status as fromStatus',
        'to_status as toStatus',
        'actor_role as actorRole',
        'reason',
        'created_at as createdAt',
      )
      .orderBy('created_at', 'desc')
      .limit(50);

    const notifications = await scopeWhere(conn('saas_notifications'))
      .select(
        'id',
        'type',
        'channel',
        'title',
        'message',
        'sent_at as sentAt',
        'read_at as readAt',
      )
      .orderBy('created_at', 'desc')
      .limit(30);

    return {
      transactions: (transactions as Array<Record<string, unknown>>).map((t) => ({
        ...t,
        verifiedServerSide: Boolean(Number(t.verifiedServerSide || 0)),
      })),
      events,
      notifications,
      providers: SAAS_PAYMENT_PROVIDERS,
    };
  });
}

export async function markSaasNotificationRead(auth: AuthContext, notificationId: string) {
  const rid = auth.restaurantId!;
  return runWithBypassRls(async () => {
    const conn = getKnex();
    const rest = (await conn('restaurants')
      .select('organization_id')
      .where('id', rid)
      .first()) as { organization_id: string | null } | undefined;
    const orgId = rest?.organization_id || null;

    const notif = (await conn('saas_notifications')
      .where('id', notificationId)
      .first()) as { id: string; restaurant_id: string | null; organization_id: string | null } | undefined;
    if (!notif) throw new AppError(404, 'Notification introuvable.');

    const allowed =
      notif.restaurant_id === rid || (orgId && notif.organization_id === orgId);
    if (!allowed) throw new AppError(403, 'Accès refusé à cette notification.');

    await conn('saas_notifications')
      .where('id', notificationId)
      .update({ read_at: new Date().toISOString() });
    return { ok: true };
  });
}

/**
 * Full 7-state lifecycle engine + expiry/renewal notifications (idempotent per milestone).
 * Called by cronService and SuperAdmin manual trigger.
 */
