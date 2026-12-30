import crypto from 'node:crypto';
import type { Knex } from 'knex';
import { generateId, withTransaction } from '../../../db.ts';
import { type AuthContext, recordAudit } from '../../../auth.ts';
import { broadcastOrderTrackerEvent, broadcastRestaurantEvent } from '../../../ws.ts';
import { restaurantRepository } from '../../../repositories/restaurantRepository.ts';
import { operationsRepository } from '../../../repositories/operationsRepository.ts';
import { AppError } from '../../errors.ts';
import {
  applyOrderPromoAndLoyaltyDiscounts,
  awardLoyaltyPointsOnPaidOrder,
  insertDeferredLoyaltyTransaction,
  loadActivePromotions,
  resolveItemOptionsSelection,
  resolveItemPortionSelection,
  reverseOrderPromoAndLoyaltyDiscounts,
} from '../../pricingEngine.ts';
import { roundStockQty } from '../../../../shared/stockUnits.ts';
import {
  aggregatePrepStatus,
  isNextPrepStep,
  resolveAllowedPrepStations,
  selectEligiblePrepLines,
  type PrepStation,
  type PrepStatus,
} from '../../prepWorkflow.ts';
import { parseDateFilter } from '../shared.ts';
import { dispatchCriticalStockAlert } from '../stocksService.ts';
import { notifyTableAssignedWaiter } from '../tablesService.ts';
import {
  autoPostOperationalSourceInTx,
  reverseAccountingEntriesBySourceTx,
} from '../accountingService.ts';
import { recordTreasuryMovementTx } from '../managementService.ts';


export async function getPayments(
  rid: string,
  query?: {
    page?: unknown;
    limit?: unknown;
    status?: unknown;
    method?: unknown;
    search?: unknown;
    startDate?: unknown;
    endDate?: unknown;
    sortBy?: unknown;
    sortDir?: unknown;
  },
) {
  const startDate = parseDateFilter(query?.startDate);
  const endDate = parseDateFilter(query?.endDate);
  return restaurantRepository.findPaymentsPaginated(rid, {
    page: query?.page !== undefined ? Number(query.page) : undefined,
    limit: query?.limit !== undefined ? Number(query.limit) : undefined,
    status: typeof query?.status === 'string' ? query.status : undefined,
    method: typeof query?.method === 'string' ? query.method : undefined,
    search: typeof query?.search === 'string' ? query.search : undefined,
    startDate,
    endDate,
    sortBy: typeof query?.sortBy === 'string' ? query.sortBy : undefined,
    sortDir: query?.sortDir === 'asc' ? 'asc' : 'desc',
  });
}

