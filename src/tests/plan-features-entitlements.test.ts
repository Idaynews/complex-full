import test from 'node:test';
import assert from 'node:assert/strict';
import http from 'node:http';
import { closeDatabase, getKnex, initTestDatabase } from '../server/db.ts';
import { createExpressApp } from '../server/app.ts';
import {
  PLAN_FEATURE_CATALOG,
  getDefaultPlanFeatureFlags,
} from '../shared/planFeatures.ts';

let server: http.Server;
let baseUrl: string;
let prevNodeEnv: string | undefined;

async function req(
  path: string,
  options: { method?: string; token?: string; body?: unknown } = {},
) {
  const headers: Record<string, string> = {};
  if (options.body !== undefined) {
    headers['Content-Type'] = 'application/json';
  }
  if (options.token) {
    headers['Authorization'] = `Bearer ${options.token}`;
  }
  const res = await fetch(`${baseUrl}${path}`, {
    method: options.method || 'GET',
    headers,
    body: options.body !== undefined ? JSON.stringify(options.body) : undefined,
  });
  const data = await res.json().catch(() => ({}));
  return { status: res.status, data };
}

test.before(async () => {
  prevNodeEnv = process.env.NODE_ENV;
  process.env.NODE_ENV = 'development';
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
});

test('Super-Admin plan checkboxes persist featureFlags, enforce multi_site & unchecked modules, and support self-service plan switching', async () => {
  // 1. Login as Super-Admin
  const saLogin = await req('/api/auth/login', {
    method: 'POST',
    body: { email: 'superadmin@restomax.ci', password: 'RestoMax2026!' },
  });
  assert.equal(saLogin.status, 200);
  const saToken = saLogin.data.token as string;

  // 2. Super-Admin plans list exposes normalized featureFlags with multi_site enabled ONLY on PREMIUM by default
  const plansRes = await req('/api/superadmin/plans', { token: saToken });
  assert.equal(plansRes.status, 200);
  const essentiel = plansRes.data.plans.find((p: { code: string }) => p.code === 'ESSENTIEL');
  const pro = plansRes.data.plans.find((p: { code: string }) => p.code === 'PROFESSIONNEL');
  const premium = plansRes.data.plans.find((p: { code: string }) => p.code === 'PREMIUM');
  assert.ok(essentiel && pro && premium);
  assert.equal(essentiel.featureFlags.multi_site, false);
  assert.equal(pro.featureFlags.multi_site, false);
  assert.equal(premium.featureFlags.multi_site, true);

  // 3. Register a restaurant on ESSENTIEL plan
  const reg = await req('/api/auth/register-restaurant', {
    method: 'POST',
    body: {
      restaurantName: 'Maquis Essentiel Test',
      city: 'Abidjan',
      ownerName: 'Awa Koné',
      email: 'awa.essentiel@test.ci',
      phone: '+225 07 11 22 33 44',
      password: 'PasswordEssentiel2026!',
      planCode: 'ESSENTIEL',
    },
  });
  assert.equal(reg.status, 201);
  const ownerToken = reg.data.token as string;
  assert.equal(reg.data.user.planCode, 'ESSENTIEL');
  assert.equal(reg.data.user.planFeatures.pos, true);
  assert.equal(reg.data.user.planFeatures.stocks_recipes, false);
  assert.equal(reg.data.user.planFeatures.finance_accounting, false);
  assert.equal(reg.data.user.planFeatures.multi_site, false);

  // 4. Verify unchecked features return 403 Forbidden
  const lockedChecks = [
    { path: '/api/restaurant/stocks', method: 'GET' },
    { path: '/api/restaurant/reservations', method: 'GET' },
    { path: '/api/restaurant/customers', method: 'GET' },
    { path: '/api/restaurant/finance', method: 'GET' },
    { path: '/api/restaurant/b2b-invoices', method: 'GET' },
    { path: '/api/restaurant/shifts', method: 'GET' },
    { path: '/api/restaurant/venues', method: 'GET' },
    { path: '/api/restaurant/venues/consolidated', method: 'GET' },
    {
      path: '/api/restaurant/venues',
      method: 'POST',
      body: { name: 'Filiale Interdite', city: 'Yamoussoukro' },
    },
  ];
  for (const check of lockedChecks) {
    const res = await req(check.path, {
      method: check.method,
      token: ownerToken,
      body: check.body,
    });
    assert.equal(
      res.status,
      403,
      `Expected 403 for ${check.method} ${check.path} on ESSENTIEL, got ${res.status}`,
    );
  }

  // 5. Checked ESSENTIEL features still work
  const ordersRes = await req('/api/restaurant/orders', { token: ownerToken });
  assert.equal(ordersRes.status, 200);
  const tablesRes = await req('/api/restaurant/tables', { token: ownerToken });
  assert.equal(tablesRes.status, 200);

  // 6. Renewing the SAME plan succeeds (201)
  const renewAttempt = await req('/api/restaurant/subscription/checkout', {
    method: 'POST',
    token: ownerToken,
    body: { planId: essentiel.id, billingCycle: 'MONTHLY', paymentMethod: 'WAVE' },
  });
  assert.equal(renewAttempt.status, 201);

  // 7. Super-Admin enables multi_site and stocks_recipes on ESSENTIEL via featureFlags checkboxes
  const customFlags = {
    ...getDefaultPlanFeatureFlags('ESSENTIEL'),
    stocks_recipes: true,
    multi_site: true,
  };
  const patchPlan = await req(`/api/superadmin/plans/${essentiel.id}`, {
    method: 'PATCH',
    token: saToken,
    body: { featureFlags: customFlags },
  });
  assert.equal(patchPlan.status, 200);

  // Public plans immediately reflect the synced feature labels & flags
  const pubPlans = await req('/api/public/plans');
  assert.equal(pubPlans.status, 200);
  const pubEssentiel = pubPlans.data.plans.find((p: { id: string }) => p.id === essentiel.id);
  assert.equal(pubEssentiel.featureFlags.multi_site, true);
  assert.equal(pubEssentiel.featureFlags.stocks_recipes, true);
  const multiLabel = PLAN_FEATURE_CATALOG.find((f) => f.key === 'multi_site')!.label;
  assert.ok(pubEssentiel.features.includes(multiLabel));

  // Owner immediately gains access to stocks and multi-site branch creation + switch
  const meAfter = await req('/api/auth/me', { token: ownerToken });
  assert.equal(meAfter.status, 200);
  assert.equal(meAfter.data.user.planFeatures.multi_site, true);
  assert.equal(meAfter.data.user.planFeatures.stocks_recipes, true);

  const stocksAfter = await req('/api/restaurant/stocks', { token: ownerToken });
  assert.equal(stocksAfter.status, 200);

  const branchBlockedByQuota = await req('/api/restaurant/venues', {
    method: 'POST',
    token: ownerToken,
    body: { name: 'Maquis Essentiel Filiale 2', city: 'Bouaké' },
  });
  assert.equal(branchBlockedByQuota.status, 403);
  assert.match(String(branchBlockedByQuota.data.error || ''), /d’établissements/i);

  const raiseQuota = await req(`/api/superadmin/plans/${essentiel.id}`, {
    method: 'PATCH',
    token: saToken,
    body: { maxEstablishments: 3 },
  });
  assert.equal(raiseQuota.status, 200);

  const branchCreate = await req('/api/restaurant/venues', {
    method: 'POST',
    token: ownerToken,
    body: { name: 'Maquis Essentiel Filiale 2', city: 'Bouaké' },
  });
  assert.equal(branchCreate.status, 201);
  const branchId = branchCreate.data.venue.restaurantId as string;

  const switchVenueRes = await req('/api/auth/switch-venue', {
    method: 'POST',
    token: ownerToken,
    body: { restaurantId: branchId },
  });
  assert.equal(switchVenueRes.status, 200);
  assert.equal(switchVenueRes.data.user.restaurantId, branchId);

  // Verify database column persists feature_flags_json properly
  const rawPlan = await getKnex()('plans').where('id', essentiel.id).first();
  const storedFlags = JSON.parse(String(rawPlan.feature_flags_json));
  assert.equal(storedFlags.multi_site, true);
  assert.equal(storedFlags.finance_accounting, false);

  // 8. Self-service plan switch to PREMIUM via checkout delegates to changeSubscriptionPlan (201)
  const financeBeforeSwitch = await req('/api/restaurant/finance', { token: ownerToken });
  assert.equal(financeBeforeSwitch.status, 403);

  const switchAttempt = await req('/api/restaurant/subscription/checkout', {
    method: 'POST',
    token: ownerToken,
    body: { planId: premium.id, billingCycle: 'MONTHLY', paymentMethod: 'WAVE' },
  });
  assert.equal(switchAttempt.status, 201);

  const financeAfterSwitch = await req('/api/restaurant/finance', { token: ownerToken });
  assert.equal(financeAfterSwitch.status, 200);
});
