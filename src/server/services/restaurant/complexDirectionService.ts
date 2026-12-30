import { generateId, withTransaction } from '../../db.ts';
import { type AuthContext, recordAudit } from '../../auth.ts';
import { broadcastRestaurantEvent } from '../../ws.ts';
import { restaurantRepository } from '../../repositories/restaurantRepository.ts';
import { AppError } from '../errors.ts';
import { assertTenantId } from './shared.ts';
import { getHotelFinanceSummary } from './hotelFinanceService.ts';
import {
  getAccountingWorkspace,
  postIntercompanyMirrorEntriesTx,
} from './accountingService.ts';
import {
  INTERCOMPANY_CATEGORY_LABELS,
  INTER_ENTITY_DIRECTION_LABELS,
  INTER_ENTITY_REQUEST_CATEGORY_LABELS,
  type BreakfastForecastDay,
  type ComplexDirectionOverview,
  type ComplexLivePulse,
  type EntityAccountingSnapshot,
  type IntercompanyCategory,
  type IntercompanyPaymentMethod,
  type IntercompanySettlement,
  type InterEntityDirection,
  type InterEntityRequest,
  type InterEntityRequestCategory,
  type InterEntityRequestPriority,
  type InterEntityRequestStatus,
  type InterEntityTransferItem,
} from '../../../shared/complex.ts';

function defaultRange(): { from: string; to: string } {
  const now = new Date();
  const to = now.toISOString().slice(0, 10);
  const start = new Date(now.getTime() - 29 * 86_400_000).toISOString().slice(0, 10);
  return { from: start, to };
}

function addDaysIso(isoDate: string, days: number): string {
  const d = new Date(`${isoDate}T12:00:00.000Z`);
  d.setUTCDate(d.getUTCDate() + days);
  return d.toISOString().slice(0, 10);
}

function mapSettlementRow(row: Record<string, unknown>): IntercompanySettlement {
  let linkedOrderIds: string[] = [];
  if (typeof row.linked_order_ids_json === 'string' && row.linked_order_ids_json.trim()) {
    try {
      const parsed = JSON.parse(row.linked_order_ids_json);
      if (Array.isArray(parsed)) {
        linkedOrderIds = parsed.filter((x): x is string => typeof x === 'string' && x.length > 0);
      }
    } catch {
      linkedOrderIds = [];
    }
  }
  return {
    id: String(row.id),
    restaurantId: String(row.restaurant_id),
    reference: String(row.reference),
    direction:
      row.direction === 'RESTAURANT_TO_HOTEL'
        ? 'RESTAURANT_TO_HOTEL'
        : 'HOTEL_TO_RESTAURANT',
    category: String(row.category) as IntercompanyCategory,
    amountXof: Math.round(Number(row.amount_xof || 0)),
    paymentMethod: String(row.payment_method || 'TRANSFER') as IntercompanyPaymentMethod,
    linkedOrderIds,
    notes: String(row.notes || ''),
    status: row.status === 'CANCELLED' ? 'CANCELLED' : 'POSTED',
    settledByName: String(row.settled_by_name || ''),
    settlementDate: String(row.settlement_date || '').slice(0, 10),
    hotelEntryId: row.hotel_entry_id ? String(row.hotel_entry_id) : null,
    restaurantEntryId: row.restaurant_entry_id ? String(row.restaurant_entry_id) : null,
    createdAt: String(row.created_at),
  };
}

