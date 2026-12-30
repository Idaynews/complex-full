import crypto from 'node:crypto';
import bcrypt from 'bcryptjs';
import { generateId, getKnex } from '../../db.ts';
import { withTransaction } from '../../knex.ts';
import { type AuthContext, recordAudit } from '../../auth.ts';
import {
  broadcastRestaurantEvent,
  broadcastSuperAdminEvent,
  getWebSocketStats,
} from '../../ws.ts';
import { authRepository } from '../../repositories/authRepository.ts';
import {
  SuperadminRepository,
  superadminRepository,
} from '../../repositories/superadminRepository.ts';
import { runPlatformDiagnostic } from '../diagnosticsService.ts';
import { runIntegrityTestSuite } from '../integrityTestService.ts';
import { BaseService } from '../BaseService.ts';
import { AppError } from '../errors.ts';
import {
  deriveFeatureLabelsFromFlags,
  normalizePlanFeatureFlags,
} from '../../../shared/planFeatures.ts';
import {
  type EmailTransportMode,
  getEmailDeliveryStatus,
  isEnvSmtpConfigured,
  isSmtpAvailable,
  normalizeEmailTransportMode,
  sendAuthTransactionalEmail,
  sendSmtpTestEmail,
  type SmtpRuntimeConfig,
} from '../mailer.ts';
import {
  generateSecureTokenCode,
  hashAuthToken,
} from '../authService.ts';
import { isDisallowedInternalHost } from '../printerRelay.ts';
import { enqueueFailedEmail } from '../emailQueueService.ts';
import { verifyAuditChain } from '../auditChainService.ts';
import { flushObservabilityMetrics, getDistributedObservabilitySnapshot } from '../observabilityService.ts';
import { listRecentCronRuns, runScheduledJobs } from '../cronService.ts';
import { normalizePaymentProvider, validateGatewayApiUrl } from '../paymentGatewayService.ts';
import { isLocalDevEnv, PLATFORM_SETTINGS_ALLOWED_KEYS, resolvePlatformSmtpConfig } from './shared.ts';
import { SuperadminRestaurantsBase } from './restaurantsMethods.ts';

export class SuperadminBillingPlansBase extends SuperadminRestaurantsBase {
  async listPlans() {
    const plans = await superadminRepository.findAllPlans();
    return plans.map((p) => {
      const featureFlags = normalizePlanFeatureFlags(
        p.feature_flags_json,
        String(p.code || ''),
      );
      const storedLabels = (() => {
        try {
          const parsed = JSON.parse(String(p.features_json || '[]'));
          return Array.isArray(parsed) ? parsed.map(String) : [];
        } catch {
          return [];
        }
      })();
      return {
        id: p.id,
        code: p.code,
        name: p.name,
        tagline: p.tagline,
        priceMonthlyXof: Number(p.price_monthly_xof),
        priceYearlyXof: Number(p.price_yearly_xof),
        trialDays: Number(p.trial_days),
        maxTables: Number(p.max_tables),
        maxStaff: Number(p.max_staff),
        maxMenuItems: Number(p.max_menu_items),
        isDemoPricing: Boolean(p.is_demo_pricing),
        isFeatured: Boolean(p.is_featured),
        features:
          storedLabels.length > 0
            ? storedLabels
            : deriveFeatureLabelsFromFlags(featureFlags),
        featureFlags,
        active: Boolean(p.active),
      };
    });
  }

