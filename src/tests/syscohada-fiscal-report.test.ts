import test from 'node:test';
import assert from 'node:assert/strict';
import http from 'node:http';
import { closeDatabase, getKnex, initTestDatabase } from '../server/db.ts';
import { createExpressApp } from '../server/app.ts';

let server: http.Server;
let baseUrl: string;
let prevEncryptionKey: string | undefined;

async function req(
  path: string,
  options: { method?: string; token?: string; body?: unknown } = {},
) {
  const headers: Record<string, string> = {};
  if (options.body !== undefined) headers['Content-Type'] = 'application/json';
  if (options.token) headers.Authorization = `Bearer ${options.token}`;
  const response = await fetch(`${baseUrl}${path}`, {
    method: options.method || 'GET',
    headers,
    body: options.body !== undefined ? JSON.stringify(options.body) : undefined,
  });
  const buf = new Uint8Array(await response.arrayBuffer());
  const text = new TextDecoder('utf-8', { ignoreBOM: true }).decode(buf);
  return { status: response.status, headers: response.headers, text, buf };
}

async function login(email: string, password = 'RestoMax2026!') {
  const res = await req('/api/auth/login', {
    method: 'POST',
    body: { email, password },
  });
  assert.equal(res.status, 200, `Login failed for ${email}: ${res.text}`);
  const parsed = JSON.parse(res.text) as { token: string; user: { restaurantId: string } };
  return parsed;
}

test.before(async () => {
  prevEncryptionKey = process.env.APP_ENCRYPTION_KEY;
  process.env.APP_ENCRYPTION_KEY =
    '0123456789abcdef0123456789abcdef0123456789abcdef0123456789abcdef';
  await initTestDatabase(':memory:');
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
});

test('SYSCOHADA monthly fiscal report enforces RBAC and strict query validation', async () => {
  // Anonymous -> 401
  const anon = await req('/api/restaurant/accounting/fiscal-report?periodMonth=2026-11');
  assert.equal(anon.status, 401);

  // Waiter without reports:read -> 403
  const waiter = await login('serveur@lesillage.ci');
  const waiterRes = await req(
    '/api/restaurant/accounting/fiscal-report?periodMonth=2026-11',
    { token: waiter.token },
  );
  assert.equal(waiterRes.status, 403);

  // Owner with invalid periodMonth / format -> 400
  const owner = await login('proprietaire@lesillage.ci');
  for (const qs of [
    '',
    'periodMonth=2026-13',
    'periodMonth=2026-00',
    'periodMonth=../2026-11',
    'periodMonth=2026-11&format=xlsx',
  ]) {
    const invalid = await req(
      `/api/restaurant/accounting/fiscal-report${qs ? `?${qs}` : ''}`,
      { token: owner.token },
    );
    assert.equal(invalid.status, 400, `Expected 400 for "${qs}", got ${invalid.status}`);
  }
});

