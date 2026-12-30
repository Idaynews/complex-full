import crypto from 'node:crypto';
import type { Knex } from 'knex';
import { generateId, getKnex, withTransaction } from '../../../db.ts';
import { type AuthContext, recordAudit } from '../../../auth.ts';
import { AppError } from '../../errors.ts';
import { assertTenantId, parseDateFilter } from '../shared.ts';
import { autoPostOperationalSourceInTx } from '../accountingService.ts';
import type {
  ControlAnomaly,
  CustomerCreditTransaction,
  FinancialSettings,
  ManagementOverview,
  PayrollEntry,
  ProfitabilityMetrics,
  Role,
  Supplier,
  SupplierPayment,
  TreasuryAccount,
  TreasuryAccountType,
  TreasuryMovement,
} from '../../../../types/index.ts';

import { applyTreasuryMovementUnsafeTx, ensureDefaultTreasuryAccountsTx, recordTreasuryMovementTx, resolveDefaultWalletCodeForMethod } from './treasury.ts';

export async function listSuppliersAndPayments(rid: string) {
  assertTenantId(rid);
  const conn = getKnex();

  const [supplierRows, poRows, paymentRows, directPaymentRows] = await Promise.all([
    conn('suppliers').select('*').where('restaurant_id', rid).orderBy('name', 'asc'),
    conn('purchase_orders').select('*').where('restaurant_id', rid).orderBy('created_at', 'desc'),
    conn('supplier_payments as sp')
      .leftJoin('purchase_orders as po', 'po.id', 'sp.purchase_order_id')
      .leftJoin('treasury_accounts as ta', 'ta.id', 'sp.treasury_account_id')
      .select('sp.*', 'po.po_number', 'ta.label as account_label')
      .where('sp.restaurant_id', rid)
      .orderBy('sp.paid_at', 'desc')
      .limit(120),
    conn('supplier_payments')
      .select('supplier_id', 'supplier_name', 'amount_xof')
      .where('restaurant_id', rid)
      .whereNull('purchase_order_id'),
  ]);

  const bySupplierId = new Map<string, { billed: number; paid: number; poCount: number }>();
  const bySupplierName = new Map<string, { billed: number; paid: number; poCount: number }>();

  for (const po of poRows as Array<Record<string, unknown>>) {
    if (po.status !== 'RECEIVED') continue;
    const cost = Math.max(0, Number(po.total_cost_xof || 0));
    const paid = Math.max(0, Number(po.paid_amount_xof || 0));
    const sid = po.supplier_id ? String(po.supplier_id) : '';
    const sName = String(po.supplier_name || '').trim().toLowerCase();
    if (sid) {
      const cur = bySupplierId.get(sid) || { billed: 0, paid: 0, poCount: 0 };
      cur.billed += cost;
      cur.paid += paid;
      cur.poCount += 1;
      bySupplierId.set(sid, cur);
    } else if (sName) {
      const cur = bySupplierName.get(sName) || { billed: 0, paid: 0, poCount: 0 };
      cur.billed += cost;
      cur.paid += paid;
      cur.poCount += 1;
      bySupplierName.set(sName, cur);
    }
  }

  // Include direct supplier payments (without purchase_order_id) in supplier balance & totals
  for (const dp of directPaymentRows as Array<Record<string, unknown>>) {
    const amount = Math.max(0, Number(dp.amount_xof || 0));
    if (amount <= 0) continue;
    const sid = dp.supplier_id ? String(dp.supplier_id) : '';
    const sName = String(dp.supplier_name || '').trim().toLowerCase();
    if (sid) {
      const cur = bySupplierId.get(sid) || { billed: 0, paid: 0, poCount: 0 };
      cur.paid += amount;
      bySupplierId.set(sid, cur);
    } else if (sName) {
      const cur = bySupplierName.get(sName) || { billed: 0, paid: 0, poCount: 0 };
      cur.paid += amount;
      bySupplierName.set(sName, cur);
    }
  }

  const matchedSupplierIds = new Set<string>();
  const matchedSupplierNames = new Set<string>();

  const suppliers: Supplier[] = (supplierRows as Array<Record<string, unknown>>).map((r) => {
    const id = String(r.id);
    const nameKey = String(r.name || '').trim().toLowerCase();
    matchedSupplierIds.add(id);
    if (nameKey) matchedSupplierNames.add(nameKey);
    const s1 = bySupplierId.get(id);
    const s2 = bySupplierName.get(nameKey);
    const billed = (s1?.billed || 0) + (s2?.billed || 0);
    const paid = (s1?.paid || 0) + (s2?.paid || 0);
    const poCount = (s1?.poCount || 0) + (s2?.poCount || 0);
    return {
      id,
      restaurantId: String(r.restaurant_id),
      name: String(r.name),
      contactName: String(r.contact_name || ''),
      phone: String(r.phone || ''),
      email: String(r.email || ''),
      address: String(r.address || ''),
      taxId: String(r.tax_id || ''),
      category: String(r.category || 'ALIMENTAIRE'),
      paymentTermsDays: Number(r.payment_terms_days ?? 15),
      notes: String(r.notes || ''),
      active: Boolean(Number(r.active ?? 1)),
      totalBilledXof: billed,
      totalPaidXof: paid,
      balanceDueXof: Math.max(0, billed - paid),
      poCount,
      createdAt: String(r.created_at),
      updatedAt: String(r.updated_at),
    };
  });

  // Also include net balances for ad-hoc suppliers without a directory record
  let unlinkedPayablesXof = 0;
  for (const [sid, agg] of bySupplierId.entries()) {
    if (!matchedSupplierIds.has(sid)) {
      unlinkedPayablesXof += Math.max(0, agg.billed - agg.paid);
    }
  }
  for (const [sName, agg] of bySupplierName.entries()) {
    if (!matchedSupplierNames.has(sName)) {
      unlinkedPayablesXof += Math.max(0, agg.billed - agg.paid);
    }
  }

  const supplierPayments: SupplierPayment[] = (paymentRows as Array<Record<string, unknown>>).map((r) => ({
    id: String(r.id),
    restaurantId: String(r.restaurant_id),
    supplierId: r.supplier_id ? String(r.supplier_id) : null,
    purchaseOrderId: r.purchase_order_id ? String(r.purchase_order_id) : null,
    poNumber: r.po_number ? String(r.po_number) : null,
    supplierName: String(r.supplier_name || ''),
    treasuryAccountId: r.treasury_account_id ? String(r.treasury_account_id) : null,
    accountLabel: r.account_label ? String(r.account_label) : null,
    paymentMethod: String(r.payment_method || 'CASH'),
    amountXof: Number(r.amount_xof || 0),
    reference: String(r.reference || ''),
    notes: String(r.notes || ''),
    paidAt: String(r.paid_at),
    createdAt: String(r.created_at),
  }));

  const unpaidPurchaseOrders = (poRows as Array<Record<string, unknown>>)
    .filter((po) => po.status === 'RECEIVED' && Number(po.paid_amount_xof || 0) < Number(po.total_cost_xof || 0))
    .map((po) => ({
      id: String(po.id),
      poNumber: String(po.po_number),
      supplierId: po.supplier_id ? String(po.supplier_id) : null,
      supplierName: String(po.supplier_name),
      totalCostXof: Number(po.total_cost_xof || 0),
      paidAmountXof: Number(po.paid_amount_xof || 0),
      remainingXof: Math.max(0, Number(po.total_cost_xof || 0) - Number(po.paid_amount_xof || 0)),
      dueDate: po.due_date ? String(po.due_date) : null,
      receivedAt: po.received_at ? String(po.received_at) : null,
    }));

  const totalPayablesXof =
    suppliers.reduce((s, sup) => s + sup.balanceDueXof, 0) + unlinkedPayablesXof;

  return {
    suppliers,
    supplierPayments,
    unpaidPurchaseOrders,
    totalPayablesXof,
  };
}

