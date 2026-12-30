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
import { SuperadminUsersSupportBase } from './usersSupportMethods.ts';

export class SuperadminPlatformOpsBase extends SuperadminUsersSupportBase {
  async listAuditLogs(filters?: {
    q?: string;
    action?: string;
    targetType?: string;
    restaurantId?: string;
    from?: string;
    to?: string;
    limit?: number;
    offset?: number;
  }) {
    return superadminRepository.findAuditLogs(filters);
  }

  async getPlatformSettings(): Promise<Record<string, string>> {
    const rows = await superadminRepository.findPlatformSettings();
    const secretKeys = new Set([
      'smtp_pass',
      'payment_secret_key',
      'payment_webhook_secret',
    ]);
    const settings: Record<string, string> = {};
    const stored: Record<string, string> = {};
    for (const r of rows) {
      stored[r.key] = r.value;
      if (secretKeys.has(r.key)) {
        settings[`${r.key}_configured`] = r.value.trim() ? 'true' : 'false';
      } else {
        settings[r.key] = r.value;
      }
    }

    // Populate non-secret values from env when no platform-level override exists.
    // Credentials are represented strictly by boolean configured flags.
    const envEmailDefaults: Record<string, string | undefined> = {
      smtp_host: process.env.SMTP_HOST,
      smtp_port: process.env.SMTP_PORT,
      smtp_secure: process.env.SMTP_SECURE,
      smtp_user: process.env.SMTP_USER,
      smtp_from: process.env.RESEND_FROM || process.env.SMTP_FROM,
      smtp_universal_from: process.env.SMTP_FROM,
    };
    for (const [key, value] of Object.entries(envEmailDefaults)) {
      if (!settings[key]?.trim() && value?.trim()) settings[key] = value.trim();
    }
    if (!settings.email_transport_mode?.trim()) {
      settings.email_transport_mode = 'AUTO';
    } else {
      settings.email_transport_mode = normalizeEmailTransportMode(settings.email_transport_mode);
    }

    const deliveryConfig = await resolvePlatformSmtpConfig();
    const deliveryStatus = getEmailDeliveryStatus(deliveryConfig);
    settings.smtp_pass_configured =
      settings.smtp_pass_configured === 'true' || Boolean(process.env.SMTP_PASS?.trim())
        ? 'true'
        : 'false';
    settings.smtp_config_source = deliveryStatus.source;
    settings.env_smtp_configured = deliveryStatus.configured ? 'true' : 'false';
    settings.email_relay_url_configured = deliveryStatus.relay.urlConfigured ? 'true' : 'false';
    settings.email_relay_secret_configured = deliveryStatus.relay.secretConfigured ? 'true' : 'false';
    settings.smtp_universal_configured = deliveryStatus.smtpConfigured ? 'true' : 'false';
    return settings;
  }

