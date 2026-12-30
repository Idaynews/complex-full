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

export class StocksAlertsBaseRepository extends BaseRepository {
  constructor() {
    super({ tableName: 'stocks', tenantColumn: 'restaurant_id' });
  }

  async findStocksAndMovements(rid: string, trx?: Knex | Knex.Transaction) {
    const conn = this.kx(trx);
    const stocksRaw = (await conn('stocks as s')
      .select(
        's.id',
        's.restaurant_id as restaurantId',
        's.name',
        's.unit',
        conn.raw("COALESCE(s.stock_section, 'KITCHEN') as \"stockSection\""),
        conn.raw("COALESCE(s.stock_kind, 'COMPONENT') as \"stockKind\""),
        conn.raw(
          "CASE WHEN COALESCE(s.stock_section, 'KITCHEN') = 'BEVERAGE' THEN NULL ELSE COALESCE(s.kitchen_stock_type, 'CONTROLLED') END as \"kitchenStockType\"",
        ),
        conn.raw("COALESCE(s.raw_category, '') as \"rawCategory\""),
        's.source_stock_id as sourceStockId',
        conn.raw(
          '(SELECT src.name FROM stocks src WHERE src.id = s.source_stock_id AND src.restaurant_id = s.restaurant_id AND src.deleted_at IS NULL LIMIT 1) as "sourceStockName"',
        ),
        conn.raw('COALESCE(s.manual_tracking, 0) as "manualTracking"'),
        's.quantity',
        's.min_threshold as minThreshold',
        conn.raw(`
          COALESCE(
            NULLIF(s.unit_cost_xof, 0),
            (
              SELECT NULLIF(mi.cost_price_xof, 0)
              FROM menu_items mi
              WHERE mi.stock_id = s.id
                AND mi.restaurant_id = s.restaurant_id
                AND mi.deleted_at IS NULL
              LIMIT 1
            ),
            (
              SELECT ROUND((1.0 * SUM(poi.line_total_xof)) / NULLIF(SUM(poi.quantity), 0))
              FROM purchase_order_items poi
              JOIN purchase_orders po ON po.id = poi.purchase_order_id
              WHERE poi.stock_id = s.id
                AND po.restaurant_id = s.restaurant_id
                AND po.status = 'RECEIVED'
                AND poi.quantity > 0
                AND poi.unit_cost_xof > 0
                AND poi.line_total_xof > 0
            ),
            0
          ) as "unitCostXof"
        `),
        conn.raw(`
          CASE WHEN COALESCE(s.unit_cost_xof, 0) <= 0
            AND NOT EXISTS (
              SELECT 1
              FROM menu_items mi
              WHERE mi.stock_id = s.id
                AND mi.restaurant_id = s.restaurant_id
                AND mi.deleted_at IS NULL
                AND COALESCE(mi.cost_price_xof, 0) > 0
            )
            AND EXISTS (
            SELECT 1
            FROM purchase_order_items poi
            JOIN purchase_orders po ON po.id = poi.purchase_order_id
            WHERE poi.stock_id = s.id
              AND po.restaurant_id = s.restaurant_id
              AND po.status = 'RECEIVED'
              AND poi.quantity > 0
              AND poi.unit_cost_xof > 0
              AND poi.line_total_xof > 0
          ) THEN 1 ELSE 0 END as "unitCostEstimated"
        `),
        's.supplier_name as supplierName',
        's.updated_at as updatedAt',
        conn.raw(
          '(SELECT COUNT(*) FROM menu_item_recipes r JOIN menu_items mi_r ON mi_r.id = r.menu_item_id WHERE r.stock_id = s.id AND r.restaurant_id = s.restaurant_id AND mi_r.deleted_at IS NULL) as "usedInRecipesCount"',
        ),
        conn.raw(
          '(SELECT mi.id FROM menu_items mi WHERE mi.stock_id = s.id AND mi.restaurant_id = s.restaurant_id AND mi.deleted_at IS NULL LIMIT 1) as "linkedMenuItemId"',
        ),
      )
      .where('s.restaurant_id', rid)
      .whereNull('s.deleted_at')
      .orderBy('s.name', 'asc')) as Array<Record<string, unknown>>;

    const stocks = stocksRaw.map((s) => ({
      ...s,
      id: String(s.id),
      stockSection: s.stockSection === 'BEVERAGE' ? ('BEVERAGE' as const) : ('KITCHEN' as const),
      stockKind: s.stockKind === 'PRODUCT' ? ('PRODUCT' as const) : ('COMPONENT' as const),
      kitchenStockType:
        s.stockSection === 'BEVERAGE'
          ? null
          : s.kitchenStockType === 'RAW_BULK'
            ? ('RAW_BULK' as const)
            : ('CONTROLLED' as const),
      rawCategory:
        s.stockSection === 'KITCHEN' && s.kitchenStockType === 'RAW_BULK'
          ? String(s.rawCategory || '')
          : '',
      sourceStockId: s.sourceStockId ? String(s.sourceStockId) : null,
      sourceStockName: s.sourceStockName ? String(s.sourceStockName) : null,
      manualTracking: Boolean(s.manualTracking),
      linkedMenuItemId: s.linkedMenuItemId ? String(s.linkedMenuItemId) : null,
      quantity: Number(s.quantity || 0),
      minThreshold: Number(s.minThreshold || 0),
      unitCostXof: Number(s.unitCostXof || 0),
      unitCostEstimated: Boolean(s.unitCostEstimated),
      usedInRecipesCount: Number(s.usedInRecipesCount || 0),
    }));

    const movements = await conn('stock_movements as m')
      .join('stocks as s', 's.id', 'm.stock_id')
      .select(
        'm.id',
        's.name as stockName',
        conn.raw("COALESCE(s.stock_section, 'KITCHEN') as \"stockSection\""),
        's.unit as stockUnit',
        'm.movement_type as movementType',
        conn.raw("COALESCE(m.waste_category, '') as \"wasteCategory\""),
        'm.quantity_delta as quantityDelta',
        'm.reason',
        'm.created_at as createdAt',
      )
      .where('m.restaurant_id', rid)
      .orderBy('m.created_at', 'desc')
      .limit(40);

    const trackedMenuItemsRaw = (await conn('menu_items as mi')
      .join('menu_categories as mc', function () {
        this.on('mc.id', '=', 'mi.category_id').andOn(
          'mc.restaurant_id',
          '=',
          'mi.restaurant_id',
        );
      })
      .select(
        'mi.id',
        'mc.station',
        'mi.stock_id as stockId',
        'mi.stock_quantity as stockQuantity',
        conn.raw('COALESCE(mi.cost_price_xof, 0) as "costPriceXof"'),
      )
      .where('mi.restaurant_id', rid)
      .whereNull('mi.deleted_at')
      .andWhere((qb) => {
        qb.where('mi.stock_tracking_enabled', 1).orWhereNotNull('mi.stock_quantity');
      })) as Array<{
      id: string;
      station: string;
      stockId: string | null;
      stockQuantity: number | null;
      costPriceXof: number;
    }>;

    const activeStockIds = new Set(stocks.map((s) => String(s.id)));
    const unlinkedTrackedDishes = trackedMenuItemsRaw.filter(
      (mi) => !mi.stockId || !activeStockIds.has(mi.stockId),
    );
    const unlinkedKitchenTrackedDishes = unlinkedTrackedDishes.filter(
      (mi) => mi.station !== 'BAR',
    );

    const controlledRaw = stocks.filter(
      (s) =>
        s.stockSection === 'KITCHEN' &&
        s.stockKind === 'COMPONENT' &&
        !s.manualTracking &&
        s.kitchenStockType !== 'RAW_BULK',
    );
    const prepRaw = stocks.filter(
      (s) =>
        s.stockSection === 'KITCHEN' &&
        s.stockKind === 'COMPONENT' &&
        s.manualTracking,
    );
    const commercialProducts = stocks.filter((s) => s.stockKind === 'PRODUCT');
    const kitchenProductStocks = commercialProducts.filter(
      (s) => s.stockSection === 'KITCHEN',
    );
    const kitchenRawBulk = stocks.filter(
      (s) => s.stockSection === 'KITCHEN' && s.kitchenStockType === 'RAW_BULK',
    );
    const kitchenControlled = controlledRaw;
    const beverageStocks = stocks.filter(
      (s) => s.stockSection === 'BEVERAGE' && s.stockKind === 'COMPONENT',
    );

    const sumValue = (list: typeof stocks) =>
      Math.round(
        list.reduce(
          (acc, s) =>
            acc +
            Math.max(0, Number(s.quantity || 0)) * Math.max(0, Number(s.unitCostXof || 0)),
          0,
        ),
      );
    const sumMenuItemsValue = (items: typeof unlinkedTrackedDishes) =>
      Math.round(
        items.reduce(
          (acc, mi) =>
            acc +
            Math.max(0, Number(mi.stockQuantity || 0)) *
              Math.max(0, Number(mi.costPriceXof || 0)),
          0,
        ),
      );
    const controlledValueXof = sumValue(controlledRaw);
    const preparationValueXof = sumValue(prepRaw);
    const rawMaterialsTotalValueXof = controlledValueXof + preparationValueXof;
    const kitchenRawBulkValueXof = sumValue(kitchenRawBulk);
    const beverageValueXof = sumValue(beverageStocks);
    const commercialProductsTotalCount =
      commercialProducts.length + unlinkedTrackedDishes.length;
    const commercialProductsTotalValueXof =
      sumValue(commercialProducts) + sumMenuItemsValue(unlinkedTrackedDishes);
    const kitchenQuantifiedDishesCount =
      kitchenProductStocks.length + unlinkedKitchenTrackedDishes.length;
    const kitchenQuantifiedDishesValueXof =
      sumValue(kitchenProductStocks) + sumMenuItemsValue(unlinkedKitchenTrackedDishes);

    const valuation = {
      rawMaterials: {
        controlledCount: controlledRaw.length,
        controlledValueXof,
        preparationCount: prepRaw.length,
        preparationValueXof,
        totalCount: controlledRaw.length + prepRaw.length,
        totalValueXof: rawMaterialsTotalValueXof,
      },
      commercialProducts: {
        totalCount: commercialProductsTotalCount,
        totalValueXof: commercialProductsTotalValueXof,
      },
      kitchenQuantifiedDishes: {
        totalCount: kitchenQuantifiedDishesCount,
        totalValueXof: kitchenQuantifiedDishesValueXof,
      },
      kitchenRawBulk: {
        totalCount: kitchenRawBulk.length,
        totalValueXof: kitchenRawBulkValueXof,
      },
      kitchenControlled: {
        totalCount: kitchenControlled.length,
        totalValueXof: controlledValueXof,
      },
      beverage: {
        totalCount: beverageStocks.length,
        totalValueXof: beverageValueXof,
      },
      globalTotalValueXof:
        rawMaterialsTotalValueXof +
        kitchenRawBulkValueXof +
        commercialProductsTotalValueXof +
        beverageValueXof,
    };

    return { stocks, movements, valuation };
  }