export async function createSupplier(auth: AuthContext, body: Record<string, unknown>) {
  const rid = auth.restaurantId!;
  assertTenantId(rid);
  const name = typeof body.name === 'string' ? body.name.trim() : '';
  if (name.length < 2) throw new AppError(400, 'Nom du fournisseur requis (min. 2 caractères).');

  return withTransaction(async (trx) => {
    const restRow = (await trx('restaurants')
      .select('default_supplier_terms_days')
      .where('id', rid)
      .first()) as { default_supplier_terms_days?: number | null } | undefined;
    const defaultTerms = Number(restRow?.default_supplier_terms_days ?? 15);
    const id = generateId('sup');
    const now = new Date().toISOString();

    await trx('suppliers').insert({
      id,
      restaurant_id: rid,
      name: name.slice(0, 140),
      contact_name: String(body.contactName || '').trim().slice(0, 120),
      phone: String(body.phone || '').trim().slice(0, 40),
      email: String(body.email || '').trim().slice(0, 160),
      address: String(body.address || '').trim().slice(0, 240),
      tax_id: String(body.taxId || '').trim().slice(0, 80),
      category: String(body.category || 'ALIMENTAIRE').trim().slice(0, 60),
      payment_terms_days: Number.isFinite(Number(body.paymentTermsDays))
        ? Math.max(0, Math.min(365, Math.round(Number(body.paymentTermsDays))))
        : defaultTerms,
      notes: String(body.notes || '').trim().slice(0, 500),
      active: 1,
      created_at: now,
      updated_at: now,
    });

    await recordAudit(trx, {
      actorUserId: auth.userId,
      actorEmail: auth.email,
      actorRole: auth.role,
      restaurantId: rid,
      action: 'SUPPLIER_CREATED',
      targetType: 'SUPPLIER',
      targetId: id,
      details: name,
    });

    return { id, name };
  });
}

