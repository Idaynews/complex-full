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

interface DefaultWalletSpec {
  code: string;
  label: string;
  accountType: TreasuryAccountType;
  syscohadaCode: string;
  isDefault: number;
}

const DEFAULT_WALLETS: DefaultWalletSpec[] = [
  {
    code: 'CASH_MAIN',
    label: 'Caisse principale espèces',
    accountType: 'CASH',
    syscohadaCode: '571',
    isDefault: 1,
  },
  {
    code: 'SAFE',
    label: 'Coffre & réserve espèces',
    accountType: 'SAFE',
    syscohadaCode: '5711',
    isDefault: 0,
  },
  {
    code: 'BANK_MAIN',
    label: 'Compte bancaire / TPE',
    accountType: 'BANK',
    syscohadaCode: '521',
    isDefault: 0,
  },
  {
    code: 'MOBILE_MONEY',
    label: 'Mobile Money (Wave / Orange / MTN)',
    accountType: 'MOBILE_MONEY',
    syscohadaCode: '531',
    isDefault: 0,
  },
];

export function resolveDefaultWalletCodeForMethod(method: string): string {
  const m = String(method || '').toUpperCase();
  if (m === 'CASH') return 'CASH_MAIN';
  if (m === 'SAFE') return 'SAFE';
  if (m === 'CARD' || m === 'BANK' || m === 'TRANSFER' || m === 'CHECK') return 'BANK_MAIN';
  if (m === 'WAVE' || m === 'ORANGE_MONEY' || m === 'MTN_MOMO' || m === 'MOBILE_MONEY') {
    return 'MOBILE_MONEY';
  }
  return 'CASH_MAIN';
}

function mapTreasuryAccountRow(row: Record<string, unknown>): TreasuryAccount {
  return {
    id: String(row.id),
    restaurantId: String(row.restaurant_id),
    code: String(row.code),
    label: String(row.label),
    accountType: String(row.account_type || 'CASH') as TreasuryAccountType,
    syscohadaCode: String(row.syscohada_code || '571'),
    balanceXof: Number(row.balance_xof || 0),
    isDefault: Boolean(Number(row.is_default || 0)),
    active: Boolean(Number(row.active ?? 1)),
    createdAt: String(row.created_at),
    updatedAt: String(row.updated_at),
  };
}

export function mapTreasuryMovementRow(row: Record<string, unknown>): TreasuryMovement {
  return {
    id: String(row.id),
    restaurantId: String(row.restaurant_id),
    treasuryAccountId: String(row.treasury_account_id),
    accountCode: row.account_code ? String(row.account_code) : undefined,
    accountLabel: row.account_label ? String(row.account_label) : undefined,
    direction: row.direction === 'OUT' ? 'OUT' : 'IN',
    amountXof: Number(row.amount_xof || 0),
    category: String(row.category || 'MANUAL'),
    label: String(row.label || ''),
    reference: String(row.reference || ''),
    sourceType: String(row.source_type || 'MANUAL'),
    sourceId: row.source_id ? String(row.source_id) : null,
    transferPairId: row.transfer_pair_id ? String(row.transfer_pair_id) : null,
    createdByUserId: row.created_by_user_id ? String(row.created_by_user_id) : null,
    movementDate: String(row.movement_date),
    createdAt: String(row.created_at),
  };
}