  async createStockItem(
    params: {
      rid: string;
      name: string;
      unit: string;
      stockSection: 'KITCHEN' | 'BEVERAGE';
      stockKind?: 'COMPONENT' | 'PRODUCT';
      kitchenStockType?: 'RAW_BULK' | 'CONTROLLED' | null;
      rawCategory?: string;
      sourceStockId?: string | null;
      manualTracking?: boolean;
      initialPurchase?: boolean;
      priceXof?: number;
      categoryId?: string;
      quantity: number;
      minThreshold: number;
      unitCostXof: number;
      supplierName: string;
      userId?: string | null;
    },
    trx?: Knex | Knex.Transaction,
  ) {
    const conn = this.kx(trx);
    const id = generateId('stk');
    const now = new Date().toISOString();
    const cleanQty = roundStockQty(params.quantity);
    const resolvedKitchenType: 'RAW_BULK' | 'CONTROLLED' | null =
      params.stockSection === 'BEVERAGE'
        ? null
        : params.kitchenStockType === 'RAW_BULK'
          ? 'RAW_BULK'
          : 'CONTROLLED';
    const resolvedKind: 'COMPONENT' | 'PRODUCT' =
      resolvedKitchenType === 'RAW_BULK'
        ? 'COMPONENT'
        : params.stockKind === 'COMPONENT'
          ? 'COMPONENT'
          : params.stockSection === 'BEVERAGE' || params.stockKind === 'PRODUCT'
            ? 'PRODUCT'
            : 'COMPONENT';

    await conn('stocks').insert({
      id,
      restaurant_id: params.rid,
      name: params.name,
      unit: params.unit,
      stock_section: params.stockSection,
      stock_kind: resolvedKind,
      kitchen_stock_type: resolvedKitchenType,
      raw_category:
        params.stockSection === 'KITCHEN' && resolvedKitchenType === 'RAW_BULK'
          ? normalizeRawCategoryName(params.rawCategory)
          : '',
      source_stock_id:
        params.stockSection === 'KITCHEN' && resolvedKitchenType === 'CONTROLLED'
          ? (params.sourceStockId ?? null)
          : null,
      quantity: cleanQty,
      min_threshold: params.minThreshold,
      unit_cost_xof: params.unitCostXof,
      supplier_name: params.supplierName,
      manual_tracking: resolvedKitchenType === 'RAW_BULK' ? 0 : params.manualTracking ? 1 : 0,
      updated_at: now,
    });
    if (cleanQty > 0) {
      await conn('stock_movements').insert({
        id: generateId('smv'),
        restaurant_id: params.rid,
        stock_id: id,
        movement_type: 'INITIAL',
        quantity_delta: cleanQty,
        reason: 'Stock initial',
        waste_category: '',
        created_by_user_id: params.userId ?? null,
        created_at: now,
      });
    }

    if (params.initialPurchase && cleanQty > 0 && params.unitCostXof > 0) {
      const amountXof = Math.round(cleanQty * params.unitCostXof);
      if (amountXof > 0) {
        await conn('expenses').insert({
          id: generateId('exp'),
          restaurant_id: params.rid,
          category: 'APPROVISIONNEMENT',
          description: `Achat initial · ${params.name} (${cleanQty} ${params.unit})`,
          amount_xof: amountXof,
          expense_date: now,
          created_at: now,
        });
      }
    }

    if (resolvedKind === 'PRODUCT') {
      const station = params.stockSection === 'BEVERAGE' ? 'BAR' : 'KITCHEN';
      const existingUnlinked = (await conn('menu_items as mi')
        .join('menu_categories as mc', function () {
          this.on('mc.id', '=', 'mi.category_id').andOn(
            'mc.restaurant_id',
            '=',
            'mi.restaurant_id',
          );
        })
        .select('mi.id', 'mi.price_xof')
        .where('mi.restaurant_id', params.rid)
        .whereNull('mi.deleted_at')
        .whereNull('mi.stock_id')
        .where('mc.station', station)
        .whereRaw('lower(trim(mi.name)) = lower(trim(?))', [params.name])
        .first()) as { id: string; price_xof: number } | undefined;

      if (existingUnlinked) {
        const finalPrice =
          params.priceXof !== undefined
            ? params.priceXof
            : Number(existingUnlinked.price_xof || 0);
        await conn('menu_items')
          .where({ id: existingUnlinked.id, restaurant_id: params.rid })
          .update({
            stock_id: id,
            stock_tracking_enabled: 1,
            stock_quantity: cleanQty,
            stock_min_quantity: params.minThreshold,
            cost_price_xof: params.unitCostXof,
            ...(params.priceXof !== undefined ? { price_xof: params.priceXof } : {}),
            ...(finalPrice > 0 ? { available: cleanQty > 0 ? 1 : 0 } : {}),
          });
      } else {
        let targetCatId: string | null = null;
        if (params.categoryId) {
          const explicit = (await conn('menu_categories')
            .select('id')
            .where({ id: params.categoryId, restaurant_id: params.rid })
            .first()) as { id: string } | undefined;
          targetCatId = explicit?.id ?? null;
        }
        if (!targetCatId) {
          const preferred = (await conn('menu_categories')
            .select('id')
            .where({ restaurant_id: params.rid, station, active: 1 })
            .orderBy('sort_order', 'asc')
            .first()) as { id: string } | undefined;
          targetCatId = preferred?.id ?? null;
        }
        if (!targetCatId) {
          const fallback = (await conn('menu_categories')
            .select('id')
            .where({ restaurant_id: params.rid, active: 1 })
            .orderBy('sort_order', 'asc')
            .first()) as { id: string } | undefined;
          targetCatId = fallback?.id ?? null;
        }

        if (targetCatId) {
          const sellingPrice = Math.max(0, Math.round(Number(params.priceXof ?? 0)));
          await conn('menu_items').insert({
            id: generateId('itm'),
            restaurant_id: params.rid,
            category_id: targetCatId,
            name: params.name,
            description:
              sellingPrice > 0
                ? ''
                : 'Importé automatiquement du stock. Renseigner le prix de vente avant activation.',
            price_xof: sellingPrice,
            cost_price_xof: params.unitCostXof,
            image_url: null,
            available: sellingPrice > 0 && cleanQty > 0 ? 1 : 0,
            sort_order: 999,
            options_json: '[]',
            option_groups_json: '[]',
            stock_tracking_enabled: 1,
            stock_quantity: cleanQty,
            stock_min_quantity: params.minThreshold,
            stock_id: id,
            created_at: now,
          });
        }
      }
    }

    return id;
  }

