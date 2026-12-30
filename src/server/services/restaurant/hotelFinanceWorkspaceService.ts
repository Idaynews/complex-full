import crypto from 'node:crypto';
import { type AuthContext, recordAudit } from '../../auth.ts';
import { withTransaction } from '../../knex.ts';
import { broadcastRestaurantEvent } from '../../ws.ts';
import { AppError } from '../errors.ts';
import { assertTenantId } from './shared.ts';
import { getHotelFinanceSummary } from './hotelFinanceService.ts';
import { listCompanies, listGuests } from './hotelSuiteService.ts';
import type {
  HotelAuditEntry,
  HotelB2bDocStatus,
  HotelB2bDocType,
  HotelB2bInvoice,
  HotelB2bInvoiceLine,
  HotelCashSession,
  HotelExpenseCategory,
  HotelFinanceWorkspaceData,
  HotelPayrollEntry,
  HotelPurchaseOrder,
  HotelPurchaseOrderStatus,
  HotelRestaurantTransfer,
  HotelSupplier,
} from '../../../shared/hotel.ts';

import { newId, toBool as sharedToBool } from './hotelSharedUtils.ts';

function toBool(v: unknown, fallback = true): boolean {
  return sharedToBool(v, fallback);
}

function parseLines(raw: unknown): HotelB2bInvoiceLine[] {
  if (Array.isArray(raw)) {
    return raw.map((item) => ({
      description: String((item as Record<string, unknown>).description || ''),
      quantity: Math.max(1, Number((item as Record<string, unknown>).quantity || 1)),
      unitPriceXof: Math.max(0, Math.round(Number((item as Record<string, unknown>).unitPriceXof || 0))),
    }));
  }
  if (typeof raw === 'string' && raw.trim()) {
    try {
      const parsed = JSON.parse(raw);
      return Array.isArray(parsed) ? parseLines(parsed) : [];
    } catch {
      return [];
    }
  }
  return [];
}

function mapSupplier(row: Record<string, unknown>): HotelSupplier {
  return {
    id: String(row.id),
    restaurantId: String(row.restaurant_id),
    name: String(row.name),
    category: String(row.category || 'OTHER') as HotelExpenseCategory,
    contactName: String(row.contact_name || ''),
    phone: String(row.phone || ''),
    email: String(row.email || ''),
    taxId: String(row.tax_id || ''),
    notes: String(row.notes || ''),
    active: toBool(row.active, true),
    createdAt: String(row.created_at || ''),
    updatedAt: String(row.updated_at || ''),
  };
}

function mapPurchaseOrder(row: Record<string, unknown>): HotelPurchaseOrder {
  const amountXof = Math.round(Number(row.amount_xof || 0));
  const paidXof = Math.round(Number(row.paid_xof || 0));
  return {
    id: String(row.id),
    restaurantId: String(row.restaurant_id),
    supplierId: row.supplier_id ? String(row.supplier_id) : null,
    supplierName: row.supplier_name ? String(row.supplier_name) : undefined,
    reference: String(row.reference || ''),
    description: String(row.description || ''),
    amountXof,
    paidXof,
    balanceDueXof: Math.max(0, amountXof - paidXof),
    status: String(row.status || 'ORDERED') as HotelPurchaseOrderStatus,
    orderDate: String(row.order_date || ''),
    notes: String(row.notes || ''),
    createdAt: String(row.created_at || ''),
    updatedAt: String(row.updated_at || ''),
  };
}

function mapCashSession(row: Record<string, unknown>): HotelCashSession {
  return {
    id: String(row.id),
    restaurantId: String(row.restaurant_id),
    openedByName: String(row.opened_by_name || ''),
    closedByName: String(row.closed_by_name || ''),
    openingFloatXof: Math.round(Number(row.opening_float_xof || 0)),
    expectedCashXof: Math.round(Number(row.expected_cash_xof || 0)),
    countedCashXof:
      row.counted_cash_xof !== null && row.counted_cash_xof !== undefined
        ? Math.round(Number(row.counted_cash_xof))
        : null,
    varianceXof: Math.round(Number(row.variance_xof || 0)),
    status: (String(row.status || 'OPEN') === 'CLOSED' ? 'CLOSED' : 'OPEN'),
    notes: String(row.notes || ''),
    openedAt: String(row.opened_at || ''),
    closedAt: row.closed_at ? String(row.closed_at) : null,
  };
}

function mapPayrollEntry(row: Record<string, unknown>): HotelPayrollEntry {
  return {
    id: String(row.id),
    restaurantId: String(row.restaurant_id),
    employeeId: row.employee_id ? String(row.employee_id) : null,
    staffName: String(row.staff_name || ''),
    roleLabel: String(row.role_label || 'Réception'),
    periodMonth: String(row.period_month || ''),
    baseSalaryXof: Math.round(Number(row.base_salary_xof || 0)),
    bonusXof: Math.round(Number(row.bonus_xof || 0)),
    deductionXof: Math.round(Number(row.deduction_xof || 0)),
    netXof: Math.round(Number(row.net_xof || 0)),
    status: String(row.status || 'DRAFT') === 'PAID' ? 'PAID' : 'DRAFT',
    paymentMethod: String(row.payment_method || 'TRANSFER'),
    paidAt: row.paid_at ? String(row.paid_at) : null,
    notes: String(row.notes || ''),
    createdAt: String(row.created_at || ''),
    updatedAt: String(row.updated_at || ''),
  };
}

