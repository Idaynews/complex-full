import type { Knex } from 'knex';
import { generateId } from '../../../db.ts';
import { getDbClientType } from '../../../knex.ts';
import { decryptSecret, encryptSecret } from '../../../secrets.ts';
import {
  convertStockUnit,
  roundStockQty,
  type StockOutPolicy,
} from '../../../../shared/stockUnits.ts';
import {
  DEFAULT_RAW_BULK_CATEGORIES,
  normalizeRawCategoryName,
} from '../../../../shared/stockCategories.ts';
import type {
  NotificationOrderDetails,
  NotificationOrderDetailsItem,
} from '../../../../types/index.ts';
import { BaseRepository } from '../../BaseRepository.ts';
import { StocksAlertsBaseRepository } from './stocksRepo.ts';

export class PurchaseOrdersAlertsBaseRepository extends StocksAlertsBaseRepository {
  async findPurchaseOrders(rid: string, trx?: Knex | Knex.Transaction) {
    const conn = this.kx(trx);
    const orders = (await conn('purchase_orders')
      .select(
        'id',
        'restaurant_id as restaurantId',
        'po_number as poNumber',
        'supplier_id as supplierId',
        'supplier_name as supplierName',
        'status',
        'total_cost_xof as totalCostXof',
        conn.raw('COALESCE(paid_amount_xof, 0) as "paidAmountXof"'),
        conn.raw("COALESCE(payment_status, 'UNPAID') as \"paymentStatus\""),
        'due_date as dueDate',
        'notes',
        'expected_date as expectedDate',
        'received_at as receivedAt',
        'created_at as createdAt',
        'updated_at as updatedAt',
      )
      .where('restaurant_id', rid)
      .orderBy('created_at', 'desc')) as Array<Record<string, unknown>>;

    if (orders.length === 0) return [];

    const poIds = orders.map((po) => String(po.id));
    const allItems = (await conn('purchase_order_items')
      .select(
        'id',
        'purchase_order_id as purchaseOrderId',
        'stock_id as stockId',
        'stock_name as stockName',
        'unit',
        'quantity',
        'unit_cost_xof as unitCostXof',
        'line_total_xof as lineTotalXof',
      )
      .whereIn('purchase_order_id', poIds)) as Array<Record<string, unknown>>;

    const itemsByPo = new Map<string, Array<Record<string, unknown>>>();
    for (const item of allItems) {
      const pid = String(item.purchaseOrderId);
      const list = itemsByPo.get(pid) || [];
      list.push(item);
      itemsByPo.set(pid, list);
    }

    return orders.map((po) => ({
      ...po,
      items: itemsByPo.get(String(po.id)) || [],
    }));
  }

  async countPurchaseOrders(
    rid: string,
    trx?: Knex | Knex.Transaction,
  ): Promise<number> {
    const row = (await this.kx(trx)('purchase_orders')
      .where('restaurant_id', rid)
      .count<{ c: number | string }>('* as c')
      .first());
    return Number(row?.c || 0);
  }

  async insertPurchaseOrder(
    params: {
      id: string;
      rid: string;
      poNumber: string;
      supplierId?: string | null;
      supplierName: string;
      status: string;
      totalCostXof: number;
      dueDate?: string | null;
      notes: string;
      expectedDate: string | null;
      userId: string;
      now: string;
      items: Array<{
        id: string;
        stockId: string;
        stockName: string;
        unit: string;
        quantity: number;
        unitCostXof: number;
        lineTotalXof: number;
      }>;
    },
    trx?: Knex | Knex.Transaction,
  ) {
    const conn = this.kx(trx);
    await conn('purchase_orders').insert({
      id: params.id,
      restaurant_id: params.rid,
      po_number: params.poNumber,
      supplier_id: params.supplierId ?? null,
      supplier_name: params.supplierName,
      status: params.status,
      total_cost_xof: params.totalCostXof,
      paid_amount_xof: 0,
      payment_status: 'UNPAID',
      due_date: params.dueDate ?? null,
      notes: params.notes,
      expected_date: params.expectedDate,
      created_by_user_id: params.userId,
      created_at: params.now,
      updated_at: params.now,
    });

    if (params.items.length > 0) {
      await conn('purchase_order_items').insert(
        params.items.map((item) => ({
          id: item.id,
          purchase_order_id: params.id,
          stock_id: item.stockId,
          stock_name: item.stockName,
          unit: item.unit,
          quantity: item.quantity,
          unit_cost_xof: item.unitCostXof,
          line_total_xof: item.lineTotalXof,
        })),
      );
    }
  }

