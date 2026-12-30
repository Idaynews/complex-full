import test from 'node:test';
import assert from 'node:assert/strict';
import http from 'node:http';
import { closeDatabase, initTestDatabase } from '../server/db.ts';
import { createExpressApp } from '../server/app.ts';
import { filterHotelSidebarNavSectionsByPermission } from '../restaurant/restaurantMenuConfig.ts';
import { ROLE_PERMISSION_CEILING } from '../server/rbac.ts';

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

test('Hotel sidebar helper separates Hotel routes and gates them by hotel_pms', () => {
  const ownerPerms = new Set(ROLE_PERMISSION_CEILING.OWNER);
  const kitchenPerms = new Set(ROLE_PERMISSION_CEILING.KITCHEN_BAR);

  const locked = filterHotelSidebarNavSectionsByPermission(
    (p) => ownerPerms.has(p),
    () => false,
  );
  assert.deepEqual(locked, []);

  const kitchen = filterHotelSidebarNavSectionsByPermission(
    (p) => kitchenPerms.has(p),
    () => true,
  );
  assert.deepEqual(kitchen, []);

  const cashierPerms = new Set(ROLE_PERMISSION_CEILING.CASHIER);
  const cashierNav = filterHotelSidebarNavSectionsByPermission(
    (p) => cashierPerms.has(p),
    (f) => f === 'hotel_pms',
  );
  assert.equal(
    cashierNav.some((s) => s.id === 'hotelManagement'),
    false,
  );
  assert.equal(
    cashierNav.some((s) => s.items.some((i) => i.to === '/app/hotel/finance')),
    false,
  );

  const enabled = filterHotelSidebarNavSectionsByPermission(
    (p) => ownerPerms.has(p),
    (f) => f === 'hotel_pms',
  );
  assert.equal(enabled.length, 3);
  assert.equal(enabled[0].id, 'hotel');
  assert.deepEqual(
    enabled[0].items.map((i) => i.to),
    ['/app/hotel', '/app/hotel/stays', '/app/hotel/cashier'],
  );
  assert.equal(enabled[1].id, 'hotelOperations');
  assert.deepEqual(
    enabled[1].items.map((i) => i.to),
    ['/app/hotel/rooms', '/app/hotel/housekeeping', '/app/hotel/guests'],
  );
  assert.equal(enabled[2].id, 'hotelManagement');
  assert.deepEqual(
    enabled[2].items.map((i) => i.to),
    ['/app/hotel/finance', '/app/hotel/staff', '/app/hotel/settings'],
  );
});