  async getRestaurantStockOutPolicy(
    rid: string,
    trx?: Knex | Knex.Transaction,
  ): Promise<StockOutPolicy> {
    const conn = this.kx(trx);
    const row = (await conn('restaurants')
      .select(
        conn.raw("COALESCE(stock_out_policy, 'ALLOW_NEGATIVE') as stock_out_policy"),
      )
      .where('id', rid)
      .first()) as { stock_out_policy?: string } | undefined;
    return row?.stock_out_policy === 'BLOCK_ON_INSUFFICIENT'
      ? 'BLOCK_ON_INSUFFICIENT'
      : 'ALLOW_NEGATIVE';
  }

  async findStocksForUpdate(
    stockIds: string[],
    rid: string,
    trx?: Knex | Knex.Transaction,
  ) {
    const sorted = Array.from(new Set(stockIds.filter(Boolean))).sort();
    const map = new Map<
      string,
      {
        id: string;
        quantity: number;
        name: string;
        unit: string;
        stock_section: string;
        stock_kind: string;
        kitchen_stock_type: 'RAW_BULK' | 'CONTROLLED' | null;
        raw_category: string;
        source_stock_id: string | null;
        manual_tracking: number;
        min_threshold: number;
        unit_cost_xof: number;
        supplier_name: string;
      }
    >();
    if (sorted.length === 0) return map;

    const conn = this.kx(trx);
    const qb = conn('stocks')
      .select(
        'id',
        'quantity',
        'name',
        'unit',
        conn.raw("COALESCE(stock_section, 'KITCHEN') as stock_section"),
        conn.raw("COALESCE(stock_kind, 'COMPONENT') as stock_kind"),
        conn.raw(
          "CASE WHEN COALESCE(stock_section, 'KITCHEN') = 'BEVERAGE' THEN NULL ELSE COALESCE(kitchen_stock_type, 'CONTROLLED') END as kitchen_stock_type",
        ),
        conn.raw("COALESCE(raw_category, '') as raw_category"),
        'source_stock_id',
        conn.raw('COALESCE(manual_tracking, 0) as manual_tracking'),
        'min_threshold',
        'unit_cost_xof',
        'supplier_name',
      )
      .where('restaurant_id', rid)
      .whereNull('deleted_at')
      .whereIn('id', sorted)
      .orderBy('id', 'asc');
    if (trx && getDbClientType(conn) === 'pg') {
      qb.forUpdate();
    }
    const rows = (await qb) as Array<{
      id: string;
      quantity: number;
      name: string;
      unit: string;
      stock_section: string;
      stock_kind: string;
      kitchen_stock_type: 'RAW_BULK' | 'CONTROLLED' | null;
      raw_category: string;
      source_stock_id: string | null;
      manual_tracking: number;
      min_threshold: number;
      unit_cost_xof: number;
      supplier_name: string;
    }>;
    for (const r of rows) {
      map.set(r.id, {
        ...r,
        kitchen_stock_type:
          r.stock_section === 'BEVERAGE'
            ? null
            : r.kitchen_stock_type === 'RAW_BULK'
              ? 'RAW_BULK'
              : 'CONTROLLED',
        raw_category: String(r.raw_category || ''),
        source_stock_id: r.source_stock_id ? String(r.source_stock_id) : null,
        manual_tracking: Number(r.manual_tracking || 0),
      });
    }
    return map;
  }

