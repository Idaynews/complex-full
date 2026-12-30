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


export async function generateQrSvg(token: string, baseUrl: string): Promise<string> {
  const qrRow = await publicRepository.findQrContextByToken(token);
  if (!qrRow) {
    throw new AppError(404, 'QR code introuvable ou invalide.');
  }
  if (qrRow.qr_status !== 'ACTIVE') {
    throw new AppError(410, 'Ce QR code a été révoqué.');
  }

  try {
    const cleanBase = baseUrl.replace(/\/+$/, '');
    const targetUrl = `${cleanBase}/q/${encodeURIComponent(token)}`;
    return await QRCode.toString(targetUrl, {
      type: 'svg',
      margin: 2,
      color: { dark: '#182333', light: '#FFFFFF' },
    });
  } catch {
    throw new AppError(500, 'Impossible de générer le QR code.');
  }
}

export async function getQrMenuContext(token: string) {
  const qrRow = await publicRepository.findQrContextByToken(token);
  if (!qrRow) {
    throw new AppError(404, 'QR code introuvable ou invalide.');
  }
  if (qrRow.qr_status !== 'ACTIVE') {
    throw new AppError(
      410,
      'Ce QR code a été révoqué. Veuillez demander le nouveau QR code de votre table.',
    );
  }
  assertRestaurantOpen(qrRow);

  const restaurantId = String(qrRow.restaurant_id);
  await assertRestaurantPlanFeature(
    restaurantId,
    'qr_menu',
    'Le menu digital QR Code n’est pas inclus dans la formule de cet établissement.',
  );
  const tableId = qrRow.table_id ? String(qrRow.table_id) : null;
  const expiresAt = new Date(Date.now() + 4 * 3600 * 1000).toISOString();
  const sessionId = await publicRepository.createQrTableSession({
    restaurantId,
    tableId,
    qrToken: token,
    expiresAt,
  });

  const catalog = await mapPublicCatalog(restaurantId);
  const ratingSummary = await publicRepository.findPublicRatingStats(restaurantId);
  const waiters = await publicRepository.findServiceWaiterNames(restaurantId);
  const recentReviews = await publicRepository.findPublicRecentReviews(restaurantId, 15);

  return {
    sessionId,
    tableAssignmentRequired: !tableId,
    restaurant: {
      id: restaurantId,
      name: qrRow.restaurant_name,
      slug: qrRow.restaurant_slug,
      logoUrl: qrRow.restaurant_logo_url ? String(qrRow.restaurant_logo_url) : null,
      city: qrRow.city,
      currency: qrRow.currency,
      taxRatePercent: Number(qrRow.tax_rate_percent),
      openingHours: qrRow.opening_hours,
      loyaltyEnabled: Boolean(qrRow.loyalty_enabled ?? 1),
      loyaltyPointsPer1000Xof: Number(qrRow.loyalty_points_per_1000_xof || 10),
      loyaltyXofPerPoint: Number(qrRow.loyalty_xof_per_point || 25),
    },
    table: {
      id: tableId,
      label: tableId ? qrRow.table_label : 'QR non affecté',
      zone: tableId ? qrRow.table_zone : 'À affecter',
    },
    ratingSummary,
    waiters,
    recentReviews,
    categories: catalog.categories,
    items: catalog.items,
    combos: catalog.combos,
  };
}

export async function lookupPublicLoyaltyByQr(
  token: string,
  phone: string,
  clientIp = 'unknown',
) {
  const rateKey = buildScopedRateLimitKey('pub_qr_loyalty', clientIp);
  await consumeRateLimit(
    rateKey,
    8,
    60_000,
    'Trop de vérifications fidélité en peu de temps. Veuillez patienter un instant.',
  );

  const qrRow = await publicRepository.findQrContextByToken(token);
  if (!qrRow || qrRow.qr_status !== 'ACTIVE') {
    throw new AppError(404, 'QR code introuvable ou révoqué.');
  }
  if (!qrRow.table_id) {
    throw new AppError(409, 'QR code non encore affecté à une table.');
  }
  const info = await resolveLoyaltyForPhone(
    getKnex(),
    String(qrRow.restaurant_id),
    phone,
  );
  if (!info) {
    throw new AppError(400, 'Numéro de téléphone invalide.');
  }
  return info;
}

