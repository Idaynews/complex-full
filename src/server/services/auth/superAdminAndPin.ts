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

export async function getSuperAdminActivationStatus(
) {
  const state = await runWithBypassRls(() =>
    authRepository.getSuperAdminBootstrapState(),
  );
  const isProd = isProductionLikeRuntime();
  const locked =
    state.hasLockedFlag ||
    (isProd
      ? state.activeSuperAdmins > 0
      : state.activeSuperAdmins > 0 && !state.onlyDemoSeeded);

  let mode:
    | 'LOCKED'
    | 'FIRST_BOOTSTRAP'
    | 'PENDING_INVITE'
    | 'DEV_INITIAL_CLAIM' = 'LOCKED';
  if (!locked) {
    if (state.pendingSuperAdmin) {
      mode = 'PENDING_INVITE';
    } else if (state.onlyDemoSeeded && !isProd) {
      mode = 'DEV_INITIAL_CLAIM';
    } else {
      mode = 'FIRST_BOOTSTRAP';
    }
  }

  const bootstrapSecretRequired = isProductionLikeRuntime() || Boolean(
    process.env.SUPERADMIN_BOOTSTRAP_SECRET?.trim(),
  );

  return {
    eligible: mode !== 'LOCKED',
    locked: mode === 'LOCKED',
    mode,
    bootstrapSecretRequired,
    lockedAt: state.lockedAt,
    hasDemoAccount: state.onlyDemoSeeded,
    pendingSuperAdmin: state.pendingSuperAdmin
      ? {
          fullName: state.pendingSuperAdmin.fullName,
          email: state.pendingSuperAdmin.email,
        }
      : null,
  };
}