export async function updateSupplier(auth: AuthContext, id: string, body: Record<string, unknown>) {
  const rid = auth.restaurantId!;
  assertTenantId(rid);
  return withTransaction(async (trx) => {
    const existing = await trx('suppliers').select('id').where({ id, restaurant_id: rid }).first();
    if (!existing) throw new AppError(404, 'Fournisseur introuvable.');
    const patch: Record<string, unknown> = { updated_at: new Date().toISOString() };
    if (typeof body.name === 'string' && body.name.trim().length >= 2) patch.name = body.name.trim().slice(0, 140);
    if (typeof body.contactName === 'string') patch.contact_name = body.contactName.trim().slice(0, 120);
    if (typeof body.phone === 'string') patch.phone = body.phone.trim().slice(0, 40);
    if (typeof body.email === 'string') patch.email = body.email.trim().slice(0, 160);
    if (typeof body.address === 'string') patch.address = body.address.trim().slice(0, 240);
    if (typeof body.taxId === 'string') patch.tax_id = body.taxId.trim().slice(0, 80);
    if (typeof body.category === 'string' && body.category.trim()) patch.category = body.category.trim().slice(0, 60);
    if (body.paymentTermsDays !== undefined && Number.isFinite(Number(body.paymentTermsDays))) {
      patch.payment_terms_days = Math.max(0, Math.min(365, Math.round(Number(body.paymentTermsDays))));
    }
    if (typeof body.notes === 'string') patch.notes = body.notes.trim().slice(0, 500);
    if (typeof body.active === 'boolean') patch.active = body.active ? 1 : 0;

    await trx('suppliers').where({ id, restaurant_id: rid }).update(patch);
    return { ok: true };
  });
}