export async function payOrder(
  auth: AuthContext,
  orderId: string,
  body: Record<string, unknown>,
  offlineMeta?: { origin: 'pos-queue'; createdAt?: string; localRef?: string },
) {
  const rid = auth.restaurantId!;
  const { amountXof, method, payments: rawParts, idempotencyKey } = body || {};
  const validMethods = ['CASH', 'ORANGE_MONEY', 'MTN_MOMO', 'WAVE', 'CARD'];

  const parts: Array<{ amountXof: number; method: string; label?: string }> = [];
  if (Array.isArray(rawParts) && rawParts.length > 0) {
    for (const p of rawParts) {
      const obj = (p || {}) as { amountXof?: unknown; method?: unknown; label?: unknown };
      const m = String(obj.method || '');
      const amt = Math.round(Number(obj.amountXof || 0));
      if (!validMethods.includes(m)) {
        throw new AppError(400, 'Moyen de paiement invalide dans le partage.');
      }
      if (!Number.isFinite(amt) || amt <= 0) {
        throw new AppError(400, 'Montant de part invalide.');
      }
      parts.push({
        amountXof: amt,
        method: m,
        label: typeof obj.label === 'string' ? obj.label.trim() : undefined,
      });
    }
  } else {
    if (!validMethods.includes(String(method))) {
      throw new AppError(400, 'Moyen de paiement invalide.');
    }
    const payAmount = Math.round(Number(amountXof || 0));
    if (!Number.isFinite(payAmount) || payAmount <= 0) {
      throw new AppError(400, 'Montant invalide.');
    }
    parts.push({ amountXof: payAmount, method: String(method) });
  }

  const totalPayAmount = parts.reduce((s, p) => s + p.amountXof, 0);

  const validateAndMapIdempotentGroup = async (
    rows: Array<{
      id: string;
      reference: string;
      amount_xof: number;
      method: string;
      status: string;
      order_id: string;
      mode: string;
      idempotency_key: string;
    }>,
    trx?: Knex | Knex.Transaction,
  ) => {
    if (rows.length === 0) return null;
    if (rows.some((r) => String(r.order_id) !== orderId)) {
      throw new AppError(
        409,
        'Cette clé d’idempotence a déjà été utilisée pour une autre commande.',
      );
    }
    const sorted = [...rows].sort((a, b) => {
      const idxA = a.idempotency_key.includes('#')
        ? Number(a.idempotency_key.split('#').pop())
        : 0;
      const idxB = b.idempotency_key.includes('#')
        ? Number(b.idempotency_key.split('#').pop())
        : 0;
      return idxA - idxB;
    });
    const matchesShape =
      sorted.length === parts.length &&
      sorted.every(
        (row, idx) =>
          String(row.method) === parts[idx].method &&
          Number(row.amount_xof) === parts[idx].amountXof,
      );
    if (!matchesShape) {
      throw new AppError(
        409,
        'Cette clé d’idempotence a déjà été utilisée avec un montant ou un moyen de paiement différent.',
      );
    }
    const existingOrder = await restaurantRepository.findOrderForUpdate(orderId, rid, trx);
    const fullyPaidOrder = Boolean(existingOrder?.status === 'PAID');
    const mapped = sorted.map((row) => ({
      id: String(row.id),
      orderId: String(row.order_id),
      amountXof: Number(row.amount_xof),
      method: String(row.method),
      mode: String(row.mode || 'TEST'),
      reference: String(row.reference),
      status: String(row.status),
      fullyPaid: fullyPaidOrder,
    }));
    return {
      payment: mapped[0],
      payments: mapped,
      pointsEarned: 0,
      fullyPaid: fullyPaidOrder,
      deduplicated: true as const,
    };
  };

  if (idempotencyKey) {
    const existingGroup = await restaurantRepository.findPaymentsByIdempotencyKeyGroup(
      rid,
      String(idempotencyKey),
    );
    const replay = await validateAndMapIdempotentGroup(existingGroup);
    if (replay) {
      return replay;
    }
  }

  const resto = await restaurantRepository.findRestaurantTaxAndMode(rid);

  const txResult = await withTransaction(async (trx) => {
    const order = await restaurantRepository.findOrderForUpdate(orderId, rid, trx);
    if (!order) {
      throw new AppError(404, 'Commande introuvable.');
    }
    if (idempotencyKey) {
      const existingGroupInTx =
        await restaurantRepository.findPaymentsByIdempotencyKeyGroup(
          rid,
          String(idempotencyKey),
          trx,
        );
      const replayInTx = await validateAndMapIdempotentGroup(existingGroupInTx, trx);
      if (replayInTx) {
        return {
          deduplicatedResult: replayInTx,
          orderStatus: order.status,
          createdPayments: [],
          fullyPaid: replayInTx.fullyPaid,
          pointsEarned: 0,
        };
      }
    }
    if (order.status === 'CANCELLED') {
      throw new AppError(400, 'Impossible d’encaisser une commande annulée.');
    }
    if (await restaurantRepository.hasPendingOrderPayments(orderId, rid, trx)) {
      throw new AppError(
        409,
        'Un paiement en ligne est en attente de confirmation. Attendez son résultat avant un encaissement au POS.',
      );
    }

    const remaining = Number(order.total_xof) - Number(order.paid_xof);
    if (remaining <= 0) {
      throw new AppError(409, 'Cette commande est déjà intégralement payée.');
    }
    if (totalPayAmount > remaining) {
      throw new AppError(400, 'Le montant dépasse le solde restant dû.');
    }

    const now = new Date().toISOString();
    const mode = resto?.payment_mode === 'LIVE' ? 'LIVE' : 'TEST';
    let runningPaid = Number(order.paid_xof);
    const settled: Array<{
      id: string;
      orderId: string;
      amountXof: number;
      method: string;
      mode: string;
      reference: string;
      fullyPaid: boolean;
    }> = [];

    for (let idx = 0; idx < parts.length; idx++) {
      const part = parts[idx];
      runningPaid += part.amountXof;
      const fullyPaidPart = runningPaid >= Number(order.total_xof);
      const paymentId = generateId('pay');
      const reference = `${mode}-${part.method.slice(0, 4)}-${crypto.randomInt(100000, 1000000)}`;
      const partIdemKey = idempotencyKey
        ? parts.length === 1
          ? String(idempotencyKey)
          : `${String(idempotencyKey)}#${idx}`
        : null;

      await restaurantRepository.insertPaymentAndSettleOrder(
        {
          paymentId,
          rid,
          orderId,
          amountXof: part.amountXof,
          method: part.method,
          mode,
          reference,
          idempotencyKey: partIdemKey,
          userId: auth.userId,
          newPaid: runningPaid,
          fullyPaid: fullyPaidPart,
          tableId: order.table_id,
          now,
        },
        trx,
      );

      settled.push({
        id: paymentId,
        orderId,
        amountXof: part.amountXof,
        method: part.method,
        mode,
        reference,
        fullyPaid: fullyPaidPart,
      });

      await recordTreasuryMovementTx(
        {
          rid,
          paymentMethod: part.method,
          direction: 'IN',
          amountXof: part.amountXof,
          category: 'POS_SALE',
          label: `Encaissement ${order.order_number} (${part.method})`,
          reference,
          sourceType: 'PAYMENT',
          sourceId: paymentId,
          createdByUserId: auth.userId,
          movementDate: now,
        },
        trx,
      );
    }

    await autoPostOperationalSourceInTx(
      {
        rid,
        actorUserId: auth.userId,
        sourceType: 'ORDER',
        sourceId: orderId,
      },
      trx,
    );
    for (const sp of settled) {
      await autoPostOperationalSourceInTx(
        {
          rid,
          actorUserId: auth.userId,
          sourceType: 'PAYMENT',
          sourceId: sp.id,
        },
        trx,
      );
    }

    const isFullyPaid = runningPaid >= Number(order.total_xof);
    let earned = 0;
    if (isFullyPaid) {
      earned = await awardLoyaltyPointsOnPaidOrder(trx, rid, orderId);
    }

    await recordAudit(trx, {
      actorUserId: auth.userId,
      actorEmail: auth.email,
      actorRole: auth.role,
      restaurantId: rid,
      action: parts.length > 1 ? 'MIXED_PAYMENT_RECORDED' : 'PAYMENT_RECORDED',
      targetType: 'ORDER',
      targetId: orderId,
      details:
        `${totalPayAmount} FCFA (${parts.map((p) => `${p.method}:${p.amountXof}`).join(' + ')})` +
        (offlineMeta?.origin === 'pos-queue'
          ? ` [Sync hors-ligne: ref=${offlineMeta.localRef || 'N/A'}, date=${offlineMeta.createdAt || now}]`
          : ''),
    });

    return {
      deduplicatedResult: null,
      orderStatus: order.status,
      createdPayments: settled,
      fullyPaid: isFullyPaid,
      pointsEarned: earned,
    };
  });

  if (txResult.deduplicatedResult) {
    return txResult.deduplicatedResult;
  }

  const { orderStatus, createdPayments, fullyPaid, pointsEarned } = txResult;

  for (const cp of createdPayments) {
    broadcastRestaurantEvent(rid, 'payment:created', {
      orderId,
      paymentId: cp.id,
      amountXof: cp.amountXof,
      fullyPaid,
    });
  }
  broadcastOrderTrackerEvent(orderId, 'order:updated', {
    orderId,
    status: fullyPaid ? 'PAID' : orderStatus,
  });

  return {
    deduplicated: false,
    payment: createdPayments[0],
    payments: createdPayments,
    pointsEarned,
  };
}