  async createPlan(auth: AuthContext, body: Record<string, unknown>) {
    const code = String(body?.code || '')
      .trim()
      .toUpperCase()
      .replace(/[^A-Z0-9_]/g, '_');
    const name = String(body?.name || '').trim();
    const tagline = String(body?.tagline || '').trim();
    const priceMonthlyXof = Math.max(0, Math.round(Number(body?.priceMonthlyXof ?? 0)));
    const priceYearlyXof = Math.max(0, Math.round(Number(body?.priceYearlyXof ?? 0)));
    const trialDays = Math.max(0, Math.round(Number(body?.trialDays ?? 14)));
    const maxTables = Math.max(1, Math.round(Number(body?.maxTables ?? 15)));
    const maxStaff = Math.max(1, Math.round(Number(body?.maxStaff ?? 5)));
    const maxMenuItems = Math.max(1, Math.round(Number(body?.maxMenuItems ?? 60)));
    const hasExplicitFlags =
      body?.featureFlags !== undefined &&
      body?.featureFlags !== null &&
      typeof body.featureFlags === 'object' &&
      !Array.isArray(body.featureFlags);
    const featureFlags = normalizePlanFeatureFlags(
      hasExplicitFlags ? body.featureFlags : undefined,
      code,
    );
    const features = hasExplicitFlags
      ? deriveFeatureLabelsFromFlags(featureFlags)
      : Array.isArray(body?.features)
        ? body.features.map((f) => String(f).trim()).filter(Boolean)
        : deriveFeatureLabelsFromFlags(featureFlags);
    const isFeatured = body?.isFeatured ? 1 : 0;
    const active = body?.active === false ? 0 : 1;

    if (!code || code.length < 2 || !name) {
      throw new AppError(400, 'Code et nom du plan requis.');
    }

    const id = generateId('plan');
    try {
      await superadminRepository.createPlan({
        id,
        code,
        name,
        tagline,
        priceMonthlyXof,
        priceYearlyXof,
        trialDays,
        maxTables,
        maxStaff,
        maxMenuItems,
        isFeatured,
        featuresJson: JSON.stringify(features),
        featureFlagsJson: JSON.stringify(featureFlags),
        active,
        now: new Date().toISOString(),
      });
    } catch {
      throw new AppError(409, 'Un plan avec ce code existe déjà.');
    }

    await recordAudit(getKnex(), {
      actorUserId: auth.userId,
      actorEmail: auth.email,
      actorRole: 'SUPER_ADMIN',
      restaurantId: null,
      action: 'PLAN_CREATED',
      targetType: 'PLAN',
      targetId: id,
      details: `${code} (${name})`,
    });

    return { id, featureFlags, features };
  }

  async updatePlan(
    auth: AuthContext,
    planId: string,
    body: Record<string, unknown>,
  ) {
    const existing = await superadminRepository.findPlanById(planId);
    if (!existing) {
      throw new AppError(404, 'Plan introuvable.');
    }

    const {
      name,
      tagline,
      priceMonthlyXof,
      priceYearlyXof,
      trialDays,
      maxTables,
      maxStaff,
      maxMenuItems,
      maxEstablishments,
      features,
      featureFlags: rawFeatureFlags,
      isFeatured,
      active,
    } = body || {};

    const hasExplicitFlags =
      rawFeatureFlags !== undefined &&
      rawFeatureFlags !== null &&
      typeof rawFeatureFlags === 'object' &&
      !Array.isArray(rawFeatureFlags);

    const normalizedFlags = hasExplicitFlags
      ? normalizePlanFeatureFlags(rawFeatureFlags, String(existing.code || ''))
      : null;

    const featureFlagsJson = normalizedFlags ? JSON.stringify(normalizedFlags) : null;

    const featuresJson = normalizedFlags
      ? JSON.stringify(deriveFeatureLabelsFromFlags(normalizedFlags))
      : Array.isArray(features)
        ? JSON.stringify(features.map((f) => String(f).trim()).filter(Boolean))
        : null;

    await superadminRepository.updatePlan(planId, {
      name: typeof name === 'string' && name.trim() ? name.trim() : null,
      tagline: typeof tagline === 'string' ? tagline.trim() : null,
      priceMonthlyXof: Number.isFinite(Number(priceMonthlyXof))
        ? Math.max(0, Math.round(Number(priceMonthlyXof)))
        : null,
      priceYearlyXof: Number.isFinite(Number(priceYearlyXof))
        ? Math.max(0, Math.round(Number(priceYearlyXof)))
        : null,
      trialDays: Number.isFinite(Number(trialDays))
        ? Math.max(0, Math.round(Number(trialDays)))
        : null,
      maxTables: Number.isFinite(Number(maxTables))
        ? Math.max(1, Math.round(Number(maxTables)))
        : null,
      maxStaff: Number.isFinite(Number(maxStaff))
        ? Math.max(1, Math.round(Number(maxStaff)))
        : null,
      maxMenuItems: Number.isFinite(Number(maxMenuItems))
        ? Math.max(1, Math.round(Number(maxMenuItems)))
        : null,
      maxEstablishments: Number.isFinite(Number(maxEstablishments))
        ? Math.max(1, Math.round(Number(maxEstablishments)))
        : null,
      featuresJson,
      featureFlagsJson,
      isFeatured: typeof isFeatured === 'boolean' ? (isFeatured ? 1 : 0) : null,
      active: typeof active === 'boolean' ? (active ? 1 : 0) : null,
    });

    await recordAudit(getKnex(), {
      actorUserId: auth.userId,
      actorEmail: auth.email,
      actorRole: 'SUPER_ADMIN',
      restaurantId: null,
      action: 'PLAN_UPDATED',
      targetType: 'PLAN',
      targetId: planId,
      details: 'Mise à jour tarif/limites',
    });
  }