export async function ensureDefaultTreasuryAccountsTx(
  rid: string,
  conn: Knex | Knex.Transaction,
): Promise<TreasuryAccount[]> {
  assertTenantId(rid);
  const existing = (await conn('treasury_accounts')
    .select('*')
    .where('restaurant_id', rid)
    .orderBy('is_default', 'desc')
    .orderBy('created_at', 'asc')) as Array<Record<string, unknown>>;

  const now = new Date().toISOString();
  const existingCodes = new Set(existing.map((r) => String(r.code)));
  const wasEmpty = existing.length === 0;
  const missingWallets = DEFAULT_WALLETS
    .filter((wallet) => !existingCodes.has(wallet.code))
    .map((wallet) => ({
      id: generateId('tra'),
      restaurant_id: rid,
      code: wallet.code,
      label: wallet.label,
      account_type: wallet.accountType,
      syscohada_code: wallet.syscohadaCode,
      balance_xof: 0,
      is_default: wallet.isDefault,
      active: 1,
      created_at: now,
      updated_at: now,
    }));

  if (missingWallets.length > 0) {
    await conn('treasury_accounts')
      .insert(missingWallets)
      .onConflict(['restaurant_id', 'code'])
      .ignore();
  }

  const accounts = (await conn('treasury_accounts')
    .select('*')
    .where('restaurant_id', rid)
    .orderBy('is_default', 'desc')
    .orderBy('created_at', 'asc')) as Array<Record<string, unknown>>;

  // Backfill historical payments, refunds, and paid non-PO expenses once when wallets are first created
  if (wasEmpty && accounts.length > 0) {
    const byCode = new Map(accounts.map((a) => [String(a.code), String(a.id)]));
    const fallbackId = byCode.get('CASH_MAIN') || String(accounts[0].id);

    const histPayments = (await conn('payments as p')
      .leftJoin('orders as o', 'o.id', 'p.order_id')
      .select('p.id', 'p.amount_xof', 'p.method', 'p.reference', 'p.created_at', 'o.order_number')
      .where('p.restaurant_id', rid)
      .whereIn('p.status', ['PAID', 'PARTIALLY_REFUNDED', 'REFUNDED'])
      .orderBy('p.created_at', 'asc')) as Array<Record<string, unknown>>;

    for (const p of histPayments) {
      const amount = Math.max(0, Math.round(Number(p.amount_xof || 0)));
      if (amount <= 0) continue;
      const walletId = byCode.get(resolveDefaultWalletCodeForMethod(String(p.method || 'CASH'))) || fallbackId;
      await applyTreasuryMovementUnsafeTx(
        {
          rid,
          treasuryAccountId: walletId,
          direction: 'IN',
          amountXof: amount,
          category: 'POS_SALE',
          label: `Encaissement ${String(p.order_number || p.id)} (${String(p.method)})`,
          reference: String(p.reference || ''),
          sourceType: 'PAYMENT',
          sourceId: String(p.id),
          createdByUserId: null,
          movementDate: String(p.created_at || now).slice(0, 10),
          createdAt: String(p.created_at || now),
        },
        conn,
      );
    }

    const histRefunds = (await conn('payment_refunds as pr')
      .leftJoin('payments as p', 'p.id', 'pr.payment_id')
      .leftJoin('orders as o', 'o.id', 'pr.order_id')
      .select('pr.id', 'pr.amount_xof', 'pr.reason', 'pr.created_at', 'p.method', 'o.order_number')
      .where('pr.restaurant_id', rid)
      .orderBy('pr.created_at', 'asc')) as Array<Record<string, unknown>>;

    for (const rf of histRefunds) {
      const amount = Math.max(0, Math.round(Number(rf.amount_xof || 0)));
      if (amount <= 0) continue;
      const walletId = byCode.get(resolveDefaultWalletCodeForMethod(String(rf.method || 'CASH'))) || fallbackId;
      await applyTreasuryMovementUnsafeTx(
        {
          rid,
          treasuryAccountId: walletId,
          direction: 'OUT',
          amountXof: amount,
          category: 'REFUND',
          label: `Remboursement ${String(rf.order_number || rf.id)}${rf.reason ? ` · ${String(rf.reason)}` : ''}`,
          reference: String(rf.order_number || ''),
          sourceType: 'REFUND',
          sourceId: String(rf.id),
          createdByUserId: null,
          movementDate: String(rf.created_at || now).slice(0, 10),
          createdAt: String(rf.created_at || now),
        },
        conn,
      );
    }

    const histExpenses = (await conn('expenses')
      .select('id', 'category', 'description', 'amount_xof', 'expense_date', 'created_at', 'purchase_order_id', 'status', 'payment_method', 'treasury_account_id')
      .where('restaurant_id', rid)
      .whereNull('purchase_order_id')
      .orderBy('expense_date', 'asc')) as Array<Record<string, unknown>>;

    for (const ex of histExpenses) {
      if (String(ex.status || 'PAID').toUpperCase() !== 'PAID') continue;
      const amount = Math.max(0, Math.round(Number(ex.amount_xof || 0)));
      if (amount <= 0) continue;
      const walletId =
        (ex.treasury_account_id ? String(ex.treasury_account_id) : null) ||
        byCode.get(resolveDefaultWalletCodeForMethod(String(ex.payment_method || 'CASH'))) ||
        fallbackId;
      await applyTreasuryMovementUnsafeTx(
        {
          rid,
          treasuryAccountId: walletId,
          direction: 'OUT',
          amountXof: amount,
          category: 'EXPENSE',
          label: `Charge : ${String(ex.description || ex.category)}`,
          reference: String(ex.category || ''),
          sourceType: 'EXPENSE',
          sourceId: String(ex.id),
          createdByUserId: null,
          movementDate: String(ex.expense_date || ex.created_at || now).slice(0, 10),
          createdAt: String(ex.created_at || now),
        },
        conn,
      );
    }

    const freshAccounts = (await conn('treasury_accounts')
      .select('*')
      .where('restaurant_id', rid)
      .orderBy('is_default', 'desc')
      .orderBy('created_at', 'asc')) as Array<Record<string, unknown>>;
    return freshAccounts.map(mapTreasuryAccountRow);
  }

  return accounts.map(mapTreasuryAccountRow);
}