export async function validateSuperAdminActivationToken(rawToken: string) {
  const token = typeof rawToken === 'string' ? rawToken.trim() : '';
  if (!token) {
    return { valid: false, reason: 'MISSING' as const };
  }

  return runWithBypassRls(async () => {
    const record = await authRepository.findValidAuthToken(
      hashAuthToken(token),
      'SUPERADMIN_BOOTSTRAP',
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

    const ctx = await authRepository.findSuperAdminInviteContext(record.user_id);
    if (!ctx || (ctx.status !== 'ACTIVE' && !ctx.activation_pending)) {
      return { valid: false, reason: 'INVALID' as const };
    }

    return {
      valid: true,
      expiresAt: record.expires_at,
      fullName: ctx.full_name,
      email: record.email || ctx.email,
    };
  });
}

export async function bootstrapFirstSuperAdmin(
  body: Record<string, unknown>,
  userAgent: string,
  clientIp = 'unknown',
) {
  const fullName =
    typeof body?.fullName === 'string' ? body.fullName.trim() : '';
  const email =
    typeof body?.email === 'string' ? body.email.trim().toLowerCase() : '';
  const phone =
    typeof body?.phone === 'string' ? body.phone.trim() : '';
  const password =
    typeof body?.password === 'string' ? body.password : '';
  const providedSecret =
    typeof body?.bootstrapSecret === 'string'
      ? body.bootstrapSecret.trim()
      : '';
  const disableDemoSuperAdmin = Boolean(body?.disableDemoSuperAdmin);

  await consumeRateLimit(
    buildScopedRateLimitKey('sa-bootstrap', clientIp),
    10,
    15 * 60_000,
    'Trop de tentatives d’initialisation Super-Admin. Patientez quelques minutes.',
  );

  if (fullName.length < 2 || !email.includes('@') || password.length < 10) {
    throw new AppError(
      400,
      'Nom complet, adresse e-mail valide et mot de passe (min. 10 caractères) requis.',
    );
  }
  if (password.trim() === 'RestoMax2026!') {
    throw new AppError(
      400,
      'Le mot de passe de démonstration est interdit pour le compte Super-Admin.',
    );
  }

  const expectedSecret = process.env.SUPERADMIN_BOOTSTRAP_SECRET?.trim();
  if (isProductionLikeRuntime() && (!expectedSecret || expectedSecret.length < 32)) {
    throw new AppError(503, 'Initialisation Super-Admin indisponible : secret serveur absent ou trop court.');
  }
  if (expectedSecret) {
    const a = crypto.createHash('sha256').update(providedSecret).digest();
    const b = crypto.createHash('sha256').update(expectedSecret).digest();
    if (!providedSecret || !crypto.timingSafeEqual(a, b)) {
      throw new AppError(
        403,
        'Clé d’initialisation Super-Admin invalide ou manquante.',
      );
    }
  }

  const userId = generateId('usr');
  const sessionId = generateId('ses');
  const now = new Date().toISOString();
  const expiresAt = new Date(Date.now() + 7 * 86400000).toISOString();
  const passwordHash = await bcrypt.hash(password, 10);
  const isProd = isProductionLikeRuntime();

  await runWithBypassRls(() =>
    withTransaction(async (trx) => {
      const state = await authRepository.getSuperAdminBootstrapState(trx);
      const locked =
        state.hasLockedFlag ||
        (isProd
          ? state.activeSuperAdmins > 0
          : state.activeSuperAdmins > 0 && !state.onlyDemoSeeded);
      if (locked) {
        throw new AppError(
          409,
          'Le premier compte Super-Administrateur a déjà été activé et verrouillé.',
        );
      }

      const existing = await authRepository.findUserByEmail(email, trx);
      if (existing) {
        throw new AppError(
          409,
          'Un compte utilisateur existe déjà avec cette adresse e-mail.',
        );
      }

      await authRepository.createFirstSuperAdminAndLock(
        {
          id: userId,
          email,
          passwordHash,
          fullName,
          phone,
          now,
          disableDemoSuperAdmin:
            !isProd && state.onlyDemoSeeded && disableDemoSuperAdmin,
        },
        trx,
      );

      await authRepository.createSession(
        {
          sessionId,
          userId,
          restaurantId: null,
          expiresAt,
          userAgent: userAgent.slice(0, 200),
          now,
        },
        trx,
      );
      await authRepository.updateLastLogin(userId, now, trx);
      await recordAudit(trx, {
        actorUserId: userId,
        actorEmail: email,
        actorRole: 'SUPER_ADMIN',
        restaurantId: null,
        action: 'FIRST_SUPERADMIN_ACTIVATED',
        targetType: 'USER',
        targetId: userId,
        details: `Initialisation premier Super-Admin (${fullName})`,
      });
    }),
  );

  const jwtToken = signSessionToken({
    sessionId,
    userId,
    tokenVersion: 1,
  });

  return {
    token: jwtToken,
    user: {
      id: userId,
      email,
      username: null,
      fullName,
      phone: phone || null,
      role: 'SUPER_ADMIN' as Role,
      status: 'ACTIVE',
      emailVerified: true,
      hasPin: false,
      restaurantId: null,
      restaurantName: null,
      restaurantSlug: null,
      restaurantLogoUrl: null,
      restaurantStatus: null,
      permissions: resolveEffectivePermissions('SUPER_ADMIN'),
      venues: [],
    },
  };
}

export async function activateSuperAdminByToken(
  body: Record<string, unknown>,
  userAgent: string,
) {
  const token = typeof body?.token === 'string' ? body.token.trim() : '';
  const newPassword =
    typeof body?.newPassword === 'string' ? body.newPassword : '';
  const fullName =
    typeof body?.fullName === 'string' && body.fullName.trim().length >= 2
      ? body.fullName.trim()
      : undefined;
  const phone =
    typeof body?.phone === 'string' ? body.phone.trim() : undefined;

  if (!token || newPassword.length < 10) {
    throw new AppError(
      400,
      'Jeton d’activation valide et mot de passe Super-Admin (min. 10 caractères) requis.',
    );
  }
  if (newPassword.trim() === 'RestoMax2026!') {
    throw new AppError(
      400,
      'Le mot de passe générique est interdit pour le compte Super-Admin.',
    );
  }

  const tokenHash = hashAuthToken(token);
  await consumeRateLimit(
    `sa-token:${tokenHash.slice(0, 24)}`,
    10,
    15 * 60_000,
    'Trop de tentatives d’activation Super-Admin. Patientez quelques minutes.',
  );

  const sessionId = generateId('ses');
  const now = new Date().toISOString();
  const expiresAt = new Date(Date.now() + 7 * 86400000).toISOString();
  const passwordHash = await bcrypt.hash(newPassword, 10);

  const result = await runWithBypassRls(() =>
    withTransaction(async (trx) => {
      const record = await authRepository.findValidAuthToken(
        tokenHash,
        'SUPERADMIN_BOOTSTRAP',
        trx,
      );
      if (
        !record ||
        record.used_at ||
        new Date(record.expires_at).getTime() < Date.now()
      ) {
        throw new AppError(
          400,
          'Lien d’activation Super-Admin invalide ou expiré.',
        );
      }

      const ctx = await authRepository.findSuperAdminInviteContext(
        record.user_id,
        trx,
      );
      if (!ctx || (ctx.status !== 'ACTIVE' && !ctx.activation_pending)) {
        throw new AppError(
          404,
          'Compte Super-Admin introuvable ou révoqué.',
        );
      }

      const nextTv = await authRepository.activateSuperAdminTokenAccount(
        {
          userId: record.user_id,
          passwordHash,
          fullName,
          phone,
        },
        trx,
      );
      await authRepository.markAuthTokenUsed(record.id, trx);
      await authRepository.invalidateUnusedAuthTokens(
        record.user_id,
        'SUPERADMIN_BOOTSTRAP',
        trx,
      );
      await authRepository.createSession(
        {
          sessionId,
          userId: record.user_id,
          restaurantId: null,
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
        actorRole: 'SUPER_ADMIN',
        restaurantId: null,
        action: 'SUPERADMIN_ACCOUNT_ACTIVATED',
        targetType: 'USER',
        targetId: record.user_id,
        details: `Activation Super-Admin ${fullName || ctx.full_name}`,
      });

      return {
        tokenVersion: nextTv,
        userId: record.user_id,
        email: ctx.email || record.email || null,
        fullName: fullName || ctx.full_name,
        phone: phone ?? ctx.phone ?? null,
      };
    }),
  );

  const jwtToken = signSessionToken({
    sessionId,
    userId: result.userId,
    tokenVersion: result.tokenVersion,
  });

  return {
    token: jwtToken,
    user: {
      id: result.userId,
      email: result.email,
      username: null,
      fullName: result.fullName,
      phone: result.phone,
      role: 'SUPER_ADMIN' as Role,
      status: 'ACTIVE',
      emailVerified: true,
      hasPin: false,
      restaurantId: null,
      restaurantName: null,
      restaurantSlug: null,
      restaurantLogoUrl: null,
      restaurantStatus: null,
      permissions: resolveEffectivePermissions('SUPER_ADMIN'),
      venues: [],
    },
  };
}

export async function setPin(
auth: AuthContext, body: Record<string, unknown>) {
  const { currentPassword, pin } = body || {};
  const cleanPin = typeof pin === 'string' ? pin.trim() : '';
  if (!/^\d{4,6}$/.test(cleanPin)) {
    throw new AppError(
      400,
      'Le code PIN doit contenir entre 4 et 6 chiffres.',
    );
  }

  await withUserRlsContext(
    { role: auth.role, restaurantId: auth.restaurantId },
    async () => {
      const user = await withAuthRlsContext(() =>
        authRepository.findUserPasswordHash(auth.userId),
      );
      if (
        !user ||
        !(await bcrypt.compare(String(currentPassword || ''), user.password_hash))
      ) {
        throw new AppError(400, 'Mot de passe actuel incorrect.');
      }

      const newPinHash = await bcrypt.hash(cleanPin, 10);
      await withAuthRlsContext(() =>
        authRepository.updateUserPinHash(auth.userId, newPinHash),
      );
      await recordAudit(getKnex(), {
        actorUserId: auth.userId,
        actorEmail: auth.email,
        actorRole: auth.role,
        restaurantId: auth.restaurantId,
        action: 'USER_PIN_UPDATED',
        targetType: 'USER',
        targetId: auth.userId,
      });
    },
  );
}

export async function pinLogin(
  body: Record<string, unknown>,
  userAgent: string,
  activeRestaurantId?: string | null,
  options?: { allowedRoles?: Role[] },
) {
  const requestedRestaurantId =
    typeof body?.restaurantId === 'string' && body.restaurantId.trim()
      ? body.restaurantId.trim()
      : '';
  if (
    activeRestaurantId &&
    requestedRestaurantId &&
    requestedRestaurantId !== activeRestaurantId
  ) {
    throw new AppError(
      403,
      'Accès interdit : bascule PIN limitée à votre établissement actif.',
    );
  }
  const restaurantId = activeRestaurantId || requestedRestaurantId;
  const userId = typeof body?.userId === 'string' ? body.userId.trim() : '';
  const pin = typeof body?.pin === 'string' ? body.pin.trim() : '';

  if (!restaurantId || !userId || !/^\d{4,6}$/.test(pin)) {
    throw new AppError(
      400,
      'Établissement, membre et code PIN (4 à 6 chiffres) requis.',
    );
  }

  const pinRateKey = `pin:${restaurantId}:${userId}`;
  await consumeRateLimit(
    pinRateKey,
    10,
    15 * 60_000,
    'Trop de codes PIN erronés. Patientez 15 minutes ou utilisez votre mot de passe.',
  );

  return runWithTenantContext(restaurantId, async () => {
    const member = await withAuthRlsContext(() =>
      authRepository.findMemberForPinLogin(restaurantId, userId),
    );
    if (!member || !member.pin_hash || !(await bcrypt.compare(pin, member.pin_hash))) {
      throw new AppError(401, 'Code PIN invalide.');
    }
    await clearRateLimit(pinRateKey);

    if (member.activation_pending) {
      throw new AppError(
        403,
        'Votre compte employé est en attente d’activation. Ouvrez le lien d’invitation reçu pour définir votre mot de passe.',
      );
    }

    if (member.user_status !== 'ACTIVE' || member.member_status !== 'ACTIVE') {
      throw new AppError(403, 'Ce compte est suspendu ou révoqué.');
    }
    if (member.deleted_at || member.restaurant_status === 'DELETED') {
      throw new AppError(403, 'Établissement supprimé.');
    }
    if (member.restaurant_status === 'SUSPENDED') {
      throw new AppError(403, 'Établissement suspendu.');
    }

    const effectiveRole = member.role as Role;
    let customPerms: string[] = [];
    try {
      customPerms = JSON.parse(String(member.custom_permissions_json || '[]'));
    } catch {
      customPerms = [];
    }

    const resolvedPermissions = resolveEffectivePermissions(
      effectiveRole,
      customPerms as never[],
    );

    if (
      options?.allowedRoles &&
      (!options.allowedRoles.includes(effectiveRole) ||
        !resolvedPermissions.includes('pos:use'))
    ) {
      throw new AppError(
        403,
        'Seuls les serveurs, caissiers et responsables habilités peuvent basculer sur le terminal POS.',
      );
    }

    const sessionId = generateId('ses');
    const now = new Date().toISOString();
    const expiresAt = new Date(Date.now() + 7 * 86400000).toISOString();

    await withTransaction(async (trx) => {
      await authRepository.createSession(
        {
          sessionId,
          userId: member.user_id,
          restaurantId: member.restaurant_id,
          expiresAt,
          userAgent: userAgent.slice(0, 200),
          now,
        },
        trx,
      );
      await authRepository.updateLastLogin(member.user_id, now, trx);
      await recordAudit(trx, {
        actorUserId: member.user_id,
        actorEmail: member.email || member.username || member.user_id,
        actorRole: effectiveRole,
        restaurantId: member.restaurant_id,
        action: 'USER_PIN_LOGIN',
        targetType: 'SESSION',
        targetId: sessionId,
        details: 'Bascule rapide par code PIN',
      });
    });

    const token = signSessionToken({
      sessionId,
      userId: member.user_id,
      tokenVersion: Number(member.token_version ?? 1),
    });
    const venues = await withAuthRlsContext(() =>
      authRepository.findUserVenues(member.user_id),
    );
    const planSummary = await resolveRestaurantPlanSummary(member.restaurant_id);
    return {
      token,
      user: {
        id: member.user_id,
        email: member.email || null,
        username: member.username || null,
        fullName: member.full_name,
        phone: member.phone,
        role: effectiveRole,
        status: member.user_status,
        emailVerified: member.email ? Boolean(member.email_verified) : true,
        hasPin: true,
        restaurantId: member.restaurant_id,
        restaurantName: member.restaurant_name,
        restaurantSlug: member.restaurant_slug,
        restaurantLogoUrl: member.restaurant_logo_url || null,
        restaurantStatus: member.restaurant_status,
        planCode: planSummary.planCode,
        planName: planSummary.planName,
        planFeatures: planSummary.planFeatures,
        permissions: resolvedPermissions,
        venues,
      },
    };
  });
}

/**
 * Procédure idempotente de création du premier Super-Admin lors du déploiement.
 * Si un Super-Admin réel existe déjà ou si l'initialisation est verrouillée,
 * aucune modification n'est effectuée.
 */
export async function ensureFirstSuperAdminAtDeploy(options?: {
  email?: string;
  password?: string;
  fullName?: string;
  phone?: string;
}): Promise<
  | { status: 'CREATED'; userId: string; email: string }
  | {
      status: 'ALREADY_INITIALIZED';
      reason: 'LOCKED' | 'ACTIVE_SUPERADMIN' | 'PENDING_INVITE' | 'EXISTING_SUPERADMIN';
    }
  | { status: 'SKIPPED_NOT_CONFIGURED' }
> {
  const rawEmail = (
    options?.email ??
    process.env.SUPERADMIN_INIT_EMAIL ??
    ''
  )
    .trim()
    .toLowerCase();
  const rawPassword =
    options?.password ?? process.env.SUPERADMIN_INIT_PASSWORD ?? '';
  const rawFullName = (
    options?.fullName ??
    process.env.SUPERADMIN_INIT_FULL_NAME ??
    ''
  ).trim();
  const rawPhone = (
    options?.phone ??
    process.env.SUPERADMIN_INIT_PHONE ??
    ''
  ).trim();

  const isProd = isProductionLikeRuntime();

  return runWithBypassRls(() =>
    withTransaction(async (trx) => {
      await applyPgRlsSettings(trx, {
        tenantId: null,
        globalRole: null,
        bypassRls: true,
      });
      if (getDbClientType(trx) === 'pg') {
        await trx.raw('SELECT pg_advisory_xact_lock(918273645)');
      }

      const state = await authRepository.getSuperAdminBootstrapState(trx);
      if (state.hasLockedFlag) {
        return { status: 'ALREADY_INITIALIZED', reason: 'LOCKED' };
      }
      if (state.pendingSuperAdmin) {
        return { status: 'ALREADY_INITIALIZED', reason: 'PENDING_INVITE' };
      }
      if (
        isProd
          ? state.activeSuperAdmins > 0
          : state.activeSuperAdmins > 0 && !state.onlyDemoSeeded
      ) {
        return { status: 'ALREADY_INITIALIZED', reason: 'ACTIVE_SUPERADMIN' };
      }
      if (state.nonDemoSuperAdmins > 0) {
        return { status: 'ALREADY_INITIALIZED', reason: 'EXISTING_SUPERADMIN' };
      }

      const hasEmail = rawEmail.length > 0;
      const hasPassword = rawPassword.length > 0;
      if (!hasEmail && !hasPassword) {
        return { status: 'SKIPPED_NOT_CONFIGURED' };
      }
      if (!hasEmail || !hasPassword) {
        throw new AppError(
          400,
          'Configuration Super-Admin de déploiement incomplète : définissez SUPERADMIN_INIT_EMAIL et SUPERADMIN_INIT_PASSWORD ensemble.',
        );
      }

      if (
        rawEmail.length > 160 ||
        !/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(rawEmail)
      ) {
        throw new AppError(
          400,
          'SUPERADMIN_INIT_EMAIL doit être une adresse e-mail valide.',
        );
      }

      const fullName = rawFullName || 'Super-Administrateur Resto’MAX';
      if (fullName.length < 2 || fullName.length > 120) {
        throw new AppError(
          400,
          'SUPERADMIN_INIT_FULL_NAME doit contenir entre 2 et 120 caractères.',
        );
      }

      if (rawPassword.trim() === 'RestoMax2026!') {
        throw new AppError(
          400,
          'Le mot de passe de démonstration est interdit pour SUPERADMIN_INIT_PASSWORD.',
        );
      }

      const minPasswordLen = isProd ? 12 : 10;
      if (rawPassword.length < minPasswordLen) {
        throw new AppError(
          400,
          `SUPERADMIN_INIT_PASSWORD doit contenir au moins ${minPasswordLen} caractères.`,
        );
      }

      const existingUser = await authRepository.findUserByEmail(rawEmail, trx);
      if (existingUser) {
        throw new AppError(
          409,
          'Impossible de créer le Super-Admin : un compte utilisateur existe déjà avec cette adresse e-mail.',
        );
      }

      const userId = generateId('usr');
      const now = new Date().toISOString();
      const passwordHash = await bcrypt.hash(rawPassword, 10);

      await authRepository.createFirstSuperAdminAndLock(
        {
          id: userId,
          email: rawEmail,
          passwordHash,
          fullName,
          phone: rawPhone,
          now,
          disableDemoSuperAdmin: state.onlyDemoSeeded,
        },
        trx,
      );

      await recordAudit(trx, {
        actorUserId: userId,
        actorEmail: rawEmail,
        actorRole: 'SUPER_ADMIN',
        restaurantId: null,
        action: 'FIRST_SUPERADMIN_PROVISIONED_AT_DEPLOY',
        targetType: 'USER',
        targetId: userId,
        details: `Création automatique du premier Super-Admin au déploiement (${fullName})`,
      });

      return { status: 'CREATED', userId, email: rawEmail };
    }),
  );
}