  async listSubscriptions() {
    const subs = await superadminRepository.findAllSubscriptions();
    return subs.map((s) => ({
      ...s,
      autoRenew: Boolean(s.autoRenew),
      effectiveAmountXof:
        s.billingCycle === 'YEARLY'
          ? Number(s.priceYearlyXof || 0)
          : Number(s.priceMonthlyXof || 0),
    }));
  }

  async updateSubscription(
    auth: AuthContext,
    subId: string,
    body: Record<string, unknown>,
  ) {
    const existingSub = await superadminRepository.findSubscriptionById(subId);
    if (!existingSub) {
      throw new AppError(404, 'Abonnement introuvable.');
    }

    const planId =
      typeof body?.planId === 'string' && body.planId.trim()
        ? body.planId.trim()
        : undefined;
    if (planId && !(await superadminRepository.findPlanById(planId))) {
      throw new AppError(400, 'Plan sélectionné introuvable.');
    }

    const billingCycle = body?.billingCycle
      ? String(body.billingCycle).toUpperCase()
      : undefined;
    if (billingCycle && !['MONTHLY', 'YEARLY'].includes(billingCycle)) {
      throw new AppError(400, 'Cycle de facturation invalide.');
    }

    const status = body?.status ? String(body.status).toUpperCase() : undefined;
    if (
      status &&
      !['ACTIVE', 'TRIAL', 'PAST_DUE', 'GRACE_PERIOD', 'CANCELLED', 'SUSPENDED', 'EXPIRED'].includes(status)
    ) {
      throw new AppError(400, 'Statut d’abonnement invalide.');
    }

    const explicitPeriodEnd =
      typeof body?.currentPeriodEnd === 'string' &&
      !Number.isNaN(Date.parse(body.currentPeriodEnd))
        ? new Date(body.currentPeriodEnd).toISOString()
        : undefined;
    const extendDays =
      typeof body?.extendDays === 'number' && Number.isFinite(body.extendDays)
        ? Math.round(body.extendDays)
        : undefined;
    const autoRenew =
      typeof body?.autoRenew === 'boolean' ? (body.autoRenew ? 1 : 0) : undefined;

    const updatedInfo = await withTransaction(async (trx) => {
      await superadminRepository.lockRestaurantForBilling(existingSub.restaurant_id, trx);
      const lockedSub = await superadminRepository.findSubscriptionByIdForUpdate(subId, trx);
      if (!lockedSub) {
        throw new AppError(404, 'Abonnement introuvable.');
      }

      let currentPeriodEnd = explicitPeriodEnd;
      if (extendDays !== undefined) {
        const baseMs = Math.max(
          Date.now(),
          new Date(lockedSub.current_period_end).getTime() || Date.now(),
        );
        currentPeriodEnd = new Date(baseMs + extendDays * 86_400_000).toISOString();
      }

      await superadminRepository.updateSubscription(
        subId,
        {
          planId,
          billingCycle,
          status,
          currentPeriodEnd,
          autoRenew,
        },
        trx,
      );

      if (status === 'ACTIVE' || status === 'TRIAL') {
        const detail = await superadminRepository.findRestaurantDetail(
          lockedSub.restaurant_id,
          trx,
        );
        if (detail && detail.restaurant.status !== 'DELETED') {
          await superadminRepository.updateRestaurantStatus(
            lockedSub.restaurant_id,
            status,
            trx,
          );
        }
      }

      await recordAudit(trx, {
        actorUserId: auth.userId,
        actorEmail: auth.email,
        actorRole: 'SUPER_ADMIN',
        restaurantId: lockedSub.restaurant_id,
        action: 'SUBSCRIPTION_UPDATED_BY_ADMIN',
        targetType: 'SUBSCRIPTION',
        targetId: subId,
        details: `${status || lockedSub.status} · ${billingCycle || lockedSub.billing_cycle}`,
      });

      return {
        restaurantId: lockedSub.restaurant_id,
        effectiveStatus: status || lockedSub.status,
      };
    });

    broadcastRestaurantEvent(updatedInfo.restaurantId, 'subscription:updated', {
      subscriptionId: subId,
      status: updatedInfo.effectiveStatus,
    });
  }

