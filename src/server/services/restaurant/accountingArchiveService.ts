import crypto from 'node:crypto';
import fs from 'node:fs';
import path from 'node:path';
import type { Knex } from 'knex';
import { generateId, withTransaction } from '../../db.ts';
import { type AuthContext, recordAudit } from '../../auth.ts';
import { getDbClientType, withTenantTransaction } from '../../knex.ts';
import { AppError } from '../errors.ts';
import {
  canonicalJson,
  hmacSha256Hex,
  sha256Hex,
  timingSafeHexEquals,
} from '../auditChainService.ts';
import { assertTenantId, escapeCsvCell } from './shared.ts';
import type { AccountingArchive } from '../../../types/index.ts';

let cachedDevArchiveSecret: string | null = null;

function getArchiveHmacSecret(): string {
  const explicit =
    process.env.ACCOUNTING_ARCHIVE_HMAC_SECRET?.trim() ||
    process.env.AUDIT_HMAC_SECRET?.trim() ||
    process.env.JWT_SECRET?.trim();
  const isProdRuntime = process.env.NODE_ENV === 'production';
  const allowEphemeral = process.env.ALLOW_EPHEMERAL_JWT_SECRET === 'true';

  if (explicit && explicit.length > 0) {
    return explicit;
  }
  if (isProdRuntime && !allowEphemeral) {
    throw new Error(
      'Configuration sécurité critique : ACCOUNTING_ARCHIVE_HMAC_SECRET ou JWT_SECRET requis en production.',
    );
  }
  if (!cachedDevArchiveSecret) {
    if (!allowEphemeral && process.env.NODE_ENV !== 'test') {
      try {
        const secretPath = path.resolve(process.cwd(), 'data/.dev-archive-hmac-secret');
        if (fs.existsSync(secretPath)) {
          const existing = fs.readFileSync(secretPath, 'utf8').trim();
          if (existing.length >= 32) {
            cachedDevArchiveSecret = existing;
            return cachedDevArchiveSecret;
          }
        }
        const generated = crypto.randomBytes(32).toString('hex');
        fs.mkdirSync(path.dirname(secretPath), { recursive: true });
        fs.writeFileSync(secretPath, generated, { mode: 0o600 });
        cachedDevArchiveSecret = generated;
        return cachedDevArchiveSecret;
      } catch {
        // Fallback to in-memory random secret if filesystem is read-only
      }
    }
    cachedDevArchiveSecret = crypto.randomBytes(32).toString('hex');
  }
  return cachedDevArchiveSecret;
}

function validateAndGetMonthRange(periodMonth: string): {
  periodMonth: string;
  periodStart: string;
  periodEnd: string;
} {
  const trimmed = String(periodMonth || '').trim();
  const match = /^(\d{4})-(\d{2})$/.exec(trimmed);
  if (!match) {
    throw new AppError(400, 'Période comptable invalide (format YYYY-MM attendu).');
  }
  const year = Number(match[1]);
  const month = Number(match[2]);
  if (month < 1 || month > 12) {
    throw new AppError(400, 'Mois comptable invalide (01 à 12).');
  }
  const lastDay = new Date(Date.UTC(year, month, 0)).getUTCDate();
  const mm = String(month).padStart(2, '0');
  const ddEnd = String(lastDay).padStart(2, '0');
  return {
    periodMonth: `${year}-${mm}`,
    periodStart: `${year}-${mm}-01`,
    periodEnd: `${year}-${mm}-${ddEnd}`,
  };
}

function mapArchiveRow(row: Record<string, unknown>): AccountingArchive {
  return {
    id: String(row.id),
    restaurantId: String(row.restaurant_id),
    periodMonth: String(row.period_month),
    periodStart: String(row.period_start),
    periodEnd: String(row.period_end),
    entryCount: Number(row.entry_count || 0),
    fneCount: Number(row.fne_count || 0),
    totalDebitXof: Number(row.total_debit_xof || 0),
    totalCreditXof: Number(row.total_credit_xof || 0),
    totalFneTtcXof: Number(row.total_fne_ttc_xof || 0),
    prevArchiveHash: String(row.prev_archive_hash || 'GENESIS'),
    payloadHash: String(row.payload_hash),
    archiveHash: String(row.archive_hash),
    signatureHmac: String(row.signature_hmac),
    triggerMode:
      row.trigger_mode === 'CRON' ? 'CRON' : 'MANUAL',
    createdByUserId: row.created_by_user_id ? String(row.created_by_user_id) : null,
    createdAt: String(row.created_at),
  };
}

