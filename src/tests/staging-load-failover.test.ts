import test, { mock } from 'node:test';
import assert from 'node:assert/strict';
import dns from 'node:dns/promises';
import http from 'node:http';
import crypto from 'node:crypto';
import { WebSocket } from 'ws';
import {
  closeDatabase,
  getKnex,
  initTestDatabase,
} from '../server/db.ts';
import { createExpressApp } from '../server/app.ts';
import {
  closeClusterPubSub,
  deliverLocalRoomEvent,
  getWebSocketStats,
  registerClusterPublisher,
  registerFallbackClusterPublisher,
  setupWebSocketServer,
} from '../server/ws.ts';
import {
  enqueueFailedEmail,
  processPendingEmailQueue,
} from '../server/services/emailQueueService.ts';
import { sendCriticalStockAlertEmail } from '../server/services/mailer.ts';
import { signUniversalWebhookPayload } from '../server/services/paymentGatewayService.ts';
import {
  certifyFneInvoice,
  retryPendingFneInvoices,
  updateFneSettings,
} from '../server/services/restaurant/fneService.ts';
import { encryptSecret } from '../server/secrets.ts';
import { publicRepository } from '../server/repositories/publicRepository.ts';
import type { AuthContext } from '../server/auth.ts';

let server: http.Server;
let baseUrl: string;
let port: number;
const prevEnv: Record<string, string | undefined> = {};

async function req(
  path: string,
  options: {
    method?: string;
    token?: string;
    headers?: Record<string, string>;
    body?: unknown;
  } = {},
) {
  const headers: Record<string, string> = { ...(options.headers || {}) };
  let rawBody: string | undefined;
  if (options.body !== undefined) {
    headers['Content-Type'] = 'application/json';
    rawBody =
      typeof options.body === 'string'
        ? options.body
        : JSON.stringify(options.body);
  }
  if (options.token) {
    headers['Authorization'] = `Bearer ${options.token}`;
  }
  const res = await fetch(`${baseUrl}${path}`, {
    method: options.method || 'GET',
    headers,
    body: rawBody,
  });
  const data = await res.json().catch(() => ({}));
  return { status: res.status, data };
}

test.before(async () => {
  for (const key of ['PAYMENT_WEBHOOK_SECRET']) {
    prevEnv[key] = process.env[key];
  }
  process.env.PAYMENT_WEBHOOK_SECRET = 'whsec_staging_test_secret_2026';

  await initTestDatabase(':memory:');
  const app = createExpressApp();
  server = http.createServer(app);
  setupWebSocketServer(server);
  await new Promise<void>((resolve) => {
    server.listen(0, '127.0.0.1', () => resolve());
  });
  port = (server.address() as { port: number }).port;
  baseUrl = `http://127.0.0.1:${port}`;
});

test.after(async () => {
  await closeClusterPubSub();
  await closeDatabase();
  await new Promise<void>((resolve) => server.close(() => resolve()));
  for (const [k, v] of Object.entries(prevEnv)) {
    if (v === undefined) delete process.env[k];
    else process.env[k] = v;
  }
});