test('SYSCOHADA monthly fiscal report computes TVA, trial balance, FNE net, formula-safe CSV, archive status, and tenant isolation', async () => {
  const owner = await login('proprietaire@lesillage.ci');
  const rid = owner.user.restaurantId;
  const periodMonth = '2026-08';

  const knex = getKnex();
  // Ensure default chart of accounts exists via workspace load
  const wsRes = await req('/api/restaurant/accounting?startDate=2026-08-01&endDate=2026-08-31', {
    token: owner.token,
  });
  assert.equal(wsRes.status, 200);
  const ws = JSON.parse(wsRes.text) as { accounts: Array<{ id: string; code: string }> };
  const accId = (code: string) => {
    const found = ws.accounts.find((a) => a.code === code);
    assert.ok(found, `Account ${code} missing`);
    return found.id;
  };

  // Entry 1: Sale 118,000 TTC = 100,000 HT (701) + 18,000 TVA collectée (4431)
  const saleRes = await req('/api/restaurant/accounting/entries', {
    method: 'POST',
    token: owner.token,
    body: {
      entryDate: '2026-08-10',
      journalCode: 'VE',
      reference: '=SUM(1+1)',
      description: 'Vente service =HYPERLINK("http://evil.example")',
      lines: [
        { accountId: accId('521'), label: 'Encaissement banque', debitXof: 118000, creditXof: 0 },
        { accountId: accId('701'), label: '+CMD-TEST', debitXof: 0, creditXof: 100000 },
        { accountId: accId('4431'), label: 'TVA 18% collectée', debitXof: 0, creditXof: 18000 },
      ],
    },
  });
  assert.equal(saleRes.status, 201, saleRes.text);

  // Entry 2: Purchase 59,000 TTC = 50,000 HT (601) + 9,000 TVA déductible (4452)
  const buyRes = await req('/api/restaurant/accounting/entries', {
    method: 'POST',
    token: owner.token,
    body: {
      entryDate: '2026-08-12',
      journalCode: 'AC',
      reference: 'FAC-FOU-01',
      description: 'Achats matières premières',
      lines: [
        { accountId: accId('601'), label: 'Poisson frais', debitXof: 50000, creditXof: 0 },
        { accountId: accId('4452'), label: 'TVA récupérable', debitXof: 9000, creditXof: 0 },
        { accountId: accId('401'), label: 'Fournisseur local', debitXof: 0, creditXof: 59000 },
      ],
    },
  });
  assert.equal(buyRes.status, 201, buyRes.text);

  // Insert a FNE sale & partial credit note for August 2026
  await knex('fne_invoices').insert([
    {
      id: 'fne_test_sale_aug',
      restaurant_id: rid,
      fne_reference: 'CI-TEST-2026-000001',
      fne_token: 'tok_sale_1',
      verification_url: 'https://fne.example/verify/1',
      qr_payload: 'qr_1',
      invoice_type: 'SALE',
      source_type: 'ORDER',
      source_id: null,
      parent_fne_id: null,
      client_type: 'B2B',
      client_name: 'Entreprise Alpha',
      client_company: 'Alpha SA',
      client_ncc: '9999999A',
      client_phone: '',
      client_email: '',
      payment_method: 'CARD',
      currency: 'XOF',
      items_json: '[]',
      subtotal_ht_xof: 100000,
      tax_rate_percent: 18,
      tax_xof: 18000,
      other_taxes_xof: 0,
      total_ttc_xof: 118000,
      mode: 'SANDBOX',
      status: 'CERTIFIED',
      certified_at: '2026-08-10T12:00:00.000Z',
      created_at: '2026-08-10T12:00:00.000Z',
    },
    {
      id: 'fne_test_credit_aug',
      restaurant_id: rid,
      fne_reference: 'CI-TEST-AV-2026-000001',
      fne_token: 'tok_credit_1',
      verification_url: 'https://fne.example/verify/2',
      qr_payload: 'qr_2',
      invoice_type: 'CREDIT_NOTE',
      source_type: 'ORDER',
      source_id: null,
      parent_fne_id: 'fne_test_sale_aug',
      client_type: 'B2B',
      client_name: 'Entreprise Alpha',
      client_company: 'Alpha SA',
      client_ncc: '9999999A',
      client_phone: '',
      client_email: '',
      payment_method: 'CARD',
      currency: 'XOF',
      items_json: '[]',
      subtotal_ht_xof: 20000,
      tax_rate_percent: 18,
      tax_xof: 3600,
      other_taxes_xof: 0,
      total_ttc_xof: 23600,
      mode: 'SANDBOX',
      status: 'CERTIFIED',
      certified_at: '2026-08-15T12:00:00.000Z',
      created_at: '2026-08-15T12:00:00.000Z',
    },
  ]);

  // Insert an entry belonging to another restaurant to confirm strict tenant isolation
  const otherRest = (await knex('restaurants')
    .select('id')
    .whereNot('id', rid)
    .first()) as { id: string } | undefined;
  if (otherRest) {
    await knex('accounting_entries').insert({
      id: 'ent_other_tenant_aug',
      restaurant_id: otherRest.id,
      entry_number: 'VE-OTHER-999',
      entry_date: '2026-08-18',
      journal_code: 'VE',
      reference: 'SECRET-OTHER-TENANT',
      description: 'Ne doit jamais fuiter',
      source_type: 'MANUAL',
      status: 'POSTED',
      total_debit_xof: 777000,
      total_credit_xof: 777000,
      created_at: '2026-08-18T10:00:00.000Z',
    });
  }

  // Seal archive for August 2026
  const archiveRes = await req('/api/restaurant/accounting/archives', {
    method: 'POST',
    token: owner.token,
    body: { periodMonth },
  });
  assert.equal(archiveRes.status, 201, archiveRes.text);

  // Verify JSON report
  const jsonRes = await req(
    `/api/restaurant/accounting/fiscal-report?periodMonth=${periodMonth}&format=json`,
    { token: owner.token },
  );
  assert.equal(jsonRes.status, 200);
  assert.match(jsonRes.headers.get('content-type') || '', /application\/json/);
  assert.equal(
    jsonRes.headers.get('content-disposition'),
    `attachment; filename="rapport-fiscal-syscohada-${periodMonth}.json"`,
  );
  assert.equal(jsonRes.headers.get('cache-control'), 'no-store');
  assert.equal(jsonRes.headers.get('x-content-type-options'), 'nosniff');

  const report = JSON.parse(jsonRes.text) as {
    standard: string;
    periodMonth: string;
    fiscalSummary: {
      balanced: boolean;
      totalDebitXof: number;
      totalCreditXof: number;
      revenueSales701Xof: number;
      totalExpenseClass6Xof: number;
      operatingResultXof: number;
      vatCollected4431Xof: number;
      vatDeductible4452Xof: number;
      netVatToPayEstimateXof: number;
    };
    fneSummary: {
      invoiceCount: number;
      saleCount: number;
      creditNoteCount: number;
      netHtXof: number;
      netTaxXof: number;
      netTtcXof: number;
    };
    sealedArchive: { archiveHash: string } | null;
    entries: Array<{ reference: string; entryNumber: string }>;
  };

  assert.equal(report.standard, 'SYSCOHADA-FISCAL-MONTHLY-V1');
  assert.equal(report.periodMonth, periodMonth);
  assert.equal(report.fiscalSummary.balanced, true);
  assert.equal(report.fiscalSummary.totalDebitXof, 177000);
  assert.equal(report.fiscalSummary.totalCreditXof, 177000);
  assert.equal(report.fiscalSummary.revenueSales701Xof, 100000);
  assert.equal(report.fiscalSummary.totalExpenseClass6Xof, 50000);
  assert.equal(report.fiscalSummary.operatingResultXof, 50000);
  assert.equal(report.fiscalSummary.vatCollected4431Xof, 18000);
  assert.equal(report.fiscalSummary.vatDeductible4452Xof, 9000);
  assert.equal(report.fiscalSummary.netVatToPayEstimateXof, 9000);

  assert.equal(report.fneSummary.invoiceCount, 2);
  assert.equal(report.fneSummary.saleCount, 1);
  assert.equal(report.fneSummary.creditNoteCount, 1);
  assert.equal(report.fneSummary.netHtXof, 80000);
  assert.equal(report.fneSummary.netTaxXof, 14400);
  assert.equal(report.fneSummary.netTtcXof, 94400);

  assert.ok(report.sealedArchive && report.sealedArchive.archiveHash.length === 64);
  assert.equal(
    report.entries.some((e) => e.reference === 'SECRET-OTHER-TENANT' || e.entryNumber === 'VE-OTHER-999'),
    false,
    'Cross-tenant entry leaked into fiscal report!',
  );

  // Verify CSV report
  const csvRes = await req(
    `/api/restaurant/accounting/fiscal-report?periodMonth=${periodMonth}&format=csv`,
    { token: owner.token },
  );
  assert.equal(csvRes.status, 200);
  assert.match(csvRes.headers.get('content-type') || '', /text\/csv; charset=utf-8/i);
  assert.equal(
    csvRes.headers.get('content-disposition'),
    `attachment; filename="rapport-fiscal-syscohada-${periodMonth}.csv"`,
  );
  assert.equal(csvRes.headers.get('cache-control'), 'no-store');
  assert.equal(csvRes.headers.get('x-content-type-options'), 'nosniff');
  assert.equal(csvRes.text.startsWith('\uFEFF'), true, 'CSV should include UTF-8 BOM');
  assert.match(csvRes.text, /RAPPORT FISCAL MENSUEL DETAILLE/);
  assert.match(csvRes.text, /3\. BALANCE GENERALE SYSCOHADA DU MOIS/);
  assert.match(csvRes.text, /4\. GRAND JOURNAL DETAILLE DES ECRITURES/);
  assert.match(csvRes.text, /6\. DETAIL DES FACTURES FNE DU MOIS/);
  assert.match(csvRes.text, /7\. STATUT DE L’ARCHIVE MENSUELLE SCELLEE/);
  assert.match(csvRes.text, /"'=SUM\(1\+1\)"/, 'Formula reference must be neutralized');
  assert.match(csvRes.text, /"'\+CMD-TEST"/, 'Leading + label must be neutralized');
  assert.doesNotMatch(csvRes.text, /SECRET-OTHER-TENANT/);
});