  async findStockById(
    stockId: string,
    rid: string,
    trx?: Knex | Knex.Transaction,
  ) {
    const conn = this.kx(trx);
    const qb = conn('stocks')
      .select(
        'id',
        'quantity',
        'name',
        'unit',
        conn.raw("COALESCE(stock_section, 'KITCHEN') as stock_section"),
        conn.raw("COALESCE(stock_kind, 'COMPONENT') as stock_kind"),
        conn.raw(
          "CASE WHEN COALESCE(stock_section, 'KITCHEN') = 'BEVERAGE' THEN NULL ELSE COALESCE(kitchen_stock_type, 'CONTROLLED') END as kitchen_stock_type",
        ),
        conn.raw("COALESCE(raw_category, '') as raw_category"),
        'source_stock_id',
        conn.raw('COALESCE(manual_tracking, 0) as manual_tracking'),
        'min_threshold',
        'unit_cost_xof',
        'supplier_name',
      )
      .where({ id: stockId, restaurant_id: rid })
      .whereNull('deleted_at');
    if (trx && getDbClientType(conn) === 'pg') {
      qb.forUpdate();
    }
    const row = (await qb.first()) as
      | {
          id: string;
          quantity: number;
          name: string;
          unit: string;
          stock_section: string;
          stock_kind: string;
          kitchen_stock_type: 'RAW_BULK' | 'CONTROLLED' | null;
          raw_category: string;
          source_stock_id: string | null;
          manual_tracking: number;
          min_threshold: number;
          unit_cost_xof: number;
          supplier_name: string;
        }
      | undefined;
    if (!row) return undefined;
    return {
      ...row,
      kitchen_stock_type:
        row.stock_section === 'BEVERAGE'
          ? null
          : row.kitchen_stock_type === 'RAW_BULK'
            ? ('RAW_BULK' as const)
            : ('CONTROLLED' as const),
      raw_category: String(row.raw_category || ''),
      source_stock_id: row.source_stock_id ? String(row.source_stock_id) : null,
      manual_tracking: Number(row.manual_tracking || 0),
    };
  }

