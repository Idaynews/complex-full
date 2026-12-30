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

import { applyTreasuryMovementUnsafeTx, ensureDefaultTreasuryAccountsTx, mapTreasuryMovementRow, recordTreasuryMovementTx, resolveDefaultWalletCodeForMethod } from './treasury.ts';

export async function listCustomerCredits(rid: string) {
  assertTenantId(rid);
  const conn = getKnex();
  const [customersRaw, txRaw] = await Promise.all([
    conn('customers')
      .select(
        'id',
        'restaurant_id as restaurantId',
        'full_name as fullName',
        'phone',
        'email',
        'loyalty_points as loyaltyPoints',
        'total_spent_xof as totalSpentXof',
        'visits_count as visitsCount',
        conn.raw('COALESCE(credit_limit_xof, 50000) as "creditLimitXof"'),
        conn.raw('COALESCE(credit_balance_xof, 0) as "creditBalanceXof"'),
        'preferences',
        'created_at as createdAt',
      )
      .where('restaurant_id', rid)
      .orderBy('credit_balance_xof', 'desc')
      .orderBy('total_spent_xof', 'desc'),
    conn('customer_credit_transactions as t')
      .leftJoin('customers as c', 'c.id', 't.customer_id')
      .select('t.*', 'c.full_name as customer_name')
      .where('t.restaurant_id', rid)
      .orderBy('t.created_at', 'desc')
      .limit(120),
  ]);

  const transactions: CustomerCreditTransaction[] = (txRaw as Array<Record<string, unknown>>).map((r) => ({
    id: String(r.id),
    restaurantId: String(r.restaurant_id),
    customerId: String(r.customer_id),
    customerName: r.customer_name ? String(r.customer_name) : undefined,
    orderId: r.order_id ? String(r.order_id) : null,
    txType: (r.tx_type === 'REPAYMENT' ? 'REPAYMENT' : r.tx_type === 'ADJUSTMENT' ? 'ADJUSTMENT' : 'CHARGE') as
      | 'CHARGE'
      | 'REPAYMENT'
      | 'ADJUSTMENT',
    amountXof: Number(r.amount_xof || 0),
    balanceAfterXof: Number(r.balance_after_xof || 0),
    treasuryAccountId: r.treasury_account_id ? String(r.treasury_account_id) : null,
    paymentMethod: String(r.payment_method || 'CASH'),
    reference: String(r.reference || ''),
    notes: String(r.notes || ''),
    createdByUserId: r.created_by_user_id ? String(r.created_by_user_id) : null,
    createdAt: String(r.created_at),
  }));

  const totalReceivablesXof = (customersRaw as Array<{ creditBalanceXof: number }>).reduce(
    (s, c) => s + Math.max(0, Number(c.creditBalanceXof || 0)),
    0,
  );

  return {
    customers: customersRaw,
    transactions,
    totalReceivablesXof,
  };
}

export async function updateCustomerCreditLimit(
  auth: AuthContext,
  customerId: string,
  creditLimitXof: number,
) {
  const rid = auth.restaurantId!;
  assertTenantId(rid);
  const cleanLimit = Math.max(0, Math.round(Number(creditLimitXof || 0)));
  return withTransaction(async (trx) => {
    const existing = await trx('customers').select('id', 'full_name').where({ id: customerId, restaurant_id: rid }).first();
    if (!existing) throw new AppError(404, 'Client introuvable.');
    await trx('customers').where({ id: customerId, restaurant_id: rid }).update({ credit_limit_xof: cleanLimit });
    await recordAudit(trx, {
      actorUserId: auth.userId,
      actorEmail: auth.email,
      actorRole: auth.role,
      restaurantId: rid,
      action: 'CUSTOMER_CREDIT_LIMIT_UPDATED',
      targetType: 'CUSTOMER',
      targetId: customerId,
      details: `${String(existing.full_name)} -> plafond ${cleanLimit} FCFA`,
    });
    return { ok: true, creditLimitXof: cleanLimit };
  });
}

