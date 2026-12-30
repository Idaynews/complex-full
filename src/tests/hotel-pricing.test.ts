import test from 'node:test';
import assert from 'node:assert/strict';
import http from 'node:http';
import { closeDatabase, initTestDatabase } from '../server/db.ts';
import { createExpressApp } from '../server/app.ts';
import {
  calculateServerPriceQuote,
  HOTEL_CURRENCY,
  HOTEL_ROUNDING_POLICY,
  roundXof,
} from '../server/services/restaurant/hotelPricingService.ts';
import type { AuthContext } from '../server/auth.ts';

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

test('Lot 3: Certified server-side XOF pricing engine (15 exact scenarios)', async () => {
  // Scenario 0: HALF_UP rounding policy normalization
  assert.equal(roundXof(100.5), 101);
  assert.equal(roundXof(100.4), 100);
  assert.equal(roundXof(-0), 0);

  const reg = await req('/api/auth/register-restaurant', {
    method: 'POST',
    body: {
      restaurantName: 'Hôtel Tarification Exacte',
      city: 'Abidjan',
      ownerName: 'Gérant Prix',
      email: 'pricing-owner@test.ci',
      phone: '+2250705555555',
      password: 'Password2026!',
      planCode: 'PREMIUM',
    },
  });
  assert.equal(reg.status, 201);
  const ownerToken = reg.data.token as string;
  const restaurantId = reg.data.user.restaurantId as string;
  const slug = reg.data.user.restaurantSlug as string;

  // Configure VAT 18% and city tax 1 500 XOF/night
  const settingsRes = await req('/api/restaurant/hotel/settings', {
    method: 'PATCH',
    token: ownerToken,
    body: {
      vatRatePercent: 18,
      cityTaxPerNightXof: 1500,
    },
  });
  assert.equal(settingsRes.status, 200);

  // Create room type (50 000 XOF / night) & room
  const rtRes = await req('/api/restaurant/hotel/room-types', {
    method: 'POST',
    token: ownerToken,
    body: {
      name: 'Deluxe Exact',
      code: 'DLX',
      baseRateXof: 50000,
      capacityAdults: 2,
      capacityChildren: 1,
    },
  });
  assert.equal(rtRes.status, 201);
  const roomTypeId = rtRes.data.roomType.id as string;

  const roomRes = await req('/api/restaurant/hotel/rooms', {
    method: 'POST',
    token: ownerToken,
    body: { roomTypeId, number: '201', floor: '2', status: 'AVAILABLE' },
  });
  assert.equal(roomRes.status, 201);
  const roomId = roomRes.data.room.id as string;

  // 1. Base nightly rate × nights (Wed 2027-01-06 -> Fri 2027-01-08 = 2 weekday nights)
  const qBase = await req(
    `/api/restaurant/hotel/price-quote?roomTypeId=${roomTypeId}&checkInDate=2027-01-06&checkOutDate=2027-01-08`,
    { token: ownerToken },
  );
  assert.equal(qBase.status, 200);
  assert.equal(qBase.data.quote.currency, HOTEL_CURRENCY);
  assert.equal(qBase.data.quote.roundingPolicy, HOTEL_ROUNDING_POLICY);
  assert.equal(qBase.data.quote.baseSubtotalXof, 100000);
  assert.equal(qBase.data.quote.surchargeXof, 0);
  assert.equal(qBase.data.quote.discountXof, 0);
  assert.equal(qBase.data.quote.roomTotalXof, 100000);
  assert.equal(qBase.data.quote.cityTaxTotalXof, 3000);
  assert.equal(qBase.data.quote.grandTotalXof, 103000);
  // VAT-inclusive exact partition: ht + vat === roomTotal (city tax excluded)
  assert.equal(
    qBase.data.quote.htAmountXof + qBase.data.quote.vatAmountXof,
    qBase.data.quote.roomTotalXof,
  );
  assert.equal(qBase.data.quote.htAmountXof, roundXof(100000 / 1.18));

  // 2. Season rule surcharge (+20% on 2027-07-01..2027-07-31)
  await req('/api/restaurant/hotel/rate-rules', {
    method: 'POST',
    token: ownerToken,
    body: {
      name: 'Haute Saison +20%',
      ruleType: 'SEASON',
      startDate: '2027-07-01',
      endDate: '2027-07-31',
      modifierType: 'PERCENT',
      modifierValue: 20,
    },
  });
  const qSeason = await req(
    `/api/restaurant/hotel/price-quote?roomTypeId=${roomTypeId}&checkInDate=2027-07-05&checkOutDate=2027-07-07`,
    { token: ownerToken },
  );
  assert.equal(qSeason.status, 200);
  assert.equal(qSeason.data.quote.baseSubtotalXof, 100000);
  assert.equal(qSeason.data.quote.surchargeXof, 20000);
  assert.equal(qSeason.data.quote.roomTotalXof, 120000);

  // 3. Weekend rule (+5 000 XOF fixed on Fri/Sat = [5,6])
  const wkRuleRes = await req('/api/restaurant/hotel/rate-rules', {
    method: 'POST',
    token: ownerToken,
    body: {
      name: 'Supplément Week-end',
      ruleType: 'WEEKEND',
      daysOfWeek: [5, 6],
      modifierType: 'FIXED_DELTA',
      modifierValue: 5000,
    },
  });
  assert.equal(wkRuleRes.status, 201);
  // Fri 2027-01-08 -> Sun 2027-01-10 (Fri + Sat = 2 weekend nights)
  const qWeekend = await req(
    `/api/restaurant/hotel/price-quote?roomTypeId=${roomTypeId}&checkInDate=2027-01-08&checkOutDate=2027-01-10`,
    { token: ownerToken },
  );
  assert.equal(qWeekend.status, 200);
  assert.equal(qWeekend.data.quote.surchargeXof, 10000);
  assert.equal(qWeekend.data.quote.roomTotalXof, 110000);

  // 4. Long-stay rule (-10% for >= 5 nights)
  await req('/api/restaurant/hotel/rate-rules', {
    method: 'POST',
    token: ownerToken,
    body: {
      name: 'Long séjour -10%',
      ruleType: 'LONG_STAY',
      minNights: 5,
      modifierType: 'PERCENT',
      modifierValue: -10,
    },
  });
  // Mon 2027-01-04 -> Sat 2027-01-09 (5 nights, includes 1 Fri weekend night = +5000)
  // Subtotal = 250000 + 5000 = 255000 -> -10% = -25500 -> 229500
  const qLong = await req(
    `/api/restaurant/hotel/price-quote?roomTypeId=${roomTypeId}&checkInDate=2027-01-04&checkOutDate=2027-01-09`,
    { token: ownerToken },
  );
  assert.equal(qLong.status, 200);
  assert.equal(qLong.data.quote.surchargeXof, 5000);
  assert.equal(qLong.data.quote.rulesDiscountXof, 25500);
  assert.equal(qLong.data.quote.roomTotalXof, 229500);

  // 5. Promo code rule (-15%)
  await req('/api/restaurant/hotel/rate-rules', {
    method: 'POST',
    token: ownerToken,
    body: {
      name: 'Promo Hiver',
      ruleType: 'PROMO',
      promoCode: 'EXACT15',
      modifierType: 'PERCENT',
      modifierValue: -15,
    },
  });
  const qPromo = await req(
    `/api/restaurant/hotel/price-quote?roomTypeId=${roomTypeId}&checkInDate=2027-01-06&checkOutDate=2027-01-08&promoCode=exact15`,
    { token: ownerToken },
  );
  assert.equal(qPromo.status, 200);
  assert.equal(qPromo.data.quote.rulesDiscountXof, 15000);
  assert.equal(qPromo.data.quote.roomTotalXof, 85000);

  // 6. Wrong promo code ignored
  const qWrongPromo = await req(
    `/api/restaurant/hotel/price-quote?roomTypeId=${roomTypeId}&checkInDate=2027-01-06&checkOutDate=2027-01-08&promoCode=UNKNOWN`,
    { token: ownerToken },
  );
  assert.equal(qWrongPromo.status, 200);
  assert.equal(qWrongPromo.data.quote.discountXof, 0);

  // 7. Company discount (-10% applied after promo)
  const compRes = await req('/api/restaurant/hotel/companies', {
    method: 'POST',
    token: ownerToken,
    body: { name: 'Société Exact SA', discountPercent: 10, creditLimitXof: 500000 },
  });
  assert.equal(compRes.status, 201);
  const companyId = compRes.data.company.id as string;

  // 100000 - 15% promo = 85000; - 10% company = 8500 -> 76500
  const qCombined = await req(
    `/api/restaurant/hotel/price-quote?roomTypeId=${roomTypeId}&checkInDate=2027-01-06&checkOutDate=2027-01-08&promoCode=EXACT15&companyId=${companyId}`,
    { token: ownerToken },
  );
  assert.equal(qCombined.status, 200);
  assert.equal(qCombined.data.quote.rulesDiscountXof, 15000);
  assert.equal(qCombined.data.quote.companyDiscountXof, 8500);
  assert.equal(qCombined.data.quote.roomTotalXof, 76500);

  // 8. Manager override nightly rate + manual discount allowed (hotel:manage)
  const qOverride = await req(
    `/api/restaurant/hotel/price-quote?roomTypeId=${roomTypeId}&checkInDate=2027-01-06&checkOutDate=2027-01-08&overrideNightlyRateXof=40000&manualDiscountXof=5000`,
    { token: ownerToken },
  );
  assert.equal(qOverride.status, 200);
  assert.equal(qOverride.data.quote.baseSubtotalXof, 80000);
  assert.equal(qOverride.data.quote.manualDiscountXof, 5000);
  assert.equal(qOverride.data.quote.roomTotalXof, 75000);

  // 9. Non-manager override / manual discount rejected with 403
  const cashierActor = {
    userId: 'usr_cashier_test',
    email: 'cashier@test.ci',
    name: 'Caissier',
    role: 'CASHIER',
    restaurantId,
    permissions: ['hotel:read', 'hotel:write'],
    features: { hotel_pms: true },
  } as unknown as AuthContext;

  await assert.rejects(
    () =>
      calculateServerPriceQuote(
        restaurantId,
        {
          roomTypeId,
          checkInDate: '2027-01-06',
          checkOutDate: '2027-01-08',
          overrideNightlyRateXof: 30000,
        },
        cashierActor,
      ),
    (err: { statusCode?: number; status?: number }) => (err.statusCode ?? err.status) === 403,
  );

  await assert.rejects(
    () =>
      calculateServerPriceQuote(
        restaurantId,
        {
          roomTypeId,
          checkInDate: '2027-01-06',
          checkOutDate: '2027-01-08',
          manualDiscountXof: 1000,
        },
        cashierActor,
      ),
    (err: { statusCode?: number; status?: number }) => (err.statusCode ?? err.status) === 403,
  );

  // 10. Manual discount exceeding ceiling rejected with 400
  const qOverCap = await req(
    `/api/restaurant/hotel/price-quote?roomTypeId=${roomTypeId}&checkInDate=2027-01-06&checkOutDate=2027-01-08&manualDiscountXof=150000`,
    { token: ownerToken },
  );
  assert.equal(qOverCap.status, 400);

  // 11. Negative manual discount rejected with 400
  const qNeg = await req(
    `/api/restaurant/hotel/price-quote?roomTypeId=${roomTypeId}&checkInDate=2027-01-06&checkOutDate=2027-01-08&manualDiscountXof=-500`,
    { token: ownerToken },
  );
  assert.equal(qNeg.status, 400);

  // 12–13. Create stay & verify exact folio sync (zero 1-XOF drift) + invoice payload (no double-count)
  const stayRes = await req('/api/restaurant/hotel/stays', {
    method: 'POST',
    token: ownerToken,
    body: {
      roomId,
      guestName: 'Client Prix Certifié',
      checkInDate: '2027-01-06',
      checkOutDate: '2027-01-08',
      promoCode: 'EXACT15',
      companyId,
    },
  });
  assert.equal(stayRes.status, 201);
  const stayId = stayRes.data.stay.id as string;
  // roomTotal = 76500, cityTax = 3000 -> totalCharges = 79500 exactly
  assert.equal(stayRes.data.stay.totalChargesXof, 79500);

  const folioSum = (stayRes.data.stay.folioItems as Array<{ totalXof: number }>).reduce(
    (sum, item) => sum + Number(item.totalXof),
    0,
  );
  assert.equal(folioSum, 79500);

  const invRes = await req(`/api/restaurant/hotel/stays/${stayId}/invoice`, {
    token: ownerToken,
  });
  assert.equal(invRes.status, 200);
  const inv = invRes.data.invoice;
  assert.equal(inv.hotelSubtotalXof, 76500);
  assert.equal(inv.cityTaxTotalXof, 3000);
  assert.equal(inv.vatBaseXof, 76500);
  assert.equal(inv.htAmountXof + inv.vatAmountXof, 76500);
  assert.equal(inv.grandTotalXof, 79500);

  // 14. PATCH stay recomputes certified pricing & folio lines without drift
  const patched = await req(`/api/restaurant/hotel/stays/${stayId}`, {
    method: 'PATCH',
    token: ownerToken,
    body: { checkOutDate: '2027-01-09' }, // Wed->Sat (3 nights incl. Fri +5000)
  });
  assert.equal(patched.status, 200);
  // Base 150000 + Fri 5000 = 155000; promo -15% = -23250 -> 131750; company -10% = -13175 -> 118575
  // City tax = 3 * 1500 = 4500 -> total = 123075
  assert.equal(patched.data.stay.nightsCount, 3);
  assert.equal(patched.data.stay.totalChargesXof, 123075);

  // 15. Public quote strips privileged overrideNightlyRateXof / manualDiscountXof / companyId
  const pubQuote = await req(
    `/api/public/hotel/${slug}/quote?roomTypeId=${roomTypeId}&checkInDate=2027-01-06&checkOutDate=2027-01-08&overrideNightlyRateXof=1000&manualDiscountXof=50000&companyId=${companyId}`,
  );
  assert.equal(pubQuote.status, 200);
  assert.equal(pubQuote.data.quote.roomTotalXof, 100000);
  assert.equal(pubQuote.data.quote.overrideNightlyRateXof, null);
  assert.equal(pubQuote.data.quote.manualDiscountXof, 0);
  assert.equal(pubQuote.data.quote.companyId, null);
});
