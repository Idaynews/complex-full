import test from 'node:test';
import assert from 'node:assert/strict';
import request from 'supertest';
import { createExpressApp } from '../server/app.ts';
import { getKnex, initTestDatabase, resetDatabaseForTests } from '../server/db.ts';
import { ensurePlatformDefaults } from '../server/db/platformDefaults.ts';
import { runKnexMigrationsWithLock } from '../server/knex.ts';
import { createKnexInstance, setKnexInstance, closeDatabase } from '../server/knex.ts';
import { certifyFneInvoice, issueFneCreditNote } from '../server/services/restaurant/fneService.ts';
import { syncOperationsToAccounting } from '../server/services/restaurant/accountingService.ts';
import { signUniversalWebhookPayload } from '../server/services/paymentGatewayService.ts';
import { authService } from '../server/services/authService.ts';
import type { AuthContext } from '../server/auth.ts';

test('1. ensurePlatformDefaults bootstraps SaaS plans and settings in production mode without demo tenants', async () => {
  const prevEnv = process.env.NODE_ENV;
  await closeDatabase();
  const kx = createKnexInstance({ filename: ':memory:', forceSqlite: true });
  setKnexInstance(kx);

  try {
    await runKnexMigrationsWithLock(kx);
    process.env.NODE_ENV = 'production';
    await ensurePlatformDefaults(kx);
    await ensurePlatformDefaults(kx);

    const plans = await kx('plans').select('id', 'is_demo_pricing', 'active');
    assert.equal(plans.length, 3);
    assert.ok(plans.every((p) => Number(p.active) === 1));
    assert.ok(plans.every((p) => Number(p.is_demo_pricing) === 0));

    const settings = await kx('platform_settings').select('key', 'value');
    const keys = new Set(settings.map((s) => String(s.key)));
    assert.ok(keys.has('default_trial_days'));
    assert.ok(keys.has('platform_currency'));
    assert.ok(keys.has('contact_email'));

    const usersCount = await kx('users').count<{ c: number | string }>('* as c').first();
    const restosCount = await kx('restaurants').count<{ c: number | string }>('* as c').first();
    assert.equal(Number(usersCount?.c || 0), 0);
    assert.equal(Number(restosCount?.c || 0), 0);

    await kx('plans').where('id', 'plan_essentiel').update({ price_monthly_xof: 30000 });
    await ensurePlatformDefaults(kx);
    const updatedPlan = (await kx('plans')
      .select('price_monthly_xof')
      .where('id', 'plan_essentiel')
      .first()) as { price_monthly_xof: number };
    assert.equal(Number(updatedPlan.price_monthly_xof), 30000);
  } finally {
    if (prevEnv === undefined) delete process.env.NODE_ENV;
    else process.env.NODE_ENV = prevEnv;
    await resetDatabaseForTests();
  }
});

test('2. Reservation deposit webhook creates treasury movement and balanced SYSCOHADA 531/4191 entry', async () => {
  await initTestDatabase(':memory:');
  const prevWebhookSecret = process.env.PAYMENT_WEBHOOK_SECRET;
  const webhookSecret = 'test-webhook-secret-turnkey-deposit';
  process.env.PAYMENT_WEBHOOK_SECRET = webhookSecret;
  try {
    const app = createExpressApp();
    const kx = getKnex();
    const rid = 'rest_sillage_01';

    await kx('restaurants')
      .where('id', rid)
      .update({
        reservation_enabled: 1,
        reservation_deposit_xof: 10000,
      });

    const checkoutRes = await request(app)
      .post('/api/public/reservations/checkout')
      .send({
        slug: 'le-sillage-lagune',
        customerName: 'Awa Kouadio',
        customerPhone: '+2250701020304',
        customerEmail: 'awa.kouadio@example.ci',
        partySize: 4,
        reservedAt: new Date(Date.now() + 2 * 86_400_000).toISOString(),
        acceptedConditions: true,
        paymentMethod: 'WAVE',
        paymentPhone: '+2250701020304',
      });
    assert.equal(checkoutRes.status, 201);
    const reservationId = String(checkoutRes.body.reservation?.id || '');
    const paymentToken = String(checkoutRes.body.paymentToken || '');
    assert.ok(reservationId && paymentToken);

    const validBody = {
      status: 'completed',
      payment_token: paymentToken,
      amount_xof: 10000,
      currency: 'XOF',
      metadata: {
        kind: 'RESERVATION_DEPOSIT',
        reservation_id: reservationId,
        restaurant_id: rid,
      },
    };
    const validSig = signUniversalWebhookPayload(validBody, webhookSecret);
    const webhookRes = await request(app)
      .post('/api/public/webhooks/payments')
      .set('x-payment-signature', validSig)
      .send(validBody);
    assert.equal(webhookRes.status, 200);
    assert.equal(webhookRes.body.status, 'CONFIRMED');

    const mv = (await kx('treasury_movements')
      .where({
        restaurant_id: rid,
        source_type: 'RESERVATION_DEPOSIT',
        source_id: reservationId,
      })
      .first()) as { direction: string; amount_xof: number; category: string } | undefined;
    assert.ok(mv, 'Expected treasury movement for paid reservation deposit');
    assert.equal(mv.direction, 'IN');
    assert.equal(Number(mv.amount_xof), 10000);
    assert.equal(mv.category, 'RESERVATION_DEPOSIT');

    const entry = (await kx('accounting_entries')
      .where({
        restaurant_id: rid,
        source_type: 'RESERVATION_DEPOSIT',
        source_id: reservationId,
      })
      .first()) as { id: string; total_debit_xof: number; total_credit_xof: number } | undefined;
    assert.ok(entry, 'Expected SYSCOHADA accounting entry for reservation deposit');
    assert.equal(Number(entry.total_debit_xof), 10000);
    assert.equal(Number(entry.total_credit_xof), 10000);

    const lines = (await kx('accounting_entry_lines')
      .where({ entry_id: entry.id, restaurant_id: rid })
      .orderBy('line_order', 'asc')) as Array<{
      account_code: string;
      debit_xof: number;
      credit_xof: number;
    }>;
    assert.equal(lines.length, 2);
    assert.equal(lines[0].account_code, '531');
    assert.equal(Number(lines[0].debit_xof), 10000);
    assert.equal(lines[1].account_code, '4191');
    assert.equal(Number(lines[1].credit_xof), 10000);

    const login = await authService.login(
      { email: 'proprietaire@lesillage.ci', password: 'RestoMax2026!' },
      'test',
    );
    const ownerAuth = {
      userId: login.user.id,
      email: login.user.email || '',
      role: 'OWNER',
      restaurantId: rid,
      permissions: login.user.permissions,
    } as unknown as AuthContext;
    await syncOperationsToAccounting(ownerAuth);
    const dupEntries = await kx('accounting_entries').where({
      restaurant_id: rid,
      source_type: 'RESERVATION_DEPOSIT',
      source_id: reservationId,
    });
    assert.equal(dupEntries.length, 1);
  } finally {
    if (prevWebhookSecret === undefined) delete process.env.PAYMENT_WEBHOOK_SECRET;
    else process.env.PAYMENT_WEBHOOK_SECRET = prevWebhookSecret;
    await resetDatabaseForTests();
  }
});