export async function recordSupplierPayment(auth: AuthContext, body: Record<string, unknown>) {
  const rid = auth.restaurantId!;
  assertTenantId(rid);
  const purchaseOrderId = typeof body.purchaseOrderId === 'string' && body.purchaseOrderId.trim() ? body.purchaseOrderId.trim() : null;
  const supplierIdInput = typeof body.supplierId === 'string' && body.supplierId.trim() ? body.supplierId.trim() : null;
  const treasuryAccountId = typeof body.treasuryAccountId === 'string' && body.treasuryAccountId.trim() ? body.treasuryAccountId.trim() : null;
  const paymentMethod = typeof body.paymentMethod === 'string' && body.paymentMethod.trim() ? body.paymentMethod.trim().toUpperCase() : 'CASH';
  const amountXof = Math.round(Number(body.amountXof || 0));
  const reference = typeof body.reference === 'string' ? body.reference.trim() : '';
  const notes = typeof body.notes === 'string' ? body.notes.trim() : '';
  const paidAt =
    typeof body.paidAt === 'string' && /^\d{4}-\d{2}-\d{2}/.test(body.paidAt.trim())
      ? body.paidAt.trim().slice(0, 10)
      : new Date().toISOString().slice(0, 10);

  if (!Number.isFinite(amountXof) || amountXof <= 0) {
    throw new AppError(400, 'Montant de règlement fournisseur positif requis.');
  }

  return withTransaction(async (trx) => {
    let resolvedSupplierId = supplierIdInput;
    let resolvedSupplierName = typeof body.supplierName === 'string' ? body.supplierName.trim() : '';
    let poNumber = '';

    if (purchaseOrderId) {
      const po = (await trx('purchase_orders')
        .select('id', 'po_number', 'supplier_id', 'supplier_name', 'status', 'total_cost_xof', 'paid_amount_xof')
        .where({ id: purchaseOrderId, restaurant_id: rid })
        .first()) as Record<string, unknown> | undefined;
      if (!po) throw new AppError(404, 'Bon de commande fournisseur introuvable.');
      if (po.status !== 'RECEIVED') {
        throw new AppError(409, 'Seul un bon de commande réceptionné peut faire l’objet d’un règlement.');
      }
      const totalCost = Math.max(0, Number(po.total_cost_xof || 0));
      const alreadyPaid = Math.max(0, Number(po.paid_amount_xof || 0));
      const remaining = Math.max(0, totalCost - alreadyPaid);
      if (remaining <= 0) throw new AppError(409, 'Ce bon de commande est déjà intégralement réglé.');
      if (amountXof > remaining) {
        throw new AppError(400, `Le montant dépasse le solde fournisseur restant (${remaining} FCFA).`);
      }

      const nextPaid = alreadyPaid + amountXof;
      const nextPayStatus = nextPaid >= totalCost ? 'PAID' : 'PARTIAL';
      await trx('purchase_orders')
        .where({ id: purchaseOrderId, restaurant_id: rid })
        .update({
          paid_amount_xof: nextPaid,
          payment_status: nextPayStatus,
          updated_at: new Date().toISOString(),
        });

      poNumber = String(po.po_number);
      resolvedSupplierId = po.supplier_id ? String(po.supplier_id) : resolvedSupplierId;
      resolvedSupplierName = String(po.supplier_name || resolvedSupplierName);

      // Mark shadow PO expense as PAID when fully settled
      if (nextPayStatus === 'PAID') {
        await trx('expenses')
          .where({ restaurant_id: rid, purchase_order_id: purchaseOrderId })
          .update({ status: 'PAID' });
      }
    } else if (resolvedSupplierId) {
      const sup = (await trx('suppliers')
        .select('id', 'name')
        .where({ id: resolvedSupplierId, restaurant_id: rid })
        .first()) as { id: string; name: string } | undefined;
      if (!sup) throw new AppError(404, 'Fournisseur introuvable.');
      resolvedSupplierName = sup.name;
    }

    if (!resolvedSupplierName) {
      throw new AppError(400, 'Fournisseur ou bon de commande requis.');
    }

    const spId = generateId('spay');
    const { accountId } = await recordTreasuryMovementTx(
      {
        rid,
        treasuryAccountId,
        paymentMethod,
        direction: 'OUT',
        amountXof,
        category: 'SUPPLIER_PAYMENT',
        label: poNumber
          ? `Règlement ${resolvedSupplierName} (${poNumber})`
          : `Règlement fournisseur ${resolvedSupplierName}`,
        reference: reference || poNumber,
        sourceType: 'SUPPLIER_PAYMENT',
        sourceId: spId,
        createdByUserId: auth.userId,
        movementDate: paidAt,
      },
      trx,
    );

    const now = new Date().toISOString();
    await trx('supplier_payments').insert({
      id: spId,
      restaurant_id: rid,
      supplier_id: resolvedSupplierId,
      purchase_order_id: purchaseOrderId,
      supplier_name: resolvedSupplierName,
      treasury_account_id: accountId,
      payment_method: paymentMethod,
      amount_xof: amountXof,
      reference: reference.slice(0, 80),
      notes: notes.slice(0, 500),
      paid_at: paidAt,
      created_by_user_id: auth.userId,
      created_at: now,
    });

    await autoPostOperationalSourceInTx(
      { rid, actorUserId: auth.userId, sourceType: 'SUPPLIER_PAYMENT', sourceId: spId },
      trx,
    );

    await recordAudit(trx, {
      actorUserId: auth.userId,
      actorEmail: auth.email,
      actorRole: auth.role,
      restaurantId: rid,
      action: 'SUPPLIER_PAYMENT_RECORDED',
      targetType: 'SUPPLIER_PAYMENT',
      targetId: spId,
      details: `${resolvedSupplierName} · ${amountXof} FCFA${poNumber ? ` (${poNumber})` : ''}`,
    });

    return { id: spId, amountXof, supplierName: resolvedSupplierName };
  });
}

