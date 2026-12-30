import crypto from 'node:crypto';
import QRCode from 'qrcode';
import { generateId, getKnex } from '../../../db.ts';
import { withTransaction } from '../../../knex.ts';
import { logStructured } from '../../../logger.ts';
import {
  createOrderTrackingToken,
  recordAudit,
  verifyOrderTrackingToken,
} from '../../../auth.ts';
import { publicRepository } from '../../../repositories/publicRepository.ts';
import { restaurantRepository } from '../../../repositories/restaurantRepository.ts';
import { buildScopedRateLimitKey, consumeRateLimit } from '../../../rateLimit.ts';
import { broadcastOrderTrackerEvent, broadcastRestaurantEvent } from '../../../ws.ts';
import { AppError } from '../../errors.ts';
import {
  applyOrderPromoAndLoyaltyDiscounts,
  awardLoyaltyPointsOnPaidOrder,
  insertDeferredLoyaltyTransaction,
  normalizePhoneKey,
  resolveLoyaltyForPhone,
} from '../../pricingEngine.ts';
import {
  createUniversalOrderCheckout,
  isPaymentSimulationAllowed,
} from '../../paymentGatewayService.ts';
import { dispatchCriticalStockAlert } from '../../restaurant/stocksService.ts';
import { notifyTableAssignedWaiter } from '../../restaurant/tablesService.ts';
import {
  autoPostOperationalSourceInTx,
  reverseAccountingEntriesBySourceTx,
} from '../../restaurant/accountingService.ts';
import { recordTreasuryMovementTx } from '../../restaurant/managementService.ts';
import {
  assertRestaurantOpen,
  assertRestaurantPlanFeature,
  buildPublicOrderLines,
  computeRequestFingerprint,
  mapPublicCatalog,
} from '../shared.ts';


export async function trackQrOrder(
  token: string,
  orderId: string,
  trackingToken = '',
) {
  const result = await publicRepository.findTrackedQrOrder(token, orderId);
  if (!result) {
    throw new AppError(404, 'Commande introuvable pour cette table.');
  }
  const verified = trackingToken ? verifyOrderTrackingToken(trackingToken) : null;
  if (
    !verified ||
    verified.orderId !== orderId ||
    verified.restaurantId !== String(result.order.restaurant_id)
  ) {
    throw new AppError(403, 'Jeton de suivi de commande requis ou invalide.');
  }
  const { order, items, review } = result;
  const statusStr = String(order.status);
  return {
    id: order.id,
    orderNumber: order.order_number,
    orderType: order.order_type || 'QR_TABLE',
    status: statusStr,
    discountXof: Number(order.discount_xof || 0),
    totalXof: Number(order.total_xof),
    paidXof: Number(order.paid_xof),
    customerName: String(order.customer_name || ''),
    customerPhone: String(order.customer_phone || ''),
    promoCode: String(order.promo_code || ''),
    loyaltyPointsUsed: Number(order.loyalty_points_used || 0),
    loyaltyPointsEarned: Number(order.loyalty_points_earned || 0),
    loyaltyEnabled: Boolean(order.loyalty_enabled ?? 1),
    notes: String(order.notes || ''),
    tableLabel: order.table_label,
    restaurantName: order.restaurant_name,
    restaurantLogoUrl: order.restaurant_logo_url
      ? String(order.restaurant_logo_url)
      : null,
    createdAt: order.created_at,
    updatedAt: order.updated_at,
    canReview: !review && (statusStr === 'PAID' || statusStr === 'SERVED'),
    review,
    trackingToken: createOrderTrackingToken(
      String(order.id),
      String(order.restaurant_id),
    ),
    items,
  };
}