function mapRequestRow(row: Record<string, unknown>): InterEntityRequest {
  return {
    id: String(row.id),
    restaurantId: String(row.restaurant_id),
    direction:
      row.direction === 'RESTAURANT_TO_HOTEL'
        ? 'RESTAURANT_TO_HOTEL'
        : 'HOTEL_TO_RESTAURANT',
    category: String(row.category || 'GENERAL') as InterEntityRequestCategory,
    priority:
      row.priority === 'URGENT' || row.priority === 'HIGH' ? row.priority : 'NORMAL',
    subject: String(row.subject || ''),
    message: String(row.message || ''),
    referenceCode: String(row.reference_code || ''),
    targetDate: row.target_date ? String(row.target_date).slice(0, 10) : null,
    headcount:
      row.headcount !== null && row.headcount !== undefined
        ? Math.max(0, Math.round(Number(row.headcount)))
        : null,
    status: String(row.status || 'OPEN') as InterEntityRequestStatus,
    createdByName: String(row.created_by_name || ''),
    acknowledgedByName: String(row.acknowledged_by_name || ''),
    acknowledgedAt: row.acknowledged_at ? String(row.acknowledged_at) : null,
    completedAt: row.completed_at ? String(row.completed_at) : null,
    createdAt: String(row.created_at),
    updatedAt: String(row.updated_at),
  };
}

function toAccountingSnapshot(
  ws: Awaited<ReturnType<typeof getAccountingWorkspace>>,
): EntityAccountingSnapshot {
  const row467 = ws.trialBalance.find((r) => r.code === '467');
  const clearing467NetXof = row467
    ? row467.creditTotalXof - row467.debitTotalXof
    : 0;
  const treasuryBalanceXof = ws.incomeStatement.treasuryBalances.reduce(
    (sum, t) => sum + t.balanceXof,
    0,
  );
  return {
    revenueHtXof: ws.incomeStatement.totalRevenueXof,
    expensesXof: ws.incomeStatement.totalExpenseXof,
    netResultXof: ws.incomeStatement.netResultXof,
    vatCollectedXof: ws.incomeStatement.vatCollectedXof,
    vatDeductibleXof: ws.incomeStatement.vatDeductibleXof,
    vatPayableXof: ws.incomeStatement.vatPayableXof,
    treasuryBalanceXof,
    clearing467NetXof,
    entriesCount: ws.entries.length,
  };
}

export async function getBreakfastForecast(
  rid: string,
): Promise<BreakfastForecastDay[]> {
  assertTenantId(rid);
  const today = new Date().toISOString().slice(0, 10);
  const tomorrow = addDaysIso(today, 1);

  const stays = (await withTransaction((trx) =>
    trx('hotel_stays')
      .where('restaurant_id', rid)
      .whereIn('status', ['CHECKED_IN', 'RESERVED'])
      .andWhere('check_in_date', '<=', tomorrow)
      .andWhere('check_out_date', '>=', today)
      .select(
        'check_in_date',
        'check_out_date',
        'adults',
        'children',
        'status',
      ),
  )) as Array<{
    check_in_date: string;
    check_out_date: string;
    adults: number;
    children: number;
    status: string;
  }>;

  const days: Array<{ date: string; label: string }> = [
    { date: today, label: 'Aujourd’hui' },
    { date: tomorrow, label: 'Demain' },
  ];

  return days.map(({ date, label }) => {
    let inHouseStays = 0;
    let adults = 0;
    let children = 0;
    let arrivalsCount = 0;
    let departuresCount = 0;

    for (const s of stays) {
      const checkIn = String(s.check_in_date).slice(0, 10);
      const checkOut = String(s.check_out_date).slice(0, 10);
      if (checkIn === date) arrivalsCount += 1;
      if (checkOut === date) departuresCount += 1;
      // Guests sleeping on date-1 night eat breakfast on date (or in-house overlapping date)
      const isPresent = checkIn <= date && checkOut > date;
      if (isPresent) {
        inHouseStays += 1;
        adults += Math.max(0, Number(s.adults || 0));
        children += Math.max(0, Number(s.children || 0));
      }
    }

    return {
      date,
      label,
      inHouseStays,
      adults,
      children,
      totalGuests: adults + children,
      arrivalsCount,
      departuresCount,
    };
  });
}