function mapB2bInvoice(row: Record<string, unknown>): HotelB2bInvoice {
  return {
    id: String(row.id),
    restaurantId: String(row.restaurant_id),
    companyId: row.company_id ? String(row.company_id) : null,
    stayId: row.stay_id ? String(row.stay_id) : null,
    docNumber: String(row.doc_number || ''),
    docType: String(row.doc_type || 'INVOICE') as HotelB2bDocType,
    clientName: String(row.client_name || ''),
    clientCompany: String(row.client_company || ''),
    clientTaxId: String(row.client_tax_id || ''),
    clientEmail: String(row.client_email || ''),
    clientPhone: String(row.client_phone || ''),
    subtotalXof: Math.round(Number(row.subtotal_xof || 0)),
    taxRatePercent: Number(row.tax_rate_percent || 0),
    taxXof: Math.round(Number(row.tax_xof || 0)),
    cityTaxXof: Math.round(Number(row.city_tax_xof || 0)),
    totalXof: Math.round(Number(row.total_xof || 0)),
    paidXof: Math.round(Number(row.paid_xof || 0)),
    status: String(row.status || 'ISSUED') as HotelB2bDocStatus,
    fneReference: String(row.fne_reference || ''),
    dueDate: String(row.due_date || ''),
    lines: parseLines(row.lines_json),
    notes: String(row.notes || ''),
    createdAt: String(row.created_at || ''),
    updatedAt: String(row.updated_at || ''),
  };
}

function isRestaurantCategory(cat: string, linkedOrderId: unknown): boolean {
  return Boolean(linkedOrderId) || cat === 'ROOM_SERVICE' || cat === 'BREAKFAST' || cat === 'MINIBAR';
}

export async function getHotelFinanceWorkspace(
  rid: string,
  params: { from?: string; to?: string } = {},
): Promise<HotelFinanceWorkspaceData> {
  assertTenantId(rid);
  const summary = await getHotelFinanceSummary(rid, params);
  const fromTs = `${summary.from}T00:00:00.000Z`;
  const toTs = `${summary.to}T23:59:59.999Z`;

  const [guests, companies] = await Promise.all([
    listGuests(rid),
    listCompanies(rid),
  ]);

  const [
    folioSplitRows,
    transferRows,
    supplierRows,
    poRows,
    cashRows,
    payrollRows,
    b2bRows,
    maintRows,
    invRows,
    auditRows,
  ] = await withTransaction((trx) =>
    Promise.all([
      trx('hotel_folio_items as f')
        .join('hotel_stays as s', 's.id', 'f.stay_id')
        .where('f.restaurant_id', rid)
        .whereNotIn('s.status', ['CANCELLED', 'NO_SHOW'])
        .andWhere('f.created_at', '>=', fromTs)
        .andWhere('f.created_at', '<=', toTs)
        .select('f.category', 'f.total_xof', 'f.linked_order_id'),
      trx('orders as o')
        .leftJoin('hotel_stays as s', 's.id', 'o.hotel_stay_id')
        .where('o.restaurant_id', rid)
        .whereNotNull('o.hotel_stay_id')
        .select(
          'o.id as order_id',
          'o.order_number',
          'o.hotel_stay_id',
          'o.hotel_room_number',
          'o.hotel_service_label',
          'o.hotel_charge_status',
          'o.total_xof',
          'o.paid_xof',
          'o.status',
          'o.created_at',
          's.reference as stay_reference',
          's.guest_name',
        )
        .orderBy('o.created_at', 'desc')
        .limit(200),
      trx('hotel_suppliers').where({ restaurant_id: rid }).orderBy('name', 'asc'),
      trx('hotel_purchase_orders as po')
        .leftJoin('hotel_suppliers as sup', 'sup.id', 'po.supplier_id')
        .where('po.restaurant_id', rid)
        .select('po.*', 'sup.name as supplier_name')
        .orderBy('po.order_date', 'desc')
        .orderBy('po.created_at', 'desc'),
      trx('hotel_cash_sessions')
        .where({ restaurant_id: rid })
        .orderBy('opened_at', 'desc')
        .limit(60),
      trx('hotel_payroll_entries')
        .where({ restaurant_id: rid })
        .orderBy('period_month', 'desc')
        .orderBy('created_at', 'desc'),
      trx('hotel_b2b_invoices')
        .where({ restaurant_id: rid })
        .orderBy('created_at', 'desc'),
      trx('hotel_maintenance_tickets')
        .where({ restaurant_id: rid })
        .whereIn('status', ['OPEN', 'IN_PROGRESS'])
        .count<{ cnt: string | number }[]>('id as cnt')
        .first(),
      trx('hotel_inventory_items')
        .where({ restaurant_id: rid })
        .select('quantity', 'min_threshold'),
      trx('audit_logs')
        .where({ restaurant_id: rid })
        .andWhere('action', 'like', 'HOTEL_%')
        .orderBy('created_at', 'desc')
        .limit(100),
    ]),
  );

  let hotelOwnRevenueXof = 0;
  let restaurantChargedFolioXof = 0;
  for (const row of folioSplitRows as Array<Record<string, unknown>>) {
    const amount = Math.round(Number(row.total_xof || 0));
    if (isRestaurantCategory(String(row.category || ''), row.linked_order_id)) {
      restaurantChargedFolioXof += amount;
    } else {
      hotelOwnRevenueXof += amount;
    }
  }

  const restaurantTransfers: HotelRestaurantTransfer[] = (
    transferRows as Array<Record<string, unknown>>
  ).map((row) => ({
    orderId: String(row.order_id),
    orderNumber: String(row.order_number || ''),
    stayId: String(row.hotel_stay_id || ''),
    stayReference: String(row.stay_reference || ''),
    guestName: String(row.guest_name || ''),
    roomNumber: String(row.hotel_room_number || ''),
    serviceLabel: String(row.hotel_service_label || 'Room Service'),
    totalXof: Math.round(Number(row.total_xof || 0)),
    paidXof: Math.round(Number(row.paid_xof || 0)),
    status: String(row.status || ''),
    hotelChargeStatus: String(row.hotel_charge_status || 'CHARGED_TO_ROOM'),
    createdAt: String(row.created_at || ''),
  }));

  const transfersTotalXof = restaurantTransfers.reduce((sum, t) => sum + t.totalXof, 0);
  const restaurantSettledTotalXof = restaurantTransfers
    .filter((t) => t.hotelChargeStatus === 'SETTLED_BY_HOTEL')
    .reduce((sum, t) => sum + t.totalXof, 0);
  const restaurantPendingTotalXof = restaurantTransfers
    .filter((t) => t.hotelChargeStatus !== 'SETTLED_BY_HOTEL')
    .reduce((sum, t) => sum + t.totalXof, 0);

  const suppliers = (supplierRows as Array<Record<string, unknown>>).map(mapSupplier);
  const purchaseOrders = (poRows as Array<Record<string, unknown>>).map(mapPurchaseOrder);
  const totalPayablesXof = purchaseOrders
    .filter((po) => po.status !== 'CANCELLED' && po.status !== 'PAID')
    .reduce((sum, po) => sum + po.balanceDueXof, 0);

  const cashSessions = (cashRows as Array<Record<string, unknown>>).map(mapCashSession);
  const payrollEntries = (payrollRows as Array<Record<string, unknown>>).map(mapPayrollEntry);
  const payrollTotalNetXof = payrollEntries.reduce((sum, p) => sum + p.netXof, 0);

  const b2bInvoices = (b2bRows as Array<Record<string, unknown>>).map(mapB2bInvoice);
  const b2bTotalInvoicedXof = b2bInvoices
    .filter((d) => d.docType === 'INVOICE' && d.status !== 'CANCELLED')
    .reduce((sum, d) => sum + d.totalXof, 0);
  const b2bPendingXof = b2bInvoices
    .filter((d) => d.docType === 'INVOICE' && (d.status === 'ISSUED' || d.status === 'DRAFT'))
    .reduce((sum, d) => sum + Math.max(0, d.totalXof - d.paidXof), 0);

  const openMaintenanceCount = Number((maintRows as { cnt?: string | number } | undefined)?.cnt || 0);
  const lowStockCount = (invRows as Array<Record<string, unknown>>).filter(
    (item) => Number(item.quantity || 0) <= Number(item.min_threshold || 0),
  ).length;

  const auditLogs: HotelAuditEntry[] = (auditRows as Array<Record<string, unknown>>).map((row) => ({
    id: String(row.id),
    action: String(row.action || ''),
    targetType: String(row.target_type || ''),
    targetId: String(row.target_id || ''),
    actorEmail: String(row.actor_email || ''),
    details: String(row.details || ''),
    createdAt: String(row.created_at || ''),
  }));

  return {
    summary,
    hotelOwnRevenueXof,
    restaurantChargedTotalXof: Math.max(restaurantChargedFolioXof, transfersTotalXof),
    restaurantSettledTotalXof,
    restaurantPendingTotalXof,
    restaurantTransfers,
    suppliers,
    purchaseOrders,
    totalPayablesXof,
    cashSessions,
    payrollEntries,
    payrollTotalNetXof,
    b2bInvoices,
    b2bTotalInvoicedXof,
    b2bPendingXof,
    guests,
    companies,
    openMaintenanceCount,
    lowStockCount,
    auditLogs,
  };
}

