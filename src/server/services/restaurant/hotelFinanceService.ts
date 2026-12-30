import crypto from 'node:crypto';
import { type AuthContext, recordAudit } from '../../auth.ts';
import { withTransaction } from '../../knex.ts';
import { broadcastRestaurantEvent } from '../../ws.ts';
import { AppError } from '../errors.ts';
import { assertTenantId, escapeCsvCell } from './shared.ts';
import {
  HOTEL_EXPENSE_CATEGORY_LABELS,
  HOTEL_FOLIO_CATEGORY_LABELS,
  HOTEL_PAYMENT_METHOD_LABELS,
  type HotelExpense,
  type HotelExpenseCategory,
  type HotelFinanceCategoryBreakdown,
  type HotelFinanceDailyPoint,
  type HotelFinancePaymentEntry,
  type HotelFinanceRoomTypePerf,
  type HotelFinanceSummary,
  type HotelFolioCategory,
  type HotelPaymentMethod,
  type HotelStay,
  type HotelStayStatus,
} from '../../../shared/hotel.ts';

function newExpenseId(): string {
  return `hexp_${crypto.randomUUID().replace(/-/g, '').slice(0, 16)}`;
}

function defaultRange(): { from: string; to: string } {
  const now = new Date();
  const to = now.toISOString().slice(0, 10);
  const start = new Date(now.getTime() - 29 * 86_400_000);
  return { from: start.toISOString().slice(0, 10), to };
}

function countDaysInclusive(from: string, to: string): number {
  const start = Date.parse(`${from}T00:00:00Z`);
  const end = Date.parse(`${to}T00:00:00Z`);
  if (!Number.isFinite(start) || !Number.isFinite(end) || end < start) return 1;
  return Math.max(1, Math.round((end - start) / 86_400_000) + 1);
}

function mapExpenseRow(row: Record<string, unknown>): HotelExpense {
  return {
    id: String(row.id),
    restaurantId: String(row.restaurant_id),
    category: String(row.category || 'OTHER') as HotelExpenseCategory,
    description: String(row.description),
    supplier: String(row.supplier || ''),
    amountXof: Math.round(Number(row.amount_xof || 0)),
    paymentMethod: String(row.payment_method || 'CASH') as HotelPaymentMethod,
    reference: String(row.reference || ''),
    expenseDate: String(row.expense_date),
    notes: String(row.notes || ''),
    createdByUserId: row.created_by_user_id ? String(row.created_by_user_id) : null,
    createdAt: String(row.created_at || ''),
    updatedAt: String(row.updated_at || ''),
  };
}

function buildBreakdown(
  map: Map<string, { amountXof: number; count: number }>,
  labelResolver: (key: string) => string,
  total: number,
): HotelFinanceCategoryBreakdown[] {
  return Array.from(map.entries())
    .map(([category, stats]) => ({
      category,
      label: labelResolver(category),
      amountXof: Math.round(stats.amountXof),
      count: stats.count,
      sharePercent: total > 0 ? Math.round((stats.amountXof / total) * 100) : 0,
    }))
    .sort((a, b) => b.amountXof - a.amountXof);
}

export async function listHotelExpenses(
  rid: string,
  filters: { from?: string; to?: string; category?: HotelExpenseCategory } = {},
): Promise<HotelExpense[]> {
  assertTenantId(rid);
  return withTransaction(async (trx) => {
    let query = trx('hotel_expenses')
      .where({ restaurant_id: rid })
      .orderBy('expense_date', 'desc')
      .orderBy('created_at', 'desc');

    if (filters.from) query = query.andWhere('expense_date', '>=', filters.from);
    if (filters.to) query = query.andWhere('expense_date', '<=', filters.to);
    if (filters.category) query = query.andWhere('category', filters.category);

    const rows = (await query) as Array<Record<string, unknown>>;
    return rows.map(mapExpenseRow);
  });
}

