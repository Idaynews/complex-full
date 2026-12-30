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

export class SuperadminRestaurantsBase extends BaseService<SuperadminRepository> {
  constructor(repo = superadminRepository) {
    super(repo);
  }

  async getDashboard() {
    const {
      counts,
      activeSubs,
      mrrRow,
      trialExpiringRow,
      platformRev,
      openTickets,
      usersCount,
      leadsCount,
      recentRestaurants,
      recentAudit,
      monthlyPlatformSeries,
    } = await superadminRepository.getPlatformDashboardData();

    const activeCount = Number(counts.active || 0);
    const totalCount = Number(counts.total || 0);
    const conversionRatePct =
      totalCount > 0 ? Math.round((activeCount / totalCount) * 100) : 0;

    return {
      kpis: {
        totalRestaurants: totalCount,
        activeRestaurants: activeCount,
        trialRestaurants: Number(counts.trial || 0),
        suspendedRestaurants: Number(counts.suspended || 0),
        activeSubscriptions: Number(activeSubs.c || 0),
        mrrXof: Number(mrrRow.mrr_xof || 0),
        trialExpiringSoonCount: Number(trialExpiringRow.c || 0),
        conversionRatePct,
        platformRevenueXof: Number(platformRev.paid_xof || 0),
        pendingPaymentsXof: Number(platformRev.pending_xof || 0),
        openTicketsCount: Number(openTickets.c || 0),
        activeUsersCount: Number(usersCount.c || 0),
        leadsCount: Number(leadsCount.c || 0),
      },
      recentRestaurants,
      recentAudit,
      monthlyPlatformSeries,
    };
  }

  async listRestaurants() {
    return superadminRepository.findAllRestaurants();
  }

  async getRestaurantDetail(rid: string) {
    const detail = await superadminRepository.findRestaurantDetail(rid);
    if (!detail) {
      throw new AppError(404, 'Établissement introuvable.');
    }
    return detail;
  }

  async updateRestaurant(
    auth: AuthContext,
    rid: string,
    body: Record<string, unknown>,
  ) {
    const detail = await superadminRepository.findRestaurantDetail(rid);
    if (!detail) {
      throw new AppError(404, 'Établissement introuvable.');
    }

    const name =
      typeof body?.name === 'string' && body.name.trim()
        ? body.name.trim()
        : undefined;
    const city =
      typeof body?.city === 'string' && body.city.trim()
        ? body.city.trim()
        : undefined;
    const phone =
      typeof body?.phone === 'string' ? body.phone.trim() : undefined;
    const email =
      typeof body?.email === 'string' && body.email.includes('@')
        ? body.email.trim().toLowerCase()
        : undefined;
    const address =
      typeof body?.address === 'string' ? body.address.trim() : undefined;
    const country =
      typeof body?.country === 'string' && body.country.trim()
        ? body.country.trim()
        : undefined;

    await superadminRepository.updateRestaurantProfile(rid, {
      name,
      city,
      phone,
      email,
      address,
      country,
    });

    await recordAudit(getKnex(), {
      actorUserId: auth.userId,
      actorEmail: auth.email,
      actorRole: 'SUPER_ADMIN',
      restaurantId: rid,
      action: 'RESTAURANT_UPDATED_BY_ADMIN',
      targetType: 'RESTAURANT',
      targetId: rid,
      details: name || city || 'Mise à jour établissement',
    });

    broadcastSuperAdminEvent('restaurant:updated', { restaurantId: rid });
  }