// =========================================================================
// FOURNISSEURS HÔTEL (ISOLÉS)
// =========================================================================

export async function createHotelSupplier(
  rid: string,
  auth: AuthContext,
  input: {
    name: string;
    category?: HotelExpenseCategory;
    contactName?: string;
    phone?: string;
    email?: string;
    taxId?: string;
    notes?: string;
    active?: boolean;
  },
): Promise<HotelSupplier> {
  assertTenantId(rid);
  const now = new Date().toISOString();
  const id = newId('hsup');
  const record = {
    id,
    restaurant_id: rid,
    name: input.name.trim(),
    category: input.category || 'OTHER',
    contact_name: (input.contactName || '').trim(),
    phone: (input.phone || '').trim(),
    email: (input.email || '').trim(),
    tax_id: (input.taxId || '').trim(),
    notes: (input.notes || '').trim(),
    active: input.active === false ? 0 : 1,
    created_at: now,
    updated_at: now,
  };
  await withTransaction(async (trx) => {
    await trx('hotel_suppliers').insert(record);
    await recordAudit(trx, {
      actorUserId: auth.userId,
      actorEmail: auth.email,
      actorRole: auth.role,
      restaurantId: rid,
      action: 'HOTEL_SUPPLIER_CREATED',
      targetType: 'HOTEL_SUPPLIER',
      targetId: id,
      details: record.name,
    });
  });
  broadcastRestaurantEvent(rid, 'hotel:updated', { scope: 'finance', id });
  return mapSupplier(record);
}

export async function updateHotelSupplier(
  rid: string,
  auth: AuthContext,
  id: string,
  input: Partial<{
    name: string;
    category: HotelExpenseCategory;
    contactName: string;
    phone: string;
    email: string;
    taxId: string;
    notes: string;
    active: boolean;
  }>,
): Promise<HotelSupplier> {
  assertTenantId(rid);
  const updated = await withTransaction(async (trx) => {
    const existing = (await trx('hotel_suppliers')
      .where({ id, restaurant_id: rid })
      .first()) as Record<string, unknown> | undefined;
    if (!existing) throw new AppError(404, 'Fournisseur hôtel introuvable.');
    const patch: Record<string, unknown> = { updated_at: new Date().toISOString() };
    if (input.name !== undefined) patch.name = input.name.trim();
    if (input.category !== undefined) patch.category = input.category;
    if (input.contactName !== undefined) patch.contact_name = input.contactName.trim();
    if (input.phone !== undefined) patch.phone = input.phone.trim();
    if (input.email !== undefined) patch.email = input.email.trim();
    if (input.taxId !== undefined) patch.tax_id = input.taxId.trim();
    if (input.notes !== undefined) patch.notes = input.notes.trim();
    if (input.active !== undefined) patch.active = input.active ? 1 : 0;

    await trx('hotel_suppliers').where({ id, restaurant_id: rid }).update(patch);
    await recordAudit(trx, {
      actorUserId: auth.userId,
      actorEmail: auth.email,
      actorRole: auth.role,
      restaurantId: rid,
      action: 'HOTEL_SUPPLIER_UPDATED',
      targetType: 'HOTEL_SUPPLIER',
      targetId: id,
      details: String(patch.name || existing.name),
    });
    return (await trx('hotel_suppliers')
      .where({ id, restaurant_id: rid })
      .first()) as Record<string, unknown>;
  });
  broadcastRestaurantEvent(rid, 'hotel:updated', { scope: 'finance', id });
  return mapSupplier(updated);
}