export async function applyTreasuryMovementUnsafeTx(
  params: {
    rid: string;
    treasuryAccountId: string;
    direction: 'IN' | 'OUT';
    amountXof: number;
    category: string;
    label: string;
    reference?: string;
    sourceType: string;
    sourceId: string | null;
    transferPairId?: string | null;
    createdByUserId: string | null;
    movementDate?: string;
    createdAt?: string;
  },
  conn: Knex | Knex.Transaction,
): Promise<TreasuryMovement | null> {
  const amount = Math.max(0, Math.round(Number(params.amountXof || 0)));
  if (amount <= 0) return null;

  if (params.sourceId && params.sourceType !== 'MANUAL') {
    const dup = await conn('treasury_movements')
      .select('id')
      .where({
        restaurant_id: params.rid,
        source_type: params.sourceType,
        source_id: params.sourceId,
        direction: params.direction,
      })
      .first();
    if (dup) return null;
  }

  const now = params.createdAt || new Date().toISOString();
  const movementDate = (params.movementDate || now).slice(0, 10);
  const delta = params.direction === 'IN' ? amount : -amount;
  const mvId = generateId('trm');

  try {
    await conn('treasury_movements').insert({
      id: mvId,
      restaurant_id: params.rid,
      treasury_account_id: params.treasuryAccountId,
      direction: params.direction,
      amount_xof: amount,
      category: params.category.slice(0, 40),
      label: params.label.slice(0, 220),
      reference: (params.reference || '').slice(0, 80),
      source_type: params.sourceType,
      source_id: params.sourceId,
      transfer_pair_id: params.transferPairId ?? null,
      created_by_user_id: params.createdByUserId,
      movement_date: movementDate,
      created_at: now,
    });
  } catch (err) {
    const code =
      typeof err === 'object' && err !== null && 'code' in err
        ? String((err as { code?: unknown }).code || '')
        : '';
    if (code === '23505' || code === 'SQLITE_CONSTRAINT' || code === 'SQLITE_CONSTRAINT_UNIQUE') {
      return null;
    }
    throw err;
  }

  await conn('treasury_accounts')
    .where({ id: params.treasuryAccountId, restaurant_id: params.rid })
    .update({
      balance_xof: conn.raw('balance_xof + ?', [delta]),
      updated_at: new Date().toISOString(),
    });

  return {
    id: mvId,
    restaurantId: params.rid,
    treasuryAccountId: params.treasuryAccountId,
    direction: params.direction,
    amountXof: amount,
    category: params.category,
    label: params.label,
    reference: params.reference || '',
    sourceType: params.sourceType,
    sourceId: params.sourceId,
    transferPairId: params.transferPairId ?? null,
    createdByUserId: params.createdByUserId,
    movementDate,
    createdAt: now,
  };
}