export async function createHotelExpense(
  rid: string,
  auth: AuthContext,
  input: {
    category: HotelExpenseCategory;
    description: string;
    supplier?: string;
    amountXof: number;
    paymentMethod?: HotelPaymentMethod;
    reference?: string;
    expenseDate: string;
    notes?: string;
  },
): Promise<HotelExpense> {
  assertTenantId(rid);
  const now = new Date().toISOString();
  const id = newExpenseId();

  const record = {
    id,
    restaurant_id: rid,
    category: input.category,
    description: input.description.trim(),
    supplier: (input.supplier || '').trim(),
    amount_xof: Math.round(input.amountXof),
    payment_method: input.paymentMethod || 'CASH',
    reference: (input.reference || '').trim(),
    expense_date: input.expenseDate,
    notes: (input.notes || '').trim(),
    created_by_user_id: auth.userId,
    created_at: now,
    updated_at: now,
  };

  await withTransaction(async (trx) => {
    await trx('hotel_expenses').insert(record);
    await recordAudit(trx, {
      actorUserId: auth.userId,
      actorEmail: auth.email,
      actorRole: auth.role,
      restaurantId: rid,
      action: 'HOTEL_EXPENSE_CREATED',
      targetType: 'HOTEL_EXPENSE',
      targetId: id,
      details: `${input.category}: ${record.description} (${record.amount_xof} XOF)`,
    });
  });

  broadcastRestaurantEvent(rid, 'hotel:updated', { scope: 'finance', id });
  return mapExpenseRow(record);
}

export async function updateHotelExpense(
  rid: string,
  auth: AuthContext,
  id: string,
  input: {
    category?: HotelExpenseCategory;
    description?: string;
    supplier?: string;
    amountXof?: number;
    paymentMethod?: HotelPaymentMethod;
    reference?: string;
    expenseDate?: string;
    notes?: string;
  },
): Promise<HotelExpense> {
  assertTenantId(rid);
  const updated = await withTransaction(async (trx) => {
    const existing = (await trx('hotel_expenses')
      .where({ id, restaurant_id: rid })
      .first()) as Record<string, unknown> | undefined;
    if (!existing) throw new AppError(404, 'Dépense hôtelière introuvable.');

    const patch: Record<string, unknown> = { updated_at: new Date().toISOString() };
    if (input.category !== undefined) patch.category = input.category;
    if (input.description !== undefined) patch.description = input.description.trim();
    if (input.supplier !== undefined) patch.supplier = input.supplier.trim();
    if (input.amountXof !== undefined) patch.amount_xof = Math.round(input.amountXof);
    if (input.paymentMethod !== undefined) patch.payment_method = input.paymentMethod;
    if (input.reference !== undefined) patch.reference = input.reference.trim();
    if (input.expenseDate !== undefined) patch.expense_date = input.expenseDate;
    if (input.notes !== undefined) patch.notes = input.notes.trim();

    await trx('hotel_expenses').where({ id, restaurant_id: rid }).update(patch);
    await recordAudit(trx, {
      actorUserId: auth.userId,
      actorEmail: auth.email,
      actorRole: auth.role,
      restaurantId: rid,
      action: 'HOTEL_EXPENSE_UPDATED',
      targetType: 'HOTEL_EXPENSE',
      targetId: id,
      details: String(patch.description || existing.description),
    });

    return (await trx('hotel_expenses')
      .where({ id, restaurant_id: rid })
      .first()) as Record<string, unknown>;
  });

  broadcastRestaurantEvent(rid, 'hotel:updated', { scope: 'finance', id });
  return mapExpenseRow(updated);
}

export async function deleteHotelExpense(
  rid: string,
  auth: AuthContext,
  id: string,
): Promise<void> {
  assertTenantId(rid);
  await withTransaction(async (trx) => {
    const existing = (await trx('hotel_expenses')
      .where({ id, restaurant_id: rid })
      .first()) as Record<string, unknown> | undefined;
    if (!existing) throw new AppError(404, 'Dépense hôtelière introuvable.');

    await trx('hotel_expenses').where({ id, restaurant_id: rid }).delete();
    await recordAudit(trx, {
      actorUserId: auth.userId,
      actorEmail: auth.email,
      actorRole: auth.role,
      restaurantId: rid,
      action: 'HOTEL_EXPENSE_DELETED',
      targetType: 'HOTEL_EXPENSE',
      targetId: id,
      details: String(existing.description),
    });
  });

  broadcastRestaurantEvent(rid, 'hotel:updated', { scope: 'finance', id });
}

