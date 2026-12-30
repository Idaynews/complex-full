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

import {
  resolveRestaurantPlanSummary,
  hashAuthToken,
  generateSecureTokenCode,
  withAuthRlsContext,
  withUserRlsContext,
} from './shared.ts';

export async function validateStaffInviteToken(
rawToken: string) {
  const token = typeof rawToken === 'string' ? rawToken.trim() : '';
  if (!token) {
    return { valid: false, reason: 'MISSING' as const };
  }
  return withAuthRlsContext(async () => {
    const record = await authRepository.findValidAuthToken(
      hashAuthToken(token),
      'STAFF_INVITE',
    );
    if (!record) {
      return { valid: false, reason: 'INVALID' as const };
    }
    if (record.used_at) {
      return { valid: false, reason: 'USED' as const };
    }
    if (new Date(record.expires_at).getTime() < Date.now()) {
      return { valid: false, reason: 'EXPIRED' as const };
    }
    const ctx = await authRepository.findStaffInviteContext(record.user_id);
    if (!ctx) {
      return { valid: false, reason: 'INVALID' as const };
    }
    return {
      valid: true,
      expiresAt: record.expires_at,
      employeeName: ctx.fullName,
      email: record.email,
      role: ctx.role,
      restaurantName: ctx.restaurantName,
    };
  });
}

export async function activateStaffAccount(
  body: Record<string, unknown>,
  userAgent: string,
) {
  const token = typeof body?.token === 'string' ? body.token.trim() : '';
  const newPassword =
    typeof body?.newPassword === 'string' ? body.newPassword : '';
  const rawPin = typeof body?.pin === 'string' ? body.pin.trim() : '';

  if (!token || newPassword.length < 8) {
    throw new AppError(
      400,
      'Jeton d’activation valide et mot de passe personnel (min. 8 caractères) requis.',
    );
  }
  if (newPassword.trim() === 'RestoMax2026!') {
    throw new AppError(
      400,
      'Ce mot de passe générique est interdit. Choisissez un mot de passe personnel.',
    );
  }
  if (rawPin && !/^\d{4,6}$/.test(rawPin)) {
    throw new AppError(400, 'Le code PIN doit contenir entre 4 et 6 chiffres.');
  }

  return withAuthRlsContext(async () => {
    const record = await authRepository.findValidAuthToken(
      hashAuthToken(token),
      'STAFF_INVITE',
    );
    if (
      !record ||
      record.used_at ||
      new Date(record.expires_at).getTime() < Date.now()
    ) {
      throw new AppError(400, 'Lien d’invitation employé invalide ou expiré.');
    }

    const ctx = await authRepository.findStaffInviteContext(record.user_id);
    if (!ctx) {
      throw new AppError(404, 'Compte employé introuvable.');
    }
    if (ctx.restaurantStatus === 'DELETED') {
      throw new AppError(403, 'Établissement supprimé.');
    }
    if (ctx.restaurantStatus === 'SUSPENDED') {
      throw new AppError(
        403,
        'Cet établissement est actuellement suspendu.',
      );
    }

    const sessionId = generateId('ses');
    const now = new Date().toISOString();
    const expiresAt = new Date(Date.now() + 7 * 86400000).toISOString();
    const passwordHash = await bcrypt.hash(newPassword, 10);
    const pinHash = rawPin ? await bcrypt.hash(rawPin, 10) : undefined;
    const effectiveRole = ctx.role as Role;

    const tokenVersion = await withTransaction(async (trx) => {
      const nextTv = await authRepository.activateStaffInviteAccount(
        {
          userId: record.user_id,
          passwordHash,
          pinHash,
        },
        trx,
      );
      await authRepository.markAuthTokenUsed(record.id, trx);
      await authRepository.invalidateUnusedAuthTokens(
        record.user_id,
        'STAFF_INVITE',
        trx,
      );
      await authRepository.createSession(
        {
          sessionId,
          userId: record.user_id,
          restaurantId: ctx.restaurantId,
          expiresAt,
          userAgent: userAgent.slice(0, 200),
          now,
        },
        trx,
      );
      await authRepository.updateLastLogin(record.user_id, now, trx);
      await recordAudit(trx, {
        actorUserId: record.user_id,
        actorEmail: ctx.email || ctx.username || record.user_id,
        actorRole: effectiveRole,
        restaurantId: ctx.restaurantId,
        action: 'STAFF_ACCOUNT_ACTIVATED',
        targetType: 'USER',
        targetId: record.user_id,
        details: `Activation compte ${ctx.fullName} (${effectiveRole})`,
      });
      return nextTv;
    });

    const sec = await authRepository.findUserSecurityStatus(record.user_id);
    const venues = await authRepository.findUserVenues(record.user_id);
    const jwtToken = signSessionToken({
      sessionId,
      userId: record.user_id,
      tokenVersion,
    });

    const planSummary = await resolveRestaurantPlanSummary(ctx.restaurantId);
    return {
      token: jwtToken,
      user: {
        id: record.user_id,
        email: ctx.email || null,
        username: ctx.username || null,
        fullName: ctx.fullName,
        phone: sec?.phone || null,
        role: effectiveRole,
        status: 'ACTIVE',
        emailVerified: true,
        hasPin: Boolean(sec?.pin_hash),
        restaurantId: ctx.restaurantId,
        restaurantName: ctx.restaurantName,
        restaurantSlug: ctx.restaurantSlug,
        restaurantLogoUrl: ctx.restaurantLogoUrl || null,
        restaurantStatus: ctx.restaurantStatus,
        planCode: planSummary.planCode,
        planName: planSummary.planName,
        planFeatures: planSummary.planFeatures,
        permissions: resolveEffectivePermissions(effectiveRole),
        venues,
      },
    };
  });
}

