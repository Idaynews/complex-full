import test from 'node:test';
import assert from 'node:assert/strict';
import http from 'node:http';
import { closeDatabase, getKnex, initTestDatabase } from '../server/db.ts';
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

test('CRM Hôtelier Pro : création, recherche, modification, historique, blacklist, dérogation, entreprise, crédit, isolation et confidentialité', async () => {
  // Setup Hotel A & Hotel B (cross-tenant isolation)
  const regA = await req('/api/auth/register-restaurant', {
    method: 'POST',
    body: {
      restaurantName: 'Hôtel CRM A',
      city: 'Abidjan',
      ownerName: 'Directrice CRM A',
      email: 'crm-a@test.ci',
      phone: '+2250705555551',
      password: 'Password2026!',
      planCode: 'PREMIUM',
    },
  });
  assert.equal(regA.status, 201);
  const tokenA = regA.data.token as string;
  const restaurantAId = (regA.data.restaurant?.id ?? regA.data.user?.restaurantId) as string;

  const regB = await req('/api/auth/register-restaurant', {
    method: 'POST',
    body: {
      restaurantName: 'Hôtel CRM B',
      city: 'San-Pédro',
      ownerName: 'Directeur CRM B',
      email: 'crm-b@test.ci',
      phone: '+2250705555552',
      password: 'Password2026!',
      planCode: 'PREMIUM',
    },
  });
  assert.equal(regB.status, 201);
  const tokenB = regB.data.token as string;

  // Create receptionist (CASHIER: hotel:read + hotel:write, NO hotel:manage)
  const staffRes = await req('/api/restaurant/hotel/staff', {
    method: 'POST',
    token: tokenA,
    body: {
      fullName: 'Aïcha Réception',
      department: 'RECEPTION',
      jobTitle: 'Réceptionniste',
      createAccess: true,
      accessUsername: 'aicha.crm',
      accessPassword: 'Password2026!',
      accessRole: 'CASHIER',
      accessPermissions: ['hotel:read', 'hotel:write'],
    },
  });
  assert.equal(staffRes.status, 201);

  const loginCashier = await req('/api/auth/login', {
    method: 'POST',
    body: { username: 'aicha.crm', password: 'Password2026!' },
  });
  assert.equal(loginCashier.status, 200);
  const cashierToken = loginCashier.data.token as string;

  // Setup room types & rooms in Hotel A and Hotel B
  const rtA = await req('/api/restaurant/hotel/room-types', {
    method: 'POST',
    token: tokenA,
    body: {
      name: 'Chambre Deluxe',
      code: 'DLX',
      baseRateXof: 80000,
      capacityAdults: 2,
      capacityChildren: 1,
    },
  });
  assert.equal(rtA.status, 201);
  const roomTypeA = rtA.data.roomType.id as string;

  const r1 = await req('/api/restaurant/hotel/rooms', {
    method: 'POST',
    token: tokenA,
    body: { roomTypeId: roomTypeA, number: '101', floor: '1', status: 'AVAILABLE' },
  });
  const r2 = await req('/api/restaurant/hotel/rooms', {
    method: 'POST',
    token: tokenA,
    body: { roomTypeId: roomTypeA, number: '102', floor: '1', status: 'AVAILABLE' },
  });
  const r3 = await req('/api/restaurant/hotel/rooms', {
    method: 'POST',
    token: tokenA,
    body: { roomTypeId: roomTypeA, number: '103', floor: '1', status: 'AVAILABLE' },
  });
  assert.equal(r1.status, 201);
  assert.equal(r2.status, 201);
  assert.equal(r3.status, 201);
  const roomA1 = r1.data.room.id as string;
  const roomA2 = r2.data.room.id as string;
  const roomA3 = r3.data.room.id as string;

  const rtB = await req('/api/restaurant/hotel/room-types', {
    method: 'POST',
    token: tokenB,
    body: {
      name: 'Standard B',
      code: 'STB',
      baseRateXof: 50000,
      capacityAdults: 2,
      capacityChildren: 0,
    },
  });
  assert.equal(rtB.status, 201);
  const rB = await req('/api/restaurant/hotel/rooms', {
    method: 'POST',
    token: tokenB,
    body: { roomTypeId: rtB.data.roomType.id, number: 'B01', floor: '1', status: 'AVAILABLE' },
  });
  assert.equal(rB.status, 201);
  const roomB1 = rB.data.room.id as string;

  // 1. Création client (pièce protégée & masquée, consentements, préférences structurées)
  const rawIdNumber = 'CI-9988776655';
  const rawEmail = 'amara.diallo@vip-test.ci';
  const rawPhone = '+2250701122334';
  const createGuestRes = await req('/api/restaurant/hotel/guests', {
    method: 'POST',
    token: tokenA,
    body: {
      fullName: 'Amara Diallo',
      phone: rawPhone,
      email: rawEmail,
      idType: 'PASSPORT',
      idNumber: rawIdNumber,
      nationality: 'Ivoirienne',
      vipStatus: true,
      vipTier: 'GOLD',
      vipNotes: 'Corbeille de fruits à l’arrivée',
      preferences: 'Étage élevé, loin de l’ascenseur',
      preferencesStructured: {
        roomFloor: '5',
        bedType: 'King',
        smoking: 'NON_SMOKING',
        quietRoom: true,
        allergies: 'Arachides',
      },
      tags: ['business', 'fidele'],
      consentMarketing: true,
      consentDataProcessing: true,
      retentionUntil: '2026-01-01',
    },
  });
  assert.equal(createGuestRes.status, 201);
  const guestVipId = createGuestRes.data.guest.id as string;
  assert.equal(createGuestRes.data.guest.vipTier, 'GOLD');
  assert.equal(createGuestRes.data.guest.hasProtectedId, true);
  assert.match(createGuestRes.data.guest.idNumberMasked, /•/);
  assert.equal(createGuestRes.data.guest.idNumber.includes(rawIdNumber), false);

  // Vérifier en base que la colonne id_number en clair est vide
  const rawDbGuest = await getKnex()('hotel_guests').where({ id: guestVipId }).first();
  assert.equal(rawDbGuest.id_number, '');
  assert.ok(rawDbGuest.id_number_encrypted);

  // Second client sans consentement marketing (pour test campagne)
  const createGuestNoConsent = await req('/api/restaurant/hotel/guests', {
    method: 'POST',
    token: tokenA,
    body: {
      fullName: 'Kouassi Brou',
      phone: '+2250709988776',
      email: 'kouassi.noconsent@test.ci',
      consentMarketing: false,
      consentDataProcessing: true,
    },
  });
  assert.equal(createGuestNoConsent.status, 201);
  const guestNoConsentId = createGuestNoConsent.data.guest.id as string;

  // 2. Recherche & filtrage client
  const searchRes = await req('/api/restaurant/hotel/guests?search=Diallo', { token: tokenA });
  assert.equal(searchRes.status, 200);
  assert.equal(searchRes.data.guests.length, 1);
  assert.equal(searchRes.data.guests[0].id, guestVipId);

  const vipFilterRes = await req('/api/restaurant/hotel/guests?segment=VIP', { token: tokenA });
  assert.equal(vipFilterRes.status, 200);
  assert.equal(vipFilterRes.data.guests.length, 1);
  assert.equal(vipFilterRes.data.guests[0].id, guestVipId);

  // 3. Modification client : renvoyer la valeur masquée ne doit PAS écraser la pièce protégée
  const updateRes = await req(`/api/restaurant/hotel/guests/${guestVipId}`, {
    method: 'PATCH',
    token: tokenA,
    body: {
      idNumber: createGuestRes.data.guest.idNumberMasked,
      notes: 'Note mise à jour',
    },
  });
  assert.equal(updateRes.status, 200);
  assert.equal(updateRes.data.guest.notes, 'Note mise à jour');

  const revealRes = await req(`/api/restaurant/hotel/guests/${guestVipId}/sensitive/reveal`, {
    method: 'POST',
    token: tokenA,
    body: { reason: 'Vérification police à l’arrivée' },
  });
  assert.equal(revealRes.status, 200);
  assert.equal(revealRes.data.idNumber, rawIdNumber);

  // 4. Historique complet : séjour + extra + paiement + check-out → points fidélité + auto-notif
  const stay1Res = await req('/api/restaurant/hotel/stays', {
    method: 'POST',
    token: tokenA,
    body: {
      roomId: roomA1,
      guestId: guestVipId,
      checkInDate: '2026-12-26',
      checkOutDate: '2026-12-28',
      adults: 1,
      children: 0,
      checkInNow: true,
    },
  });
  assert.equal(stay1Res.status, 201);
  const stay1Id = stay1Res.data.stay.id as string;
  assert.equal(stay1Res.data.stay.guestName, 'Amara Diallo');

  const extraRes = await req(`/api/restaurant/hotel/stays/${stay1Id}/folio-items`, {
    method: 'POST',
    token: tokenA,
    body: {
      category: 'LAUNDRY',
      description: 'Pressing costume',
      quantity: 1,
      unitPriceXof: 10000,
    },
  });
  assert.equal(extraRes.status, 201);
  const totalDue = extraRes.data.stay.balanceDueXof as number;

  const payRes = await req(`/api/restaurant/hotel/stays/${stay1Id}/payments`, {
    method: 'POST',
    token: tokenA,
    body: { amountXof: totalDue, method: 'WAVE', reference: 'WV-CRM-1' },
  });
  assert.equal(payRes.status, 201);

  const checkoutRes = await req(`/api/restaurant/hotel/stays/${stay1Id}/check-out`, {
    method: 'POST',
    token: tokenA,
    body: { paymentAmountXof: 0 },
  });
  assert.equal(checkoutRes.status, 200);

  const profileRes = await req(`/api/restaurant/hotel/guests/${guestVipId}/profile`, {
    token: tokenA,
  });
  assert.equal(profileRes.status, 200);
  assert.equal(profileRes.data.profile.stays.length, 1);
  assert.equal(profileRes.data.profile.payments.length, 1);
  assert.ok(profileRes.data.profile.loyaltyTransactions.length >= 1);
  assert.ok(profileRes.data.profile.guest.loyaltyPoints > 0);
  assert.ok(profileRes.data.profile.expensesByCategory.length >= 2);
  // L'identifiant doit rester masqué dans le profil 360°
  assert.equal(profileRes.data.profile.guest.idNumber.includes(rawIdNumber), false);

  // 5. Blacklist : blocage pour CASHIER (403 même avec flag override) et MANAGER sans dérogation (409)
  const blacklistByCashier = await req(`/api/restaurant/hotel/guests/${guestNoConsentId}`, {
    method: 'PATCH',
    token: cashierToken,
    body: { blacklisted: true, blacklistReason: 'Tentative non autorisée' },
  });
  assert.equal(blacklistByCashier.status, 403);

  const blacklistByManager = await req(`/api/restaurant/hotel/guests/${guestNoConsentId}`, {
    method: 'PATCH',
    token: tokenA,
    body: { blacklisted: true, blacklistReason: 'Impayé précédent constaté' },
  });
  assert.equal(blacklistByManager.status, 200);
  assert.equal(blacklistByManager.data.guest.blacklisted, true);

  const blockedCashierOverride = await req('/api/restaurant/hotel/stays', {
    method: 'POST',
    token: cashierToken,
    body: {
      roomId: roomA2,
      guestId: guestNoConsentId,
      checkInDate: '2026-12-27',
      checkOutDate: '2026-12-28',
      allowBlacklistedOverride: true,
      blacklistOverrideReason: 'Demande réceptionniste',
    },
  });
  assert.equal(blockedCashierOverride.status, 403);

  const blockedManagerNoOverride = await req('/api/restaurant/hotel/stays', {
    method: 'POST',
    token: tokenA,
    body: {
      roomId: roomA2,
      guestId: guestNoConsentId,
      checkInDate: '2026-12-27',
      checkOutDate: '2026-12-28',
    },
  });
  assert.equal(blockedManagerNoOverride.status, 409);

  // 6. Dérogation manager autorisée + journalisation
  const overrideStayRes = await req('/api/restaurant/hotel/stays', {
    method: 'POST',
    token: tokenA,
    body: {
      roomId: roomA2,
      guestId: guestNoConsentId,
      checkInDate: '2026-12-27',
      checkOutDate: '2026-12-28',
      allowBlacklistedOverride: true,
      blacklistOverrideReason: 'Solde régularisé par virement certifié',
    },
  });
  assert.equal(overrideStayRes.status, 201);
  assert.ok(overrideStayRes.data.stay.blacklistOverrideAt);
  assert.equal(
    overrideStayRes.data.stay.blacklistOverrideReason,
    'Solde régularisé par virement certifié',
  );

  // 7. Client entreprise, contrat et tarifs négociés
  const companyRes = await req('/api/restaurant/hotel/companies', {
    method: 'POST',
    token: tokenA,
    body: {
      name: 'Lagune Corp SA',
      contactName: 'Mme Koné',
      email: 'finance@lagunecorp.ci',
      phone: '+2250702223344',
      discountPercent: 10,
      creditLimitXof: 100000,
      creditBlockEnabled: true,
      paymentTermsDays: 30,
      contractStatus: 'ACTIVE',
    },
  });
  assert.equal(companyRes.status, 201);
  const companyId = companyRes.data.company.id as string;

  const contractRes = await req(`/api/restaurant/hotel/companies/${companyId}/contracts`, {
    method: 'POST',
    token: tokenA,
    body: {
      reference: 'CTR-LAG-2026',
      title: 'Contrat annuel hébergement',
      startDate: '2026-01-01',
      endDate: '2027-12-31',
      discountPercent: 10,
      creditLimitXof: 100000,
      paymentTermsDays: 30,
      status: 'ACTIVE',
      negotiatedRates: [{ roomTypeId: roomTypeA, negotiatedRateXof: 55000, minNights: 1 }],
    },
  });
  assert.equal(contractRes.status, 201);

  const quoteRes = await req(
    `/api/restaurant/hotel/price-quote?roomTypeId=${encodeURIComponent(roomTypeA)}&checkInDate=2026-12-29&checkOutDate=2026-12-31&companyId=${encodeURIComponent(companyId)}`,
    { token: tokenA },
  );
  assert.equal(quoteRes.status, 200);
  // 2 nuits * 80 000 base = 160 000, ramené à 2 * 55 000 = 110 000 grâce au tarif négocié (-50 000)
  assert.equal(quoteRes.data.quote.baseSubtotalXof, 160000);
  assert.equal(quoteRes.data.quote.discountXof, 50000);
  assert.equal(quoteRes.data.quote.totalXof, 110000);

  // 8. Dépassement du plafond de crédit (110 000 + taxes > 100 000) : 409 sans dérogation, 201 avec dérogation
  const creditBlockedRes = await req('/api/restaurant/hotel/stays', {
    method: 'POST',
    token: tokenA,
    body: {
      roomId: roomA3,
      guestId: guestVipId,
      companyId,
      checkInDate: '2026-12-29',
      checkOutDate: '2026-12-31',
    },
  });
  assert.equal(creditBlockedRes.status, 409);

  const creditOverrideRes = await req('/api/restaurant/hotel/stays', {
    method: 'POST',
    token: tokenA,
    body: {
      roomId: roomA3,
      guestId: guestVipId,
      companyId,
      checkInDate: '2026-12-29',
      checkOutDate: '2026-12-31',
      allowCreditLimitOverride: true,
      creditLimitOverrideReason: 'Bon de commande signé reçu par direction',
    },
  });
  assert.equal(creditOverrideRes.status, 201);

  const compDetailRes = await req(`/api/restaurant/hotel/companies/${companyId}/detail`, {
    token: tokenA,
  });
  assert.equal(compDetailRes.status, 200);
  assert.equal(compDetailRes.data.detail.contracts.length, 1);
  assert.equal(compDetailRes.data.detail.stays.length, 1);

  // 9. Isolation multi-établissements (B ne doit accéder à aucune donnée de A)
  assert.equal(
    (await req(`/api/restaurant/hotel/guests/${guestVipId}/profile`, { token: tokenB })).status,
    404,
  );
  assert.equal(
    (await req(`/api/restaurant/hotel/guests/${guestVipId}`, {
      method: 'PATCH',
      token: tokenB,
      body: { notes: 'Intrusion' },
    })).status,
    404,
  );
  assert.equal(
    (await req(`/api/restaurant/hotel/companies/${companyId}/detail`, { token: tokenB })).status,
    404,
  );
  assert.equal(
    (await req('/api/restaurant/hotel/stays', {
      method: 'POST',
      token: tokenB,
      body: {
        roomId: roomB1,
        guestId: guestVipId,
        checkInDate: '2026-12-29',
        checkOutDate: '2026-12-30',
      },
    })).status,
    404,
  );
  assert.equal(
    (await req('/api/restaurant/hotel/stays', {
      method: 'POST',
      token: tokenB,
      body: {
        roomId: roomB1,
        guestName: 'Test Entreprise Autre Hôtel',
        companyId,
        checkInDate: '2026-12-29',
        checkOutDate: '2026-12-30',
      },
    })).status,
    404,
  );

  // 10. Permissions, documents protégés, campagnes respectant consentement, logs PII-free & anonymisation
  const docRes = await req(`/api/restaurant/hotel/guests/${guestVipId}/documents`, {
    method: 'POST',
    token: tokenA,
    body: {
      docType: 'PASSPORT',
      docNumber: rawIdNumber,
      fileName: 'passeport-test.png',
      mimeType: 'image/png',
      fileDataUrl: 'data:image/png;base64,iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAQAAAC1HAwCAAAAC0lEQVR42mNk+A8AAQUBAScY42YAAAAASUVORK5CYII=',
      notes: 'Copie scannée',
    },
  });
  assert.equal(docRes.status, 201);
  const docId = docRes.data.document.id as string;

  // CASHIER bloqué sur tous les accès sensibles
  assert.equal(
    (await req(`/api/restaurant/hotel/guests/${guestVipId}/sensitive/reveal`, {
      method: 'POST',
      token: cashierToken,
      body: { reason: 'Test' },
    })).status,
    403,
  );
  assert.equal(
    (await req(`/api/restaurant/hotel/guests/${guestVipId}/documents/${docId}/access`, {
      method: 'POST',
      token: cashierToken,
      body: { mode: 'VIEW', reason: 'Tentative non autorisée' },
    })).status,
    403,
  );
  assert.equal(
    (await req('/api/restaurant/hotel/crm/access-logs', { token: cashierToken })).status,
    403,
  );

  // MANAGER peut consulter le document
  const docAccessRes = await req(
    `/api/restaurant/hotel/guests/${guestVipId}/documents/${docId}/access`,
    { method: 'POST', token: tokenA, body: { mode: 'VIEW', reason: 'Contrôle conformité' } },
  );
  assert.equal(docAccessRes.status, 200);
  assert.ok(docAccessRes.data.fileDataUrl);

  // Campagne : ne doit cibler que les clients consentis (1 envoyé, skip no consent)
  const campaignRes = await req('/api/restaurant/hotel/crm/campaigns', {
    method: 'POST',
    token: tokenA,
    body: {
      name: 'Offre Hiver VIP',
      channel: 'EMAIL',
      targetSegment: 'CONSENTED_ONLY',
      subject: 'Offre privilège',
      body: 'Bonjour {{guestName}}, profitez de -15% ce mois-ci.',
    },
  });
  assert.equal(campaignRes.status, 201);
  const campaignId = campaignRes.data.campaign.id as string;

  assert.equal(
    (await req(`/api/restaurant/hotel/crm/campaigns/${campaignId}/send`, {
      method: 'POST',
      token: cashierToken,
    })).status,
    403,
  );

  const sendCampRes = await req(`/api/restaurant/hotel/crm/campaigns/${campaignId}/send`, {
    method: 'POST',
    token: tokenA,
  });
  assert.equal(sendCampRes.status, 200);
  assert.equal(sendCampRes.data.campaign.recipientsCount, 1);

  // Vérifier que les journaux d'audit ne contiennent aucune donnée personnelle brute
  const logsRes = await req('/api/restaurant/hotel/crm/access-logs', { token: tokenA });
  assert.equal(logsRes.status, 200);
  const accessTypes = (logsRes.data.logs as Array<{ accessType: string }>).map((l) => l.accessType);
  assert.ok(accessTypes.includes('VIEW_ID_NUMBER'));
  assert.ok(accessTypes.includes('VIEW_DOCUMENT'));
  assert.ok(accessTypes.includes('OVERRIDE_BLACKLIST'));
  assert.ok(accessTypes.includes('OVERRIDE_CREDIT_LIMIT'));

  const auditRows = await getKnex()('audit_logs').where({ restaurant_id: restaurantAId });
  const serializedAudit = JSON.stringify(auditRows);
  assert.equal(serializedAudit.includes(rawIdNumber), false);
  assert.equal(serializedAudit.includes(rawEmail), false);
  assert.equal(serializedAudit.includes(rawPhone), false);

  // Candidat à la purge (retentionUntil = 2026-01-01) + anonymisation
  const retRes = await req('/api/restaurant/hotel/crm/retention/candidates', { token: tokenA });
  assert.equal(retRes.status, 200);
  assert.ok(retRes.data.candidates.some((g: { id: string }) => g.id === guestVipId));

  assert.equal(
    (await req(`/api/restaurant/hotel/guests/${guestVipId}/anonymize`, {
      method: 'POST',
      token: cashierToken,
      body: { reason: 'Demande non autorisée' },
    })).status,
    403,
  );

  const anonRes = await req(`/api/restaurant/hotel/guests/${guestVipId}/anonymize`, {
    method: 'POST',
    token: tokenA,
    body: { reason: 'Échéance de conservation atteinte' },
  });
  assert.equal(anonRes.status, 200);
  assert.ok(anonRes.data.guest.anonymizedAt);
  assert.equal(anonRes.data.guest.email, '');
  assert.equal(anonRes.data.guest.phone, '');
  assert.equal(anonRes.data.guest.hasProtectedId, false);

  // Documents supprimés après anonymisation, mais les montants du séjour sont préservés
  const docsAfter = await getKnex()('hotel_guest_documents').where({ guest_id: guestVipId });
  assert.equal(docsAfter.length, 0);
  const stayAfterAnon = await getKnex()('hotel_stays').where({ id: stay1Id }).first();
  assert.ok(stayAfterAnon.total_charges_xof > 0);
  assert.equal(stayAfterAnon.guest_email, '');
});
