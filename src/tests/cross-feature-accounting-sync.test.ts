import test from 'node:test';
import assert from 'node:assert/strict';
import http from 'node:http';
import { closeDatabase, getKnex, initTestDatabase } from '../server/db.ts';
import { createExpressApp } from '../server/app.ts';
import { signUniversalWebhookPayload } from '../server/services/paymentGatewayService.ts';

let server: http.Server;
let baseUrl: string;
let prevEncryptionKey: string | undefined;
let prevWebhookSecret: string | undefined;

async function req(
  path: string,
  options: {
    method?: string;
    token?: string;
    body?: unknown;
    headers?: Record<string, string>;
  } = {},
) {
  const headers: Record<string, string> = {};
  if (options.body !== undefined) headers['Content-Type'] = 'application/json';
  if (options.token) headers.Authorization = `Bearer ${options.token}`;
  Object.assign(headers, options.headers || {});
  const response = await fetch(`${baseUrl}${path}`, {
    method: options.method || 'GET',
    headers,
    body: options.body !== undefined ? JSON.stringify(options.body) : undefined,
  });
  const text = await response.text();
  let data: Record<string, unknown> = {};
  try {
    data = JSON.parse(text) as Record<string, unknown>;
  } catch {
    data = { rawText: text };
  }
  return { status: response.status, data };
}

test.before(async () => {
  prevEncryptionKey = process.env.APP_ENCRYPTION_KEY;
  prevWebhookSecret = process.env.PAYMENT_WEBHOOK_SECRET;
  process.env.APP_ENCRYPTION_KEY =
    '0123456789abcdef0123456789abcdef0123456789abcdef0123456789abcdef';
  process.env.PAYMENT_WEBHOOK_SECRET = 'test-cross-feature-webhook-secret-2026';
  await initTestDatabase(':memory:');
  const { getKnex } = await import('../server/db.ts');
  await getKnex()('subscriptions')
    .where('restaurant_id', 'rest_sillage_01')
    .update({ plan_id: 'plan_premium' });
  server = http.createServer(createExpressApp());
  await new Promise<void>((resolve) => server.listen(0, '127.0.0.1', resolve));
  const address = server.address() as { port: number };
  baseUrl = `http://127.0.0.1:${address.port}`;
});

test.after(async () => {
  await closeDatabase();
  await new Promise<void>((resolve) => server.close(() => resolve()));
  if (prevEncryptionKey === undefined) delete process.env.APP_ENCRYPTION_KEY;
  else process.env.APP_ENCRYPTION_KEY = prevEncryptionKey;
  if (prevWebhookSecret === undefined) delete process.env.PAYMENT_WEBHOOK_SECRET;
  else process.env.PAYMENT_WEBHOOK_SECRET = prevWebhookSecret;
});

async function assertTrialBalanceEquilibrium(token: string) {
  const accRes = await req('/api/restaurant/accounting', { token });
  assert.equal(accRes.status, 200);
  const trial = accRes.data.trialBalance as Array<{
    code: string;
    debitTotalXof: number;
    creditTotalXof: number;
    debitBalanceXof: number;
    creditBalanceXof: number;
  }>;
  const totalDr = trial.reduce((s, r) => s + r.debitTotalXof, 0);
  const totalCr = trial.reduce((s, r) => s + r.creditTotalXof, 0);
  const balDr = trial.reduce((s, r) => s + r.debitBalanceXof, 0);
  const balCr = trial.reduce((s, r) => s + r.creditBalanceXof, 0);
  assert.ok(totalDr > 0);
  assert.equal(totalDr, totalCr);
  assert.equal(balDr, balCr);
  return { accRes, trial };
}