export async function recordTreasuryMovementTx(
  params: {
    rid: string;
    treasuryAccountId?: string | null;
    paymentMethod?: string;
    direction: 'IN' | 'OUT';
    amountXof: number;
    category: string;
    label: string;
    reference?: string;
    sourceType: string;
    sourceId: string | null;
    transferPairId?: string | null;
    createdByUserId: string | null;
    movementDate?: string;
  },
  trx: Knex | Knex.Transaction,
): Promise<{ accountId: string; movement: TreasuryMovement | null }> {
  const accounts = await ensureDefaultTreasuryAccountsTx(params.rid, trx);
  let target = params.treasuryAccountId
    ? accounts.find((a) => a.id === params.treasuryAccountId)
    : undefined;
  if (target && !target.active) {
    throw new AppError(409, `Le portefeuille « ${target.label} » est archivé.`);
  }
  if (!target) {
    const code = resolveDefaultWalletCodeForMethod(params.paymentMethod || 'CASH');
    target =
      accounts.find((a) => a.code === code && a.active) ||
      accounts.find((a) => a.isDefault && a.active) ||
      accounts.find((a) => a.active) ||
      accounts[0];
  }
  if (!target) {
    throw new AppError(500, 'Aucun compte de trésorerie disponible.');
  }
  const movement = await applyTreasuryMovementUnsafeTx(
    {
      rid: params.rid,
      treasuryAccountId: target.id,
      direction: params.direction,
      amountXof: params.amountXof,
      category: params.category,
      label: params.label,
      reference: params.reference,
      sourceType: params.sourceType,
      sourceId: params.sourceId,
      transferPairId: params.transferPairId ?? null,
      createdByUserId: params.createdByUserId,
      movementDate: params.movementDate,
    },
    trx,
  );
  return { accountId: target.id, movement };
}

// ── 1. TREASURY WORKSPACE ────────────────────────────────────────────────────

export async function listTreasury(
  rid: string,
  query?: {
    accountId?: unknown;
    startDate?: unknown;
    endDate?: unknown;
    direction?: unknown;
    limit?: unknown;
    offset?: unknown;
  },
) {
  assertTenantId(rid);
  const startDate = parseDateFilter(query?.startDate);
  const endDate = parseDateFilter(query?.endDate);
  const accountId =
    typeof query?.accountId === 'string' && query.accountId.trim()
      ? query.accountId.trim()
      : undefined;
  const direction =
    query?.direction === 'IN' || query?.direction === 'OUT'
      ? query.direction
      : undefined;
  const limitRaw = Number(query?.limit);
  const offsetRaw = Number(query?.offset);
  const limit = Number.isFinite(limitRaw)
    ? Math.max(1, Math.min(500, Math.round(limitRaw)))
    : 100;
  const offset = Number.isFinite(offsetRaw) ? Math.max(0, Math.round(offsetRaw)) : 0;

  return withTransaction(async (trx) => {
    const accounts = await ensureDefaultTreasuryAccountsTx(rid, trx);

    const applyFilters = (qb: Knex.QueryBuilder) => {
      qb.where('m.restaurant_id', rid);
      if (accountId) qb.andWhere('m.treasury_account_id', accountId);
      if (direction) qb.andWhere('m.direction', direction);
      if (startDate) qb.andWhere('m.movement_date', '>=', startDate);
      if (endDate) qb.andWhere('m.movement_date', '<=', endDate);
      return qb;
    };

    const [rows, aggRow] = await Promise.all([
      applyFilters(
        trx('treasury_movements as m')
          .leftJoin('treasury_accounts as a', 'a.id', 'm.treasury_account_id')
          .select('m.*', 'a.code as account_code', 'a.label as account_label'),
      )
        .orderBy('m.movement_date', 'desc')
        .orderBy('m.created_at', 'desc')
        .limit(limit)
        .offset(offset) as Promise<Array<Record<string, unknown>>>,
      applyFilters(trx('treasury_movements as m'))
        .select(
          trx.raw('COUNT(*) as total_count'),
          trx.raw("COALESCE(SUM(CASE WHEN m.direction = 'IN' THEN m.amount_xof ELSE 0 END), 0) as total_inflow"),
          trx.raw("COALESCE(SUM(CASE WHEN m.direction = 'OUT' THEN m.amount_xof ELSE 0 END), 0) as total_outflow"),
        )
        .first() as unknown as Promise<
        | {
            total_count: number | string;
            total_inflow: number | string;
            total_outflow: number | string;
          }
        | undefined
      >,
    ]);

    const movements = rows.map(mapTreasuryMovementRow);
    const totalCount = Number(aggRow?.total_count || 0);
    const totalBalanceXof = accounts.reduce((s, a) => s + a.balanceXof, 0);
    const totalInflowXof = Number(aggRow?.total_inflow || 0);
    const totalOutflowXof = Number(aggRow?.total_outflow || 0);

    return {
      accounts,
      movements,
      pagination: {
        limit,
        offset,
        totalCount,
        hasMore: offset + movements.length < totalCount,
      },
      summary: {
        totalBalanceXof,
        totalInflowXof,
        totalOutflowXof,
        netFlowXof: totalInflowXof - totalOutflowXof,
      },
    };
  });
}

