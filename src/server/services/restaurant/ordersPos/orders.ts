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


export async function getOrders(
  auth: AuthContext,
  query?: {
    page?: unknown;
    limit?: unknown;
    status?: unknown;
    orderType?: unknown;
    tableId?: unknown;
    search?: unknown;
    startDate?: unknown;
    endDate?: unknown;
    sortBy?: unknown;
    sortDir?: unknown;
  },
) {
  const rid = auth.restaurantId!;
  const hasOrdersWrite = auth.permissions.includes('orders:write');
  const hasKitchenWrite = auth.permissions.includes('kitchen:write');
  const isSuperAdmin = auth.permissions.includes('superadmin:all');
  const hasPosOrFinance = auth.permissions.some((p) =>
    ['pos:use', 'pos:pay', 'finance:read'].includes(p),
  );
  const stationScope = resolveAllowedPrepStations(auth.permissions);
  const canSeeAllStations =
    hasOrdersWrite ||
    hasKitchenWrite ||
    isSuperAdmin ||
    hasPosOrFinance ||
    !stationScope.ok;
  const hasContactAndPricing = auth.permissions.some((p) =>
    ['orders:write', 'pos:use', 'pos:pay', 'finance:read', 'superadmin:all'].includes(p),
  );

  const result = await restaurantRepository.findOrdersWithItemsPaginated(rid, {
    page: query?.page !== undefined ? Number(query.page) : undefined,
    limit: query?.limit !== undefined ? Number(query.limit) : undefined,
    status: typeof query?.status === 'string' ? query.status : undefined,
    orderType: typeof query?.orderType === 'string' ? query.orderType : undefined,
    tableId: typeof query?.tableId === 'string' ? query.tableId : undefined,
    search: typeof query?.search === 'string' ? query.search : undefined,
    startDate: parseDateFilter(query?.startDate),
    endDate: parseDateFilter(query?.endDate),
    sortBy: typeof query?.sortBy === 'string' ? query.sortBy : undefined,
    sortDir: query?.sortDir === 'asc' ? 'asc' : 'desc',
    includePhoneSearch: hasContactAndPricing,
  });

  const filteredOrders = result.orders
    .map((order) => {
      const rawItems = Array.isArray(order.items)
        ? (order.items as Array<Record<string, unknown>>)
        : [];
      const stationItems =
        canSeeAllStations || !stationScope.ok
          ? rawItems
          : rawItems.filter((it) => {
              const st: PrepStation = it.station === 'BAR' ? 'BAR' : 'KITCHEN';
              return stationScope.stations.has(st);
            });

      if (!canSeeAllStations && stationItems.length === 0) {
        return null;
      }

      const visibleItems = hasContactAndPricing
        ? stationItems
        : stationItems.map((it) => ({
            ...it,
            unitPriceXof: 0,
            optionsDeltaXof: 0,
            lineTotalXof: 0,
          }));

      if (hasContactAndPricing) {
        return {
          ...order,
          items: visibleItems,
        };
      }

      return {
        ...order,
        customerPhone: '',
        customerEmail: '',
        deliveryAddress: '',
        subtotalXof: 0,
        discountXof: 0,
        taxXof: 0,
        totalXof: 0,
        paidXof: 0,
        deliveryFeeXof: 0,
        items: visibleItems,
      };
    })
    .filter((row): row is NonNullable<typeof row> => row !== null);

  return {
    orders: filteredOrders,
    pagination: result.pagination,
  };
}

