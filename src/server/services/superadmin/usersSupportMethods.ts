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
import { SuperadminBillingPlansBase } from './billingPlansMethods.ts';

export class SuperadminUsersSupportBase extends SuperadminBillingPlansBase {
  async listUsers() {
    const users = await superadminRepository.findAllUsers();
    return users.map((u) => {
      const row = u as Record<string, unknown>;
      return {
        ...row,
        emailVerified: Boolean(row.emailVerified),
        activeSessionsCount: Number(row.activeSessionsCount || 0),
      };
    });
  }

  async updateUserStatus(
    auth: AuthContext,
    targetUserId: string,
    status: unknown,
  ) {
    if (!['ACTIVE', 'SUSPENDED', 'REVOKED'].includes(String(status))) {
      throw new AppError(400, 'Statut invalide.');
    }
    if (targetUserId === auth.userId) {
      throw new AppError(
        400,
        'Impossible de modifier votre propre compte actif.',
      );
    }
    const target = await superadminRepository.findUserById(targetUserId);
    if (!target) {
      throw new AppError(404, 'Utilisateur introuvable.');
    }

    const nextStatus = String(status);
    await superadminRepository.updateUserStatus(targetUserId, nextStatus);
    if (nextStatus === 'SUSPENDED' || nextStatus === 'REVOKED') {
      await authRepository.revokeAllUserSessions(targetUserId);
    }
    await recordAudit(getKnex(), {
      actorUserId: auth.userId,
      actorEmail: auth.email,
      actorRole: 'SUPER_ADMIN',
      restaurantId: null,
      action: `USER_${nextStatus}`,
      targetType: 'USER',
      targetId: targetUserId,
    });
  }

  async revokeUserSessions(auth: AuthContext, targetUserId: string) {
    if (targetUserId === auth.userId) {
      throw new AppError(
        400,
        'Utilisez la déconnexion classique pour votre session courante.',
      );
    }
    const target = await superadminRepository.findUserById(targetUserId);
    if (!target) {
      throw new AppError(404, 'Utilisateur introuvable.');
    }

    await authRepository.revokeAllUserSessions(targetUserId);
    await recordAudit(getKnex(), {
      actorUserId: auth.userId,
      actorEmail: auth.email,
      actorRole: 'SUPER_ADMIN',
      restaurantId: null,
      action: 'USER_SESSIONS_REVOKED_BY_ADMIN',
      targetType: 'USER',
      targetId: targetUserId,
      details: target.email || target.username || targetUserId,
    });
  }

  async verifyUserEmail(auth: AuthContext, targetUserId: string) {
    const target = await superadminRepository.findUserById(targetUserId);
    if (!target) {
      throw new AppError(404, 'Utilisateur introuvable.');
    }
    await authRepository.markUserEmailVerified(targetUserId);
    await authRepository.invalidateUnusedAuthTokens(targetUserId, 'EMAIL_VERIFY');
    await recordAudit(getKnex(), {
      actorUserId: auth.userId,
      actorEmail: auth.email,
      actorRole: 'SUPER_ADMIN',
      restaurantId: null,
      action: 'USER_EMAIL_VERIFIED_BY_ADMIN',
      targetType: 'USER',
      targetId: targetUserId,
      details: target.email || target.username || targetUserId,
    });
  }