  async findLinkedControlledStockForBulk(
    bulkStockId: string,
    rid: string,
    trx?: Knex | Knex.Transaction,
  ) {
    const conn = this.kx(trx);
    const qb = conn('stocks')
      .select(
        'id',
        'quantity',
        'name',
        'unit',
        conn.raw("COALESCE(stock_section, 'KITCHEN') as stock_section"),
        conn.raw("COALESCE(stock_kind, 'COMPONENT') as stock_kind"),
        conn.raw("COALESCE(kitchen_stock_type, 'CONTROLLED') as kitchen_stock_type"),
        'source_stock_id',
        conn.raw('COALESCE(manual_tracking, 0) as manual_tracking'),
        'min_threshold',
        'unit_cost_xof',
        'supplier_name',
      )
      .where({
        restaurant_id: rid,
        source_stock_id: bulkStockId,
        stock_section: 'KITCHEN',
      })
      .whereRaw("COALESCE(kitchen_stock_type, 'CONTROLLED') = 'CONTROLLED'")
      .whereNull('deleted_at')
      .orderBy('id', 'asc');
    if (trx && getDbClientType(conn) === 'pg') {
      qb.forUpdate();
    }
    return (await qb.first()) as
      | {
          id: string;
          quantity: number;
          name: string;
          unit: string;
          stock_section: string;
          stock_kind: string;
          kitchen_stock_type: 'CONTROLLED';
          source_stock_id: string | null;
          manual_tracking: number;
          min_threshold: number;
          unit_cost_xof: number;
          supplier_name: string;
        }
      | undefined;
  }

