import type { Knex } from 'knex';
import { withTransaction, generateId } from '../../../db.ts';
import { withTenantTransaction } from '../../../knex.ts';
import { type AuthContext, recordAudit } from '../../../auth.ts';
import { restaurantRepository } from '../../../repositories/restaurantRepository.ts';
import { AppError } from '../../errors.ts';
import { assertTenantId, escapeCsvCell, parseDateFilter } from '../shared.ts';
import type {
  AccountingAccount,
  AccountingCategory,
  AccountingEntry,
  AccountingEntryLine,
  AccountingIncomeStatement,
  AccountingJournalCode,
  AccountingLedgerMovement,
  AccountingTrialBalanceRow,
} from '../../../../types/index.ts';

import { ensureDefaultChartOfAccounts, normalizeAccountingScope, postExpenseRowInTx, postJournalEntryTx, resolveCustomerCreditAdjustmentDirectionTx, resolveExpenseAccountCode, resolvePaymentTreasuryCode, resolveTreasurySyscohadaCode, reverseAccountingEntriesBySourceTx, syncHotelOperationsToAccountingTx, type InternalLineInput } from './coreAndHotelSync.ts';

export async function autoPostOperationalSourceInTx(
  params: {
    rid: string;
    actorUserId: string | null;
    sourceType:
      | 'ORDER'
      | 'PAYMENT'
      | 'REFUND'
      | 'EXPENSE'
      | 'EXPENSE_SETTLEMENT'
      | 'PURCHASE_ORDER'
      | 'SUPPLIER_PAYMENT'
      | 'PAYROLL'
      | 'CUSTOMER_CREDIT_TX'
      | 'TREASURY_TRANSFER'
      | 'B2B_INVOICE'
      | 'B2B_PAYMENT'
      | 'RESERVATION_DEPOSIT';
    sourceId: string;
  },
  trx: Knex | Knex.Transaction,
): Promise<boolean> {
  const { rid, actorUserId, sourceType, sourceId } = params;
  if (!sourceId) return false;

  const restRow = (await trx('restaurants')
    .select('auto_accounting_sync')
    .where('id', rid)
    .first()) as { auto_accounting_sync?: number | null } | undefined;
  if (Number(restRow?.auto_accounting_sync ?? 1) === 0) {
    return false;
  }

  const already = await trx('accounting_entries')
    .select('id')
    .where({ restaurant_id: rid, source_type: sourceType, source_id: sourceId })
    .whereNot('status', 'REVERSED')
    .first();
  if (already) return false;

  const accounts = await ensureDefaultChartOfAccounts(rid, trx);
  const byCode = new Map(accounts.map((a) => [a.code, a]));
  const byId = new Map(accounts.map((a) => [a.id, a]));
  const acc = (code: string): AccountingAccount => {
    const found = byCode.get(code) || byCode.get('571');
    if (!found) throw new AppError(500, `Compte système ${code} absent.`);
    return found;
  };

  if (sourceType === 'PAYMENT') {
    const p = (await trx('payments as p')
      .leftJoin('orders as o', 'o.id', 'p.order_id')
      .select('p.id', 'p.amount_xof', 'p.method', 'p.reference', 'p.created_at', 'o.order_number')
      .where({ 'p.id': sourceId, 'p.restaurant_id': rid })
      .whereIn('p.status', ['PAID', 'PARTIALLY_REFUNDED', 'REFUNDED'])
      .first()) as Record<string, unknown> | undefined;
    if (!p) return false;
    const amount = Math.max(0, Math.round(Number(p.amount_xof || 0)));
    if (amount <= 0) return false;
    const method = String(p.method || 'CASH');
    const treasuryAcc = acc(resolvePaymentTreasuryCode(method));
    const orderNum = String(p.order_number || p.reference || sourceId);
    await postJournalEntryTx(
      {
        rid,
        entryDate: String(p.created_at).slice(0, 10),
        journalCode: 'TR',
        reference: String(p.reference || orderNum),
        description: `Encaissement ${method} · ${orderNum}`,
        sourceType: 'PAYMENT',
        sourceId,
        createdByUserId: actorUserId,
        lines: [
          {
            accountId: treasuryAcc.id,
            label: `Encaissement ${method} (${orderNum})`,
            debitXof: amount,
            creditXof: 0,
          },
          {
            accountId: acc('411').id,
            label: `Règlement client (${orderNum})`,
            debitXof: 0,
            creditXof: amount,
          },
        ],
      },
      trx,
      byId,
    );
    return true;
  }

  if (sourceType === 'ORDER') {
    const o = (await trx('orders')
      .select('id', 'order_number', 'customer_name', 'total_xof', 'tax_xof', 'delivery_fee_xof', 'created_at', 'status')
      .where({ id: sourceId, restaurant_id: rid })
      .whereNot('status', 'CANCELLED')
      .first()) as Record<string, unknown> | undefined;
    if (!o) return false;
    const total = Math.max(0, Math.round(Number(o.total_xof || 0)));
    if (total <= 0) return false;
    const tax = Math.min(total, Math.max(0, Math.round(Number(o.tax_xof || 0))));
    const deliveryFee = Math.max(0, Math.round(Number(o.delivery_fee_xof || 0)));
    const netProductAndDelivery = total - tax;
    const deliveryCredit = Math.min(deliveryFee, netProductAndDelivery);
    const salesCredit = netProductAndDelivery - deliveryCredit;
    const creditLines: InternalLineInput[] = [];
    if (salesCredit > 0) {
      creditLines.push({ accountId: acc('701').id, label: `Vente ${String(o.order_number)}`, debitXof: 0, creditXof: salesCredit });
    }
    if (deliveryCredit > 0) {
      creditLines.push({ accountId: acc('707').id, label: `Livraison ${String(o.order_number)}`, debitXof: 0, creditXof: deliveryCredit });
    }
    if (tax > 0) {
      creditLines.push({ accountId: acc('4431').id, label: `TVA collectée ${String(o.order_number)}`, debitXof: 0, creditXof: tax });
    }
    if (creditLines.length === 0) return false;
    await postJournalEntryTx(
      {
        rid,
        entryDate: String(o.created_at).slice(0, 10),
        journalCode: 'VE',
        reference: String(o.order_number),
        description: `Commande ${String(o.order_number)} · ${String(o.customer_name || 'Client')}`,
        sourceType: 'ORDER',
        sourceId,
        createdByUserId: actorUserId,
        lines: [
          { accountId: acc('411').id, label: `Client ${String(o.customer_name || 'Comptoir')}`, debitXof: total, creditXof: 0 },
          ...creditLines,
        ],
      },
      trx,
      byId,
    );
    return true;
  }

  if (sourceType === 'REFUND') {
    const rf = (await trx('payment_refunds as pr')
      .leftJoin('payments as p', 'p.id', 'pr.payment_id')
      .leftJoin('orders as o', 'o.id', 'pr.order_id')
      .select(
        'pr.id',
        'pr.amount_xof',
        'pr.reason',
        'pr.created_at',
        'p.method',
        'o.order_number',
        'o.total_xof as order_total_xof',
        'o.tax_xof as order_tax_xof',
        'o.delivery_fee_xof as order_delivery_fee_xof',
      )
      .where({ 'pr.id': sourceId, 'pr.restaurant_id': rid })
      .first()) as Record<string, unknown> | undefined;
    if (!rf) return false;
    const amount = Math.max(0, Math.round(Number(rf.amount_xof || 0)));
    if (amount <= 0) return false;
    const method = String(rf.method || 'CASH');
    const treasuryAcc = acc(resolvePaymentTreasuryCode(method));
    const orderNum = String(rf.order_number || sourceId);
    const reasonLabel = String(rf.reason || `Remboursement ${orderNum}`);
    const orderTotal = Math.max(0, Math.round(Number(rf.order_total_xof || 0)));
    const orderTax = Math.min(orderTotal, Math.max(0, Math.round(Number(rf.order_tax_xof || 0))));
    const orderDelivery = Math.min(
      Math.max(0, orderTotal - orderTax),
      Math.max(0, Math.round(Number(rf.order_delivery_fee_xof || 0))),
    );
    const debitLines: InternalLineInput[] = [];
    if (orderTotal > 0 && (orderTax > 0 || orderDelivery > 0)) {
      const taxDebit = Math.min(amount, Math.round((amount * orderTax) / orderTotal));
      const deliveryDebit = Math.min(
        amount - taxDebit,
        Math.round((amount * orderDelivery) / orderTotal),
      );
      const salesDebit = amount - taxDebit - deliveryDebit;
      if (salesDebit > 0) {
        debitLines.push({ accountId: acc('701').id, label: reasonLabel, debitXof: salesDebit, creditXof: 0 });
      }
      if (deliveryDebit > 0) {
        debitLines.push({ accountId: acc('707').id, label: `Remboursement livraison ${orderNum}`, debitXof: deliveryDebit, creditXof: 0 });
      }
      if (taxDebit > 0) {
        debitLines.push({ accountId: acc('4431').id, label: `Régul. TVA collectée ${orderNum}`, debitXof: taxDebit, creditXof: 0 });
      }
    }
    if (debitLines.length === 0) {
      debitLines.push({ accountId: acc('701').id, label: reasonLabel, debitXof: amount, creditXof: 0 });
    }
    await postJournalEntryTx(
      {
        rid,
        entryDate: String(rf.created_at).slice(0, 10),
        journalCode: 'TR',
        reference: orderNum,
        description: `Remboursement client · ${orderNum}`,
        sourceType: 'REFUND',
        sourceId,
        createdByUserId: actorUserId,
        lines: [
          ...debitLines,
          { accountId: treasuryAcc.id, label: `Sortie ${method} · Remboursement`, debitXof: 0, creditXof: amount },
        ],
      },
      trx,
      byId,
    );
    return true;
  }

  if (sourceType === 'EXPENSE') {
    const ex = (await trx('expenses')
      .select('*')
      .where({ id: sourceId, restaurant_id: rid })
      .first()) as Record<string, unknown> | undefined;
    if (!ex) return false;
    return postExpenseRowInTx(trx, rid, actorUserId, ex, acc, byId);
  }

  if (sourceType === 'EXPENSE_SETTLEMENT') {
    const ex = (await trx('expenses')
      .select('*')
      .where({ id: sourceId, restaurant_id: rid })
      .first()) as Record<string, unknown> | undefined;
    if (!ex || ex.purchase_order_id || String(ex.status || 'PAID').toUpperCase() !== 'PAID') {
      return false;
    }
    const amount = Math.max(0, Math.round(Number(ex.amount_xof || 0)));
    if (amount <= 0) return false;

    const existingExpenseEntry = (await trx('accounting_entries')
      .select('id')
      .where({ restaurant_id: rid, source_type: 'EXPENSE', source_id: sourceId })
      .whereNot('status', 'REVERSED')
      .first()) as { id: string } | undefined;

    if (!existingExpenseEntry) {
      return postExpenseRowInTx(trx, rid, actorUserId, ex, acc, byId);
    }

    const credited401 = await trx('accounting_entry_lines')
      .select('id')
      .where({
        restaurant_id: rid,
        entry_id: existingExpenseEntry.id,
        account_code: '401',
      })
      .andWhere('credit_xof', '>', 0)
      .first();
    if (!credited401) return false;

    const trCode = await resolveTreasurySyscohadaCode(
      trx,
      rid,
      ex.treasury_account_id,
      ex.payment_method || 'CASH',
    );
    const treasuryAcc = acc(trCode);
    await postJournalEntryTx(
      {
        rid,
        entryDate: String(ex.expense_date || new Date().toISOString()).slice(0, 10),
        journalCode: 'TR',
        reference: String(ex.reference || ex.category || 'REG-DEP').slice(0, 40),
        description: `Règlement charge : ${String(ex.description || ex.category)}`,
        sourceType: 'EXPENSE_SETTLEMENT',
        sourceId,
        createdByUserId: actorUserId,
        lines: [
          {
            accountId: acc('401').id,
            label: `Apurement charge · ${String(ex.description || ex.category)}`,
            debitXof: amount,
            creditXof: 0,
          },
          {
            accountId: treasuryAcc.id,
            label: `Règlement ${treasuryAcc.label}`,
            debitXof: 0,
            creditXof: amount,
          },
        ],
      },
      trx,
      byId,
    );
    return true;
  }

  if (sourceType === 'PURCHASE_ORDER') {
    const po = (await trx('purchase_orders')
      .select('id', 'po_number', 'supplier_name', 'total_cost_xof', 'received_at', 'created_at', 'status')
      .where({ id: sourceId, restaurant_id: rid, status: 'RECEIVED' })
      .first()) as Record<string, unknown> | undefined;
    if (!po) return false;
    const amount = Math.max(0, Math.round(Number(po.total_cost_xof || 0)));
    if (amount <= 0) return false;
    await postJournalEntryTx(
      {
        rid,
        entryDate: String(po.received_at || po.created_at).slice(0, 10),
        journalCode: 'AC',
        reference: String(po.po_number),
        description: `Achat fournisseur ${String(po.supplier_name)} (${String(po.po_number)})`,
        sourceType: 'PURCHASE_ORDER',
        sourceId,
        createdByUserId: actorUserId,
        lines: [
          { accountId: acc('601').id, label: `Approvisionnement ${String(po.po_number)}`, debitXof: amount, creditXof: 0 },
          { accountId: acc('401').id, label: `Fournisseur ${String(po.supplier_name)}`, debitXof: 0, creditXof: amount },
        ],
      },
      trx,
      byId,
    );
    return true;
  }

  if (sourceType === 'SUPPLIER_PAYMENT') {
    const sp = (await trx('supplier_payments')
      .select('*')
      .where({ id: sourceId, restaurant_id: rid })
      .first()) as Record<string, unknown> | undefined;
    if (!sp) return false;
    const amount = Math.max(0, Math.round(Number(sp.amount_xof || 0)));
    if (amount <= 0) return false;
    const trCode = await resolveTreasurySyscohadaCode(trx, rid, sp.treasury_account_id, sp.payment_method);
    const treasuryAcc = acc(trCode);
    await postJournalEntryTx(
      {
        rid,
        entryDate: String(sp.paid_at || sp.created_at).slice(0, 10),
        journalCode: 'TR',
        reference: String(sp.reference || 'REG-FOURN').slice(0, 80),
        description: `Règlement fournisseur · ${String(sp.supplier_name)}`,
        sourceType: 'SUPPLIER_PAYMENT',
        sourceId,
        createdByUserId: actorUserId,
        lines: [
          { accountId: acc('401').id, label: `Apurement dette ${String(sp.supplier_name)}`, debitXof: amount, creditXof: 0 },
          { accountId: treasuryAcc.id, label: `Sortie ${treasuryAcc.label}`, debitXof: 0, creditXof: amount },
        ],
      },
      trx,
      byId,
    );
    return true;
  }

  if (sourceType === 'PAYROLL') {
    const py = (await trx('payroll_entries')
      .select('*')
      .where({ id: sourceId, restaurant_id: rid, status: 'PAID' })
      .first()) as Record<string, unknown> | undefined;
    if (!py) return false;
    const amount = Math.max(0, Math.round(Number(py.net_amount_xof || 0)));
    if (amount <= 0) return false;
    const trCode = await resolveTreasurySyscohadaCode(trx, rid, py.treasury_account_id, py.payment_method);
    const treasuryAcc = acc(trCode);
    await postJournalEntryTx(
      {
        rid,
        entryDate: String(py.paid_at || py.updated_at || py.created_at).slice(0, 10),
        journalCode: 'TR',
        reference: `PAIE-${String(py.period_month)}`,
        description: `Paiement salaire ${String(py.staff_name)} (${String(py.period_month)})`,
        sourceType: 'PAYROLL',
        sourceId,
        createdByUserId: actorUserId,
        lines: [
          { accountId: acc('661').id, label: `Rémunération ${String(py.staff_name)}`, debitXof: amount, creditXof: 0 },
          { accountId: treasuryAcc.id, label: `Décaissement paie (${treasuryAcc.label})`, debitXof: 0, creditXof: amount },
        ],
      },
      trx,
      byId,
    );
    return true;
  }

  if (sourceType === 'CUSTOMER_CREDIT_TX') {
    const txRow = (await trx('customer_credit_transactions as t')
      .leftJoin('customers as c', 'c.id', 't.customer_id')
      .select('t.*', 'c.full_name as customer_name')
      .where({ 't.id': sourceId, 't.restaurant_id': rid })
      .first()) as Record<string, unknown> | undefined;
    if (!txRow) return false;
    const amount = Math.max(0, Math.round(Number(txRow.amount_xof || 0)));
    if (amount <= 0) return false;
    const cName = String(txRow.customer_name || 'Client');
    if (txRow.tx_type === 'REPAYMENT') {
      const trCode = await resolveTreasurySyscohadaCode(trx, rid, txRow.treasury_account_id, txRow.payment_method);
      const treasuryAcc = acc(trCode);
      await postJournalEntryTx(
        {
          rid,
          entryDate: String(txRow.created_at).slice(0, 10),
          journalCode: 'TR',
          reference: String(txRow.reference || 'REG-ARDOISE').slice(0, 80),
          description: `Remboursement ardoise client · ${cName}`,
          sourceType: 'CUSTOMER_CREDIT_TX',
          sourceId,
          createdByUserId: actorUserId,
          lines: [
            { accountId: treasuryAcc.id, label: `Encaissement ardoise ${cName}`, debitXof: amount, creditXof: 0 },
            { accountId: acc('411').id, label: `Apurement créance ${cName}`, debitXof: 0, creditXof: amount },
          ],
        },
        trx,
        byId,
      );
      return true;
    }
    if (txRow.tx_type === 'CHARGE' && !txRow.order_id) {
      await postJournalEntryTx(
        {
          rid,
          entryDate: String(txRow.created_at).slice(0, 10),
          journalCode: 'VE',
          reference: String(txRow.reference || 'ARDOISE').slice(0, 80),
          description: `Crédit client / Ardoise · ${cName}`,
          sourceType: 'CUSTOMER_CREDIT_TX',
          sourceId,
          createdByUserId: actorUserId,
          lines: [
            { accountId: acc('411').id, label: `Créance ${cName}`, debitXof: amount, creditXof: 0 },
            { accountId: acc('701').id, label: `Consommation à crédit · ${cName}`, debitXof: 0, creditXof: amount },
          ],
        },
        trx,
        byId,
      );
      return true;
    }
    if (txRow.tx_type === 'ADJUSTMENT') {
      const dir = await resolveCustomerCreditAdjustmentDirectionTx(trx, rid, txRow);
      await postJournalEntryTx(
        {
          rid,
          entryDate: String(txRow.created_at).slice(0, 10),
          journalCode: 'OD',
          reference: String(txRow.reference || 'AJUST-ARDOISE').slice(0, 80),
          description: `Ajustement ardoise (${dir === 'DECREASE' ? 'remise/réduction' : 'majoration'}) · ${cName}`,
          sourceType: 'CUSTOMER_CREDIT_TX',
          sourceId,
          createdByUserId: actorUserId,
          lines:
            dir === 'DECREASE'
              ? [
                  { accountId: acc('701').id, label: `Réduction créance ${cName}`, debitXof: amount, creditXof: 0 },
                  { accountId: acc('411').id, label: `Ajustement ardoise ${cName}`, debitXof: 0, creditXof: amount },
                ]
              : [
                  { accountId: acc('411').id, label: `Ajustement créance ${cName}`, debitXof: amount, creditXof: 0 },
                  { accountId: acc('701').id, label: `Régularisation ardoise ${cName}`, debitXof: 0, creditXof: amount },
                ],
        },
        trx,
        byId,
      );
      return true;
    }
    return false;
  }

  if (sourceType === 'TREASURY_TRANSFER') {
    const legs = (await trx('treasury_movements as m')
      .join('treasury_accounts as a', 'a.id', 'm.treasury_account_id')
      .select('m.direction', 'm.amount_xof', 'm.label', 'm.reference', 'm.movement_date', 'a.syscohada_code', 'a.label as acc_label')
      .where({ 'm.restaurant_id': rid, 'm.transfer_pair_id': sourceId })) as Array<Record<string, unknown>>;
    const outLeg = legs.find((l) => l.direction === 'OUT');
    const inLeg = legs.find((l) => l.direction === 'IN');
    if (!outLeg || !inLeg) return false;
    const amount = Math.max(0, Math.round(Number(inLeg.amount_xof || 0)));
    if (amount <= 0) return false;
    const srcAcc = acc(String(outLeg.syscohada_code || '571'));
    const destAcc = acc(String(inLeg.syscohada_code || '521'));
    await postJournalEntryTx(
      {
        rid,
        entryDate: String(inLeg.movement_date || new Date().toISOString()).slice(0, 10),
        journalCode: 'TR',
        reference: String(inLeg.reference || 'VIR-INT').slice(0, 80),
        description: String(inLeg.label || `Virement interne ${srcAcc.code} -> ${destAcc.code}`),
        sourceType: 'TREASURY_TRANSFER',
        sourceId,
        createdByUserId: actorUserId,
        lines: [
          { accountId: destAcc.id, label: `Entrée ${String(inLeg.acc_label)}`, debitXof: amount, creditXof: 0 },
          { accountId: srcAcc.id, label: `Sortie ${String(outLeg.acc_label)}`, debitXof: 0, creditXof: amount },
        ],
      },
      trx,
      byId,
    );
    return true;
  }

  if (sourceType === 'B2B_INVOICE' || sourceType === 'B2B_PAYMENT') {
    const b2b = (await trx('b2b_invoices')
      .select('id', 'invoice_number', 'client_name', 'client_company', 'subtotal_ht_xof', 'tax_xof', 'total_ttc_xof', 'status', 'created_at')
      .where({ id: sourceId, restaurant_id: rid, doc_type: 'INVOICE' })
      .whereNot('status', 'CANCELLED')
      .first()) as Record<string, unknown> | undefined;
    if (!b2b) return false;
    const total = Math.max(0, Math.round(Number(b2b.total_ttc_xof || 0)));
    const ht = Math.max(0, Math.round(Number(b2b.subtotal_ht_xof || 0)));
    const tax = Math.max(0, total - ht);
    const entryDate = String(b2b.created_at).slice(0, 10);
    const label = String(b2b.client_company || b2b.client_name || 'Client B2B');
    if (sourceType === 'B2B_INVOICE' && total > 0) {
      const creditLines: InternalLineInput[] = [];
      if (ht > 0) creditLines.push({ accountId: acc('706').id, label: `Facturation B2B ${String(b2b.invoice_number)}`, debitXof: 0, creditXof: ht });
      if (tax > 0) creditLines.push({ accountId: acc('4431').id, label: `TVA facturée B2B ${String(b2b.invoice_number)}`, debitXof: 0, creditXof: tax });
      if (creditLines.length === 0) return false;
      await postJournalEntryTx(
        {
          rid,
          entryDate,
          journalCode: 'VE',
          reference: String(b2b.invoice_number),
          description: `Facture B2B ${String(b2b.invoice_number)} · ${label}`,
          sourceType: 'B2B_INVOICE',
          sourceId,
          createdByUserId: actorUserId,
          lines: [{ accountId: acc('411').id, label, debitXof: total, creditXof: 0 }, ...creditLines],
        },
        trx,
        byId,
      );
      return true;
    }
    if (sourceType === 'B2B_PAYMENT' && b2b.status === 'PAID' && total > 0) {
      await postJournalEntryTx(
        {
          rid,
          entryDate: new Date().toISOString().slice(0, 10),
          journalCode: 'TR',
          reference: String(b2b.invoice_number),
          description: `Règlement B2B ${String(b2b.invoice_number)} · ${label}`,
          sourceType: 'B2B_PAYMENT',
          sourceId,
          createdByUserId: actorUserId,
          lines: [
            { accountId: acc('521').id, label: `Encaissement banque B2B (${String(b2b.invoice_number)})`, debitXof: total, creditXof: 0 },
            { accountId: acc('411').id, label: `Solde client ${label}`, debitXof: 0, creditXof: total },
          ],
        },
        trx,
        byId,
      );
      return true;
    }
  }

  if (sourceType === 'RESERVATION_DEPOSIT') {
    const resRow = (await trx('reservations')
      .select(
        'id',
        'customer_name',
        'deposit_paid_xof',
        'deposit_status',
        'deposit_paid_at',
        'created_at',
      )
      .where({ id: sourceId, restaurant_id: rid })
      .first()) as Record<string, unknown> | undefined;
    if (!resRow || String(resRow.deposit_status || '') !== 'PAID') return false;
    const amount = Math.max(0, Math.round(Number(resRow.deposit_paid_xof || 0)));
    if (amount <= 0) return false;

    const mv = (await trx('treasury_movements as m')
      .leftJoin('treasury_accounts as a', 'a.id', 'm.treasury_account_id')
      .select('m.reference', 'm.movement_date', 'a.syscohada_code')
      .where({
        'm.restaurant_id': rid,
        'm.source_type': 'RESERVATION_DEPOSIT',
        'm.source_id': sourceId,
      })
      .first()) as { reference?: string; movement_date?: string; syscohada_code?: string } | undefined;

    const treasuryCode = mv?.syscohada_code ? String(mv.syscohada_code) : '531';
    const treasuryAcc = acc(treasuryCode);
    const advanceAcc = acc('4191');
    const cName = String(resRow.customer_name || 'Client');
    const entryDate = String(
      mv?.movement_date || resRow.deposit_paid_at || resRow.created_at || new Date().toISOString(),
    ).slice(0, 10);
    await postJournalEntryTx(
      {
        rid,
        entryDate,
        journalCode: 'TR',
        reference: String(mv?.reference || `RES-${sourceId.slice(-6)}`).slice(0, 80),
        description: `Acompte réservation · ${cName}`,
        sourceType: 'RESERVATION_DEPOSIT',
        sourceId,
        createdByUserId: actorUserId,
        lines: [
          {
            accountId: treasuryAcc.id,
            label: `Encaissement acompte réservation (${cName})`,
            debitXof: amount,
            creditXof: 0,
          },
          {
            accountId: advanceAcc.id,
            label: `Avance reçue client (${cName})`,
            debitXof: 0,
            creditXof: amount,
          },
        ],
      },
      trx,
      byId,
    );
    return true;
  }

  return false;
}