  async listInvoices() {
    return superadminRepository.findPlatformInvoices();
  }

  async markInvoicePaid(auth: AuthContext, invoiceId: string) {
    const existing = await superadminRepository.findInvoiceById(invoiceId);
    if (!existing) {
      throw new AppError(404, 'Facture introuvable.');
    }
    if (existing.status === 'PAID') {
      return { alreadyPaid: true };
    }

    let result: Awaited<ReturnType<typeof superadminRepository.markInvoicePaidAndActivate>>;
    try {
      result = await withTransaction(async (trx) => {
        const activated = await superadminRepository.markInvoicePaidAndActivate(
          invoiceId,
          trx,
        );
        await recordAudit(trx, {
          actorUserId: auth.userId,
          actorEmail: auth.email,
          actorRole: 'SUPER_ADMIN',
          restaurantId: existing.restaurant_id,
          action: 'PLATFORM_INVOICE_PAID',
          targetType: 'INVOICE',
          targetId: invoiceId,
          details: `Facture ${existing.invoice_number} validée et abonnement activé`,
        });
        return activated;
      });
    } catch (err) {
      if (err instanceof AppError) throw err;
      throw new AppError(500, 'Erreur lors de la validation de facture.');
    }

    if (result && result.restaurantId) {
      broadcastRestaurantEvent(result.restaurantId, 'subscription:updated', {
        subscriptionId: result.subscriptionId,
        invoiceId,
        status: 'ACTIVE',
      });
      broadcastSuperAdminEvent('billing:updated', { invoiceId, status: 'PAID' });
    }
    return { alreadyPaid: false };
  }