  async updateStockItem(
    stockId: string,
    rid: string,
    updates: {
      name?: string;
      unit?: string;
      stockSection?: 'KITCHEN' | 'BEVERAGE';
      kitchenStockType?: 'RAW_BULK' | 'CONTROLLED' | null;
      rawCategory?: string;
      sourceStockId?: string | null;
      manualTracking?: boolean;
      minThreshold?: number;
      unitCostXof?: number;
      supplierName?: string;
    },
    trx?: Knex | Knex.Transaction,
  ) {
    const conn = this.kx(trx);
    const patch: Record<string, unknown> = {};
    if (updates.name !== undefined) patch.name = updates.name;
    if (updates.unit !== undefined) patch.unit = updates.unit;
    if (updates.stockSection !== undefined) {
      patch.stock_section = updates.stockSection;
      if (updates.stockSection === 'BEVERAGE') {
        patch.kitchen_stock_type = null;
        patch.source_stock_id = null;
        patch.raw_category = '';
      }
    }
    if (updates.kitchenStockType !== undefined && updates.stockSection !== 'BEVERAGE') {
      patch.kitchen_stock_type = updates.kitchenStockType;
      if (updates.kitchenStockType === 'RAW_BULK') {
        patch.source_stock_id = null;
        patch.stock_kind = 'COMPONENT';
        patch.manual_tracking = 0;
      } else {
        patch.raw_category = '';
      }
    }
    if (updates.rawCategory !== undefined && updates.stockSection !== 'BEVERAGE') {
      patch.raw_category = normalizeRawCategoryName(updates.rawCategory);
    }
    if (updates.sourceStockId !== undefined && updates.stockSection !== 'BEVERAGE') {
      patch.source_stock_id = updates.sourceStockId;
    }
    if (typeof updates.manualTracking === 'boolean') {
      patch.manual_tracking = updates.manualTracking ? 1 : 0;
    }
    if (updates.minThreshold !== undefined) patch.min_threshold = updates.minThreshold;
    if (updates.unitCostXof !== undefined) patch.unit_cost_xof = updates.unitCostXof;
    if (updates.supplierName !== undefined) patch.supplier_name = updates.supplierName;
    if (Object.keys(patch).length > 0) {
      patch.updated_at = new Date().toISOString();
      await conn('stocks')
        .where({ id: stockId, restaurant_id: rid })
        .whereNull('deleted_at')
        .update(patch);

      const menuPatch: Record<string, unknown> = {};
      if (updates.name !== undefined) menuPatch.name = updates.name;
      if (updates.minThreshold !== undefined) {
        menuPatch.stock_min_quantity = updates.minThreshold;
      }
      if (updates.unitCostXof !== undefined) {
        menuPatch.cost_price_xof = updates.unitCostXof;
      }
      if (Object.keys(menuPatch).length > 0) {
        await conn('menu_items')
          .where({ stock_id: stockId, restaurant_id: rid })
          .whereNull('deleted_at')
          .update(menuPatch);
      }
    }
  }

