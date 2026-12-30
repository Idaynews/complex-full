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

import { HOTEL_ACCOUNTING_SOURCE_TYPES, applyScopeFilter, ensureDefaultChartOfAccounts, inferCategoryAndSide, mapAccountRow, normalizeAccountingScope, normalizeEntryDate, postJournalEntryTx, syncHotelOperationsToAccountingTx } from './coreAndHotelSync.ts';

export async function getAccountingWorkspace(
  rid: string,
  query?: {
    startDate?: unknown;
    endDate?: unknown;
    journalCode?: unknown;
    accountId?: unknown;
    scope?: unknown;
  },
) {
  assertTenantId(rid);
  const startDate = parseDateFilter(query?.startDate);
  const endDate = parseDateFilter(query?.endDate);
  const scope = normalizeAccountingScope(query?.scope);
  const journalFilter =
    typeof query?.journalCode === 'string' &&
    ['VE', 'AC', 'TR', 'OD', 'AN'].includes(query.journalCode.trim().toUpperCase())
      ? (query.journalCode.trim().toUpperCase() as AccountingJournalCode)
      : undefined;

  return withTenantTransaction(rid, async (conn) => {
    const accounts = await ensureDefaultChartOfAccounts(rid, conn);

    // Ensure hotel operational records are posted idempotently when viewing the hotel accounting scope
    if (scope === 'HOTEL') {
      const existingHotelSources = (await conn('accounting_entries')
        .select('source_type', 'source_id')
        .where('restaurant_id', rid)
        .whereIn('source_type', [...HOTEL_ACCOUNTING_SOURCE_TYPES])
        .whereNot('status', 'REVERSED')
        .whereNotNull('source_id')) as Array<{ source_type: string; source_id: string }>;
      const hotelPostedKeys = new Set(
        existingHotelSources.map((r) => `${r.source_type}::${r.source_id}`),
      );
      await syncHotelOperationsToAccountingTx(
        { rid, actorUserId: null, accounts, postedKeys: hotelPostedKeys },
        conn,
      );
    }

  const accountById = new Map(accounts.map((a) => [a.id, a]));

  const entriesQb = conn('accounting_entries')
    .select('*')
    .where('restaurant_id', rid);
  applyScopeFilter(entriesQb, scope, 'source_type');
  if (startDate) entriesQb.andWhere('entry_date', '>=', startDate);
  if (endDate) entriesQb.andWhere('entry_date', '<=', endDate);
  if (journalFilter) entriesQb.andWhere('journal_code', journalFilter);

  const entryRows = (await entriesQb
    .orderBy('entry_date', 'desc')
    .orderBy('created_at', 'desc')
    .limit(400)) as Array<Record<string, unknown>>;

  const entryIds = entryRows.map((e) => String(e.id));
  const linesByEntry = new Map<string, AccountingEntryLine[]>();
  if (entryIds.length > 0) {
    const lineRows = (await conn('accounting_entry_lines')
      .select('*')
      .where('restaurant_id', rid)
      .whereIn('entry_id', entryIds)
      .orderBy('line_order', 'asc')) as Array<Record<string, unknown>>;
    for (const ln of lineRows) {
      const eid = String(ln.entry_id);
      const bucket = linesByEntry.get(eid) || [];
      bucket.push({
        id: String(ln.id),
        entryId: eid,
        accountId: String(ln.account_id),
        accountCode: String(ln.account_code),
        accountLabel: String(ln.account_label),
        label: String(ln.label || ''),
        debitXof: Number(ln.debit_xof || 0),
        creditXof: Number(ln.credit_xof || 0),
        lineOrder: Number(ln.line_order || 0),
      });
      linesByEntry.set(eid, bucket);
    }
  }

  const entries: AccountingEntry[] = entryRows.map((e) => ({
    id: String(e.id),
    restaurantId: String(e.restaurant_id),
    entryNumber: String(e.entry_number),
    entryDate: String(e.entry_date),
    journalCode: String(e.journal_code) as AccountingJournalCode,
    reference: String(e.reference || ''),
    description: String(e.description),
    sourceType: String(e.source_type || 'MANUAL'),
    sourceId: e.source_id ? String(e.source_id) : null,
    status: e.status === 'REVERSED' ? 'REVERSED' : 'POSTED',
    reversedEntryId: e.reversed_entry_id ? String(e.reversed_entry_id) : null,
    totalDebitXof: Number(e.total_debit_xof || 0),
    totalCreditXof: Number(e.total_credit_xof || 0),
    createdAt: String(e.created_at),
    lines: linesByEntry.get(String(e.id)) || [],
  }));

  // Aggregate all period lines (regardless of journal filter) for Trial Balance & Statements
  const aggQb = conn('accounting_entry_lines as l')
    .join('accounting_entries as e', 'e.id', 'l.entry_id')
    .select(
      'l.account_id as accountId',
      conn.raw('COALESCE(SUM(l.debit_xof), 0) as debitTotal'),
      conn.raw('COALESCE(SUM(l.credit_xof), 0) as creditTotal'),
    )
    .where('l.restaurant_id', rid);
  applyScopeFilter(aggQb, scope, 'e.source_type');
  if (startDate) aggQb.andWhere('e.entry_date', '>=', startDate);
  if (endDate) aggQb.andWhere('e.entry_date', '<=', endDate);

  const aggRows = (await aggQb.groupBy('l.account_id')) as Array<{
    accountId: string;
    debitTotal: number | string;
    creditTotal: number | string;
  }>;

  const totalsByAccountId = new Map<string, { debit: number; credit: number }>();
  for (const r of aggRows) {
    totalsByAccountId.set(String(r.accountId), {
      debit: Number(r.debitTotal || 0),
      credit: Number(r.creditTotal || 0),
    });
  }

  const trialBalance: AccountingTrialBalanceRow[] = [];
  for (const acc of accounts) {
    const mv = totalsByAccountId.get(acc.id);
    const debitTotalXof = mv?.debit || 0;
    const creditTotalXof = mv?.credit || 0;
    if (debitTotalXof === 0 && creditTotalXof === 0) continue;
    const net = debitTotalXof - creditTotalXof;
    trialBalance.push({
      accountId: acc.id,
      code: acc.code,
      label: acc.label,
      accountClass: acc.accountClass,
      category: acc.category,
      normalSide: acc.normalSide,
      debitTotalXof,
      creditTotalXof,
      debitBalanceXof: net > 0 ? net : 0,
      creditBalanceXof: net < 0 ? -net : 0,
    });
  }

  // Grand Livre (General Ledger)
  const requestedAccountId =
    typeof query?.accountId === 'string' && accountById.has(query.accountId)
      ? query.accountId
      : trialBalance[0]?.accountId || accounts[0]?.id || '';

  let ledger: AccountingLedgerMovement[] = [];
  if (requestedAccountId && accountById.has(requestedAccountId)) {
    const selectedAcc = accountById.get(requestedAccountId)!;
    const ledgerQb = conn('accounting_entry_lines as l')
      .join('accounting_entries as e', 'e.id', 'l.entry_id')
      .select(
        'e.id as entryId',
        'e.entry_number as entryNumber',
        'e.entry_date as entryDate',
        'e.journal_code as journalCode',
        'e.reference',
        'e.description',
        'e.status',
        'l.label as lineLabel',
        'l.debit_xof as debitXof',
        'l.credit_xof as creditXof',
      )
      .where({
        'l.restaurant_id': rid,
        'l.account_id': requestedAccountId,
      });
    applyScopeFilter(ledgerQb, scope, 'e.source_type');
    if (startDate) ledgerQb.andWhere('e.entry_date', '>=', startDate);
    if (endDate) ledgerQb.andWhere('e.entry_date', '<=', endDate);

    const ledgerRows = (await ledgerQb
      .orderBy('e.entry_date', 'asc')
      .orderBy('e.created_at', 'asc')
      .orderBy('l.line_order', 'asc')) as Array<Record<string, unknown>>;

    let running = 0;
    ledger = ledgerRows.map((row) => {
      const debitXof = Number(row.debitXof || 0);
      const creditXof = Number(row.creditXof || 0);
      running +=
        selectedAcc.normalSide === 'DEBIT'
          ? debitXof - creditXof
          : creditXof - debitXof;
      return {
        entryId: String(row.entryId),
        entryNumber: String(row.entryNumber),
        entryDate: String(row.entryDate),
        journalCode: String(row.journalCode) as AccountingJournalCode,
        reference: String(row.reference || ''),
        description: String(row.description),
        lineLabel: String(row.lineLabel || ''),
        debitXof,
        creditXof,
        runningBalanceXof: running,
        status: String(row.status),
      };
    });
  }

  // Compte de Résultat & TVA & Trésorerie
  const revenues = trialBalance
    .filter((r) => r.accountClass === 7)
    .map((r) => ({
      code: r.code,
      label: r.label,
      amountXof: r.creditTotalXof - r.debitTotalXof,
    }));
  const expenses = trialBalance
    .filter((r) => r.accountClass === 6)
    .map((r) => ({
      code: r.code,
      label: r.label,
      amountXof: r.debitTotalXof - r.creditTotalXof,
    }));

  const totalRevenueXof = revenues.reduce((s, r) => s + r.amountXof, 0);
  const totalExpenseXof = expenses.reduce((s, r) => s + r.amountXof, 0);
  const vatCollectedRow = trialBalance.find((r) => r.code === '4431');
  const vatDeductibleRow = trialBalance.find((r) => r.code === '4452');
  const vatCollectedXof = vatCollectedRow
    ? vatCollectedRow.creditTotalXof - vatCollectedRow.debitTotalXof
    : 0;
  const vatDeductibleXof = vatDeductibleRow
    ? vatDeductibleRow.debitTotalXof - vatDeductibleRow.creditTotalXof
    : 0;
  const vatPayableXof = vatCollectedXof - vatDeductibleXof;

  const treasuryBalances = accounts
    .filter((a) => a.accountClass === 5)
    .map((a) => {
      const mv = totalsByAccountId.get(a.id);
      return {
        code: a.code,
        label: a.label,
        balanceXof: (mv?.debit || 0) - (mv?.credit || 0),
      };
    });

  const incomeStatement: AccountingIncomeStatement = {
    period: {
      startDate: startDate || null,
      endDate: endDate || null,
    },
    revenues,
    expenses,
    totalRevenueXof,
    totalExpenseXof,
    netResultXof: totalRevenueXof - totalExpenseXof,
    vatCollectedXof,
    vatDeductibleXof,
    vatPayableXof,
    treasuryBalances,
  };

    return {
      accounts,
      entries,
      trialBalance,
      selectedAccountId: requestedAccountId,
      ledger,
      incomeStatement,
    };
  });
}