export async function getHotelFinanceSummary(
  rid: string,
  params: { from?: string; to?: string } = {},
): Promise<HotelFinanceSummary> {
  assertTenantId(rid);
  const fallback = defaultRange();
  const from = params.from || fallback.from;
  const to = params.to || fallback.to;
  if (to < from) {
    throw new AppError(400, 'La date de fin doit être postérieure ou égale à la date de début.');
  }

  const fromTs = `${from}T00:00:00.000Z`;
  const toTs = `${to}T23:59:59.999Z`;
  const daysCount = countDaysInclusive(from, to);
  const [
    roomsRows,
    folioRows,
    paymentRows,
    expenseRows,
    periodStaysRows,
    pendingStaysRows,
  ] = await withTransaction((trx) =>
    Promise.all([
      trx('hotel_rooms')
        .where({ restaurant_id: rid, active: 1 })
        .select('id', 'status'),
      trx('hotel_folio_items as f')
        .join('hotel_stays as s', 's.id', 'f.stay_id')
        .where('f.restaurant_id', rid)
        .whereNotIn('s.status', ['CANCELLED', 'NO_SHOW'])
        .andWhere('f.created_at', '>=', fromTs)
        .andWhere('f.created_at', '<=', toTs)
        .select('f.category', 'f.total_xof', 'f.quantity', 's.room_type_id'),
      trx('hotel_payments as p')
        .leftJoin('hotel_stays as s', 's.id', 'p.stay_id')
        .leftJoin('hotel_rooms as r', 'r.id', 's.room_id')
        .where('p.restaurant_id', rid)
        .andWhere('p.created_at', '>=', fromTs)
        .andWhere('p.created_at', '<=', toTs)
        .select(
          'p.id',
          'p.stay_id',
          'p.amount_xof',
          'p.method',
          'p.reference',
          'p.notes',
          'p.created_at',
          's.reference as stay_reference',
          's.guest_name',
          'r.number as room_number',
        )
        .orderBy('p.created_at', 'desc'),
      trx('hotel_expenses')
        .where({ restaurant_id: rid })
        .andWhere('expense_date', '>=', from)
        .andWhere('expense_date', '<=', to)
        .orderBy('expense_date', 'desc')
        .orderBy('created_at', 'desc'),
      trx('hotel_stays as s')
        .leftJoin('hotel_room_types as rt', 'rt.id', 's.room_type_id')
        .where('s.restaurant_id', rid)
        .whereNotIn('s.status', ['CANCELLED', 'NO_SHOW'])
        .andWhere('s.check_in_date', '<=', to)
        .andWhere('s.check_out_date', '>=', from)
        .select(
          's.id',
          's.room_type_id',
          's.nights_count',
          's.nightly_rate_xof',
          's.total_charges_xof',
          'rt.name as room_type_name',
        ),
      trx('hotel_stays as s')
        .leftJoin('hotel_rooms as r', 'r.id', 's.room_id')
        .leftJoin('hotel_room_types as rt', 'rt.id', 's.room_type_id')
        .where('s.restaurant_id', rid)
        .whereIn('s.status', ['RESERVED', 'CHECKED_IN', 'CHECKED_OUT'])
        .andWhereRaw('s.total_charges_xof > s.total_paid_xof')
        .select(
          's.*',
          'r.number as room_number',
          'r.floor as room_floor',
          'r.status as room_status',
          'rt.name as room_type_name',
        )
        .orderBy('s.check_out_date', 'asc'),
    ]),
  );

  const sellableRooms = (roomsRows as Array<{ status: string }>).filter(
    (r) => r.status !== 'MAINTENANCE',
  ).length;

  // Revenus par catégorie (lignes folio sur la période)
  let roomRevenueXof = 0;
  let extrasRevenueXof = 0;
  const revCatMap = new Map<string, { amountXof: number; count: number }>();

  for (const row of folioRows as Array<{ category: string; total_xof: number }>) {
    const cat = String(row.category || 'OTHER');
    const amount = Math.round(Number(row.total_xof || 0));
    if (cat === 'ROOM_NIGHT') roomRevenueXof += amount;
    else extrasRevenueXof += amount;
    const prev = revCatMap.get(cat) || { amountXof: 0, count: 0 };
    prev.amountXof += amount;
    prev.count += 1;
    revCatMap.set(cat, prev);
  }
  const billedTotalXof = roomRevenueXof + extrasRevenueXof;

  // Encaissements par mode de paiement
  const payments: HotelFinancePaymentEntry[] = (
    paymentRows as Array<Record<string, unknown>>
  ).map((row) => ({
    id: String(row.id),
    stayId: String(row.stay_id),
    stayReference: String(row.stay_reference || ''),
    guestName: String(row.guest_name || ''),
    roomNumber: String(row.room_number || ''),
    amountXof: Math.round(Number(row.amount_xof || 0)),
    method: String(row.method || 'CASH') as HotelPaymentMethod,
    reference: String(row.reference || ''),
    notes: String(row.notes || ''),
    createdAt: String(row.created_at || ''),
  }));

  let collectedTotalXof = 0;
  const payMethodMap = new Map<string, { amountXof: number; count: number }>();
  const dailyMap = new Map<string, { collectedXof: number; expensesXof: number }>();

  for (const p of payments) {
    collectedTotalXof += p.amountXof;
    const prev = payMethodMap.get(p.method) || { amountXof: 0, count: 0 };
    prev.amountXof += p.amountXof;
    prev.count += 1;
    payMethodMap.set(p.method, prev);

    const day = p.createdAt.slice(0, 10);
    if (day) {
      const d = dailyMap.get(day) || { collectedXof: 0, expensesXof: 0 };
      d.collectedXof += p.amountXof;
      dailyMap.set(day, d);
    }
  }

  // Dépenses hôtelières
  const expenses = (expenseRows as Array<Record<string, unknown>>).map(mapExpenseRow);
  let expensesTotalXof = 0;
  const expCatMap = new Map<string, { amountXof: number; count: number }>();
  for (const e of expenses) {
    expensesTotalXof += e.amountXof;
    const prev = expCatMap.get(e.category) || { amountXof: 0, count: 0 };
    prev.amountXof += e.amountXof;
    prev.count += 1;
    expCatMap.set(e.category, prev);

    const d = dailyMap.get(e.expenseDate) || { collectedXof: 0, expensesXof: 0 };
    d.expensesXof += e.amountXof;
    dailyMap.set(e.expenseDate, d);
  }

  // Performance par type de chambre (séjours sur la période)
  let nightsSold = 0;
  const staysCount = periodStaysRows.length;
  let periodStaysTotal = 0;
  const rtPerfMap = new Map<
    string,
    { roomTypeName: string; nightsSold: number; staysCount: number; revenueXof: number }
  >();

  for (const s of periodStaysRows as Array<Record<string, unknown>>) {
    const nights = Math.max(1, Number(s.nights_count || 1));
    const roomTypeId = String(s.room_type_id);
    const roomTypeName = String(s.room_type_name || 'Catégorie');
    const stayRoomRevenue = Math.round(nights * Number(s.nightly_rate_xof || 0));
    nightsSold += nights;
    periodStaysTotal += Math.round(Number(s.total_charges_xof || 0));
    const prev = rtPerfMap.get(roomTypeId) || {
      roomTypeName,
      nightsSold: 0,
      staysCount: 0,
      revenueXof: 0,
    };
    prev.nightsSold += nights;
    prev.staysCount += 1;
    prev.revenueXof += stayRoomRevenue;
    rtPerfMap.set(roomTypeId, prev);
  }

  const roomTypePerformance: HotelFinanceRoomTypePerf[] = Array.from(rtPerfMap.entries())
    .map(([roomTypeId, info]) => ({
      roomTypeId,
      roomTypeName: info.roomTypeName,
      nightsSold: info.nightsSold,
      staysCount: info.staysCount,
      revenueXof: info.revenueXof,
      avgRateXof: info.nightsSold > 0 ? Math.round(info.revenueXof / info.nightsSold) : 0,
    }))
    .sort((a, b) => b.revenueXof - a.revenueXof);

  // Créances clients (tous séjours actifs/clôturés impayés)
  const pendingStays: HotelStay[] = (
    pendingStaysRows as Array<Record<string, unknown>>
  ).map((row) => {
    const totalChargesXof = Math.round(Number(row.total_charges_xof || 0));
    const totalPaidXof = Math.round(Number(row.total_paid_xof || 0));
    return {
      id: String(row.id),
      restaurantId: String(row.restaurant_id),
      roomId: String(row.room_id),
      roomNumber: row.room_number ? String(row.room_number) : undefined,
      roomFloor: row.room_floor ? String(row.room_floor) : undefined,
      roomTypeId: String(row.room_type_id),
      roomTypeName: row.room_type_name ? String(row.room_type_name) : undefined,
      reference: String(row.reference),
      guestName: String(row.guest_name),
      guestPhone: String(row.guest_phone || ''),
      guestEmail: String(row.guest_email || ''),
      guestIdType: String(row.guest_id_type || ''),
      guestIdNumber: String(row.guest_id_number || ''),
      adults: Number(row.adults || 1),
      children: Number(row.children || 0),
      checkInDate: String(row.check_in_date),
      checkOutDate: String(row.check_out_date),
      actualCheckInAt: row.actual_check_in_at ? String(row.actual_check_in_at) : null,
      actualCheckOutAt: row.actual_check_out_at ? String(row.actual_check_out_at) : null,
      nightlyRateXof: Number(row.nightly_rate_xof || 0),
      nightsCount: Number(row.nights_count || 1),
      status: String(row.status || 'RESERVED') as HotelStayStatus,
      source: String(row.source || 'DIRECT'),
      notes: String(row.notes || ''),
      totalChargesXof,
      totalPaidXof,
      balanceDueXof: Math.max(0, totalChargesXof - totalPaidXof),
      createdByUserId: row.created_by_user_id ? String(row.created_by_user_id) : null,
      createdAt: String(row.created_at || ''),
      updatedAt: String(row.updated_at || ''),
    };
  });

  const pendingBalanceXof = pendingStays.reduce((sum, s) => sum + s.balanceDueXof, 0);
  const netCashFlowXof = collectedTotalXof - expensesTotalXof;
  const netOperatingMarginXof = billedTotalXof - expensesTotalXof;
  const marginPercent =
    billedTotalXof > 0 ? Math.round((netOperatingMarginXof / billedTotalXof) * 100) : 0;
  const collectionRatePercent =
    billedTotalXof > 0 ? Math.round((collectedTotalXof / billedTotalXof) * 100) : 0;
  const adrXof = nightsSold > 0 ? Math.round(roomRevenueXof / nightsSold) : 0;
  const availableRoomNights = sellableRooms * daysCount;
  const revParXof =
    availableRoomNights > 0 ? Math.round(roomRevenueXof / availableRoomNights) : 0;
  const avgStayValueXof = staysCount > 0 ? Math.round(periodStaysTotal / staysCount) : 0;

  // Série journalière triée (uniquement les dates présentes dans la plage)
  const dailySeries: HotelFinanceDailyPoint[] = Array.from(dailyMap.entries())
    .sort(([a], [b]) => a.localeCompare(b))
    .map(([date, vals]) => ({
      date,
      collectedXof: Math.round(vals.collectedXof),
      expensesXof: Math.round(vals.expensesXof),
      netXof: Math.round(vals.collectedXof - vals.expensesXof),
    }));

  return {
    from,
    to,
    daysCount,
    sellableRooms,
    roomRevenueXof,
    extrasRevenueXof,
    billedTotalXof,
    collectedTotalXof,
    expensesTotalXof,
    netCashFlowXof,
    netOperatingMarginXof,
    marginPercent,
    collectionRatePercent,
    pendingBalanceXof,
    pendingStaysCount: pendingStays.length,
    nightsSold,
    staysCount,
    adrXof,
    revParXof,
    avgStayValueXof,
    revenueByCategory: buildBreakdown(
      revCatMap,
      (k) => HOTEL_FOLIO_CATEGORY_LABELS[k as HotelFolioCategory] || k,
      billedTotalXof,
    ),
    paymentsByMethod: buildBreakdown(
      payMethodMap,
      (k) => HOTEL_PAYMENT_METHOD_LABELS[k as HotelPaymentMethod] || k,
      collectedTotalXof,
    ),
    expensesByCategory: buildBreakdown(
      expCatMap,
      (k) => HOTEL_EXPENSE_CATEGORY_LABELS[k as HotelExpenseCategory] || k,
      expensesTotalXof,
    ),
    roomTypePerformance,
    dailySeries,
    payments,
    expenses,
    pendingStays,
  };
}