async function buildFiscalSnapshot(
  conn: Knex | Knex.Transaction,
  rid: string,
  periodMonth: string,
  periodStart: string,
  periodEnd: string,
) {
  const entries = (await conn('accounting_entries')
    .select(
      'id',
      'entry_number',
      'entry_date',
      'journal_code',
      'reference',
      'description',
      'source_type',
      'source_id',
      'status',
      'reversed_entry_id',
      'total_debit_xof',
      'total_credit_xof',
      'created_by_user_id',
      'created_at',
    )
    .where('restaurant_id', rid)
    .andWhere('entry_date', '>=', periodStart)
    .andWhere('entry_date', '<=', periodEnd)
    .orderBy('entry_date', 'asc')
    .orderBy('entry_number', 'asc')
    .orderBy('id', 'asc')) as Array<Record<string, unknown>>;

  const entryIds = entries.map((e) => String(e.id));
  const lines =
    entryIds.length > 0
      ? ((await conn('accounting_entry_lines')
          .select(
            'id',
            'entry_id',
            'account_id',
            'account_code',
            'account_label',
            'label',
            'debit_xof',
            'credit_xof',
            'line_order',
          )
          .where('restaurant_id', rid)
          .whereIn('entry_id', entryIds)
          .orderBy('entry_id', 'asc')
          .orderBy('line_order', 'asc')
          .orderBy('id', 'asc')) as Array<Record<string, unknown>>)
      : [];

  const linesByEntry = new Map<string, Array<Record<string, unknown>>>();
  for (const line of lines) {
    const eid = String(line.entry_id);
    const arr = linesByEntry.get(eid) || [];
    arr.push({
      id: String(line.id),
      accountId: String(line.account_id),
      accountCode: String(line.account_code),
      accountLabel: String(line.account_label),
      label: String(line.label || ''),
      debitXof: Number(line.debit_xof || 0),
      creditXof: Number(line.credit_xof || 0),
      lineOrder: Number(line.line_order || 0),
    });
    linesByEntry.set(eid, arr);
  }

  const normalizedEntries = entries.map((e) => ({
    id: String(e.id),
    entryNumber: String(e.entry_number),
    entryDate: String(e.entry_date),
    journalCode: String(e.journal_code),
    reference: String(e.reference || ''),
    description: String(e.description),
    sourceType: String(e.source_type),
    sourceId: e.source_id ? String(e.source_id) : null,
    status: String(e.status),
    reversedEntryId: e.reversed_entry_id ? String(e.reversed_entry_id) : null,
    totalDebitXof: Number(e.total_debit_xof || 0),
    totalCreditXof: Number(e.total_credit_xof || 0),
    createdByUserId: e.created_by_user_id ? String(e.created_by_user_id) : null,
    createdAt: String(e.created_at),
    lines: linesByEntry.get(String(e.id)) || [],
  }));

  const fneRows = (await conn('fne_invoices')
    .select(
      'id',
      'fne_reference',
      'fne_token',
      'invoice_type',
      'source_type',
      'source_id',
      'parent_fne_id',
      'client_type',
      'client_name',
      'client_ncc',
      'payment_method',
      'currency',
      'items_json',
      'subtotal_ht_xof',
      'tax_rate_percent',
      'tax_xof',
      'other_taxes_xof',
      'total_ttc_xof',
      'mode',
      'status',
      'certified_at',
      'created_at',
    )
    .where('restaurant_id', rid)
    .whereRaw('substr(created_at, 1, 7) = ?', [periodMonth])
    .orderBy('created_at', 'asc')
    .orderBy('fne_reference', 'asc')
    .orderBy('id', 'asc')) as Array<Record<string, unknown>>;

  const normalizedFne = fneRows.map((f) => ({
    id: String(f.id),
    fneReference: String(f.fne_reference),
    fneToken: String(f.fne_token),
    invoiceType: String(f.invoice_type),
    sourceType: String(f.source_type),
    sourceId: f.source_id ? String(f.source_id) : null,
    parentFneId: f.parent_fne_id ? String(f.parent_fne_id) : null,
    clientType: String(f.client_type),
    clientName: String(f.client_name),
    clientNcc: String(f.client_ncc || ''),
    paymentMethod: String(f.payment_method),
    currency: String(f.currency),
    itemsJson: String(f.items_json),
    subtotalHtXof: Number(f.subtotal_ht_xof || 0),
    taxRatePercent: Number(f.tax_rate_percent || 0),
    taxXof: Number(f.tax_xof || 0),
    otherTaxesXof: Number(f.other_taxes_xof || 0),
    totalTtcXof: Number(f.total_ttc_xof || 0),
    mode: String(f.mode),
    status: String(f.status),
    certifiedAt: String(f.certified_at),
    createdAt: String(f.created_at),
  }));

  const totalDebitXof = normalizedEntries.reduce(
    (sum, item) => sum + item.totalDebitXof,
    0,
  );
  const totalCreditXof = normalizedEntries.reduce(
    (sum, item) => sum + item.totalCreditXof,
    0,
  );
  const totalFneTtcXof = normalizedFne.reduce(
    (sum, item) => sum + item.totalTtcXof,
    0,
  );

  return {
    version: 1,
    restaurantId: rid,
    periodMonth,
    periodStart,
    periodEnd,
    totals: {
      entryCount: normalizedEntries.length,
      fneCount: normalizedFne.length,
      totalDebitXof,
      totalCreditXof,
      totalFneTtcXof,
    },
    entries: normalizedEntries,
    fneInvoices: normalizedFne,
  };
}