export async function createAccountingAccount(
  auth: AuthContext,
  body: Record<string, unknown>,
): Promise<AccountingAccount> {
  const rid = auth.restaurantId!;
  assertTenantId(rid);
  const code = typeof body.code === 'string' ? body.code.trim() : '';
  const label = typeof body.label === 'string' ? body.label.trim() : '';
  if (!/^\d{3,8}$/.test(code)) {
    throw new AppError(400, 'Le code compte SYSCOHADA doit comporter 3 à 8 chiffres.');
  }
  if (label.length < 2) {
    throw new AppError(400, 'Libellé du compte requis (min. 2 caractères).');
  }
  const accountClass = Number(code[0]);
  if (accountClass < 1 || accountClass > 8) {
    throw new AppError(400, 'Classe comptable SYSCOHADA invalide (1 à 8).');
  }
  const defaults = inferCategoryAndSide(accountClass);
  const category = (
    ['ASSET', 'LIABILITY', 'EQUITY', 'EXPENSE', 'REVENUE'].includes(String(body.category))
      ? String(body.category)
      : defaults.category
  ) as AccountingCategory;
  const normalSide =
    body.normalSide === 'CREDIT' || body.normalSide === 'DEBIT'
      ? body.normalSide
      : defaults.normalSide;

  return withTransaction(async (trx) => {
    await ensureDefaultChartOfAccounts(rid, trx);
    const dup = await trx('accounting_accounts')
      .select('id')
      .where({ restaurant_id: rid, code })
      .first();
    if (dup) {
      throw new AppError(409, `Le compte ${code} existe déjà dans le plan comptable.`);
    }
    const id = generateId('acc');
    const now = new Date().toISOString();
    await trx('accounting_accounts').insert({
      id,
      restaurant_id: rid,
      code,
      label: label.slice(0, 140),
      account_class: accountClass,
      category,
      normal_side: normalSide,
      is_system: 0,
      active: 1,
      created_at: now,
    });
    await recordAudit(trx, {
      actorUserId: auth.userId,
      actorEmail: auth.email,
      actorRole: auth.role,
      restaurantId: rid,
      action: 'ACCOUNTING_ACCOUNT_CREATED',
      targetType: 'ACCOUNTING_ACCOUNT',
      targetId: id,
      details: `${code} - ${label}`,
    });
    const row = (await trx('accounting_accounts')
      .select('*')
      .where({ id, restaurant_id: rid })
      .first()) as Record<string, unknown>;
    return mapAccountRow(row);
  });
}