test('1. Redis failover transparently routes cluster broadcasts through standby PG fallback without dropping clients', async () => {
  const login = await req('/api/auth/login', {
    method: 'POST',
    body: { email: 'proprietaire@lesillage.ci', password: 'RestoMax2026!' },
  });
  assert.equal(login.status, 200);
  const token = login.data.token as string;

  const fallbackDeliveries: Array<{ room: string; event: string; payload: unknown }> = [];
  let redisHealthy = true;

  registerClusterPublisher(async (envelope) => {
    if (!redisHealthy) {
      throw new Error('Redis WebSocket publisher non connecté.');
    }
    deliverLocalRoomEvent(
      envelope.room,
      `${envelope.event}:cluster_primary`,
      envelope.payload,
      envelope.timestamp,
    );
  }, 'REDIS_PUBSUB');

  registerFallbackClusterPublisher(async (envelope) => {
    fallbackDeliveries.push({
      room: envelope.room,
      event: envelope.event,
      payload: envelope.payload,
    });
    deliverLocalRoomEvent(
      envelope.room,
      `${envelope.event}:pg_fallback`,
      envelope.payload,
      envelope.timestamp,
    );
  }, 'PG_LISTEN_NOTIFY');

  const receivedTypes: string[] = [];
  await new Promise<void>((resolve, reject) => {
    const ws = new WebSocket(
      `ws://127.0.0.1:${port}/ws?room=${encodeURIComponent('restaurant:rest_sillage_01')}`,
      { headers: { Authorization: `Bearer ${token}` } },
    );
    const timeout = setTimeout(() => {
      ws.terminate();
      reject(new Error(`WS failover timed out at step=${step}, received=${receivedTypes.join(',')}`));
    }, 10_000);

    let step = 0;
    ws.on('message', async (raw) => {
      try {
        const msg = JSON.parse(String(raw)) as { type: string };
        receivedTypes.push(msg.type);

        if (msg.type === 'connection:ready' && step === 0) {
          step = 1;
          // Phase 1: Redis healthy -> primary pubsub active
          const r1 = await req('/api/public/store/le-sillage-lagune/orders', {
            method: 'POST',
            body: {
              orderType: 'CLICK_COLLECT',
              scheduledSlot: 'Dans 30 min',
              customerName: 'Failover Phase 1',
              customerPhone: '0701020301',
              items: [{ menuItemId: 'itm_capitaine', quantity: 1 }],
            },
          });
          assert.equal(r1.status, 201);
        } else if (msg.type === 'order:created:cluster_primary' && step === 1) {
          step = 2;
          // Phase 2: Simulate Redis outage -> transparent standby PG fallback
          redisHealthy = false;
          const r2 = await req('/api/public/store/le-sillage-lagune/orders', {
            method: 'POST',
            body: {
              orderType: 'CLICK_COLLECT',
              scheduledSlot: 'Dans 30 min',
              customerName: 'Failover Phase 2',
              customerPhone: '0701020302',
              items: [{ menuItemId: 'itm_capitaine', quantity: 1 }],
            },
          });
          assert.equal(r2.status, 201);
        } else if (msg.type === 'order:created:pg_fallback' && step === 2) {
          step = 3;
          // Phase 3: Redis recovers -> primary resumes cleanly
          redisHealthy = true;
          const r3 = await req('/api/public/store/le-sillage-lagune/orders', {
            method: 'POST',
            body: {
              orderType: 'CLICK_COLLECT',
              scheduledSlot: 'Dans 30 min',
              customerName: 'Failover Phase 3',
              customerPhone: '0701020303',
              items: [{ menuItemId: 'itm_capitaine', quantity: 1 }],
            },
          });
          assert.equal(r3.status, 201);
        } else if (msg.type === 'order:created:cluster_primary' && step === 3) {
          clearTimeout(timeout);
          ws.close();
          resolve();
        }
      } catch (err) {
        clearTimeout(timeout);
        ws.terminate();
        reject(err);
      }
    });
    ws.on('error', (err) => {
      clearTimeout(timeout);
      reject(err);
    });
  });

  const stats = getWebSocketStats();
  assert.ok(stats.failoverTransitions >= 1);
  assert.ok(fallbackDeliveries.length >= 1);
  assert.ok(receivedTypes.includes('order:created:pg_fallback'));

  registerFallbackClusterPublisher(null);
  registerClusterPublisher(null);
});