  async findPurchaseOrderById(
    poId: string,
    rid: string,
    trx?: Knex | Knex.Transaction,
  ) {
    const conn = this.kx(trx);
    const qb = conn('purchase_orders')
      .select('id', 'po_number', 'supplier_id', 'supplier_name', 'status', 'total_cost_xof')
      .where({ id: poId, restaurant_id: rid });
    if (trx && getDbClientType(conn) === 'pg') {
      qb.forUpdate();
    }
    const po = (await qb.first()) as
      | {
          id: string;
          po_number: string;
          supplier_id: string | null;
          supplier_name: string;
          status: string;
          total_cost_xof: number;
        }
      | undefined;
    if (!po) return undefined;
    const items = (await conn('purchase_order_items')
      .select(
        'id',
        'stock_id',
        'stock_name',
        'unit',
        'quantity',
        'unit_cost_xof',
        'line_total_xof',
      )
      .where('purchase_order_id', poId)
      .orderBy('stock_id', 'asc')) as Array<{
      id: string;
      stock_id: string;
      stock_name: string;
      unit: string;
      quantity: number;
      unit_cost_xof: number;
      line_total_xof: number;
    }>;
    return { po, items };
  }

  async updatePurchaseOrderStatus(
    poId: string,
    rid: string,
    status: string,
    receivedAt?: string | null,
    trx?: Knex | Knex.Transaction,
  ) {
    const conn = this.kx(trx);
    const now = new Date().toISOString();
    const updatedCount = await conn('purchase_orders')
      .where({ id: poId, restaurant_id: rid })
      .whereNotIn('status', ['RECEIVED', 'CANCELLED'])
      .update({
        status,
        received_at: conn.raw('COALESCE(?, received_at)', [receivedAt ?? null]),
        updated_at: now,
      });
    return updatedCount;
  }

  async applyStockMovement(
    params: {
      rid: string;
      stockId: string;
      nextQty: number;
      movementType: string;
      delta: number;
      reason: string;
      userId: string;
      unitCostXof?: number;
      controlSessionId?: string | null;
    },
    trx?: Knex | Knex.Transaction,
  ) {
    const conn = this.kx(trx);
    const now = new Date().toISOString();
    if (params.unitCostXof !== undefined && params.unitCostXof > 0) {
      await conn('stocks')
        .where({ id: params.stockId, restaurant_id: params.rid })
        .update({
          quantity: params.nextQty,
          unit_cost_xof: params.unitCostXof,
          updated_at: now,
        });
    } else {
      await conn('stocks')
        .where({ id: params.stockId, restaurant_id: params.rid })
        .update({ quantity: params.nextQty, updated_at: now });
    }
    await conn('stock_movements').insert({
      id: generateId('smv'),
      restaurant_id: params.rid,
      stock_id: params.stockId,
      movement_type: params.movementType,
      quantity_delta: params.delta,
      reason: params.reason,
      waste_category: '',
      control_session_id: params.controlSessionId ?? null,
      created_by_user_id: params.userId,
      created_at: now,
    });

    const linkedItems = (await conn('menu_items')
      .select('id', 'price_xof')
      .where({ stock_id: params.stockId, restaurant_id: params.rid })
      .whereNull('deleted_at')) as Array<{
      id: string;
      price_xof: number;
    }>;
    for (const mi of linkedItems) {
      await conn('menu_items')
        .where({ id: mi.id, restaurant_id: params.rid })
        .update({
          stock_quantity: params.nextQty,
          ...(params.unitCostXof !== undefined && params.unitCostXof > 0
            ? { cost_price_xof: params.unitCostXof }
            : {}),
          ...(Number(mi.price_xof || 0) > 0
            ? { available: params.nextQty > 0 ? 1 : 0 }
            : {}),
        });
    }
  }

  async createPurchaseOrderExpenseIfMissing(
    params: {
      rid: string;
      purchaseOrderId: string;
      poNumber: string;
      supplierId?: string | null;
      supplierName: string;
      amountXof: number;
      expenseDate: string;
    },
    trx?: Knex | Knex.Transaction,
  ) {
    const conn = this.kx(trx);
    const existing = await conn('expenses')
      .select('id')
      .where({
        restaurant_id: params.rid,
        purchase_order_id: params.purchaseOrderId,
      })
      .first();
    if (existing) {
      return;
    }
    try {
      await conn('expenses').insert({
        id: generateId('exp'),
        restaurant_id: params.rid,
        category: 'APPROVISIONNEMENT',
        description: `Réception bon ${params.poNumber} (${params.supplierName})`,
        amount_xof: params.amountXof,
        expense_date: params.expenseDate,
        purchase_order_id: params.purchaseOrderId,
        supplier_id: params.supplierId ?? null,
        payment_method: 'SUPPLIER_CREDIT',
        charge_type: 'VARIABLE',
        status: 'PENDING',
        reference: params.poNumber,
        created_at: new Date().toISOString(),
      });
    } catch (err) {
      const code =
        typeof err === 'object' && err !== null && 'code' in err
          ? String((err as { code?: unknown }).code || '')
          : '';
      if (code === '23505' || code === 'SQLITE_CONSTRAINT' || code === 'SQLITE_CONSTRAINT_UNIQUE') {
        return;
      }
      throw err;
    }
  }

  async findRestaurantNameById(
    rid: string,
    trx?: Knex | Knex.Transaction,
  ): Promise<string> {
    const row = (await this.kx(trx)('restaurants')
      .select('name')
      .where('id', rid)
      .first()) as { name: string } | undefined;
    return row?.name || 'Établissement Resto’MAX';
  }

}
