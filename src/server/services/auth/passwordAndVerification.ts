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

export async function changePassword(
  auth: AuthContext,
  body: Record<string, unknown>,
): Promise<{ token: string }> {
  const { currentPassword, newPassword } = body || {};
  if (typeof newPassword !== 'string' || newPassword.length < 8) {
    throw new AppError(400, 'Nouveau mot de passe trop court (min 8).');
  }
  return withAuthRlsContext(async () => {
    const user = await authRepository.findUserPasswordHash(auth.userId);
    if (
      !user ||
      !(await bcrypt.compare(String(currentPassword || ''), user.password_hash))
    ) {
      throw new AppError(400, 'Mot de passe actuel incorrect.');
    }

    const newPasswordHash = await bcrypt.hash(newPassword, 10);
    const newTokenVersion = await withTransaction(async (trx) => {
      const nextTv = await authRepository.updateUserPasswordHash(
        auth.userId,
        newPasswordHash,
        trx,
      );
      await authRepository.revokeAllUserSessions(auth.userId, trx, {
        excludeSessionId: auth.sessionId,
        incrementTokenVersion: false,
      });
      await recordAudit(trx, {
        actorUserId: auth.userId,
        actorEmail: auth.email,
        actorRole: auth.role,
        restaurantId: auth.restaurantId,
        action: 'PASSWORD_CHANGED',
        targetType: 'USER',
        targetId: auth.userId,
      });
      return nextTv;
    });

    return {
      token: signSessionToken({
        sessionId: auth.sessionId,
        userId: auth.userId,
        tokenVersion: newTokenVersion,
      }),
    };
  });
}

export async function forgotPassword(
  body: Record<string, unknown>,
  baseUrl = '',
  clientIp = 'unknown',
) {
  const email = typeof body?.email === 'string' ? body.email.trim().toLowerCase() : '';
  if (!email || !email.includes('@')) {
    throw new AppError(400, 'Veuillez saisir une adresse e-mail valide.');
  }

  const safeIp = String(clientIp || 'unknown').trim() || 'unknown';
  const forgotRateKey = buildScopedRateLimitKey('forgot', email, safeIp);
  await consumeRateLimit(
    forgotRateKey,
    8,
    15 * 60_000,
    'Trop de demandes de réinitialisation. Patientez quelques minutes.',
  );

  const genericMessage =
    'Si un compte actif correspond à cet e-mail, un lien de réinitialisation a été généré.';

  return withAuthRlsContext(async () => {
    const user = await authRepository.findUserByEmail(email);
    if (!user || user.status !== 'ACTIVE' || !user.email) {
      return {
        ok: true,
        message: genericMessage,
        previewResetToken: null,
      };
    }

    const smtpConfig = await authRepository.resolveTransactionalSmtpConfig(user.id);
    const smtpConfigured = isSmtpAvailable(smtpConfig);

    await authRepository.invalidateUnusedAuthTokens(user.id, 'PASSWORD_RESET');
    const rawToken = generateSecureTokenCode();
    await authRepository.createAuthToken({
      userId: user.id,
      email: user.email,
      tokenHash: hashAuthToken(rawToken),
      tokenType: 'PASSWORD_RESET',
      expiresAt: new Date(Date.now() + 30 * 60000).toISOString(),
    });

    const cleanBase = (baseUrl || process.env.APP_URL || 'http://localhost:3000').replace(/\/+$/, '');
    const resetPayload = {
      to: user.email,
      fullName: user.full_name,
      type: 'PASSWORD_RESET' as const,
      actionUrl: `${cleanBase}/reinitialiser-mot-de-passe?token=${encodeURIComponent(rawToken)}`,
      tokenCode: rawToken,
      smtpConfig,
    };
    const emailResult = await sendAuthTransactionalEmail(resetPayload);
    if (emailResult.status === 'FAILED') {
      await enqueueFailedEmail({
        jobType: 'AUTH_TRANSACTIONAL',
        recipientEmail: user.email,
        subject: '[Resto’MAX] Réinitialisation de votre mot de passe',
        payload: resetPayload,
        errorMessage: emailResult.errorMessage,
      });
    }

    await recordAudit(getKnex(), {
      actorUserId: user.id,
      actorEmail: user.email,
      actorRole: 'USER',
      restaurantId: null,
      action: 'PASSWORD_RESET_REQUESTED',
      targetType: 'USER',
      targetId: user.id,
      details: `Statut e-mail: ${emailResult.status}`,
    });

    return {
      ok: true,
      message: genericMessage,
      previewResetToken:
        isLocalDevelopmentRuntime() && !smtpConfigured ? rawToken : null,
    };
  });
}