export async function listInterEntityRequests(
  rid: string,
  filters?: { status?: string; direction?: string },
): Promise<InterEntityRequest[]> {
  assertTenantId(rid);
  return withTransaction(async (trx) => {
    const qb = trx('inter_entity_requests').where('restaurant_id', rid);
    if (filters?.status) qb.andWhere('status', filters.status);
    if (filters?.direction) qb.andWhere('direction', filters.direction);
    const rows = (await qb
      .orderByRaw(
        "CASE status WHEN 'OPEN' THEN 0 WHEN 'ACKNOWLEDGED' THEN 1 WHEN 'DONE' THEN 2 ELSE 3 END ASC",
      )
      .orderByRaw(
        "CASE priority WHEN 'URGENT' THEN 0 WHEN 'HIGH' THEN 1 ELSE 2 END ASC",
      )
      .orderBy('created_at', 'desc')
      .limit(150)) as Array<Record<string, unknown>>;
    return rows.map(mapRequestRow);
  });
}

export async function createInterEntityRequest(
  rid: string,
  auth: AuthContext,
  input: {
    direction: InterEntityDirection;
    category: InterEntityRequestCategory;
    priority?: InterEntityRequestPriority;
    subject: string;
    message?: string;
    referenceCode?: string;
    targetDate?: string | null;
    headcount?: number | null;
  },
): Promise<InterEntityRequest> {
  assertTenantId(rid);
  const id = generateId('ier');
  const now = new Date().toISOString();
  const dirLabel = INTER_ENTITY_DIRECTION_LABELS[input.direction];
  const catLabel = INTER_ENTITY_REQUEST_CATEGORY_LABELS[input.category];
  const cleanSubject = input.subject.trim().slice(0, 180);
  const cleanMessage = (input.message || '').trim().slice(0, 1000);
  const cleanRef = (input.referenceCode || '').trim().slice(0, 60);
  const priority = input.priority || 'NORMAL';

  const row = await withTransaction(async (trx) => {
    const insertData = {
      id,
      restaurant_id: rid,
      direction: input.direction,
      category: input.category,
      priority,
      subject: cleanSubject,
      message: cleanMessage,
      reference_code: cleanRef,
      target_date: input.targetDate || null,
      headcount:
        input.headcount !== undefined && input.headcount !== null
          ? Math.max(0, Math.round(Number(input.headcount)))
          : null,
      status: 'OPEN',
      created_by_user_id: auth.userId,
      created_by_name: auth.fullName || auth.email || 'Direction',
      acknowledged_by_name: '',
      acknowledged_at: null,
      completed_at: null,
      created_at: now,
      updated_at: now,
    };
    await trx('inter_entity_requests').insert(insertData);

    await recordAudit(trx, {
      actorUserId: auth.userId,
      actorEmail: auth.email,
      actorRole: auth.role,
      restaurantId: rid,
      action: 'INTER_ENTITY_REQUEST_CREATED',
      targetType: 'INTER_ENTITY_REQUEST',
      targetId: id,
      details: `[${dirLabel}] ${catLabel} · ${cleanSubject}`,
    });

    return insertData;
  });

  const notifTitle = `[${dirLabel}] ${cleanSubject}`.slice(0, 160);
  const notifParts = [catLabel];
  if (cleanRef) notifParts.push(`Réf. ${cleanRef}`);
  if (input.headcount) notifParts.push(`${input.headcount} couverts/pers.`);
  if (cleanMessage) notifParts.push(cleanMessage);
  const notifMessage = notifParts.join(' · ').slice(0, 400);

  const notification = await restaurantRepository.createNotification({
    rid,
    type: 'INTER_ENTITY_REQUEST',
    title: notifTitle,
    message: notifMessage,
    stockId: null,
    targetUserId: null,
    orderId: null,
    tableId: null,
    emailDispatched: false,
    emailRecipients: '',
    emailStatus: 'SKIPPED',
  });

  const mapped = mapRequestRow(row);
  broadcastRestaurantEvent(rid, 'intercompany:updated', {
    scope: 'request',
    action: 'created',
    id,
    request: mapped,
  });
  broadcastRestaurantEvent(rid, 'notifications:updated', { id: notification.id });
  return mapped;
}