export async function recordCustomerCreditTx(
  auth: AuthContext,
  customerId: string,
  body: Record<string, unknown>,
) {
  const rid = auth.restaurantId!;
  assertTenantId(rid);
  const txType = body.txType === 'REPAYMENT' ? 'REPAYMENT' : body.txType === 'ADJUSTMENT' ? 'ADJUSTMENT' : 'CHARGE';
  const rawAmount = Math.round(Number(body.amountXof || 0));
  const treasuryAccountId = typeof body.treasuryAccountId === 'string' && body.treasuryAccountId.trim() ? body.treasuryAccountId.trim() : null;
  const paymentMethod = typeof body.paymentMethod === 'string' && body.paymentMethod.trim() ? body.paymentMethod.trim().toUpperCase() : 'CASH';
  const reference = typeof body.reference === 'string' ? body.reference.trim() : '';
  const notes = typeof body.notes === 'string' ? body.notes.trim() : '';
  const orderId = typeof body.orderId === 'string' && body.orderId.trim() ? body.orderId.trim() : null;
  const allowOverLimit = Boolean(body.allowOverLimit);

  if (!Number.isFinite(rawAmount) || rawAmount === 0) {
    throw new AppError(400, 'Montant de crédit / règlement invalide.');
  }
  if (txType !== 'ADJUSTMENT' && rawAmount < 0) {
    throw new AppError(400, 'Montant positif requis.');
  }

  return withTransaction(async (trx) => {
    const customer = (await trx('customers')
      .select('id', 'full_name', 'credit_limit_xof', 'credit_balance_xof')
      .where({ id: customerId, restaurant_id: rid })
      .first()) as Record<string, unknown> | undefined;
    if (!customer) throw new AppError(404, 'Client introuvable.');

    const currentBalance = Math.max(0, Number(customer.credit_balance_xof || 0));
    const creditLimit = Math.max(0, Number(customer.credit_limit_xof ?? 50000));

    let nextBalance = currentBalance;
    if (txType === 'CHARGE') {
      nextBalance = currentBalance + rawAmount;
      if (!allowOverLimit && nextBalance > creditLimit) {
        throw new AppError(
          409,
          `Plafond d’ardoise dépassé (${nextBalance} FCFA > limite ${creditLimit} FCFA).`,
        );
      }
    } else if (txType === 'REPAYMENT') {
      if (rawAmount > currentBalance) {
        throw new AppError(400, `Le règlement (${rawAmount} FCFA) dépasse la dette client (${currentBalance} FCFA).`);
      }
      nextBalance = currentBalance - rawAmount;
    } else {
      if (rawAmount < 0 && currentBalance <= 0) {
        throw new AppError(400, 'Le solde d’ardoise de ce client est déjà à 0 FCFA.');
      }
      nextBalance = Math.max(0, currentBalance + rawAmount);
    }

    const txId = generateId('ctx');
    const now = new Date().toISOString();
    let usedAccountId: string | null = null;

    if (txType === 'REPAYMENT') {
      const mvRes = await recordTreasuryMovementTx(
        {
          rid,
          treasuryAccountId,
          paymentMethod,
          direction: 'IN',
          amountXof: rawAmount,
          category: 'CUSTOMER_CREDIT_REPAYMENT',
          label: `Remboursement ardoise · ${String(customer.full_name)}`,
          reference,
          sourceType: 'CUSTOMER_CREDIT_TX',
          sourceId: txId,
          createdByUserId: auth.userId,
          movementDate: now.slice(0, 10),
        },
        trx,
      );
      usedAccountId = mvRes.accountId;
    }

    await trx('customers')
      .where({ id: customerId, restaurant_id: rid })
      .update({ credit_balance_xof: nextBalance });

    await trx('customer_credit_transactions').insert({
      id: txId,
      restaurant_id: rid,
      customer_id: customerId,
      order_id: orderId,
      tx_type: txType,
      amount_xof: Math.abs(rawAmount),
      balance_after_xof: nextBalance,
      treasury_account_id: usedAccountId,
      payment_method: paymentMethod,
      reference: reference.slice(0, 80),
      notes: notes.slice(0, 500),
      created_by_user_id: auth.userId,
      created_at: now,
    });

    await autoPostOperationalSourceInTx(
      { rid, actorUserId: auth.userId, sourceType: 'CUSTOMER_CREDIT_TX', sourceId: txId },
      trx,
    );

    await recordAudit(trx, {
      actorUserId: auth.userId,
      actorEmail: auth.email,
      actorRole: auth.role,
      restaurantId: rid,
      action: `CUSTOMER_CREDIT_${txType}`,
      targetType: 'CUSTOMER',
      targetId: customerId,
      details: `${String(customer.full_name)} : ${txType} ${rawAmount} FCFA -> solde ${nextBalance} FCFA`,
    });

    return { id: txId, txType, amountXof: Math.abs(rawAmount), balanceAfterXof: nextBalance };
  });
}

// ── 5. UNIFIED OVERVIEW, PROFITABILITY & CONTROLS ────────────────────────────