export async function toggleAccountingAccountActive(
  auth: AuthContext,
  accountId: string,
  active: boolean,
) {
  const rid = auth.restaurantId!;
  assertTenantId(rid);
  return withTransaction(async (trx) => {
    const existing = (await trx('accounting_accounts')
      .select('*')
      .where({ id: accountId, restaurant_id: rid })
      .first()) as Record<string, unknown> | undefined;
    if (!existing) throw new AppError(404, 'Compte comptable introuvable.');
    await trx('accounting_accounts')
      .where({ id: accountId, restaurant_id: rid })
      .update({ active: active ? 1 : 0 });
    return mapAccountRow({ ...existing, active: active ? 1 : 0 });
  });
}

export async function createAccountingEntry(
  auth: AuthContext,
  body: Record<string, unknown>,
): Promise<AccountingEntry> {
  const rid = auth.restaurantId!;
  assertTenantId(rid);

  const entryDate =
    typeof body.entryDate === 'string' && /^\d{4}-\d{2}-\d{2}$/.test(body.entryDate.trim())
      ? body.entryDate.trim()
      : new Date().toISOString().slice(0, 10);
  const journalCode = (
    ['VE', 'AC', 'TR', 'OD', 'AN'].includes(String(body.journalCode))
      ? String(body.journalCode)
      : 'OD'
  ) as AccountingJournalCode;
  const description =
    typeof body.description === 'string' && body.description.trim()
      ? body.description.trim()
      : '';
  if (description.length < 2) {
    throw new AppError(400, 'Libellé de l’écriture comptable requis.');
  }
  const reference = typeof body.reference === 'string' ? body.reference.trim() : '';
  const rawLines = Array.isArray(body.lines) ? body.lines : [];

  return withTransaction(async (trx) => {
    const entry = await postJournalEntryTx(
      {
        rid,
        entryDate,
        journalCode,
        reference,
        description,
        sourceType: 'MANUAL',
        sourceId: null,
        createdByUserId: auth.userId,
        lines: rawLines.map((ln) => {
          const r = ln as Record<string, unknown>;
          return {
            accountId: String(r.accountId || ''),
            label: typeof r.label === 'string' ? r.label : undefined,
            debitXof: Number(r.debitXof || 0),
            creditXof: Number(r.creditXof || 0),
          };
        }),
      },
      trx,
    );

    await recordAudit(trx, {
      actorUserId: auth.userId,
      actorEmail: auth.email,
      actorRole: auth.role,
      restaurantId: rid,
      action: 'ACCOUNTING_ENTRY_POSTED',
      targetType: 'ACCOUNTING_ENTRY',
      targetId: entry.id,
      details: `${entry.entryNumber} (${entry.journalCode}) · ${entry.totalDebitXof} FCFA`,
    });

    return entry;
  });
}