export async function sealAccountingArchiveTx(params: {
  rid: string;
  periodMonth: string;
  actorUserId: string | null;
  actorEmail: string;
  actorRole: string;
  triggerMode: 'MANUAL' | 'CRON';
  trx: Knex.Transaction;
}) {
  const { periodMonth, periodStart, periodEnd } = validateAndGetMonthRange(
    params.periodMonth,
  );

  // Serialize archive sealing per restaurant on PostgreSQL.
  const restQuery = params.trx('restaurants')
    .select('id')
    .where('id', params.rid);
  if (getDbClientType(params.trx) === 'pg') {
    restQuery.forUpdate();
  }
  await restQuery.first();

  const existing = (await params.trx('accounting_archives')
    .select('id')
    .where({ restaurant_id: params.rid, period_month: periodMonth })
    .first()) as { id: string } | undefined;

  if (existing) {
    if (params.triggerMode === 'CRON') {
      return { skipped: true as const, archive: null };
    }
    throw new AppError(
      409,
      `Une archive comptable signée existe déjà pour la période ${periodMonth}.`,
    );
  }

  const snapshot = await buildFiscalSnapshot(
    params.trx,
    params.rid,
    periodMonth,
    periodStart,
    periodEnd,
  );
  const snapshotJson = canonicalJson(snapshot);
  const payloadHash = sha256Hex(snapshotJson);

  const prevArchive = (await params.trx('accounting_archives')
    .select('archive_hash')
    .where('restaurant_id', params.rid)
    .orderBy('period_month', 'desc')
    .orderBy('created_at', 'desc')
    .first()) as { archive_hash: string } | undefined;

  const prevArchiveHash = prevArchive?.archive_hash
    ? String(prevArchive.archive_hash)
    : 'GENESIS';

  const archiveHash = sha256Hex(
    canonicalJson({
      restaurantId: params.rid,
      periodMonth,
      prevArchiveHash,
      payloadHash,
    }),
  );

  const signatureHmac = hmacSha256Hex(
    getArchiveHmacSecret(),
    `${params.rid}:${periodMonth}:${archiveHash}`,
  );

  const id = generateId('arc');
  const now = new Date().toISOString();

  await params.trx('accounting_archives').insert({
    id,
    restaurant_id: params.rid,
    period_month: periodMonth,
    period_start: periodStart,
    period_end: periodEnd,
    entry_count: snapshot.totals.entryCount,
    fne_count: snapshot.totals.fneCount,
    total_debit_xof: snapshot.totals.totalDebitXof,
    total_credit_xof: snapshot.totals.totalCreditXof,
    total_fne_ttc_xof: snapshot.totals.totalFneTtcXof,
    prev_archive_hash: prevArchiveHash,
    payload_hash: payloadHash,
    archive_hash: archiveHash,
    signature_hmac: signatureHmac,
    snapshot_json: snapshotJson,
    created_by_user_id: params.actorUserId,
    trigger_mode: params.triggerMode,
    created_at: now,
  });

  await recordAudit(params.trx, {
    actorUserId: params.actorUserId,
    actorEmail: params.actorEmail,
    actorRole: params.actorRole,
    restaurantId: params.rid,
    action: 'ACCOUNTING_ARCHIVE_CREATED',
    targetType: 'ACCOUNTING_ARCHIVE',
    targetId: id,
    details: `${periodMonth} · ${snapshot.totals.entryCount} écritures · ${snapshot.totals.fneCount} FNE · hash=${archiveHash.slice(0, 12)}`,
  });

  return {
    skipped: false as const,
    archive: mapArchiveRow({
      id,
      restaurant_id: params.rid,
      period_month: periodMonth,
      period_start: periodStart,
      period_end: periodEnd,
      entry_count: snapshot.totals.entryCount,
      fne_count: snapshot.totals.fneCount,
      total_debit_xof: snapshot.totals.totalDebitXof,
      total_credit_xof: snapshot.totals.totalCreditXof,
      total_fne_ttc_xof: snapshot.totals.totalFneTtcXof,
      prev_archive_hash: prevArchiveHash,
      payload_hash: payloadHash,
      archive_hash: archiveHash,
      signature_hmac: signatureHmac,
      created_by_user_id: params.actorUserId,
      trigger_mode: params.triggerMode,
      created_at: now,
    }),
  };
}

export async function createAccountingArchive(
  auth: AuthContext,
  body: Record<string, unknown>,
) {
  const rid = auth.restaurantId!;
  assertTenantId(rid);
  const periodMonth = String(body?.periodMonth || '').trim();
  const res = await withTransaction((trx) =>
    sealAccountingArchiveTx({
      rid,
      periodMonth,
      actorUserId: auth.userId,
      actorEmail: auth.email,
      actorRole: auth.role,
      triggerMode: 'MANUAL',
      trx,
    }),
  );
  return res.archive!;
}

export async function listAccountingArchives(rid: string) {
  assertTenantId(rid);
  const rows = (await withTenantTransaction(rid, (trx) =>
    trx('accounting_archives')
      .select(
        'id',
        'restaurant_id',
        'period_month',
        'period_start',
        'period_end',
        'entry_count',
        'fne_count',
        'total_debit_xof',
        'total_credit_xof',
        'total_fne_ttc_xof',
        'prev_archive_hash',
        'payload_hash',
        'archive_hash',
        'signature_hmac',
        'created_by_user_id',
        'trigger_mode',
        'created_at',
      )
      .where('restaurant_id', rid)
      .orderBy('period_month', 'desc')
      .orderBy('created_at', 'desc'),
  )) as Array<Record<string, unknown>>;

  return rows.map(mapArchiveRow);
}

