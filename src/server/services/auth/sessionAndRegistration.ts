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

export async function login(
  body: Record<string, unknown>,
  userAgent: string,
  clientIp = 'unknown',
) {
  const rawIdentifier =
    typeof body?.identifier === 'string' && body.identifier.trim()
      ? body.identifier
      : typeof body?.email === 'string' && body.email.trim()
        ? body.email
        : typeof body?.username === 'string' && body.username.trim()
          ? body.username
          : null;
  const { password } = body || {};
  if (typeof rawIdentifier !== 'string' || typeof password !== 'string') {
    throw new AppError(400, 'Identifiant et mot de passe requis.');
  }

  const normalizedIdentifier = rawIdentifier.trim().toLowerCase();
  const safeIp = String(clientIp || 'unknown').trim() || 'unknown';
  const loginRateKey = buildScopedRateLimitKey('login', normalizedIdentifier, safeIp);
  await consumeRateLimit(
    loginRateKey,
    15,
    15 * 60_000,
    'Trop de tentatives de connexion. Réessayez dans quelques minutes.',
  );

  const user = await runWithBypassRls(() =>
    authRepository.findUserByIdentifier(normalizedIdentifier),
  );
  const passwordMatches = user
    ? await bcrypt.compare(password, user.password_hash)
    : false;
  if (!user || !passwordMatches) {
    // Diagnostic sans donnée sensible : ne jamais journaliser email, mot de passe ou hash.
    logStructured('warn', 'auth.login_credentials_rejected', {
      accountFound: Boolean(user),
      passwordMatches,
      hashFormatValid: Boolean(
        user &&
        /^\$2[aby]\$\d{2}\$/.test(user.password_hash) &&
        user.password_hash.length === 60,
      ),
    });
    throw new AppError(401, 'Identifiants incorrects.');
  }
  await clearRateLimit(loginRateKey);

  if (user.activation_pending) {
    throw new AppError(
      403,
      'Votre compte employé est en attente d’activation. Ouvrez le lien d’invitation reçu pour définir votre mot de passe.',
    );
  }

  if (user.status !== 'ACTIVE') {
    throw new AppError(403, 'Ce compte utilisateur est suspendu ou révoqué.');
  }

  let restaurantId: string | null = null;
  let restaurantName: string | null = null;
  let restaurantSlug: string | null = null;
  let restaurantLogoUrl: string | null = null;
  let restaurantStatus: string | null = null;
  let effectiveRole: Role = 'OWNER';
  let customPerms: string[] = [];

  if (user.global_role === 'SUPER_ADMIN') {
    effectiveRole = 'SUPER_ADMIN';
  } else {
    const member = await runWithBypassRls(() =>
      authRepository.findPrimaryMembershipForUser(user.id),
    );
    if (!member || member.member_status !== 'ACTIVE') {
      throw new AppError(403, 'Aucun accès actif à un restaurant.');
    }
    if (member.deleted_at || member.restaurant_status === 'DELETED') {
      throw new AppError(403, 'Établissement supprimé.');
    }
    if (member.restaurant_status === 'SUSPENDED') {
      throw new AppError(
        403,
        'Votre établissement est temporairement suspendu. Contactez le support Resto’MAX.',
      );
    }

    restaurantId = String(member.restaurant_id);
    restaurantName = String(member.restaurant_name);
    restaurantSlug = String(member.restaurant_slug);
    restaurantLogoUrl = member.restaurant_logo_url
      ? String(member.restaurant_logo_url)
      : null;
    restaurantStatus = String(member.restaurant_status);
    effectiveRole = member.role as Role;
    try {
      customPerms = JSON.parse(String(member.custom_permissions_json || '[]'));
    } catch {
      customPerms = [];
    }
  }

  const sessionId = generateId('ses');
  const now = new Date().toISOString();
  const expiresAt = new Date(Date.now() + 7 * 86400000).toISOString();

  const persistLogin = () =>
    withTransaction(async (trx) => {
      await authRepository.createSession(
        {
          sessionId,
          userId: user.id,
          restaurantId,
          expiresAt,
          userAgent: userAgent.slice(0, 200),
          now,
        },
        trx,
      );
      await authRepository.updateLastLogin(user.id, now, trx);
      await recordAudit(trx, {
        actorUserId: user.id,
        actorEmail: user.email || user.username || user.id,
        actorRole: effectiveRole,
        restaurantId,
        action: 'USER_LOGIN',
        targetType: 'SESSION',
        targetId: sessionId,
        details: 'Connexion réussie',
      });
    });
  if (effectiveRole === 'SUPER_ADMIN') {
    await runWithSuperAdminContext(persistLogin);
  } else {
    await runWithTenantContext(restaurantId!, persistLogin);
  }

  const token = signSessionToken({
    sessionId,
    userId: user.id,
    tokenVersion: Number(user.token_version ?? 1),
  });
  const venues =
    effectiveRole === 'SUPER_ADMIN'
      ? []
      : await runWithTenantContext(restaurantId!, () =>
          authRepository.findUserVenues(user.id),
        );

  const planSummary =
    effectiveRole === 'SUPER_ADMIN'
      ? { planCode: null, planName: null, planFeatures: null }
      : await resolveRestaurantPlanSummary(restaurantId);

  return {
    token,
    user: {
      id: user.id,
      email: user.email || null,
      username: user.username || null,
      fullName: user.full_name,
      phone: user.phone,
      role: effectiveRole,
      status: user.status,
      emailVerified: user.email ? Boolean(user.email_verified) : true,
      hasPin: Boolean(user.pin_hash),
      restaurantId,
      restaurantName,
      restaurantSlug,
      restaurantLogoUrl,
      restaurantStatus,
      planCode: planSummary.planCode,
      planName: planSummary.planName,
      planFeatures: planSummary.planFeatures,
      permissions: resolveEffectivePermissions(
        effectiveRole,
        customPerms as never[],
      ),
      venues,
    },
  };
}

