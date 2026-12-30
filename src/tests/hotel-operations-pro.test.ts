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

test('Opérations Hôtelières Pro: housekeeping, qualité, maintenance, prestations complexe, folio, permissions & notifications', async () => {
  // Register Hotel A & Hotel B (cross-tenant isolation)
  const regA = await req('/api/auth/register-restaurant', {
    method: 'POST',
    body: {
      restaurantName: 'Hôtel Opérations A',
      city: 'Abidjan',
      ownerName: 'Directrice A',
      email: 'ops-a@test.ci',
      phone: '+2250703333333',
      password: 'Password2026!',
      planCode: 'PREMIUM',
    },
  });
  assert.equal(regA.status, 201);
  const tokenA = regA.data.token as string;

  const regB = await req('/api/auth/register-restaurant', {
    method: 'POST',
    body: {
      restaurantName: 'Hôtel Opérations B',
      city: 'Yamoussoukro',
      ownerName: 'Directeur B',
      email: 'ops-b@test.ci',
      phone: '+2250704444444',
      password: 'Password2026!',
      planCode: 'PREMIUM',
    },
  });
  assert.equal(regB.status, 201);
  const tokenB = regB.data.token as string;

  // Setup room type + rooms in Hotel A
  const rtRes = await req('/api/restaurant/hotel/room-types', {
    method: 'POST',
    token: tokenA,
    body: {
      name: 'Suite Laguna',
      code: 'SLG',
      baseRateXof: 75000,
      capacityAdults: 2,
      capacityChildren: 1,
    },
  });
  assert.equal(rtRes.status, 201);
  const roomTypeId = rtRes.data.roomType.id as string;

  const createRoom = async (number: string, status = 'AVAILABLE') => {
    const res = await req('/api/restaurant/hotel/rooms', {
      method: 'POST',
      token: tokenA,
      body: { roomTypeId, number, floor: '2', status },
    });
    assert.equal(res.status, 201);
    return res.data.room.id as string;
  };

  const roomClean = await createRoom('201', 'AVAILABLE');
  const roomDirty = await createRoom('202', 'DIRTY');
  const roomMaint = await createRoom('203', 'AVAILABLE');

  // 1. Create two housekeeping employees with limited agent accounts (hotel:read + hotel:write, NO hotel:manage)
  const emp1Res = await req('/api/restaurant/hotel/staff', {
    method: 'POST',
    token: tokenA,
    body: {
      fullName: 'Awa Kouadio',
      department: 'HOUSEKEEPING',
      jobTitle: 'Femme de chambre',
      createAccess: true,
      accessUsername: 'awa.hk',
      accessPassword: 'Password2026!',
      accessRole: 'CASHIER',
      accessPermissions: ['hotel:read', 'hotel:write'],
    },
  });
  assert.equal(emp1Res.status, 201);
  const emp1Id = emp1Res.data.employee.id as string;

  const emp2Res = await req('/api/restaurant/hotel/staff', {
    method: 'POST',
    token: tokenA,
    body: {
      fullName: 'Mariam Traoré',
      department: 'HOUSEKEEPING',
      jobTitle: 'Valet de chambre',
      createAccess: true,
      accessUsername: 'mariam.hk',
      accessPassword: 'Password2026!',
      accessRole: 'CASHIER',
      accessPermissions: ['hotel:read', 'hotel:write'],
    },
  });
  assert.equal(emp2Res.status, 201);
  const emp2Id = emp2Res.data.employee.id as string;

  // Assign a maintenance technician
  const techRes = await req('/api/restaurant/hotel/staff', {
    method: 'POST',
    token: tokenA,
    body: {
      fullName: 'Koffi Mensah',
      department: 'MAINTENANCE',
      jobTitle: 'Technicien CVC',
    },
  });
  assert.equal(techRes.status, 201);
  const techId = techRes.data.employee.id as string;

  // Assign tasks to Agent 1 and Agent 2
  const task1Res = await req('/api/restaurant/hotel/housekeeping/tasks', {
    method: 'POST',
    token: tokenA,
    body: {
      roomId: roomDirty,
      taskType: 'CHECKOUT',
      priority: 'ARRIVAL_URGENT',
      assignedEmployeeId: emp1Id,
      notes: 'Arrivée VIP 15h',
    },
  });
  assert.equal(task1Res.status, 201);
  const task1Id = task1Res.data.task.id as string;
  assert.equal(task1Res.data.task.assignedEmployeeId, emp1Id);

  const task2Res = await req('/api/restaurant/hotel/housekeeping/tasks', {
    method: 'POST',
    token: tokenA,
    body: {
      roomId: roomClean,
      taskType: 'STAYOVER',
      priority: 'NORMAL',
      assignedEmployeeId: emp2Id,
    },
  });
  assert.equal(task2Res.status, 201);
  const task2Id = task2Res.data.task.id as string;

  // 2. Status workflow DIRTY -> CLEANING -> INSPECTION + durationMinutes computed
  const startRes = await req(`/api/restaurant/hotel/housekeeping/tasks/${task1Id}`, {
    method: 'PATCH',
    token: tokenA,
    body: { status: 'CLEANING' },
  });
  assert.equal(startRes.status, 200);
  assert.equal(startRes.data.task.status, 'CLEANING');
  assert.ok(startRes.data.task.startedAt);

  const inspectQueueRes = await req(`/api/restaurant/hotel/housekeeping/tasks/${task1Id}`, {
    method: 'PATCH',
    token: tokenA,
    body: { status: 'INSPECTION' },
  });
  assert.equal(inspectQueueRes.status, 200);
  assert.equal(inspectQueueRes.data.task.status, 'INSPECTION');
  assert.ok(inspectQueueRes.data.task.durationMinutes !== null);

  // Room should now be in INSPECTION and excluded from availability
  const availDuringInspection = await req(
    '/api/restaurant/hotel/availability?checkIn=2026-12-26&checkOut=2026-12-28',
    { token: tokenA },
  );
  assert.equal(availDuringInspection.status, 200);
  const availIds = (availDuringInspection.data.rooms || []).map((r: { id: string }) => r.id);
  assert.equal(availIds.includes(roomDirty), false);

  // 3. Quality control: FAIL -> reverts to DIRTY, PASS -> AVAILABLE + lastInspectedAt
  const failInspect = await req(`/api/restaurant/hotel/housekeeping/tasks/${task1Id}/inspect`, {
    method: 'POST',
    token: tokenA,
    body: {
      passed: false,
      qualityScore: 55,
      inspectionNotes: 'Tache sur miroir salle de bain',
    },
  });
  assert.equal(failInspect.status, 200);
  assert.equal(failInspect.data.task.status, 'DIRTY');
  assert.equal(failInspect.data.task.qualityPassed, false);
  assert.equal(failInspect.data.task.anomalyReported, true);

  const passInspect = await req(`/api/restaurant/hotel/housekeeping/tasks/${task1Id}/inspect`, {
    method: 'POST',
    token: tokenA,
    body: {
      passed: true,
      qualityScore: 98,
      inspectionNotes: 'Parfait',
    },
  });
  assert.equal(passInspect.status, 200);
  assert.equal(passInspect.data.task.status, 'AVAILABLE');
  assert.equal(passInspect.data.task.qualityPassed, true);

  const roomsAfterPass = await req('/api/restaurant/hotel/rooms', { token: tokenA });
  const updatedDirtyRoom = (roomsAfterPass.data.rooms as Array<{ id: string; status: string; lastInspectedAt: string | null }>).find(
    (r) => r.id === roomDirty,
  );
  assert.equal(updatedDirtyRoom?.status, 'AVAILABLE');
  assert.ok(updatedDirtyRoom?.lastInspectedAt);

  // 4. Occupied room guard: check in guest on roomClean, then verify freeing/inspecting/maintenance is 409
  const stayRes = await req('/api/restaurant/hotel/stays', {
    method: 'POST',
    token: tokenA,
    body: {
      roomTypeId,
      roomId: roomClean,
      guestName: 'Jean Dupont',
      guestPhone: '+2250705555555',
      checkInDate: '2026-12-26',
      checkOutDate: '2026-12-28',
      checkInNow: true,
    },
  });
  assert.equal(stayRes.status, 201);
  assert.equal(stayRes.data.stay.status, 'CHECKED_IN');
  const stayId = stayRes.data.stay.id as string;

  for (const blockedStatus of ['AVAILABLE', 'INSPECTION', 'MAINTENANCE']) {
    const blocked = await req(`/api/restaurant/hotel/rooms/${roomClean}/housekeeping`, {
      method: 'PATCH',
      token: tokenA,
      body: { status: blockedStatus },
    });
    assert.equal(blocked.status, 409, `Expected 409 for occupied -> ${blockedStatus}`);
  }

  const occupiedInspect = await req(`/api/restaurant/hotel/housekeeping/tasks/${task2Id}/inspect`, {
    method: 'POST',
    token: tokenA,
    body: { passed: true, qualityScore: 100 },
  });
  assert.equal(occupiedInspect.status, 409);

  // 5. Maintenance blocking + SLA + attachments + costs + second blocking ticket prevents release
  const ticket1Res = await req('/api/restaurant/hotel/maintenance', {
    method: 'POST',
    token: tokenA,
    body: {
      roomId: roomMaint,
      title: 'Climatisation hors service',
      description: 'Compresseur ne démarre pas',
      category: 'AC',
      priority: 'URGENT',
      assignedEmployeeId: techId,
      slaDueAt: '2026-12-27T18:00:00Z',
      laborCostXof: 12000,
      blockRoom: true,
      attachments: [
        {
          name: 'panne-clim.png',
          url: 'data:image/png;base64,iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mP8z8BQDwAEhQGAhKmMIQAAAABJRU5ErkJggg==',
          mimeType: 'image/png',
        },
      ],
    },
  });
  assert.equal(ticket1Res.status, 201);
  const ticket1Id = ticket1Res.data.ticket.id as string;

  // Room in maintenance must be excluded from availability
  const availDuringMaint = await req(
    '/api/restaurant/hotel/availability?checkIn=2026-12-26&checkOut=2026-12-28',
    { token: tokenA },
  );
  const maintAvailIds = (availDuringMaint.data.rooms || []).map((r: { id: string }) => r.id);
  assert.equal(maintAvailIds.includes(roomMaint), false);

  // Check-in into maintenance room must fail with 409
  const checkInMaint = await req('/api/restaurant/hotel/stays', {
    method: 'POST',
    token: tokenA,
    body: {
      roomTypeId,
      roomId: roomMaint,
      guestName: 'Client Refusé',
      guestPhone: '+2250706666666',
      checkInDate: '2026-12-26',
      checkOutDate: '2026-12-28',
      checkInNow: true,
    },
  });
  assert.equal(checkInMaint.status, 409);

  // Second blocking ticket on same room
  const ticket2Res = await req('/api/restaurant/hotel/maintenance', {
    method: 'POST',
    token: tokenA,
    body: {
      roomId: roomMaint,
      title: 'Fuite lavabo',
      category: 'PLUMBING',
      priority: 'HIGH',
      blockRoom: true,
    },
  });
  assert.equal(ticket2Res.status, 201);
  const ticket2Id = ticket2Res.data.ticket.id as string;

  // Update ticket 1 with labor + spare parts
  const updateTicket1 = await req(`/api/restaurant/hotel/maintenance/${ticket1Id}`, {
    method: 'PATCH',
    token: tokenA,
    body: {
      status: 'IN_PROGRESS',
      laborCostXof: 15000,
      partsUsed: [
        { name: 'Condensateur 35uF', quantity: 2, unitCostXof: 4500 },
      ],
    },
  });
  assert.equal(updateTicket1.status, 200);
  assert.equal(updateTicket1.data.ticket.partsCostXof, 9000);
  assert.equal(updateTicket1.data.ticket.totalCostXof, 24000);

  // Trying to validate return-to-service while ticket 2 still blocks must return 409
  const earlyValidate = await req(`/api/restaurant/hotel/maintenance/${ticket1Id}/validate-return`, {
    method: 'POST',
    token: tokenA,
    body: {
      releaseRoomStatus: 'AVAILABLE',
      resolutionNotes: 'Clim réparée',
    },
  });
  assert.equal(earlyValidate.status, 409);

  // Close ticket 2 first (leaving room in DIRTY), then validate ticket 1 to release room
  const closeTicket2 = await req(`/api/restaurant/hotel/maintenance/${ticket2Id}`, {
    method: 'PATCH',
    token: tokenA,
    body: { status: 'RESOLVED' },
  });
  assert.equal(closeTicket2.status, 200);

  const finalValidate = await req(`/api/restaurant/hotel/maintenance/${ticket1Id}/validate-return`, {
    method: 'POST',
    token: tokenA,
    body: {
      releaseRoomStatus: 'INSPECTION',
      resolutionNotes: 'Climatisation testée 20 min',
    },
  });
  assert.equal(finalValidate.status, 200);
  assert.equal(finalValidate.data.ticket.status, 'RESOLVED');
  assert.equal(finalValidate.data.ticket.returnToServiceStatus, 'INSPECTION');
  assert.ok(finalValidate.data.ticket.validatedAt);

  // 6. Histories: housekeeping logs & room maintenance history
  const hkLogs = await req(`/api/restaurant/hotel/housekeeping/logs?roomId=${roomDirty}`, {
    token: tokenA,
  });
  assert.equal(hkLogs.status, 200);
  assert.ok(hkLogs.data.logs.length >= 3);

  const roomHist = await req(`/api/restaurant/hotel/maintenance/rooms/${roomMaint}/history`, {
    token: tokenA,
  });
  assert.equal(roomHist.status, 200);
  assert.equal(roomHist.data.tickets.length, 2);

  // 7. Anomaly auto-creates maintenance ticket
  const anomRes = await req(`/api/restaurant/hotel/housekeeping/tasks/${task1Id}/anomaly`, {
    method: 'POST',
    token: tokenA,
    body: {
      anomalyNotes: 'Ampoule chevet grillée',
      createMaintenanceTicket: true,
      maintenanceCategory: 'ELECTRICAL',
      maintenancePriority: 'LOW',
      blockRoom: false,
    },
  });
  assert.equal(anomRes.status, 201);
  assert.ok(anomRes.data.ticketId);

  // 8. Complex operations catalog + order + bill to folio + anti-double-billing 409
  const catRes = await req('/api/restaurant/hotel/complex-services/catalog', {
    method: 'POST',
    token: tokenA,
    body: {
      category: 'SPA',
      name: 'Massage balinais 60 min',
      unitPriceXof: 25000,
      unitLabel: 'séance',
    },
  });
  assert.equal(catRes.status, 201);
  const catalogItemId = catRes.data.item.id as string;

  const stayBefore = await req(`/api/restaurant/hotel/stays/${stayId}`, { token: tokenA });
  const totalBefore = stayBefore.data.stay.totalChargesXof as number;

  const orderRes = await req('/api/restaurant/hotel/complex-services/orders', {
    method: 'POST',
    token: tokenA,
    body: {
      catalogItemId,
      category: 'SPA',
      stayId,
      roomId: roomClean,
      guestName: 'Jean Dupont',
      title: 'Massage balinais 60 min',
      quantity: 2,
      unitPriceXof: 25000,
      billToFolioNow: false,
    },
  });
  assert.equal(orderRes.status, 201);
  const orderId = orderRes.data.order.id as string;
  assert.equal(orderRes.data.order.totalXof, 50000);
  assert.equal(orderRes.data.order.billedToFolio, false);

  const billRes = await req(`/api/restaurant/hotel/complex-services/orders/${orderId}/bill-folio`, {
    method: 'POST',
    token: tokenA,
    body: { stayId },
  });
  assert.equal(billRes.status, 200);
  assert.equal(billRes.data.order.billedToFolio, true);
  assert.ok(billRes.data.order.folioItemId);

  // Double-billing must fail with 409
  const doubleBill = await req(`/api/restaurant/hotel/complex-services/orders/${orderId}/bill-folio`, {
    method: 'POST',
    token: tokenA,
    body: { stayId },
  });
  assert.equal(doubleBill.status, 409);

  const stayAfter = await req(`/api/restaurant/hotel/stays/${stayId}`, { token: tokenA });
  assert.equal(stayAfter.data.stay.totalChargesXof, totalBefore + 50000);

  // 9. Agent role scoping: Awa sees only task1 (not task2), gets 403 editing task2, 403 managing catalog
  const loginAgent = await req('/api/auth/login', {
    method: 'POST',
    body: { username: 'awa.hk', password: 'Password2026!' },
  });
  assert.equal(loginAgent.status, 200);
  const agentToken = loginAgent.data.token as string;

  const agentTasks = await req('/api/restaurant/hotel/housekeeping/tasks', { token: agentToken });
  assert.equal(agentTasks.status, 200);
  const agentTaskIds = (agentTasks.data.tasks as Array<{ id: string }>).map((t) => t.id);
  assert.equal(agentTaskIds.includes(task1Id), true);
  assert.equal(agentTaskIds.includes(task2Id), false);

  const crossAgentEdit = await req(`/api/restaurant/hotel/housekeeping/tasks/${task2Id}`, {
    method: 'PATCH',
    token: agentToken,
    body: { status: 'CLEANING' },
  });
  assert.equal(crossAgentEdit.status, 403);

  const agentCatalogCreate = await req('/api/restaurant/hotel/complex-services/catalog', {
    method: 'POST',
    token: agentToken,
    body: { category: 'POOL', name: 'Transat VIP', unitPriceXof: 5000 },
  });
  assert.equal(agentCatalogCreate.status, 403);

  // 10. Notifications, Lost & Found, and Cross-Tenant Isolation
  const notifsRes = await req('/api/restaurant/hotel/operations/notifications', { token: tokenA });
  assert.equal(notifsRes.status, 200);
  assert.ok(notifsRes.data.notifications.length >= 2);
  const firstNotifId = notifsRes.data.notifications[0].id as string;

  const markOne = await req(`/api/restaurant/hotel/operations/notifications/${firstNotifId}/read`, {
    method: 'POST',
    token: tokenA,
  });
  assert.equal(markOne.status, 200);

  const markAll = await req('/api/restaurant/hotel/operations/notifications/read-all', {
    method: 'POST',
    token: tokenA,
  });
  assert.equal(markAll.status, 200);

  // Lost & Found create + claim
  const lfRes = await req('/api/restaurant/hotel/housekeeping/lost-and-found', {
    method: 'POST',
    token: tokenA,
    body: {
      roomId: roomDirty,
      category: 'ELECTRONICS',
      itemName: 'Chargeur USB-C Apple',
      storageLocation: 'Coffre réception',
    },
  });
  assert.equal(lfRes.status, 201);
  const lfId = lfRes.data.item.id as string;

  const claimRes = await req(`/api/restaurant/hotel/housekeeping/lost-and-found/${lfId}`, {
    method: 'PATCH',
    token: tokenA,
    body: {
      status: 'CLAIMED',
      guestName: 'Jean Dupont',
      claimedNotes: 'Remis contre signature',
    },
  });
  assert.equal(claimRes.status, 200);
  assert.equal(claimRes.data.item.status, 'CLAIMED');

  // Operations summary endpoint (1 unread notification generated by the lost item report above)
  const summaryRes = await req('/api/restaurant/hotel/operations/summary', { token: tokenA });
  assert.equal(summaryRes.status, 200);
  assert.equal(summaryRes.data.summary.complexServicesRevenueXof, 50000);
  assert.equal(summaryRes.data.summary.unreadNotificationsCount, 1);

  // Cross-tenant isolation: Hotel B cannot access Hotel A resources
  const crossTask = await req(`/api/restaurant/hotel/housekeeping/tasks/${task1Id}`, {
    method: 'PATCH',
    token: tokenB,
    body: { status: 'CLEANING' },
  });
  assert.equal(crossTask.status, 404);

  const crossBill = await req(`/api/restaurant/hotel/complex-services/orders/${orderId}/bill-folio`, {
    method: 'POST',
    token: tokenB,
    body: { stayId },
  });
  assert.equal(crossBill.status, 404);

  const crossTasksList = await req('/api/restaurant/hotel/housekeeping/tasks', { token: tokenB });
  assert.equal(crossTasksList.status, 200);
  assert.equal(crossTasksList.data.tasks.length, 0);
});