export async function verifyAccountingArchive(rid: string, archiveId: string) {
  assertTenantId(rid);
  const { row, liveSnapshot } = await withTenantTransaction(rid, async (trx) => {
    const archiveRow = (await trx('accounting_archives')
      .select('*')
      .where({ id: archiveId, restaurant_id: rid })
      .first()) as Record<string, unknown> | undefined;

    if (!archiveRow) {
      throw new AppError(404, 'Archive comptable introuvable.');
    }

    const snap = await buildFiscalSnapshot(
      trx,
      rid,
      String(archiveRow.period_month),
      String(archiveRow.period_start),
      String(archiveRow.period_end),
    );
    return { row: archiveRow, liveSnapshot: snap };
  });

  const snapshotJson = String(row.snapshot_json || '');
  let parsedSnapshot: Record<string, unknown> | null = null;
  let canonicalSnapshotValid = true;
  try {
    parsedSnapshot = JSON.parse(snapshotJson) as Record<string, unknown>;
  } catch {
    canonicalSnapshotValid = false;
  }

  const recomputedPayloadHash = sha256Hex(
    parsedSnapshot ? canonicalJson(parsedSnapshot) : snapshotJson,
  );
  const payloadHashMatch = timingSafeHexEquals(
    recomputedPayloadHash,
    String(row.payload_hash || ''),
  );

  const recomputedArchiveHash = sha256Hex(
    canonicalJson({
      restaurantId: String(row.restaurant_id),
      periodMonth: String(row.period_month),
      prevArchiveHash: String(row.prev_archive_hash || 'GENESIS'),
      payloadHash: String(row.payload_hash || ''),
    }),
  );
  const archiveHashMatch = timingSafeHexEquals(
    recomputedArchiveHash,
    String(row.archive_hash || ''),
  );

  const expectedSig = hmacSha256Hex(
    getArchiveHmacSecret(),
    `${String(row.restaurant_id)}:${String(row.period_month)}:${String(row.archive_hash || '')}`,
  );
  const signatureMatch = timingSafeHexEquals(
    expectedSig,
    String(row.signature_hmac || ''),
  );

  const livePayloadHash = sha256Hex(canonicalJson(liveSnapshot));
  const liveLedgerMatch = timingSafeHexEquals(
    livePayloadHash,
    String(row.payload_hash || ''),
  );

  const reasons: string[] = [];
  if (!canonicalSnapshotValid) reasons.push('JSON instantané corrompu.');
  if (!payloadHashMatch) reasons.push('Empreinte SHA-256 du contenu invalide.');
  if (!archiveHashMatch) reasons.push('Chaînage cryptographique de l’archive rompu.');
  if (!signatureMatch) reasons.push('Signature HMAC de conformité invalide.');
  if (!liveLedgerMatch) {
    reasons.push(
      'Divergence détectée entre l’archive scellée et les écritures/FNE actuelles de la période.',
    );
  }

  const valid =
    canonicalSnapshotValid &&
    payloadHashMatch &&
    archiveHashMatch &&
    signatureMatch &&
    liveLedgerMatch;

  return {
    valid,
    sealValid: canonicalSnapshotValid && payloadHashMatch && archiveHashMatch && signatureMatch,
    liveLedgerMatch,
    reasons,
    archive: mapArchiveRow(row),
    verifiedAt: new Date().toISOString(),
  };
}

export async function exportAccountingArchiveJson(
  rid: string,
  archiveId: string,
) {
  const verification = await verifyAccountingArchive(rid, archiveId);
  const row = (await withTenantTransaction(rid, (trx) =>
    trx('accounting_archives')
      .select('snapshot_json')
      .where({ id: archiveId, restaurant_id: rid })
      .first(),
  )) as { snapshot_json: string } | undefined;

  let snapshot: unknown = null;
  try {
    snapshot = JSON.parse(String(row?.snapshot_json || 'null'));
  } catch {
    snapshot = null;
  }

  return {
    exportedAt: new Date().toISOString(),
    standard: 'SYSCOHADA-FNE-ARCHIVE-V1',
    archive: verification.archive,
    verification: {
      valid: verification.valid,
      sealValid: verification.sealValid,
      liveLedgerMatch: verification.liveLedgerMatch,
      reasons: verification.reasons,
      verifiedAt: verification.verifiedAt,
    },
    snapshot,
  };
}

export interface MonthlyFiscalReportTrialBalanceRow {
  accountCode: string;
  accountLabel: string;
  accountClass: number;
  totalDebitXof: number;
  totalCreditXof: number;
  debitBalanceXof: number;
  creditBalanceXof: number;
}

export interface MonthlyFiscalReportJournalSummary {
  journalCode: string;
  entryCount: number;
  totalDebitXof: number;
  totalCreditXof: number;
}

