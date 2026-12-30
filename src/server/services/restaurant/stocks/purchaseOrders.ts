import { generateId, getKnex, withTransaction } from '../../../db.ts';
import { type AuthContext, recordAudit } from '../../../auth.ts';
import { broadcastRestaurantEvent } from '../../../ws.ts';
import { restaurantRepository } from '../../../repositories/restaurantRepository.ts';
import { AppError } from '../../errors.ts';
import {
  isEnvSmtpConfigured,
  sendCriticalStockAlertEmail,
  sendCriticalStockSummaryEmail,
  sendSmtpTestEmail,
} from '../../mailer.ts';
import { isDisallowedInternalHost } from '../../printerRelay.ts';
import { convertStockUnit, roundStockQty } from '../../../../shared/stockUnits.ts';
import { normalizeRawCategoryName } from '../../../../shared/stockCategories.ts';
import { assertTenantId } from '../shared.ts';
import { enqueueFailedEmail } from '../../emailQueueService.ts';
import { autoPostOperationalSourceInTx } from '../accountingService.ts';
import { resolveStockAlertRecipients } from './shared.ts';
import { dispatchCriticalStockAlert } from './categoriesAndAlerts.ts';

export async function getPurchaseOrders(rid: string) {
  assertTenantId(rid);
  return restaurantRepository.findPurchaseOrders(rid);
}

export async function createPurchaseOrder(
  auth: AuthContext,
  body: Record<string, unknown>,
) {
  const rid = auth.restaurantId!;
  const { supplierId, supplierName, notes, expectedDate, dueDate, status, items } = body || {};
  if (typeof supplierName !== 'string' || supplierName.trim().length < 2) {
    throw new AppError(400, 'Nom du fournisseur requis.');
  }
  if (!Array.isArray(items) || items.length === 0) {
    throw new AppError(400, 'Ajoutez au moins une ligne au bon de commande.');
  }

  const initialStatus = status === 'ORDERED' ? 'ORDERED' : 'DRAFT';

  return withTransaction(async (trx) => {
    const cleanItems: Array<{
      id: string;
      stockId: string;
      stockName: string;
      unit: string;
      quantity: number;
      unitCostXof: number;
      lineTotalXof: number;
    }> = [];
    let totalCostXof = 0;

    for (const raw of items) {
      const row = (raw || {}) as {
        stockId?: unknown;
        quantity?: unknown;
        unitCostXof?: unknown;
      };
      const stockId = typeof row.stockId === 'string' ? row.stockId.trim() : '';
      const rawQty = Number(row.quantity);
      if (!stockId || !Number.isFinite(rawQty) || rawQty <= 0) {
        throw new AppError(400, 'La quantité de réapprovisionnement doit être strictement positive.');
      }
      const qty = roundStockQty(rawQty);
      const stock = await restaurantRepository.findStockById(stockId, rid, trx);
      if (!stock) {
        throw new AppError(404, 'Ingrédient introuvable pour ce bon de commande.');
      }
      const unitCost =
        row.unitCostXof !== undefined && Number.isFinite(Number(row.unitCostXof))
          ? Math.max(0, Math.round(Number(row.unitCostXof)))
          : Number(stock.unit_cost_xof || 0);
      const lineTotal = Math.round(qty * unitCost);
      totalCostXof += lineTotal;
      cleanItems.push({
        id: generateId('poi'),
        stockId: stock.id,
        stockName: stock.name,
        unit: stock.unit,
        quantity: qty,
        unitCostXof: unitCost,
        lineTotalXof: lineTotal,
      });
    }

    let resolvedSupplierId: string | null =
      typeof supplierId === 'string' && supplierId.trim() ? supplierId.trim() : null;
    let termsDays: number | null = null;
    if (resolvedSupplierId) {
      const sup = (await trx('suppliers')
        .select('id', 'payment_terms_days')
        .where({ id: resolvedSupplierId, restaurant_id: rid })
        .first()) as { id: string; payment_terms_days: number } | undefined;
      if (!sup) {
        throw new AppError(404, 'Fournisseur introuvable.');
      }
      termsDays = Number(sup.payment_terms_days || 0);
    } else {
      const matchedSup = (await trx('suppliers')
        .select('id', 'payment_terms_days')
        .where('restaurant_id', rid)
        .whereRaw('lower(trim(name)) = lower(trim(?))', [supplierName.trim()])
        .first()) as { id: string; payment_terms_days: number } | undefined;
      if (matchedSup) {
        resolvedSupplierId = matchedSup.id;
        termsDays = Number(matchedSup.payment_terms_days || 0);
      }
    }
    if (termsDays === null) {
      const rSettings = (await trx('restaurants')
        .select('default_supplier_terms_days')
        .where('id', rid)
        .first()) as { default_supplier_terms_days?: number } | undefined;
      termsDays = Number(rSettings?.default_supplier_terms_days ?? 15);
    }

    const resolvedDueDate =
      typeof dueDate === 'string' && dueDate.trim()
        ? dueDate.trim()
        : termsDays > 0
          ? new Date(Date.now() + termsDays * 86_400_000).toISOString().slice(0, 10)
          : new Date().toISOString().slice(0, 10);

    const poId = generateId('po');
    const seq = await restaurantRepository.allocateNextSequence(rid, 'purchaseOrder', trx);
    const poNumber = `PO-${seq}`;
    const now = new Date().toISOString();

    await restaurantRepository.insertPurchaseOrder(
      {
        id: poId,
        rid,
        poNumber,
        supplierId: resolvedSupplierId,
        supplierName: supplierName.trim(),
        status: initialStatus,
        totalCostXof,
        dueDate: resolvedDueDate,
        notes: String(notes || '').trim(),
        expectedDate:
          typeof expectedDate === 'string' && expectedDate.trim()
            ? expectedDate.trim()
            : null,
        userId: auth.userId,
        now,
        items: cleanItems,
      },
      trx,
    );

    await recordAudit(trx, {
      actorUserId: auth.userId,
      actorEmail: auth.email,
      actorRole: auth.role,
      restaurantId: rid,
      action: 'PURCHASE_ORDER_CREATED',
      targetType: 'PURCHASE_ORDER',
      targetId: poId,
      details: `${poNumber} · ${supplierName.trim()} (${totalCostXof} FCFA)`,
    });

    return { id: poId, poNumber, totalCostXof, status: initialStatus, supplierId: resolvedSupplierId };
  });
}