test('2. Email relay transient failure queues email and delivers cleanly on recovery', async () => {
  const previous = {
    apiKey: process.env.RESEND_API_KEY,
    relayUrl: process.env.EMAIL_RELAY_URL,
    signingSecret: process.env.EMAIL_RELAY_SIGNING_SECRET,
    resendFrom: process.env.RESEND_FROM,
    fetch: globalThis.fetch,
  };
  delete process.env.RESEND_API_KEY;
  process.env.EMAIL_RELAY_URL = 'https://mail-relay.example.invalid/functions/v1/restomax-mailer';
  process.env.EMAIL_RELAY_SIGNING_SECRET = 'unit-test-stock-alert-signing-root';
  process.env.RESEND_FROM = 'RestoMAX <no-reply@example.com>';

  let temporarilyUnavailable = true;
  let apiCalls = 0;
  const deliveredPayloads: Array<Record<string, unknown>> = [];
  globalThis.fetch = (async (input: RequestInfo | URL, init?: RequestInit) => {
    if (String(input) === process.env.EMAIL_RELAY_URL) {
      apiCalls += 1;
      if (temporarilyUnavailable) {
        return Response.json({ error: 'Temporary relay outage' }, { status: 503 });
      }
      deliveredPayloads.push(JSON.parse(String(init?.body)) as Record<string, unknown>);
      return Response.json({ id: `email_retry_test_${apiCalls}` }, { status: 200 });
    }
    return previous.fetch(input, init);
  }) as typeof fetch;

  try {
    const payload = {
      restaurantName: 'Le Sillage Lagune',
      stockName: 'Capitaine frais',
      stockSection: 'KITCHEN' as const,
      quantity: 1,
      minThreshold: 5,
      unit: 'kg',
      supplierName: 'Pêcherie Port-Bouët',
      recipients: ['chef@lesillage.ci'],
    };
    const failedAttempt = await sendCriticalStockAlertEmail(payload);
    assert.equal(failedAttempt.dispatched, false);
    assert.equal(failedAttempt.status, 'FAILED');
    assert.match(failedAttempt.errorMessage || '', /Mailer relay HTTP 503/);

    const queueId = await enqueueFailedEmail({
      restaurantId: 'rest_sillage_01',
      jobType: 'CRITICAL_STOCK_ALERT',
      recipientEmail: 'chef@lesillage.ci',
      subject: 'Alerte Stock Capitaine frais',
      immediate: true,
      errorMessage: failedAttempt.errorMessage,
      payload,
    });

    // Resend still unavailable -> retry is rescheduled without losing the job.
    const retryWhileDown = await processPendingEmailQueue({
      queueIds: [queueId],
      forceDue: true,
    });
    assert.equal(retryWhileDown.rescheduled, 1);
    assert.equal(apiCalls, 2);

    // API recovers -> the same queued message is delivered exactly once.
    temporarilyUnavailable = false;
    const retryRecovered = await processPendingEmailQueue({
      queueIds: [queueId],
      forceDue: true,
    });
    assert.equal(retryRecovered.sent, 1);
    assert.equal(apiCalls, 3);
    assert.equal(deliveredPayloads.length, 1);
    assert.ok(
      `${String(deliveredPayloads[0].subject)} ${String(deliveredPayloads[0].text || '')} ${String(deliveredPayloads[0].html || '')}`.includes('Capitaine frais'),
    );
    assert.deepEqual(deliveredPayloads[0].to, ['chef@lesillage.ci']);
  } finally {
    if (previous.apiKey === undefined) delete process.env.RESEND_API_KEY;
    else process.env.RESEND_API_KEY = previous.apiKey;
    if (previous.relayUrl === undefined) delete process.env.EMAIL_RELAY_URL;
    else process.env.EMAIL_RELAY_URL = previous.relayUrl;
    if (previous.signingSecret === undefined) delete process.env.EMAIL_RELAY_SIGNING_SECRET;
    else process.env.EMAIL_RELAY_SIGNING_SECRET = previous.signingSecret;
    if (previous.resendFrom === undefined) delete process.env.RESEND_FROM;
    else process.env.RESEND_FROM = previous.resendFrom;
    globalThis.fetch = previous.fetch;
  }
});