export async function getControlsAndAnomalies(
  rid: string,
  connArg?: Knex | Knex.Transaction,
): Promise<ControlAnomaly[]> {
  assertTenantId(rid);
  const conn = connArg || getKnex();
  const restRow = (await conn('restaurants')
    .select('cash_variance_tolerance_xof')
    .where('id', rid)
    .first()) as { cash_variance_tolerance_xof?: number | null } | undefined;
  const varianceTolerance = Math.max(0, Number(restRow?.cash_variance_tolerance_xof ?? 1000));
  const todayStr = new Date().toISOString().slice(0, 10);
  const anomalies: ControlAnomaly[] = [];

  // 1. Cash register variances
  const sessions = (await conn('cash_register_sessions')
    .select('id', 'z_number', 'variance_xof', 'closed_at')
    .where({ restaurant_id: rid, status: 'CLOSED' })
    .orderBy('closed_at', 'desc')
    .limit(10)) as Array<Record<string, unknown>>;

  for (const s of sessions) {
    const v = Number(s.variance_xof || 0);
    if (Math.abs(v) > varianceTolerance) {
      anomalies.push({
        id: `ano_reg_${String(s.id)}`,
        severity: Math.abs(v) >= varianceTolerance * 5 ? 'HIGH' : 'MEDIUM',
        category: 'CASH_VARIANCE',
        title: `Écart de caisse sur ${String(s.z_number)}`,
        description: `Écart détecté de ${v > 0 ? `+${v}` : v} FCFA (tolérance : ${varianceTolerance} FCFA).`,
        amountXof: Math.abs(v),
        targetSection: 'register',
        detectedAt: String(s.closed_at || new Date().toISOString()),
      });
    }
  }

  // 2. Inventory shrinkage & negative stocks
  const negStocks = (await conn('stocks')
    .select('id', 'name', 'quantity', 'unit')
    .where('restaurant_id', rid)
    .andWhere('quantity', '<', 0)) as Array<Record<string, unknown>>;
  if (negStocks.length > 0) {
    anomalies.push({
      id: 'ano_neg_stocks',
      severity: 'HIGH',
      category: 'STOCK_SHRINKAGE',
      title: `${negStocks.length} article(s) en stock négatif`,
      description: `Articles désynchronisés : ${negStocks.slice(0, 3).map((s) => `${String(s.name)} (${Number(s.quantity)} ${String(s.unit)})`).join(', ')}.`,
      targetSection: 'stocks',
      detectedAt: new Date().toISOString(),
    });
  }

  const invCounts = (await conn('inventory_counts')
    .select('id', 'title', 'total_variance_xof', 'created_at')
    .where('restaurant_id', rid)
    .orderBy('created_at', 'desc')
    .limit(5)) as Array<Record<string, unknown>>;
  for (const ic of invCounts) {
    const val = Number(ic.total_variance_xof || 0);
    if (val < -2000) {
      anomalies.push({
        id: `ano_inv_${String(ic.id)}`,
        severity: val < -25000 ? 'HIGH' : 'MEDIUM',
        category: 'STOCK_SHRINKAGE',
        title: `Démarque d'inventaire (${String(ic.title)})`,
        description: `Perte valorisée de ${Math.abs(val).toLocaleString('fr-FR')} FCFA constatée au comptage physique.`,
        amountXof: Math.abs(val),
        targetSection: 'stocks',
        detectedAt: String(ic.created_at),
      });
    }
  }

  // 3. Overdue supplier POs
  const unpaidPos = (await conn('purchase_orders')
    .select('id', 'po_number', 'supplier_name', 'total_cost_xof', 'paid_amount_xof', 'due_date', 'received_at')
    .where({ restaurant_id: rid, status: 'RECEIVED' })
    .whereRaw('COALESCE(paid_amount_xof, 0) < total_cost_xof')) as Array<Record<string, unknown>>;
  for (const po of unpaidPos) {
    const rem = Math.max(0, Number(po.total_cost_xof || 0) - Number(po.paid_amount_xof || 0));
    const due = po.due_date ? String(po.due_date).slice(0, 10) : null;
    if (due && due < todayStr && rem > 0) {
      anomalies.push({
        id: `ano_po_${String(po.id)}`,
        severity: 'MEDIUM',
        category: 'SUPPLIER_OVERDUE',
        title: `Facture fournisseur échue (${String(po.po_number)})`,
        description: `${String(po.supplier_name)} · Solde de ${rem.toLocaleString('fr-FR')} FCFA échu depuis le ${due}.`,
        amountXof: rem,
        targetSection: 'suppliers',
        detectedAt: String(po.received_at || new Date().toISOString()),
      });
    }
  }

  // 4. Customer credit limits
  const creditClients = (await conn('customers')
    .select('id', 'full_name', 'credit_limit_xof', 'credit_balance_xof')
    .where('restaurant_id', rid)
    .andWhere('credit_balance_xof', '>', 0)) as Array<Record<string, unknown>>;
  for (const c of creditClients) {
    const bal = Number(c.credit_balance_xof || 0);
    const lim = Math.max(0, Number(c.credit_limit_xof ?? 50000));
    if (lim > 0 && bal >= lim * 0.9) {
      anomalies.push({
        id: `ano_cred_${String(c.id)}`,
        severity: bal > lim ? 'HIGH' : 'LOW',
        category: 'CUSTOMER_CREDIT',
        title: bal > lim ? `Plafond dépassé : ${String(c.full_name)}` : `Plafond ardoise proche : ${String(c.full_name)}`,
        description: `Encours ${bal.toLocaleString('fr-FR')} FCFA / Plafond ${lim.toLocaleString('fr-FR')} FCFA.`,
        amountXof: bal,
        targetSection: 'customers',
        detectedAt: new Date().toISOString(),
      });
    }
  }

  // 5. Refund / cancellation ratio
  const [salesAgg, refundsAgg] = await Promise.all([
    conn('orders')
      .where('restaurant_id', rid)
      .andWhereNot('status', 'CANCELLED')
      .select(conn.raw('COALESCE(SUM(total_xof), 0) as s'))
      .first() as unknown as Promise<{ s: number | string } | undefined>,
    conn('payment_refunds')
      .where('restaurant_id', rid)
      .select(conn.raw('COALESCE(SUM(amount_xof), 0) as r'))
      .first() as unknown as Promise<{ r: number | string } | undefined>,
  ]);
  const totalSales = Number(salesAgg?.s || 0);
  const totalRefunds = Number(refundsAgg?.r || 0);
  if (totalSales > 0 && totalRefunds / totalSales > 0.05) {
    anomalies.push({
      id: 'ano_refund_rate',
      severity: 'MEDIUM',
      category: 'REFUND_RATE',
      title: `Taux de remboursement élevé (${((totalRefunds / totalSales) * 100).toFixed(1)} %)`,
      description: `${totalRefunds.toLocaleString('fr-FR')} FCFA remboursés sur ${totalSales.toLocaleString('fr-FR')} FCFA encaissés.`,
      amountXof: totalRefunds,
      targetSection: 'register',
      detectedAt: new Date().toISOString(),
    });
  }

  return anomalies;
}