export async function deleteHotelSupplier(rid: string, auth: AuthContext, id: string): Promise<void> {
  assertTenantId(rid);
  await withTransaction(async (trx) => {
    const existing = (await trx('hotel_suppliers')
      .where({ id, restaurant_id: rid })
      .first()) as Record<string, unknown> | undefined;
    if (!existing) throw new AppError(404, 'Fournisseur hôtel introuvable.');
    await trx('hotel_suppliers').where({ id, restaurant_id: rid }).delete();
    await recordAudit(trx, {
      actorUserId: auth.userId,
      actorEmail: auth.email,
      actorRole: auth.role,
      restaurantId: rid,
      action: 'HOTEL_SUPPLIER_DELETED',
      targetType: 'HOTEL_SUPPLIER',
      targetId: id,
      details: String(existing.name),
    });
  });
  broadcastRestaurantEvent(rid, 'hotel:updated', { scope: 'finance', id });
}

// =========================================================================
// BONS DE COMMANDE / ACHATS HÔTEL (ISOLÉS)
// =========================================================================

export async function createHotelPurchaseOrder(
  rid: string,
  auth: AuthContext,
  input: {
    supplierId?: string | null;
    reference?: string;
    description: string;
    amountXof: number;
    paidXof?: number;
    status?: HotelPurchaseOrderStatus;
    orderDate: string;
    notes?: string;
  },
): Promise<HotelPurchaseOrder> {
  assertTenantId(rid);
  const now = new Date().toISOString();
  const id = newId('hpo');
  const amountXof = Math.max(0, Math.round(input.amountXof));
  const paidXof = Math.min(amountXof, Math.max(0, Math.round(input.paidXof || 0)));
  const reference =
    (input.reference || '').trim() ||
    `BCH-${input.orderDate.replace(/-/g, '')}-${crypto.randomInt(100, 999)}`;
  const status: HotelPurchaseOrderStatus =
    input.status || (paidXof >= amountXof && amountXof > 0 ? 'PAID' : paidXof > 0 ? 'PARTIAL' : 'ORDERED');

  const record = {
    id,
    restaurant_id: rid,
    supplier_id: input.supplierId || null,
    reference,
    description: input.description.trim(),
    amount_xof: amountXof,
    paid_xof: paidXof,
    status,
    order_date: input.orderDate,
    notes: (input.notes || '').trim(),
    created_at: now,
    updated_at: now,
  };

  await withTransaction(async (trx) => {
    if (record.supplier_id) {
      const sup = await trx('hotel_suppliers')
        .where({ id: record.supplier_id, restaurant_id: rid })
        .first();
      if (!sup) throw new AppError(404, 'Fournisseur hôtel introuvable.');
    }
    await trx('hotel_purchase_orders').insert(record);
    await recordAudit(trx, {
      actorUserId: auth.userId,
      actorEmail: auth.email,
      actorRole: auth.role,
      restaurantId: rid,
      action: 'HOTEL_PO_CREATED',
      targetType: 'HOTEL_PO',
      targetId: id,
      details: `${reference}: ${record.description} (${amountXof} XOF)`,
    });
  });

  broadcastRestaurantEvent(rid, 'hotel:updated', { scope: 'finance', id });
  const row = (await withTransaction((trx) =>
    trx('hotel_purchase_orders as po')
      .leftJoin('hotel_suppliers as sup', 'sup.id', 'po.supplier_id')
      .where('po.id', id)
      .andWhere('po.restaurant_id', rid)
      .select('po.*', 'sup.name as supplier_name')
      .first(),
  )) as Record<string, unknown>;
  return mapPurchaseOrder(row);
}

export async function updateHotelPurchaseOrder(
  rid: string,
  auth: AuthContext,
  id: string,
  input: Partial<{
    supplierId: string | null;
    reference: string;
    description: string;
    amountXof: number;
    paidXof: number;
    status: HotelPurchaseOrderStatus;
    orderDate: string;
    notes: string;
  }>,
): Promise<HotelPurchaseOrder> {
  assertTenantId(rid);
  const updated = await withTransaction(async (trx) => {
    const existing = (await trx('hotel_purchase_orders')
      .where({ id, restaurant_id: rid })
      .first()) as Record<string, unknown> | undefined;
    if (!existing) throw new AppError(404, 'Bon de commande hôtel introuvable.');

    const patch: Record<string, unknown> = { updated_at: new Date().toISOString() };
    if (input.supplierId !== undefined) {
      if (input.supplierId) {
        const sup = await trx('hotel_suppliers')
          .where({ id: input.supplierId, restaurant_id: rid })
          .first();
        if (!sup) throw new AppError(404, 'Fournisseur hôtel introuvable.');
      }
      patch.supplier_id = input.supplierId || null;
    }
    if (input.reference !== undefined) patch.reference = input.reference.trim();
    if (input.description !== undefined) patch.description = input.description.trim();
    if (input.amountXof !== undefined) patch.amount_xof = Math.max(0, Math.round(input.amountXof));
    if (input.paidXof !== undefined) patch.paid_xof = Math.max(0, Math.round(input.paidXof));
    if (input.status !== undefined) patch.status = input.status;
    if (input.orderDate !== undefined) patch.order_date = input.orderDate;
    if (input.notes !== undefined) patch.notes = input.notes.trim();

    await trx('hotel_purchase_orders').where({ id, restaurant_id: rid }).update(patch);
    await recordAudit(trx, {
      actorUserId: auth.userId,
      actorEmail: auth.email,
      actorRole: auth.role,
      restaurantId: rid,
      action: 'HOTEL_PO_UPDATED',
      targetType: 'HOTEL_PO',
      targetId: id,
      details: String(patch.reference || existing.reference),
    });
    return (await trx('hotel_purchase_orders as po')
      .leftJoin('hotel_suppliers as sup', 'sup.id', 'po.supplier_id')
      .where('po.id', id)
      .andWhere('po.restaurant_id', rid)
      .select('po.*', 'sup.name as supplier_name')
      .first()) as Record<string, unknown>;
  });
  broadcastRestaurantEvent(rid, 'hotel:updated', { scope: 'finance', id });
  return mapPurchaseOrder(updated);
}