export async function reverseAccountingEntry(
  auth: AuthContext,
  entryId: string,
): Promise<AccountingEntry> {
  const rid = auth.restaurantId!;
  assertTenantId(rid);

  return withTransaction(async (trx) => {
    const original = (await trx('accounting_entries')
      .select('*')
      .where({ id: entryId, restaurant_id: rid })
      .first()) as Record<string, unknown> | undefined;
    if (!original) {
      throw new AppError(404, 'Écriture comptable introuvable.');
    }
    if (original.status === 'REVERSED') {
      throw new AppError(409, 'Cette écriture a déjà fait l’objet d’une contre-passation.');
    }

    const origLines = (await trx('accounting_entry_lines')
      .select('*')
      .where({ entry_id: entryId, restaurant_id: rid })
      .orderBy('line_order', 'asc')) as Array<Record<string, unknown>>;

    if (origLines.length < 2) {
      throw new AppError(400, 'Écriture source incomplète pour contre-passation.');
    }

    const today = new Date().toISOString().slice(0, 10);
    const reversal = await postJournalEntryTx(
      {
        rid,
        entryDate: today,
        journalCode: 'OD',
        reference: String(original.entry_number),
        description: `Contre-passation de ${String(original.entry_number)} · ${String(original.description)}`,
        sourceType: 'REVERSAL',
        sourceId: entryId,
        createdByUserId: auth.userId,
        lines: origLines.map((ln) => ({
          accountId: String(ln.account_id),
          label: `Extourne : ${String(ln.label || '')}`,
          debitXof: Number(ln.credit_xof || 0),
          creditXof: Number(ln.debit_xof || 0),
        })),
      },
      trx,
    );

    await trx('accounting_entries')
      .where({ id: entryId, restaurant_id: rid })
      .update({
        status: 'REVERSED',
        reversed_entry_id: reversal.id,
      });

    await recordAudit(trx, {
      actorUserId: auth.userId,
      actorEmail: auth.email,
      actorRole: auth.role,
      restaurantId: rid,
      action: 'ACCOUNTING_ENTRY_REVERSED',
      targetType: 'ACCOUNTING_ENTRY',
      targetId: entryId,
      details: `${String(original.entry_number)} -> ${reversal.entryNumber}`,
    });

    return reversal;
  });
}