export async function updateInterEntityRequestStatus(
  rid: string,
  auth: AuthContext,
  id: string,
  status: InterEntityRequestStatus,
): Promise<InterEntityRequest> {
  assertTenantId(rid);
  const now = new Date().toISOString();
  const actorName = auth.fullName || auth.email || 'Direction';

  const updated = await withTransaction(async (trx) => {
    const existing = (await trx('inter_entity_requests')
      .where({ id, restaurant_id: rid })
      .first()) as Record<string, unknown> | undefined;
    if (!existing) {
      throw new AppError(404, 'Demande inter-entités introuvable.');
    }

    const patch: Record<string, unknown> = {
      status,
      updated_at: now,
    };
    if (status === 'ACKNOWLEDGED' && !existing.acknowledged_at) {
      patch.acknowledged_by_name = actorName;
      patch.acknowledged_at = now;
    }
    if (status === 'DONE') {
      if (!existing.acknowledged_at) {
        patch.acknowledged_by_name = actorName;
        patch.acknowledged_at = now;
      }
      patch.completed_at = now;
    }

    await trx('inter_entity_requests')
      .where({ id, restaurant_id: rid })
      .update(patch);

    await recordAudit(trx, {
      actorUserId: auth.userId,
      actorEmail: auth.email,
      actorRole: auth.role,
      restaurantId: rid,
      action: 'INTER_ENTITY_REQUEST_UPDATED',
      targetType: 'INTER_ENTITY_REQUEST',
      targetId: id,
      details: `${String(existing.status)} → ${status}`,
    });

    return (await trx('inter_entity_requests')
      .where({ id, restaurant_id: rid })
      .first()) as Record<string, unknown>;
  });

  const mapped = mapRequestRow(updated);
  broadcastRestaurantEvent(rid, 'intercompany:updated', {
    scope: 'request',
    action: 'updated',
    id,
    status,
  });
  return mapped;
}