export async function submitQrOrder(
  token: string,
  body: Record<string, unknown>,
  clientIp = 'unknown',
) {
  const rateKey = buildScopedRateLimitKey('pub_qr_order', clientIp);
  await consumeRateLimit(
    rateKey,
    30,
    60_000,
    'Trop de commandes envoyées en peu de temps. Veuillez patienter un instant.',
  );

  const {
    sessionId,
    customerName,
    customerPhone,
    notes,
    items,
    combos,
    promoCode,
    loyaltyPointsToUse,
    idempotencyKey,
  } = body || {};

  const rawItems = Array.isArray(items) ? items : [];
  const rawCombos = Array.isArray(combos) ? combos : [];
  if (rawItems.length === 0 && rawCombos.length === 0) {
    throw new AppError(400, 'Votre panier est vide.');
  }

  const qrRow = await publicRepository.findQrContextByToken(token);
  if (!qrRow || qrRow.qr_status !== 'ACTIVE') {
    throw new AppError(410, 'QR code révoqué ou invalide.');
  }
  assertRestaurantOpen(qrRow);

  if (!qrRow.table_id) {
    throw new AppError(409, 'QR code non encore affecté à une table.');
  }

  const restaurantId = String(qrRow.restaurant_id);
  await assertRestaurantPlanFeature(
    restaurantId,
    'qr_menu',
    'Le menu digital QR Code n’est pas inclus dans la formule de cet établissement.',
  );
  const tableId = String(qrRow.table_id);
  const cleanIdempotencyKey =
    typeof idempotencyKey === 'string' && idempotencyKey.trim()
      ? idempotencyKey.trim().slice(0, 100)
      : null;

  const idempotencyFingerprint = computeRequestFingerprint({
    items: rawItems,
    combos: rawCombos,
    customerName: String(customerName || '').trim(),
    customerPhone: normalizePhoneKey(String(customerPhone || '')).slice(0, 30),
    notes: String(notes || '').trim().slice(0, 300),
    promoCode: promoCode ? String(promoCode).trim().toUpperCase() : '',
    loyaltyPointsToUse: Number(loyaltyPointsToUse || 0),
  });

  const cleanSessionId =
    typeof sessionId === 'string' && sessionId.trim() ? sessionId.trim() : '';
  if (!cleanSessionId) {
    throw new AppError(
      403,
      'Session de table requise. Veuillez scanner le QR code de la table.',
    );
  }

  const sess = await publicRepository.findQrTableSession(cleanSessionId);
  if (
    !sess ||
    String(sess.restaurant_id) !== restaurantId ||
    String(sess.table_id || '') !== tableId ||
    (sess.qr_token && String(sess.qr_token) !== token) ||
    new Date(String(sess.expires_at)).getTime() < Date.now()
  ) {
    throw new AppError(
      403,
      'Session de table invalide ou expirée. Veuillez rescanner le QR code.',
    );
  }

  if (cleanIdempotencyKey) {
    const existingOrder = await publicRepository.findOrderByIdempotencyKey(
      restaurantId,
      cleanIdempotencyKey,
    );
    if (existingOrder) {
      if (
        existingOrder.idempotency_fingerprint &&
        existingOrder.idempotency_fingerprint !== idempotencyFingerprint
      ) {
        throw new AppError(
          409,
          'Cette clé d’idempotence a déjà été utilisée pour une autre commande.',
        );
      }
      return {
        deduplicated: true,
        order: {
          id: existingOrder.id,
          orderNumber: existingOrder.order_number,
          totalXof: Number(existingOrder.total_xof),
          status: existingOrder.status,
          trackingToken: createOrderTrackingToken(
            String(existingOrder.id),
            restaurantId,
          ),
        },
      };
    }

    const existingAddition = await publicRepository.findQrOrderAdditionByIdempotencyKey(
      restaurantId,
      cleanIdempotencyKey,
    );
    if (existingAddition) {
      if (
        existingAddition.idempotency_fingerprint &&
        existingAddition.idempotency_fingerprint !== idempotencyFingerprint
      ) {
        throw new AppError(
          409,
          'Cette clé d’idempotence a déjà été utilisée pour une autre commande.',
        );
      }
      const existingOrderRow = await publicRepository.findOrderForUpdate(
        String(existingAddition.order_id),
        restaurantId,
      );
      return {
        deduplicated: true,
        order: {
          id: existingAddition.order_id,
          orderNumber: existingOrderRow?.order_number || '',
          totalXof: Number(existingOrderRow?.total_xof ?? existingAddition.total_xof),
          status: existingOrderRow?.status || 'PENDING',
          trackingToken: createOrderTrackingToken(
            String(existingAddition.order_id),
            restaurantId,
          ),
        },
      };
    }
  }

  const now = new Date().toISOString();
  const freshOrderId = generateId('ord');

  type OrderOutcome = {
    deduplicatedOrder?: {
      id: string;
      orderNumber: string;
      totalXof: number;
      status: string;
    };
    appendedToExisting: boolean;
    orderId: string;
    orderNumber: string;
    createdTotalXof: number;
    createdPaidXof: number;
    createdDiscountXof: number;
    createdLines: Array<{
      id: string;
      menuItemId: string;
      name: string;
      station: string;
      unitPriceXof: number;
      costPriceXof: number;
      optionsSummary: string;
      optionsDeltaXof: number;
      quantity: number;
      lineTotalXof: number;
      notes: string;
    }>;
    deductionResult: {
      deductedCount: number;
      lowStocksTriggered: Array<{
        id: string;
        name: string;
        quantity: number;
        minThreshold: number;
        unit: string;
        supplierName: string;
      }>;
    };
  };

  let outcome: OrderOutcome;
  try {
    outcome = await withTransaction(async (trx): Promise<OrderOutcome> => {
      const lockedTable = await restaurantRepository.findTableById(
        tableId,
        restaurantId,
        trx,
      );
      if (!lockedTable) {
        throw new AppError(404, 'Table introuvable pour ce QR code.');
      }

      if (cleanIdempotencyKey) {
        const existingInTx = await publicRepository.findOrderByIdempotencyKey(
          restaurantId,
          cleanIdempotencyKey,
          trx,
        );
        if (existingInTx) {
          if (
            existingInTx.idempotency_fingerprint &&
            existingInTx.idempotency_fingerprint !== idempotencyFingerprint
          ) {
            throw new AppError(
              409,
              'Cette clé d’idempotence a déjà été utilisée pour une autre commande.',
            );
          }
          return {
            deduplicatedOrder: {
              id: String(existingInTx.id),
              orderNumber: String(existingInTx.order_number),
              totalXof: Number(existingInTx.total_xof),
              status: String(existingInTx.status),
            },
            appendedToExisting: false,
            orderId: String(existingInTx.id),
            orderNumber: String(existingInTx.order_number),
            createdTotalXof: Number(existingInTx.total_xof),
            createdPaidXof: Number(existingInTx.paid_xof || 0),
            createdDiscountXof: 0,
            createdLines: [],
            deductionResult: { deductedCount: 0, lowStocksTriggered: [] },
          };
        }

        const existingAddInTx = await publicRepository.findQrOrderAdditionByIdempotencyKey(
          restaurantId,
          cleanIdempotencyKey,
          trx,
        );
        if (existingAddInTx) {
          if (
            existingAddInTx.idempotency_fingerprint &&
            existingAddInTx.idempotency_fingerprint !== idempotencyFingerprint
          ) {
            throw new AppError(
              409,
              'Cette clé d’idempotence a déjà été utilisée pour une autre commande.',
            );
          }
          const ordRow = await publicRepository.findOrderForUpdate(
            String(existingAddInTx.order_id),
            restaurantId,
            trx,
          );
          return {
            deduplicatedOrder: {
              id: String(existingAddInTx.order_id),
              orderNumber: ordRow?.order_number || '',
              totalXof: Number(ordRow?.total_xof ?? existingAddInTx.total_xof),
              status: ordRow?.status || 'PENDING',
            },
            appendedToExisting: true,
            orderId: String(existingAddInTx.order_id),
            orderNumber: ordRow?.order_number || '',
            createdTotalXof: Number(ordRow?.total_xof ?? existingAddInTx.total_xof),
            createdPaidXof: Number(ordRow?.paid_xof || 0),
            createdDiscountXof: 0,
            createdLines: [],
            deductionResult: { deductedCount: 0, lowStocksTriggered: [] },
          };
        }
      }

      const activeSessionId = cleanSessionId;
      const sess = await publicRepository.findQrTableSessionForUpdate(
        activeSessionId,
        trx,
      );
      if (
        !sess ||
        String(sess.restaurant_id) !== restaurantId ||
        String(sess.table_id || '') !== tableId ||
        (sess.qr_token && String(sess.qr_token) !== token) ||
        new Date(String(sess.expires_at)).getTime() < Date.now()
      ) {
        throw new AppError(
          403,
          'Session de table invalide ou expirée. Veuillez rescanner le QR code.',
        );
      }
      if (sess.order_id) {
        const sessOrder = await publicRepository.findQrOrderForSession(
          String(sess.order_id),
          restaurantId,
          trx,
        );
        if (
          sessOrder &&
          (sessOrder.status === 'PAID' || sessOrder.service_status === 'CLOSED')
        ) {
          throw new AppError(
            409,
            'La note de cette session est déjà clôturée. Veuillez scanner le QR code pour ouvrir un nouveau ticket.',
          );
        }
      }

      const { grossXof, preparedLines, recipeDeductItems } =
        await buildPublicOrderLines({
          restaurantId,
          rawItems,
          rawCombos,
          kx: trx,
        });

      const openOrder = await publicRepository.findOpenQrOrderForTable(
        restaurantId,
        tableId,
        trx,
      );

      if (openOrder) {
        const owningSession = await publicRepository.findSessionOwningQrOrder(
          openOrder.id,
          restaurantId,
          trx,
        );
        if (owningSession && String(owningSession.id) !== activeSessionId) {
          throw new AppError(
            403,
            'Une commande est déjà en cours sur une autre session de cette table.',
          );
        }
        const newTotalXof = Math.max(0, Number(openOrder.total_xof) + grossXof);
        const taxRate = Number(qrRow.tax_rate_percent || 18);
        const ht = Math.round(newTotalXof / (1 + taxRate / 100));
        const taxXof = newTotalXof - ht;

        await publicRepository.appendQrOrderLinesAndUpdateInvoice(
          {
            orderId: openOrder.id,
            restaurantId,
            lines: preparedLines,
            subtotalHtXof: ht,
            taxXof,
            totalXof: newTotalXof,
            now,
          },
          trx,
        );

        if (cleanIdempotencyKey) {
          await publicRepository.updateQrTableSessionOrder(
            activeSessionId,
            restaurantId,
            tableId,
            openOrder.id,
            trx,
          );
          await publicRepository.insertQrOrderAddition(
            {
              id: generateId('qra'),
              restaurantId,
              sessionId: activeSessionId,
              orderId: openOrder.id,
              idempotencyKey: cleanIdempotencyKey,
              idempotencyFingerprint,
              totalXof: grossXof,
              createdAt: now,
            },
            trx,
          );
        } else if (activeSessionId) {
          await publicRepository.updateQrTableSessionOrder(
            activeSessionId,
            restaurantId,
            tableId,
            openOrder.id,
            trx,
          );
        }

        const deductionResult = await restaurantRepository.deductStocksForOrderItems(
          {
            rid: restaurantId,
            orderId: openOrder.id,
            orderNumber: openOrder.order_number,
            items: recipeDeductItems,
            userId: null,
            now,
          },
          trx,
        );

        const sellableDeducted = await restaurantRepository.deductSellableMenuStocks(
          {
            rid: restaurantId,
            orderId: openOrder.id,
            orderNumber: openOrder.order_number,
            items: recipeDeductItems,
            userId: null,
            now,
          },
          trx,
        );
        deductionResult.deductedCount += sellableDeducted.deductedCount;
        deductionResult.lowStocksTriggered.push(...sellableDeducted.lowStocksTriggered);

        await reverseAccountingEntriesBySourceTx(
          trx,
          restaurantId,
          null,
          ['ORDER'],
          openOrder.id,
        );
        await autoPostOperationalSourceInTx(
          {
            rid: restaurantId,
            actorUserId: null,
            sourceType: 'ORDER',
            sourceId: openOrder.id,
          },
          trx,
        );

        await recordAudit(trx, {
          actorUserId: null,
          actorEmail: 'client-qr@table',
          actorRole: 'GUEST_QR',
          restaurantId,
          action: 'QR_ORDER_ITEMS_ADDED',
          targetType: 'ORDER',
          targetId: openOrder.id,
          details: `${openOrder.order_number} · +${preparedLines.length} ligne(s) (+${grossXof} FCFA -> ${newTotalXof} FCFA)`,
        });

        return {
          appendedToExisting: true,
          orderId: openOrder.id,
          orderNumber: openOrder.order_number,
          createdTotalXof: newTotalXof,
          createdPaidXof: Number(openOrder.paid_xof || 0),
          createdDiscountXof: Number(openOrder.discount_xof || 0),
          createdLines: preparedLines,
          deductionResult,
        };
      }

      const seq = await restaurantRepository.allocateNextSequence(
        restaurantId,
        'order',
        trx,
      );
      const orderNumber = `CMD-${seq}`;

      const cleanPhone = normalizePhoneKey(String(customerPhone || '')).slice(0, 30);
      const promoLoyalty = await applyOrderPromoAndLoyaltyDiscounts({
        kx: trx,
        restaurantId,
        grossXof,
        promoCode: promoCode ? String(promoCode) : undefined,
        customerPhone: cleanPhone || undefined,
        loyaltyPointsToUse: Number(loyaltyPointsToUse || 0),
        orderId: freshOrderId,
        orderNumber,
        nowIso: now,
        deferLoyaltyTransaction: true,
      });

      const discountXof = promoLoyalty.discountXof;
      const totalXof = Math.max(0, grossXof - discountXof);
      const taxRate = Number(qrRow.tax_rate_percent || 18);
      const ht = Math.round(totalXof / (1 + taxRate / 100));
      const taxXof = totalXof - ht;

      await publicRepository.insertPublicOrderTransaction(
        {
          orderId: freshOrderId,
          restaurantId,
          orderNumber,
          orderType: 'QR_TABLE',
          tableId,
          customerName: String(
            customerName || `${qrRow.table_label} (Client QR)`,
          ).slice(0, 80),
          customerPhone: cleanPhone,
          deliveryAddress: '',
          deliveryZone: '',
          deliveryFeeXof: 0,
          scheduledSlot: '',
          promoCode: promoLoyalty.appliedPromoCode,
          loyaltyPointsUsed: promoLoyalty.loyaltyPointsUsed,
          subtotalHtXof: ht,
          discountXof,
          taxXof,
          totalXof,
          notes: String(notes || '').slice(0, 300),
          idempotencyKey: cleanIdempotencyKey,
          idempotencyFingerprint,
          now,
          lines: preparedLines,
        },
        trx,
      );

      await insertDeferredLoyaltyTransaction({
        kx: trx,
        restaurantId,
        loyaltyCustomerId: promoLoyalty.loyaltyCustomerId,
        loyaltyPointsUsed: promoLoyalty.loyaltyPointsUsed,
        orderId: freshOrderId,
        orderNumber,
        nowIso: now,
      });

      if (activeSessionId) {
        await publicRepository.updateQrTableSessionOrder(
          activeSessionId,
          restaurantId,
          tableId,
          freshOrderId,
          trx,
        );
      }

      const deductionResult = await restaurantRepository.deductStocksForOrderItems(
        {
          rid: restaurantId,
          orderId: freshOrderId,
          orderNumber,
          items: recipeDeductItems,
          userId: null,
          now,
        },
        trx,
      );

      const sellableDeducted = await restaurantRepository.deductSellableMenuStocks(
        {
          rid: restaurantId,
          orderId: freshOrderId,
          orderNumber,
          items: recipeDeductItems,
          userId: null,
          now,
        },
        trx,
      );
      deductionResult.deductedCount += sellableDeducted.deductedCount;
      deductionResult.lowStocksTriggered.push(...sellableDeducted.lowStocksTriggered);

      await autoPostOperationalSourceInTx(
        {
          rid: restaurantId,
          actorUserId: null,
          sourceType: 'ORDER',
          sourceId: freshOrderId,
        },
        trx,
      );

      await recordAudit(trx, {
        actorUserId: null,
        actorEmail: cleanPhone || 'client-qr@table',
        actorRole: 'GUEST_QR',
        restaurantId,
        action: 'QR_ORDER_CREATED',
        targetType: 'ORDER',
        targetId: freshOrderId,
        details: `${orderNumber} · Table ${String(qrRow.table_label || tableId)} (${totalXof} FCFA)`,
      });

      return {
        appendedToExisting: false,
        orderId: freshOrderId,
        orderNumber,
        createdTotalXof: totalXof,
        createdPaidXof: 0,
        createdDiscountXof: discountXof,
        createdLines: preparedLines,
        deductionResult,
      };
    });
  } catch (err) {
    if (err instanceof AppError) {
      throw err;
    }
    throw new AppError(500, 'Erreur lors de l’envoi de la commande.');
  }

  if (outcome.deduplicatedOrder) {
    return {
      deduplicated: true,
      order: {
        id: outcome.deduplicatedOrder.id,
        orderNumber: outcome.deduplicatedOrder.orderNumber,
        totalXof: outcome.deduplicatedOrder.totalXof,
        status: outcome.deduplicatedOrder.status,
        trackingToken: createOrderTrackingToken(
          String(outcome.deduplicatedOrder.id),
          restaurantId,
        ),
      },
    };
  }

  const {
    appendedToExisting,
    orderId,
    orderNumber,
    deductionResult,
    createdTotalXof,
    createdPaidXof,
    createdDiscountXof,
    createdLines,
  } = outcome;

  if (deductionResult.deductedCount > 0) {
    broadcastRestaurantEvent(restaurantId, 'stock:updated', {
      orderId,
      orderNumber,
      deductedCount: deductionResult.deductedCount,
    });
    for (const low of deductionResult.lowStocksTriggered) {
      await dispatchCriticalStockAlert({
        restaurantId,
        stockId: low.id,
        stockName: low.name,
        quantity: low.quantity,
        minThreshold: low.minThreshold,
        unit: low.unit,
        supplierName: low.supplierName,
      });
    }
  }

  if (appendedToExisting) {
    broadcastRestaurantEvent(restaurantId, 'order:updated', {
      orderId,
      orderNumber,
      orderType: 'QR_TABLE',
      tableId,
      totalXof: createdTotalXof,
      addedLinesCount: createdLines.length,
    });
    broadcastOrderTrackerEvent(orderId, 'order:updated', {
      orderId,
      status: 'PENDING',
      totalXof: createdTotalXof,
    });
  } else {
    broadcastRestaurantEvent(restaurantId, 'order:created', {
      orderId,
      orderNumber,
      orderType: 'QR_TABLE',
      tableId,
      totalXof: createdTotalXof,
    });
    broadcastRestaurantEvent(restaurantId, 'table:updated', {
      tableId,
      status: 'OCCUPIED',
    });
    await notifyTableAssignedWaiter({
      restaurantId,
      tableId,
      orderId,
      orderNumber,
      eventKind: 'ORDER_CREATED',
      totalXof: createdTotalXof,
      customerName: String(customerName || 'Client table QR').slice(0, 80),
    });
  }

  return {
    deduplicated: false,
    appendedToExisting,
    order: {
      id: orderId,
      orderNumber,
      tableLabel: qrRow.table_label,
      discountXof: createdDiscountXof,
      totalXof: createdTotalXof,
      paidXof: createdPaidXof,
      status: 'PENDING',
      createdAt: now,
      trackingToken: createOrderTrackingToken(orderId, restaurantId),
      items: createdLines,
    },
  };
}

