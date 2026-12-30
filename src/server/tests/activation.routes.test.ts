import { afterAll, beforeAll, describe, expect, it } from '@jest/globals';
import request from 'supertest';
import { createExpressApp } from '../app.ts';
import { closeDatabase, getKnex, initTestDatabase } from '../db.ts';
import { authRepository } from '../repositories/authRepository.ts';
import { hashAuthToken } from '../services/authService.ts';
import { decryptSecret } from '../secrets.ts';
import type { Express } from 'express';

describe('Owner & First Super-Admin Activation routes (/api/auth)', () => {
  let app: Express;
  let prevNodeEnv: string | undefined;

  beforeAll(async () => {
    prevNodeEnv = process.env.NODE_ENV;
    process.env.NODE_ENV = 'development';
    await initTestDatabase(':memory:');
    app = createExpressApp();
  });

  afterAll(async () => {
    delete process.env.SUPERADMIN_BOOTSTRAP_SECRET;
    await closeDatabase();
    if (prevNodeEnv === undefined) delete process.env.NODE_ENV;
    else process.env.NODE_ENV = prevNodeEnv;
  });

  describe('Owner activation (/api/auth/owner-activation/*)', () => {
    it('returns MISSING and INVALID reasons for missing/unknown tokens', async () => {
      const missingRes = await request(app).get('/api/auth/owner-activation/validate');
      expect(missingRes.status).toBe(200);
      expect(missingRes.body).toEqual({ valid: false, reason: 'MISSING' });

      const invalidRes = await request(app)
        .get('/api/auth/owner-activation/validate')
        .query({ token: 'unknown-owner-token-123456' });
      expect(invalidRes.status).toBe(200);
      expect(invalidRes.body).toEqual({ valid: false, reason: 'INVALID' });
    });

    it('generates OWNER_INVITE on superadmin restaurant creation and activates the owner with custom password & PIN', async () => {
      const saLogin = await request(app)
        .post('/api/auth/login')
        .send({ email: 'superadmin@restomax.ci', password: 'RestoMax2026!' });
      expect(saLogin.status).toBe(200);
      const saToken = saLogin.body.token as string;

      const createRes = await request(app)
        .post('/api/superadmin/restaurants')
        .set('Authorization', `Bearer ${saToken}`)
        .send({
          name: 'La Palmeraie Grill',
          city: 'Assinie',
          ownerName: 'Bintou Traoré',
          ownerEmail: 'bintou@palmeraie.ci',
          phone: '+225 07 44 55 66 77',
          planCode: 'ESSENTIEL',
        });

      expect(createRes.status).toBe(201);
      const kx = getKnex();
      const createdRestaurantId = createRes.body.id as string;
      const createdOwner = await kx('users')
        .select('activation_pending', 'email_verified', 'email_verified_at', 'activated_at')
        .where('tenant_id', createdRestaurantId)
        .andWhere('role', 'OWNER')
        .first();
      expect(createdOwner).toMatchObject({
        activation_pending: 1,
        email_verified: 0,
        email_verified_at: null,
        activated_at: null,
      });
      const createdSubscription = await kx('subscriptions as s')
        .join('plans as p', 'p.id', 's.plan_id')
        .select('p.code as planCode')
        .where('s.restaurant_id', createdRestaurantId)
        .first();
      expect(createdSubscription?.planCode).toBe('ESSENTIEL');
      expect(createRes.body.tempPassword).toBeUndefined();
      expect(createRes.body.ownerActivationRequired).toBe(true);
      expect(createRes.body.previewOwnerActivationToken).toBeUndefined();
      expect(createRes.body.ownerActivationPath).toBeUndefined();
      expect(JSON.stringify(createRes.body)).not.toContain('activer-proprietaire?token=');

      // The recipient receives the raw token in the encrypted outbound email queue;
      // it is deliberately absent from the Super-Admin API response.
      const queuedInvite = await kx('email_retry_queue')
        .select('payload_encrypted')
        .where({ recipient_email: 'bintou@palmeraie.ci', job_type: 'AUTH_TRANSACTIONAL' })
        .orderBy('created_at', 'desc')
        .first();
      expect(queuedInvite).toBeTruthy();
      const invitePayload = JSON.parse(decryptSecret(String(queuedInvite.payload_encrypted))) as {
        tokenCode?: string;
      };
      expect(typeof invitePayload.tokenCode).toBe('string');
      const inviteToken = invitePayload.tokenCode as string;

      const beforeInvalidCreates = await kx('restaurants').count('* as count').first();
      const missingPlanRes = await request(app)
        .post('/api/superadmin/restaurants')
        .set('Authorization', `Bearer ${saToken}`)
        .send({
          name: 'Plan manquant',
          city: 'Abidjan',
          ownerName: 'Test Plan',
          ownerEmail: 'missing-plan@restomax.ci',
        });
      expect(missingPlanRes.status).toBe(400);
      const unknownPlanRes = await request(app)
        .post('/api/superadmin/restaurants')
        .set('Authorization', `Bearer ${saToken}`)
        .send({
          name: 'Plan inconnu',
          city: 'Abidjan',
          ownerName: 'Test Plan',
          ownerEmail: 'unknown-plan@restomax.ci',
          planCode: 'INCONNU',
        });
      expect(unknownPlanRes.status).toBe(400);
      const afterInvalidCreates = await kx('restaurants').count('* as count').first();
      expect(Number(afterInvalidCreates?.count)).toBe(Number(beforeInvalidCreates?.count));

      const validateRes = await request(app)
        .get('/api/auth/owner-activation/validate')
        .query({ token: inviteToken });
      expect(validateRes.status).toBe(200);
      expect(validateRes.body).toMatchObject({
        valid: true,
        tokenType: 'OWNER_INVITE',
        ownerName: 'Bintou Traoré',
        email: 'bintou@palmeraie.ci',
        restaurantName: 'La Palmeraie Grill',
        city: 'Assinie',
      });

      const activateRes = await request(app)
        .post('/api/auth/owner-activation/activate')
        .send({
          token: inviteToken,
          newPassword: 'OwnerSecure2026!',
          pin: '2580',
          ownerName: 'Bintou Traoré-Koné',
          restaurantName: 'La Palmeraie Beach Grill',
          city: 'Assinie-Mafia',
        });

      expect(activateRes.status).toBe(200);
      expect(typeof activateRes.body.token).toBe('string');
      expect(activateRes.body.user).toMatchObject({
        email: 'bintou@palmeraie.ci',
        fullName: 'Bintou Traoré-Koné',
        role: 'OWNER',
        emailVerified: true,
        hasPin: true,
        restaurantName: 'La Palmeraie Beach Grill',
      });
      expect(resCookieContainsToken(activateRes.headers['set-cookie'])).toBe(true);

      // Token cannot be reused
      const validateUsedRes = await request(app)
        .get('/api/auth/owner-activation/validate')
        .query({ token: inviteToken });
      expect(validateUsedRes.status).toBe(200);
      expect(validateUsedRes.body).toEqual({ valid: false, reason: 'USED' });

      // Resend owner invite via Super-Admin endpoint
      const resendRes = await request(app)
        .post(`/api/superadmin/restaurants/${createRes.body.id}/owner-invite`)
        .set('Authorization', `Bearer ${saToken}`);
      expect(resendRes.status).toBe(409);
      expect(resendRes.body.previewOwnerActivationToken).toBeUndefined();
    });

    it('supports owner activation via EMAIL_VERIFY token from self-service registration', async () => {
      const kx = getKnex();
      const beforeCount = await kx('restaurants').count('* as count').first();
      const missingPlan = await request(app)
        .post('/api/auth/register-restaurant')
        .send({ restaurantName: 'Sans offre', ownerName: 'Test Owner', email: 'missing@example.invalid', password: 'TempPassword123!' });
      expect(missingPlan.status).toBe(400);
      const unknownPlan = await request(app)
        .post('/api/auth/register-restaurant')
        .send({ restaurantName: 'Offre inconnue', ownerName: 'Test Owner', email: 'unknown@example.invalid', password: 'TempPassword123!', planCode: 'INCONNU' });
      expect(unknownPlan.status).toBe(400);
      const afterCount = await kx('restaurants').count('* as count').first();
      expect(Number(afterCount?.count)).toBe(Number(beforeCount?.count));

      const regRes = await request(app)
        .post('/api/auth/register-restaurant')
        .send({
          restaurantName: 'Chez Maman Babi',
          city: 'Abidjan',
          ownerName: 'Moussa Diallo',
          email: 'moussa@mamanbabi.ci',
          phone: '+225 05 00 11 22 33',
          password: 'TempPassword123!',
          planCode: 'ESSENTIEL',
        });
      expect(regRes.status).toBe(201);
      const publicSubscription = await kx('subscriptions as s')
        .join('plans as p', 'p.id', 's.plan_id')
        .select('p.code as planCode')
        .where('s.restaurant_id', regRes.body.user.restaurantId)
        .first();
      expect(publicSubscription?.planCode).toBe('ESSENTIEL');
      const verifyToken = regRes.body.previewVerifyToken as string;
      expect(typeof verifyToken).toBe('string');

      const valRes = await request(app)
        .get('/api/auth/owner-activation/validate')
        .query({ token: verifyToken });
      expect(valRes.status).toBe(200);
      expect(valRes.body).toMatchObject({
        valid: true,
        tokenType: 'EMAIL_VERIFY',
        ownerName: 'Moussa Diallo',
        restaurantName: 'Chez Maman Babi',
      });

      const actRes = await request(app)
        .post('/api/auth/owner-activation/activate')
        .send({
          token: verifyToken,
          newPassword: 'FinalOwnerPass2026!',
        });
      expect(actRes.status).toBe(200);
      expect(actRes.body.user.emailVerified).toBe(true);
      expect(actRes.body.user.role).toBe('OWNER');
    });
  });

  describe('First Super-Admin bootstrap & activation (/api/auth/superadmin-activation/*)', () => {
    it('enforces SUPERADMIN_BOOTSTRAP_SECRET, creates & locks the first Super-Admin, and blocks subsequent bootstrap calls', async () => {
      process.env.SUPERADMIN_BOOTSTRAP_SECRET = 'init-secret-2026';

      const statusBefore = await request(app).get('/api/auth/superadmin-activation/status');
      expect(statusBefore.status).toBe(200);
      expect(statusBefore.body).toMatchObject({
        eligible: true,
        locked: false,
        mode: 'DEV_INITIAL_CLAIM',
        bootstrapSecretRequired: true,
        hasDemoAccount: true,
      });

      // Reject generic password
      const badPwdRes = await request(app)
        .post('/api/auth/superadmin-activation/bootstrap')
        .send({
          fullName: 'Premier Admin',
          email: 'premier@restomax.ci',
          password: 'RestoMax2026!',
          bootstrapSecret: 'init-secret-2026',
        });
      expect(badPwdRes.status).toBe(400);

      // Reject wrong bootstrap secret
      const badSecretRes = await request(app)
        .post('/api/auth/superadmin-activation/bootstrap')
        .send({
          fullName: 'Premier Admin',
          email: 'premier@restomax.ci',
          password: 'UltraSecureAdmin2026!',
          bootstrapSecret: 'wrong-secret',
        });
      expect(badSecretRes.status).toBe(403);

      // Succeed with valid payload & secret (also suspend demo superadmin)
      const okRes = await request(app)
        .post('/api/auth/superadmin-activation/bootstrap')
        .send({
          fullName: 'Kouamé Fondateur',
          email: 'fondateur@restomax.ci',
          phone: '+225 07 88 99 00 11',
          password: 'UltraSecureAdmin2026!',
          bootstrapSecret: 'init-secret-2026',
          disableDemoSuperAdmin: true,
        });
      expect(okRes.status).toBe(201);
      expect(typeof okRes.body.token).toBe('string');
      expect(okRes.body.user).toMatchObject({
        email: 'fondateur@restomax.ci',
        fullName: 'Kouamé Fondateur',
        role: 'SUPER_ADMIN',
      });
      expect(resCookieContainsToken(okRes.headers['set-cookie'])).toBe(true);

      // Verify status is now locked
      const statusAfter = await request(app).get('/api/auth/superadmin-activation/status');
      expect(statusAfter.status).toBe(200);
      expect(statusAfter.body).toMatchObject({
        eligible: false,
        locked: true,
        mode: 'LOCKED',
      });

      // Second bootstrap must fail with 409
      const secondRes = await request(app)
        .post('/api/auth/superadmin-activation/bootstrap')
        .send({
          fullName: 'Deuxième Admin',
          email: 'deuxieme@restomax.ci',
          password: 'AnotherSecureAdmin2026!',
          bootstrapSecret: 'init-secret-2026',
        });
      expect(secondRes.status).toBe(409);

      // Demo superadmin was suspended
      const demoLoginRes = await request(app)
        .post('/api/auth/login')
        .send({ email: 'superadmin@restomax.ci', password: 'RestoMax2026!' });
      expect(demoLoginRes.status).toBe(403);
    });

    it('validates and activates a SUPERADMIN_BOOTSTRAP invitation token', async () => {
      const kx = getKnex();
      const now = new Date().toISOString();
      const saUserId = 'usr_sa_pending_test';
      const rawToken = 'sa-bootstrap-token-abcdef123456';

      await kx('users').insert({
        id: saUserId,
        tenant_id: null,
        email: 'invite-sa@restomax.ci',
        password_hash: 'pending-activation',
        full_name: 'Admin Invité',
        phone: '',
        role: 'SUPER_ADMIN',
        global_role: 'SUPER_ADMIN',
        permissions_json: '["superadmin:all"]',
        status: 'ACTIVE',
        activation_pending: 1,
        email_verified: 0,
        created_at: now,
        updated_at: now,
      });

      await authRepository.createAuthToken({
        userId: saUserId,
        email: 'invite-sa@restomax.ci',
        tokenHash: hashAuthToken(rawToken),
        tokenType: 'SUPERADMIN_BOOTSTRAP',
        expiresAt: new Date(Date.now() + 24 * 3600_000).toISOString(),
      });

      const valRes = await request(app)
        .get('/api/auth/superadmin-activation/validate')
        .query({ token: rawToken });
      expect(valRes.status).toBe(200);
      expect(valRes.body).toMatchObject({
        valid: true,
        fullName: 'Admin Invité',
        email: 'invite-sa@restomax.ci',
      });

      const actRes = await request(app)
        .post('/api/auth/superadmin-activation/activate-token')
        .send({
          token: rawToken,
          newPassword: 'InvitedSuperAdmin2026!',
          fullName: 'Admin Invité Confirmé',
        });
      expect(actRes.status).toBe(200);
      expect(actRes.body.user).toMatchObject({
        email: 'invite-sa@restomax.ci',
        fullName: 'Admin Invité Confirmé',
        role: 'SUPER_ADMIN',
      });
    });
  });
});

function resCookieContainsToken(cookies: string[] | string | undefined): boolean {
  if (!cookies) return false;
  const serialized = Array.isArray(cookies) ? cookies.join(';') : String(cookies);
  return serialized.includes('restomax_token=');
}