export async function createIntercompanySettlement(
  rid: string,
  auth: AuthContext,
  input: {
    direction: InterEntityDirection;
    category: IntercompanyCategory;
    amountXof: number;
    paymentMethod: IntercompanyPaymentMethod;
    linkedOrderIds?: string[];
    notes?: string;
    settlementDate?: string;
  },
): Promise<IntercompanySettlement> {
  assertTenantId(rid);
  const amount = Math.round(Number(input.amountXof || 0));
  if (amount <= 0) {
    throw new AppError(400, 'Le montant de la rétrocession doit être strictement positif.');
  }

  const settlementDate =
    input.settlementDate && /^\d{4}-\d{2}-\d{2}$/.test(input.settlementDate)
      ? input.settlementDate
      : new Date().toISOString().slice(0, 10);
  const year = settlementDate.slice(0, 4);
  const now = new Date().toISOString();
  const actorName = auth.fullName || auth.email || 'Direction';
  const cleanOrderIds = Array.from(
    new Set(
      (input.linkedOrderIds || []).filter(
        (x): x is string => typeof x === 'string' && x.trim().length > 0,
      ),
    ),
  );

  const settlementRow = await withTransaction(async (trx) => {
    const seq = await restaurantRepository.allocateNextSequence(rid, 'acc', trx);
    const reference = `RET-${year}-${String(seq).padStart(4, '0')}`;
    const id = generateId('ics');

    if (cleanOrderIds.length > 0) {
      const ordersToMark = (await trx('orders')
        .where('restaurant_id', rid)
        .whereIn('id', cleanOrderIds)
        .whereNotNull('hotel_stay_id')
        .select('id', 'hotel_retroceded_at')) as Array<{
        id: string;
        hotel_retroceded_at: string | null;
      }>;
      if (ordersToMark.length === 0) {
        throw new AppError(400, 'Aucune commande imputée chambre valide sélectionnée.');
      }
      const alreadyRetroceded = ordersToMark.filter((o) => Boolean(o.hotel_retroceded_at));
      if (alreadyRetroceded.length > 0) {
        throw new AppError(
          409,
          'Une ou plusieurs commandes sélectionnées ont déjà été rétrocédées.',
        );
      }
      const validIds = ordersToMark.map((o) => o.id);
      await trx('orders')
        .where('restaurant_id', rid)
        .whereIn('id', validIds)
        .update({ hotel_retroceded_at: now });
    }

    const row = {
      id,
      restaurant_id: rid,
      reference,
      direction: input.direction,
      category: input.category,
      amount_xof: amount,
      payment_method: input.paymentMethod,
      linked_order_ids_json: JSON.stringify(cleanOrderIds),
      notes: (input.notes || '').trim().slice(0, 600),
      status: 'POSTED',
      settled_by_user_id: auth.userId,
      settled_by_name: actorName,
      settlement_date: settlementDate,
      hotel_entry_id: null as string | null,
      restaurant_entry_id: null as string | null,
      created_at: now,
    };

    await trx('intercompany_settlements').insert(row);

    const categoryLabel =
      INTERCOMPANY_CATEGORY_LABELS[input.category] || input.category;
    const label = row.notes
      ? `${categoryLabel} · ${row.notes}`
      : categoryLabel;

    const { hotelEntryId, restaurantEntryId } =
      await postIntercompanyMirrorEntriesTx(
        {
          rid,
          settlementId: id,
          reference,
          settlementDate,
          direction: input.direction,
          amountXof: amount,
          paymentMethod: input.paymentMethod,
          label,
          actorUserId: auth.userId,
        },
        trx,
      );

    await trx('intercompany_settlements')
      .where({ id, restaurant_id: rid })
      .update({
        hotel_entry_id: hotelEntryId,
        restaurant_entry_id: restaurantEntryId,
      });

    row.hotel_entry_id = hotelEntryId;
    row.restaurant_entry_id = restaurantEntryId;

    await recordAudit(trx, {
      actorUserId: auth.userId,
      actorEmail: auth.email,
      actorRole: auth.role,
      restaurantId: rid,
      action: 'INTERCOMPANY_SETTLEMENT_CREATED',
      targetType: 'INTERCOMPANY_SETTLEMENT',
      targetId: id,
      details: `${reference} (${INTER_ENTITY_DIRECTION_LABELS[input.direction]}) · ${amount} FCFA · ${cleanOrderIds.length} commande(s)`,
    });

    return row;
  });

  broadcastRestaurantEvent(rid, 'intercompany:updated', {
    scope: 'settlement',
    id: settlementRow.id,
  });
  broadcastRestaurantEvent(rid, 'hotel:updated', {
    scope: 'finance',
    id: settlementRow.id,
  });
  broadcastRestaurantEvent(rid, 'order:updated', {
    scope: 'hotel_clearing',
  });
  broadcastRestaurantEvent(rid, 'notifications:updated', {
    id: settlementRow.id,
  });

  return mapSettlementRow(settlementRow);
}