export async function validateOwnerActivationToken(
rawToken: string) {
  const token = typeof rawToken === 'string' ? rawToken.trim() : '';
  if (!token) {
    return { valid: false, reason: 'MISSING' as const };
  }

  return runWithBypassRls(async () => {
    const tokenHash = hashAuthToken(token);
    let tokenType: 'OWNER_INVITE' | 'EMAIL_VERIFY' = 'OWNER_INVITE';
    let record = await authRepository.findValidAuthToken(tokenHash, 'OWNER_INVITE');
    if (!record) {
      const verifyRecord = await authRepository.findValidAuthToken(
        tokenHash,
        'EMAIL_VERIFY',
      );
      if (verifyRecord) {
        record = verifyRecord;
        tokenType = 'EMAIL_VERIFY';
      }
    }

    if (!record) {
      return { valid: false, reason: 'INVALID' as const };
    }
    if (record.used_at) {
      return { valid: false, reason: 'USED' as const };
    }
    if (new Date(record.expires_at).getTime() < Date.now()) {
      return { valid: false, reason: 'EXPIRED' as const };
    }

    const ctx = await authRepository.findOwnerInviteContext(record.user_id);
    if (!ctx || ctx.restaurantStatus === 'DELETED') {
      return { valid: false, reason: 'INVALID' as const };
    }

    return {
      valid: true,
      expiresAt: record.expires_at,
      tokenType,
      ownerName: ctx.fullName,
      email: record.email || ctx.email,
      phone: ctx.phone || '',
      restaurantName: ctx.restaurantName,
      restaurantSlug: ctx.restaurantSlug,
      city: ctx.city,
      planName: ctx.planName,
      restaurantStatus: ctx.restaurantStatus,
      activationPending: Boolean(ctx.activationPending),
    };
  });
}