test('3. Concurrent payment webhook HMAC replay burst stays idempotent while invalid signatures fail with 401', async () => {
  const kx = getKnex();
  const orderId = `ord_wh_${crypto.randomBytes(4).toString('hex')}`;
  const paymentId = `pay_wh_${crypto.randomBytes(4).toString('hex')}`;
  const paymentToken = `tok_wh_${crypto.randomBytes(6).toString('hex')}`;
  const now = new Date().toISOString();

  await publicRepository.insertPublicOrderTransaction({
    orderId,
    restaurantId: 'rest_sillage_01',
    orderNumber: `CMD-WH-${Date.now().toString().slice(-5)}`,
    orderType: 'CLICK_COLLECT',
    tableId: null,
    customerName: 'Client Webhook Charge',
    customerPhone: '0701020304',
    deliveryAddress: '',
    deliveryZone: '',
    deliveryFeeXof: 0,
    scheduledSlot: 'Dans 30 min',
    promoCode: '',
    loyaltyPointsUsed: 0,
    subtotalHtXof: 10169,
    discountXof: 0,
    taxXof: 1831,
    totalXof: 12000,
    notes: '',
    idempotencyKey: null,
    now,
    lines: [
      {
        id: `oitm_${crypto.randomBytes(4).toString('hex')}`,
        menuItemId: 'itm_capitaine',
        name: 'Capitaine braisé',
        station: 'KITCHEN',
        unitPriceXof: 12000,
        optionsSummary: '',
        optionsDeltaXof: 0,
        quantity: 1,
        lineTotalXof: 12000,
        notes: '',
      },
    ],
  });

  await publicRepository.insertPublicOrderPayment({
    paymentId,
    restaurantId: 'rest_sillage_01',
    orderId,
    amountXof: 12000,
    method: 'WAVE',
    mode: 'TEST',
    reference: `WEB-TST-${Date.now().toString().slice(-5)}`,
    idempotencyKey: null,
    newPaidXof: 0,
    fullyPaid: false,
    status: 'PENDING',
    provider: 'UNIVERSAL_API',
    providerToken: paymentToken,
    now,
  });

  const payload = {
    provider: 'UNIVERSAL_API',
    data: {
      payment_token: paymentToken,
      status: 'completed',
      amount_xof: 12000,
      currency: 'XOF',
      metadata: {
        payment_id: paymentId,
        order_id: orderId,
        restaurant_id: 'rest_sillage_01',
      },
    },
  };
  const rawBody = JSON.stringify(payload);
  const validSig = signUniversalWebhookPayload(
    rawBody,
    process.env.PAYMENT_WEBHOOK_SECRET!,
  );

  // Invalid signature -> 401
  const badRes = await req('/api/public/webhooks/payments', {
    method: 'POST',
    headers: { 'x-payment-signature': '0'.repeat(64) },
    body: rawBody,
  });
  assert.equal(badRes.status, 401);

  // 10 concurrent identical signed webhooks
  const burstResults = await Promise.all(
    Array.from({ length: 10 }, () =>
      req('/api/public/webhooks/payments', {
        method: 'POST',
        headers: { 'x-payment-signature': validSig },
        body: rawBody,
      }),
    ),
  );
  for (const r of burstResults) {
    assert.equal(r.status, 200);
    assert.equal(r.data.ok, true);
  }

  const paidOrder = (await kx('orders')
    .select('paid_xof', 'total_xof')
    .where({ id: orderId, restaurant_id: 'rest_sillage_01' })
    .first()) as { paid_xof: number; total_xof: number };
  assert.equal(Number(paidOrder.paid_xof), 12000);
  assert.equal(Number(paidOrder.total_xof), 12000);
});