export async function getComplexDirectionOverview(
  rid: string,
  params: { from?: string; to?: string } = {},
): Promise<ComplexDirectionOverview> {
  assertTenantId(rid);
  const fallback = defaultRange();
  const from = params.from && /^\d{4}-\d{2}-\d{2}$/.test(params.from) ? params.from : fallback.from;
  const to = params.to && /^\d{4}-\d{2}-\d{2}$/.test(params.to) ? params.to : fallback.to;
  if (to < from) {
    throw new AppError(400, 'La date de fin doit être postérieure ou égale à la date de début.');
  }

  const fromTs = `${from}T00:00:00.000Z`;
  const toTs = `${to}T23:59:59.999Z`;

  // First sync hotel accounting via HOTEL scope call, then read RESTAURANT & ALL consistently
  const hotelAccWs = await getAccountingWorkspace(rid, {
    startDate: from,
    endDate: to,
    scope: 'HOTEL',
  });
  const [
    restaurantAccWs,
    consolidatedAccWs,
    hotelFinance,
    breakfastForecast,
    requests,
    [settlementRows, orderRows, transferRows, roomsRows, pendingServiceReqRow],
  ] = await Promise.all([
    getAccountingWorkspace(rid, {
      startDate: from,
      endDate: to,
      scope: 'RESTAURANT',
    }),
    getAccountingWorkspace(rid, {
      startDate: from,
      endDate: to,
      scope: 'ALL',
    }),
    getHotelFinanceSummary(rid, { from, to }),
    getBreakfastForecast(rid),
    listInterEntityRequests(rid),
    withTransaction((trx) =>
      Promise.all([
        trx('intercompany_settlements')
          .where('restaurant_id', rid)
          .orderBy('settlement_date', 'desc')
          .orderBy('created_at', 'desc')
          .limit(100),
        trx('orders')
          .where('restaurant_id', rid)
          .whereNot('status', 'CANCELLED')
          .andWhere('created_at', '>=', fromTs)
          .andWhere('created_at', '<=', toTs)
          .select('total_xof', 'hotel_stay_id'),
        trx('orders as o')
          .leftJoin('hotel_stays as s', 's.id', 'o.hotel_stay_id')
          .where('o.restaurant_id', rid)
          .whereNotNull('o.hotel_stay_id')
          .whereNot('o.status', 'CANCELLED')
          .select(
            'o.id as order_id',
            'o.order_number',
            'o.hotel_stay_id',
            'o.hotel_room_number',
            'o.hotel_service_label',
            'o.total_xof',
            'o.hotel_charge_status',
            'o.hotel_retroceded_at',
            'o.created_at',
            's.reference as stay_reference',
            's.guest_name',
          )
          .orderByRaw('CASE WHEN o.hotel_retroceded_at IS NULL THEN 0 ELSE 1 END ASC')
          .orderBy('o.created_at', 'desc')
          .limit(200),
        trx('hotel_rooms')
          .where({ restaurant_id: rid, active: 1 })
          .select('status'),
        trx('hotel_service_requests')
          .where('restaurant_id', rid)
          .whereIn('status', ['PENDING', 'IN_PROGRESS'])
          .count<{ count: number | string }>({ count: '*' })
          .first(),
      ]),
    ),
  ]);

  const restaurantAcc = toAccountingSnapshot(restaurantAccWs);
  const hotelAcc = toAccountingSnapshot(hotelAccWs);
  const consolidatedAcc = toAccountingSnapshot(consolidatedAccWs);

  const ordersCount = orderRows.length;
  let directRevenueXof = 0;
  let roomChargedRevenueXof = 0;
  for (const o of orderRows as Array<{ total_xof: number; hotel_stay_id: string | null }>) {
    const total = Math.round(Number(o.total_xof || 0));
    if (o.hotel_stay_id) roomChargedRevenueXof += total;
    else directRevenueXof += total;
  }
  const totalOrderRev = directRevenueXof + roomChargedRevenueXof;
  const avgTicketXof = ordersCount > 0 ? Math.round(totalOrderRev / ordersCount) : 0;

  const transfers: InterEntityTransferItem[] = (
    transferRows as Array<Record<string, unknown>>
  ).map((t) => ({
    orderId: String(t.order_id),
    orderNumber: String(t.order_number || ''),
    stayId: String(t.hotel_stay_id || ''),
    stayReference: String(t.stay_reference || ''),
    guestName: String(t.guest_name || ''),
    roomNumber: String(t.hotel_room_number || ''),
    serviceLabel: String(t.hotel_service_label || 'Room Service'),
    totalXof: Math.round(Number(t.total_xof || 0)),
    hotelChargeStatus: String(t.hotel_charge_status || 'CHARGED_TO_ROOM'),
    hotelRetrocededAt: t.hotel_retroceded_at ? String(t.hotel_retroceded_at) : null,
    createdAt: String(t.created_at),
  }));

  let unretrocededTransfersCount = 0;
  let unretrocededTransfersXof = 0;
  let readyToRetrocedeXof = 0;
  for (const tr of transfers) {
    if (!tr.hotelRetrocededAt) {
      unretrocededTransfersCount += 1;
      unretrocededTransfersXof += tr.totalXof;
      if (tr.hotelChargeStatus === 'SETTLED_BY_HOTEL') {
        readyToRetrocedeXof += tr.totalXof;
      }
    }
  }

  const activeRooms = roomsRows as Array<{ status: string }>;
  const sellableRooms = activeRooms.filter((r) => r.status !== 'MAINTENANCE').length;
  const occupiedRooms = activeRooms.filter((r) => r.status === 'OCCUPIED').length;
  const occupancyRateToday =
    sellableRooms > 0 ? Math.round((occupiedRooms / sellableRooms) * 100) : 0;

  const combinedRev = Math.max(0, restaurantAcc.revenueHtXof) + Math.max(0, hotelAcc.revenueHtXof);
  const restaurantSharePercent =
    combinedRev > 0 ? Math.round((Math.max(0, restaurantAcc.revenueHtXof) / combinedRev) * 100) : 0;
  const hotelSharePercent = combinedRev > 0 ? 100 - restaurantSharePercent : 0;

  const openRequests = requests.filter(
    (r) => r.status === 'OPEN' || r.status === 'ACKNOWLEDGED',
  );
  const urgentRequests = openRequests.filter((r) => r.priority === 'URGENT');

  const settlements = (settlementRows as Array<Record<string, unknown>>).map(
    mapSettlementRow,
  );

  return {
    from,
    to,
    group: {
      revenueHtXof: consolidatedAcc.revenueHtXof,
      expensesXof: consolidatedAcc.expensesXof,
      netResultXof: consolidatedAcc.netResultXof,
      vatPayableXof: consolidatedAcc.vatPayableXof,
      treasuryBalanceXof: consolidatedAcc.treasuryBalanceXof,
      // Hotel 467 CREDIT balance means Hotel owes Restaurant
      clearing467BalanceXof: hotelAcc.clearing467NetXof,
      restaurantSharePercent,
      hotelSharePercent,
      unretrocededTransfersCount,
      unretrocededTransfersXof,
      readyToRetrocedeXof,
      openRequestsCount: openRequests.length,
      urgentRequestsCount: urgentRequests.length,
    },
    restaurant: {
      ordersCount,
      avgTicketXof,
      directRevenueXof,
      roomChargedRevenueXof,
      accounting: restaurantAcc,
    },
    hotel: {
      staysCount: hotelFinance.staysCount,
      nightsSold: hotelFinance.nightsSold,
      sellableRooms: hotelFinance.sellableRooms,
      occupancyRateToday,
      adrXof: hotelFinance.adrXof,
      revParXof: hotelFinance.revParXof,
      billedTotalXof: hotelFinance.billedTotalXof,
      collectedTotalXof: hotelFinance.collectedTotalXof,
      pendingBalanceXof: hotelFinance.pendingBalanceXof,
      pendingServiceRequestsCount: Number(pendingServiceReqRow?.count || 0),
      accounting: hotelAcc,
    },
    consolidatedAccounting: consolidatedAcc,
    breakfastForecast,
    transfers,
    settlements,
    requests,
  };
}