export interface MonthlyFiscalReport {
  standard: 'SYSCOHADA-FISCAL-MONTHLY-V1';
  generatedAt: string;
  periodMonth: string;
  periodStart: string;
  periodEnd: string;
  establishment: {
    id: string;
    name: string;
    establishmentName: string;
    ncc: string;
    taxRegime: string;
    taxRatePercent: number;
    currency: string;
    address: string;
    city: string;
    phone: string;
  };
  fiscalSummary: {
    entryCount: number;
    lineCount: number;
    totalDebitXof: number;
    totalCreditXof: number;
    balanceDiffXof: number;
    balanced: boolean;
    revenueSales701Xof: number;
    revenueB2b706Xof: number;
    revenueOther707Xof: number;
    totalRevenueClass7Xof: number;
    totalExpenseClass6Xof: number;
    operatingResultXof: number;
    vatCollected4431Xof: number;
    vatDeductible4452Xof: number;
    vatDue4441BalanceXof: number;
    netVatToPayEstimateXof: number;
    vatCreditCarryForwardXof: number;
  };
  fneSummary: {
    invoiceCount: number;
    saleCount: number;
    creditNoteCount: number;
    salesHtXof: number;
    salesTaxXof: number;
    salesOtherTaxesXof: number;
    salesTtcXof: number;
    creditNotesHtXof: number;
    creditNotesTaxXof: number;
    creditNotesOtherTaxesXof: number;
    creditNotesTtcXof: number;
    netHtXof: number;
    netTaxXof: number;
    netOtherTaxesXof: number;
    netTtcXof: number;
  };
  journalBreakdown: MonthlyFiscalReportJournalSummary[];
  trialBalance: MonthlyFiscalReportTrialBalanceRow[];
  entries: Array<{
    id: string;
    entryNumber: string;
    entryDate: string;
    journalCode: string;
    reference: string;
    description: string;
    sourceType: string;
    status: string;
    totalDebitXof: number;
    totalCreditXof: number;
    lines: Array<{
      accountCode: string;
      accountLabel: string;
      label: string;
      debitXof: number;
      creditXof: number;
    }>;
  }>;
  fneInvoices: Array<{
    fneReference: string;
    invoiceType: string;
    clientType: string;
    clientName: string;
    clientNcc: string;
    paymentMethod: string;
    subtotalHtXof: number;
    taxRatePercent: number;
    taxXof: number;
    otherTaxesXof: number;
    totalTtcXof: number;
    mode: string;
    status: string;
    certifiedAt: string;
    createdAt: string;
  }>;
  sealedArchive: {
    id: string;
    archiveHash: string;
    prevArchiveHash: string;
    payloadHash: string;
    triggerMode: 'CRON' | 'MANUAL';
    createdAt: string;
    entryCount: number;
    fneCount: number;
  } | null;
}