test('Hotel PMS enforces plan gating, full stay/folio/housekeeping lifecycle, overlap protection, and tenant isolation', async () => {
  // 1. Login as Super-Admin & Owner (Le Sillage on plan_pro -> hotel_pms false by default)
  const saLogin = await req('/api/auth/login', {
    method: 'POST',
    body: { email: 'superadmin@restomax.ci', password: 'RestoMax2026!' },
  });
  assert.equal(saLogin.status, 200);
  const saToken = saLogin.data.token as string;

  const ownerLogin = await req('/api/auth/login', {
    method: 'POST',
    body: { email: 'proprietaire@lesillage.ci', password: 'RestoMax2026!' },
  });
  assert.equal(ownerLogin.status, 200);
  const ownerToken = ownerLogin.data.token as string;

  // 2. Plan gating check: PROFESSIONNEL does not have hotel_pms by default -> 403
  const blockedRes = await req('/api/restaurant/hotel/dashboard', { token: ownerToken });
  assert.equal(blockedRes.status, 403);

  // 3. Super-Admin enables hotel_pms on plan_pro -> access unlocked immediately
  const plansRes = await req('/api/superadmin/plans', { token: saToken });
  const proPlan = plansRes.data.plans.find((p: { code: string }) => p.code === 'PROFESSIONNEL');
  assert.ok(proPlan);
  assert.equal(proPlan.featureFlags.hotel_pms, false);

  const premiumPlan = plansRes.data.plans.find((p: { code: string }) => p.code === 'PREMIUM');
  assert.ok(premiumPlan);
  assert.equal(premiumPlan.featureFlags.hotel_pms, true);

  const patchPlanRes = await req(`/api/superadmin/plans/${proPlan.id}`, {
    method: 'PATCH',
    token: saToken,
    body: { featureFlags: { ...proPlan.featureFlags, hotel_pms: true } },
  });
  assert.equal(patchPlanRes.status, 200);

  const dashBefore = await req('/api/restaurant/hotel/dashboard', { token: ownerToken });
  assert.equal(dashBefore.status, 200);
  assert.ok(dashBefore.data.totalRooms >= 1);

  // 4. Create room type & room
  const rtRes = await req('/api/restaurant/hotel/room-types', {
    method: 'POST',
    token: ownerToken,
    body: {
      name: 'Suite Panoramique Test',
      code: 'PAN',
      baseRateXof: 75000,
      capacityAdults: 2,
      capacityChildren: 1,
      amenities: ['Wi-Fi', 'Vue lagune', 'Jacuzzi'],
    },
  });
  assert.equal(rtRes.status, 201);
  const roomTypeId = rtRes.data.roomType.id as string;

  const roomRes = await req('/api/restaurant/hotel/rooms', {
    method: 'POST',
    token: ownerToken,
    body: {
      roomTypeId,
      number: '401',
      floor: '4e étage',
      status: 'AVAILABLE',
    },
  });
  assert.equal(roomRes.status, 201);
  const roomId = roomRes.data.room.id as string;

  // Duplicate room number rejected with 409
  const dupRoomRes = await req('/api/restaurant/hotel/rooms', {
    method: 'POST',
    token: ownerToken,
    body: { roomTypeId, number: '401', floor: '4e étage' },
  });
  assert.equal(dupRoomRes.status, 409);

  // 5. Availability check includes room 401
  const avail1 = await req(
    '/api/restaurant/hotel/availability?checkIn=2026-12-24&checkOut=2026-12-27',
    { token: ownerToken },
  );
  assert.equal(avail1.status, 200);
  assert.equal(
    avail1.data.rooms.some((r: { id: string }) => r.id === roomId),
    true,
  );

  // 6. Create reservation (3 nights × 75 000 = 225 000 XOF) with 50 000 XOF deposit
  const stayRes = await req('/api/restaurant/hotel/stays', {
    method: 'POST',
    token: ownerToken,
    body: {
      roomId,
      guestName: 'M. Olivier Koné',
      guestPhone: '+225 07 88 99 00 11',
      guestIdType: 'CNI',
      guestIdNumber: 'CI-991122',
      checkInDate: '2026-12-24',
      checkOutDate: '2026-12-27',
      depositAmountXof: 50000,
      depositMethod: 'WAVE',
    },
  });
  assert.equal(stayRes.status, 201);
  const stayId = stayRes.data.stay.id as string;
  assert.equal(stayRes.data.stay.nightsCount, 3);
  assert.equal(stayRes.data.stay.totalChargesXof, 225000);
  assert.equal(stayRes.data.stay.totalPaidXof, 50000);
  assert.equal(stayRes.data.stay.balanceDueXof, 175000);

  // 7. Overlap rejection (409) & availability hides busy room
  const overlapRes = await req('/api/restaurant/hotel/stays', {
    method: 'POST',
    token: ownerToken,
    body: {
      roomId,
      guestName: 'Client Conflit',
      checkInDate: '2026-12-25',
      checkOutDate: '2026-12-28',
    },
  });
  assert.equal(overlapRes.status, 409);

  const avail2 = await req(
    '/api/restaurant/hotel/availability?checkIn=2026-12-25&checkOut=2026-12-28',
    { token: ownerToken },
  );
  assert.equal(avail2.status, 200);
  assert.equal(
    avail2.data.rooms.some((r: { id: string }) => r.id === roomId),
    false,
  );

  // 8. Check-in marks room OCCUPIED
  const checkInRes = await req(`/api/restaurant/hotel/stays/${stayId}/check-in`, {
    method: 'POST',
    token: ownerToken,
  });
  assert.equal(checkInRes.status, 200);
  assert.equal(checkInRes.data.stay.status, 'CHECKED_IN');
  assert.equal(checkInRes.data.stay.roomStatus, 'OCCUPIED');

  // 9. Add folio extra (Room Service 12 000 XOF)
  const extraRes = await req(`/api/restaurant/hotel/stays/${stayId}/folio-items`, {
    method: 'POST',
    token: ownerToken,
    body: {
      category: 'ROOM_SERVICE',
      description: 'Capitaine grillé + jus gingembre',
      quantity: 1,
      unitPriceXof: 12000,
    },
  });
  assert.equal(extraRes.status, 201);
  assert.equal(extraRes.data.stay.totalChargesXof, 237000);
  assert.equal(extraRes.data.stay.balanceDueXof, 187000);

  // 10. Check-out rejected when balance due without allowPendingBalance
  const earlyOutRes = await req(`/api/restaurant/hotel/stays/${stayId}/check-out`, {
    method: 'POST',
    token: ownerToken,
    body: {},
  });
  assert.equal(earlyOutRes.status, 409);

  // 11. Settle balance then check-out -> room becomes DIRTY
  const payRes = await req(`/api/restaurant/hotel/stays/${stayId}/payments`, {
    method: 'POST',
    token: ownerToken,
    body: { amountXof: 187000, method: 'ORANGE_MONEY', reference: 'OM-SETTLE-1' },
  });
  assert.equal(payRes.status, 201);
  assert.equal(payRes.data.stay.balanceDueXof, 0);

  const outRes = await req(`/api/restaurant/hotel/stays/${stayId}/check-out`, {
    method: 'POST',
    token: ownerToken,
    body: {},
  });
  assert.equal(outRes.status, 200);
  assert.equal(outRes.data.stay.status, 'CHECKED_OUT');
  assert.equal(outRes.data.stay.roomStatus, 'DIRTY');

  // 12. Housekeeping lifecycle: DIRTY -> CLEANING -> AVAILABLE
  const hk1 = await req(`/api/restaurant/hotel/rooms/${roomId}/housekeeping`, {
    method: 'PATCH',
    token: ownerToken,
    body: { status: 'CLEANING', housekeepingNote: 'Ménage en cours' },
  });
  assert.equal(hk1.status, 200);
  assert.equal(hk1.data.room.status, 'CLEANING');

  const hk2 = await req(`/api/restaurant/hotel/rooms/${roomId}/housekeeping`, {
    method: 'PATCH',
    token: ownerToken,
    body: { status: 'AVAILABLE', housekeepingNote: 'Prête' },
  });
  assert.equal(hk2.status, 200);
  assert.equal(hk2.data.room.status, 'AVAILABLE');

  // 13. Hotel Finance space: expenses CRUD, summary KPIs, CSV export
  const createExpRes = await req('/api/restaurant/hotel/finance/expenses', {
    method: 'POST',
    token: ownerToken,
    body: {
      expenseDate: '2026-12-20',
      category: 'HOUSEKEEPING',
      description: 'Produits blanchisserie test',
      amountXof: 45000,
      paymentMethod: 'WAVE',
      supplier: 'CleanPro CI',
      reference: 'FAC-HK-2026',
    },
  });
  assert.equal(createExpRes.status, 201);
  const expenseId = createExpRes.data.expense.id as string;
  assert.equal(createExpRes.data.expense.supplier, 'CleanPro CI');

  const listExpRes = await req(
    '/api/restaurant/hotel/finance/expenses?from=2026-01-01&to=2026-12-31',
    { token: ownerToken },
  );
  assert.equal(listExpRes.status, 200);
  assert.equal(
    listExpRes.data.expenses.some((e: { id: string }) => e.id === expenseId),
    true,
  );

  const summaryRes = await req(
    '/api/restaurant/hotel/finance/summary?from=2026-01-01&to=2026-12-31',
    { token: ownerToken },
  );
  assert.equal(summaryRes.status, 200);
  assert.ok(summaryRes.data.billedTotalXof >= 237000);
  assert.ok(summaryRes.data.collectedTotalXof >= 237000);
  assert.ok(summaryRes.data.expensesTotalXof >= 45000);
  assert.equal(
    summaryRes.data.netCashFlowXof,
    summaryRes.data.collectedTotalXof - summaryRes.data.expensesTotalXof,
  );
  assert.ok(summaryRes.data.adrXof > 0);
  assert.ok(summaryRes.data.revParXof >= 0);
  assert.ok(Array.isArray(summaryRes.data.paymentsByMethod));
  assert.ok(Array.isArray(summaryRes.data.expensesByCategory));
  assert.ok(Array.isArray(summaryRes.data.dailySeries));

  const patchExpRes = await req(`/api/restaurant/hotel/finance/expenses/${expenseId}`, {
    method: 'PATCH',
    token: ownerToken,
    body: { amountXof: 50000, description: 'Produits blanchisserie MAJ' },
  });
  assert.equal(patchExpRes.status, 200);
  assert.equal(patchExpRes.data.expense.amountXof, 50000);
  assert.equal(patchExpRes.data.expense.description, 'Produits blanchisserie MAJ');

  const csvRes = await fetch(
    `${baseUrl}/api/restaurant/hotel/finance/export.csv?from=2026-01-01&to=2026-12-31`,
    { headers: { Authorization: `Bearer ${ownerToken}` } },
  );
  assert.equal(csvRes.status, 200);
  assert.match(csvRes.headers.get('content-type') || '', /text\/csv/i);
  const csvText = await csvRes.text();
  assert.ok(csvText.includes('Produits blanchisserie MAJ'));
  assert.ok(csvText.includes('ENCAISSEMENT'));
  assert.ok(csvText.includes('DEPENSE'));

  // 14. Cross-tenant isolation: another hotel tenant cannot access Le Sillage's stay or expenses
  const reg2 = await req('/api/auth/register-restaurant', {
    method: 'POST',
    body: {
      restaurantName: 'Autre Hôtel Test',
      city: 'Abidjan',
      ownerName: 'Dir Autre',
      email: 'autre-hotel@test.ci',
      phone: '+2250700009999',
      password: 'Password2026!',
      planCode: 'PREMIUM',
    },
  });
  assert.equal(reg2.status, 201);
  const otherToken = reg2.data.token as string;

  const crossStay = await req(`/api/restaurant/hotel/stays/${stayId}`, {
    token: otherToken,
  });
  assert.equal(crossStay.status, 404);

  const crossListExp = await req(
    '/api/restaurant/hotel/finance/expenses?from=2026-01-01&to=2026-12-31',
    { token: otherToken },
  );
  assert.equal(crossListExp.status, 200);
  assert.equal(
    crossListExp.data.expenses.some((e: { id: string }) => e.id === expenseId),
    false,
  );

  const crossDelExp = await req(`/api/restaurant/hotel/finance/expenses/${expenseId}`, {
    method: 'DELETE',
    token: otherToken,
  });
  assert.equal(crossDelExp.status, 404);

  const delExpRes = await req(`/api/restaurant/hotel/finance/expenses/${expenseId}`, {
    method: 'DELETE',
    token: ownerToken,
  });
  assert.equal(delExpRes.status, 200);

  // 15. Dedicated Hotel Settings: defaults, update, and cross-tenant isolation
  const getSetDefault = await req('/api/restaurant/hotel/settings', { token: ownerToken });
  assert.equal(getSetDefault.status, 200);
  assert.equal(getSetDefault.data.settings.defaultCheckInTime, '14:00');
  assert.equal(getSetDefault.data.settings.defaultCheckOutTime, '12:00');

  const patchSet = await req('/api/restaurant/hotel/settings', {
    method: 'PATCH',
    token: ownerToken,
    body: {
      hotelName: 'Résidence Le Sillage Palace',
      starRating: 4,
      defaultCheckInTime: '15:00',
      defaultCheckOutTime: '11:30',
      cityTaxPerNightXof: 2000,
      invoicePrefix: 'sil',
      acceptedPaymentMethods: ['CASH', 'WAVE', 'CARD'],
    },
  });
  assert.equal(patchSet.status, 200);
  assert.equal(patchSet.data.settings.hotelName, 'Résidence Le Sillage Palace');
  assert.equal(patchSet.data.settings.starRating, 4);
  assert.equal(patchSet.data.settings.defaultCheckInTime, '15:00');
  assert.equal(patchSet.data.settings.cityTaxPerNightXof, 2000);
  assert.equal(patchSet.data.settings.invoicePrefix, 'SIL');
  assert.deepEqual(patchSet.data.settings.acceptedPaymentMethods, ['CASH', 'WAVE', 'CARD']);

  const otherSettings = await req('/api/restaurant/hotel/settings', { token: otherToken });
  assert.equal(otherSettings.status, 200);
  assert.notEqual(otherSettings.data.settings.hotelName, 'Résidence Le Sillage Palace');
  assert.equal(otherSettings.data.settings.invoicePrefix, 'HTL');

  // 16. Full Hotel Suite: CRM, Corporate, Dynamic Rates, Maintenance, Inventory, iCal, Public Booking, Room QR, POS Room Charge, Invoice, Police CSV, Night Audit, Messages
  const guestRes = await req('/api/restaurant/hotel/guests', {
    method: 'POST',
    token: ownerToken,
    body: {
      fullName: 'Mme Awa Traoré',
      phone: '+2250701020304',
      email: 'awa@example.ci',
      idType: 'PASSPORT',
      idNumber: 'PA-778899',
      nationality: 'Ivoirienne',
      vipStatus: true,
      preferences: 'Oreiller ferme, étage élevé',
    },
  });
  assert.equal(guestRes.status, 201);
  const guestId = guestRes.data.guest.id as string;
  assert.equal(guestRes.data.guest.vipStatus, true);

  // Cross-tenant isolation on CRM guest
  const crossGuest = await req(`/api/restaurant/hotel/guests/${guestId}`, {
    method: 'DELETE',
    token: otherToken,
  });
  assert.equal(crossGuest.status, 404);

  const compRes = await req('/api/restaurant/hotel/companies', {
    method: 'POST',
    token: ownerToken,
    body: {
      name: 'Lagune Corp SA',
      contactName: 'M. Diallo',
      discountPercent: 10,
      creditLimitXof: 2000000,
    },
  });
  assert.equal(compRes.status, 201);
  const companyId = compRes.data.company.id as string;

  // Dynamic promo rate rule + quote
  const rateRes = await req('/api/restaurant/hotel/rate-rules', {
    method: 'POST',
    token: ownerToken,
    body: {
      name: 'Promo Test -10%',
      ruleType: 'PROMO',
      promoCode: 'BIENVENUE10',
      modifierType: 'PERCENT',
      modifierValue: -10,
    },
  });
  assert.equal(rateRes.status, 201);

  const quoteRes = await req(
    `/api/restaurant/hotel/price-quote?roomTypeId=${roomTypeId}&checkInDate=2026-12-28&checkOutDate=2026-12-30&promoCode=BIENVENUE10&companyId=${companyId}`,
    { token: ownerToken },
  );
  assert.equal(quoteRes.status, 200);
  assert.ok(quoteRes.data.quote.discountXof > 0);
  assert.ok(quoteRes.data.quote.totalXof > 0);

  // Maintenance ticket blocks room then resolves -> DIRTY
  const mntRes = await req('/api/restaurant/hotel/maintenance', {
    method: 'POST',
    token: ownerToken,
    body: {
      roomId,
      title: 'Climatisation bruyante',
      category: 'AC',
      priority: 'HIGH',
      blockRoom: true,
    },
  });
  assert.equal(mntRes.status, 201);
  const ticketId = mntRes.data.ticket.id as string;

  const mntResolve = await req(`/api/restaurant/hotel/maintenance/${ticketId}`, {
    method: 'PATCH',
    token: ownerToken,
    body: { status: 'RESOLVED', releaseRoomStatus: 'DIRTY' },
  });
  assert.equal(mntResolve.status, 200);
  assert.equal(mntResolve.data.ticket.status, 'RESOLVED');

  // Set room back to AVAILABLE for online booking test
  await req(`/api/restaurant/hotel/rooms/${roomId}/housekeeping`, {
    method: 'PATCH',
    token: ownerToken,
    body: { status: 'AVAILABLE' },
  });

  // Inventory & linen movement
  const invRes = await req('/api/restaurant/hotel/inventory', {
    method: 'POST',
    token: ownerToken,
    body: { name: 'Serviettes bain', category: 'LINEN', unit: 'pièce', quantity: 20, minThreshold: 5 },
  });
  assert.equal(invRes.status, 201);
  const invId = invRes.data.item.id as string;

  const movRes = await req(`/api/restaurant/hotel/inventory/${invId}/movements`, {
    method: 'POST',
    token: ownerToken,
    body: { movementType: 'LAUNDRY_OUT', quantityDelta: 4, reason: 'Envoi blanchisserie' },
  });
  assert.equal(movRes.status, 201);
  assert.equal(movRes.data.item.quantity, 16);

  // iCal feed creation + public .ics export
  const icalRes = await req('/api/restaurant/hotel/ical-feeds', {
    method: 'POST',
    token: ownerToken,
    body: { roomId, provider: 'BOOKING' },
  });
  assert.equal(icalRes.status, 201);
  const exportToken = icalRes.data.feed.exportToken as string;
  const icsRes = await fetch(`${baseUrl}/api/public/hotel/ical/${exportToken}.ics`);
  assert.equal(icsRes.status, 200);
  assert.match(icsRes.headers.get('content-type') || '', /text\/calendar/i);
  const icsText = await icsRes.text();
  assert.ok(icsText.includes('BEGIN:VCALENDAR'));

  // Public booking portal & room QR concierge request
  const slug = ownerLogin.data.user.restaurantSlug as string;
  const pubCtx = await req(`/api/public/hotel/${slug}`);
  assert.equal(pubCtx.status, 200);
  assert.equal(pubCtx.data.hotel.hotelName, 'Résidence Le Sillage Palace');

  const pubBook = await req(`/api/public/hotel/${slug}/book`, {
    method: 'POST',
    body: {
      roomTypeId,
      guestName: 'M. Client Web',
      guestPhone: '+2250799887766',
      checkInDate: '2027-01-10',
      checkOutDate: '2027-01-12',
      boardPlan: 'HB',
      promoCode: 'BIENVENUE10',
    },
  });
  assert.equal(pubBook.status, 201);
  const onlineStayId = pubBook.data.booking.id as string;

  const qrReq = await req(`/api/public/hotel/${slug}/room-request`, {
    method: 'POST',
    body: {
      roomNumber: '401',
      requestType: 'WAKE_UP',
      wakeUpTime: '06:30',
      message: 'Appel réveil SVPs',
    },
  });
  assert.equal(qrReq.status, 201);
  const reqId = qrReq.data.request.id as string;

  const patchReq = await req(`/api/restaurant/hotel/service-requests/${reqId}`, {
    method: 'PATCH',
    token: ownerToken,
    body: { status: 'DONE' },
  });
  assert.equal(patchReq.status, 200);
  assert.equal(patchReq.data.request.status, 'DONE');

  // Check-in online stay & test POS Room Charge
  const ciOnline = await req(`/api/restaurant/hotel/stays/${onlineStayId}/check-in`, {
    method: 'POST',
    token: ownerToken,
  });
  assert.equal(ciOnline.status, 200);

  const posRooms = await req('/api/restaurant/hotel/pos/occupied-rooms', { token: ownerToken });
  assert.equal(posRooms.status, 200);
  assert.equal(
    posRooms.data.stays.some((s: { id: string }) => s.id === onlineStayId),
    true,
  );

  const posCharge = await req('/api/restaurant/hotel/pos/charge-room', {
    method: 'POST',
    token: ownerToken,
    body: {
      stayId: onlineStayId,
      description: 'Dîner restaurant #CMD-104',
      amountXof: 18500,
      category: 'ROOM_SERVICE',
    },
  });
  assert.equal(posCharge.status, 201);

  // Invoice payload & Police Register CSV
  const invPayload = await req(`/api/restaurant/hotel/stays/${onlineStayId}/invoice`, {
    token: ownerToken,
  });
  assert.equal(invPayload.status, 200);
  assert.ok(invPayload.data.invoice.invoiceNumber.startsWith('SIL-'));

  const policeRes = await fetch(`${baseUrl}/api/restaurant/hotel/police-register.csv`, {
    headers: { Authorization: `Bearer ${ownerToken}` },
  });
  assert.equal(policeRes.status, 200);
  const policeCsv = await policeRes.text();
  assert.ok(policeCsv.includes('M. Client Web'));

  // Night Audit & Messages log
  const naRes = await req('/api/restaurant/hotel/night-audits', {
    method: 'POST',
    token: ownerToken,
    body: { auditDate: '2027-01-10', markNoShows: false, notes: 'Clôture test' },
  });
  assert.equal(naRes.status, 201);
  assert.ok(naRes.data.audit.occupiedRoomsCount >= 1);

  const msgRes = await req('/api/restaurant/hotel/messages', {
    method: 'POST',
    token: ownerToken,
    body: {
      stayId: onlineStayId,
      channel: 'WHATSAPP',
      eventType: 'PRE_ARRIVAL',
      recipient: '+2250799887766',
      body: 'Bienvenue à la Résidence Le Sillage Palace !',
    },
  });
  assert.equal(msgRes.status, 201);
  assert.equal(msgRes.data.message.channel, 'WHATSAPP');

  // 17. Pont Hôtel <-> Restaurant & Finance 100% isolée Hôtel
  const beforeCharges = Number(posCharge.data.stay.totalChargesXof);
  const bridgeOrderRes = await req(
    `/api/restaurant/hotel/stays/${onlineStayId}/restaurant-order`,
    {
      method: 'POST',
      token: ownerToken,
      body: {
        category: 'BREAKFAST',
        description: 'Petit-déjeuner continental',
        quantity: 2,
        unitPriceXof: 6000,
        notes: 'Livrer à 07h30',
      },
    },
  );
  assert.equal(bridgeOrderRes.status, 201);
  const linkedOrderId = bridgeOrderRes.data.orderId as string;
  assert.ok(bridgeOrderRes.data.orderNumber.startsWith('HTL-'));
  assert.equal(bridgeOrderRes.data.stay.totalChargesXof, beforeCharges + 12000);

  // Vérifier visibilité côté Restaurant avec chambre & service
  const restoOrdersRes = await req('/api/restaurant/orders', { token: ownerToken });
  assert.equal(restoOrdersRes.status, 200);
  const restoOrdersList = (restoOrdersRes.data.orders || []) as Array<Record<string, unknown>>;
  const bridgeOrderInResto = restoOrdersList.find((o) => o.id === linkedOrderId);
  assert.ok(bridgeOrderInResto, 'La commande hôtel doit être visible côté restaurant');
  assert.equal(bridgeOrderInResto!.hotelStayId, onlineStayId);
  assert.equal(bridgeOrderInResto!.hotelRoomNumber, '401');
  assert.equal(bridgeOrderInResto!.hotelServiceLabel, 'Petit-déjeuner');
  assert.equal(bridgeOrderInResto!.hotelChargeStatus, 'CHARGED_TO_ROOM');

  // Vérifier la séparation Hébergement vs Restauration sur la facture globale
  const splitInvRes = await req(`/api/restaurant/hotel/stays/${onlineStayId}/invoice`, {
    token: ownerToken,
  });
  assert.equal(splitInvRes.status, 200);
  const inv = splitInvRes.data.invoice;
  assert.ok(inv.hotelSubtotalXof > 0, 'Sous-total hôtel doit être > 0');
  assert.equal(inv.restaurantSubtotalXof, 18500 + 12000);
  assert.equal(
    inv.hotelSubtotalXof + inv.restaurantSubtotalXof + inv.cityTaxTotalXof,
    inv.stay.totalChargesXof,
  );

  // Solder le séjour -> règlement automatique des commandes resto liées + trace HOTEL_TRANSFER
  const balanceToPay = Number(inv.stay.balanceDueXof);
  const settleStayRes = await req(`/api/restaurant/hotel/stays/${onlineStayId}/payments`, {
    method: 'POST',
    token: ownerToken,
    body: { amountXof: balanceToPay, method: 'CARD', reference: 'CB-SETTLE-401' },
  });
  assert.equal(settleStayRes.status, 201);
  assert.equal(settleStayRes.data.stay.balanceDueXof, 0);

  const restoOrdersAfter = await req('/api/restaurant/orders', { token: ownerToken });
  const settledOrder = ((restoOrdersAfter.data.orders || []) as Array<Record<string, unknown>>).find(
    (o) => o.id === linkedOrderId,
  );
  assert.equal(settledOrder?.hotelChargeStatus, 'SETTLED_BY_HOTEL');
  assert.equal(settledOrder?.paidXof, 12000);

  // Workspace finance 100% Hôtel + CRUD modules isolés
  const supRes = await req('/api/restaurant/hotel/finance/suppliers', {
    method: 'POST',
    token: ownerToken,
    body: { name: 'Blanchisserie Ivoire', category: 'HOUSEKEEPING', phone: '+2250701020304' },
  });
  assert.equal(supRes.status, 201);
  const supId = supRes.data.supplier.id as string;

  const poRes = await req('/api/restaurant/hotel/finance/purchase-orders', {
    method: 'POST',
    token: ownerToken,
    body: {
      supplierId: supId,
      description: 'Lot draps percale',
      amountXof: 85000,
      orderDate: '2026-12-23',
    },
  });
  assert.equal(poRes.status, 201);
  assert.equal(poRes.data.purchaseOrder.balanceDueXof, 85000);

  const openCashRes = await req('/api/restaurant/hotel/finance/cash-sessions/open', {
    method: 'POST',
    token: ownerToken,
    body: { openingFloatXof: 50000, notes: 'Ouverture test' },
  });
  assert.equal(openCashRes.status, 201);
  const cashId = openCashRes.data.session.id as string;

  const closeCashRes = await req(`/api/restaurant/hotel/finance/cash-sessions/${cashId}/close`, {
    method: 'POST',
    token: ownerToken,
    body: { countedCashXof: 50000, notes: 'Clôture test' },
  });
  assert.equal(closeCashRes.status, 200);
  assert.equal(closeCashRes.data.session.status, 'CLOSED');

  const payrollRes = await req('/api/restaurant/hotel/finance/payroll', {
    method: 'POST',
    token: ownerToken,
    body: {
      staffName: 'Awa Koné',
      roleLabel: 'Réceptionniste',
      periodMonth: '2026-12',
      baseSalaryXof: 180000,
      bonusXof: 20000,
      deductionXof: 5000,
    },
  });
  assert.equal(payrollRes.status, 201);
  assert.equal(payrollRes.data.entry.netXof, 195000);

  const b2bRes = await req('/api/restaurant/hotel/finance/b2b-invoices', {
    method: 'POST',
    token: ownerToken,
    body: {
      docType: 'INVOICE',
      clientName: 'Direction ACME',
      clientCompany: 'ACME CI',
      clientTaxId: 'CI-999888',
      taxRatePercent: 18,
      cityTaxXof: 2000,
      fneReference: 'FNE-HTL-001',
      lines: [{ description: 'Séminaire résidentiel 2 jours', quantity: 1, unitPriceXof: 200000 }],
    },
  });
  assert.equal(b2bRes.status, 201);
  assert.equal(b2bRes.data.invoice.totalXof, 238000);

  const wsRes = await req('/api/restaurant/hotel/finance/workspace', { token: ownerToken });
  assert.equal(wsRes.status, 200);
  assert.ok(wsRes.data.restaurantTransfers.some((t: { orderId: string }) => t.orderId === linkedOrderId));
  assert.equal(wsRes.data.restaurantSettledTotalXof, 12000);
  assert.ok(wsRes.data.suppliers.some((s: { id: string }) => s.id === supId));
  assert.equal(wsRes.data.b2bTotalInvoicedXof, 238000);
  assert.equal(wsRes.data.payrollTotalNetXof, 195000);
});