export async function payQrOrder(
  token: string,
  orderId: string,
  body: Record<string, unknown>,
  baseUrl = '',
  trackingToken = '',
) {
  const method = String(body?.method || '').toUpperCase();
  const validMethods = ['WAVE', 'ORANGE_MONEY', 'MTN_MOMO', 'CARD', 'CASH'];
  if (!validMethods.includes(method)) {
    throw new AppError(400, 'Moyen de paiement mobile, carte ou espèces invalide.');
  }

  const order = await publicRepository.findOrderForQrPayment(token, orderId);
  if (!order) {
    throw new AppError(404, 'Commande introuvable pour cette table.');
  }
  const rawTrackingToken = String(
    trackingToken || body?.token || body?.trackingToken || '',
  ).trim();
  const verified = rawTrackingToken
    ? verifyOrderTrackingToken(rawTrackingToken)
    : null;
  if (
    !verified ||
    verified.orderId !== orderId ||
    verified.restaurantId !== String(order.restaurant_id)
  ) {
    throw new AppError(403, 'Jeton de suivi de commande requis ou invalide.');
  }
  if (
    order.deleted_at ||
    order.restaurant_status === 'SUSPENDED' ||
    order.restaurant_status === 'DELETED'
  ) {
    throw new AppError(403, 'Restaurant indisponible.');
  }
  if (order.status === 'CANCELLED') {
    throw new AppError(400, 'Cette commande a été annulée.');
  }

  const initialRemaining = Number(order.total_xof) - Number(order.paid_xof);
  const requestedAmount =
    body?.amountXof !== undefined && body?.amountXof !== null && body?.amountXof !== ''
      ? Math.round(Number(body.amountXof))
      : initialRemaining;

  const isCashRequest = method === 'CASH';
  if (!isCashRequest) {
    await assertRestaurantPlanFeature(
      String(order.restaurant_id),
      'online_payments',
      'Le paiement en ligne n’est pas inclus dans la formule de cet établissement.',
    );
  }
  const idempotencyKey = body?.idempotencyKey
    ? String(body.idempotencyKey).trim().slice(0, 100)
    : null;

  if (idempotencyKey) {
    const existing = await publicRepository.findQrPaymentByIdempotencyKey(
      order.restaurant_id,
      idempotencyKey,
    );
    if (existing) {
      const existingAmt = Number(existing.amountXof);
      const amtMismatch =
        body?.amountXof !== undefined &&
        body?.amountXof !== null &&
        body?.amountXof !== '' &&
        existingAmt !== requestedAmount;
      if (String(existing.method) !== method || amtMismatch) {
        throw new AppError(
          409,
          'Cette clé d’idempotence a déjà été utilisée avec un montant ou un moyen de paiement différent.',
        );
      }
      return {
        payment: existing,
        checkoutUrl: existing.checkoutUrl ?? null,
        deduplicated: true,
        cashPaymentRequested: method === 'CASH',
        requiresConfirmation: String(existing.status) === 'PENDING',
      };
    }
  }

  if (!isCashRequest) {
    const existingPending = await publicRepository.findPendingPaymentForOrder(
      order.restaurant_id,
      order.id,
    );
    if (existingPending) {
      if (
        String(existingPending.method) !== method ||
        Number(existingPending.amountXof) !== requestedAmount
      ) {
        throw new AppError(
          409,
          'Un paiement en ligne est déjà en attente de confirmation pour cette commande.',
        );
      }
      return {
        payment: existingPending,
        checkoutUrl: existingPending.checkoutUrl ?? null,
        deduplicated: true,
        cashPaymentRequested: false,
        requiresConfirmation: true,
      };
    }
  }

  if (order.qr_status !== 'ACTIVE') {
    throw new AppError(410, 'Ce QR code a été révoqué.');
  }

  if (initialRemaining <= 0) {
    throw new AppError(409, 'Cette commande est déjà intégralement réglée.');
  }

  if (!Number.isFinite(requestedAmount) || requestedAmount <= 0) {
    throw new AppError(400, 'Montant de règlement invalide.');
  }
  if (requestedAmount > initialRemaining) {
    throw new AppError(400, 'Le montant dépasse le solde restant dû.');
  }
  const phoneClean = normalizePhoneKey(String(body?.phoneNumber || '')).slice(0, 20);
  if (!isCashRequest && method !== 'CARD' && phoneClean.length < 6) {
    throw new AppError(
      400,
      'Veuillez saisir votre numéro Mobile Money pour valider le paiement.',
    );
  }

  const now = new Date().toISOString();
  const paymentId = generateId('pay');
  const mode: 'LIVE' | 'TEST' = order.payment_mode === 'LIVE' ? 'LIVE' : 'TEST';
  const requiresExternalGateway =
    !isCashRequest && (mode === 'LIVE' || !isPaymentSimulationAllowed());

  let gatewayToken: string | null = null;
  let gatewayCheckoutUrl: string | null = null;
  let gatewayMode: 'LIVE' | 'TEST' = mode;
  let gatewayProvider = 'UNIVERSAL_API';

  if (requiresExternalGateway) {
    const cleanBase = (baseUrl || process.env.APP_URL || 'http://localhost:3000').replace(
      /\/+$/,
      '',
    );
    const trackUrl = `${cleanBase}/q/${encodeURIComponent(token)}/suivi/${encodeURIComponent(order.id)}`;
    try {
      const checkoutInit = await createUniversalOrderCheckout({
        paymentId,
        orderId: order.id,
        orderNumber: order.order_number,
        restaurantId: order.restaurant_id,
        restaurantName: order.restaurant_name,
        amountXof: requestedAmount,
        paymentMethod: method,
        channel: 'QR_TABLE',
        baseUrl: cleanBase,
        returnUrl: `${trackUrl}?payment_status=return`,
        cancelUrl: `${trackUrl}?payment_status=cancel`,
        preferredMode: mode,
        restaurantCredentials: {
          provider: order.payment_provider,
          gatewayUrl: order.payment_gateway_url,
          publicKey: order.payment_public_key,
          secretKey: order.payment_secret_key,
          webhookSecret: order.payment_webhook_secret,
        },
      });
      gatewayToken = checkoutInit.paymentToken;
      gatewayCheckoutUrl = checkoutInit.checkoutUrl;
      gatewayMode = checkoutInit.mode;
      gatewayProvider = checkoutInit.provider;
    } catch (err) {
      if (err instanceof AppError) throw err;
      logStructured('error', 'qr_order.payment_create_failed', {
        restaurantId: order.restaurant_id,
        orderId,
        error: err,
      });
      throw new AppError(502, 'Erreur lors de la création du paiement en ligne.');
    }
  }

  const reference = `QR-${gatewayMode}-${method.slice(0, 4)}-${crypto.randomInt(100000, 1000000)}`;

  let txOutcome: {
    deduplicated: boolean;
    existingPayment?: Record<string, unknown>;
    newPaid: number;
    fullyPaid: boolean;
    pointsEarned: number;
    status: 'PAID' | 'PENDING';
    orderStatus: string;
  };

  try {
    txOutcome = await withTransaction(async (trx) => {
      const lockedOrder = await publicRepository.findOrderForUpdate(
        order.id,
        order.restaurant_id,
        trx,
      );
      if (!lockedOrder) {
        throw new AppError(404, 'Commande introuvable pour cette table.');
      }
      if (idempotencyKey) {
        const existingInTx = await publicRepository.findQrPaymentByIdempotencyKey(
          order.restaurant_id,
          idempotencyKey,
          trx,
        );
        if (existingInTx) {
          if (
            String(existingInTx.method) !== method ||
            Number(existingInTx.amountXof) !== requestedAmount
          ) {
            throw new AppError(
              409,
              'Cette clé d’idempotence a déjà été utilisée avec un montant ou un moyen de paiement différent.',
            );
          }
          return {
            deduplicated: true,
            existingPayment: existingInTx,
            newPaid: Number(lockedOrder.paid_xof),
            fullyPaid: false,
            pointsEarned: 0,
            status: String(existingInTx.status) === 'PENDING' ? 'PENDING' : 'PAID',
            orderStatus: lockedOrder.status,
          };
        }
      }
      if (lockedOrder.status === 'CANCELLED') {
        throw new AppError(400, 'Cette commande a été annulée.');
      }
      const remaining = Number(lockedOrder.total_xof) - Number(lockedOrder.paid_xof);
      if (remaining <= 0) {
        throw new AppError(409, 'Cette commande est déjà intégralement réglée.');
      }
      if (requestedAmount > remaining) {
        throw new AppError(400, 'Le montant dépasse le solde restant dû.');
      }

      if (isCashRequest) {
        await publicRepository.insertPublicOrderPayment(
          {
            paymentId,
            restaurantId: order.restaurant_id,
            orderId: lockedOrder.id,
            amountXof: requestedAmount,
            method: 'CASH',
            mode: gatewayMode,
            reference,
            idempotencyKey,
            newPaidXof: Number(lockedOrder.paid_xof),
            fullyPaid: false,
            status: 'PENDING',
            provider: 'CASH_ON_SITE',
            providerToken: null,
            checkoutUrl: null,
            now,
          },
          trx,
        );

        await recordAudit(trx, {
          actorUserId: null,
          actorEmail: 'client-qr@table',
          actorRole: 'GUEST_QR',
          restaurantId: order.restaurant_id,
          action: 'QR_CASH_PAYMENT_REQUESTED',
          targetType: 'ORDER',
          targetId: lockedOrder.id,
          details: `Demande règlement sur place ${requestedAmount} FCFA (CASH)`,
        });

        return {
          deduplicated: false,
          newPaid: Number(lockedOrder.paid_xof),
          fullyPaid: false,
          pointsEarned: 0,
          status: 'PENDING',
          orderStatus: lockedOrder.status,
        };
      }

      const loyaltyPhone = normalizePhoneKey(
        String(body?.customerPhone || phoneClean || lockedOrder.customer_phone || ''),
      );
      if (!lockedOrder.customer_phone && loyaltyPhone.length >= 6) {
        await publicRepository.updateOrderCustomerPhone(
          lockedOrder.id,
          order.restaurant_id,
          loyaltyPhone,
          trx,
        );
      }

      const newPaid = Number(lockedOrder.paid_xof) + requestedAmount;
      const fullyPaid =
        !requiresExternalGateway && newPaid >= Number(lockedOrder.total_xof);
      const paymentStatus: 'PAID' | 'PENDING' = requiresExternalGateway
        ? 'PENDING'
        : 'PAID';

      await publicRepository.insertPublicOrderPayment(
        {
          paymentId,
          restaurantId: order.restaurant_id,
          orderId: lockedOrder.id,
          amountXof: requestedAmount,
          method,
          mode: gatewayMode,
          reference,
          idempotencyKey,
          newPaidXof: newPaid,
          fullyPaid,
          status: paymentStatus,
          provider: requiresExternalGateway ? gatewayProvider : 'SANDBOX',
          providerToken: gatewayToken,
          checkoutUrl: gatewayCheckoutUrl,
          now,
        },
        trx,
      );

      if (paymentStatus === 'PAID') {
        await recordTreasuryMovementTx(
          {
            rid: order.restaurant_id,
            paymentMethod: method,
            direction: 'IN',
            amountXof: requestedAmount,
            category: 'QR_ORDER',
            label: `Encaissement QR ${lockedOrder.order_number} (${method})`,
            reference,
            sourceType: 'PAYMENT',
            sourceId: paymentId,
            createdByUserId: null,
            movementDate: now,
          },
          trx,
        );
        await autoPostOperationalSourceInTx(
          {
            rid: order.restaurant_id,
            actorUserId: null,
            sourceType: 'ORDER',
            sourceId: lockedOrder.id,
          },
          trx,
        );
        await autoPostOperationalSourceInTx(
          {
            rid: order.restaurant_id,
            actorUserId: null,
            sourceType: 'PAYMENT',
            sourceId: paymentId,
          },
          trx,
        );
      }

      let pointsEarned = 0;
      if (fullyPaid) {
        pointsEarned = await awardLoyaltyPointsOnPaidOrder(
          trx,
          order.restaurant_id,
          lockedOrder.id,
        );
      }

      await recordAudit(trx, {
        actorUserId: null,
        actorEmail: phoneClean || 'client-qr@table',
        actorRole: 'GUEST_QR',
        restaurantId: order.restaurant_id,
        action:
          paymentStatus === 'PENDING'
            ? 'QR_PAYMENT_INITIATED'
            : 'QR_PAYMENT_RECORDED',
        targetType: 'ORDER',
        targetId: lockedOrder.id,
        details: `${requestedAmount} FCFA via ${method} (${gatewayMode})${paymentStatus === 'PENDING' ? ' · En attente IPN' : ''}`,
      });

      return {
        deduplicated: false,
        newPaid,
        fullyPaid,
        pointsEarned,
        status: paymentStatus,
        orderStatus: lockedOrder.status,
      };
    });
  } catch (err) {
    if (err instanceof AppError) throw err;
    throw new AppError(500, 'Erreur lors du paiement en ligne.');
  }

  if (txOutcome.deduplicated) {
    return {
      payment: txOutcome.existingPayment,
      checkoutUrl: txOutcome.existingPayment?.checkoutUrl ?? null,
      deduplicated: true,
      cashPaymentRequested: method === 'CASH',
      requiresConfirmation: txOutcome.status === 'PENDING',
    };
  }

  if (isCashRequest) {
    await notifyTableAssignedWaiter({
      restaurantId: order.restaurant_id,
      tableId: order.table_id || null,
      orderId: order.id,
      orderNumber: order.order_number,
      eventKind: 'TABLE_CALL',
      callType: 'BILL',
      note: `Règlement espèces demandé (${requestedAmount.toLocaleString('fr-FR')} FCFA)`,
    });
    return {
      deduplicated: false,
      cashPaymentRequested: true,
      requiresConfirmation: true,
      payment: {
        id: paymentId,
        orderId: order.id,
        amountXof: requestedAmount,
        method: 'CASH',
        mode: gatewayMode,
        reference,
        status: 'PENDING',
        checkoutUrl: null,
        fullyPaid: false,
        createdAt: now,
      },
    };
  }

  if (txOutcome.status === 'PAID') {
    broadcastRestaurantEvent(order.restaurant_id, 'payment:created', {
      orderId: order.id,
      paymentId,
      amountXof: requestedAmount,
      fullyPaid: txOutcome.fullyPaid,
      channel: 'QR_CLIENT',
    });
    broadcastOrderTrackerEvent(order.id, 'order:updated', {
      orderId: order.id,
      status: txOutcome.fullyPaid ? 'PAID' : txOutcome.orderStatus,
    });
  }

  return {
    deduplicated: false,
    requiresConfirmation: txOutcome.status === 'PENDING',
    checkoutUrl: gatewayCheckoutUrl,
    paymentToken: gatewayToken,
    pointsEarned: txOutcome.pointsEarned,
    payment: {
      id: paymentId,
      orderId: order.id,
      amountXof: requestedAmount,
      method,
      mode: gatewayMode,
      reference,
      status: txOutcome.status,
      checkoutUrl: gatewayCheckoutUrl,
      fullyPaid: txOutcome.fullyPaid,
      createdAt: now,
    },
  };
}