function buildRefundFingerprint(params: {
  paymentId: string;
  requestedAmountRaw: unknown;
  reason: string;
}) {
  const normalizedAmount =
    params.requestedAmountRaw !== undefined &&
    params.requestedAmountRaw !== null &&
    params.requestedAmountRaw !== ''
      ? Math.round(Number(params.requestedAmountRaw))
      : null;
  return crypto
    .createHash('sha256')
    .update(
      JSON.stringify({
        paymentId: params.paymentId,
        amountXof: normalizedAmount,
        reason: params.reason,
      }),
    )
    .digest('hex');
}

export async function refundPayment(
  auth: AuthContext,
  paymentId: string,
  body: Record<string, unknown> = {},
) {
  const rid = auth.restaurantId!;
  const requestedAmountRaw = body?.amountXof;
  const reason =
    typeof body?.reason === 'string' ? body.reason.trim().slice(0, 200) : '';
  const idempotencyKey =
    typeof body?.idempotencyKey === 'string' && body.idempotencyKey.trim()
      ? body.idempotencyKey.trim().slice(0, 120)
      : null;
  const fingerprint = buildRefundFingerprint({
    paymentId,
    requestedAmountRaw,
    reason,
  });

  if (idempotencyKey) {
    const existingRefund = await restaurantRepository.findPaymentRefundByIdempotencyKey(
      rid,
      paymentId,
      idempotencyKey,
    );
    if (existingRefund) {
      if (existingRefund.requestFingerprint !== fingerprint) {
        throw new AppError(
          409,
          'Cette clé d’idempotence a déjà été utilisée pour une autre demande de remboursement.',
        );
      }
      return {
        paymentId: existingRefund.paymentId,
        orderId: existingRefund.orderId,
        status: existingRefund.paymentStatus as 'REFUNDED' | 'PARTIALLY_REFUNDED',
        refundAmountXof: existingRefund.amountXof,
        refundedAmountXof: existingRefund.refundedAmountXof,
        remainingRefundableXof: existingRefund.remainingRefundableXof,
        orderStatus: existingRefund.orderStatus,
        deduplicated: true,
      };
    }
  }

  const outcome = await withTransaction(async (trx) => {
    const pay = await restaurantRepository.findPaymentForRefund(paymentId, rid, trx);
    if (!pay) {
      throw new AppError(404, 'Paiement introuvable.');
    }
    if (idempotencyKey) {
      const existingInTx = await restaurantRepository.findPaymentRefundByIdempotencyKey(
        rid,
        paymentId,
        idempotencyKey,
        trx,
      );
      if (existingInTx) {
        if (existingInTx.requestFingerprint !== fingerprint) {
          throw new AppError(
            409,
            'Cette clé d’idempotence a déjà été utilisée pour une autre demande de remboursement.',
          );
        }
        return {
          paymentId: existingInTx.paymentId,
          orderId: existingInTx.orderId,
          status: existingInTx.paymentStatus as 'REFUNDED' | 'PARTIALLY_REFUNDED',
          refundAmountXof: existingInTx.amountXof,
          refundedAmountXof: existingInTx.refundedAmountXof,
          remainingRefundableXof: existingInTx.remainingRefundableXof,
          orderStatus: existingInTx.orderStatus,
          deduplicated: true,
        };
      }
    }
    if (pay.status === 'REFUNDED') {
      throw new AppError(409, 'Ce paiement a déjà été intégralement remboursé.');
    }
    if (pay.status !== 'PAID' && pay.status !== 'PARTIALLY_REFUNDED') {
      throw new AppError(
        400,
        'Seul un paiement confirmé (PAID ou PARTIALLY_REFUNDED) peut être remboursé.',
      );
    }
    if (!['POS', 'SANDBOX'].includes(String(pay.provider || 'POS').toUpperCase())) {
      throw new AppError(
        409,
        'Ce paiement a été encaissé par un prestataire externe. Le remboursement doit être effectué auprès de ce prestataire ; Resto’MAX ne peut pas le déclarer remboursé automatiquement.',
      );
    }

    const alreadyRefunded = Math.max(0, Number(pay.refunded_amount_xof || 0));
    const remainingRefundable = Math.max(0, Number(pay.amount_xof) - alreadyRefunded);
    if (remainingRefundable <= 0) {
      throw new AppError(409, 'Aucun montant remboursable restant sur ce paiement.');
    }

    let refundAmountXof = remainingRefundable;
    if (
      requestedAmountRaw !== undefined &&
      requestedAmountRaw !== null &&
      requestedAmountRaw !== ''
    ) {
      const parsed = Math.round(Number(requestedAmountRaw));
      if (!Number.isFinite(parsed) || parsed <= 0) {
        throw new AppError(400, 'Montant de remboursement invalide.');
      }
      if (parsed > remainingRefundable) {
        throw new AppError(
          400,
          `Le montant dépasse le solde remboursable (${remainingRefundable} FCFA).`,
        );
      }
      refundAmountXof = parsed;
    }

    const order = await restaurantRepository.findOrderForUpdate(pay.order_id, rid, trx);
    if (!order) {
      throw new AppError(404, 'Commande liée au paiement introuvable.');
    }

    const nextRefundedAmountXof = alreadyRefunded + refundAmountXof;
    const nextStatus: 'REFUNDED' | 'PARTIALLY_REFUNDED' =
      nextRefundedAmountXof >= Number(pay.amount_xof)
        ? 'REFUNDED'
        : 'PARTIALLY_REFUNDED';
    const newOrderPaid = Math.max(0, Number(order.paid_xof) - refundAmountXof);
    const reopenOrderToServed =
      order.status === 'PAID' && newOrderPaid < Number(order.total_xof);
    const remainingRefundableXof = Number(pay.amount_xof) - nextRefundedAmountXof;
    const nextOrderStatus = reopenOrderToServed ? 'SERVED' : order.status;

    const refundId = await restaurantRepository.markPaymentRefunded(
      {
        paymentId,
        rid,
        orderId: pay.order_id,
        nextStatus,
        nextRefundedAmountXof,
        refundAmountXof,
        remainingRefundableXof,
        nextOrderStatus,
        reason,
        reopenOrderToServed,
        idempotencyKey: idempotencyKey || `auto_${generateId('rfk')}`,
        requestFingerprint: fingerprint,
        userId: auth.userId,
      },
      trx,
    );

    await recordTreasuryMovementTx(
      {
        rid,
        paymentMethod: pay.method || 'CASH',
        direction: 'OUT',
        amountXof: refundAmountXof,
        category: 'REFUND',
        label: `Remboursement ${order.order_number}${reason ? ` · ${reason}` : ''}`,
        reference: order.order_number,
        sourceType: 'REFUND',
        sourceId: refundId,
        createdByUserId: auth.userId,
      },
      trx,
    );

    await autoPostOperationalSourceInTx(
      {
        rid,
        actorUserId: auth.userId,
        sourceType: 'REFUND',
        sourceId: refundId,
      },
      trx,
    );

    await recordAudit(trx, {
      actorUserId: auth.userId,
      actorEmail: auth.email,
      actorRole: auth.role,
      restaurantId: rid,
      action: 'PAYMENT_REFUNDED',
      targetType: 'PAYMENT',
      targetId: paymentId,
      details: `${nextStatus === 'PARTIALLY_REFUNDED' ? 'Remboursement partiel' : 'Remboursement total'} de ${refundAmountXof} FCFA${reason ? ` · Motif: ${reason}` : ''}`,
    });

    return {
      paymentId,
      orderId: pay.order_id,
      status: nextStatus,
      refundAmountXof,
      refundedAmountXof: nextRefundedAmountXof,
      remainingRefundableXof,
      orderStatus: nextOrderStatus,
      deduplicated: false,
    };
  });

  if (!outcome.deduplicated) {
    broadcastRestaurantEvent(rid, 'payment:refunded', {
      paymentId: outcome.paymentId,
      orderId: outcome.orderId,
      status: outcome.status,
      refundAmountXof: outcome.refundAmountXof,
    });
    broadcastRestaurantEvent(rid, 'order:updated', {
      orderId: outcome.orderId,
      status: outcome.orderStatus,
    });
    broadcastOrderTrackerEvent(outcome.orderId, 'order:updated', {
      orderId: outcome.orderId,
      status: outcome.orderStatus,
    });
  }

  return outcome;
}

