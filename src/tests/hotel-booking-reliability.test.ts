import test from 'node:test';
import assert from 'node:assert/strict';
import http from 'node:http';
import { closeDatabase, initTestDatabase } from '../server/db.ts';
import { createExpressApp } from '../server/app.ts';

let server: http.Server;
let baseUrl: string;
let prevNodeEnv: string | undefined;

async function req(
  path: string,
  options: {
    method?: string;
    token?: string;
    body?: unknown;
    headers?: Record<string, string>;
  } = {},
) {
  const headers: Record<string, string> = { ...(options.headers || {}) };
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

test('Lot 2: Booking reliability, conflicts, concurrency, room readiness, blocks, idempotency, multi-room, history & tenant isolation', async () => {
  // Register two isolated PREMIUM hotels
  const regA = await req('/api/auth/register-restaurant', {
    method: 'POST',
    body: {
      restaurantName: 'Hôtel Fiabilité A',
      city: 'Abidjan',
      ownerName: 'Directeur A',
      email: 'booking-a@test.ci',
      phone: '+2250701111111',
      password: 'Password2026!',
      planCode: 'PREMIUM',
    },
  });
  assert.equal(regA.status, 201);
  const tokenA = regA.data.token as string;

  const regB = await req('/api/auth/register-restaurant', {
    method: 'POST',
    body: {
      restaurantName: 'Hôtel Fiabilité B',
      city: 'Bouaké',
      ownerName: 'Directeur B',
      email: 'booking-b@test.ci',
      phone: '+2250702222222',
      password: 'Password2026!',
      planCode: 'PREMIUM',
    },
  });
  assert.equal(regB.status, 201);
  const tokenB = regB.data.token as string;

  // Create room type & 3 rooms
  const rtRes = await req('/api/restaurant/hotel/room-types', {
    method: 'POST',
    token: tokenA,
    body: {
      name: 'Chambre Confort',
      code: 'CNF',
      baseRateXof: 50000,
      capacityAdults: 2,
      capacityChildren: 1,
    },
  });
  assert.equal(rtRes.status, 201);
  const roomTypeId = rtRes.data.roomType.id as string;

  const createRoom = async (number: string, status = 'AVAILABLE') => {
    const r = await req('/api/restaurant/hotel/rooms', {
      method: 'POST',
      token: tokenA,
      body: { roomTypeId, number, floor: '1', status },
    });
    assert.equal(r.status, 201);
    return r.data.room.id as string;
  };

  const room1 = await createRoom('101', 'AVAILABLE');
  const room2 = await createRoom('102', 'AVAILABLE');
  const roomDirty = await createRoom('103', 'DIRTY');
  const roomCleaning = await createRoom('104', 'CLEANING');
  const roomMaint = await createRoom('105', 'MAINTENANCE');

  // 1. Strict ISO calendar dates rejected (checkOut <= checkIn)
  const badDates = await req('/api/restaurant/hotel/stays', {
    method: 'POST',
    token: tokenA,
    body: {
      roomId: room1,
      guestName: 'Dates Invalides',
      checkInDate: '2027-06-10',
      checkOutDate: '2027-06-10',
    },
  });
  assert.equal(badDates.status, 400);

  // 2. Non-ready rooms (DIRTY, CLEANING, MAINTENANCE) excluded from availability
  const avail = await req(
    '/api/restaurant/hotel/availability?checkIn=2027-06-10&checkOut=2027-06-12',
    { token: tokenA },
  );
  assert.equal(avail.status, 200);
  const availIds = (avail.data.rooms as Array<{ id: string }>).map((r) => r.id);
  assert.ok(availIds.includes(room1));
  assert.ok(availIds.includes(room2));
  assert.equal(availIds.includes(roomDirty), false);
  assert.equal(availIds.includes(roomCleaning), false);
  assert.equal(availIds.includes(roomMaint), false);

  // 3. Normal booking with Idempotency-Key deduplication
  const idemKey = 'idem-booking-101-test';
  const stay1 = await req('/api/restaurant/hotel/stays', {
    method: 'POST',
    token: tokenA,
    headers: { 'Idempotency-Key': idemKey },
    body: {
      roomId: room1,
      guestName: 'Mme Aminata Touré',
      guestPhone: '+2250703333333',
      checkInDate: '2027-06-10',
      checkOutDate: '2027-06-13',
    },
  });
  assert.equal(stay1.status, 201);
  const stay1Id = stay1.data.stay.id as string;

  const stay1Dup = await req('/api/restaurant/hotel/stays', {
    method: 'POST',
    token: tokenA,
    headers: { 'Idempotency-Key': idemKey },
    body: {
      roomId: room1,
      guestName: 'Mme Aminata Touré',
      guestPhone: '+2250703333333',
      checkInDate: '2027-06-10',
      checkOutDate: '2027-06-13',
    },
  });
  assert.equal(stay1Dup.status, 201);
  assert.equal(stay1Dup.data.stay.id, stay1Id);

  // 4. Overlap detection (API + conflict endpoint)
  const conflictCheck = await req(
    `/api/restaurant/hotel/availability/conflict?roomId=${room1}&checkIn=2027-06-11&checkOut=2027-06-14`,
    { token: tokenA },
  );
  assert.equal(conflictCheck.status, 200);
  assert.equal(conflictCheck.data.available, false);
  assert.ok(conflictCheck.data.conflictMessage);

  const overlapStay = await req('/api/restaurant/hotel/stays', {
    method: 'POST',
    token: tokenA,
    body: {
      roomId: room1,
      guestName: 'Chevauchement',
      checkInDate: '2027-06-11',
      checkOutDate: '2027-06-14',
    },
  });
  assert.equal(overlapStay.status, 409);

  // 5. Simultaneous concurrent double-booking: only one succeeds, the other gets 409
  const [race1, race2] = await Promise.all([
    req('/api/restaurant/hotel/stays', {
      method: 'POST',
      token: tokenA,
      body: {
        roomId: room2,
        guestName: 'Client Race 1',
        checkInDate: '2027-07-01',
        checkOutDate: '2027-07-04',
      },
    }),
    req('/api/restaurant/hotel/stays', {
      method: 'POST',
      token: tokenA,
      body: {
        roomId: room2,
        guestName: 'Client Race 2',
        checkInDate: '2027-07-01',
        checkOutDate: '2027-07-04',
      },
    }),
  ]);
  const raceStatuses = [race1.status, race2.status].sort();
  assert.deepEqual(raceStatuses, [201, 409]);

  // 6. Check-in blocked if room is DIRTY
  await req(`/api/restaurant/hotel/rooms/${room1}/housekeeping`, {
    method: 'PATCH',
    token: tokenA,
    body: { status: 'DIRTY' },
  });
  const blockedCheckIn = await req(`/api/restaurant/hotel/stays/${stay1Id}/check-in`, {
    method: 'POST',
    token: tokenA,
  });
  assert.equal(blockedCheckIn.status, 409);

  // Clean room -> check-in succeeds
  await req(`/api/restaurant/hotel/rooms/${room1}/housekeeping`, {
    method: 'PATCH',
    token: tokenA,
    body: { status: 'AVAILABLE' },
  });

  // 7. Edit stay dates (PATCH /stays/:id)
  const edited = await req(`/api/restaurant/hotel/stays/${stay1Id}`, {
    method: 'PATCH',
    token: tokenA,
    body: { checkOutDate: '2027-06-14' },
  });
  assert.equal(edited.status, 200);
  assert.equal(edited.data.stay.nightsCount, 4);

  // Check-in, pay, check-out -> closed stay immutability
  const ci = await req(`/api/restaurant/hotel/stays/${stay1Id}/check-in`, {
    method: 'POST',
    token: tokenA,
  });
  assert.equal(ci.status, 200);
  assert.equal(ci.data.stay.status, 'CHECKED_IN');

  const balance = Number(ci.data.stay.balanceDueXof);
  const pay = await req(`/api/restaurant/hotel/stays/${stay1Id}/payments`, {
    method: 'POST',
    token: tokenA,
    body: { amountXof: balance, method: 'CASH' },
  });
  assert.equal(pay.status, 201);

  const co = await req(`/api/restaurant/hotel/stays/${stay1Id}/check-out`, {
    method: 'POST',
    token: tokenA,
    body: {},
  });
  assert.equal(co.status, 200);
  assert.equal(co.data.stay.status, 'CHECKED_OUT');

  // Closed stay cannot be modified or cancelled
  const editClosed = await req(`/api/restaurant/hotel/stays/${stay1Id}`, {
    method: 'PATCH',
    token: tokenA,
    body: { notes: 'Impossible' },
  });
  assert.equal(editClosed.status, 409);
  const cancelClosed = await req(`/api/restaurant/hotel/stays/${stay1Id}/cancel`, {
    method: 'POST',
    token: tokenA,
    body: { reason: 'Trop tard' },
  });
  assert.equal(cancelClosed.status, 409);

  // Set room1 back to AVAILABLE for room block & multi-room tests
  await req(`/api/restaurant/hotel/rooms/${room1}/housekeeping`, {
    method: 'PATCH',
    token: tokenA,
    body: { status: 'AVAILABLE' },
  });

  // 8. Room block: blocks booking until released
  const blockRes = await req('/api/restaurant/hotel/room-blocks', {
    method: 'POST',
    token: tokenA,
    body: {
      roomId: room1,
      startDate: '2027-08-01',
      endDate: '2027-08-05',
      reason: 'Peinture',
    },
  });
  assert.equal(blockRes.status, 201);
  const blockId = blockRes.data.block.id as string;

  const stayBlocked = await req('/api/restaurant/hotel/stays', {
    method: 'POST',
    token: tokenA,
    body: {
      roomId: room1,
      guestName: 'Client Sur Blocage',
      checkInDate: '2027-08-02',
      checkOutDate: '2027-08-04',
    },
  });
  assert.equal(stayBlocked.status, 409);

  const releaseRes = await req(`/api/restaurant/hotel/room-blocks/${blockId}/release`, {
    method: 'POST',
    token: tokenA,
  });
  assert.equal(releaseRes.status, 200);
  const activeBlocks = await req('/api/restaurant/hotel/room-blocks?activeOnly=true', {
    token: tokenA,
  });
  assert.equal(
    (activeBlocks.data.blocks as Array<{ id: string }>).some((b) => b.id === blockId),
    false,
  );

  // 9. Multi-room booking creates linked stays with shared groupReference
  const multiRes = await req('/api/restaurant/hotel/stays/multi', {
    method: 'POST',
    token: tokenA,
    headers: { 'Idempotency-Key': 'idem-multi-group-1' },
    body: {
      roomIds: [room1, room2],
      guestName: 'Délégation Entreprise',
      checkInDate: '2027-09-10',
      checkOutDate: '2027-09-12',
    },
  });
  assert.equal(multiRes.status, 201);
  assert.equal(multiRes.data.stays.length, 2);
  assert.ok(multiRes.data.groupReference);

  // Cancel one stay with reason & mark the second as NO_SHOW with reason
  const mStay1 = multiRes.data.stays[0].id as string;
  const mStay2 = multiRes.data.stays[1].id as string;

  const cancelRes = await req(`/api/restaurant/hotel/stays/${mStay1}/cancel`, {
    method: 'POST',
    token: tokenA,
    body: { reason: 'Vol reporté' },
  });
  assert.equal(cancelRes.status, 200);
  assert.equal(cancelRes.data.stay.status, 'CANCELLED');

  const noShowRes = await req(`/api/restaurant/hotel/stays/${mStay2}/no-show`, {
    method: 'POST',
    token: tokenA,
    body: { reason: 'Client non présenté' },
  });
  assert.equal(noShowRes.status, 200);
  assert.equal(noShowRes.data.stay.status, 'NO_SHOW');

  // 10. History endpoint exposes audit events
  const histRes = await req(`/api/restaurant/hotel/stays/${stay1Id}/history`, {
    token: tokenA,
  });
  assert.equal(histRes.status, 200);
  assert.ok(Array.isArray(histRes.data.history) && histRes.data.history.length >= 2);

  // 11. Cross-tenant isolation (404 on stay, history & block release)
  const crossStay = await req(`/api/restaurant/hotel/stays/${stay1Id}`, { token: tokenB });
  assert.equal(crossStay.status, 404);
  const crossHist = await req(`/api/restaurant/hotel/stays/${stay1Id}/history`, {
    token: tokenB,
  });
  assert.equal(crossHist.status, 404);
  const crossBlock = await req(`/api/restaurant/hotel/room-blocks/${blockId}/release`, {
    method: 'POST',
    token: tokenB,
  });
  assert.equal(crossBlock.status, 404);
});