export async function registerRestaurant(
  body: Record<string, unknown>,
  userAgent: string,
  baseUrl = '',
) {
  const {
    restaurantName,
    city,
    ownerName,
    email,
    phone,
    password,
    planCode,
  } = body || {};

  if (
    typeof restaurantName !== 'string' ||
    restaurantName.trim().length < 2 ||
    typeof ownerName !== 'string' ||
    ownerName.trim().length < 2 ||
    typeof email !== 'string' ||
    !email.includes('@') ||
    typeof password !== 'string' ||
    password.length < 8
  ) {
    throw new AppError(
      400,
      'Veuillez fournir le nom du restaurant, votre nom, un email valide et un mot de passe (min. 8 caractères).',
    );
  }

  const normalizedPlanCode =
    typeof planCode === 'string' ? planCode.trim().toUpperCase() : '';
  if (!normalizedPlanCode) {
    throw new AppError(400, 'Veuillez sélectionner une offre valide.');
  }

  const normalizedEmail = email.trim().toLowerCase();
  const existing = await runWithBypassRls(() =>
    authRepository.findUserByEmail(normalizedEmail),
  );
  if (existing) {
    throw new AppError(409, 'Un compte existe déjà avec cet email.');
  }

  const selectedPlan = await authRepository.findPlanForRegistration(
    normalizedPlanCode,
  );
  if (!selectedPlan) {
    throw new AppError(400, 'Offre sélectionnée introuvable ou inactive.');
  }

  const now = new Date().toISOString();
  const trialDays = selectedPlan?.trial_days || 14;
  const trialEndsAt = new Date(Date.now() + trialDays * 86400000).toISOString();
  const restaurantId = generateId('rest');
  const userId = generateId('usr');
  const memberId = generateId('mem');
  const subId = generateId('sub');
  const sessionId = generateId('ses');

  const slugBase = restaurantName
    .trim()
    .toLowerCase()
    .normalize('NFD')
    .replace(/[\u0300-\u036f]/g, '')
    .replace(/[^a-z0-9]+/g, '-')
    .replace(/(^-|-$)/g, '');
  const slug = `${slugBase || 'restaurant'}-${crypto.randomInt(1000, 10000)}`;
  const passwordHash = await bcrypt.hash(password, 10);

  try {
    await runWithBypassRls(() =>
      withTransaction(async (trx) => {
        await authRepository.createRestaurantWithOwnerAndStarterData(
          {
            restaurantId,
            restaurantName: restaurantName.trim(),
            slug,
            email: normalizedEmail,
            phone: String(phone || '').trim(),
            city: String(city || 'Abidjan').trim(),
            userId,
            ownerName: ownerName.trim(),
            passwordHash,
            memberId,
            subId,
            planId: selectedPlan.id,
            trialEndsAt,
            sessionId,
            sessionExpiresAt: new Date(Date.now() + 7 * 86400000).toISOString(),
            userAgent: userAgent.slice(0, 200),
            now,
          },
          trx,
        );

        const orgName =
          typeof body?.organizationName === 'string' && body.organizationName.trim().length >= 2
            ? body.organizationName.trim()
            : restaurantName.trim();
        const orgId = await ensureOrganizationForRestaurantInTrx(trx, restaurantId, {
          organizationName: orgName,
          ownerUserId: userId,
        });
        await trx('subscriptions').where('id', subId).update({ organization_id: orgId });

        await logSaasEventInTrx(trx, {
          subscriptionId: subId,
          organizationId: orgId,
          restaurantId,
          eventType: 'TRIAL_STARTED',
          fromStatus: null,
          toStatus: 'TRIAL',
          actorUserId: userId,
          actorRole: 'OWNER',
          reason: `Inscription autonome avec période d’essai (${trialDays} jours)`,
          metadata: { planCode: normalizedPlanCode, organizationName: orgName },
          now,
        });

        await recordSaasNotificationInTrx(trx, {
          organizationId: orgId,
          restaurantId,
          subscriptionId: subId,
          type: 'TRIAL_EXPIRING_7D',
          title: 'Bienvenue dans votre essai gratuit',
          message: `Votre période d’essai de ${trialDays} jours est active pour l’organisation ${orgName}.`,
          dedupeKey: `welcome_trial_${subId}`,
          now,
        });

        await recordAudit(trx, {
          actorUserId: userId,
          actorEmail: normalizedEmail,
          actorRole: 'OWNER',
          restaurantId,
          action: 'RESTAURANT_REGISTERED',
          targetType: 'RESTAURANT',
          targetId: restaurantId,
          details: `Création organisation ${orgName} & établissement ${restaurantName.trim()} (${trialDays} jours essai)`,
        });
      }),
    );
  } catch (err) {
    if (err instanceof AppError) throw err;
    logStructured('error', 'auth.register_restaurant_failed', { error: err });
    throw new AppError(500, 'Erreur lors de la création du restaurant.');
  }

  const rawVerifyCode = generateSecureTokenCode();
  await authRepository.createAuthToken({
    userId,
    email: normalizedEmail,
    tokenHash: hashAuthToken(rawVerifyCode),
    tokenType: 'EMAIL_VERIFY',
    expiresAt: new Date(Date.now() + 24 * 3600000).toISOString(),
  });
  const cleanBase = (baseUrl || process.env.APP_URL || 'http://localhost:3000').replace(/\/+$/, '');
  const smtpConfig = await authRepository.resolveTransactionalSmtpConfig(userId);
  const verifyPayload = {
    to: normalizedEmail,
    fullName: ownerName.trim(),
    type: 'EMAIL_VERIFY' as const,
    actionUrl: `${cleanBase}/verifier-email?token=${encodeURIComponent(rawVerifyCode)}`,
    tokenCode: rawVerifyCode,
    smtpConfig,
  };
  void sendAuthTransactionalEmail(verifyPayload).then(async (res) => {
    if (res.status === 'FAILED') {
      await enqueueFailedEmail({
        restaurantId,
        jobType: 'AUTH_TRANSACTIONAL',
        recipientEmail: normalizedEmail,
        subject: '[Resto’MAX] Vérifiez votre adresse e-mail',
        payload: verifyPayload,
        errorMessage: res.errorMessage,
      });
    }
  });

  const token = signSessionToken({ sessionId, userId, tokenVersion: 1 });
  const planSummary = await resolveRestaurantPlanSummary(restaurantId);
  return {
    token,
    emailVerificationRequired: true,
    ...(isLocalDevelopmentRuntime() && !isSmtpAvailable(smtpConfig)
      ? { previewVerifyToken: rawVerifyCode }
      : {}),
    user: {
      id: userId,
      email: normalizedEmail,
      username: null,
      fullName: ownerName.trim(),
      phone: String(phone || '').trim() || null,
      role: 'OWNER' as Role,
      status: 'ACTIVE',
      emailVerified: false,
      hasPin: false,
      restaurantId,
      restaurantName: restaurantName.trim(),
      restaurantSlug: slug,
      restaurantLogoUrl: null,
      restaurantStatus: 'TRIAL',
      planCode: planSummary.planCode,
      planName: planSummary.planName,
      planFeatures: planSummary.planFeatures,
      permissions: resolveEffectivePermissions('OWNER'),
      venues: [
        {
          restaurantId,
          name: restaurantName.trim(),
          slug,
          city: String(city || 'Abidjan').trim(),
          logoUrl: null,
          status: 'TRIAL',
          role: 'OWNER',
        },
      ],
    },
  };
}