export async function syncOperationsToAccounting(
  auth: AuthContext,
  options?: { scope?: unknown },
) {
  const rid = auth.restaurantId!;
  assertTenantId(rid);
  const scope = normalizeAccountingScope(options?.scope);

  return withTransaction(async (trx) => {
    const accounts = await ensureDefaultChartOfAccounts(rid, trx);
    const byCode = new Map(accounts.map((a) => [a.code, a]));
    const byId = new Map(accounts.map((a) => [a.id, a]));
    const acc = (code: string): AccountingAccount => {
      const found = byCode.get(code) || byCode.get('571');
      if (!found) throw new AppError(500, `Compte système ${code} absent.`);
      return found;
    };

    const existingSources = (await trx('accounting_entries')
      .select('source_type', 'source_id')
      .where('restaurant_id', rid)
      .whereNot('status', 'REVERSED')
      .whereNotNull('source_id')) as Array<{ source_type: string; source_id: string }>;
    const postedKeys = new Set(
      existingSources.map((r) => `${r.source_type}::${r.source_id}`),
    );

    let createdCount = 0;

    if (scope === 'HOTEL') {
      createdCount += await syncHotelOperationsToAccountingTx(
        { rid, actorUserId: auth.userId, accounts, postedKeys },
        trx,
      );
      if (createdCount > 0) {
        await recordAudit(trx, {
          actorUserId: auth.userId,
          actorEmail: auth.email,
          actorRole: auth.role,
          restaurantId: rid,
          action: 'ACCOUNTING_SYNCED',
          targetType: 'ACCOUNTING',
          targetId: rid,
          details: `${createdCount} écriture(s) comptable(s) hôtel générée(s).`,
        });
      }
      return { postedCount: createdCount };
    }

    // 1. Orders (Sales journal VE)
    const orders = (await trx('orders')
      .select(
        'id',
        'order_number',
        'customer_name',
        'total_xof',
        'tax_xof',
        'delivery_fee_xof',
        'created_at',
      )
      .where('restaurant_id', rid)
      .whereNot('status', 'CANCELLED')
      .orderBy('created_at', 'asc')) as Array<Record<string, unknown>>;

    for (const o of orders) {
      const id = String(o.id);
      const total = Math.max(0, Math.round(Number(o.total_xof || 0)));
      if (total <= 0 || postedKeys.has(`ORDER::${id}`)) continue;

      const tax = Math.min(total, Math.max(0, Math.round(Number(o.tax_xof || 0))));
      const deliveryFee = Math.max(0, Math.round(Number(o.delivery_fee_xof || 0)));
      const netProductAndDelivery = total - tax;
      const deliveryCredit = Math.min(deliveryFee, netProductAndDelivery);
      const salesCredit = netProductAndDelivery - deliveryCredit;

      const creditLines: InternalLineInput[] = [];
      if (salesCredit > 0) {
        creditLines.push({
          accountId: acc('701').id,
          label: `Vente ${String(o.order_number)}`,
          debitXof: 0,
          creditXof: salesCredit,
        });
      }
      if (deliveryCredit > 0) {
        creditLines.push({
          accountId: acc('707').id,
          label: `Livraison ${String(o.order_number)}`,
          debitXof: 0,
          creditXof: deliveryCredit,
        });
      }
      if (tax > 0) {
        creditLines.push({
          accountId: acc('4431').id,
          label: `TVA collectée ${String(o.order_number)}`,
          debitXof: 0,
          creditXof: tax,
        });
      }
      if (creditLines.length === 0) continue;

      await postJournalEntryTx(
        {
          rid,
          entryDate: String(o.created_at).slice(0, 10),
          journalCode: 'VE',
          reference: String(o.order_number),
          description: `Commande ${String(o.order_number)} · ${String(o.customer_name || 'Client')}`,
          sourceType: 'ORDER',
          sourceId: id,
          createdByUserId: auth.userId,
          lines: [
            {
              accountId: acc('411').id,
              label: `Client ${String(o.customer_name || 'Comptoir')}`,
              debitXof: total,
              creditXof: 0,
            },
            ...creditLines,
          ],
        },
        trx,
        byId,
      );
      postedKeys.add(`ORDER::${id}`);
      createdCount += 1;
    }

    // 2. Payments (Treasury journal TR)
    const payments = (await trx('payments as p')
      .leftJoin('orders as o', 'o.id', 'p.order_id')
      .select(
        'p.id',
        'p.amount_xof',
        'p.method',
        'p.reference',
        'p.created_at',
        'o.order_number',
      )
      .where('p.restaurant_id', rid)
      .whereIn('p.status', ['PAID', 'PARTIALLY_REFUNDED', 'REFUNDED'])
      .orderBy('p.created_at', 'asc')) as Array<Record<string, unknown>>;

    const paymentMethodById = new Map<string, string>();
    for (const p of payments) {
      const id = String(p.id);
      const method = String(p.method || 'CASH');
      paymentMethodById.set(id, method);
      const amount = Math.max(0, Math.round(Number(p.amount_xof || 0)));
      if (amount <= 0 || postedKeys.has(`PAYMENT::${id}`)) continue;

      const treasuryAcc = acc(resolvePaymentTreasuryCode(method));
      const orderNum = String(p.order_number || p.reference || id);
      await postJournalEntryTx(
        {
          rid,
          entryDate: String(p.created_at).slice(0, 10),
          journalCode: 'TR',
          reference: String(p.reference || orderNum),
          description: `Encaissement ${method} · ${orderNum}`,
          sourceType: 'PAYMENT',
          sourceId: id,
          createdByUserId: auth.userId,
          lines: [
            {
              accountId: treasuryAcc.id,
              label: `Encaissement ${method} (${orderNum})`,
              debitXof: amount,
              creditXof: 0,
            },
            {
              accountId: acc('411').id,
              label: `Règlement client (${orderNum})`,
              debitXof: 0,
              creditXof: amount,
            },
          ],
        },
        trx,
        byId,
      );
      postedKeys.add(`PAYMENT::${id}`);
      createdCount += 1;
    }

    // 3. Payment Refunds (Treasury journal TR)
    const refunds = (await trx('payment_refunds as pr')
      .leftJoin('payments as p', 'p.id', 'pr.payment_id')
      .leftJoin('orders as o', 'o.id', 'pr.order_id')
      .select(
        'pr.id',
        'pr.payment_id',
        'pr.amount_xof',
        'pr.reason',
        'pr.created_at',
        'p.method',
        'o.order_number',
        'o.total_xof as order_total_xof',
        'o.tax_xof as order_tax_xof',
        'o.delivery_fee_xof as order_delivery_fee_xof',
      )
      .where('pr.restaurant_id', rid)
      .orderBy('pr.created_at', 'asc')) as Array<Record<string, unknown>>;

    for (const rf of refunds) {
      const id = String(rf.id);
      const amount = Math.max(0, Math.round(Number(rf.amount_xof || 0)));
      if (amount <= 0 || postedKeys.has(`REFUND::${id}`)) continue;

      const method = String(rf.method || paymentMethodById.get(String(rf.payment_id)) || 'CASH');
      const treasuryAcc = acc(resolvePaymentTreasuryCode(method));
      const orderNum = String(rf.order_number || id);
      const reasonLabel = String(rf.reason || `Remboursement ${orderNum}`);
      const orderTotal = Math.max(0, Math.round(Number(rf.order_total_xof || 0)));
      const orderTax = Math.min(orderTotal, Math.max(0, Math.round(Number(rf.order_tax_xof || 0))));
      const orderDelivery = Math.min(
        Math.max(0, orderTotal - orderTax),
        Math.max(0, Math.round(Number(rf.order_delivery_fee_xof || 0))),
      );
      const debitLines: InternalLineInput[] = [];
      if (orderTotal > 0 && (orderTax > 0 || orderDelivery > 0)) {
        const taxDebit = Math.min(amount, Math.round((amount * orderTax) / orderTotal));
        const deliveryDebit = Math.min(
          amount - taxDebit,
          Math.round((amount * orderDelivery) / orderTotal),
        );
        const salesDebit = amount - taxDebit - deliveryDebit;
        if (salesDebit > 0) {
          debitLines.push({ accountId: acc('701').id, label: reasonLabel, debitXof: salesDebit, creditXof: 0 });
        }
        if (deliveryDebit > 0) {
          debitLines.push({ accountId: acc('707').id, label: `Remboursement livraison ${orderNum}`, debitXof: deliveryDebit, creditXof: 0 });
        }
        if (taxDebit > 0) {
          debitLines.push({ accountId: acc('4431').id, label: `Régul. TVA collectée ${orderNum}`, debitXof: taxDebit, creditXof: 0 });
        }
      }
      if (debitLines.length === 0) {
        debitLines.push({ accountId: acc('701').id, label: reasonLabel, debitXof: amount, creditXof: 0 });
      }
      await postJournalEntryTx(
        {
          rid,
          entryDate: String(rf.created_at).slice(0, 10),
          journalCode: 'TR',
          reference: orderNum,
          description: `Remboursement client · ${orderNum}`,
          sourceType: 'REFUND',
          sourceId: id,
          createdByUserId: auth.userId,
          lines: [
            ...debitLines,
            {
              accountId: treasuryAcc.id,
              label: `Sortie ${method} · Remboursement`,
              debitXof: 0,
              creditXof: amount,
            },
          ],
        },
        trx,
        byId,
      );
      postedKeys.add(`REFUND::${id}`);
      createdCount += 1;
    }

    // 4. Expenses (excluding PO auto-generated shadow rows, handled by step 5)
    const expenses = (await trx('expenses')
      .select('*')
      .where('restaurant_id', rid)
      .orderBy('expense_date', 'asc')) as Array<Record<string, unknown>>;

    const activeExpense401Ids = new Set<string>();
    const activeExp401Rows = (await trx('accounting_entries as e')
      .join('accounting_entry_lines as l', 'l.entry_id', 'e.id')
      .select('e.source_id')
      .where({
        'e.restaurant_id': rid,
        'e.source_type': 'EXPENSE',
        'l.account_code': '401',
      })
      .whereNot('e.status', 'REVERSED')
      .andWhere('l.credit_xof', '>', 0)) as Array<{ source_id: string | null }>;
    for (const r of activeExp401Rows) {
      if (r.source_id) activeExpense401Ids.add(String(r.source_id));
    }

    for (const ex of expenses) {
      const id = String(ex.id);
      if (ex.purchase_order_id) continue;
      if (!postedKeys.has(`EXPENSE::${id}`)) {
        const posted = await postExpenseRowInTx(trx, rid, auth.userId, ex, acc, byId);
        if (posted) {
          postedKeys.add(`EXPENSE::${id}`);
          createdCount += 1;
        }
      } else if (
        String(ex.status || 'PAID').toUpperCase() === 'PAID' &&
        activeExpense401Ids.has(id) &&
        !postedKeys.has(`EXPENSE_SETTLEMENT::${id}`)
      ) {
        const amount = Math.max(0, Math.round(Number(ex.amount_xof || 0)));
        if (amount > 0) {
          const trCode = await resolveTreasurySyscohadaCode(
            trx,
            rid,
            ex.treasury_account_id,
            ex.payment_method || 'CASH',
          );
          const treasuryAcc = acc(trCode);
          await postJournalEntryTx(
            {
              rid,
              entryDate: String(ex.expense_date || new Date().toISOString()).slice(0, 10),
              journalCode: 'TR',
              reference: String(ex.reference || ex.category || 'REG-DEP').slice(0, 40),
              description: `Règlement charge : ${String(ex.description || ex.category)}`,
              sourceType: 'EXPENSE_SETTLEMENT',
              sourceId: id,
              createdByUserId: auth.userId,
              lines: [
                {
                  accountId: acc('401').id,
                  label: `Apurement charge · ${String(ex.description || ex.category)}`,
                  debitXof: amount,
                  creditXof: 0,
                },
                {
                  accountId: treasuryAcc.id,
                  label: `Règlement ${treasuryAcc.label}`,
                  debitXof: 0,
                  creditXof: amount,
                },
              ],
            },
            trx,
            byId,
          );
          postedKeys.add(`EXPENSE_SETTLEMENT::${id}`);
          createdCount += 1;
        }
      }
    }

    // 5. Received Purchase Orders (Purchases journal AC)
    const purchaseOrders = (await trx('purchase_orders')
      .select('id', 'po_number', 'supplier_name', 'total_cost_xof', 'received_at', 'created_at')
      .where({ restaurant_id: rid, status: 'RECEIVED' })
      .orderBy('created_at', 'asc')) as Array<Record<string, unknown>>;

    for (const po of purchaseOrders) {
      const id = String(po.id);
      const amount = Math.max(0, Math.round(Number(po.total_cost_xof || 0)));
      if (amount <= 0 || postedKeys.has(`PURCHASE_ORDER::${id}`)) continue;

      const entryDate = String(po.received_at || po.created_at).slice(0, 10);
      await postJournalEntryTx(
        {
          rid,
          entryDate,
          journalCode: 'AC',
          reference: String(po.po_number),
          description: `Achat fournisseur ${String(po.supplier_name)} (${String(po.po_number)})`,
          sourceType: 'PURCHASE_ORDER',
          sourceId: id,
          createdByUserId: auth.userId,
          lines: [
            {
              accountId: acc('601').id,
              label: `Approvisionnement ${String(po.po_number)}`,
              debitXof: amount,
              creditXof: 0,
            },
            {
              accountId: acc('401').id,
              label: `Fournisseur ${String(po.supplier_name)}`,
              debitXof: 0,
              creditXof: amount,
            },
          ],
        },
        trx,
        byId,
      );
      postedKeys.add(`PURCHASE_ORDER::${id}`);
      createdCount += 1;
    }

    // 6. Supplier Payments (401 -> 5xx)
    const supplierPayments = (await trx('supplier_payments')
      .select('*')
      .where('restaurant_id', rid)
      .orderBy('paid_at', 'asc')) as Array<Record<string, unknown>>;
    for (const sp of supplierPayments) {
      const id = String(sp.id);
      const amount = Math.max(0, Math.round(Number(sp.amount_xof || 0)));
      if (amount <= 0 || postedKeys.has(`SUPPLIER_PAYMENT::${id}`)) continue;
      const trCode = await resolveTreasurySyscohadaCode(trx, rid, sp.treasury_account_id, sp.payment_method);
      const treasuryAcc = acc(trCode);
      await postJournalEntryTx(
        {
          rid,
          entryDate: String(sp.paid_at || sp.created_at).slice(0, 10),
          journalCode: 'TR',
          reference: String(sp.reference || 'REG-FOURN').slice(0, 80),
          description: `Règlement fournisseur · ${String(sp.supplier_name)}`,
          sourceType: 'SUPPLIER_PAYMENT',
          sourceId: id,
          createdByUserId: auth.userId,
          lines: [
            { accountId: acc('401').id, label: `Apurement dette ${String(sp.supplier_name)}`, debitXof: amount, creditXof: 0 },
            { accountId: treasuryAcc.id, label: `Sortie ${treasuryAcc.label}`, debitXof: 0, creditXof: amount },
          ],
        },
        trx,
        byId,
      );
      postedKeys.add(`SUPPLIER_PAYMENT::${id}`);
      createdCount += 1;
    }

    // 7. Paid Payroll Entries (661 -> 5xx)
    const payrolls = (await trx('payroll_entries')
      .select('*')
      .where({ restaurant_id: rid, status: 'PAID' })
      .orderBy('paid_at', 'asc')) as Array<Record<string, unknown>>;
    for (const py of payrolls) {
      const id = String(py.id);
      const amount = Math.max(0, Math.round(Number(py.net_amount_xof || 0)));
      if (amount <= 0 || postedKeys.has(`PAYROLL::${id}`)) continue;
      const trCode = await resolveTreasurySyscohadaCode(trx, rid, py.treasury_account_id, py.payment_method);
      const treasuryAcc = acc(trCode);
      await postJournalEntryTx(
        {
          rid,
          entryDate: String(py.paid_at || py.updated_at || py.created_at).slice(0, 10),
          journalCode: 'TR',
          reference: `PAIE-${String(py.period_month)}`,
          description: `Paiement salaire ${String(py.staff_name)} (${String(py.period_month)})`,
          sourceType: 'PAYROLL',
          sourceId: id,
          createdByUserId: auth.userId,
          lines: [
            { accountId: acc('661').id, label: `Rémunération ${String(py.staff_name)}`, debitXof: amount, creditXof: 0 },
            { accountId: treasuryAcc.id, label: `Décaissement paie (${treasuryAcc.label})`, debitXof: 0, creditXof: amount },
          ],
        },
        trx,
        byId,
      );
      postedKeys.add(`PAYROLL::${id}`);
      createdCount += 1;
    }

    // 8. Customer Credit Transactions (Ardoises)
    const creditTxs = (await trx('customer_credit_transactions as t')
      .leftJoin('customers as c', 'c.id', 't.customer_id')
      .select('t.*', 'c.full_name as customer_name')
      .where('t.restaurant_id', rid)
      .orderBy('t.created_at', 'asc')) as Array<Record<string, unknown>>;
    const lastCreditBalanceByCustomer = new Map<string, number>();
    for (const txRow of creditTxs) {
      const id = String(txRow.id);
      const custId = String(txRow.customer_id);
      const prevBal = lastCreditBalanceByCustomer.get(custId) ?? 0;
      const afterBal = Number(txRow.balance_after_xof ?? prevBal);
      lastCreditBalanceByCustomer.set(custId, afterBal);

      const amount = Math.max(0, Math.round(Number(txRow.amount_xof || 0)));
      if (amount <= 0 || postedKeys.has(`CUSTOMER_CREDIT_TX::${id}`)) continue;
      const cName = String(txRow.customer_name || 'Client');
      if (txRow.tx_type === 'REPAYMENT') {
        const trCode = await resolveTreasurySyscohadaCode(trx, rid, txRow.treasury_account_id, txRow.payment_method);
        const treasuryAcc = acc(trCode);
        await postJournalEntryTx(
          {
            rid,
            entryDate: String(txRow.created_at).slice(0, 10),
            journalCode: 'TR',
            reference: String(txRow.reference || 'REG-ARDOISE').slice(0, 80),
            description: `Remboursement ardoise client · ${cName}`,
            sourceType: 'CUSTOMER_CREDIT_TX',
            sourceId: id,
            createdByUserId: auth.userId,
            lines: [
              { accountId: treasuryAcc.id, label: `Encaissement ardoise ${cName}`, debitXof: amount, creditXof: 0 },
              { accountId: acc('411').id, label: `Apurement créance ${cName}`, debitXof: 0, creditXof: amount },
            ],
          },
          trx,
          byId,
        );
        postedKeys.add(`CUSTOMER_CREDIT_TX::${id}`);
        createdCount += 1;
      } else if (txRow.tx_type === 'CHARGE' && !txRow.order_id) {
        await postJournalEntryTx(
          {
            rid,
            entryDate: String(txRow.created_at).slice(0, 10),
            journalCode: 'VE',
            reference: String(txRow.reference || 'ARDOISE').slice(0, 80),
            description: `Crédit client / Ardoise · ${cName}`,
            sourceType: 'CUSTOMER_CREDIT_TX',
            sourceId: id,
            createdByUserId: auth.userId,
            lines: [
              { accountId: acc('411').id, label: `Créance ${cName}`, debitXof: amount, creditXof: 0 },
              { accountId: acc('701').id, label: `Consommation à crédit · ${cName}`, debitXof: 0, creditXof: amount },
            ],
          },
          trx,
          byId,
        );
        postedKeys.add(`CUSTOMER_CREDIT_TX::${id}`);
        createdCount += 1;
      } else if (txRow.tx_type === 'ADJUSTMENT') {
        const isDecrease = afterBal < prevBal;
        await postJournalEntryTx(
          {
            rid,
            entryDate: String(txRow.created_at).slice(0, 10),
            journalCode: 'OD',
            reference: String(txRow.reference || 'AJUST-ARDOISE').slice(0, 80),
            description: `Ajustement ardoise (${isDecrease ? 'remise/réduction' : 'majoration'}) · ${cName}`,
            sourceType: 'CUSTOMER_CREDIT_TX',
            sourceId: id,
            createdByUserId: auth.userId,
            lines: isDecrease
              ? [
                  { accountId: acc('701').id, label: `Réduction créance ${cName}`, debitXof: amount, creditXof: 0 },
                  { accountId: acc('411').id, label: `Ajustement ardoise ${cName}`, debitXof: 0, creditXof: amount },
                ]
              : [
                  { accountId: acc('411').id, label: `Ajustement créance ${cName}`, debitXof: amount, creditXof: 0 },
                  { accountId: acc('701').id, label: `Régularisation ardoise ${cName}`, debitXof: 0, creditXof: amount },
                ],
          },
          trx,
          byId,
        );
        postedKeys.add(`CUSTOMER_CREDIT_TX::${id}`);
        createdCount += 1;
      }
    }

    // 9. Treasury Transfers
    const transferRows = (await trx('treasury_movements as m')
      .join('treasury_accounts as a', 'a.id', 'm.treasury_account_id')
      .select('m.transfer_pair_id', 'm.direction', 'm.amount_xof', 'm.label', 'm.reference', 'm.movement_date', 'a.syscohada_code', 'a.label as acc_label')
      .where({ 'm.restaurant_id': rid, 'm.source_type': 'TRANSFER' })
      .whereNotNull('m.transfer_pair_id')) as Array<Record<string, unknown>>;
    const byPair = new Map<string, Array<Record<string, unknown>>>();
    for (const r of transferRows) {
      const pid = String(r.transfer_pair_id);
      const list = byPair.get(pid) || [];
      list.push(r);
      byPair.set(pid, list);
    }
    for (const [pairId, legs] of byPair.entries()) {
      if (postedKeys.has(`TREASURY_TRANSFER::${pairId}`)) continue;
      const outLeg = legs.find((l) => l.direction === 'OUT');
      const inLeg = legs.find((l) => l.direction === 'IN');
      if (!outLeg || !inLeg) continue;
      const amount = Math.max(0, Math.round(Number(inLeg.amount_xof || 0)));
      if (amount <= 0) continue;
      const srcAcc = acc(String(outLeg.syscohada_code || '571'));
      const destAcc = acc(String(inLeg.syscohada_code || '521'));
      await postJournalEntryTx(
        {
          rid,
          entryDate: String(inLeg.movement_date || new Date().toISOString()).slice(0, 10),
          journalCode: 'TR',
          reference: String(inLeg.reference || 'VIR-INT').slice(0, 80),
          description: String(inLeg.label || `Virement interne ${srcAcc.code} -> ${destAcc.code}`),
          sourceType: 'TREASURY_TRANSFER',
          sourceId: pairId,
          createdByUserId: auth.userId,
          lines: [
            { accountId: destAcc.id, label: `Entrée ${String(inLeg.acc_label)}`, debitXof: amount, creditXof: 0 },
            { accountId: srcAcc.id, label: `Sortie ${String(outLeg.acc_label)}`, debitXof: 0, creditXof: amount },
          ],
        },
        trx,
        byId,
      );
      postedKeys.add(`TREASURY_TRANSFER::${pairId}`);
      createdCount += 1;
    }

    // 10. B2B Invoices (docType = 'INVOICE')
    const b2bInvoices = (await trx('b2b_invoices')
      .select(
        'id',
        'invoice_number',
        'client_name',
        'client_company',
        'subtotal_ht_xof',
        'tax_xof',
        'total_ttc_xof',
        'status',
        'created_at',
      )
      .where({ restaurant_id: rid, doc_type: 'INVOICE' })
      .whereNot('status', 'CANCELLED')
      .orderBy('created_at', 'asc')) as Array<Record<string, unknown>>;

    for (const b2b of b2bInvoices) {
      const id = String(b2b.id);
      const total = Math.max(0, Math.round(Number(b2b.total_ttc_xof || 0)));
      const ht = Math.max(0, Math.round(Number(b2b.subtotal_ht_xof || 0)));
      const tax = Math.max(0, total - ht);
      const entryDate = String(b2b.created_at).slice(0, 10);
      const label = String(b2b.client_company || b2b.client_name || 'Client B2B');

      if (total > 0 && !postedKeys.has(`B2B_INVOICE::${id}`)) {
        const creditLines: InternalLineInput[] = [];
        if (ht > 0) {
          creditLines.push({
            accountId: acc('706').id,
            label: `Facturation B2B ${String(b2b.invoice_number)}`,
            debitXof: 0,
            creditXof: ht,
          });
        }
        if (tax > 0) {
          creditLines.push({
            accountId: acc('4431').id,
            label: `TVA facturée B2B ${String(b2b.invoice_number)}`,
            debitXof: 0,
            creditXof: tax,
          });
        }
        if (creditLines.length > 0) {
          await postJournalEntryTx(
            {
              rid,
              entryDate,
              journalCode: 'VE',
              reference: String(b2b.invoice_number),
              description: `Facture B2B ${String(b2b.invoice_number)} · ${label}`,
              sourceType: 'B2B_INVOICE',
              sourceId: id,
              createdByUserId: auth.userId,
              lines: [
                {
                  accountId: acc('411').id,
                  label,
                  debitXof: total,
                  creditXof: 0,
                },
                ...creditLines,
              ],
            },
            trx,
            byId,
          );
          postedKeys.add(`B2B_INVOICE::${id}`);
          createdCount += 1;
        }
      }

      if (b2b.status === 'PAID' && total > 0 && !postedKeys.has(`B2B_PAYMENT::${id}`)) {
        await postJournalEntryTx(
          {
            rid,
            entryDate,
            journalCode: 'TR',
            reference: String(b2b.invoice_number),
            description: `Règlement B2B ${String(b2b.invoice_number)} · ${label}`,
            sourceType: 'B2B_PAYMENT',
            sourceId: id,
            createdByUserId: auth.userId,
            lines: [
              {
                accountId: acc('521').id,
                label: `Encaissement banque B2B (${String(b2b.invoice_number)})`,
                debitXof: total,
                creditXof: 0,
              },
              {
                accountId: acc('411').id,
                label: `Solde client ${label}`,
                debitXof: 0,
                creditXof: total,
              },
            ],
          },
          trx,
          byId,
        );
        postedKeys.add(`B2B_PAYMENT::${id}`);
        createdCount += 1;
      }
    }

    // 11. Paid Reservation Deposits (531/521/571 -> 4191)
    const paidDeposits = (await trx('reservations')
      .select(
        'id',
        'customer_name',
        'deposit_paid_xof',
        'deposit_paid_at',
        'created_at',
      )
      .where({ restaurant_id: rid, deposit_status: 'PAID' })
      .andWhere('deposit_paid_xof', '>', 0)
      .orderBy('created_at', 'asc')) as Array<Record<string, unknown>>;

    for (const resRow of paidDeposits) {
      const id = String(resRow.id);
      const amount = Math.max(0, Math.round(Number(resRow.deposit_paid_xof || 0)));
      if (amount <= 0 || postedKeys.has(`RESERVATION_DEPOSIT::${id}`)) continue;

      const mv = (await trx('treasury_movements as m')
        .leftJoin('treasury_accounts as a', 'a.id', 'm.treasury_account_id')
        .select('m.reference', 'm.movement_date', 'a.syscohada_code')
        .where({
          'm.restaurant_id': rid,
          'm.source_type': 'RESERVATION_DEPOSIT',
          'm.source_id': id,
        })
        .first()) as { reference?: string; movement_date?: string; syscohada_code?: string } | undefined;

      const treasuryAcc = acc(mv?.syscohada_code ? String(mv.syscohada_code) : '531');
      const advanceAcc = acc('4191');
      const cName = String(resRow.customer_name || 'Client');
      const entryDate = String(
        mv?.movement_date || resRow.deposit_paid_at || resRow.created_at || new Date().toISOString(),
      ).slice(0, 10);

      await postJournalEntryTx(
        {
          rid,
          entryDate,
          journalCode: 'TR',
          reference: String(mv?.reference || `RES-${id.slice(-6)}`).slice(0, 80),
          description: `Acompte réservation · ${cName}`,
          sourceType: 'RESERVATION_DEPOSIT',
          sourceId: id,
          createdByUserId: auth.userId,
          lines: [
            {
              accountId: treasuryAcc.id,
              label: `Encaissement acompte réservation (${cName})`,
              debitXof: amount,
              creditXof: 0,
            },
            {
              accountId: advanceAcc.id,
              label: `Avance reçue client (${cName})`,
              debitXof: 0,
              creditXof: amount,
            },
          ],
        },
        trx,
        byId,
      );
      postedKeys.add(`RESERVATION_DEPOSIT::${id}`);
      createdCount += 1;
    }

    if (scope === 'ALL') {
      createdCount += await syncHotelOperationsToAccountingTx(
        { rid, actorUserId: auth.userId, accounts, postedKeys },
        trx,
      );
    }

    if (createdCount > 0) {
      await recordAudit(trx, {
        actorUserId: auth.userId,
        actorEmail: auth.email,
        actorRole: auth.role,
        restaurantId: rid,
        action: 'ACCOUNTING_SYNCED',
        targetType: 'ACCOUNTING',
        targetId: rid,
        details: `${createdCount} écriture(s) comptable(s) générée(s).`,
      });
    }

    return { postedCount: createdCount };
  });
}