test('3. FNE credit note in PRODUCTION mode enters PENDING_SYNC with retry backoff when DGI API is not reachable', async () => {
  await initTestDatabase(':memory:');
  try {
    const kx = getKnex();
    const rid = 'rest_sillage_01';

    await kx('restaurants')
      .where('id', rid)
      .update({
        fne_enabled: 1,
        fne_mode: 'PRODUCTION',
        fne_ncc: '1234567A',
        fne_api_url: '',
        fne_api_key: '',
      });

    const login = await authService.login(
      { email: 'proprietaire@lesillage.ci', password: 'RestoMax2026!' },
      'test',
    );
    const ownerAuth = {
      userId: login.user.id,
      email: login.user.email || '',
      role: 'OWNER',
      restaurantId: rid,
      permissions: login.user.permissions,
    } as unknown as AuthContext;

    const saleInv = await certifyFneInvoice(ownerAuth, {
      clientType: 'B2C',
      clientName: 'Client Test Prod',
      items: [{ description: 'Plat test', quantity: 1, unitPriceHtXof: 5000, taxRatePercent: 18 }],
    });
    assert.equal(saleInv.status, 'PENDING_SYNC');

    const creditNote = await issueFneCreditNote(ownerAuth, saleInv.id, {
      reason: 'Erreur de facturation',
    });
    assert.equal(creditNote.invoiceType, 'CREDIT_NOTE');
    assert.equal(creditNote.mode, 'PRODUCTION');
    assert.equal(creditNote.status, 'PENDING_SYNC');
    assert.ok(creditNote.nextRetryAt, 'Expected nextRetryAt backoff timestamp on credit note');
    assert.ok(creditNote.lastError && creditNote.lastError.length > 0, 'Expected lastError message');
  } finally {
    await resetDatabaseForTests();
  }
});

test('4. Suspending a user as super-admin immediately revokes their active sessions', async () => {
  await initTestDatabase(':memory:');
  try {
    const app = createExpressApp();
    const saLogin = await request(app)
      .post('/api/auth/login')
      .send({ email: 'superadmin@restomax.ci', password: 'RestoMax2026!' });
    assert.equal(saLogin.status, 200);
    const saToken = String(saLogin.body.token);

    const ownerLogin = await request(app)
      .post('/api/auth/login')
      .send({ email: 'proprietaire@lesillage.ci', password: 'RestoMax2026!' });
    assert.equal(ownerLogin.status, 200);
    const ownerToken = String(ownerLogin.body.token);
    const ownerId = String(ownerLogin.body.user.id);

    const suspendRes = await request(app)
      .patch(`/api/superadmin/users/${ownerId}/status`)
      .set('Authorization', `Bearer ${saToken}`)
      .send({ status: 'SUSPENDED' });
    assert.equal(suspendRes.status, 200);

    const sessions = await getKnex()('sessions')
      .where('user_id', ownerId)
      .whereNull('revoked_at');
    assert.equal(sessions.length, 0);

    const meAfterSuspend = await request(app)
      .get('/api/auth/me')
      .set('Authorization', `Bearer ${ownerToken}`);
    assert.equal(meAfterSuspend.status, 401);
  } finally {
    await resetDatabaseForTests();
  }
});