export async function createTreasuryAccount(auth: AuthContext, body: Record<string, unknown>) {
  const rid = auth.restaurantId!;
  assertTenantId(rid);
  const label = typeof body.label === 'string' ? body.label.trim() : '';
  if (label.length < 2) throw new AppError(400, 'Libellé du compte requis.');
  const accountType = (
    ['CASH', 'SAFE', 'BANK', 'MOBILE_MONEY'].includes(String(body.accountType))
      ? String(body.accountType)
      : 'BANK'
  ) as TreasuryAccountType;
  const defaultSyscohada =
    accountType === 'CASH' ? '571' : accountType === 'SAFE' ? '5711' : accountType === 'MOBILE_MONEY' ? '531' : '521';
  const syscohadaCode =
    typeof body.syscohadaCode === 'string' && /^\d{3,8}$/.test(body.syscohadaCode.trim())
      ? body.syscohadaCode.trim()
      : defaultSyscohada;
  const initialBalance = Math.max(0, Math.round(Number(body.initialBalanceXof || 0)));

  return withTransaction(async (trx) => {
    await ensureDefaultTreasuryAccountsTx(rid, trx);
    const code = `WAL_${Date.now().toString(36).toUpperCase()}_${crypto.randomInt(10, 100)}`;
    const id = generateId('tra');
    const now = new Date().toISOString();
    await trx('treasury_accounts').insert({
      id,
      restaurant_id: rid,
      code,
      label: label.slice(0, 120),
      account_type: accountType,
      syscohada_code: syscohadaCode,
      balance_xof: 0,
      is_default: 0,
      active: 1,
      created_at: now,
      updated_at: now,
    });
    if (initialBalance > 0) {
      await applyTreasuryMovementUnsafeTx(
        {
          rid,
          treasuryAccountId: id,
          direction: 'IN',
          amountXof: initialBalance,
          category: 'OPENING',
          label: `Solde d'ouverture · ${label}`,
          reference: code,
          sourceType: 'MANUAL',
          sourceId: null,
          createdByUserId: auth.userId,
        },
        trx,
      );
    }
    await recordAudit(trx, {
      actorUserId: auth.userId,
      actorEmail: auth.email,
      actorRole: auth.role,
      restaurantId: rid,
      action: 'TREASURY_ACCOUNT_CREATED',
      targetType: 'TREASURY_ACCOUNT',
      targetId: id,
      details: `${label} (${accountType}, SYSCOHADA ${syscohadaCode})`,
    });
    const row = (await trx('treasury_accounts').select('*').where({ id, restaurant_id: rid }).first()) as Record<
      string,
      unknown
    >;
    return mapTreasuryAccountRow(row);
  });
}