  async createManualInvoice(auth: AuthContext, body: Record<string, unknown>) {
    const restaurantId = String(body?.restaurantId || '').trim();
    const detail = await superadminRepository.findRestaurantDetail(restaurantId);
    if (!detail) {
      throw new AppError(404, 'Restaurant introuvable.');
    }

    const planId =
      typeof body?.planId === 'string' && body.planId.trim()
        ? body.planId.trim()
        : String(detail.restaurant.planId || 'plan_essentiel');
    const billingCycle: 'MONTHLY' | 'YEARLY' =
      String(body?.billingCycle || 'MONTHLY').toUpperCase() === 'YEARLY'
        ? 'YEARLY'
        : 'MONTHLY';
    const paymentMethod = String(body?.paymentMethod || 'CASH').trim().toUpperCase();
    const status: 'PENDING' | 'PAID' =
      String(body?.status || 'PENDING').toUpperCase() === 'PAID'
        ? 'PAID'
        : 'PENDING';

    const plan = await superadminRepository.findPlanById(planId);
    const computedAmount = plan
      ? billingCycle === 'YEARLY'
        ? Number(plan.price_yearly_xof)
        : Number(plan.price_monthly_xof)
      : 0;
    const amountXof = Number.isFinite(Number(body?.amountXof)) && Number(body?.amountXof) > 0
      ? Math.round(Number(body?.amountXof))
      : computedAmount;

    if (!Number.isFinite(amountXof) || amountXof <= 0) {
      throw new AppError(400, 'Montant de facture invalide.');
    }

    const id = generateId('pinv');
    const invoiceNumber = `INV-SA-${new Date().getFullYear()}-${crypto.randomInt(10000, 99999)}`;
    const now = new Date().toISOString();

    let activated: Awaited<ReturnType<typeof superadminRepository.markInvoicePaidAndActivate>> | null = null;
    try {
      await withTransaction(async (trx) => {
        await superadminRepository.createManualInvoice(
          {
            id,
            invoiceNumber,
            restaurantId,
            subscriptionId: (detail.restaurant.subscriptionId as string | null) || null,
            planId,
            billingCycle,
            amountXof,
            paymentMethod,
            status,
            now,
          },
          trx,
        );

        if (status === 'PAID') {
          activated = await superadminRepository.markInvoicePaidAndActivate(id, trx);
        }

        await recordAudit(trx, {
          actorUserId: auth.userId,
          actorEmail: auth.email,
          actorRole: 'SUPER_ADMIN',
          restaurantId,
          action: 'PLATFORM_INVOICE_CREATED',
          targetType: 'INVOICE',
          targetId: id,
          details: `${invoiceNumber} (${amountXof} FCFA · ${status})`,
        });
      });
    } catch (err) {
      if (err instanceof AppError) throw err;
      throw new AppError(500, 'Erreur création facture manuelle.');
    }

    if (activated) {
      const activatedResult = activated as {
        restaurantId: string;
        subscriptionId: string;
      };
      broadcastRestaurantEvent(activatedResult.restaurantId, 'subscription:updated', {
        subscriptionId: activatedResult.subscriptionId,
        invoiceId: id,
        status: 'ACTIVE',
      });
      broadcastSuperAdminEvent('billing:updated', { invoiceId: id, status: 'PAID' });
    }

    return { id, invoiceNumber };
  }

  async updateInvoiceStatus(
    auth: AuthContext,
    invoiceId: string,
    body: Record<string, unknown>,
  ) {
    const status = String(body?.status || '').toUpperCase();
    if (!['PENDING', 'FAILED', 'CANCELLED'].includes(status)) {
      throw new AppError(400, 'Statut facture invalide.');
    }
    const existing = await superadminRepository.findInvoiceById(invoiceId);
    if (!existing) {
      throw new AppError(404, 'Facture introuvable.');
    }
    if (existing.status === 'PAID') {
      throw new AppError(409, 'Une facture déjà payée ne peut pas être annulée.');
    }
    await superadminRepository.updateInvoiceStatus(invoiceId, status);
    await recordAudit(getKnex(), {
      actorUserId: auth.userId,
      actorEmail: auth.email,
      actorRole: 'SUPER_ADMIN',
      restaurantId: existing.restaurant_id,
      action: `PLATFORM_INVOICE_${status}`,
      targetType: 'INVOICE',
      targetId: invoiceId,
      details: existing.invoice_number,
    });
  }

}