export async function deleteHotelPurchaseOrder(rid: string, auth: AuthContext, id: string): Promise<void> {
  assertTenantId(rid);
  await withTransaction(async (trx) => {
    const existing = (await trx('hotel_purchase_orders')
      .where({ id, restaurant_id: rid })
      .first()) as Record<string, unknown> | undefined;
    if (!existing) throw new AppError(404, 'Bon de commande hôtel introuvable.');
    await trx('hotel_purchase_orders').where({ id, restaurant_id: rid }).delete();
    await recordAudit(trx, {
      actorUserId: auth.userId,
      actorEmail: auth.email,
      actorRole: auth.role,
      restaurantId: rid,
      action: 'HOTEL_PO_DELETED',
      targetType: 'HOTEL_PO',
      targetId: id,
      details: String(existing.reference),
    });
  });
  broadcastRestaurantEvent(rid, 'hotel:updated', { scope: 'finance', id });
}

// =========================================================================
// CAISSES RÉCEPTION HÔTEL (ISOLÉES DES CAISSES POS RESTAURANT)
// =========================================================================

export async function openHotelCashSession(
  rid: string,
  auth: AuthContext,
  input: { openingFloatXof: number; notes?: string },
): Promise<HotelCashSession> {
  assertTenantId(rid);
  const now = new Date().toISOString();
  const id = newId('hcs');

  const record = await withTransaction(async (trx) => {
    const open = await trx('hotel_cash_sessions')
      .where({ restaurant_id: rid, status: 'OPEN' })
      .first();
    if (open) {
      throw new AppError(409, 'Une caisse réception hôtel est déjà ouverte.');
    }
    const row = {
      id,
      restaurant_id: rid,
      opened_by_name: auth.email,
      closed_by_name: '',
      opening_float_xof: Math.max(0, Math.round(input.openingFloatXof)),
      expected_cash_xof: Math.max(0, Math.round(input.openingFloatXof)),
      counted_cash_xof: null,
      variance_xof: 0,
      status: 'OPEN',
      notes: (input.notes || '').trim(),
      opened_at: now,
      closed_at: null,
    };
    await trx('hotel_cash_sessions').insert(row);
    await recordAudit(trx, {
      actorUserId: auth.userId,
      actorEmail: auth.email,
      actorRole: auth.role,
      restaurantId: rid,
      action: 'HOTEL_CASH_OPENED',
      targetType: 'HOTEL_CASH_SESSION',
      targetId: id,
      details: `Fond initial: ${row.opening_float_xof} XOF`,
    });
    return row;
  });
  broadcastRestaurantEvent(rid, 'hotel:updated', { scope: 'finance', id });
  return mapCashSession(record);
}

export async function closeHotelCashSession(
  rid: string,
  auth: AuthContext,
  id: string,
  input: { countedCashXof: number; notes?: string },
): Promise<HotelCashSession> {
  assertTenantId(rid);
  const now = new Date().toISOString();
  const updated = await withTransaction(async (trx) => {
    const session = (await trx('hotel_cash_sessions')
      .where({ id, restaurant_id: rid })
      .first()) as Record<string, unknown> | undefined;
    if (!session) throw new AppError(404, 'Session de caisse hôtel introuvable.');
    if (String(session.status) === 'CLOSED') {
      throw new AppError(409, 'Cette caisse réception est déjà clôturée.');
    }

    const cashCollectedRow = await trx('hotel_payments')
      .where({ restaurant_id: rid, method: 'CASH' })
      .andWhere('created_at', '>=', String(session.opened_at))
      .andWhere('created_at', '<=', now)
      .sum<{ total: string | number | null }[]>('amount_xof as total')
      .first();

    const openingFloat = Math.round(Number(session.opening_float_xof || 0));
    const cashCollected = Math.round(Number(cashCollectedRow?.total || 0));
    const expectedCash = openingFloat + cashCollected;
    const countedCash = Math.max(0, Math.round(input.countedCashXof));
    const variance = countedCash - expectedCash;

    const patch = {
      closed_by_name: auth.email,
      expected_cash_xof: expectedCash,
      counted_cash_xof: countedCash,
      variance_xof: variance,
      status: 'CLOSED',
      notes: input.notes !== undefined ? input.notes.trim() : String(session.notes || ''),
      closed_at: now,
    };

    await trx('hotel_cash_sessions').where({ id, restaurant_id: rid }).update(patch);
    await recordAudit(trx, {
      actorUserId: auth.userId,
      actorEmail: auth.email,
      actorRole: auth.role,
      restaurantId: rid,
      action: 'HOTEL_CASH_CLOSED',
      targetType: 'HOTEL_CASH_SESSION',
      targetId: id,
      details: `Attendu: ${expectedCash} XOF · Compté: ${countedCash} XOF · Écart: ${variance} XOF`,
    });
    return (await trx('hotel_cash_sessions')
      .where({ id, restaurant_id: rid })
      .first()) as Record<string, unknown>;
  });
  broadcastRestaurantEvent(rid, 'hotel:updated', { scope: 'finance', id });
  return mapCashSession(updated);
}