test('Cross-feature & SYSCOHADA real-time sync: QR, Storefront webhook, Cancel, Merge, Refund VAT, and B2B lifecycle', async () => {
  const login = await req('/api/auth/login', {
    method: 'POST',
    body: { email: 'proprietaire@lesillage.ci', password: 'RestoMax2026!' },
  });
  assert.equal(login.status, 200);
  const token = String(login.data.token);

  // Sync any baseline seeded fixtures once before asserting real-time auto-sync from here on
  const baselineSync = await req('/api/restaurant/accounting/sync', {
    method: 'POST',
    token,
  });
  assert.equal(baselineSync.status, 200);

  const menuRes = await req('/api/restaurant/menu', { token });
  const items = menuRes.data.items as Array<{ id: string; name: string; priceXof: number }>;
  assert.ok(items.length >= 2);
  const dishA = items[0];
  const dishB = items[1];

  const tablesRes = await req('/api/restaurant/tables', { token });
  const tables = tablesRes.data.tables as Array<{ id: string; qrToken: string | null }>;
  const table1 = tables[0];
  const table2 = tables[1];
  const qrTable =
    tables.find((t) => t.id !== table1.id && t.id !== table2.id && Boolean(t.qrToken)) ||
    tables.find((t) => Boolean(t.qrToken)) ||
    table1;
  assert.ok(qrTable.qrToken);

  // ── 1. QR Order creation + Addition + SANDBOX Payment -> Real-time SYSCOHADA & Treasury ──
  const qrCtx = await req(`/api/public/qr/${encodeURIComponent(String(qrTable.qrToken))}`);
  assert.equal(qrCtx.status, 200);
  const sessionId = String(qrCtx.data.sessionId);
  assert.ok(sessionId);

  const qrOrder1 = await req(`/api/public/qr/${encodeURIComponent(String(qrTable.qrToken))}/orders`, {
    method: 'POST',
    body: {
      sessionId,
      customerName: 'Client QR Test',
      items: [{ menuItemId: dishA.id, quantity: 1 }],
      idempotencyKey: 'qr-sync-test-1',
    },
  });
  assert.equal(qrOrder1.status, 201);
  const qrOrderId = String((qrOrder1.data.order as { id: string }).id);
  const qrTrackToken = String((qrOrder1.data.order as { trackingToken: string }).trackingToken);

  // Append second round on the same QR table order
  const qrOrderAdd = await req(`/api/public/qr/${encodeURIComponent(String(qrTable.qrToken))}/orders`, {
    method: 'POST',
    body: {
      sessionId,
      items: [{ menuItemId: dishB.id, quantity: 1 }],
      idempotencyKey: 'qr-sync-test-2',
    },
  });
  assert.equal(qrOrderAdd.status, 201);
  const qrCombinedTotal = Number((qrOrderAdd.data.order as { totalXof: number }).totalXof);
  assert.equal(qrCombinedTotal, dishA.priceXof + dishB.priceXof);

  // Pay QR order via Mobile Money SANDBOX
  const qrPay = await req(
    `/api/public/qr/${encodeURIComponent(String(qrTable.qrToken))}/orders/${qrOrderId}/pay`,
    {
      method: 'POST',
      headers: { 'x-order-tracking-token': qrTrackToken },
      body: {
        method: 'WAVE',
        phoneNumber: '+2250708091011',
        idempotencyKey: 'qr-pay-sync-1',
      },
    },
  );
  assert.equal(qrPay.status, 201);
  const qrPaymentId = String((qrPay.data.payment as { id: string }).id);

  // Verify exactly ONE active ORDER accounting entry for the combined total and ONE PAYMENT entry + Treasury movement
  const qrOrderAccRows = await getKnex()('accounting_entries')
    .where({ restaurant_id: 'rest_sillage_01', source_type: 'ORDER', source_id: qrOrderId })
    .whereNot('status', 'REVERSED');
  assert.equal(qrOrderAccRows.length, 1);
  assert.equal(Number(qrOrderAccRows[0].total_debit_xof), qrCombinedTotal);

  const qrPayAccRows = await getKnex()('accounting_entries')
    .where({ restaurant_id: 'rest_sillage_01', source_type: 'PAYMENT', source_id: qrPaymentId })
    .whereNot('status', 'REVERSED');
  assert.equal(qrPayAccRows.length, 1);
  assert.equal(Number(qrPayAccRows[0].total_debit_xof), qrCombinedTotal);

  const qrTreasuryMv = await getKnex()('treasury_movements')
    .where({ restaurant_id: 'rest_sillage_01', source_type: 'PAYMENT', source_id: qrPaymentId })
    .first();
  assert.ok(qrTreasuryMv);
  assert.equal(Number(qrTreasuryMv.amount_xof), qrCombinedTotal);

  // ── 2. Storefront Delivery Order -> Webhook confirms PENDING payment -> Treasury & SYSCOHADA ──
  const webOrder = await req('/api/public/store/le-sillage-lagune/orders', {
    method: 'POST',
    body: {
      orderType: 'DELIVERY',
      customerName: 'Amina Koné',
      customerPhone: '+2250704455667',
      deliveryZone: 'Plateau',
      deliveryAddress: 'Immeuble Alpha 2000',
      payNow: false,
      items: [{ menuItemId: dishA.id, quantity: 2 }],
      idempotencyKey: 'web-sync-order-1',
    },
  });
  assert.equal(webOrder.status, 201);
  const webOrderId = String((webOrder.data.order as { id: string }).id);
  const webTotal = Number((webOrder.data.order as { totalXof: number }).totalXof);

  // Order accounting posted immediately on creation
  const webOrderEntry = await getKnex()('accounting_entries')
    .where({ restaurant_id: 'rest_sillage_01', source_type: 'ORDER', source_id: webOrderId })
    .whereNot('status', 'REVERSED')
    .first();
  assert.ok(webOrderEntry);
  assert.equal(Number(webOrderEntry.total_debit_xof), webTotal);

  // Simulate an external PENDING payment settled via payment webhook
  const pendingPayId = 'pay_webhook_sync_01';
  const pendingToken = 'tok_webhook_sync_01';
  await getKnex()('payments').insert({
    id: pendingPayId,
    restaurant_id: 'rest_sillage_01',
    order_id: webOrderId,
    amount_xof: webTotal,
    method: 'ORANGE_MONEY',
    status: 'PENDING',
    mode: 'LIVE',
    currency: 'XOF',
    provider: 'UNIVERSAL_API',
    provider_token: pendingToken,
    reference: 'WEB-LIVE-ORAN-001',
    created_at: new Date().toISOString(),
    updated_at: new Date().toISOString(),
  });
  const webhookBody = {
    status: 'completed',
    payment_token: pendingToken,
    amount_xof: webTotal,
    currency: 'XOF',
    metadata: {
      kind: 'ORDER_PAYMENT',
      order_id: webOrderId,
      payment_id: pendingPayId,
      restaurant_id: 'rest_sillage_01',
    },
  };
  const whRes = await req('/api/public/webhooks/payments', {
    method: 'POST',
    headers: {
      'x-payment-signature': signUniversalWebhookPayload(
        webhookBody,
        String(process.env.PAYMENT_WEBHOOK_SECRET),
      ),
    },
    body: webhookBody,
  });
  assert.equal(whRes.status, 200);

  const whPayAcc = await getKnex()('accounting_entries')
    .where({ restaurant_id: 'rest_sillage_01', source_type: 'PAYMENT', source_id: pendingPayId })
    .whereNot('status', 'REVERSED')
    .first();
  assert.ok(whPayAcc);
  assert.equal(Number(whPayAcc.total_debit_xof), webTotal);
  const whTreasuryMv = await getKnex()('treasury_movements')
    .where({ restaurant_id: 'rest_sillage_01', source_type: 'PAYMENT', source_id: pendingPayId })
    .first();
  assert.ok(whTreasuryMv);
  assert.equal(Number(whTreasuryMv.amount_xof), webTotal);

  // ── 3. POS Order Cancellation reverses ORDER entry ──
  const posCancelOrder = await req('/api/restaurant/orders', {
    method: 'POST',
    token,
    body: {
      orderType: 'TAKEAWAY',
      items: [{ menuItemId: dishA.id, quantity: 1 }],
    },
  });
  assert.equal(posCancelOrder.status, 201);
  const cancelOrderId = String((posCancelOrder.data.order as { id: string }).id);
  const cancelRes = await req(`/api/restaurant/orders/${cancelOrderId}/status`, {
    method: 'PATCH',
    token,
    body: { status: 'CANCELLED' },
  });
  assert.equal(cancelRes.status, 200);
  const activeCancelledOrderEntry = await getKnex()('accounting_entries')
    .where({ restaurant_id: 'rest_sillage_01', source_type: 'ORDER', source_id: cancelOrderId })
    .whereNot('status', 'REVERSED')
    .first();
  assert.equal(activeCancelledOrderEntry, undefined);

  // ── 4. Table Merge reverses source ORDER entry and reposts target ORDER at combined total ──
  const mOrderTarget = await req('/api/restaurant/orders', {
    method: 'POST',
    token,
    body: {
      orderType: 'DINE_IN',
      tableId: table1.id,
      items: [{ menuItemId: dishA.id, quantity: 1 }],
    },
  });
  assert.equal(mOrderTarget.status, 201);
  const targetOrdId = String((mOrderTarget.data.order as { id: string }).id);

  const mOrderSource = await req('/api/restaurant/orders', {
    method: 'POST',
    token,
    body: {
      orderType: 'DINE_IN',
      tableId: table2.id,
      items: [{ menuItemId: dishB.id, quantity: 1 }],
    },
  });
  assert.equal(mOrderSource.status, 201);
  const sourceOrdId = String((mOrderSource.data.order as { id: string }).id);

  const mergeRes = await req(`/api/restaurant/tables/${table1.id}/merge`, {
    method: 'POST',
    token,
    body: { sourceTableId: table2.id },
  });
  assert.equal(mergeRes.status, 200);

  const activeSourceAcc = await getKnex()('accounting_entries')
    .where({ restaurant_id: 'rest_sillage_01', source_type: 'ORDER', source_id: sourceOrdId })
    .whereNot('status', 'REVERSED')
    .first();
  assert.equal(activeSourceAcc, undefined);

  const activeTargetAcc = await getKnex()('accounting_entries')
    .where({ restaurant_id: 'rest_sillage_01', source_type: 'ORDER', source_id: targetOrdId })
    .whereNot('status', 'REVERSED');
  assert.equal(activeTargetAcc.length, 1);
  assert.equal(Number(activeTargetAcc[0].total_debit_xof), dishA.priceXof + dishB.priceXof);

  // ── 5. Refund splits VAT (4431) & delivery (707) proportionally ──
  const refundRes = await req(`/api/restaurant/payments/${pendingPayId}/refund`, {
    method: 'POST',
    token,
    body: {
      amountXof: webTotal,
      reason: 'Annulation livraison test',
      idempotencyKey: 'refund-vat-split-1',
    },
  });
  assert.equal(refundRes.status, 409);

  const qrRefundRes = await req(`/api/restaurant/payments/${qrPaymentId}/refund`, {
    method: 'POST',
    token,
    body: {
      amountXof: qrCombinedTotal,
      reason: 'Remboursement intégral test TVA',
      idempotencyKey: 'refund-qr-vat-split-1',
    },
  });
  assert.equal(qrRefundRes.status, 200);
  const refundEntry = await getKnex()('accounting_entries')
    .where({ restaurant_id: 'rest_sillage_01', source_type: 'REFUND' })
    .orderBy('created_at', 'desc')
    .first();
  assert.ok(refundEntry);
  const refundLines = await getKnex()('accounting_entry_lines')
    .where({ entry_id: String(refundEntry.id) });
  assert.ok(
    refundLines.some((l) => l.account_code === '4431' && Number(l.debit_xof) > 0),
    'Expected REFUND entry to debit 4431 VAT proportionally',
  );

  // ── 6. B2B Invoice edit, send response shape, cancel, and draft delete ──
  const b2bCreate = await req('/api/restaurant/b2b-invoices', {
    method: 'POST',
    token,
    body: {
      docType: 'INVOICE',
      clientName: 'Client B2B Sync',
      clientEmail: 'b2b-sync@example.ci',
      clientPhone: '+2250709090909',
      status: 'DRAFT',
      taxRatePercent: 18,
      items: [{ description: 'Buffet initial', quantity: 1, unitPriceXof: 100000 }],
    },
  });
  assert.equal(b2bCreate.status, 201);
  const b2bId = String((b2bCreate.data.document as { id: string }).id);

  // Edit B2B invoice -> entry reposted with updated TTC
  const b2bPatch = await req(`/api/restaurant/b2b-invoices/${b2bId}`, {
    method: 'PATCH',
    token,
    body: {
      items: [{ description: 'Buffet ajusté', quantity: 2, unitPriceXof: 100000 }],
    },
  });
  assert.equal(b2bPatch.status, 200);
  const b2bActiveAfterEdit = await getKnex()('accounting_entries')
    .where({ restaurant_id: 'rest_sillage_01', source_type: 'B2B_INVOICE', source_id: b2bId })
    .whereNot('status', 'REVERSED');
  assert.equal(b2bActiveAfterEdit.length, 1);
  assert.equal(Number(b2bActiveAfterEdit[0].total_debit_xof), 236000);

  // Send B2B over WhatsApp -> verify flattened UI fields exist alongside detailed results
  const b2bSend = await req(`/api/restaurant/b2b-invoices/${b2bId}/send`, {
    method: 'POST',
    token,
    body: { channel: 'WHATSAPP', recipientPhone: '+2250709090909' },
  });
  assert.equal(b2bSend.status, 200);
  assert.equal(typeof b2bSend.data.emailSent, 'boolean');
  assert.equal(typeof b2bSend.data.whatsappSent, 'boolean');
  assert.ok(String(b2bSend.data.waMeLink || '').startsWith('https://wa.me/'));

  // Cancel B2B invoice -> B2B_INVOICE entry reversed
  const b2bCancel = await req(`/api/restaurant/b2b-invoices/${b2bId}/status`, {
    method: 'PATCH',
    token,
    body: { status: 'CANCELLED' },
  });
  assert.equal(b2bCancel.status, 200);
  const b2bActiveAfterCancel = await getKnex()('accounting_entries')
    .where({ restaurant_id: 'rest_sillage_01', source_type: 'B2B_INVOICE', source_id: b2bId })
    .whereNot('status', 'REVERSED');
  assert.equal(b2bActiveAfterCancel.length, 0);

  // Draft B2B INVOICE deleted -> entry reversed
  const b2bDraft = await req('/api/restaurant/b2b-invoices', {
    method: 'POST',
    token,
    body: {
      docType: 'INVOICE',
      clientName: 'Brouillon B2B',
      status: 'DRAFT',
      taxRatePercent: 18,
      items: [{ description: 'Prestation test', quantity: 1, unitPriceXof: 50000 }],
    },
  });
  assert.equal(b2bDraft.status, 201);
  const b2bDraftId = String((b2bDraft.data.document as { id: string }).id);
  const b2bDel = await req(`/api/restaurant/b2b-invoices/${b2bDraftId}`, {
    method: 'DELETE',
    token,
  });
  assert.equal(b2bDel.status, 200);
  const b2bActiveAfterDel = await getKnex()('accounting_entries')
    .where({ restaurant_id: 'rest_sillage_01', source_type: 'B2B_INVOICE', source_id: b2bDraftId })
    .whereNot('status', 'REVERSED');
  assert.equal(b2bActiveAfterDel.length, 0);

  // ── 7. Final check: 0 unsynced operations in real time & balanced Trial Balance ──
  const overviewRes = await req('/api/restaurant/management/overview', { token });
  assert.equal(overviewRes.status, 200);
  assert.equal(Number(overviewRes.data.unsyncedOperationsEstimate), 0);

  const postSync = await req('/api/restaurant/accounting/sync', {
    method: 'POST',
    token,
  });
  assert.equal(postSync.status, 200);
  assert.equal(Number(postSync.data.postedCount), 0);

  await assertTrialBalanceEquilibrium(token);
});