export async function validateResetToken(rawToken: string) {
  const token = typeof rawToken === 'string' ? rawToken.trim() : '';
  if (!token) {
    return { valid: false, reason: 'MISSING' as const };
  }
  return withAuthRlsContext(async () => {
    const record = await authRepository.findValidAuthToken(
      hashAuthToken(token),
      'PASSWORD_RESET',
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
    return {
      valid: true,
      expiresAt: record.expires_at,
    };
  });
}

export async function resetPassword(body: Record<string, unknown>) {
  const token = typeof body?.token === 'string' ? body.token.trim() : '';
  const newPassword =
    typeof body?.newPassword === 'string' ? body.newPassword : '';
  if (!token || newPassword.length < 8) {
    throw new AppError(
      400,
      'Code de réinitialisation valide et mot de passe (min. 8 caractères) requis.',
    );
  }

  const tokenHash = hashAuthToken(token);
  await consumeRateLimit(
    `reset-pw:${tokenHash.slice(0, 24)}`,
    10,
    15 * 60_000,
    'Trop de tentatives de réinitialisation. Veuillez demander un nouveau lien.',
  );

  await withAuthRlsContext(async () => {
    const record = await authRepository.findValidAuthToken(
      tokenHash,
      'PASSWORD_RESET',
    );
    if (
      !record ||
      record.used_at ||
      new Date(record.expires_at).getTime() < Date.now()
    ) {
      throw new AppError(400, 'Lien ou code de réinitialisation invalide ou expiré.');
    }

    const newPasswordHash = await bcrypt.hash(newPassword, 10);
    try {
      await withTransaction(async (trx) => {
        await authRepository.updateUserPasswordHash(
          record.user_id,
          newPasswordHash,
          trx,
        );
        await authRepository.markAuthTokenUsed(record.id, trx);
        await authRepository.invalidateUnusedAuthTokens(
          record.user_id,
          'PASSWORD_RESET',
          trx,
        );
        await authRepository.revokeAllUserSessions(record.user_id, trx, {
          incrementTokenVersion: false,
        });

        await recordAudit(trx, {
          actorUserId: record.user_id,
          actorEmail: record.email,
          actorRole: 'USER',
          restaurantId: null,
          action: 'PASSWORD_RESET_COMPLETED',
          targetType: 'USER',
          targetId: record.user_id,
        });
      });
    } catch (err) {
      if (err instanceof AppError) throw err;
      throw new AppError(500, 'Erreur lors de la réinitialisation.');
    }
  });
}

export async function sendVerificationEmail(auth: AuthContext, baseUrl = '') {
  return withAuthRlsContext(async () => {
    const sec = await authRepository.findUserSecurityStatus(auth.userId);
    if (!sec) {
      throw new AppError(404, 'Utilisateur introuvable.');
    }
    if (!sec.email || sec.email_verified) {
      return { ok: true, alreadyVerified: true };
    }

    const verifyRateKey = `verify-email:${auth.userId}`;
    await consumeRateLimit(
      verifyRateKey,
      6,
      15 * 60_000,
      'Trop de demandes de vérification e-mail. Patientez quelques minutes.',
    );

    await authRepository.invalidateUnusedAuthTokens(auth.userId, 'EMAIL_VERIFY');
    const rawCode = generateSecureTokenCode();
    await authRepository.createAuthToken({
      userId: auth.userId,
      email: sec.email,
      tokenHash: hashAuthToken(rawCode),
      tokenType: 'EMAIL_VERIFY',
      expiresAt: new Date(Date.now() + 24 * 3600000).toISOString(),
    });

    const cleanBase = (baseUrl || process.env.APP_URL || 'http://localhost:3000').replace(/\/+$/, '');
    const smtpConfig = await authRepository.resolveTransactionalSmtpConfig(auth.userId);
    const verifyPayload = {
      to: sec.email,
      fullName: auth.fullName,
      type: 'EMAIL_VERIFY' as const,
      actionUrl: `${cleanBase}/verifier-email?token=${encodeURIComponent(rawCode)}`,
      tokenCode: rawCode,
      smtpConfig,
    };
    const emailResult = await sendAuthTransactionalEmail(verifyPayload);
    if (emailResult.status === 'FAILED') {
      await enqueueFailedEmail({
        restaurantId: auth.restaurantId,
        jobType: 'AUTH_TRANSACTIONAL',
        recipientEmail: sec.email,
        subject: '[Resto’MAX] Vérifiez votre adresse e-mail',
        payload: verifyPayload,
        errorMessage: emailResult.errorMessage,
      });
    }

    return {
      ok: true,
      emailStatus: emailResult.status,
      ...(isLocalDevelopmentRuntime() &&
      !isEnvSmtpConfigured() &&
      !isSmtpAvailable(smtpConfig)
        ? { previewVerifyToken: rawCode }
        : {}),
    };
  });
}

export async function verifyEmail(body: Record<string, unknown>) {
  const token = typeof body?.token === 'string' ? body.token.trim() : '';
  if (!token) {
    throw new AppError(400, 'Code de vérification requis.');
  }
  return withAuthRlsContext(async () => {
    const record = await authRepository.findValidAuthToken(
      hashAuthToken(token),
      'EMAIL_VERIFY',
    );
    if (
      !record ||
      record.used_at ||
      new Date(record.expires_at).getTime() < Date.now()
    ) {
      throw new AppError(400, 'Lien ou code de vérification invalide ou expiré.');
    }

    try {
      await withTransaction(async (trx) => {
        await authRepository.markUserEmailVerified(record.user_id, trx);
        await authRepository.markAuthTokenUsed(record.id, trx);
        await authRepository.invalidateUnusedAuthTokens(
          record.user_id,
          'EMAIL_VERIFY',
          trx,
        );
        await recordAudit(trx, {
          actorUserId: record.user_id,
          actorEmail: record.email,
          actorRole: 'USER',
          restaurantId: null,
          action: 'EMAIL_VERIFIED',
          targetType: 'USER',
          targetId: record.user_id,
        });
      });
    } catch (err) {
      if (err instanceof AppError) throw err;
      throw new AppError(500, 'Erreur lors de la vérification de l’e-mail.');
    }
    return { ok: true, email: record.email };
  });
}

