import test from 'node:test';
import assert from 'node:assert/strict';
import http from 'node:http';
import { closeDatabase, getKnex, initTestDatabase } from '../server/db.ts';
import { createExpressApp } from '../server/app.ts';
import { buildCsvDocument, escapeCsvCell } from '../server/services/workspaceService.ts';
import { ROLE_PERMISSION_CEILING } from '../server/rbac.ts';
import {
  WORKSPACE_SPACES_DIRECTORY,
  filterWorkspaceSpacesByAccess,
} from '../restaurant/restaurantMenuConfig.ts';

let server: http.Server;
let baseUrl: string;
let prevNodeEnv: string | undefined;

async function apiJson(
  path: string,
  options: { method?: string; token?: string; body?: unknown } = {},
) {
  const headers: Record<string, string> = {};
  if (options.body !== undefined) headers['Content-Type'] = 'application/json';
  if (options.token) headers.Authorization = `Bearer ${options.token}`;
  const res = await fetch(`${baseUrl}${path}`, {
    method: options.method || 'GET',
    headers,
    body: options.body !== undefined ? JSON.stringify(options.body) : undefined,
  });
  const data = await res.json().catch(() => ({}));
  return { status: res.status, data, headers: res.headers };
}

async function apiText(
  path: string,
  options: { token?: string } = {},
) {
  const headers: Record<string, string> = {};
  if (options.token) headers.Authorization = `Bearer ${options.token}`;
  const res = await fetch(`${baseUrl}${path}`, { method: 'GET', headers });
  const buf = await res.arrayBuffer();
  const text = new TextDecoder('utf-8', { ignoreBOM: true }).decode(buf);
  return { status: res.status, text, headers: res.headers };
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

test('CSV helper neutralizes formula injection and preserves UTF-8 BOM', () => {
  assert.equal(escapeCsvCell('=SUM(A1:A2)'), "'=SUM(A1:A2)");
  assert.equal(escapeCsvCell('+cmd|/C calc'), "'+cmd|/C calc");
  assert.equal(escapeCsvCell('-100'), "'-100");
  assert.equal(escapeCsvCell('@evil'), "'@evil");
  assert.equal(escapeCsvCell('  =1+1'), "'  =1+1");
  assert.equal(escapeCsvCell('\t=2+2'), "'\t=2+2");
  assert.equal(escapeCsvCell('Hôtel "Lagune"; Abidjan'), '"Hôtel ""Lagune""; Abidjan"');

  const csv = buildCsvDocument(['Nom', 'Note'], [['=BAD', 'OK']]);
  assert.equal(csv.startsWith('\uFEFF'), true);
  assert.ok(csv.includes("'=BAD;OK"));
});

test('15-space directory covers every required space and enforces permissions/roles', () => {
  assert.equal(WORKSPACE_SPACES_DIRECTORY.length, 15);
  const ids = WORKSPACE_SPACES_DIRECTORY.map((s) => s.id);
  for (const requiredId of [
    'direction-generale',
    'reception',
    'reservations',
    'planning-chambres',
    'housekeeping',
    'maintenance',
    'clients-crm',
    'finance',
    'restauration',
    'stocks',
    'personnel',
    'rapports',
    'parametres',
    'admin-organisation',
    'admin-saas',
  ]) {
    assert.ok(ids.includes(requiredId), `Missing space: ${requiredId}`);
  }

  const ownerPerms = new Set(ROLE_PERMISSION_CEILING.OWNER);
  const ownerSpaces = filterWorkspaceSpacesByAccess((p) => ownerPerms.has(p), () => true, false);
  assert.equal(ownerSpaces.some((s) => s.id === 'admin-saas'), false);
  assert.equal(ownerSpaces.length, 14);

  const superAdminSpaces = filterWorkspaceSpacesByAccess(() => true, () => true, true);
  assert.equal(superAdminSpaces.some((s) => s.id === 'admin-saas'), true);
  assert.equal(superAdminSpaces.length, 15);

  const waiterPerms = new Set(ROLE_PERMISSION_CEILING.WAITER);
  const waiterSpaces = filterWorkspaceSpacesByAccess((p) => waiterPerms.has(p), () => true, false);
  assert.equal(waiterSpaces.some((s) => s.id === 'finance'), false);
  assert.equal(waiterSpaces.some((s) => s.id === 'personnel'), false);
  assert.equal(waiterSpaces.some((s) => s.id === 'admin-organisation'), false);
  assert.equal(waiterSpaces.some((s) => s.id === 'admin-saas'), false);
  assert.equal(waiterSpaces.some((s) => s.id === 'restauration'), true);
});

test('Global search, authorized CSV exports, activity summary, and tenant isolation work end-to-end', async () => {
  const knex = getKnex();

  // Register Tenant A (Owner)
  const signupA = await apiJson('/api/auth/register-restaurant', {
    method: 'POST',
    body: {
      restaurantName: 'Hôtel UX Test Alpha',
      organizationName: 'Groupe UX Alpha',
      ownerName: 'Amadou Alpha',
      email: 'alpha-ux@example.com',
      phone: '+2250700000101',
      password: 'StrongPassword123!',
      city: 'Abidjan',
      planCode: 'PREMIUM',
    },
  });
  assert.equal(signupA.status, 201, JSON.stringify(signupA.data));
  const tokenA = String(signupA.data.token);
  const ridA = String(signupA.data.user.restaurantId);

  // Register Tenant B (Owner)
  const signupB = await apiJson('/api/auth/register-restaurant', {
    method: 'POST',
    body: {
      restaurantName: 'Hôtel UX Test Beta',
      organizationName: 'Groupe UX Beta',
      ownerName: 'Fatou Beta',
      email: 'beta-ux@example.com',
      phone: '+2250700000202',
      password: 'StrongPassword123!',
      city: 'Yamoussoukro',
      planCode: 'PREMIUM',
    },
  });
  assert.equal(signupB.status, 201, JSON.stringify(signupB.data));
  const tokenB = String(signupB.data.token);
  const ridB = String(signupB.data.user.restaurantId);
  void tokenB;

  // Enable hotel_pms and create records for Tenant A (including formula-injection guest & sensitive ID)
  const now = new Date().toISOString();
  await knex('hotel_room_types').insert({
    id: 'rt_ux_a',
    restaurant_id: ridA,
    name: 'Suite Lagune UX',
    base_rate_xof: 55000,
    capacity_adults: 2,
    active: 1,
    created_at: now,
    updated_at: now,
  });
  await knex('hotel_rooms').insert({
    id: 'room_ux_a',
    restaurant_id: ridA,
    room_type_id: 'rt_ux_a',
    number: 'UX-404',
    floor: '4',
    status: 'AVAILABLE',
    housekeeping_note: '',
    active: 1,
    created_at: now,
    updated_at: now,
  });
  await knex('hotel_guests').insert({
    id: 'guest_ux_a',
    restaurant_id: ridA,
    full_name: '=HYPERLINK("http://evil.local","Zoumana Koné")',
    phone: '+2250709998888',
    email: 'zoumana@alpha.ci',
    id_type: 'CNI',
    id_number: 'SECRET-CNI-99887766',
    nationality: 'CI',
    vip_status: true,
    blacklisted: false,
    preferences: '',
    notes: '',
    created_at: now,
    updated_at: now,
  });
  await knex('hotel_stays').insert({
    id: 'stay_ux_a',
    restaurant_id: ridA,
    room_id: 'room_ux_a',
    room_type_id: 'rt_ux_a',
    reference: 'UXSTAY-001',
    guest_name: 'Zoumana Koné',
    guest_phone: '+2250709998888',
    guest_email: 'zoumana@alpha.ci',
    guest_id_type: 'CNI',
    guest_id_number: 'SECRET-STAY-ID-1234',
    adults: 2,
    children: 0,
    check_in_date: now.slice(0, 10),
    check_out_date: '2027-01-05',
    nightly_rate_xof: 55000,
    nights_count: 2,
    status: 'RESERVED',
    source: 'DIRECT',
    notes: '',
    total_charges_xof: 110000,
    total_paid_xof: 50000,
    created_at: now,
    updated_at: now,
  });

  // Insert confidential guest in Tenant B
  await knex('hotel_guests').insert({
    id: 'guest_ux_b',
    restaurant_id: ridB,
    full_name: 'Confidentiel BetaOnly',
    phone: '+2250711112222',
    email: 'betaonly@beta.ci',
    id_type: 'PASSPORT',
    id_number: 'BETA-SECRET-000',
    nationality: 'CI',
    vip_status: false,
    blacklisted: false,
    preferences: '',
    notes: '',
    created_at: now,
    updated_at: now,
  });

  // 1. Global search finds Alpha records and excludes sensitive IDs & Beta records
  const searchRes = await apiJson('/api/restaurant/search?q=Zoumana', { token: tokenA });
  assert.equal(searchRes.status, 200);
  const rawSearchJson = JSON.stringify(searchRes.data);
  assert.ok(rawSearchJson.includes('UXSTAY-001'));
  assert.ok(rawSearchJson.includes('Zoumana'));
  assert.equal(rawSearchJson.includes('SECRET-CNI-99887766'), false);
  assert.equal(rawSearchJson.includes('SECRET-STAY-ID-1234'), false);

  const crossTenantSearch = await apiJson('/api/restaurant/search?q=BetaOnly', { token: tokenA });
  assert.equal(crossTenantSearch.status, 200);
  assert.equal(crossTenantSearch.data.total, 0);

  // Room search works
  const roomSearch = await apiJson('/api/restaurant/search?q=UX-404', { token: tokenA });
  assert.equal(roomSearch.status, 200);
  assert.ok(roomSearch.data.results.some((r: { category: string }) => r.category === 'rooms'));

  // 2. Authorized CSV exports work, neutralize formulas, redact secrets, and write audit logs
  const guestsCsv = await apiText('/api/restaurant/exports/guests', { token: tokenA });
  assert.equal(guestsCsv.status, 200);
  assert.ok(guestsCsv.headers.get('content-type')?.includes('text/csv'));
  assert.ok(guestsCsv.text.startsWith('\uFEFF'));
  // Formula neutralized
  assert.ok(guestsCsv.text.includes("'=HYPERLINK"));
  // Sensitive ID redacted
  assert.equal(guestsCsv.text.includes('SECRET-CNI-99887766'), false);
  // Tenant B isolated
  assert.equal(guestsCsv.text.includes('BetaOnly'), false);

  const staysCsv = await apiText('/api/restaurant/exports/stays?status=RESERVED', { token: tokenA });
  assert.equal(staysCsv.status, 200);
  assert.ok(staysCsv.text.includes('UXSTAY-001'));
  assert.equal(staysCsv.text.includes('SECRET-STAY-ID-1234'), false);

  const staffCsv = await apiText('/api/restaurant/exports/staff', { token: tokenA });
  assert.equal(staffCsv.status, 200);
  assert.ok(staffCsv.text.includes('alpha-ux@example.com'));
  assert.equal(staffCsv.text.includes('password_hash'), false);
  assert.equal(staffCsv.text.includes('pin_hash'), false);

  // Invalid entity rejected
  const badExport = await apiJson('/api/restaurant/exports/nonexistent', { token: tokenA });
  assert.equal(badExport.status, 400);

  // 3. Create restricted WAITER user and verify RBAC 403 on unauthorized CSV exports
  const createWaiter = await apiJson('/api/restaurant/staff', {
    method: 'POST',
    token: tokenA,
    body: {
      fullName: 'Serveur Test UX',
      username: 'serveur_ux',
      role: 'WAITER',
      password: 'WaiterPassword123!',
    },
  });
  assert.equal(createWaiter.status, 201, JSON.stringify(createWaiter.data));

  const waiterLogin = await apiJson('/api/auth/login', {
    method: 'POST',
    body: { identifier: 'serveur_ux', password: 'WaiterPassword123!' },
  });
  assert.equal(waiterLogin.status, 200, JSON.stringify(waiterLogin.data));
  const waiterToken = waiterLogin.data.token as string;

  const waiterStaffExport = await apiJson('/api/restaurant/exports/staff', { token: waiterToken });
  assert.equal(waiterStaffExport.status, 403);
  const waiterAuditExport = await apiJson('/api/restaurant/exports/audit-logs', { token: waiterToken });
  assert.equal(waiterAuditExport.status, 403);
  const waiterInvoicesExport = await apiJson('/api/restaurant/exports/invoices', { token: waiterToken });
  assert.equal(waiterInvoicesExport.status, 403);

  // Waiter activity summary hides audit log entries
  const waiterActivity = await apiJson('/api/restaurant/activity-summary', { token: waiterToken });
  assert.equal(waiterActivity.status, 200);
  assert.equal(waiterActivity.data.canReadAudit, false);
  assert.equal(waiterActivity.data.recentActivity.length, 0);

  // 4. Owner activity summary returns real metrics AND EXPORT_CSV audit trail
  const ownerActivity = await apiJson('/api/restaurant/activity-summary?limit=15', { token: tokenA });
  assert.equal(ownerActivity.status, 200);
  assert.equal(ownerActivity.data.canReadAudit, true);
  assert.ok(Array.isArray(ownerActivity.data.metrics));
  assert.ok(
    ownerActivity.data.recentActivity.some((entry: { action: string }) => entry.action === 'EXPORT_CSV'),
    'Expected EXPORT_CSV entry in audit trail',
  );

  // 5. Consolidated group endpoint returns real data scoped to tenant A organization
  const consolidated = await apiJson('/api/restaurant/venues/consolidated', { token: tokenA });
  assert.equal(consolidated.status, 200);
  assert.ok(Array.isArray(consolidated.data.venues));
  assert.equal(consolidated.data.venues.length, 1);
  assert.equal(consolidated.data.venues[0].restaurantId, ridA);
});