export async function createPosOrder(
  auth: AuthContext,
  body: Record<string, unknown>,
  offlineMeta?: { origin: 'pos-queue'; createdAt?: string; localRef?: string },
) {
  const rid = auth.restaurantId!;
  const {
    orderType,
    tableId,
    customerName,
    customerPhone,
    discountXof,
    promoCode,
    loyaltyPointsToUse,
    notes,
    items,
    combos,
    idempotencyKey,
  } = body || {};

  const rawItems = Array.isArray(items) ? items : [];
  const rawCombos = Array.isArray(combos) ? [...combos] : [];
  if (rawItems.length === 0 && rawCombos.length === 0) {
    throw new AppError(
      400,
      'La commande doit contenir au moins un article ou une formule.',
    );
  }

  if (idempotencyKey) {
    const existing = await restaurantRepository.findOrderByIdempotencyKey(
      rid,
      String(idempotencyKey),
    );
    if (existing) {
      return { order: existing, deduplicated: true };
    }
  }

  const resto = await restaurantRepository.findRestaurantTaxAndMode(rid);
  const now = new Date().toISOString();
  const orderId = generateId('ord');

  const txOutcome = await withTransaction(async (trx) => {
    if (idempotencyKey) {
      const existingInTx = await restaurantRepository.findOrderByIdempotencyKey(
        rid,
        String(idempotencyKey),
        trx,
      );
      if (existingInTx) {
        return {
          deduplicatedOrder: existingInTx,
          orderNumber: String(existingInTx.order_number || ''),
          deductionResult: { deductedCount: 0, lowStocksTriggered: [] },
          createdTotalXof: Number(existingInTx.total_xof || 0),
          createdDiscountXof: 0,
          createdLines: [],
        };
      }
    }

    if (tableId) {
      const tbl = await restaurantRepository.findTableById(String(tableId), rid, trx);
      if (!tbl) {
        throw new AppError(404, 'Table introuvable pour cet établissement.');
      }
    }

    const seq = await restaurantRepository.allocateNextSequence(rid, 'order', trx);
    const nextOrderNumber = `CMD-${seq}`;
    const activePromos = await loadActivePromotions(trx, rid);

    let grossXof = 0;
    const lines: Array<{
      id: string;
      menuItemId: string;
      portionId: string | null;
      portionLabel: string | null;
      name: string;
      station: string;
      unitPriceXof: number;
      costPriceXof: number;
      optionsSummary: string;
      optionsDeltaXof: number;
      quantity: number;
      lineTotalXof: number;
      notes: string;
    }> = [];
    const recipeDeductItems: Array<{ menuItemId: string; quantity: number }> = [];

    for (const rawLine of rawItems) {
      const line = rawLine as {
        menuItemId?: unknown;
        comboId?: unknown;
        portionId?: unknown;
        quantity?: unknown;
        optionIds?: unknown;
        notes?: unknown;
      };
      if (line.comboId) {
        rawCombos.push({
          comboId: line.comboId,
          quantity: line.quantity,
          notes: line.notes,
        });
        continue;
      }
      const qty = Math.max(1, Math.min(200, Math.floor(Number(line.quantity) || 1)));
      const menuItem = await restaurantRepository.findMenuItemWithStation(
        String(line.menuItemId),
        rid,
        trx,
      );
      if (!menuItem || !menuItem.available) {
        throw new AppError(400, 'Article indisponible dans le catalogue.');
      }

      const portionRes = resolveItemPortionSelection({
        itemName: String(menuItem.name),
        basePriceXof: Number(menuItem.price_xof),
        baseCostPriceXof: Number(menuItem.cost_price_xof || 0),
        categoryId: String(menuItem.category_id),
        portionsJson: menuItem.portions_json,
        selectedPortionId:
          typeof line.portionId === 'string' ? line.portionId : null,
        promotions: activePromos,
      });

      const reqOptIds: string[] = Array.isArray(line.optionIds)
        ? line.optionIds.map(String)
        : [];
      const { optionsSummary, optionsDeltaXof } = resolveItemOptionsSelection({
        itemName: String(menuItem.name),
        legacyOptionsJson: menuItem.options_json,
        optionGroupsJson: menuItem.option_groups_json,
        selectedOptionIds: reqOptIds,
      });

      const unit = portionRes.effectiveUnitPriceXof;
      const costSnapshot = portionRes.costPriceXof;
      const lineTotal = (unit + optionsDeltaXof) * qty;
      grossXof += lineTotal;

      const baseDisplayName = portionRes.portionLabel
        ? `${String(menuItem.name)} · ${portionRes.portionLabel}`
        : String(menuItem.name);

      lines.push({
        id: generateId('oi'),
        menuItemId: String(menuItem.id),
        portionId: portionRes.portionId,
        portionLabel: portionRes.portionLabel,
        name: portionRes.promoLabel
          ? `${baseDisplayName} (${portionRes.promoLabel})`
          : baseDisplayName,
        station: String(menuItem.station || 'KITCHEN'),
        unitPriceXof: unit,
        costPriceXof: costSnapshot,
        optionsSummary,
        optionsDeltaXof,
        quantity: qty,
        lineTotalXof: lineTotal,
        notes: String(line.notes || '').slice(0, 200),
      });
      recipeDeductItems.push({
        menuItemId: String(menuItem.id),
        quantity: roundStockQty(qty * portionRes.stockMultiplier),
      });
    }

    if (rawCombos.length > 0) {
      const fallbackItem = (await trx('menu_items')
        .select('id')
        .where('restaurant_id', rid)
        .first()) as { id: string } | undefined;

      for (const rawCombo of rawCombos) {
        const cObj = (rawCombo || {}) as {
          comboId?: unknown;
          quantity?: unknown;
          notes?: unknown;
        };
        const combo = await operationsRepository.findComboById(
          String(cObj.comboId || ''),
          rid,
          trx,
        );
        if (!combo || !combo.active) {
          throw new AppError(400, 'Formule indisponible.');
        }
        const qty = Math.max(1, Math.min(50, Math.floor(Number(cObj.quantity || 1))));
        const linkedMenuItemId =
          combo.items.find((ci) => ci.menuItemId)?.menuItemId || fallbackItem?.id;
        if (!linkedMenuItemId) {
          throw new AppError(
            400,
            'La formule doit être rattachée à au moins un plat du catalogue.',
          );
        }
        const lineTotal = combo.priceXof * qty;
        grossXof += lineTotal;
        lines.push({
          id: generateId('oi'),
          menuItemId: linkedMenuItemId,
          portionId: null,
          portionLabel: null,
          name: `Formule · ${combo.name}`,
          station: 'KITCHEN',
          unitPriceXof: combo.priceXof,
          costPriceXof: 0,
          optionsSummary: combo.items
            .map((ci) => `${ci.quantity}x ${ci.label}`)
            .join(' + '),
          optionsDeltaXof: 0,
          quantity: qty,
          lineTotalXof: lineTotal,
          notes: String(cObj.notes || '').slice(0, 200),
        });
        for (const ci of combo.items) {
          if (ci.menuItemId) {
            recipeDeductItems.push({
              menuItemId: ci.menuItemId,
              quantity: ci.quantity * qty,
            });
          }
        }
      }
    }

    const promoLoyalty = await applyOrderPromoAndLoyaltyDiscounts({
      kx: trx,
      restaurantId: rid,
      grossXof,
      manualDiscountXof: Number(discountXof || 0),
      promoCode: promoCode ? String(promoCode) : undefined,
      customerPhone: customerPhone ? String(customerPhone) : undefined,
      loyaltyPointsToUse: Number(loyaltyPointsToUse || 0),
      orderId,
      orderNumber: nextOrderNumber,
      nowIso: now,
      deferLoyaltyTransaction: true,
    });

    const discount = promoLoyalty.discountXof;
    const totalXof = Math.max(0, grossXof - discount);
    const taxRate = Number(resto?.tax_rate_percent || 18);
    const subtotalXof = Math.round(totalXof / (1 + taxRate / 100));
    const taxXof = totalXof - subtotalXof;

    const resolvedOrderType =
      orderType === 'TAKEAWAY' ||
      orderType === 'DELIVERY' ||
      orderType === 'CLICK_COLLECT'
        ? orderType
        : 'DINE_IN';

    await restaurantRepository.insertPosOrder(
      {
        orderId,
        rid,
        orderNumber: nextOrderNumber,
        orderType: resolvedOrderType,
        tableId: tableId ? String(tableId) : null,
        customerName: String(customerName || 'Client sur place').slice(0, 80),
        customerPhone: String(customerPhone || '').slice(0, 30),
        promoCode: promoLoyalty.appliedPromoCode,
        loyaltyPointsUsed: promoLoyalty.loyaltyPointsUsed,
        subtotalXof,
        discountXof: discount,
        taxXof,
        totalXof,
        notes: String(notes || '').slice(0, 300),
        idempotencyKey: idempotencyKey ? String(idempotencyKey) : null,
        userId: auth.userId,
        now,
        lines,
      },
      trx,
    );

    await insertDeferredLoyaltyTransaction({
      kx: trx,
      restaurantId: rid,
      loyaltyCustomerId: promoLoyalty.loyaltyCustomerId,
      loyaltyPointsUsed: promoLoyalty.loyaltyPointsUsed,
      orderId,
      orderNumber: nextOrderNumber,
      nowIso: now,
    });

    const deducted = await restaurantRepository.deductStocksForOrderItems(
      {
        rid,
        orderId,
        orderNumber: nextOrderNumber,
        items: recipeDeductItems,
        userId: auth.userId,
        now,
      },
      trx,
    );

    const sellableDeducted = await restaurantRepository.deductSellableMenuStocks(
      {
        rid,
        orderId,
        orderNumber: nextOrderNumber,
        items: recipeDeductItems,
        userId: auth.userId,
        now,
      },
      trx,
    );

    if (offlineMeta?.origin === 'pos-queue') {
      await recordAudit(trx, {
        actorUserId: auth.userId,
        actorEmail: auth.email,
        actorRole: auth.role,
        restaurantId: rid,
        action: 'OFFLINE_ORDER_SYNCED',
        targetType: 'ORDER',
        targetId: orderId,
        details: `${nextOrderNumber} (${totalXof} FCFA) · Ref locale=${offlineMeta.localRef || 'N/A'} · Créée hors-ligne=${offlineMeta.createdAt || now}`,
      });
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

    return {
      deduplicatedOrder: null as Record<string, unknown> | null,
      orderNumber: nextOrderNumber,
      deductionResult: {
        deductedCount: deducted.deductedCount + sellableDeducted.deductedCount,
        lowStocksTriggered: [
          ...deducted.lowStocksTriggered,
          ...sellableDeducted.lowStocksTriggered,
        ],
      },
      createdTotalXof: totalXof,
      createdDiscountXof: discount,
      createdLines: lines,
    };
  });

  if (txOutcome.deduplicatedOrder) {
    return { order: txOutcome.deduplicatedOrder, deduplicated: true };
  }

  const {
    orderNumber,
    deductionResult,
    createdTotalXof,
    createdDiscountXof,
    createdLines,
  } = txOutcome;

  if (deductionResult.deductedCount > 0) {
    broadcastRestaurantEvent(rid, 'stock:updated', {
      orderId,
      orderNumber,
      deductedCount: deductionResult.deductedCount,
    });
    for (const low of deductionResult.lowStocksTriggered) {
      await dispatchCriticalStockAlert({
        restaurantId: rid,
        auth,
        stockId: low.id,
        stockName: low.name,
        quantity: low.quantity,
        minThreshold: low.minThreshold,
        unit: low.unit,
        supplierName: low.supplierName,
      });
    }
  }

  const resolvedTableId = tableId ? String(tableId) : null;
  const resolvedCustomer = String(customerName || 'Client sur place').slice(0, 80);

  broadcastRestaurantEvent(rid, 'order:created', {
    orderId,
    orderNumber,
    tableId: resolvedTableId,
    totalXof: createdTotalXof,
  });

  if (resolvedTableId || orderType === 'DINE_IN') {
    await notifyTableAssignedWaiter({
      restaurantId: rid,
      tableId: resolvedTableId,
      orderId,
      orderNumber,
      eventKind: 'ORDER_CREATED',
      totalXof: createdTotalXof,
      customerName: resolvedCustomer,
    });
  }

  return {
    deduplicated: false,
    order: {
      id: orderId,
      orderNumber,
      discountXof: createdDiscountXof,
      totalXof: createdTotalXof,
      status: 'PENDING',
      items: createdLines,
    },
  };
}

export async function updateOrderPrepStatus(
  auth: AuthContext,
  orderId: string,
  prepStatusRaw: unknown,
  stationRaw?: unknown,
) {
  const rid = auth.restaurantId!;
  const stationScope = resolveAllowedPrepStations(auth.permissions, stationRaw);
  if (!stationScope.ok) {
    const scopeError = 'error' in stationScope ? stationScope.error : 'NO_PERMISSION';
    if (scopeError === 'INVALID_STATION') {
      throw new AppError(400, 'Poste de préparation invalide.');
    }
    if (scopeError === 'STATION_FORBIDDEN') {
      throw new AppError(403, 'Vous n’êtes pas autorisé à modifier ce poste.');
    }
    throw new AppError(403, 'Permission cuisine/bar insuffisante.');
  }

  const nextPrepStatus = String(prepStatusRaw || '') as PrepStatus;
  if (!['PREPARING', 'READY', 'SERVED'].includes(nextPrepStatus)) {
    throw new AppError(400, 'Statut de préparation invalide.');
  }

  const effectiveStations = stationScope.stations;

  const txResult = await withTransaction(async (trx) => {
    const foundOrder = await restaurantRepository.findOrderForUpdate(orderId, rid, trx);
    if (!foundOrder) {
      throw new AppError(404, 'Commande introuvable.');
    }
    if (foundOrder.status === 'CANCELLED') {
      throw new AppError(409, 'Une commande annulée ne peut plus être modifiée.');
    }
    if (foundOrder.status === 'PAID') {
      throw new AppError(409, 'Une commande réglée ne peut plus changer de statut.');
    }

    const items = await restaurantRepository.findOrderItemsForPrep(orderId, trx);
    const prepLines = items.map((l) => ({
      id: l.id,
      station: (l.station === 'BAR' ? 'BAR' : 'KITCHEN') as PrepStation,
      prepStatus: (l.prep_status || 'PENDING') as PrepStatus,
    }));
    const eligible = selectEligiblePrepLines(prepLines, effectiveStations, nextPrepStatus);
    if (eligible.length === 0) {
      throw new AppError(
        409,
        'Aucune ligne éligible à cette étape de préparation pour votre poste.',
      );
    }

    const changedIds = eligible.map((l) => l.id);
    await restaurantRepository.updateOrderItemsPrepStatusByIds(
      orderId,
      changedIds,
      nextPrepStatus,
      trx,
    );

    const changedSet = new Set(changedIds);
    const updatedStatuses = prepLines.map((l) =>
      changedSet.has(l.id) ? nextPrepStatus : l.prepStatus,
    );
    const nextOrderStatus = aggregatePrepStatus(updatedStatuses);
    if (nextOrderStatus !== foundOrder.status) {
      await restaurantRepository.updateOrderStatusOnly(orderId, rid, nextOrderStatus, trx);
    }

    await recordAudit(trx, {
      actorUserId: auth.userId,
      actorEmail: auth.email,
      actorRole: auth.role,
      restaurantId: rid,
      action: 'ORDER_PREP_UPDATED',
      targetType: 'ORDER',
      targetId: orderId,
      details: `${Array.from(effectiveStations).join(',')} -> ${nextPrepStatus} (${changedIds.length} ligne(s), statut=${nextOrderStatus})`,
    });

    return {
      changedCount: changedIds.length,
      orderStatus: nextOrderStatus,
      previousOrderStatus: foundOrder.status,
      tableId: foundOrder.table_id,
    };
  });

  broadcastRestaurantEvent(rid, 'order:updated', {
    orderId,
    status: txResult.orderStatus,
  });
  broadcastOrderTrackerEvent(orderId, 'order:updated', {
    orderId,
    status: txResult.orderStatus,
  });

  if (
    txResult.orderStatus === 'READY' &&
    txResult.previousOrderStatus !== 'READY' &&
    txResult.tableId
  ) {
    await notifyTableAssignedWaiter({
      restaurantId: rid,
      tableId: txResult.tableId,
      orderId,
      eventKind: 'ORDER_READY',
    });
  }

  return {
    ok: true,
    orderId,
    changedCount: txResult.changedCount,
    orderStatus: txResult.orderStatus,
  };
}

export async function updateOrderItemPrepStatus(
  auth: AuthContext,
  orderId: string,
  itemId: string,
  prepStatusRaw: unknown,
) {
  const rid = auth.restaurantId!;
  const stationScope = resolveAllowedPrepStations(auth.permissions);
  if (!stationScope.ok) {
    throw new AppError(403, 'Permission cuisine/bar insuffisante.');
  }

  const nextPrepStatus = String(prepStatusRaw || '') as PrepStatus;
  if (!['PREPARING', 'READY', 'SERVED'].includes(nextPrepStatus)) {
    throw new AppError(400, 'Statut de préparation invalide.');
  }

  const txResult = await withTransaction(async (trx) => {
    const foundOrder = await restaurantRepository.findOrderForUpdate(orderId, rid, trx);
    if (!foundOrder) {
      throw new AppError(404, 'Commande introuvable.');
    }
    if (foundOrder.status === 'CANCELLED') {
      throw new AppError(409, 'Une commande annulée ne peut plus être modifiée.');
    }
    if (foundOrder.status === 'PAID') {
      throw new AppError(409, 'Une commande réglée ne peut plus changer de statut.');
    }

    const items = await restaurantRepository.findOrderItemsForPrep(orderId, trx);
    const targetItem = items.find((l) => l.id === itemId);
    if (!targetItem) {
      throw new AppError(404, 'Article de commande introuvable.');
    }

    const itemStation: PrepStation = targetItem.station === 'BAR' ? 'BAR' : 'KITCHEN';
    if (!stationScope.stations.has(itemStation)) {
      throw new AppError(403, 'Vous n’êtes pas autorisé à modifier ce poste.');
    }

    const currentPrepStatus = (targetItem.prep_status || 'PENDING') as PrepStatus;
    if (!isNextPrepStep(currentPrepStatus, nextPrepStatus)) {
      throw new AppError(
        409,
        `Transition impossible pour cet article (${currentPrepStatus} -> ${nextPrepStatus}).`,
      );
    }

    await restaurantRepository.updateOrderItemsPrepStatusByIds(
      orderId,
      [itemId],
      nextPrepStatus,
      trx,
    );

    const updatedStatuses = items.map((l) =>
      l.id === itemId ? nextPrepStatus : ((l.prep_status || 'PENDING') as PrepStatus),
    );
    const nextOrderStatus = aggregatePrepStatus(updatedStatuses);
    if (nextOrderStatus !== foundOrder.status) {
      await restaurantRepository.updateOrderStatusOnly(orderId, rid, nextOrderStatus, trx);
    }

    await recordAudit(trx, {
      actorUserId: auth.userId,
      actorEmail: auth.email,
      actorRole: auth.role,
      restaurantId: rid,
      action: 'ORDER_ITEM_PREP_UPDATED',
      targetType: 'ORDER_ITEM',
      targetId: itemId,
      details: `${orderId} · ${itemStation}: ${targetItem.prep_status} -> ${nextPrepStatus} (statut=${nextOrderStatus})`,
    });

    return {
      orderStatus: nextOrderStatus,
      previousOrderStatus: foundOrder.status,
      tableId: foundOrder.table_id,
    };
  });

  broadcastRestaurantEvent(rid, 'order:updated', {
    orderId,
    status: txResult.orderStatus,
  });
  broadcastOrderTrackerEvent(orderId, 'order:updated', {
    orderId,
    status: txResult.orderStatus,
  });

  if (
    txResult.orderStatus === 'READY' &&
    txResult.previousOrderStatus !== 'READY' &&
    txResult.tableId
  ) {
    await notifyTableAssignedWaiter({
      restaurantId: rid,
      tableId: txResult.tableId,
      orderId,
      eventKind: 'ORDER_READY',
    });
  }

  return {
    ok: true,
    orderId,
    itemId,
    prepStatus: nextPrepStatus,
    changedCount: 1,
    orderStatus: txResult.orderStatus,
  };
}

export async function updateOrderStatus(
  auth: AuthContext,
  orderId: string,
  status: unknown,
) {
  const rid = auth.restaurantId!;
  const valid = ['PENDING', 'IN_PREPARATION', 'READY', 'SERVED', 'CANCELLED'];
  if (!valid.includes(String(status))) {
    throw new AppError(400, 'Statut de commande invalide.');
  }

  const nextStatus = String(status);
  const hasOrdersWrite = auth.permissions.includes('orders:write');
  const hasKitchenWrite =
    auth.permissions.includes('kitchen:write') ||
    auth.permissions.includes('kitchen:write:KITCHEN') ||
    auth.permissions.includes('kitchen:write:BAR');
  if (!hasOrdersWrite && !hasKitchenWrite) {
    throw new AppError(403, 'Permission insuffisante.');
  }
  if (!hasOrdersWrite && !['IN_PREPARATION', 'READY', 'SERVED'].includes(nextStatus)) {
    throw new AppError(
      403,
      'La cuisine peut uniquement faire avancer la préparation (en préparation, prête ou servie).',
    );
  }

  const { existingOrder, restoredCount } = await withTransaction(async (trx) => {
    const foundOrder = await restaurantRepository.findOrderForUpdate(orderId, rid, trx);
    if (!foundOrder) {
      throw new AppError(404, 'Commande introuvable.');
    }

    if (foundOrder.status === 'CANCELLED') {
      throw new AppError(409, 'Une commande annulée ne peut plus être modifiée.');
    }
    if (foundOrder.status === 'PAID') {
      throw new AppError(
        409,
        'Une commande réglée ne peut plus changer de statut ; utilisez le remboursement si nécessaire.',
      );
    }
    const progress: Record<string, number> = {
      PENDING: 0,
      IN_PREPARATION: 1,
      READY: 2,
      SERVED: 3,
    };
    if (
      nextStatus !== 'CANCELLED' &&
      (progress[foundOrder.status] === undefined ||
        progress[nextStatus] < progress[foundOrder.status])
    ) {
      throw new AppError(409, 'Une commande ne peut pas revenir à une étape précédente.');
    }
    if (nextStatus === 'CANCELLED' && foundOrder.status === 'SERVED') {
      throw new AppError(409, 'Une commande déjà servie ne peut plus être annulée.');
    }
    if (nextStatus === 'CANCELLED' && Number(foundOrder.paid_xof) > 0) {
      throw new AppError(
        409,
        'Impossible d’annuler une commande ayant reçu un paiement ; remboursez d’abord tous les paiements encaissés.',
      );
    }
    if (
      nextStatus === 'CANCELLED' &&
      (await restaurantRepository.hasPendingOrderPayments(orderId, rid, trx))
    ) {
      throw new AppError(
        409,
        'Un paiement en ligne est encore en attente de confirmation. Attendez son résultat avant d’annuler la commande.',
      );
    }

    await restaurantRepository.updateOrderAndPrepStatus(
      orderId,
      rid,
      String(status),
      foundOrder.table_id,
      trx,
    );

    let stockRestoredCount = 0;
    if (nextStatus === 'CANCELLED' && foundOrder.status === 'PENDING') {
      const res = await restaurantRepository.restoreStocksForCancelledOrder(
        {
          rid,
          orderId,
          orderNumber: foundOrder.order_number,
          userId: auth.userId,
          now: new Date().toISOString(),
        },
        trx,
      );
      const sellableRes =
        await restaurantRepository.restoreSellableMenuStocksForCancelledOrder(
          {
            rid,
            orderId,
            now: new Date().toISOString(),
          },
          trx,
        );
      stockRestoredCount = res.restoredCount + sellableRes.restoredCount;
    }

    if (nextStatus === 'CANCELLED') {
      await reverseOrderPromoAndLoyaltyDiscounts({
        kx: trx,
        restaurantId: rid,
        orderId,
        orderNumber: foundOrder.order_number,
        promoCode: foundOrder.promo_code,
        nowIso: new Date().toISOString(),
      });
      await reverseAccountingEntriesBySourceTx(
        trx,
        rid,
        auth.userId,
        ['ORDER'],
        orderId,
      );
    }

    await recordAudit(trx, {
      actorUserId: auth.userId,
      actorEmail: auth.email,
      actorRole: auth.role,
      restaurantId: rid,
      action: nextStatus === 'CANCELLED' ? 'ORDER_CANCELLED' : 'ORDER_STATUS_UPDATED',
      targetType: 'ORDER',
      targetId: orderId,
      details: `${foundOrder.status} -> ${nextStatus}; stockRestored=${stockRestoredCount}`,
    });

    return { existingOrder: foundOrder, restoredCount: stockRestoredCount };
  });

  broadcastRestaurantEvent(rid, 'order:updated', { orderId, status });
  broadcastOrderTrackerEvent(orderId, 'order:updated', { orderId, status });
  if (restoredCount > 0) {
    broadcastRestaurantEvent(rid, 'stock:updated', { orderId, restoredCount });
    broadcastRestaurantEvent(rid, 'menu:updated', { orderId });
  }

  if (status === 'READY' && existingOrder.table_id) {
    await notifyTableAssignedWaiter({
      restaurantId: rid,
      tableId: existingOrder.table_id,
      orderId,
      eventKind: 'ORDER_READY',
    });
  }
}