export async function getManagementOverview(
  rid: string,
  query?: { startDate?: unknown; endDate?: unknown },
): Promise<ManagementOverview> {
  assertTenantId(rid);
  const startDate = parseDateFilter(query?.startDate);
  const endDate = parseDateFilter(query?.endDate);

  return withTransaction(async (trx) => {
    const accounts = await ensureDefaultTreasuryAccountsTx(rid, trx);
    const treasuryTotalXof = accounts.reduce((s, a) => s + a.balanceXof, 0);

    const salesQb = trx('orders')
      .where('restaurant_id', rid)
      .andWhereNot('status', 'CANCELLED')
      .select(
        trx.raw('COALESCE(SUM(total_xof), 0) as gross_sales'),
        trx.raw('COUNT(*) as orders_count'),
      );
    if (startDate) salesQb.whereRaw('substr(created_at, 1, 10) >= ?', [startDate]);
    if (endDate) salesQb.whereRaw('substr(created_at, 1, 10) <= ?', [endDate]);
    const salesRow = (await salesQb.first()) as unknown as { gross_sales: number | string; orders_count: number | string } | undefined;

    const refundsQb = trx('payment_refunds')
      .where('restaurant_id', rid)
      .select(trx.raw('COALESCE(SUM(amount_xof), 0) as refunds'));
    if (startDate) refundsQb.whereRaw('substr(created_at, 1, 10) >= ?', [startDate]);
    if (endDate) refundsQb.whereRaw('substr(created_at, 1, 10) <= ?', [endDate]);
    const refundsRow = (await refundsQb.first()) as unknown as { refunds: number | string } | undefined;

    const cogsQb = trx('order_items as oi')
      .join('orders as o', 'o.id', 'oi.order_id')
      .leftJoin('menu_items as mi', 'mi.id', 'oi.menu_item_id')
      .where('o.restaurant_id', rid)
      .andWhereNot('o.status', 'CANCELLED')
      .select(trx.raw('COALESCE(SUM(oi.quantity * COALESCE(oi.cost_price_xof, mi.cost_price_xof, 0)), 0) as cogs'));
    if (startDate) cogsQb.whereRaw('substr(o.created_at, 1, 10) >= ?', [startDate]);
    if (endDate) cogsQb.whereRaw('substr(o.created_at, 1, 10) <= ?', [endDate]);
    const cogsRow = (await cogsQb.first()) as unknown as { cogs: number | string } | undefined;

    const expQb = trx('expenses')
      .select('amount_xof', 'charge_type', 'status', 'purchase_order_id')
      .where('restaurant_id', rid)
      .whereNull('purchase_order_id');
    if (startDate) expQb.whereRaw('substr(expense_date, 1, 10) >= ?', [startDate]);
    if (endDate) expQb.whereRaw('substr(expense_date, 1, 10) <= ?', [endDate]);
    const expRows = (await expQb) as Array<Record<string, unknown>>;

    let operatingExpensesXof = 0;
    let fixedExpensesXof = 0;
    let variableExpensesXof = 0;
    let pendingExpensesXof = 0;
    for (const ex of expRows) {
      const amt = Math.max(0, Number(ex.amount_xof || 0));
      operatingExpensesXof += amt;
      if (String(ex.charge_type || 'VARIABLE').toUpperCase() === 'FIXED') fixedExpensesXof += amt;
      else variableExpensesXof += amt;
      if (String(ex.status || 'PAID').toUpperCase() === 'PENDING') pendingExpensesXof += amt;
    }

    const payQb = trx('payroll_entries')
      .select('net_amount_xof', 'status', 'period_month')
      .where('restaurant_id', rid);
    if (startDate) payQb.andWhere('period_month', '>=', startDate.slice(0, 7));
    if (endDate) payQb.andWhere('period_month', '<=', endDate.slice(0, 7));
    const payRows = (await payQb) as Array<Record<string, unknown>>;
    const payrollCostXof = payRows
      .filter((p) => p.status === 'PAID' || p.status === 'APPROVED')
      .reduce((s, p) => s + Math.max(0, Number(p.net_amount_xof || 0)), 0);
    const payrollPendingXof = payRows
      .filter((p) => p.status !== 'PAID')
      .reduce((s, p) => s + Math.max(0, Number(p.net_amount_xof || 0)), 0);

    const channelQb = trx('orders')
      .where('restaurant_id', rid)
      .andWhereNot('status', 'CANCELLED')
      .select('order_type', trx.raw('COUNT(*) as cnt'), trx.raw('COALESCE(SUM(total_xof), 0) as rev'));
    if (startDate) channelQb.whereRaw('substr(created_at, 1, 10) >= ?', [startDate]);
    if (endDate) channelQb.whereRaw('substr(created_at, 1, 10) <= ?', [endDate]);
    const channelRows = (await channelQb.groupBy('order_type')) as Array<Record<string, unknown>>;

    const itemProfitQb = trx('order_items as oi')
      .join('orders as o', 'o.id', 'oi.order_id')
      .leftJoin('menu_items as mi', 'mi.id', 'oi.menu_item_id')
      .where('o.restaurant_id', rid)
      .andWhereNot('o.status', 'CANCELLED')
      .select(
        'oi.name',
        trx.raw('SUM(oi.quantity) as qty'),
        trx.raw('COALESCE(SUM(oi.line_total_xof), 0) as revenue_xof'),
        trx.raw('COALESCE(SUM(oi.quantity * COALESCE(oi.cost_price_xof, mi.cost_price_xof, 0)), 0) as cost_xof'),
      );
    if (startDate) itemProfitQb.whereRaw('substr(o.created_at, 1, 10) >= ?', [startDate]);
    if (endDate) itemProfitQb.whereRaw('substr(o.created_at, 1, 10) <= ?', [endDate]);
    const itemProfitRows = (await itemProfitQb.groupBy('oi.name').orderBy('revenue_xof', 'desc').limit(12)) as Array<
      Record<string, unknown>
    >;

    const grossSalesXof = Number(salesRow?.gross_sales || 0);
    const ordersCount = Number(salesRow?.orders_count || 0);
    const refundsXof = Number(refundsRow?.refunds || 0);
    const netSalesXof = Math.max(0, grossSalesXof - refundsXof);
    const cogsXof = Number(cogsRow?.cogs || 0);
    const grossMarginXof = netSalesXof - cogsXof;
    const grossMarginPercent = netSalesXof > 0 ? Math.round((grossMarginXof / netSalesXof) * 1000) / 10 : 0;
    const foodCostPercent = netSalesXof > 0 ? Math.round((cogsXof / netSalesXof) * 1000) / 10 : 0;
    const laborCostPercent = netSalesXof > 0 ? Math.round((payrollCostXof / netSalesXof) * 1000) / 10 : 0;
    const primeCostXof = cogsXof + payrollCostXof;
    const primeCostPercent = netSalesXof > 0 ? Math.round((primeCostXof / netSalesXof) * 1000) / 10 : 0;
    const netOperatingProfitXof = netSalesXof - cogsXof - operatingExpensesXof - payrollCostXof;
    const netMarginPercent = netSalesXof > 0 ? Math.round((netOperatingProfitXof / netSalesXof) * 1000) / 10 : 0;

    const totalChanRev = channelRows.reduce((s, r) => s + Number(r.rev || 0), 0);
    const byChannel = channelRows.map((r) => {
      const rev = Number(r.rev || 0);
      return {
        orderType: String(r.order_type || 'DINE_IN'),
        ordersCount: Number(r.cnt || 0),
        revenueXof: rev,
        sharePercent: totalChanRev > 0 ? Math.round((rev / totalChanRev) * 1000) / 10 : 0,
      };
    });

    const topMarginItems = itemProfitRows
      .map((r) => {
        const rev = Number(r.revenue_xof || 0);
        const cost = Number(r.cost_xof || 0);
        const margin = rev - cost;
        return {
          name: String(r.name),
          qty: Number(r.qty || 0),
          revenueXof: rev,
          costXof: cost,
          marginXof: margin,
          marginPercent: rev > 0 ? Math.round((margin / rev) * 1000) / 10 : 0,
        };
      })
      .sort((a, b) => b.marginXof - a.marginXof)
      .slice(0, 8);

    const profitability: ProfitabilityMetrics = {
      grossSalesXof,
      refundsXof,
      netSalesXof,
      cogsXof,
      grossMarginXof,
      grossMarginPercent,
      foodCostPercent,
      payrollCostXof,
      laborCostPercent,
      primeCostXof,
      primeCostPercent,
      operatingExpensesXof,
      fixedExpensesXof,
      variableExpensesXof,
      netOperatingProfitXof,
      netMarginPercent,
      avgTicketXof: ordersCount > 0 ? Math.round(grossSalesXof / ordersCount) : 0,
      ordersCount,
      byChannel,
      topMarginItems,
    };

    const [custRecRow, b2bRecRow, supplierRowsMin, poPayRowsMin, directSpRowsMin, stockValRow, lowStockRow, recentMvRows, anomalies] = await Promise.all([
      trx('customers').where('restaurant_id', rid).select(trx.raw('COALESCE(SUM(credit_balance_xof), 0) as s')).first() as unknown as Promise<{ s: number | string } | undefined>,
      trx('b2b_invoices')
        .where({ restaurant_id: rid, doc_type: 'INVOICE' })
        .whereNotIn('status', ['PAID', 'CANCELLED'])
        .select(trx.raw('COALESCE(SUM(total_ttc_xof), 0) as s'))
        .first() as unknown as Promise<{ s: number | string } | undefined>,
      trx('suppliers').where('restaurant_id', rid).select('id', 'name') as Promise<Array<{ id: string; name: string }>>,
      trx('purchase_orders')
        .where({ restaurant_id: rid, status: 'RECEIVED' })
        .select('supplier_id', 'supplier_name', 'total_cost_xof', 'paid_amount_xof') as Promise<Array<Record<string, unknown>>>,
      trx('supplier_payments')
        .where('restaurant_id', rid)
        .whereNull('purchase_order_id')
        .select('supplier_id', 'supplier_name', 'amount_xof') as Promise<Array<Record<string, unknown>>>,
      trx('stocks')
        .where('restaurant_id', rid)
        .select(trx.raw('COALESCE(SUM(CASE WHEN quantity > 0 THEN quantity * unit_cost_xof ELSE 0 END), 0) as val'))
        .first() as unknown as Promise<{ val: number | string } | undefined>,
      trx('stocks')
        .where('restaurant_id', rid)
        .whereRaw('quantity <= min_threshold')
        .count<{ c: number | string }>('* as c')
        .first(),
      trx('treasury_movements as m')
        .leftJoin('treasury_accounts as a', 'a.id', 'm.treasury_account_id')
        .select('m.*', 'a.code as account_code', 'a.label as account_label')
        .where('m.restaurant_id', rid)
        .orderBy('m.created_at', 'desc')
        .limit(12) as Promise<Array<Record<string, unknown>>>,
      getControlsAndAnomalies(rid, trx),
    ]);

    // Compute exact supplier net payables consistent with listSuppliersAndPayments
    const ovBySupId = new Map<string, { billed: number; paid: number }>();
    const ovBySupName = new Map<string, { billed: number; paid: number }>();
    for (const po of poPayRowsMin) {
      const sid = po.supplier_id ? String(po.supplier_id) : '';
      const sName = String(po.supplier_name || '').trim().toLowerCase();
      const billed = Math.max(0, Number(po.total_cost_xof || 0));
      const paid = Math.max(0, Number(po.paid_amount_xof || 0));
      if (sid) {
        const cur = ovBySupId.get(sid) || { billed: 0, paid: 0 };
        cur.billed += billed;
        cur.paid += paid;
        ovBySupId.set(sid, cur);
      } else if (sName) {
        const cur = ovBySupName.get(sName) || { billed: 0, paid: 0 };
        cur.billed += billed;
        cur.paid += paid;
        ovBySupName.set(sName, cur);
      }
    }
    for (const dp of directSpRowsMin) {
      const sid = dp.supplier_id ? String(dp.supplier_id) : '';
      const sName = String(dp.supplier_name || '').trim().toLowerCase();
      const amt = Math.max(0, Number(dp.amount_xof || 0));
      if (sid) {
        const cur = ovBySupId.get(sid) || { billed: 0, paid: 0 };
        cur.paid += amt;
        ovBySupId.set(sid, cur);
      } else if (sName) {
        const cur = ovBySupName.get(sName) || { billed: 0, paid: 0 };
        cur.paid += amt;
        ovBySupName.set(sName, cur);
      }
    }
    let netSupplierPayablesXof = 0;
    const seenSupIds = new Set<string>();
    const seenSupNames = new Set<string>();
    for (const s of supplierRowsMin) {
      const nameKey = String(s.name || '').trim().toLowerCase();
      seenSupIds.add(s.id);
      if (nameKey) seenSupNames.add(nameKey);
      const b1 = ovBySupId.get(s.id);
      const b2 = ovBySupName.get(nameKey);
      const billed = (b1?.billed || 0) + (b2?.billed || 0);
      const paid = (b1?.paid || 0) + (b2?.paid || 0);
      netSupplierPayablesXof += Math.max(0, billed - paid);
    }
    for (const [sid, agg] of ovBySupId.entries()) {
      if (!seenSupIds.has(sid)) netSupplierPayablesXof += Math.max(0, agg.billed - agg.paid);
    }
    for (const [sName, agg] of ovBySupName.entries()) {
      if (!seenSupNames.has(sName)) netSupplierPayablesXof += Math.max(0, agg.billed - agg.paid);
    }

    const receivablesXof = Number(custRecRow?.s || 0) + Number(b2bRecRow?.s || 0);
    const payablesXof = netSupplierPayablesXof + pendingExpensesXof;

    // Exact count of unsynced operations across all SYSCOHADA sources
    const [
      postedEntriesRows,
      syncOrdersRows,
      syncPaymentsRows,
      syncRefundsRows,
      syncExpensesRows,
      syncActiveExp401Rows,
      syncPoRows,
      syncSpRows,
      syncPayrollRows,
      syncCreditRows,
      syncTransferRows,
      syncB2bRows,
    ] = await Promise.all([
      trx('accounting_entries').where('restaurant_id', rid).whereNot('status', 'REVERSED').whereNotNull('source_id').select('source_type', 'source_id') as Promise<Array<{ source_type: string; source_id: string }>>,
      trx('orders').where('restaurant_id', rid).whereNot('status', 'CANCELLED').andWhere('total_xof', '>', 0).select('id') as Promise<Array<{ id: string }>>,
      trx('payments').where('restaurant_id', rid).whereIn('status', ['PAID', 'PARTIALLY_REFUNDED', 'REFUNDED']).andWhere('amount_xof', '>', 0).select('id') as Promise<Array<{ id: string }>>,
      trx('payment_refunds').where('restaurant_id', rid).andWhere('amount_xof', '>', 0).select('id') as Promise<Array<{ id: string }>>,
      trx('expenses').where('restaurant_id', rid).whereNull('purchase_order_id').andWhere('amount_xof', '>', 0).select('id', 'status') as Promise<Array<{ id: string; status: string }>>,
      trx('accounting_entries as e')
        .join('accounting_entry_lines as l', 'l.entry_id', 'e.id')
        .where({ 'e.restaurant_id': rid, 'e.source_type': 'EXPENSE', 'l.account_code': '401' })
        .whereNot('e.status', 'REVERSED')
        .andWhere('l.credit_xof', '>', 0)
        .select('e.source_id') as Promise<Array<{ source_id: string | null }>>,
      trx('purchase_orders').where({ restaurant_id: rid, status: 'RECEIVED' }).andWhere('total_cost_xof', '>', 0).select('id') as Promise<Array<{ id: string }>>,
      trx('supplier_payments').where('restaurant_id', rid).andWhere('amount_xof', '>', 0).select('id') as Promise<Array<{ id: string }>>,
      trx('payroll_entries').where({ restaurant_id: rid, status: 'PAID' }).andWhere('net_amount_xof', '>', 0).select('id') as Promise<Array<{ id: string }>>,
      trx('customer_credit_transactions')
        .where('restaurant_id', rid)
        .andWhere('amount_xof', '>', 0)
        .select('id', 'tx_type', 'order_id') as Promise<Array<{ id: string; tx_type: string; order_id: string | null }>>,
      trx('treasury_movements')
        .where({ restaurant_id: rid, source_type: 'TRANSFER' })
        .whereNotNull('transfer_pair_id')
        .distinct('transfer_pair_id') as Promise<Array<{ transfer_pair_id: string }>>,
      trx('b2b_invoices')
        .where({ restaurant_id: rid, doc_type: 'INVOICE' })
        .whereNot('status', 'CANCELLED')
        .andWhere('total_ttc_xof', '>', 0)
        .select('id', 'status') as Promise<Array<{ id: string; status: string }>>,
    ]);

    const postedSet = new Set(postedEntriesRows.map((r) => `${r.source_type}::${r.source_id}`));
    const exp401Set = new Set(syncActiveExp401Rows.map((r) => String(r.source_id || '')).filter(Boolean));
    let unsyncedOperationsEstimate = 0;
    for (const r of syncOrdersRows) if (!postedSet.has(`ORDER::${r.id}`)) unsyncedOperationsEstimate += 1;
    for (const r of syncPaymentsRows) if (!postedSet.has(`PAYMENT::${r.id}`)) unsyncedOperationsEstimate += 1;
    for (const r of syncRefundsRows) if (!postedSet.has(`REFUND::${r.id}`)) unsyncedOperationsEstimate += 1;
    for (const r of syncExpensesRows) {
      if (!postedSet.has(`EXPENSE::${r.id}`)) {
        unsyncedOperationsEstimate += 1;
      } else if (
        String(r.status || 'PAID').toUpperCase() === 'PAID' &&
        exp401Set.has(r.id) &&
        !postedSet.has(`EXPENSE_SETTLEMENT::${r.id}`)
      ) {
        unsyncedOperationsEstimate += 1;
      }
    }
    for (const r of syncPoRows) if (!postedSet.has(`PURCHASE_ORDER::${r.id}`)) unsyncedOperationsEstimate += 1;
    for (const r of syncSpRows) if (!postedSet.has(`SUPPLIER_PAYMENT::${r.id}`)) unsyncedOperationsEstimate += 1;
    for (const r of syncPayrollRows) if (!postedSet.has(`PAYROLL::${r.id}`)) unsyncedOperationsEstimate += 1;
    for (const r of syncCreditRows) {
      const syncable =
        r.tx_type === 'REPAYMENT' ||
        r.tx_type === 'ADJUSTMENT' ||
        (r.tx_type === 'CHARGE' && !r.order_id);
      if (syncable && !postedSet.has(`CUSTOMER_CREDIT_TX::${r.id}`)) {
        unsyncedOperationsEstimate += 1;
      }
    }
    for (const r of syncTransferRows) {
      if (!postedSet.has(`TREASURY_TRANSFER::${r.transfer_pair_id}`)) {
        unsyncedOperationsEstimate += 1;
      }
    }
    for (const r of syncB2bRows) {
      if (!postedSet.has(`B2B_INVOICE::${r.id}`)) unsyncedOperationsEstimate += 1;
      if (r.status === 'PAID' && !postedSet.has(`B2B_PAYMENT::${r.id}`)) unsyncedOperationsEstimate += 1;
    }

    return {
      period: { startDate: startDate || null, endDate: endDate || null },
      treasuryTotalXof,
      treasuryAccounts: accounts,
      profitability,
      receivablesXof,
      payablesXof,
      stockValuationXof: Math.round(Number(stockValRow?.val || 0)),
      lowStockCount: Number(lowStockRow?.c || 0),
      pendingExpensesXof,
      payrollPendingXof,
      unsyncedOperationsEstimate,
      anomaliesCount: anomalies.length,
      anomalies,
      recentMovements: recentMvRows.map(mapTreasuryMovementRow),
    };
  });
}