  async createRestaurant(
    auth: AuthContext,
    body: Record<string, unknown>,
    baseUrl?: string,
  ) {
    const { name, city, ownerName, ownerEmail, phone, planCode } = body || {};
    if (
      typeof name !== 'string' ||
      name.trim().length < 2 ||
      typeof ownerName !== 'string' ||
      ownerName.trim().length < 2 ||
      typeof ownerEmail !== 'string' ||
      !ownerEmail.includes('@')
    ) {
      throw new AppError(400, 'Nom, propriétaire et email valide requis.');
    }
    if (typeof planCode !== 'string' || !planCode.trim()) {
      throw new AppError(400, 'Une offre valide doit être sélectionnée.');
    }

    const cleanEmail = ownerEmail.trim().toLowerCase();
    const existing = await superadminRepository.findUserByEmail(cleanEmail);
    if (existing) {
      throw new AppError(409, 'Email propriétaire déjà utilisé.');
    }

    const plan = await superadminRepository.findPlanByCode(planCode);
    if (!plan) {
      throw new AppError(400, 'Offre inconnue ou inactive. Sélectionnez une offre disponible.');
    }
    const now = new Date().toISOString();
    const rid = generateId('rest');
    const uid = generateId('usr');
    const slugBase = name
      .toLowerCase()
      .replace(/[^a-z0-9]+/g, '-')
      .replace(/^-+|-+$/g, '');
    const slug = `${slugBase || 'restaurant'}-${crypto.randomInt(1000, 10000)}`;
    const internalPlaceholderSecret = crypto.randomBytes(18).toString('base64url');
    const resetCode = generateSecureTokenCode();
    const ownerInviteCode = generateSecureTokenCode();

    try {
      await withTransaction(async (trx) => {
        await superadminRepository.createRestaurantAdmin(
          {
            rid,
            uid,
            name: name.trim(),
            slug,
            cleanEmail,
            phone: String(phone || '').trim(),
            city: String(city || 'Abidjan').trim() || 'Abidjan',
            ownerName: ownerName.trim(),
            passwordHash: await bcrypt.hash(internalPlaceholderSecret, 10),
            planId: plan.id,
            now,
            periodEnd: new Date(Date.now() + 30 * 86_400_000).toISOString(),
          },
          trx,
        );

        await authRepository.createAuthToken(
          {
            userId: uid,
            email: cleanEmail,
            tokenHash: hashAuthToken(resetCode),
            tokenType: 'PASSWORD_RESET',
            expiresAt: new Date(Date.now() + 24 * 3600_000).toISOString(),
          },
          trx,
        );

        await authRepository.createAuthToken(
          {
            userId: uid,
            email: cleanEmail,
            tokenHash: hashAuthToken(ownerInviteCode),
            tokenType: 'OWNER_INVITE',
            expiresAt: new Date(Date.now() + 72 * 3600_000).toISOString(),
          },
          trx,
        );

        await recordAudit(trx, {
          actorUserId: auth.userId,
          actorEmail: auth.email,
          actorRole: 'SUPER_ADMIN',
          restaurantId: rid,
          action: 'RESTAURANT_CREATED_BY_ADMIN',
          targetType: 'RESTAURANT',
          targetId: rid,
          details: `${name.trim()} (${plan.code})`,
        });
      });
    } catch (err) {
      if (err instanceof AppError) throw err;
      throw new AppError(500, 'Erreur création restaurant.');
    }

    const cleanBase = (baseUrl || process.env.APP_URL || 'http://localhost:3000').replace(/\/+$/, '');
    const ownerActivationPath = `/activer-proprietaire?token=${encodeURIComponent(ownerInviteCode)}`;
    const smtpConfig = await resolvePlatformSmtpConfig();
    const emailPayload = {
      to: cleanEmail,
      fullName: ownerName.trim(),
      type: 'OWNER_INVITE' as const,
      actionUrl: `${cleanBase}${ownerActivationPath}`,
      tokenCode: ownerInviteCode,
      restaurantName: name.trim(),
      smtpConfig,
    };
    const emailResult = await sendAuthTransactionalEmail(emailPayload);
    if (emailResult.status === 'FAILED' || emailResult.status === 'QUEUED_NO_SMTP') {
      await enqueueFailedEmail({
        restaurantId: rid,
        jobType: 'AUTH_TRANSACTIONAL',
        recipientEmail: cleanEmail,
        subject: '[Resto’MAX] Activez votre accès propriétaire',
        payload: emailPayload,
        errorMessage: emailResult.errorMessage || 'Resend API indisponible ou non configurée ; e-mail mis en file d’attente.',
      });
    }

    broadcastSuperAdminEvent('restaurant:created', { restaurantId: rid });

    return {
      id: rid,
      planCode: plan.code,
      emailStatus: emailResult.status,
      ownerActivationRequired: true,
    };
  }