export async function updateTreasuryAccount(
  auth: AuthContext,
  accountId: string,
  body: Record<string, unknown>,
) {
  const rid = auth.restaurantId!;
  assertTenantId(rid);
  return withTransaction(async (trx) => {
    const existing = (await trx('treasury_accounts')
      .select('*')
      .where({ id: accountId, restaurant_id: rid })
      .first()) as Record<string, unknown> | undefined;
    if (!existing) {
      throw new AppError(404, 'Compte de trésorerie introuvable.');
    }

    const patch: Record<string, unknown> = { updated_at: new Date().toISOString() };
    if (typeof body.label === 'string') {
      const cleanLabel = body.label.trim();
      if (cleanLabel.length < 2) {
        throw new AppError(400, 'Libellé du compte requis (min. 2 caractères).');
      }
      patch.label = cleanLabel.slice(0, 120);
    }
    if (typeof body.active === 'boolean') {
      if (!body.active && Boolean(Number(existing.is_default || 0))) {
        throw new AppError(
          409,
          'Le portefeuille principal par défaut ne peut pas être archivé.',
        );
      }
      patch.active = body.active ? 1 : 0;
    }

    await trx('treasury_accounts')
      .where({ id: accountId, restaurant_id: rid })
      .update(patch);

    await recordAudit(trx, {
      actorUserId: auth.userId,
      actorEmail: auth.email,
      actorRole: auth.role,
      restaurantId: rid,
      action: 'TREASURY_ACCOUNT_UPDATED',
      targetType: 'TREASURY_ACCOUNT',
      targetId: accountId,
      details: JSON.stringify(patch),
    });

    const row = (await trx('treasury_accounts')
      .select('*')
      .where({ id: accountId, restaurant_id: rid })
      .first()) as Record<string, unknown>;
    return mapTreasuryAccountRow(row);
  });
}

export async function recordManualTreasuryMovement(auth: AuthContext, body: Record<string, unknown>) {
  const rid = auth.restaurantId!;
  assertTenantId(rid);
  const treasuryAccountId = typeof body.treasuryAccountId === 'string' ? body.treasuryAccountId.trim() : '';
  const direction = body.direction === 'OUT' ? 'OUT' : body.direction === 'IN' ? 'IN' : null;
  const amountXof = Math.round(Number(body.amountXof || 0));
  const label = typeof body.label === 'string' ? body.label.trim() : '';
  const category = typeof body.category === 'string' && body.category.trim() ? body.category.trim() : 'MANUAL';
  const reference = typeof body.reference === 'string' ? body.reference.trim() : '';
  const movementDate =
    typeof body.movementDate === 'string' && /^\d{4}-\d{2}-\d{2}$/.test(body.movementDate.trim())
      ? body.movementDate.trim()
      : new Date().toISOString().slice(0, 10);

  if (!direction) throw new AppError(400, 'Sens du mouvement invalide (IN ou OUT).');
  if (!Number.isFinite(amountXof) || amountXof <= 0) throw new AppError(400, 'Montant positif requis.');
  if (label.length < 2) throw new AppError(400, 'Libellé requis.');

  return withTransaction(async (trx) => {
    const accounts = await ensureDefaultTreasuryAccountsTx(rid, trx);
    const account = accounts.find((a) => a.id === treasuryAccountId);
    if (!account) throw new AppError(404, 'Compte de trésorerie introuvable.');
    if (!account.active) {
      throw new AppError(409, `Le portefeuille « ${account.label} » est archivé.`);
    }

    const movement = await applyTreasuryMovementUnsafeTx(
      {
        rid,
        treasuryAccountId: account.id,
        direction,
        amountXof,
        category,
        label,
        reference,
        sourceType: 'MANUAL',
        sourceId: null,
        createdByUserId: auth.userId,
        movementDate,
      },
      trx,
    );

    await recordAudit(trx, {
      actorUserId: auth.userId,
      actorEmail: auth.email,
      actorRole: auth.role,
      restaurantId: rid,
      action: 'TREASURY_MOVEMENT_RECORDED',
      targetType: 'TREASURY_MOVEMENT',
      targetId: movement?.id || account.id,
      details: `${direction} ${amountXof} FCFA sur ${account.label} · ${label}`,
    });

    return movement;
  });
}