  async countRecipeReferencesForStock(
    stockId: string,
    rid: string,
    trx?: Knex | Knex.Transaction,
  ): Promise<number> {
    const row = await this.kx(trx)('menu_item_recipes as r')
      .join('menu_items as m', 'm.id', 'r.menu_item_id')
      .where({ 'r.stock_id': stockId, 'r.restaurant_id': rid })
      .whereNull('m.deleted_at')
      .count<{ c: number | string }>('* as c')
      .first();
    return Number(row?.c || 0);
  }

  async countStockDependencies(
    stockId: string,
    rid: string,
    trx?: Knex | Knex.Transaction,
  ): Promise<{ recipes: number; menuItems: number; purchaseOrders: number }> {
    const conn = this.kx(trx);
    const [recipeRow, menuRow, poRow] = await Promise.all([
      conn('menu_item_recipes as r')
        .join('menu_items as m', 'm.id', 'r.menu_item_id')
        .where({ 'r.stock_id': stockId, 'r.restaurant_id': rid })
        .whereNull('m.deleted_at')
        .count<{ c: number | string }>('* as c')
        .first(),
      conn('menu_items')
        .where({ stock_id: stockId, restaurant_id: rid })
        .whereNull('deleted_at')
        .count<{ c: number | string }>('* as c')
        .first(),
      conn('purchase_order_items as poi')
        .join('purchase_orders as po', 'po.id', 'poi.purchase_order_id')
        .where({ 'poi.stock_id': stockId, 'po.restaurant_id': rid })
        .whereIn('po.status', ['DRAFT', 'ORDERED'])
        .count<{ c: number | string }>('* as c')
        .first(),
    ]);
    return {
      recipes: Number(recipeRow?.c || 0),
      menuItems: Number(menuRow?.c || 0),
      purchaseOrders: Number(poRow?.c || 0),
    };
  }

  async deleteStockItem(
    stockId: string,
    rid: string,
    trx?: Knex | Knex.Transaction,
  ): Promise<string[]> {
    const conn = this.kx(trx);
    const now = new Date().toISOString();

    const affectedRecipes = (await conn('menu_item_recipes')
      .distinct('menu_item_id')
      .where({ stock_id: stockId, restaurant_id: rid })) as Array<{ menu_item_id: string }>;
    const affectedMenuItemIds = affectedRecipes.map((r) => String(r.menu_item_id));

    await conn('menu_item_recipes')
      .where({ stock_id: stockId, restaurant_id: rid })
      .del();

    for (const miId of affectedMenuItemIds) {
      const remainingLines = (await conn('menu_item_recipes as r')
        .join('stocks as s', 's.id', 'r.stock_id')
        .select(
          'r.quantity_per_unit',
          'r.recipe_unit',
          'r.is_optional',
          's.unit',
          's.unit_cost_xof',
          's.manual_tracking',
        )
        .where({ 'r.menu_item_id': miId, 'r.restaurant_id': rid })
        .whereNull('s.deleted_at')) as Array<Record<string, unknown>>;

      let nextCost = 0;
      for (const rl of remainingLines) {
        if (Boolean(rl.is_optional) || Boolean(rl.manual_tracking)) continue;
        const q = Number(rl.quantity_per_unit || 0);
        if (q > 0) {
          const conv = convertStockUnit(
            q,
            String(rl.recipe_unit || rl.unit || ''),
            String(rl.unit || ''),
          );
          const factor = 'error' in conv ? q : conv.quantity;
          nextCost += factor * Number(rl.unit_cost_xof || 0);
        }
      }
      await conn('menu_items')
        .where({ id: miId, restaurant_id: rid })
        .update({ cost_price_xof: Math.round(nextCost) });
    }

    await conn('menu_items')
      .where({ stock_id: stockId, restaurant_id: rid })
      .update({
        stock_id: null,
        stock_tracking_enabled: 0,
        stock_quantity: null,
      });

    await conn('stocks')
      .where({ source_stock_id: stockId, restaurant_id: rid })
      .update({ source_stock_id: null, updated_at: now });

    await conn('stocks')
      .where({ id: stockId, restaurant_id: rid })
      .update({ deleted_at: now, updated_at: now });

    return affectedMenuItemIds;
  }