export async function exportHotelFinanceCsv(
  rid: string,
  params: { from?: string; to?: string } = {},
): Promise<{ filename: string; content: string }> {
  const summary = await getHotelFinanceSummary(rid, params);
  const header = [
    'Type',
    'Date',
    'Catégorie / Mode',
    'Référence',
    'Libellé / Client',
    'Fournisseur / Chambre',
    'Entrée (FCFA)',
    'Sortie (FCFA)',
  ];
  const lines: string[] = [header.map(escapeCsvCell).join(';')];

  for (const p of summary.payments) {
    lines.push(
      [
        'ENCAISSEMENT',
        p.createdAt.slice(0, 10),
        HOTEL_PAYMENT_METHOD_LABELS[p.method] || p.method,
        p.reference || p.stayReference,
        `${p.guestName} (${p.stayReference})`,
        p.roomNumber ? `Ch. ${p.roomNumber}` : '',
        p.amountXof,
        0,
      ]
        .map(escapeCsvCell)
        .join(';'),
    );
  }

  for (const e of summary.expenses) {
    lines.push(
      [
        'DEPENSE',
        e.expenseDate,
        HOTEL_EXPENSE_CATEGORY_LABELS[e.category] || e.category,
        e.reference,
        e.description,
        e.supplier,
        0,
        e.amountXof,
      ]
        .map(escapeCsvCell)
        .join(';'),
    );
  }

  return {
    filename: `finances-hotel-${summary.from}-${summary.to}.csv`,
    content: `\uFEFF${lines.join('\r\n')}`,
  };
}
