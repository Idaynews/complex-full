import test from 'node:test';
import assert from 'node:assert/strict';
import crypto from 'node:crypto';
import http from 'node:http';
import { closeDatabase, getKnex, initTestDatabase } from '../server/db.ts';
import { createExpressApp } from '../server/app.ts';
import {
  evaluateEffectiveSubscription,
  runSaasLifecycleAndNotifications,
} from '../server/services/saasBillingService.ts';
import { verifyUniversalWebhookSignature } from '../server/services/paymentGatewayService.ts';

let server: http.Server;
let baseUrl: string;
let prevNodeEnv: string | undefined;
let prevWebhookSecret: string | undefined;
const PLATFORM_WEBHOOK_SECRET = 'test_platform_webhook_secret_ci_2026';

async function req(
  path: string,
  options: {
    method?: string;
    token?: string;
    body?: unknown;
    rawBody?: string;
    headers?: Record<string, string>;
  } = {},
) {
  const headers: Record<string, string> = { ...(options.headers || {}) };
  if (options.body !== undefined || options.rawBody !== undefined) {
    headers['Content-Type'] = 'application/json';
  }
  if (options.token) {
    headers['Authorization'] = `Bearer ${options.token}`;
  }
  const payload =
    options.rawBody !== undefined
      ? options.rawBody
      : options.body !== undefined
        ? JSON.stringify(options.body)
        : undefined;
  const res = await fetch(`${baseUrl}${path}`, {
    method: options.method || 'GET',
    headers,
    body: payload,
  });
  const data = await res.json().catch(() => ({}));
  return { status: res.status, data };
}

test.before(async () => {
  prevNodeEnv = process.env.NODE_ENV;
  prevWebhookSecret = process.env.PAYMENT_WEBHOOK_SECRET;
  process.env.NODE_ENV = 'development';
  process.env.PAYMENT_WEBHOOK_SECRET = PLATFORM_WEBHOOK_SECRET;
  await initTestDatabase(':memory:');
  const app = createExpressApp();
  server = http.createServer(app);
  await new Promise<void>((resolve) => server.listen(0, '127.0.0.1', () => resolve()));
  const addr = server.address() as { port: number };
  baseUrl = `http://127.0.0.1:${addr.port}`;
});

test.after(async () => {
  await closeDatabase();
  await new Promise<void>((resolve) => server.close(() => resolve()));
  if (prevNodeEnv === undefined) delete process.env.NODE_ENV;
  else process.env.NODE_ENV = prevNodeEnv;
  if (prevWebhookSecret === undefined) delete process.env.PAYMENT_WEBHOOK_SECRET;
  else process.env.PAYMENT_WEBHOOK_SECRET = prevWebhookSecret;
});