  async updatePlatformSettings(
    auth: AuthContext,
    updates: Record<string, unknown>,
  ) {
    const secretKeys = new Set([
      'smtp_pass',
      'payment_secret_key',
      'payment_webhook_secret',
    ]);

    const entries: Array<[string, string]> = [];
    for (const [k, v] of Object.entries(updates || {})) {
      if (
        !PLATFORM_SETTINGS_ALLOWED_KEYS.has(k) ||
        (typeof v !== 'string' && typeof v !== 'number' && typeof v !== 'boolean')
      ) {
        continue;
      }
      const trimmed = String(v).trim();
      if (secretKeys.has(k) && !trimmed) continue;

      if (
        k === 'email_transport_mode' &&
        !['AUTO', 'RESEND_RELAY', 'SMTP'].includes(trimmed.toUpperCase())
      ) {
        throw new AppError(400, 'Mode d’envoi e-mail invalide (AUTO, RESEND_RELAY ou SMTP).');
      }
      if ((k === 'smtp_from' || k === 'smtp_universal_from') && /[\r\n]/.test(trimmed)) {
        throw new AppError(400, 'Adresse d’expédition invalide (retours à la ligne interdits).');
      }
      if (k === 'smtp_host' && trimmed && isDisallowedInternalHost(trimmed)) {
        throw new AppError(
          400,
          'Hôte SMTP non autorisé (adresses locales ou métadonnées bloquées).',
        );
      }
      if (k === 'smtp_port' && trimmed) {
        const port = Number(trimmed);
        if (!Number.isInteger(port) || port < 1 || port > 65535) {
          throw new AppError(400, 'Port SMTP invalide (1–65535).');
        }
      }
      if (k === 'payment_mode' && !['TEST', 'LIVE'].includes(trimmed.toUpperCase())) {
        throw new AppError(400, 'Mode passerelle de paiement invalide (TEST ou LIVE).');
      }
      if (
        k === 'payment_gateway_provider' &&
        trimmed &&
        !['UNIVERSAL_API', 'STRIPE', 'CINETPAY', 'FEDAPAY', 'CUSTOM_HOSTED'].includes(
          trimmed.toUpperCase(),
        )
      ) {
        throw new AppError(400, 'Fournisseur de passerelle de paiement invalide.');
      }
      if (k === 'payment_gateway_api_url' && trimmed) {
        const check = await validateGatewayApiUrl(trimmed);
        if (!check.ok) {
          throw new AppError(
            400,
            'reason' in check ? check.reason : 'URL de passerelle de paiement invalide.',
          );
        }
      }
      if (k === 'maintenance_mode' && !['true', 'false'].includes(trimmed.toLowerCase())) {
        throw new AppError(400, 'Valeur mode maintenance invalide.');
      }
      if (k === 'default_trial_days' && trimmed) {
        const d = Number(trimmed);
        if (!Number.isInteger(d) || d < 1 || d > 365) {
          throw new AppError(400, 'Durée d’essai invalide (1–365 jours).');
        }
      }

      entries.push([
        k,
        k === 'payment_mode' || k === 'email_transport_mode'
          ? trimmed.toUpperCase()
          : k === 'payment_gateway_provider'
            ? normalizePaymentProvider(trimmed)
            : k === 'maintenance_mode' || k === 'smtp_secure'
              ? trimmed.toLowerCase()
              : trimmed,
      ]);
    }

    await superadminRepository.upsertPlatformSettings(entries);
    await recordAudit(getKnex(), {
      actorUserId: auth.userId,
      actorEmail: auth.email,
      actorRole: 'SUPER_ADMIN',
      restaurantId: null,
      action: 'PLATFORM_SETTINGS_UPDATED',
      targetType: 'SETTINGS',
      targetId: 'global',
    });
  }

  async testPlatformSmtp(auth: AuthContext, body: Record<string, unknown>) {
    const rawRecipient =
      typeof body?.recipient === 'string' && body.recipient.includes('@')
        ? body.recipient.trim().toLowerCase()
        : auth.email;
    const requestedTransport =
      typeof body?.transport === 'string' &&
      ['AUTO', 'RESEND_RELAY', 'SMTP'].includes(body.transport.toUpperCase())
        ? (body.transport.toUpperCase() as EmailTransportMode)
        : undefined;

    const smtpConfig = await resolvePlatformSmtpConfig(requestedTransport);

    return sendSmtpTestEmail({
      restaurantName: "Plateforme Resto'MAX",
      recipients: [rawRecipient],
      smtpConfig,
    });
  }

  async verifyAuditChain(options?: {
    scope?: 'ALL' | 'TENANT' | 'PLATFORM';
    restaurantId?: string;
  }) {
    return verifyAuditChain({
      scope: options?.scope,
      restaurantId: options?.restaurantId,
    });
  }

  async getObservabilitySnapshot() {
    const snapshot = await getDistributedObservabilitySnapshot();
    return {
      ...snapshot,
      websocket: getWebSocketStats(),
    };
  }

  async flushObservabilityMetrics(auth: AuthContext) {
    const result = await flushObservabilityMetrics();
    await recordAudit(getKnex(), {
      actorUserId: auth.userId,
      actorEmail: auth.email,
      actorRole: 'SUPER_ADMIN',
      restaurantId: null,
      action: 'OBSERVABILITY_FLUSHED',
      targetType: 'OBSERVABILITY',
      targetId: 'global',
      details: `sentry=${result.sentry.sent} otlp=${result.otlp.sent}`,
    });
    return result;
  }

  async listCronRuns(limit = 30) {
    return listRecentCronRuns(limit);
  }

  async runCronNow(auth: AuthContext, forceRetryDue = false) {
    const result = await runScheduledJobs('MANUAL', { forceRetryDue });
    await recordAudit(getKnex(), {
      actorUserId: auth.userId,
      actorEmail: auth.email,
      actorRole: 'SUPER_ADMIN',
      restaurantId: null,
      action: 'CRON_MANUAL_RUN',
      targetType: 'CRON',
      targetId: result.runId,
      details: `durationMs=${result.durationMs}`,
    });
    return result;
  }

  async runDiagnostic(options?: { probeNetwork?: boolean }) {
    return runPlatformDiagnostic(options);
  }

  async runIntegrityTests(auth: AuthContext, options?: { restaurantId?: string }) {
    return runIntegrityTestSuite(auth, {
      scope: 'PLATFORM',
      restaurantId: options?.restaurantId,
    });
  }
}