export async function updatePurchaseOrderStatus(
  auth: AuthContext,
  poId: string,
  status: unknown,
) {
  const rid = auth.restaurantId!;
  const validStatuses = ['ORDERED', 'RECEIVED', 'CANCELLED'];
  if (!validStatuses.includes(String(status))) {
    throw new AppError(400, 'Statut de bon de commande invalide.');
  }

  const nextStatus = String(status);
  const now = new Date().toISOString();

  await withTransaction(async (trx) => {
    const found = await restaurantRepository.findPurchaseOrderById(poId, rid, trx);
    if (!found) {
      throw new AppError(404, 'Bon de commande introuvable.');
    }
    if (found.po.status === 'RECEIVED' || found.po.status === 'CANCELLED') {
      throw new AppError(409, 'Ce bon de commande est déjà clôturé.');
    }

    const updatedCount = await restaurantRepository.updatePurchaseOrderStatus(
      poId,
      rid,
      nextStatus,
      nextStatus === 'RECEIVED' ? now : null,
      trx,
    );
    if (updatedCount === 0) {
      throw new AppError(409, 'Ce bon de commande est déjà clôturé.');
    }

    if (nextStatus === 'RECEIVED') {
      const sortedIds = found.items.map((it) => it.stock_id);
      const stockMap = await restaurantRepository.findStocksForUpdate(sortedIds, rid, trx);
      for (const item of found.items) {
        const stock = stockMap.get(item.stock_id);
        if (!stock) {
          throw new AppError(
            409,
            `Ingrédient « ${item.stock_name} » introuvable pour la réception du bon ${found.po.po_number}.`,
          );
        }
        const qtyDelta = roundStockQty(Number(item.quantity));
        const nextQty = roundStockQty(Number(stock.quantity) + qtyDelta);
        stock.quantity = nextQty;
        await restaurantRepository.applyStockMovement(
          {
            rid,
            stockId: stock.id,
            nextQty,
            movementType: 'PURCHASE',
            delta: qtyDelta,
            reason: `Réception bon ${found.po.po_number} (${found.po.supplier_name})`,
            userId: auth.userId,
            unitCostXof: item.unit_cost_xof,
          },
          trx,
        );
      }

      const poCost = Math.round(Number(found.po.total_cost_xof || 0));
      if (poCost > 0) {
        await restaurantRepository.createPurchaseOrderExpenseIfMissing(
          {
            rid,
            purchaseOrderId: poId,
            poNumber: found.po.po_number,
            supplierId: found.po.supplier_id,
            supplierName: found.po.supplier_name,
            amountXof: poCost,
            expenseDate: now,
          },
          trx,
        );
        await autoPostOperationalSourceInTx(
          {
            rid,
            actorUserId: auth.userId,
            sourceType: 'PURCHASE_ORDER',
            sourceId: poId,
          },
          trx,
        );
      }
    }

    await recordAudit(trx, {
      actorUserId: auth.userId,
      actorEmail: auth.email,
      actorRole: auth.role,
      restaurantId: rid,
      action: `PURCHASE_ORDER_${nextStatus}`,
      targetType: 'PURCHASE_ORDER',
      targetId: poId,
      details: `${found.po.po_number} -> ${nextStatus}`,
    });
  });

  if (nextStatus === 'RECEIVED') {
    broadcastRestaurantEvent(rid, 'stock:updated', { poId });
    broadcastRestaurantEvent(rid, 'menu:updated', { poId });
    broadcastRestaurantEvent(rid, 'finance:updated', { poId });
  }
}