test('SaaS Commercialisation : inscription autonome, organisation, essai, paiement, webhooks Wave/Paystack, échec, renouvellement, quotas, multi-établissements, cycle de vie et SuperAdmin', async () => {
  const kx = getKnex();

  // 1. Autonomous signup creates Organization + first Establishment + TRIAL subscription
  const reg = await req('/api/auth/register-restaurant', {
    method: 'POST',
    body: {
      organizationName: 'Groupe Hôtelier Lagune CI',
      restaurantName: 'Lagune Plateau',
      city: 'Abidjan',
      ownerName: 'Kouassi Yao',
      email: 'yao@lagune-ci.test',
      phone: '+2250700001122',
      password: 'Password123!',
      planCode: 'ESSENTIEL',
    },
  });
  assert.equal(reg.status, 201, JSON.stringify(reg.data));
  const ownerToken = String(reg.data.token);
  const rid = String(reg.data.user.restaurantId);

  const orgRes = await req('/api/restaurant/organization', { token: ownerToken });
  assert.equal(orgRes.status, 200);
  assert.equal(orgRes.data.organization.name, 'Groupe Hôtelier Lagune CI');
  assert.equal(orgRes.data.subscription.effectiveStatus, 'TRIAL');
  assert.equal(orgRes.data.subscription.accessAllowed, true);
  assert.equal(orgRes.data.establishments.length, 1);

  const subId = String(orgRes.data.subscription.subscriptionId);

  // 2. Non-regression: existing seeded restaurant works seamlessly even when created before org backfill
  const legacyRest = await kx('restaurants').where('id', 'rest_sillage_01').first();
  if (legacyRest) {
    const legacyEval = await evaluateEffectiveSubscription(kx, 'rest_sillage_01');
    assert.equal(legacyEval.accessAllowed, true, 'Le compte SaaS existant rest_sillage_01 doit rester actif');
    assert.ok(legacyEval.planCode, 'Le plan du compte existant doit être résolu');
  }

  // 3. Quota enforcement: ESSENTIEL allows max 1 establishment
  const blockedEst = await req('/api/restaurant/organization/establishments', {
    method: 'POST',
    token: ownerToken,
    body: { name: 'Lagune Cocody', city: 'Abidjan' },
  });
  assert.equal(blockedEst.status, 403, 'Le quota max_establishments (1) doit bloquer le 2e site');
  assert.match(String(blockedEst.data.error || ''), /quota/i);

  // 4. Autonomous plan change (upgrade ESSENTIEL -> PREMIUM)
  const premiumPlan = await kx('plans').where('code', 'PREMIUM').first();
  assert.ok(premiumPlan, 'Plan PREMIUM introuvable');
  const essentielPlan = await kx('plans').where('code', 'ESSENTIEL').first();
  assert.ok(essentielPlan, 'Plan ESSENTIEL introuvable');

  const upgradeRes = await req('/api/restaurant/subscription/change-plan', {
    method: 'POST',
    token: ownerToken,
    body: {
      planId: premiumPlan.id,
      billingCycle: 'MONTHLY',
      paymentMethod: 'WAVE',
    },
  });
  assert.equal(upgradeRes.status, 200, JSON.stringify(upgradeRes.data));
  assert.equal(upgradeRes.data.status, 'PAID');
  assert.equal(upgradeRes.data.planName, premiumPlan.name);

  // 5. Multiple establishments sharing ONE organization subscription under PREMIUM
  const est2 = await req('/api/restaurant/organization/establishments', {
    method: 'POST',
    token: ownerToken,
    body: { name: 'Lagune Assinie', city: 'Assinie' },
  });
  assert.equal(est2.status, 201, JSON.stringify(est2.data));
  assert.equal(est2.data.organizationId, orgRes.data.organization.id);
  assert.equal(est2.data.sharedSubscriptionId, subId);

  const subCountForEst2 = await kx('subscriptions')
    .where('restaurant_id', est2.data.restaurantId)
    .count<{ c: number | string }>('* as c')
    .first();
  assert.equal(Number(subCountForEst2?.c || 0), 0, 'Le 2e site ne doit pas créer de souscription parallèle');

  const evalEst2 = await evaluateEffectiveSubscription(kx, est2.data.restaurantId);
  assert.equal(evalEst2.subscriptionId, subId);
  assert.equal(evalEst2.accessAllowed, true);
  assert.equal(evalEst2.planCode, 'PREMIUM');

  // 6. Downgrade blocked when current usage (2 establishments) exceeds ESSENTIEL quota (1)
  const blockedDowngrade = await req('/api/restaurant/subscription/change-plan', {
    method: 'POST',
    token: ownerToken,
    body: {
      planId: essentielPlan.id,
      billingCycle: 'MONTHLY',
      paymentMethod: 'WAVE',
    },
  });
  assert.equal(blockedDowngrade.status, 409, JSON.stringify(blockedDowngrade.data));
  assert.match(String(blockedDowngrade.data.error || ''), /établissements/i);

  // 7. Manual bank transfer (never trusts redirect alone -> stays PENDING_PAYMENT)
  const manualRes = await req('/api/restaurant/subscription/change-plan', {
    method: 'POST',
    token: ownerToken,
    body: {
      planId: premiumPlan.id,
      billingCycle: 'YEARLY',
      paymentMethod: 'BANK_TRANSFER',
      provider: 'MANUAL',
    },
  });
  assert.equal(manualRes.status, 200);
  assert.equal(manualRes.data.status, 'PENDING_PAYMENT');
  const pendingInvId = String(manualRes.data.invoiceId);
  const verifyPending = await req(`/api/restaurant/subscription/invoices/${pendingInvId}/reconcile`, {
    method: 'POST',
    token: ownerToken,
  });
  assert.equal(verifyPending.status, 200);
  assert.equal(verifyPending.data.status, 'PENDING_PAYMENT');
  assert.equal(verifyPending.data.verified, false);

  // 8. West African webhook signature verification (Wave HMAC-SHA256 & Paystack HMAC-SHA512)
  const sampleRaw = JSON.stringify({ event: 'checkout.session.completed', data: { status: 'completed' } });
  const ts = Math.floor(Date.now() / 1000).toString();
  const waveHmac = crypto
    .createHmac('sha256', PLATFORM_WEBHOOK_SECRET)
    .update(`${ts}.${sampleRaw}`)
    .digest('hex');
  const waveVerify = await verifyUniversalWebhookSignature({
    payload: JSON.parse(sampleRaw),
    rawBody: sampleRaw,
    signatureHeader: `t=${ts},v1=${waveHmac}`,
  });
  assert.equal(waveVerify.valid, true);
  assert.equal(waveVerify.origin, 'PLATFORM');
  assert.equal(waveVerify.matchedAlgorithm, 'sha256');

  const paystackHmac = crypto
    .createHmac('sha512', PLATFORM_WEBHOOK_SECRET)
    .update(sampleRaw)
    .digest('hex');
  const paystackVerify = await verifyUniversalWebhookSignature({
    payload: JSON.parse(sampleRaw),
    rawBody: sampleRaw,
    signatureHeader: paystackHmac,
    signatureAlgorithmHint: 'sha512',
  });
  assert.equal(paystackVerify.valid, true);
  assert.equal(paystackVerify.matchedAlgorithm, 'sha512');

  // 9. Signed FAILED webhook marks invoice FAILED and moves subscription to PAST_DUE
  const failInvId = 'inv_fail_test_001';
  const nowIso = new Date().toISOString();
  await kx('platform_invoices').insert({
    id: failInvId,
    invoice_number: 'INV-FAIL-001',
    restaurant_id: rid,
    organization_id: orgRes.data.organization.id,
    subscription_id: subId,
    amount_xof: Number(premiumPlan.price_monthly_xof),
    status: 'PENDING',
    payment_method: 'WAVE',
    provider: 'WAVE',
    payment_token: 'tok_fail_001',
    plan_id: premiumPlan.id,
    billing_cycle: 'MONTHLY',
    is_renewal: 1,
    created_at: nowIso,
  });

  const failPayloadObj = {
    provider: 'WAVE',
    data: {
      status: 'failed',
      payment_token: 'tok_fail_001',
      amount_xof: Number(premiumPlan.price_monthly_xof),
      currency: 'XOF',
      metadata: { invoice_id: failInvId, restaurant_id: rid },
    },
  };
  const failRaw = JSON.stringify(failPayloadObj);
  const failSig = `t=${ts},v1=${crypto.createHmac('sha256', PLATFORM_WEBHOOK_SECRET).update(`${ts}.${failRaw}`).digest('hex')}`;
  const failWh = await req('/api/public/webhooks/payments', {
    method: 'POST',
    rawBody: failRaw,
    headers: { 'x-wave-signature': failSig },
  });
  assert.equal(failWh.status, 200, JSON.stringify(failWh.data));
  assert.equal(failWh.data.status, 'FAILED');

  const afterFailInv = await kx('platform_invoices').where('id', failInvId).first();
  assert.equal(afterFailInv.status, 'FAILED');
  const afterFailSub = await kx('subscriptions').where('id', subId).first();
  assert.equal(afterFailSub.status, 'PAST_DUE');

  // 10. Signed COMPLETED webhook (Paystack SHA-512) renews & reactivates to ACTIVE
  const okInvId = 'inv_ok_test_001';
  await kx('platform_invoices').insert({
    id: okInvId,
    invoice_number: 'INV-OK-001',
    restaurant_id: rid,
    organization_id: orgRes.data.organization.id,
    subscription_id: subId,
    amount_xof: Number(premiumPlan.price_monthly_xof),
    status: 'PENDING',
    payment_method: 'CARD',
    provider: 'PAYSTACK',
    payment_token: 'tok_ok_001',
    plan_id: premiumPlan.id,
    billing_cycle: 'MONTHLY',
    is_renewal: 1,
    created_at: nowIso,
  });

  const okPayloadObj = {
    provider: 'PAYSTACK',
    data: {
      status: 'completed',
      payment_token: 'tok_ok_001',
      amount_xof: Number(premiumPlan.price_monthly_xof),
      currency: 'XOF',
      metadata: { invoice_id: okInvId, restaurant_id: rid },
    },
  };
  const okRaw = JSON.stringify(okPayloadObj);
  const okSig = crypto.createHmac('sha512', PLATFORM_WEBHOOK_SECRET).update(okRaw).digest('hex');
  const okWh = await req('/api/public/webhooks/payments', {
    method: 'POST',
    rawBody: okRaw,
    headers: { 'x-paystack-signature': okSig },
  });
  assert.equal(okWh.status, 200, JSON.stringify(okWh.data));
  const afterOkSub = await kx('subscriptions').where('id', subId).first();
  assert.equal(afterOkSub.status, 'ACTIVE');

  // 11. Lifecycle expiration -> access strictly denied by requirePlanFeature (while billing remains accessible)
  const pastIso = new Date(Date.now() - 20 * 86_400_000).toISOString();
  await kx('subscriptions').where('id', subId).update({
    status: 'ACTIVE',
    current_period_end: pastIso,
    grace_period_ends_at: null,
    past_due_since: null,
  });

  const deniedFeature = await req('/api/restaurant/orders', { token: ownerToken });
  assert.equal(deniedFeature.status, 403, 'Accès aux modules payants doit être refusé après expiration');
  assert.equal(deniedFeature.data.code, 'SUBSCRIPTION_INACTIVE');

  // Self-service billing portal MUST remain accessible so owner can renew
  const stillCanBill = await req('/api/restaurant/subscription', { token: ownerToken });
  assert.equal(stillCanBill.status, 200);
  assert.equal(stillCanBill.data.effectiveSubscription.effectiveStatus, 'EXPIRED');

  // Cron lifecycle transitions to PAST_DUE then EXPIRED and generates notifications
  await runSaasLifecycleAndNotifications(Date.now(), kx);
  const subAfterCron1 = await kx('subscriptions').where('id', subId).first();
  assert.equal(subAfterCron1.status, 'PAST_DUE');
  await runSaasLifecycleAndNotifications(Date.now() + 10 * 86_400_000, kx);
  const subAfterCron2 = await kx('subscriptions').where('id', subId).first();
  assert.equal(subAfterCron2.status, 'EXPIRED');

  // 12. Reactivate via autonomous payment -> access restored
  const reactRes = await req('/api/restaurant/subscription/reactivate', {
    method: 'POST',
    token: ownerToken,
    body: { paymentMethod: 'WAVE' },
  });
  assert.equal(reactRes.status, 200, JSON.stringify(reactRes.data));
  const restoredFeature = await req('/api/restaurant/orders', { token: ownerToken });
  assert.equal(restoredFeature.status, 200, 'L’accès doit être rétabli après réactivation');

  // 13. Cancel immediate -> CANCELLED & blocked
  const cancelRes = await req('/api/restaurant/subscription/cancel', {
    method: 'POST',
    token: ownerToken,
    body: { reason: 'Test résiliation', immediate: true },
  });
  assert.equal(cancelRes.status, 200);
  assert.equal(cancelRes.data.status, 'CANCELLED');
  const blockedCancelled = await req('/api/restaurant/orders', { token: ownerToken });
  assert.equal(blockedCancelled.status, 403);
  assert.equal(blockedCancelled.data.code, 'SUBSCRIPTION_INACTIVE');

  // 14. Check SuperAdmin commercial dashboard & subscriber admin APIs directly via DB/service
  const superAdmin = await kx('users').where('global_role', 'SUPER_ADMIN').first();
  assert.ok(superAdmin, 'SuperAdmin seed introuvable');
  const { getSaasCommercialDashboard, listSubscribersAdmin, adminTransitionSubscription } =
    await import('../server/services/saasBillingService.ts');
  const saasDash = await getSaasCommercialDashboard(kx);
  assert.ok(saasDash.kpis.totalSubscribers >= 1);
  assert.ok(saasDash.kpis.collectedRevenueXof > 0);
  assert.equal(typeof saasDash.statusBreakdown.CANCELLED, 'number');

  const subsAdmin = await listSubscribersAdmin({ search: 'Groupe Hôtelier Lagune CI' }, kx);
  assert.equal(subsAdmin.length, 1);
  assert.equal(subsAdmin[0].usage.establishmentsCount, 2);

  await adminTransitionSubscription(
    {
      sessionId: 'ses_sa',
      userId: String(superAdmin.id),
      email: String(superAdmin.email || 'admin@test'),
      emailAddress: null,
      username: null,
      fullName: 'Super Admin',
      role: 'SUPER_ADMIN',
      userStatus: 'ACTIVE',
      restaurantId: null,
      restaurantName: null,
      restaurantSlug: null,
      restaurantLogoUrl: null,
      restaurantStatus: null,
      planCode: null,
      planName: null,
      planFeatures: null,
      permissions: [],
    },
    subId,
    'ACTIVE',
    'Réactivation test SuperAdmin',
  );
  const finalSub = await kx('subscriptions').where('id', subId).first();
  assert.equal(finalSub.status, 'ACTIVE');

  // 15. Verify billing history includes transactions, events, and notifications
  const histRes = await req('/api/restaurant/subscription/history', { token: ownerToken });
  assert.equal(histRes.status, 200);
  assert.ok(histRes.data.transactions.length >= 4);
  assert.ok(histRes.data.events.length >= 4);
  assert.ok(histRes.data.notifications.length >= 3);
});