export async function getMe(token: string | null) {
  if (!token) {
    throw new AppError(401, 'Non authentifié.');
  }
  return withAuthRlsContext(async () => {
    const ctx = await withTransaction((trx) => resolveAuthContext(trx, token));
    if (!ctx) {
      throw new AppError(401, 'Session invalide ou expirée.');
    }
    return withUserRlsContext(
      { role: ctx.role, restaurantId: ctx.restaurantId },
      async () => {
        const sec = await authRepository.findUserSecurityStatus(ctx.userId);
        const venues =
          ctx.role === 'SUPER_ADMIN'
            ? []
            : await runWithBypassRls(() => authRepository.findUserVenues(ctx.userId));
        const actualEmail = sec?.email ?? ctx.emailAddress;
        return {
          id: ctx.userId,
          email: actualEmail || null,
          username: sec?.username ?? ctx.username ?? null,
          fullName: ctx.fullName,
          phone: sec?.phone || null,
          role: ctx.role,
          status: ctx.userStatus,
          emailVerified: actualEmail ? Boolean(sec?.email_verified) : true,
          hasPin: Boolean(sec?.pin_hash),
          restaurantId: ctx.restaurantId,
          restaurantName: ctx.restaurantName,
          restaurantSlug: ctx.restaurantSlug,
          restaurantLogoUrl: ctx.restaurantLogoUrl,
          restaurantStatus: ctx.restaurantStatus,
          planCode: ctx.planCode,
          planName: ctx.planName,
          planFeatures: ctx.planFeatures,
          permissions: ctx.permissions,
          venues,
        };
      },
    );
  });
}