export async function getHotelCashierWorkspace(rid: string) {
  assertTenantId(rid);
  return withTransaction(async (trx) => {
    const [openSessionRow, recentClosedRows, openOrderRows, recentPaymentRows] =
      await Promise.all([
        trx('hotel_cash_sessions')
          .where({ restaurant_id: rid, status: 'OPEN' })
          .orderBy('opened_at', 'desc')
          .first() as Promise<Record<string, unknown> | undefined>,
        trx('hotel_cash_sessions')
          .where({ restaurant_id: rid, status: 'CLOSED' })
          .orderBy('closed_at', 'desc')
          .limit(5) as Promise<Array<Record<string, unknown>>>,
        trx('orders')
          .where({ restaurant_id: rid })
          .whereNull('hotel_stay_id')
          .whereNotIn('status', ['CANCELLED'])
          .andWhereRaw('total_xof > paid_xof')
          .orderBy('created_at', 'desc')
          .limit(40)
          .select(
            'id',
            'order_number',
            'customer_name',
            'order_type',
            'status',
            'total_xof',
            'paid_xof',
            'notes',
            'created_at',
          ) as Promise<Array<Record<string, unknown>>>,
        trx('hotel_payments as p')
          .leftJoin('hotel_stays as s', 's.id', 'p.stay_id')
          .leftJoin('hotel_rooms as r', 'r.id', 's.room_id')
          .where('p.restaurant_id', rid)
          .orderBy('p.created_at', 'desc')
          .limit(25)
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
          ) as Promise<Array<Record<string, unknown>>>,
      ]);

    let openSession: (HotelCashSession & {
      cashCollectedXof: number;
      paymentsCount: number;
      paymentsByMethod: Record<string, number>;
      totalCollectedXof: number;
    }) | null = null;

    if (openSessionRow) {
      const base = mapCashSession(openSessionRow);
      const shiftPayments = (await trx('hotel_payments')
        .where({ restaurant_id: rid })
        .andWhere('created_at', '>=', base.openedAt)
        .select('method', 'amount_xof')) as Array<{
        method: string;
        amount_xof: number | string;
    }>;

    const paymentsByMethod: Record<string, number> = {
      CASH: 0,
      WAVE: 0,
      ORANGE_MONEY: 0,
      MTN_MOMO: 0,
      CARD: 0,
    };
    let totalCollectedXof = 0;
    for (const row of shiftPayments) {
      const m = String(row.method || 'CASH');
      const amt = Math.round(Number(row.amount_xof || 0));
      paymentsByMethod[m] = (paymentsByMethod[m] || 0) + amt;
      totalCollectedXof += amt;
    }
    const cashCollectedXof = paymentsByMethod.CASH || 0;
    openSession = {
      ...base,
      expectedCashXof: base.openingFloatXof + cashCollectedXof,
      cashCollectedXof,
      totalCollectedXof,
      paymentsCount: shiftPayments.length,
      paymentsByMethod,
    };
  }

  return {
    openSession,
    recentClosedSessions: recentClosedRows.map(mapCashSession),
    openRestaurantOrders: openOrderRows.map((o) => {
      const totalXof = Math.round(Number(o.total_xof || 0));
      const paidXof = Math.round(Number(o.paid_xof || 0));
      return {
        id: String(o.id),
        orderNumber: String(o.order_number || o.id),
        customerName: String(o.customer_name || 'Client salle'),
        type: String(o.order_type || 'DINE_IN'),
        status: String(o.status || 'OPEN'),
        totalXof,
        paidXof,
        remainingXof: Math.max(0, totalXof - paidXof),
        notes: String(o.notes || ''),
        createdAt: String(o.created_at || ''),
      };
    }),
    recentPayments: recentPaymentRows.map((p) => ({
      id: String(p.id),
      stayId: String(p.stay_id),
      stayReference: String(p.stay_reference || ''),
      guestName: String(p.guest_name || ''),
      roomNumber: String(p.room_number || ''),
      amountXof: Math.round(Number(p.amount_xof || 0)),
      method: String(p.method || 'CASH'),
      reference: String(p.reference || ''),
      notes: String(p.notes || ''),
      createdAt: String(p.created_at || ''),
    })),
  };
  });
}

// =========================================================================
// PERSONNEL & RÉMUNÉRATIONS HÔTEL (ISOLÉS)
// =========================================================================

export async function createHotelPayrollEntry(
  rid: string,
  auth: AuthContext,
  input: {
    employeeId?: string | null;
    staffName: string;
    roleLabel?: string;
    periodMonth: string;
    baseSalaryXof: number;
    bonusXof?: number;
    deductionXof?: number;
    status?: 'DRAFT' | 'PAID';
    paymentMethod?: string;
    notes?: string;
  },
): Promise<HotelPayrollEntry> {
  assertTenantId(rid);
  const now = new Date().toISOString();
  const id = newId('hpr');
  const baseSalaryXof = Math.max(0, Math.round(input.baseSalaryXof));
  const bonusXof = Math.max(0, Math.round(input.bonusXof || 0));
  const deductionXof = Math.max(0, Math.round(input.deductionXof || 0));
  const netXof = Math.max(0, baseSalaryXof + bonusXof - deductionXof);
  const status = input.status === 'PAID' ? 'PAID' : 'DRAFT';
  const cleanEmployeeId = input.employeeId ? String(input.employeeId).trim() : null;

  const created = await withTransaction(async (trx) => {
    let resolvedName = input.staffName.trim();
    let resolvedRole = (input.roleLabel || 'Réception').trim();
    if (cleanEmployeeId) {
      const emp = (await trx('hotel_employees')
        .where({ id: cleanEmployeeId, restaurant_id: rid })
        .first()) as Record<string, unknown> | undefined;
      if (!emp) {
        throw new AppError(404, 'Collaborateur hôtel introuvable.');
      }
      if (!resolvedName) resolvedName = String(emp.full_name || '');
      if (!input.roleLabel) resolvedRole = String(emp.job_title || 'Réception');
    }

    const record = {
      id,
      restaurant_id: rid,
      employee_id: cleanEmployeeId,
      staff_name: resolvedName,
      role_label: resolvedRole,
      period_month: input.periodMonth,
      base_salary_xof: baseSalaryXof,
      bonus_xof: bonusXof,
      deduction_xof: deductionXof,
      net_xof: netXof,
      status,
      payment_method: (input.paymentMethod || 'TRANSFER').trim(),
      paid_at: status === 'PAID' ? now : null,
      notes: (input.notes || '').trim(),
      created_at: now,
      updated_at: now,
    };

    await trx('hotel_payroll_entries').insert(record);
    await recordAudit(trx, {
      actorUserId: auth.userId,
      actorEmail: auth.email,
      actorRole: auth.role,
      restaurantId: rid,
      action: 'HOTEL_PAYROLL_CREATED',
      targetType: 'HOTEL_PAYROLL',
      targetId: id,
      details: `${record.staff_name} (${record.period_month}) · Net: ${netXof} XOF`,
    });
    return record;
  });

  broadcastRestaurantEvent(rid, 'hotel:updated', { scope: 'finance', id });
  return mapPayrollEntry(created);
}