export async function getComplexLivePulse(rid: string): Promise<ComplexLivePulse> {
  assertTenantId(rid);
  const today = new Date().toISOString().slice(0, 10);
  const dayStart = `${today}T00:00:00.000Z`;
  const dayEnd = `${today}T23:59:59.999Z`;

  const [roomsRows, staysRows, todayOrdersRows, pendingOrdersRow, todayHotelPaymentsRow] =
    await withTransaction((trx) =>
      Promise.all([
        trx('hotel_rooms')
          .where({ restaurant_id: rid, active: 1 })
          .select('status'),
        trx('hotel_stays')
          .where('restaurant_id', rid)
          .whereIn('status', ['RESERVED', 'CHECKED_IN', 'CHECKED_OUT'])
          .select('status', 'check_in_date', 'check_out_date', 'total_charges_xof', 'total_paid_xof'),
        trx('orders')
          .where('restaurant_id', rid)
          .whereNot('status', 'CANCELLED')
          .andWhere('created_at', '>=', dayStart)
          .andWhere('created_at', '<=', dayEnd)
          .select('total_xof', 'paid_xof', 'hotel_stay_id'),
        trx('orders')
          .where('restaurant_id', rid)
          .whereIn('status', ['PENDING', 'PREPARING', 'READY'])
          .count<{ count: string | number }>({ count: '*' })
          .first(),
        trx('hotel_payments')
          .where('restaurant_id', rid)
          .andWhere('created_at', '>=', dayStart)
          .andWhere('created_at', '<=', dayEnd)
          .sum<{ total: string | number | null }>({ total: 'amount_xof' })
          .first(),
      ]),
    );

  const rooms = roomsRows as Array<{ status: string }>;
  const totalRooms = rooms.length;
  const availableRooms = rooms.filter((r) => r.status === 'AVAILABLE').length;
  const occupiedRooms = rooms.filter((r) => r.status === 'OCCUPIED').length;
  const dirtyRooms = rooms.filter((r) => r.status === 'DIRTY' || r.status === 'CLEANING').length;
  const maintenanceRooms = rooms.filter((r) => r.status === 'MAINTENANCE').length;
  const sellableRooms = Math.max(0, totalRooms - maintenanceRooms);
  const occupancyRatePercent =
    sellableRooms > 0 ? Math.round((occupiedRooms / sellableRooms) * 100) : 0;

  let activeStaysCount = 0;
  let arrivalsToday = 0;
  let departuresToday = 0;
  let pendingBalanceXof = 0;
  for (const s of staysRows as Array<{
    status: string;
    check_in_date: string;
    check_out_date: string;
    total_charges_xof: number;
    total_paid_xof: number;
  }>) {
    const status = String(s.status);
    const ci = String(s.check_in_date).slice(0, 10);
    const co = String(s.check_out_date).slice(0, 10);
    if (status === 'CHECKED_IN') {
      activeStaysCount += 1;
      if (co <= today) departuresToday += 1;
    } else if (status === 'RESERVED' && ci <= today) {
      arrivalsToday += 1;
    }
    const bal = Math.max(0, Math.round(Number(s.total_charges_xof || 0) - Number(s.total_paid_xof || 0)));
    pendingBalanceXof += bal;
  }

  let todayRevenueXof = 0;
  let todayCollectedXof = 0;
  let todayRoomChargedXof = 0;
  for (const o of todayOrdersRows as Array<{
    total_xof: number;
    paid_xof: number;
    hotel_stay_id: string | null;
  }>) {
    const total = Math.round(Number(o.total_xof || 0));
    todayRevenueXof += total;
    todayCollectedXof += Math.round(Number(o.paid_xof || 0));
    if (o.hotel_stay_id) todayRoomChargedXof += total;
  }
  const todayOrdersCount = todayOrdersRows.length;
  const todayAvgBasketXof =
    todayOrdersCount > 0 ? Math.round(todayRevenueXof / todayOrdersCount) : 0;

  return {
    updatedAt: new Date().toISOString(),
    hotel: {
      occupancyRatePercent,
      occupiedRooms,
      sellableRooms,
      totalRooms,
      availableRooms,
      dirtyRooms,
      maintenanceRooms,
      activeStaysCount,
      arrivalsToday,
      departuresToday,
      todayCollectedXof: Math.round(Number(todayHotelPaymentsRow?.total || 0)),
      pendingBalanceXof,
    },
    restaurant: {
      todayRevenueXof,
      todayCollectedXof,
      todayOrdersCount,
      todayAvgBasketXof,
      todayRoomChargedXof,
      pendingOrdersCount: Number(pendingOrdersRow?.count || 0),
    },
  };
}