  async resendOwnerActivation(
    auth: AuthContext,
    rid: string,
    baseUrl?: string,
  ) {
    const detail = await superadminRepository.findRestaurantDetail(rid);
    if (!detail) {
      throw new AppError(404, 'Établissement introuvable.');
    }
    if (detail.restaurant.status === 'DELETED') {
      throw new AppError(403, 'Établissement supprimé.');
    }
    const ownerUserId = detail.restaurant.ownerUserId;
    const ownerEmail = detail.restaurant.ownerEmail || detail.restaurant.email;
    const ownerName = detail.restaurant.ownerName || 'Propriétaire';
    if (!ownerUserId || !ownerEmail) {
      throw new AppError(
        400,
        'Aucun compte propriétaire avec e-mail n’est rattaché à cet établissement.',
      );
    }
    const ownerContext = await authRepository.findOwnerInviteContext(ownerUserId);
    if (!ownerContext || !ownerContext.activationPending || ownerContext.emailVerified) {
      throw new AppError(
        409,
        'Le compte propriétaire est déjà activé. Aucun nouveau lien d’activation n’est nécessaire.',
      );
    }

    const rawInviteCode = generateSecureTokenCode();
    await withTransaction(async (trx) => {
      await authRepository.invalidateUnusedAuthTokens(
        ownerUserId,
        'OWNER_INVITE',
        trx,
      );
      await authRepository.createAuthToken(
        {
          userId: ownerUserId,
          email: ownerEmail,
          tokenHash: hashAuthToken(rawInviteCode),
          tokenType: 'OWNER_INVITE',
          expiresAt: new Date(Date.now() + 72 * 3600_000).toISOString(),
        },
        trx,
      );
      await recordAudit(trx, {
        actorUserId: auth.userId,
        actorEmail: auth.email,
        actorRole: 'SUPER_ADMIN',
        restaurantId: rid,
        action: 'OWNER_ACTIVATION_LINK_SENT',
        targetType: 'USER',
        targetId: ownerUserId,
        details: ownerEmail,
      });
    });

    const cleanBase = (baseUrl || process.env.APP_URL || 'http://localhost:3000').replace(/\/+$/, '');
    const ownerActivationPath = `/activer-proprietaire?token=${encodeURIComponent(rawInviteCode)}`;
    const smtpConfig = await resolvePlatformSmtpConfig();
    const emailPayload = {
      to: ownerEmail,
      fullName: ownerName,
      type: 'OWNER_INVITE' as const,
      actionUrl: `${cleanBase}${ownerActivationPath}`,
      tokenCode: rawInviteCode,
      restaurantName: detail.restaurant.name,
      smtpConfig,
    };
    const emailResult = await sendAuthTransactionalEmail(emailPayload);
    if (emailResult.status === 'FAILED' || emailResult.status === 'QUEUED_NO_SMTP') {
      await enqueueFailedEmail({
        restaurantId: rid,
        jobType: 'AUTH_TRANSACTIONAL',
        recipientEmail: ownerEmail,
        subject: '[Resto’MAX] Activez votre accès propriétaire',
        payload: emailPayload,
        errorMessage: emailResult.errorMessage || 'Resend API indisponible ou non configurée ; e-mail mis en file d’attente.',
      });
    }

    return {
      ok: true,
      emailStatus: emailResult.status,
      ownerEmail,
      ownerActivationRequired: true,
    };
  }

  async updateRestaurantStatus(
    auth: AuthContext,
    rid: string,
    body: Record<string, unknown>,
  ) {
    const { status, reason } = body || {};
    if (
      !['ACTIVE', 'TRIAL', 'SUSPENDED', 'DELETED'].includes(String(status))
    ) {
      throw new AppError(400, 'Statut invalide.');
    }
    const detail = await superadminRepository.findRestaurantDetail(rid);
    if (!detail) {
      throw new AppError(404, 'Établissement introuvable.');
    }

    await superadminRepository.updateRestaurantStatus(rid, String(status));

    await recordAudit(getKnex(), {
      actorUserId: auth.userId,
      actorEmail: auth.email,
      actorRole: 'SUPER_ADMIN',
      restaurantId: rid,
      action: `RESTAURANT_${status}`,
      targetType: 'RESTAURANT',
      targetId: rid,
      details: String(reason || ''),
    });

    broadcastSuperAdminEvent('restaurant:updated', {
      restaurantId: rid,
      status,
    });
  }

}