  async triggerUserPasswordReset(
    auth: AuthContext,
    targetUserId: string,
    baseUrl?: string,
  ) {
    const target = await superadminRepository.findUserById(targetUserId);
    if (!target) {
      throw new AppError(404, 'Utilisateur introuvable.');
    }
    if (!target.email) {
      throw new AppError(
        400,
        'Ce collaborateur utilise un identifiant simple sans adresse e-mail. Modifiez son mot de passe depuis la fiche équipe du restaurant.',
      );
    }
    const rawToken = generateSecureTokenCode();
    await authRepository.invalidateUnusedAuthTokens(targetUserId, 'PASSWORD_RESET');
    await authRepository.createAuthToken({
      userId: targetUserId,
      email: target.email,
      tokenHash: hashAuthToken(rawToken),
      tokenType: 'PASSWORD_RESET',
      expiresAt: new Date(Date.now() + 30 * 60_000).toISOString(),
    });

    const cleanBase = (baseUrl || process.env.APP_URL || 'http://localhost:3000').replace(/\/+$/, '');
    const smtpConfig = await resolvePlatformSmtpConfig();
    const emailPayload = {
      to: target.email,
      fullName: target.full_name,
      type: 'PASSWORD_RESET' as const,
      actionUrl: `${cleanBase}/reinitialiser-mot-de-passe?token=${encodeURIComponent(rawToken)}`,
      tokenCode: rawToken,
      smtpConfig,
    };
    const emailResult = await sendAuthTransactionalEmail(emailPayload);
    if (emailResult.status === 'FAILED') {
      await enqueueFailedEmail({
        jobType: 'AUTH_TRANSACTIONAL',
        recipientEmail: target.email,
        subject: '[Resto’MAX] Réinitialisation de votre mot de passe',
        payload: emailPayload,
        errorMessage: emailResult.errorMessage || 'Resend API indisponible ou non configurée ; e-mail mis en file d’attente.',
      });
    }

    await recordAudit(getKnex(), {
      actorUserId: auth.userId,
      actorEmail: auth.email,
      actorRole: 'SUPER_ADMIN',
      restaurantId: null,
      action: 'ADMIN_PASSWORD_RESET_SENT',
      targetType: 'USER',
      targetId: targetUserId,
      details: target.email,
    });

    return {
      ok: true,
      emailStatus: emailResult.status,
      ...(isLocalDevEnv() &&
      !isEnvSmtpConfigured() &&
      !isSmtpAvailable(smtpConfig)
        ? { previewResetToken: rawToken }
        : {}),
    };
  }

  async createSuperAdmin(auth: AuthContext, body: Record<string, unknown>) {
    const fullName = String(body?.fullName || '').trim();
    const email = String(body?.email || '').trim().toLowerCase();
    const phone = String(body?.phone || '').trim();
    const password = String(body?.password || '');

    if (fullName.length < 2 || !email.includes('@') || password.length < 8) {
      throw new AppError(
        400,
        'Nom complet, e-mail valide et mot de passe (min. 8 caractères) requis.',
      );
    }
    if (password.trim() === 'RestoMax2026!') {
      throw new AppError(
        400,
        'Veuillez choisir un mot de passe différent du mot de passe de démonstration.',
      );
    }

    if (await superadminRepository.findUserByEmail(email)) {
      throw new AppError(409, 'Un compte avec cet e-mail existe déjà.');
    }

    const id = generateId('usr');
    await superadminRepository.createSuperAdminUser({
      id,
      email,
      passwordHash: await bcrypt.hash(password, 10),
      fullName,
      phone,
      now: new Date().toISOString(),
    });

    await recordAudit(getKnex(), {
      actorUserId: auth.userId,
      actorEmail: auth.email,
      actorRole: 'SUPER_ADMIN',
      restaurantId: null,
      action: 'SUPERADMIN_CREATED',
      targetType: 'USER',
      targetId: id,
      details: email,
    });

    return { id };
  }

  async listTicketsAndLeads(pagination?: { page?: number; pageSize?: number }) {
    return superadminRepository.findAllTicketsAndLeads({
      page: Number(pagination?.page || 1),
      pageSize: Number(pagination?.pageSize || 50),
    });
  }

  async createTicket(auth: AuthContext, body: Record<string, unknown>) {
    const subject = String(body?.subject || '').trim();
    const messageBody = String(body?.body || '').trim();
    const category = String(body?.category || 'Support & Opérations').trim();
    const priority = String(body?.priority || 'MEDIUM').toUpperCase();
    const restaurantId =
      typeof body?.restaurantId === 'string' && body.restaurantId.trim()
        ? body.restaurantId.trim()
        : null;

    if (subject.length < 3 || messageBody.length < 3) {
      throw new AppError(400, 'Sujet et message requis.');
    }
    if (!['LOW', 'MEDIUM', 'HIGH', 'URGENT'].includes(priority)) {
      throw new AppError(400, 'Priorité invalide.');
    }

    const ticketId = generateId('tkt');
    await superadminRepository.createSupportTicket({
      ticketId,
      msgId: generateId('tmsg'),
      restaurantId,
      createdByEmail: auth.email,
      author: auth.fullName,
      subject,
      category,
      priority,
      body: messageBody,
      now: new Date().toISOString(),
    });

    await recordAudit(getKnex(), {
      actorUserId: auth.userId,
      actorEmail: auth.email,
      actorRole: 'SUPER_ADMIN',
      restaurantId,
      action: 'SUPPORT_TICKET_CREATED',
      targetType: 'TICKET',
      targetId: ticketId,
      details: subject,
    });

    return { id: ticketId };
  }