// ── 3. PAYROLL & COMPENSATION ────────────────────────────────────────────────

export async function listPayroll(rid: string, periodMonthRaw?: unknown) {
  assertTenantId(rid);
  const periodMonth =
    typeof periodMonthRaw === 'string' && /^\d{4}-\d{2}$/.test(periodMonthRaw.trim())
      ? periodMonthRaw.trim()
      : new Date().toISOString().slice(0, 7);

  const conn = getKnex();
  const [entryRows, memberRows] = await Promise.all([
    conn('payroll_entries')
      .select('*')
      .where({ restaurant_id: rid, period_month: periodMonth })
      .orderBy('staff_name', 'asc'),
    conn('restaurant_members as rm')
      .join('users as u', 'u.id', 'rm.user_id')
      .select(
        'rm.id',
        'rm.user_id as userId',
        'u.full_name as fullName',
        'rm.role',
        'rm.status',
        conn.raw("COALESCE(rm.employment_type, 'SALARIED') as \"employmentType\""),
        conn.raw('COALESCE(rm.base_salary_xof, 0) as "baseSalaryXof"'),
        conn.raw('COALESCE(rm.hourly_rate_xof, 0) as "hourlyRateXof"'),
        conn.raw('COALESCE(rm.default_bonus_xof, 0) as "defaultBonusXof"'),
      )
      .where({ 'rm.restaurant_id': rid, 'rm.status': 'ACTIVE' })
      .orderBy('u.full_name', 'asc'),
  ]);

  const entries: PayrollEntry[] = (entryRows as Array<Record<string, unknown>>).map((r) => ({
    id: String(r.id),
    restaurantId: String(r.restaurant_id),
    memberId: r.member_id ? String(r.member_id) : null,
    userId: String(r.user_id),
    staffName: String(r.staff_name),
    role: String(r.role) as Role,
    periodMonth: String(r.period_month),
    workedHours: Number(r.worked_hours || 0),
    baseAmountXof: Number(r.base_amount_xof || 0),
    hoursAmountXof: Number(r.hours_amount_xof || 0),
    bonusXof: Number(r.bonus_xof || 0),
    advanceDeductionXof: Number(r.advance_deduction_xof || 0),
    otherDeductionXof: Number(r.other_deduction_xof || 0),
    netAmountXof: Number(r.net_amount_xof || 0),
    status: (r.status === 'PAID' ? 'PAID' : r.status === 'APPROVED' ? 'APPROVED' : 'DRAFT') as
      | 'DRAFT'
      | 'APPROVED'
      | 'PAID',
    treasuryAccountId: r.treasury_account_id ? String(r.treasury_account_id) : null,
    paymentMethod: String(r.payment_method || 'CASH'),
    paidAt: r.paid_at ? String(r.paid_at) : null,
    notes: String(r.notes || ''),
    createdAt: String(r.created_at),
    updatedAt: String(r.updated_at),
  }));

  const staffCompensation = (memberRows as Array<Record<string, unknown>>).map((m) => ({
    ...m,
    employmentType:
      m.employmentType === 'MONTHLY' ? 'SALARIED' : String(m.employmentType || 'SALARIED'),
  }));

  return {
    periodMonth,
    entries,
    staffCompensation,
    summary: {
      totalGrossXof: entries.reduce((s, e) => s + e.baseAmountXof + e.hoursAmountXof + e.bonusXof, 0),
      totalDeductionsXof: entries.reduce((s, e) => s + e.advanceDeductionXof + e.otherDeductionXof, 0),
      totalNetXof: entries.reduce((s, e) => s + e.netAmountXof, 0),
      totalPaidXof: entries.filter((e) => e.status === 'PAID').reduce((s, e) => s + e.netAmountXof, 0),
      totalHours: Math.round(entries.reduce((s, e) => s + e.workedHours, 0) * 100) / 100,
    },
  };
}