export async function generateMonthlyFiscalReport(
  rid: string,
  rawPeriodMonth: string,
): Promise<MonthlyFiscalReport> {
  assertTenantId(rid);
  const { periodMonth, periodStart, periodEnd } =
    validateAndGetMonthRange(rawPeriodMonth);

  const { restaurantRow, accountClassRows, archiveRow, snapshot } =
    await withTenantTransaction(rid, async (trx) => {
      const rest = (await trx('restaurants')
        .select(
          'id',
          'name',
          'currency',
          'tax_rate_percent',
          'address',
          'city',
          'phone',
          'fne_ncc',
          'fne_tax_regime',
          'fne_establishment',
        )
        .where('id', rid)
        .first()) as Record<string, unknown> | undefined;

      if (!rest) {
        throw new AppError(404, 'Restaurant introuvable.');
      }

      const accounts = (await trx('accounting_accounts')
        .select('code', 'account_class')
        .where('restaurant_id', rid)) as Array<{
        code: string;
        account_class: number;
      }>;

      const archive = (await trx('accounting_archives')
        .select(
          'id',
          'archive_hash',
          'prev_archive_hash',
          'payload_hash',
          'trigger_mode',
          'created_at',
          'entry_count',
          'fne_count',
        )
        .where({ restaurant_id: rid, period_month: periodMonth })
        .first()) as Record<string, unknown> | undefined;

      const snap = await buildFiscalSnapshot(
        trx,
        rid,
        periodMonth,
        periodStart,
        periodEnd,
      );

      return {
        restaurantRow: rest,
        accountClassRows: accounts,
        archiveRow: archive || null,
        snapshot: snap,
      };
    });

  const accountClassByCode = new Map<string, number>();
  for (const acc of accountClassRows) {
    accountClassByCode.set(String(acc.code), Number(acc.account_class || 0));
  }

  const trialMap = new Map<
    string,
    {
      accountCode: string;
      accountLabel: string;
      accountClass: number;
      totalDebitXof: number;
      totalCreditXof: number;
    }
  >();
  const journalMap = new Map<string, MonthlyFiscalReportJournalSummary>();

  let lineCount = 0;
  for (const entry of snapshot.entries) {
    const jCode = String(entry.journalCode || 'OD');
    const jAgg = journalMap.get(jCode) || {
      journalCode: jCode,
      entryCount: 0,
      totalDebitXof: 0,
      totalCreditXof: 0,
    };
    jAgg.entryCount += 1;
    jAgg.totalDebitXof += Number(entry.totalDebitXof || 0);
    jAgg.totalCreditXof += Number(entry.totalCreditXof || 0);
    journalMap.set(jCode, jAgg);

    for (const rawLine of entry.lines as Array<Record<string, unknown>>) {
      lineCount += 1;
      const code = String(rawLine.accountCode || '');
      const label = String(rawLine.accountLabel || '');
      const debit = Number(rawLine.debitXof || 0);
      const credit = Number(rawLine.creditXof || 0);
      const firstDigit = Number(code.charAt(0));
      const accClass =
        accountClassByCode.get(code) ||
        (Number.isInteger(firstDigit) && firstDigit >= 1 && firstDigit <= 9
          ? firstDigit
          : 0);

      const agg = trialMap.get(code) || {
        accountCode: code,
        accountLabel: label,
        accountClass: accClass,
        totalDebitXof: 0,
        totalCreditXof: 0,
      };
      agg.totalDebitXof += debit;
      agg.totalCreditXof += credit;
      if (!agg.accountLabel && label) {
        agg.accountLabel = label;
      }
      trialMap.set(code, agg);
    }
  }

  const trialBalance: MonthlyFiscalReportTrialBalanceRow[] = Array.from(
    trialMap.values(),
  )
    .sort((a, b) => a.accountCode.localeCompare(b.accountCode, 'fr'))
    .map((row) => {
      const diff = row.totalDebitXof - row.totalCreditXof;
      return {
        ...row,
        debitBalanceXof: diff > 0 ? diff : 0,
        creditBalanceXof: diff < 0 ? Math.abs(diff) : 0,
      };
    });

  const sumNetCredit = (predicate: (r: MonthlyFiscalReportTrialBalanceRow) => boolean) =>
    trialBalance
      .filter(predicate)
      .reduce((sum, r) => sum + (r.totalCreditXof - r.totalDebitXof), 0);

  const sumNetDebit = (predicate: (r: MonthlyFiscalReportTrialBalanceRow) => boolean) =>
    trialBalance
      .filter(predicate)
      .reduce((sum, r) => sum + (r.totalDebitXof - r.totalCreditXof), 0);

  const revenueSales701Xof = sumNetCredit((r) => r.accountCode.startsWith('701'));
  const revenueB2b706Xof = sumNetCredit((r) => r.accountCode.startsWith('706'));
  const revenueOther707Xof = sumNetCredit((r) => r.accountCode.startsWith('707'));
  const totalRevenueClass7Xof = sumNetCredit(
    (r) => r.accountClass === 7 || r.accountCode.startsWith('7'),
  );
  const totalExpenseClass6Xof = sumNetDebit(
    (r) => r.accountClass === 6 || r.accountCode.startsWith('6'),
  );
  const operatingResultXof = totalRevenueClass7Xof - totalExpenseClass6Xof;

  const vatCollected4431Xof = sumNetCredit((r) => r.accountCode.startsWith('4431'));
  const vatDeductible4452Xof = sumNetDebit((r) => r.accountCode.startsWith('4452'));
  const vatDue4441BalanceXof = sumNetCredit((r) => r.accountCode.startsWith('4441'));
  const vatNet = vatCollected4431Xof - vatDeductible4452Xof;
  const netVatToPayEstimateXof = Math.max(0, vatNet);
  const vatCreditCarryForwardXof = Math.max(0, -vatNet);

  const totalDebitXof = snapshot.totals.totalDebitXof;
  const totalCreditXof = snapshot.totals.totalCreditXof;
  const balanceDiffXof = totalDebitXof - totalCreditXof;

  let saleCount = 0;
  let creditNoteCount = 0;
  let salesHtXof = 0;
  let salesTaxXof = 0;
  let salesOtherTaxesXof = 0;
  let salesTtcXof = 0;
  let creditNotesHtXof = 0;
  let creditNotesTaxXof = 0;
  let creditNotesOtherTaxesXof = 0;
  let creditNotesTtcXof = 0;

  for (const inv of snapshot.fneInvoices) {
    if (inv.invoiceType === 'CREDIT_NOTE') {
      creditNoteCount += 1;
      creditNotesHtXof += inv.subtotalHtXof;
      creditNotesTaxXof += inv.taxXof;
      creditNotesOtherTaxesXof += inv.otherTaxesXof;
      creditNotesTtcXof += inv.totalTtcXof;
    } else {
      saleCount += 1;
      salesHtXof += inv.subtotalHtXof;
      salesTaxXof += inv.taxXof;
      salesOtherTaxesXof += inv.otherTaxesXof;
      salesTtcXof += inv.totalTtcXof;
    }
  }

  return {
    standard: 'SYSCOHADA-FISCAL-MONTHLY-V1',
    generatedAt: new Date().toISOString(),
    periodMonth,
    periodStart,
    periodEnd,
    establishment: {
      id: String(restaurantRow.id),
      name: String(restaurantRow.name || ''),
      establishmentName: String(
        restaurantRow.fne_establishment || restaurantRow.name || '',
      ),
      ncc: String(restaurantRow.fne_ncc || ''),
      taxRegime: String(restaurantRow.fne_tax_regime || 'RNI'),
      taxRatePercent: Number(restaurantRow.tax_rate_percent ?? 18),
      currency: String(restaurantRow.currency || 'XOF'),
      address: String(restaurantRow.address || ''),
      city: String(restaurantRow.city || ''),
      phone: String(restaurantRow.phone || ''),
    },
    fiscalSummary: {
      entryCount: snapshot.totals.entryCount,
      lineCount,
      totalDebitXof,
      totalCreditXof,
      balanceDiffXof,
      balanced: balanceDiffXof === 0,
      revenueSales701Xof,
      revenueB2b706Xof,
      revenueOther707Xof,
      totalRevenueClass7Xof,
      totalExpenseClass6Xof,
      operatingResultXof,
      vatCollected4431Xof,
      vatDeductible4452Xof,
      vatDue4441BalanceXof,
      netVatToPayEstimateXof,
      vatCreditCarryForwardXof,
    },
    fneSummary: {
      invoiceCount: snapshot.fneInvoices.length,
      saleCount,
      creditNoteCount,
      salesHtXof,
      salesTaxXof,
      salesOtherTaxesXof,
      salesTtcXof,
      creditNotesHtXof,
      creditNotesTaxXof,
      creditNotesOtherTaxesXof,
      creditNotesTtcXof,
      netHtXof: salesHtXof - creditNotesHtXof,
      netTaxXof: salesTaxXof - creditNotesTaxXof,
      netOtherTaxesXof: salesOtherTaxesXof - creditNotesOtherTaxesXof,
      netTtcXof: salesTtcXof - creditNotesTtcXof,
    },
    journalBreakdown: Array.from(journalMap.values()).sort((a, b) =>
      a.journalCode.localeCompare(b.journalCode, 'fr'),
    ),
    trialBalance,
    entries: snapshot.entries.map((e) => ({
      id: e.id,
      entryNumber: e.entryNumber,
      entryDate: e.entryDate,
      journalCode: e.journalCode,
      reference: e.reference,
      description: e.description,
      sourceType: e.sourceType,
      status: e.status,
      totalDebitXof: e.totalDebitXof,
      totalCreditXof: e.totalCreditXof,
      lines: (e.lines as Array<Record<string, unknown>>).map((ln) => ({
        accountCode: String(ln.accountCode || ''),
        accountLabel: String(ln.accountLabel || ''),
        label: String(ln.label || ''),
        debitXof: Number(ln.debitXof || 0),
        creditXof: Number(ln.creditXof || 0),
      })),
    })),
    fneInvoices: snapshot.fneInvoices.map((f) => ({
      fneReference: f.fneReference,
      invoiceType: f.invoiceType,
      clientType: f.clientType,
      clientName: f.clientName,
      clientNcc: f.clientNcc,
      paymentMethod: f.paymentMethod,
      subtotalHtXof: f.subtotalHtXof,
      taxRatePercent: f.taxRatePercent,
      taxXof: f.taxXof,
      otherTaxesXof: f.otherTaxesXof,
      totalTtcXof: f.totalTtcXof,
      mode: f.mode,
      status: f.status,
      certifiedAt: f.certifiedAt,
      createdAt: f.createdAt,
    })),
    sealedArchive: archiveRow
      ? {
          id: String(archiveRow.id),
          archiveHash: String(archiveRow.archive_hash),
          prevArchiveHash: String(archiveRow.prev_archive_hash || 'GENESIS'),
          payloadHash: String(archiveRow.payload_hash),
          triggerMode: archiveRow.trigger_mode === 'CRON' ? 'CRON' : 'MANUAL',
          createdAt: String(archiveRow.created_at),
          entryCount: Number(archiveRow.entry_count || 0),
          fneCount: Number(archiveRow.fne_count || 0),
        }
      : null,
  };
}