export async function updateHotelPayrollEntry(
  rid: string,
  auth: AuthContext,
  id: string,
  input: Partial<{
    staffName: string;
    roleLabel: string;
    periodMonth: string;
    baseSalaryXof: number;
    bonusXof: number;
    deductionXof: number;
    status: 'DRAFT' | 'PAID';
    paymentMethod: string;
    notes: string;
  }>,
): Promise<HotelPayrollEntry> {
  assertTenantId(rid);
  const updated = await withTransaction(async (trx) => {
    const existing = (await trx('hotel_payroll_entries')
      .where({ id, restaurant_id: rid })
      .first()) as Record<string, unknown> | undefined;
    if (!existing) throw new AppError(404, 'Fiche de paie hôtel introuvable.');

    const baseSalary = input.baseSalaryXof !== undefined ? Math.max(0, Math.round(input.baseSalaryXof)) : Math.round(Number(existing.base_salary_xof || 0));
    const bonus = input.bonusXof !== undefined ? Math.max(0, Math.round(input.bonusXof)) : Math.round(Number(existing.bonus_xof || 0));
    const deduction = input.deductionXof !== undefined ? Math.max(0, Math.round(input.deductionXof)) : Math.round(Number(existing.deduction_xof || 0));
    const netXof = Math.max(0, baseSalary + bonus - deduction);
    const nextStatus = input.status || (String(existing.status) === 'PAID' ? 'PAID' : 'DRAFT');

    const patch: Record<string, unknown> = {
      base_salary_xof: baseSalary,
      bonus_xof: bonus,
      deduction_xof: deduction,
      net_xof: netXof,
      status: nextStatus,
      updated_at: new Date().toISOString(),
    };
    if (input.staffName !== undefined) patch.staff_name = input.staffName.trim();
    if (input.roleLabel !== undefined) patch.role_label = input.roleLabel.trim();
    if (input.periodMonth !== undefined) patch.period_month = input.periodMonth;
    if (input.paymentMethod !== undefined) patch.payment_method = input.paymentMethod.trim();
    if (input.notes !== undefined) patch.notes = input.notes.trim();
    if (nextStatus === 'PAID' && !existing.paid_at) patch.paid_at = new Date().toISOString();

    await trx('hotel_payroll_entries').where({ id, restaurant_id: rid }).update(patch);
    await recordAudit(trx, {
      actorUserId: auth.userId,
      actorEmail: auth.email,
      actorRole: auth.role,
      restaurantId: rid,
      action: 'HOTEL_PAYROLL_UPDATED',
      targetType: 'HOTEL_PAYROLL',
      targetId: id,
      details: `${String(patch.staff_name || existing.staff_name)} · Net: ${netXof} XOF (${nextStatus})`,
    });
    return (await trx('hotel_payroll_entries')
      .where({ id, restaurant_id: rid })
      .first()) as Record<string, unknown>;
  });

  broadcastRestaurantEvent(rid, 'hotel:updated', { scope: 'finance', id });
  return mapPayrollEntry(updated);
}

export async function deleteHotelPayrollEntry(rid: string, auth: AuthContext, id: string): Promise<void> {
  assertTenantId(rid);
  await withTransaction(async (trx) => {
    const existing = (await trx('hotel_payroll_entries')
      .where({ id, restaurant_id: rid })
      .first()) as Record<string, unknown> | undefined;
    if (!existing) throw new AppError(404, 'Fiche de paie hôtel introuvable.');
    await trx('hotel_payroll_entries').where({ id, restaurant_id: rid }).delete();
    await recordAudit(trx, {
      actorUserId: auth.userId,
      actorEmail: auth.email,
      actorRole: auth.role,
      restaurantId: rid,
      action: 'HOTEL_PAYROLL_DELETED',
      targetType: 'HOTEL_PAYROLL',
      targetId: id,
      details: String(existing.staff_name),
    });
  });
  broadcastRestaurantEvent(rid, 'hotel:updated', { scope: 'finance', id });
}

// =========================================================================
// FACTURES B2B, PROFORMAS & FNE HÔTEL (ISOLÉES)
// =========================================================================