export async function generatePayrollForMonth(auth: AuthContext, periodMonthRaw: unknown) {
  const rid = auth.restaurantId!;
  assertTenantId(rid);
  const periodMonth =
    typeof periodMonthRaw === 'string' && /^\d{4}-\d{2}$/.test(periodMonthRaw.trim())
      ? periodMonthRaw.trim()
      : new Date().toISOString().slice(0, 7);

  return withTransaction(async (trx) => {
    const restRow = (await trx('restaurants')
      .select('payroll_overtime_multiplier')
      .where('id', rid)
      .first()) as { payroll_overtime_multiplier?: number | null } | undefined;
    const overtimeMult = Math.max(1, Number(restRow?.payroll_overtime_multiplier ?? 1.25));

    const members = (await trx('restaurant_members as rm')
      .join('users as u', 'u.id', 'rm.user_id')
      .select(
        'rm.id',
        'rm.user_id',
        'u.full_name',
        'rm.role',
        'rm.employment_type',
        'rm.base_salary_xof',
        'rm.hourly_rate_xof',
        'rm.default_bonus_xof',
      )
      .where({ 'rm.restaurant_id': rid, 'rm.status': 'ACTIVE' })) as Array<Record<string, unknown>>;

    const clockRows = (await trx('staff_time_clocks')
      .select('user_id', trx.raw('COALESCE(SUM(duration_minutes), 0) as total_mins'))
      .where('restaurant_id', rid)
      .whereNotNull('clock_out_at')
      .whereRaw('substr(clock_in_at, 1, 7) = ?', [periodMonth])
      .groupBy('user_id')) as Array<{ user_id: string; total_mins: number | string }>;

    const hoursByUser = new Map<string, number>();
    for (const c of clockRows) {
      hoursByUser.set(String(c.user_id), Math.round((Number(c.total_mins || 0) / 60) * 100) / 100);
    }

    const existingEntries = (await trx('payroll_entries')
      .select('*')
      .where({ restaurant_id: rid, period_month: periodMonth })) as Array<Record<string, unknown>>;
    const existingByUser = new Map(existingEntries.map((e) => [String(e.user_id), e]));

    const now = new Date().toISOString();
    let generatedCount = 0;

    for (const m of members) {
      const userId = String(m.user_id);
      const existing = existingByUser.get(userId);
      if (existing && existing.status !== 'DRAFT') continue;

      const empType = String(m.employment_type || 'SALARIED');
      const workedHours = hoursByUser.get(userId) || 0;
      const baseSalary = Math.max(0, Math.round(Number(m.base_salary_xof || 0)));
      const hourlyRate = Math.max(0, Math.round(Number(m.hourly_rate_xof || 0)));
      const bonus = existing ? Number(existing.bonus_xof || 0) : Math.max(0, Math.round(Number(m.default_bonus_xof || 0)));
      const advDed = existing ? Number(existing.advance_deduction_xof || 0) : 0;
      const otherDed = existing ? Number(existing.other_deduction_xof || 0) : 0;

      const baseAmount = empType === 'HOURLY' ? 0 : baseSalary;
      let hoursAmount = 0;
      if (empType === 'HOURLY' || empType === 'HYBRID') {
        const regularHours = Math.min(workedHours, 173.33);
        const overtimeHours = Math.max(0, workedHours - 173.33);
        hoursAmount = Math.round(regularHours * hourlyRate + overtimeHours * hourlyRate * overtimeMult);
      }

      const netAmount = Math.max(0, baseAmount + hoursAmount + bonus - advDed - otherDed);

      if (existing) {
        await trx('payroll_entries')
          .where({ id: String(existing.id), restaurant_id: rid })
          .update({
            worked_hours: workedHours,
            base_amount_xof: baseAmount,
            hours_amount_xof: hoursAmount,
            net_amount_xof: netAmount,
            updated_at: now,
          });
      } else {
        await trx('payroll_entries').insert({
          id: generateId('payr'),
          restaurant_id: rid,
          member_id: String(m.id),
          user_id: userId,
          staff_name: String(m.full_name),
          role: String(m.role),
          period_month: periodMonth,
          worked_hours: workedHours,
          base_amount_xof: baseAmount,
          hours_amount_xof: hoursAmount,
          bonus_xof: bonus,
          advance_deduction_xof: advDed,
          other_deduction_xof: otherDed,
          net_amount_xof: netAmount,
          status: 'DRAFT',
          treasury_account_id: null,
          payment_method: 'CASH',
          paid_at: null,
          notes: '',
          created_by_user_id: auth.userId,
          created_at: now,
          updated_at: now,
        });
      }
      generatedCount += 1;
    }

    await recordAudit(trx, {
      actorUserId: auth.userId,
      actorEmail: auth.email,
      actorRole: auth.role,
      restaurantId: rid,
      action: 'PAYROLL_GENERATED',
      targetType: 'PAYROLL',
      targetId: periodMonth,
      details: `${generatedCount} fiche(s) calculée(s) pour ${periodMonth}`,
    });

    return { periodMonth, generatedCount };
  });
}