test('4. FNE PRODUCTION sync handles DGI 503 outage via PENDING_SYNC queue and recovers automatically on retry', async () => {
  const originalFetch = globalThis.fetch;
  let dgiHealthy = false;
  let dgiCalls = 0;

  // Enable encrypted key & PRODUCTION mode pointing at sandboxed test domain
  const kx = getKnex();
  await kx('restaurants')
    .where('id', 'rest_sillage_01')
    .update({
      fne_enabled: 1,
      fne_mode: 'PRODUCTION',
      fne_ncc: '2600991A',
      fne_api_url: 'https://sandbox.dgi-fne.gouv.ci/ws/invoices/sign',
      fne_api_key: encryptSecret('dgi_live_test_key_2026'),
    });

  globalThis.fetch = (async (input: RequestInfo | URL, init?: RequestInit) => {
    const urlStr = typeof input === 'string' ? input : input.toString();
    if (urlStr.startsWith('https://sandbox.dgi-fne.gouv.ci/')) {
      dgiCalls += 1;
      if (!dgiHealthy) {
        return new Response(
          JSON.stringify({ message: 'DGI Maintenance 503' }),
          { status: 503, headers: { 'Content-Type': 'application/json' } },
        );
      }
      return new Response(
        JSON.stringify({
          reference: `DGI-OK-${dgiCalls}`,
          token: `DGI-REAL-TOKEN-${dgiCalls}`,
        }),
        { status: 200, headers: { 'Content-Type': 'application/json' } },
      );
    }
    return originalFetch(input, init);
  }) as typeof fetch;

  const ownerRow = (await kx('users')
    .select('id')
    .where({ email: 'proprietaire@lesillage.ci' })
    .first()) as { id: string } | undefined;
  assert.ok(ownerRow?.id, 'Seeded owner user must exist');

  const dnsStub = mock.method(dns, 'lookup', async () => [
    { address: '93.184.216.34', family: 4 },
  ]);

  try {
    const ownerAuth: AuthContext = {
      sessionId: 'ses_staging_fne_test',
      userId: ownerRow.id,
      email: 'proprietaire@lesillage.ci',
      emailAddress: 'proprietaire@lesillage.ci',
      username: null,
      fullName: 'Propriétaire Le Sillage',
      role: 'OWNER',
      userStatus: 'ACTIVE',
      restaurantId: 'rest_sillage_01',
      restaurantName: 'Le Sillage Lagune',
      restaurantSlug: 'le-sillage-lagune',
      restaurantLogoUrl: null,
      restaurantStatus: 'ACTIVE',
      permissions: ['finance:read', 'finance:write'],
      planCode: 'PREMIUM',
      planName: 'Premium',
      planFeatures: null,
    };

    const created = await certifyFneInvoice(ownerAuth, {
      sourceType: 'MANUAL',
      clientType: 'B2B',
      clientName: 'Groupe Lagune SA',
      clientCompany: 'Groupe Lagune SA',
      clientNcc: '2100445B',
      items: [
        {
          description: 'Menu Déjeuner Direction',
          quantity: 4,
          unitPriceHtXof: 10000,
          taxRatePercent: 18,
        },
      ],
    });
    assert.equal(created.status, 'PENDING_SYNC');
    assert.match(created.lastError ?? '', /503/);

    dgiHealthy = true;
    const retryRes = await retryPendingFneInvoices({
      restaurantId: 'rest_sillage_01',
      forceDue: true,
    });
    assert.ok(retryRes.certified >= 1);

    const row = (await kx('fne_invoices')
      .select('status', 'fne_token', 'fne_reference')
      .where({ id: created.id, restaurant_id: 'rest_sillage_01' })
      .first()) as { status: string; fne_token: string; fne_reference: string };
    assert.equal(row.status, 'CERTIFIED');
    assert.match(row.fne_token, /^DGI-REAL-TOKEN-/);

    // Restore default SANDBOX mode
    await updateFneSettings(ownerAuth, { fneMode: 'SANDBOX', fneApiUrl: '' });
  } finally {
    dnsStub.mock.restore();
    globalThis.fetch = originalFetch;
  }
});