  async updateLead(
    auth: AuthContext,
    leadId: string,
    body: Record<string, unknown>,
  ) {
    const lead = await superadminRepository.findLeadById(leadId);
    if (!lead) {
      throw new AppError(404, 'Prospect introuvable.');
    }
    const status = body?.status ? String(body.status).toUpperCase() : undefined;
    if (
      status &&
      !['NEW', 'CONTACTED', 'QUALIFIED', 'ARCHIVED'].includes(status)
    ) {
      throw new AppError(400, 'Statut prospect invalide.');
    }
    const adminNotes =
      typeof body?.adminNotes === 'string'
        ? body.adminNotes.slice(0, 1000)
        : undefined;

    await superadminRepository.updateLead(leadId, { status, adminNotes });
    await recordAudit(getKnex(), {
      actorUserId: auth.userId,
      actorEmail: auth.email,
      actorRole: 'SUPER_ADMIN',
      restaurantId: null,
      action: 'LEAD_UPDATED',
      targetType: 'LEAD',
      targetId: leadId,
      details: status || 'notes',
    });
  }

  async convertLeadToRestaurant(
    auth: AuthContext,
    leadId: string,
    body: Record<string, unknown>,
    baseUrl?: string,
  ) {
    const lead = await superadminRepository.findLeadById(leadId);
    if (!lead) {
      throw new AppError(404, 'Prospect introuvable.');
    }
    if (lead.converted_restaurant_id) {
      return {
        restaurantId: lead.converted_restaurant_id,
        alreadyConverted: true,
      };
    }

    const restaurantName =
      String(body?.name || lead.restaurant_name || '').trim() ||
      `Restaurant ${lead.full_name}`;
    const rawPlanCode =
      typeof body?.planCode === 'string' ? body.planCode.trim().toUpperCase() : '';
    if (!rawPlanCode) {
      throw new AppError(400, 'Sélectionnez une offre avant de convertir le prospect.');
    }
    const planCode = rawPlanCode === 'PRO' ? 'PROFESSIONNEL' : rawPlanCode;

    const created = await this.createRestaurant(
      auth,
      {
        name: restaurantName,
        city: String(body?.city || lead.city || 'Abidjan'),
        ownerName: lead.full_name,
        ownerEmail: lead.email,
        phone: lead.phone,
        planCode,
      },
      baseUrl,
    );

    await superadminRepository.updateLead(leadId, {
      status: 'CONVERTED',
      convertedRestaurantId: created.id,
    });

    await recordAudit(getKnex(), {
      actorUserId: auth.userId,
      actorEmail: auth.email,
      actorRole: 'SUPER_ADMIN',
      restaurantId: created.id,
      action: 'LEAD_CONVERTED',
      targetType: 'LEAD',
      targetId: leadId,
      details: `Converti en restaurant ${restaurantName} (${created.planCode})`,
    });

    return {
      restaurantId: created.id,
      alreadyConverted: false,
      planCode: created.planCode,
      emailStatus: created.emailStatus,
      ownerActivationRequired: true,
    };
  }

  async replyToTicket(
    auth: AuthContext,
    ticketId: string,
    body: Record<string, unknown>,
  ) {
    const { body: messageBody, status } = body || {};
    await withTransaction(async (trx) => {
      await superadminRepository.addTicketReply(
        ticketId,
        auth.fullName,
        typeof messageBody === 'string' ? messageBody : undefined,
        status ? String(status) : undefined,
        trx,
      );
      await recordAudit(trx, {
        actorUserId: auth.userId,
        actorEmail: auth.email,
        actorRole: 'SUPER_ADMIN',
        restaurantId: null,
        action: 'SUPPORT_TICKET_REPLIED',
        targetType: 'TICKET',
        targetId: ticketId,
        details: status ? `Statut: ${String(status)}` : 'Réponse support ajoutée',
      });
    });
  }

}