export async function updatePayrollEntry(auth: AuthContext, entryId: string, body: Record<string, unknown>) {
  const rid = auth.restaurantId!;
  assertTenantId(rid);
  return withTransaction(async (trx) => {
    const existing = (await trx('payroll_entries')
      .select('*')
      .where({ id: entryId, restaurant_id: rid })
      .first()) as Record<string, unknown> | undefined;
    if (!existing) throw new AppError(404, 'Fiche de paie introuvable.');
    if (existing.status === 'PAID') {
      throw new AppError(409, 'Une fiche de paie déjà versée ne peut plus être modifiée.');
    }

    const baseAmount =
      body.baseAmountXof !== undefined ? Math.max(0, Math.round(Number(body.baseAmountXof))) : Number(existing.base_amount_xof || 0);
    const hoursAmount =
      body.hoursAmountXof !== undefined ? Math.max(0, Math.round(Number(body.hoursAmountXof))) : Number(existing.hours_amount_xof || 0);
    const bonus = body.bonusXof !== undefined ? Math.max(0, Math.round(Number(body.bonusXof))) : Number(existing.bonus_xof || 0);
    const advDed =
      body.advanceDeductionXof !== undefined
        ? Math.max(0, Math.round(Number(body.advanceDeductionXof)))
        : Number(existing.advance_deduction_xof || 0);
    const otherDed =
      body.otherDeductionXof !== undefined
        ? Math.max(0, Math.round(Number(body.otherDeductionXof)))
        : Number(existing.other_deduction_xof || 0);
    const netAmount = Math.max(0, baseAmount + hoursAmount + bonus - advDed - otherDed);
    const nextStatus = body.status === 'APPROVED' ? 'APPROVED' : body.status === 'DRAFT' ? 'DRAFT' : String(existing.status);
    const notes = typeof body.notes === 'string' ? body.notes.trim().slice(0, 500) : String(existing.notes || '');

    await trx('payroll_entries')
      .where({ id: entryId, restaurant_id: rid })
      .update({
        base_amount_xof: baseAmount,
        hours_amount_xof: hoursAmount,
        bonus_xof: bonus,
        advance_deduction_xof: advDed,
        other_deduction_xof: otherDed,
        net_amount_xof: netAmount,
        status: nextStatus,
        notes,
        updated_at: new Date().toISOString(),
      });

    return { ok: true, netAmountXof: netAmount, status: nextStatus };
  });
}