export async function exportAccountingCsv(
  rid: string,
  query?: {
    startDate?: unknown;
    endDate?: unknown;
    journalCode?: unknown;
    scope?: unknown;
  },
): Promise<string> {
  const workspace = await getAccountingWorkspace(rid, query);
  const header =
    'Journal,Numero_Piece,Date_Ecriture,Compte,Libelle_Compte,Reference,Libelle_Ligne,Debit_FCFA,Credit_FCFA,Statut';
  const rows: string[] = [header];
  for (const entry of workspace.entries) {
    for (const ln of entry.lines) {
      rows.push(
        [
          escapeCsvCell(entry.journalCode),
          escapeCsvCell(entry.entryNumber),
          escapeCsvCell(entry.entryDate),
          escapeCsvCell(ln.accountCode),
          escapeCsvCell(ln.accountLabel),
          escapeCsvCell(entry.reference),
          escapeCsvCell(ln.label),
          ln.debitXof,
          ln.creditXof,
          escapeCsvCell(entry.status),
        ].join(','),
      );
    }
  }
  return `\uFEFF${rows.join('\n')}`;
}

export {
  createAccountingArchive,
  exportAccountingArchiveJson,
  listAccountingArchives,
  verifyAccountingArchive,
} from '../accountingArchiveService.ts';