// ── 6. FINANCIAL SETTINGS ────────────────────────────────────────────────────

export async function getFinancialSettings(rid: string): Promise<FinancialSettings> {
  assertTenantId(rid);
  const conn = getKnex();
  const row = (await conn('restaurants')
    .select(
      'auto_accounting_sync',
      'cash_variance_tolerance_xof',
      'default_customer_credit_limit_xof',
      'default_supplier_terms_days',
      'payroll_overtime_multiplier',
      'fiscal_year_start_month',
      'tax_rate_percent',
      'service_fee_percent',
      'payment_mode',
      'payment_provider',
      'fne_enabled',
      'fne_mode',
    )
    .where('id', rid)
    .first()) as Record<string, unknown> | undefined;

  if (!row) throw new AppError(404, 'Établissement introuvable.');
  return {
    autoAccountingSync: Number(row.auto_accounting_sync ?? 1) !== 0,
    cashVarianceToleranceXof: Number(row.cash_variance_tolerance_xof ?? 1000),
    defaultCustomerCreditLimitXof: Number(row.default_customer_credit_limit_xof ?? 50000),
    defaultSupplierTermsDays: Number(row.default_supplier_terms_days ?? 15),
    payrollOvertimeMultiplier: Number(row.payroll_overtime_multiplier ?? 1.25),
    fiscalYearStartMonth: Number(row.fiscal_year_start_month ?? 1),
    taxRatePercent: Number(row.tax_rate_percent ?? 18),
    serviceFeePercent: Number(row.service_fee_percent ?? 0),
    paymentMode: row.payment_mode === 'LIVE' ? 'LIVE' : 'TEST',
    paymentProvider: String(row.payment_provider || 'UNIVERSAL_API'),
    fneEnabled: Boolean(Number(row.fne_enabled || 0)),
    fneMode: row.fne_mode === 'PRODUCTION' ? 'PRODUCTION' : 'SANDBOX',
  };
}