export async function payPayrollEntry(auth: AuthContext, entryId: string, body: Record<string, unknown>) {
  const rid = auth.restaurantId!;
  assertTenantId(rid);
  const treasuryAccountId = typeof body.treasuryAccountId === 'string' && body.treasuryAccountId.trim() ? body.treasuryAccountId.trim() : null;
  const paymentMethod = typeof body.paymentMethod === 'string' && body.paymentMethod.trim() ? body.paymentMethod.trim().toUpperCase() : 'CASH';

  return withTransaction(async (trx) => {
    const entry = (await trx('payroll_entries')
      .select('*')
      .where({ id: entryId, restaurant_id: rid })
      .first()) as Record<string, unknown> | undefined;
    if (!entry) throw new AppError(404, 'Fiche de paie introuvable.');
    if (entry.status === 'PAID') throw new AppError(409, 'Ce salaire a déjà été payé.');

    const netAmount = Math.max(0, Math.round(Number(entry.net_amount_xof || 0)));
    if (netAmount <= 0) throw new AppError(400, 'Le net à payer doit être supérieur à 0 FCFA.');

    const paidAt = new Date().toISOString();
    const { accountId } = await recordTreasuryMovementTx(
      {
        rid,
        treasuryAccountId,
        paymentMethod,
        direction: 'OUT',
        amountXof: netAmount,
        category: 'PAYROLL',
        label: `Salaire ${String(entry.staff_name)} (${String(entry.period_month)})`,
        reference: `PAIE-${String(entry.period_month)}`,
        sourceType: 'PAYROLL',
        sourceId: entryId,
        createdByUserId: auth.userId,
        movementDate: paidAt.slice(0, 10),
      },
      trx,
    );

    const updated = await trx('payroll_entries')
      .where({ id: entryId, restaurant_id: rid })
      .whereNot('status', 'PAID')
      .update({
        status: 'PAID',
        treasury_account_id: accountId,
        payment_method: paymentMethod,
        paid_at: paidAt,
        updated_at: paidAt,
      });
    if (updated === 0) throw new AppError(409, 'Ce salaire a déjà été payé.');

    await autoPostOperationalSourceInTx(
      { rid, actorUserId: auth.userId, sourceType: 'PAYROLL', sourceId: entryId },
      trx,
    );

    await recordAudit(trx, {
      actorUserId: auth.userId,
      actorEmail: auth.email,
      actorRole: auth.role,
      restaurantId: rid,
      action: 'PAYROLL_PAID',
      targetType: 'PAYROLL',
      targetId: entryId,
      details: `${String(entry.staff_name)} (${String(entry.period_month)}) · ${netAmount} FCFA`,
    });

    return { ok: true, id: entryId, netAmountXof: netAmount, paidAt };
  });
}

// ── 4. CUSTOMER CREDITS / ARDOISES ───────────────────────────────────────────
