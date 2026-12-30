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
export function isLocalDevEnv(): boolean {
  return process.env.NODE_ENV === 'development';
}

export const PLATFORM_SETTINGS_ALLOWED_KEYS = new Set([
  'contact_email',
  'contact_phone',
  'commercial_region',
  'default_trial_days',
  'platform_currency',
  'email_transport_mode',
  'smtp_host',
  'smtp_port',
  'smtp_secure',
  'smtp_user',
  'smtp_pass',
  'smtp_from',
  'smtp_universal_from',
  'payment_mode',
  'payment_gateway_provider',
  'payment_gateway_api_url',
  'payment_public_key',
  'payment_secret_key',
  'payment_webhook_secret',
  'maintenance_mode',
  'platform_announcement',
]);

export async function resolvePlatformSmtpConfig(
  transportOverride?: EmailTransportMode,
): Promise<SmtpRuntimeConfig> {
  const rows = await superadminRepository.findPlatformSettings();
  const map: Record<string, string> = {};
  for (const r of rows) map[r.key] = r.value;

  const port = Number(map.smtp_port || process.env.SMTP_PORT || 587);
  const host = (map.smtp_host || '').trim() || (process.env.SMTP_HOST || '').trim();
  const useDbCreds = Boolean(map.smtp_host?.trim());
  const secure =
    map.smtp_secure !== undefined && map.smtp_secure !== ''
      ? map.smtp_secure === 'true' || port === 465
      : process.env.SMTP_SECURE !== undefined
        ? process.env.SMTP_SECURE === 'true' || process.env.SMTP_SECURE === '1'
        : port === 465;

  return {
    transportMode: transportOverride || normalizeEmailTransportMode(map.email_transport_mode),
    host: host || undefined,
    port: Number.isInteger(port) && port >= 1 && port <= 65535 ? port : 587,
    secure,
    user: useDbCreds ? (map.smtp_user || '').trim() : (map.smtp_user || process.env.SMTP_USER || '').trim(),
    pass: useDbCreds ? (map.smtp_pass || '') : (map.smtp_pass || process.env.SMTP_PASS || ''),
    from: (map.smtp_from || process.env.RESEND_FROM || process.env.SMTP_FROM || '').trim(),
    universalFrom: (map.smtp_universal_from || process.env.SMTP_FROM || map.smtp_from || '').trim(),
  };
}