  async listRawStockCategories(rid: string, trx?: Knex | Knex.Transaction) {
    const conn = this.kx(trx);
    const rows = (await conn('stock_raw_categories')
      .select('id', 'restaurant_id as restaurantId', 'name', 'sort_order as sortOrder')
      .where('restaurant_id', rid)
      .orderBy('sort_order', 'asc')
      .orderBy('name', 'asc')) as Array<{
      id: string;
      restaurantId: string;
      name: string;
      sortOrder: number;
    }>;

    const existingNames = new Set(rows.map((r) => r.name.toLowerCase()));
    const defaults = DEFAULT_RAW_BULK_CATEGORIES.filter(
      (name) => !existingNames.has(name.toLowerCase()),
    ).map((name, idx) => ({
      id: `default_${idx}`,
      restaurantId: rid,
      name,
      sortOrder: idx,
      isDefault: true,
    }));

    const stockNamesRows = (await conn('stocks')
      .distinct('raw_category')
      .where('restaurant_id', rid)
      .whereNull('deleted_at')
      .where('kitchen_stock_type', 'RAW_BULK')
      .whereRaw("COALESCE(raw_category, '') != ''")) as Array<{ raw_category: string }>;

    const customRows = rows.map((r) => ({ ...r, isDefault: false }));
    for (const sr of stockNamesRows) {
      const cat = normalizeRawCategoryName(sr.raw_category);
      if (
        cat &&
        !existingNames.has(cat.toLowerCase()) &&
        !DEFAULT_RAW_BULK_CATEGORIES.some((d) => d.toLowerCase() === cat.toLowerCase())
      ) {
        existingNames.add(cat.toLowerCase());
        customRows.push({
          id: `legacy_${cat}`,
          restaurantId: rid,
          name: cat,
          sortOrder: 500,
          isDefault: false,
        });
      }
    }

    return [...defaults, ...customRows];
  }

  async ensureRawStockCategory(
    rid: string,
    rawName: string,
    trx?: Knex | Knex.Transaction,
  ) {
    const cleanName = normalizeRawCategoryName(rawName);
    if (!cleanName || cleanName.length < 2) return null;
    const defaultIdx = DEFAULT_RAW_BULK_CATEGORIES.findIndex(
      (d) => d.toLowerCase() === cleanName.toLowerCase(),
    );
    if (defaultIdx >= 0) {
      const canonical = DEFAULT_RAW_BULK_CATEGORIES[defaultIdx];
      return {
        id: `default_${defaultIdx}`,
        restaurantId: rid,
        name: canonical,
        sortOrder: defaultIdx,
        isDefault: true,
      };
    }

    const conn = this.kx(trx);
    const existing = (await conn('stock_raw_categories')
      .select('id', 'restaurant_id as restaurantId', 'name', 'sort_order as sortOrder')
      .where('restaurant_id', rid)
      .whereRaw('lower(trim(name)) = lower(trim(?))', [cleanName])
      .first()) as
      | { id: string; restaurantId: string; name: string; sortOrder: number }
      | undefined;

    if (existing) {
      return { ...existing, isDefault: false };
    }

    const maxSortRow = (await conn('stock_raw_categories')
      .where('restaurant_id', rid)
      .max('sort_order as maxSort')
      .first()) as { maxSort?: number | null } | undefined;

    const id = generateId('rCat');
    const now = new Date().toISOString();
    const sortOrder = Number(maxSortRow?.maxSort ?? 99) + 1;
    await conn('stock_raw_categories').insert({
      id,
      restaurant_id: rid,
      name: cleanName,
      sort_order: sortOrder,
      created_at: now,
      updated_at: now,
    });
    return {
      id,
      restaurantId: rid,
      name: cleanName,
      sortOrder,
      isDefault: false,
    };
  }

  async deleteRawStockCategory(
    categoryId: string,
    rid: string,
    trx?: Knex | Knex.Transaction,
  ) {
    const conn = this.kx(trx);
    const existing = (await conn('stock_raw_categories')
      .select('id', 'name')
      .where({ id: categoryId, restaurant_id: rid })
      .first()) as { id: string; name: string } | undefined;
    if (!existing) return null;
    await conn('stocks')
      .where({ restaurant_id: rid, raw_category: existing.name })
      .update({ raw_category: '', updated_at: new Date().toISOString() });
    await conn('stock_raw_categories')
      .where({ id: categoryId, restaurant_id: rid })
      .delete();
    return existing;
  }

  async findCriticalStocks(rid: string, trx?: Knex | Knex.Transaction) {
    const conn = this.kx(trx);
    return (await conn('stocks')
      .select(
        'id',
        'name',
        'unit',
        conn.raw("COALESCE(stock_section, 'KITCHEN') as \"stockSection\""),
        'quantity',
        'min_threshold as minThreshold',
        'unit_cost_xof as unitCostXof',
        'supplier_name as supplierName',
      )
      .where('restaurant_id', rid)
      .whereNull('deleted_at')
      .whereRaw('quantity <= min_threshold')
      .orderBy('stockSection', 'asc')
      .orderBy('name', 'asc')) as Array<{
      id: string;
      name: string;
      unit: string;
      stockSection: 'KITCHEN' | 'BEVERAGE';
      quantity: number;
      minThreshold: number;
      unitCostXof: number;
      supplierName: string;
    }>;
  }

}