export function formatMonthlyFiscalReportCsv(
  report: MonthlyFiscalReport,
): string {
  const row = (cells: unknown[]) => cells.map(escapeCsvCell).join(';');
  const lines: string[] = [];

  lines.push(row(['RAPPORT FISCAL MENSUEL DETAILLE — NORME SYSCOHADA']));
  lines.push(row(['Etablissement', report.establishment.establishmentName || report.establishment.name]));
  lines.push(row(['NCC / Identifiant fiscal', report.establishment.ncc || 'Non renseigne']));
  lines.push(row(['Regime fiscal', report.establishment.taxRegime]));
  lines.push(row(['Adresse', [report.establishment.address, report.establishment.city].filter(Boolean).join(', ') || 'Non renseignee']));
  lines.push(row(['Telephone', report.establishment.phone || 'Non renseigne']));
  lines.push(row(['Devise', report.establishment.currency]));
  lines.push(row(['Taux TVA de reference (%)', report.establishment.taxRatePercent]));
  lines.push(row(['Periode fiscale', report.periodMonth]));
  lines.push(row(['Du', report.periodStart, 'Au', report.periodEnd]));
  lines.push(row(['Date de generation (UTC)', report.generatedAt]));
  lines.push(row(['Norme', report.standard]));
  lines.push('');

  lines.push(row(['1. SYNTHESE FISCALE ET TVA (SYSCOHADA)']));
  lines.push(row(['Indicateur', 'Montant (XOF)']));
  lines.push(row(['Nombre d’ecritures comptables', report.fiscalSummary.entryCount]));
  lines.push(row(['Nombre de lignes d’ecritures', report.fiscalSummary.lineCount]));
  lines.push(row(['Total Debits', report.fiscalSummary.totalDebitXof]));
  lines.push(row(['Total Credits', report.fiscalSummary.totalCreditXof]));
  lines.push(row(['Ecart de balance', report.fiscalSummary.balanceDiffXof]));
  lines.push(row(['Statut d’equilibre', report.fiscalSummary.balanced ? 'EQUILIBRE' : 'ECART DETECTE']));
  lines.push(row(['Ventes restaurant / bar / sur place (701)', report.fiscalSummary.revenueSales701Xof]));
  lines.push(row(['Prestations traiteur & B2B (706)', report.fiscalSummary.revenueB2b706Xof]));
  lines.push(row(['Produits accessoires & livraisons (707)', report.fiscalSummary.revenueOther707Xof]));
  lines.push(row(['Total Produits (Classe 7)', report.fiscalSummary.totalRevenueClass7Xof]));
  lines.push(row(['Total Charges (Classe 6)', report.fiscalSummary.totalExpenseClass6Xof]));
  lines.push(row(['Resultat d’exploitation estime (7 - 6)', report.fiscalSummary.operatingResultXof]));
  lines.push(row(['TVA facturee / collectee (4431)', report.fiscalSummary.vatCollected4431Xof]));
  lines.push(row(['TVA recuperable / deductible (4452)', report.fiscalSummary.vatDeductible4452Xof]));
  lines.push(row(['Solde compte TVA due (4441)', report.fiscalSummary.vatDue4441BalanceXof]));
  lines.push(row(['TVA nette estimee a decaisser', report.fiscalSummary.netVatToPayEstimateXof]));
  lines.push(row(['Credit de TVA a reporter', report.fiscalSummary.vatCreditCarryForwardXof]));
  lines.push('');

  lines.push(row(['2. REPARTITION PAR JOURNAL COMPTABLE']));
  lines.push(row(['Journal', 'Nb ecritures', 'Total Debit (XOF)', 'Total Credit (XOF)']));
  if (report.journalBreakdown.length === 0) {
    lines.push(row(['Aucune ecriture comptable sur cette periode']));
  } else {
    for (const j of report.journalBreakdown) {
      lines.push(row([j.journalCode, j.entryCount, j.totalDebitXof, j.totalCreditXof]));
    }
  }
  lines.push('');

  lines.push(row(['3. BALANCE GENERALE SYSCOHADA DU MOIS']));
  lines.push(row(['Code compte', 'Intitule du compte', 'Classe', 'Total Debit (XOF)', 'Total Credit (XOF)', 'Solde Debiteur (XOF)', 'Solde Crediteur (XOF)']));
  if (report.trialBalance.length === 0) {
    lines.push(row(['Aucun mouvement de compte sur cette periode']));
  } else {
    for (const tb of report.trialBalance) {
      lines.push(row([
        tb.accountCode,
        tb.accountLabel,
        tb.accountClass,
        tb.totalDebitXof,
        tb.totalCreditXof,
        tb.debitBalanceXof,
        tb.creditBalanceXof,
      ]));
    }
  }
  lines.push('');

  lines.push(row(['4. GRAND JOURNAL DETAILLE DES ECRITURES']));
  lines.push(row(['Date', 'Journal', 'N° ecriture', 'Reference', 'Compte SYSCOHADA', 'Intitule compte', 'Libelle ligne', 'Debit (XOF)', 'Credit (XOF)', 'Statut', 'Origine']));
  if (report.entries.length === 0) {
    lines.push(row(['Aucune ecriture enregistree sur cette periode']));
  } else {
    for (const entry of report.entries) {
      for (const ln of entry.lines) {
        lines.push(row([
          entry.entryDate,
          entry.journalCode,
          entry.entryNumber,
          entry.reference,
          ln.accountCode,
          ln.accountLabel,
          ln.label || entry.description,
          ln.debitXof,
          ln.creditXof,
          entry.status,
          entry.sourceType,
        ]));
      }
    }
  }
  lines.push('');

  lines.push(row(['5. SYNTHESE FACTURATION ELECTRONIQUE NORMALISEE (FNE)']));
  lines.push(row(['Indicateur', 'Ventes', 'Avoirs', 'Net']));
  lines.push(row(['Nombre de documents', report.fneSummary.saleCount, report.fneSummary.creditNoteCount, report.fneSummary.invoiceCount]));
  lines.push(row(['Total HT (XOF)', report.fneSummary.salesHtXof, report.fneSummary.creditNotesHtXof, report.fneSummary.netHtXof]));
  lines.push(row(['Total TVA (XOF)', report.fneSummary.salesTaxXof, report.fneSummary.creditNotesTaxXof, report.fneSummary.netTaxXof]));
  lines.push(row(['Autres taxes (XOF)', report.fneSummary.salesOtherTaxesXof, report.fneSummary.creditNotesOtherTaxesXof, report.fneSummary.netOtherTaxesXof]));
  lines.push(row(['Total TTC (XOF)', report.fneSummary.salesTtcXof, report.fneSummary.creditNotesTtcXof, report.fneSummary.netTtcXof]));
  lines.push('');

  lines.push(row(['6. DETAIL DES FACTURES FNE DU MOIS']));
  lines.push(row(['Reference FNE', 'Type', 'Type client', 'Client', 'NCC client', 'Paiement', 'HT (XOF)', 'Taux TVA (%)', 'TVA (XOF)', 'Autres taxes (XOF)', 'TTC (XOF)', 'Mode', 'Statut', 'Certifiee le']));
  if (report.fneInvoices.length === 0) {
    lines.push(row(['Aucune facture FNE sur cette periode']));
  } else {
    for (const inv of report.fneInvoices) {
      lines.push(row([
        inv.fneReference,
        inv.invoiceType,
        inv.clientType,
        inv.clientName,
        inv.clientNcc,
        inv.paymentMethod,
        inv.subtotalHtXof,
        inv.taxRatePercent,
        inv.taxXof,
        inv.otherTaxesXof,
        inv.totalTtcXof,
        inv.mode,
        inv.status,
        inv.certifiedAt,
      ]));
    }
  }
  lines.push('');

  lines.push(row(['7. STATUT DE L’ARCHIVE MENSUELLE SCELLEE']));
  if (!report.sealedArchive) {
    lines.push(row(['Archive scellee', 'Aucune archive scellee pour ce mois']));
  } else {
    lines.push(row(['Archive ID', report.sealedArchive.id]));
    lines.push(row(['Empreinte archive (SHA-256)', report.sealedArchive.archiveHash]));
    lines.push(row(['Empreinte precedente', report.sealedArchive.prevArchiveHash]));
    lines.push(row(['Mode de scellement', report.sealedArchive.triggerMode]));
    lines.push(row(['Scellee le', report.sealedArchive.createdAt]));
  }

  return `\uFEFF${lines.join('\r\n')}\r\n`;
}
