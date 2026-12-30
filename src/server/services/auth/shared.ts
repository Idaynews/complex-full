import crypto from 'node:crypto';
import bcrypt from 'bcryptjs';
import { generateId, getKnex } from '../../db.ts';
import {
  applyPgRlsSettings,
  getDbClientType,
  runWithBypassRls,
  runWithSuperAdminContext,
  runWithTenantContext,
  withTransaction,
} from '../../knex.ts';
import { logStructured } from '../../logger.ts';
import {
  type AuthContext,
  recordAudit,
  resolveAuthContext,
  signSessionToken,
} from '../../auth.ts';
import { resolveEffectivePermissions } from '../../rbac.ts';
import {
  AuthRepository,
  authRepository,
} from '../../repositories/authRepository.ts';
import {
  isEnvSmtpConfigured,
  isSmtpAvailable,
  sendAuthTransactionalEmail,
} from '../mailer.ts';
import { enqueueFailedEmail } from '../emailQueueService.ts';
import { BaseService } from '../BaseService.ts';
import { AppError } from '../errors.ts';
import {
  buildScopedRateLimitKey,
  clearRateLimit,
  consumeRateLimit,
} from '../../rateLimit.ts';
import {
  isLocalDevelopmentRuntime,
  isProductionLikeRuntime,
} from '../../runtime.ts';
import type { Role } from '../../../types/index.ts';
import {
  hasPlanFeature,
  type PlanFeatureFlags,
} from '../../../shared/planFeatures.ts';
import {
  ensureOrganizationForRestaurantInTrx,
  evaluateEffectiveSubscription,
  logSaasEventInTrx,
  recordSaasNotificationInTrx,
} from '../saasBillingService.ts';


export async function resolveRestaurantPlanSummary(restaurantId: string | null): Promise<{
  planCode: string | null;
  planName: string | null;
  planFeatures: PlanFeatureFlags | null;
  subscriptionStatus?: string | null;
  subscriptionAccessAllowed?: boolean;
}> {
  if (!restaurantId) {
    return { planCode: null, planName: null, planFeatures: null };
  }
  const evaluated = await runWithBypassRls(() =>
    withTransaction(async (trx) => evaluateEffectiveSubscription(trx, restaurantId)),
  );
  return {
    planCode: evaluated.planCode,
    planName: evaluated.planName,
    planFeatures: evaluated.planFeatures,
    subscriptionStatus: evaluated.effectiveStatus,
    subscriptionAccessAllowed: evaluated.accessAllowed,
  };
}

export function hashAuthToken(raw: string): string {
  return crypto.createHash('sha256').update(raw.trim()).digest('hex');
}

export function generateSecureTokenCode(): string {
  return crypto.randomBytes(24).toString('hex');
}

export function withAuthRlsContext<T>(fn: () => T): T {
  return runWithBypassRls(fn);
}

export function withUserRlsContext<T>(
  scope: { role?: string | null; restaurantId?: string | null },
  fn: () => T,
): T {
  if (scope.role === 'SUPER_ADMIN') {
    return runWithSuperAdminContext(fn);
  }
  if (scope.restaurantId) {
    return runWithTenantContext(scope.restaurantId, fn);
  }
  return runWithBypassRls(fn);
}