export async function createHotelB2bInvoice(
  rid: string,
  auth: AuthContext,
  input: {
    companyId?: string | null;
    stayId?: string | null;
    docType?: HotelB2bDocType;
    clientName: string;
    clientCompany?: string;
    clientTaxId?: string;
    clientEmail?: string;
    clientPhone?: string;
    taxRatePercent?: number;
    cityTaxXof?: number;
    paidXof?: number;
    status?: HotelB2bDocStatus;
    fneReference?: string;
    dueDate?: string;
    lines: HotelB2bInvoiceLine[];
    notes?: string;
  },
): Promise<HotelB2bInvoice> {
  assertTenantId(rid);
  const now = new Date().toISOString();
  const id = newId('hb2b');
  const docType: HotelB2bDocType = input.docType || 'INVOICE';
  const prefix = docType === 'PROFORMA' ? 'PRO-HTL' : docType === 'CREDIT_NOTE' ? 'AVO-HTL' : 'FAC-HTL';
  const docNumber = `${prefix}-${now.slice(2, 10).replace(/-/g, '')}-${crypto.randomInt(1000, 9999)}`;

  const cleanLines = input.lines.map((l) => ({
    description: l.description.trim(),
    quantity: Math.max(1, Math.round(l.quantity)),
    unitPriceXof: Math.max(0, Math.round(l.unitPriceXof)),
  }));
  const subtotalXof = cleanLines.reduce((sum, l) => sum + l.quantity * l.unitPriceXof, 0);
  const taxRatePercent = Math.max(0, Number(input.taxRatePercent ?? 18));
  const taxXof = Math.round((subtotalXof * taxRatePercent) / 100);
  const cityTaxXof = Math.max(0, Math.round(input.cityTaxXof || 0));
  const totalXof = subtotalXof + taxXof + cityTaxXof;
  const paidXof = Math.min(totalXof, Math.max(0, Math.round(input.paidXof || 0)));

  const record = {
    id,
    restaurant_id: rid,
    company_id: input.companyId || null,
    stay_id: input.stayId || null,
    doc_number: docNumber,
    doc_type: docType,
    client_name: input.clientName.trim(),
    client_company: (input.clientCompany || '').trim(),
    client_tax_id: (input.clientTaxId || '').trim(),
    client_email: (input.clientEmail || '').trim(),
    client_phone: (input.clientPhone || '').trim(),
    subtotal_xof: subtotalXof,
    tax_rate_percent: taxRatePercent,
    tax_xof: taxXof,
    city_tax_xof: cityTaxXof,
    total_xof: totalXof,
    paid_xof: paidXof,
    status: input.status || (paidXof >= totalXof && totalXof > 0 ? 'PAID' : 'ISSUED'),
    fne_reference: (input.fneReference || '').trim(),
    due_date: (input.dueDate || '').trim(),
    lines_json: JSON.stringify(cleanLines),
    notes: (input.notes || '').trim(),
    created_at: now,
    updated_at: now,
  };

  await withTransaction(async (trx) => {
    await trx('hotel_b2b_invoices').insert(record);
    await recordAudit(trx, {
      actorUserId: auth.userId,
      actorEmail: auth.email,
      actorRole: auth.role,
      restaurantId: rid,
      action: 'HOTEL_B2B_INVOICE_CREATED',
      targetType: 'HOTEL_B2B_INVOICE',
      targetId: id,
      details: `${docNumber} · ${record.client_company || record.client_name} (${totalXof} XOF)`,
    });
  });

  broadcastRestaurantEvent(rid, 'hotel:updated', { scope: 'finance', id });
  return mapB2bInvoice(record);
}

export async function updateHotelB2bInvoice(
  rid: string,
  auth: AuthContext,
  id: string,
  input: Partial<{
    status: HotelB2bDocStatus;
    paidXof: number;
    fneReference: string;
    dueDate: string;
    notes: string;
  }>,
): Promise<HotelB2bInvoice> {
  assertTenantId(rid);
  const updated = await withTransaction(async (trx) => {
    const existing = (await trx('hotel_b2b_invoices')
      .where({ id, restaurant_id: rid })
      .first()) as Record<string, unknown> | undefined;
    if (!existing) throw new AppError(404, 'Document B2B hôtel introuvable.');
    const patch: Record<string, unknown> = { updated_at: new Date().toISOString() };
    if (input.status !== undefined) patch.status = input.status;
    if (input.paidXof !== undefined) patch.paid_xof = Math.max(0, Math.round(input.paidXof));
    if (input.fneReference !== undefined) patch.fne_reference = input.fneReference.trim();
    if (input.dueDate !== undefined) patch.due_date = input.dueDate.trim();
    if (input.notes !== undefined) patch.notes = input.notes.trim();

    await trx('hotel_b2b_invoices').where({ id, restaurant_id: rid }).update(patch);
    await recordAudit(trx, {
      actorUserId: auth.userId,
      actorEmail: auth.email,
      actorRole: auth.role,
      restaurantId: rid,
      action: 'HOTEL_B2B_INVOICE_UPDATED',
      targetType: 'HOTEL_B2B_INVOICE',
      targetId: id,
      details: `${String(existing.doc_number)} (${String(patch.status || existing.status)})`,
    });
    return (await trx('hotel_b2b_invoices')
      .where({ id, restaurant_id: rid })
      .first()) as Record<string, unknown>;
  });
  broadcastRestaurantEvent(rid, 'hotel:updated', { scope: 'finance', id });
  return mapB2bInvoice(updated);
}

export async function deleteHotelB2bInvoice(rid: string, auth: AuthContext, id: string): Promise<void> {
  assertTenantId(rid);
  await withTransaction(async (trx) => {
    const existing = (await trx('hotel_b2b_invoices')
      .where({ id, restaurant_id: rid })
      .first()) as Record<string, unknown> | undefined;
    if (!existing) throw new AppError(404, 'Document B2B hôtel introuvable.');
    await trx('hotel_b2b_invoices').where({ id, restaurant_id: rid }).delete();
    await recordAudit(trx, {
      actorUserId: auth.userId,
      actorEmail: auth.email,
      actorRole: auth.role,
      restaurantId: rid,
      action: 'HOTEL_B2B_INVOICE_DELETED',
      targetType: 'HOTEL_B2B_INVOICE',
      targetId: id,
      details: String(existing.doc_number),
    });
  });
  broadcastRestaurantEvent(rid, 'hotel:updated', { scope: 'finance', id });
}