export async function callWaiterOrBill(
  token: string,
  body: Record<string, unknown>,
  clientIp = 'unknown',
) {
  const rateKey = buildScopedRateLimitKey('pub_qr_call', clientIp);
  await consumeRateLimit(
    rateKey,
    5,
    60_000,
    'Trop d’appels envoyés en peu de temps. Veuillez patienter un instant.',
  );

  const qrRow = await publicRepository.findQrContextByToken(token);
  if (!qrRow) {
    throw new AppError(404, 'QR code introuvable ou invalide.');
  }
  if (qrRow.qr_status !== 'ACTIVE') {
    throw new AppError(410, 'Ce QR code a été révoqué.');
  }
  assertRestaurantOpen(qrRow);

  if (!qrRow.table_id) {
    throw new AppError(409, 'QR code non encore affecté à une table.');
  }

  const callType = body?.callType === 'BILL' ? 'BILL' : 'WAITER';
  const rawNote = String(body?.note || '').trim().slice(0, 200);
  const rawCustomerName = String(body?.customerName || '').trim().slice(0, 60);
  const note = rawCustomerName
    ? (rawNote ? `${rawCustomerName} : ${rawNote}` : rawCustomerName).slice(0, 220)
    : rawNote;
  const restaurantId = String(qrRow.restaurant_id);
  const tableId = String(qrRow.table_id);
  const tableLabel = String(qrRow.table_label);

  if (typeof body?.sessionId === 'string' && body.sessionId.trim()) {
    const sess = await publicRepository.findQrTableSession(body.sessionId.trim());
    if (
      !sess ||
      String(sess.restaurant_id) !== restaurantId ||
      String(sess.qr_token) !== token
    ) {
      throw new AppError(409, 'Session QR de table invalide ou expirée.');
    }
  }

  const call = await publicRepository.createTableCall({
    restaurantId,
    tableId,
    tableLabel,
    callType,
    note,
  });

  broadcastRestaurantEvent(restaurantId, 'table:call', { call });
  await notifyTableAssignedWaiter({
    restaurantId,
    tableId,
    eventKind: 'TABLE_CALL',
    callType,
    note,
  });
  return { call };
}