export async function activateOwnerAccount(
  body: Record<string, unknown>,
  userAgent: string,
) {
  const token = typeof body?.token === 'string' ? body.token.trim() : '';
  const newPassword =
    typeof body?.newPassword === 'string' ? body.newPassword : '';
  const rawPin = typeof body?.pin === 'string' ? body.pin.trim() : '';
  const ownerName =
    typeof body?.ownerName === 'string' && body.ownerName.trim().length >= 2
      ? body.ownerName.trim()
      : undefined;
  const restaurantName =
    typeof body?.restaurantName === 'string' &&
    body.restaurantName.trim().length >= 2
      ? body.restaurantName.trim()
      : undefined;
  const city =
    typeof body?.city === 'string' && body.city.trim().length >= 2
      ? body.city.trim()
      : undefined;
  const phone =
    typeof body?.phone === 'string' ? body.phone.trim() : undefined;

  if (!token || newPassword.length < 8) {
    throw new AppError(
      400,
      'Jeton d’activation valide et mot de passe personnel (min. 8 caractères) requis.',
    );
  }
  if (newPassword.trim() === 'RestoMax2026!') {
    throw new AppError(
      400,
      'Ce mot de passe générique est interdit. Choisissez un mot de passe personnel.',
    );
  }
  if (rawPin && !/^\d{4,6}$/.test(rawPin)) {
    throw new AppError(400, 'Le code PIN doit contenir entre 4 et 6 chiffres.');
  }

  const tokenHash = hashAuthToken(token);
  await consumeRateLimit(
    `owner-act:${tokenHash.slice(0, 24)}`,
    10,
    15 * 60_000,
    'Trop de tentatives d’activation. Veuillez réessayer dans quelques minutes.',
  );

  const resolved = await runWithBypassRls(async () => {
    let record = await authRepository.findValidAuthToken(
      tokenHash,
      'OWNER_INVITE',
    );
    if (!record) {
      record = await authRepository.findValidAuthToken(
        tokenHash,
        'EMAIL_VERIFY',
      );
    }
    if (
      !record ||
      record.used_at ||
      new Date(record.expires_at).getTime() < Date.now()
    ) {
      throw new AppError(
        400,
        'Lien d’activation propriétaire invalide ou expiré.',
      );
    }

    const ctx = await authRepository.findOwnerInviteContext(record.user_id);
    if (!ctx) {
      throw new AppError(
        404,
        'Aucun compte propriétaire associé à ce jeton d’activation.',
      );
    }
    return { record, ctx };
  });

  const { record, ctx } = resolved;
  if (ctx.restaurantStatus === 'DELETED') {
    throw new AppError(403, 'Établissement supprimé.');
  }
  if (ctx.restaurantStatus === 'SUSPENDED') {
    throw new AppError(
      403,
      'Cet établissement est actuellement suspendu.',
    );
  }

  const sessionId = generateId('ses');
  const now = new Date().toISOString();
  const expiresAt = new Date(Date.now() + 7 * 86400000).toISOString();
  const passwordHash = await bcrypt.hash(newPassword, 10);
  const pinHash = rawPin ? await bcrypt.hash(rawPin, 10) : undefined;

  const tokenVersion = await runWithBypassRls(() =>
    withTransaction(async (trx) => {
      const nextTv = await authRepository.activateOwnerAccount(
        {
          userId: record.user_id,
          restaurantId: ctx.restaurantId,
          passwordHash,
          pinHash,
          fullName: ownerName,
          phone,
          restaurantName,
          city,
        },
        trx,
      );
      await authRepository.markAuthTokenUsed(record.id, trx);
      await authRepository.invalidateUnusedAuthTokens(
        record.user_id,
        'OWNER_INVITE',
        trx,
      );
      await authRepository.invalidateUnusedAuthTokens(
        record.user_id,
        'EMAIL_VERIFY',
        trx,
      );
      await authRepository.invalidateUnusedAuthTokens(
        record.user_id,
        'PASSWORD_RESET',
        trx,
      );
      await authRepository.createSession(
        {
          sessionId,
          userId: record.user_id,
          restaurantId: ctx.restaurantId,
          expiresAt,
          userAgent: userAgent.slice(0, 200),
          now,
        },
        trx,
      );
      await authRepository.updateLastLogin(record.user_id, now, trx);
      await recordAudit(trx, {
        actorUserId: record.user_id,
        actorEmail: ctx.email || record.email || record.user_id,
        actorRole: 'OWNER',
        restaurantId: ctx.restaurantId,
        action: 'OWNER_ACCOUNT_ACTIVATED',
        targetType: 'USER',
        targetId: record.user_id,
        details: `Activation propriétaire ${ownerName || ctx.fullName} · ${restaurantName || ctx.restaurantName}`,
      });
      return nextTv;
    }),
  );

  const { sec, venues } = await runWithBypassRls(async () => ({
    sec: await authRepository.findUserSecurityStatus(record.user_id),
    venues: await authRepository.findUserVenues(record.user_id),
  }));

  const jwtToken = signSessionToken({
    sessionId,
    userId: record.user_id,
    tokenVersion,
  });

  const planSummary = await resolveRestaurantPlanSummary(ctx.restaurantId);
  return {
    token: jwtToken,
    user: {
      id: record.user_id,
      email: ctx.email || record.email || null,
      username: ctx.username || null,
      fullName: ownerName || ctx.fullName,
      phone: sec?.phone ?? phone ?? ctx.phone ?? null,
      role: 'OWNER' as Role,
      status: 'ACTIVE',
      emailVerified: true,
      hasPin: Boolean(sec?.pin_hash),
      restaurantId: ctx.restaurantId,
      restaurantName: restaurantName || ctx.restaurantName,
      restaurantSlug: ctx.restaurantSlug,
      restaurantLogoUrl: ctx.restaurantLogoUrl || null,
      restaurantStatus: ctx.restaurantStatus,
      planCode: planSummary.planCode,
      planName: planSummary.planName,
      planFeatures: planSummary.planFeatures,
      permissions: resolveEffectivePermissions('OWNER'),
      venues,
    },
  };
}