export async function updateFinancialSettings(
  auth: AuthContext,
  body: Record<string, unknown>,
): Promise<FinancialSettings> {
  const rid = auth.restaurantId!;
  assertTenantId(rid);
  const patch: Record<string, unknown> = {};
  if (typeof body.autoAccountingSync === 'boolean') {
    patch.auto_accounting_sync = body.autoAccountingSync ? 1 : 0;
  }
  if (body.cashVarianceToleranceXof !== undefined && Number.isFinite(Number(body.cashVarianceToleranceXof))) {
    patch.cash_variance_tolerance_xof = Math.max(0, Math.round(Number(body.cashVarianceToleranceXof)));
  }
  if (body.defaultCustomerCreditLimitXof !== undefined && Number.isFinite(Number(body.defaultCustomerCreditLimitXof))) {
    patch.default_customer_credit_limit_xof = Math.max(0, Math.round(Number(body.defaultCustomerCreditLimitXof)));
  }
  if (body.defaultSupplierTermsDays !== undefined && Number.isFinite(Number(body.defaultSupplierTermsDays))) {
    patch.default_supplier_terms_days = Math.max(0, Math.min(365, Math.round(Number(body.defaultSupplierTermsDays))));
  }
  if (body.payrollOvertimeMultiplier !== undefined && Number.isFinite(Number(body.payrollOvertimeMultiplier))) {
    patch.payroll_overtime_multiplier = Math.max(1, Math.min(3, Number(body.payrollOvertimeMultiplier)));
  }
  if (body.fiscalYearStartMonth !== undefined && Number.isFinite(Number(body.fiscalYearStartMonth))) {
    patch.fiscal_year_start_month = Math.max(1, Math.min(12, Math.round(Number(body.fiscalYearStartMonth))));
  }
  if (body.taxRatePercent !== undefined && Number.isFinite(Number(body.taxRatePercent))) {
    patch.tax_rate_percent = Math.max(0, Math.min(30, Number(body.taxRatePercent)));
  }
  if (body.serviceFeePercent !== undefined && Number.isFinite(Number(body.serviceFeePercent))) {
    patch.service_fee_percent = Math.max(0, Math.min(25, Number(body.serviceFeePercent)));
  }

  await withTransaction(async (trx) => {
    if (Object.keys(patch).length > 0) {
      await trx('restaurants').where('id', rid).update(patch);
      await recordAudit(trx, {
        actorUserId: auth.userId,
        actorEmail: auth.email,
        actorRole: auth.role,
        restaurantId: rid,
        action: 'FINANCIAL_SETTINGS_UPDATED',
        targetType: 'RESTAURANT',
        targetId: rid,
        details: JSON.stringify(patch),
      });
    }
  });

  return getFinancialSettings(rid);
}