export async function getUserVenues(auth: AuthContext) {
  if (auth.role === 'SUPER_ADMIN') return [];
  return withAuthRlsContext(() => authRepository.findUserVenues(auth.userId));
}

export async function switchVenue(auth: AuthContext, restaurantId: string) {
  if (auth.role === 'SUPER_ADMIN') {
    throw new AppError(403, 'Opération réservée aux comptes établissements.');
  }
  const cleanId = typeof restaurantId === 'string' ? restaurantId.trim() : '';
  if (!cleanId) {
    throw new AppError(400, 'Identifiant d’établissement requis.');
  }
  const venues = await withAuthRlsContext(() =>
    authRepository.findUserVenues(auth.userId),
  );
  const target = venues.find((v) => v.restaurantId === cleanId);
  if (!target) {
    throw new AppError(403, 'Accès refusé à cet établissement.');
  }
  if (target.status === 'SUSPENDED') {
    throw new AppError(403, 'Cet établissement est actuellement suspendu.');
  }

  if (cleanId !== auth.restaurantId && !hasPlanFeature(auth.planFeatures, 'multi_site')) {
    throw new AppError(
      403,
      'L’option Multi-sites n’est pas incluse dans votre formule actuelle. Contactez l’administrateur pour l’activer.',
    );
  }

  return withUserRlsContext(
    { role: target.role, restaurantId: cleanId },
    async () => {
      const kx = getKnex();
      await withAuthRlsContext(() =>
        authRepository.switchSessionRestaurant(auth.sessionId, auth.userId, cleanId),
      );
      const row = (await kx('restaurant_members')
        .select('role', 'custom_permissions_json')
        .where({ user_id: auth.userId, restaurant_id: cleanId })
        .first()) as
        | { role: Role; custom_permissions_json: string }
        | undefined;

      let customPerms: string[] = [];
      try {
        customPerms = JSON.parse(String(row?.custom_permissions_json || '[]'));
      } catch {
        customPerms = [];
      }

      await recordAudit(kx, {
        actorUserId: auth.userId,
        actorEmail: auth.email,
        actorRole: target.role,
        restaurantId: cleanId,
        action: 'VENUE_SWITCHED',
        targetType: 'RESTAURANT',
        targetId: cleanId,
        details: `Bascule vers ${target.name}`,
      });

      const sec = await authRepository.findUserSecurityStatus(auth.userId);
      const planSummary = await resolveRestaurantPlanSummary(cleanId);
      const effectiveRole = (row?.role || target.role) as Role;
      const actualEmail = sec?.email ?? auth.emailAddress;
      return {
        user: {
          id: auth.userId,
          email: actualEmail || null,
          username: sec?.username ?? auth.username ?? null,
          fullName: auth.fullName,
          phone: sec?.phone || null,
          role: effectiveRole,
          status: auth.userStatus,
          emailVerified: actualEmail ? Boolean(sec?.email_verified) : true,
          hasPin: Boolean(sec?.pin_hash),
          restaurantId: target.restaurantId,
          restaurantName: target.name,
          restaurantSlug: target.slug,
          restaurantLogoUrl: target.logoUrl || null,
          restaurantStatus: target.status,
          planCode: planSummary.planCode,
          planName: planSummary.planName,
          planFeatures: planSummary.planFeatures,
          permissions: resolveEffectivePermissions(
            effectiveRole,
            customPerms as never[],
          ),
          venues,
        },
      };
    },
  );
}

export async function logout(auth?: AuthContext) {
  if (auth) {
    await withUserRlsContext(
      { role: auth.role, restaurantId: auth.restaurantId },
      async () => {
        await withAuthRlsContext(() => authRepository.revokeSession(auth.sessionId));
        await recordAudit(getKnex(), {
          actorUserId: auth.userId,
          actorEmail: auth.email,
          actorRole: auth.role,
          restaurantId: auth.restaurantId,
          action: 'USER_LOGOUT',
          targetType: 'SESSION',
          targetId: auth.sessionId,
        });
      },
    );
  }
}