export async function transferTreasuryBetweenAccounts(auth: AuthContext, body: Record<string, unknown>) {
  const rid = auth.restaurantId!;
  assertTenantId(rid);
  const fromAccountId = typeof body.fromAccountId === 'string' ? body.fromAccountId.trim() : '';
  const toAccountId = typeof body.toAccountId === 'string' ? body.toAccountId.trim() : '';
  const amountXof = Math.round(Number(body.amountXof || 0));
  const reference = typeof body.reference === 'string' ? body.reference.trim() : '';
  const notes = typeof body.notes === 'string' ? body.notes.trim() : '';
  const movementDate =
    typeof body.movementDate === 'string' && /^\d{4}-\d{2}-\d{2}$/.test(body.movementDate.trim())
      ? body.movementDate.trim()
      : new Date().toISOString().slice(0, 10);

  if (!fromAccountId || !toAccountId || fromAccountId === toAccountId) {
    throw new AppError(400, 'Sélectionnez deux comptes distincts pour le transfert.');
  }
  if (!Number.isFinite(amountXof) || amountXof <= 0) {
    throw new AppError(400, 'Montant de transfert positif requis.');
  }

  return withTransaction(async (trx) => {
    const accounts = await ensureDefaultTreasuryAccountsTx(rid, trx);
    const fromAcc = accounts.find((a) => a.id === fromAccountId);
    const toAcc = accounts.find((a) => a.id === toAccountId);
    if (!fromAcc || !toAcc) throw new AppError(404, 'Compte source ou destination introuvable.');
    if (!fromAcc.active) {
      throw new AppError(409, `Le portefeuille source « ${fromAcc.label} » est archivé.`);
    }
    if (!toAcc.active) {
      throw new AppError(409, `Le portefeuille destination « ${toAcc.label} » est archivé.`);
    }

    const transferPairId = generateId('trp');
    const desc = notes ? `Virement ${fromAcc.label} -> ${toAcc.label} · ${notes}` : `Virement ${fromAcc.label} -> ${toAcc.label}`;

    await applyTreasuryMovementUnsafeTx(
      {
        rid,
        treasuryAccountId: fromAcc.id,
        direction: 'OUT',
        amountXof,
        category: 'TRANSFER',
        label: desc,
        reference,
        sourceType: 'TRANSFER',
        sourceId: `${transferPairId}:OUT`,
        transferPairId,
        createdByUserId: auth.userId,
        movementDate,
      },
      trx,
    );

    await applyTreasuryMovementUnsafeTx(
      {
        rid,
        treasuryAccountId: toAcc.id,
        direction: 'IN',
        amountXof,
        category: 'TRANSFER',
        label: desc,
        reference,
        sourceType: 'TRANSFER',
        sourceId: `${transferPairId}:IN`,
        transferPairId,
        createdByUserId: auth.userId,
        movementDate,
      },
      trx,
    );

    await autoPostOperationalSourceInTx(
      { rid, actorUserId: auth.userId, sourceType: 'TREASURY_TRANSFER', sourceId: transferPairId },
      trx,
    );

    await recordAudit(trx, {
      actorUserId: auth.userId,
      actorEmail: auth.email,
      actorRole: auth.role,
      restaurantId: rid,
      action: 'TREASURY_TRANSFER',
      targetType: 'TREASURY_ACCOUNT',
      targetId: transferPairId,
      details: `${amountXof} FCFA : ${fromAcc.label} -> ${toAcc.label}`,
    });

    return { transferPairId, fromAccountId, toAccountId, amountXof };
  });
}

// ── 2. SUPPLIERS & PAYABLES ─────────────────────────────────────────────────
