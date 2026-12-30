import type { Knex } from 'knex';
import type { Permission, Role } from '../../types/index.ts';
import { BaseRepository, createScopedRepositoryProxy } from './BaseRepository.ts';
import { AnalyticsReportsRepository } from './restaurant/analyticsReportsRepository.ts';
import { MenuStocksRepository } from './restaurant/menuStocksRepository.ts';
import { OrdersPaymentsRepository } from './restaurant/ordersPaymentsRepository.ts';
import { SettingsBillingRepository } from './restaurant/settingsBillingRepository.ts';
import { StaffCrmReservationsRepository } from './restaurant/staffCrmReservationsRepository.ts';
import { SuppliersAlertsRepository } from './restaurant/suppliersAlertsRepository.ts';
import { TablesQrSpacesRepository } from './restaurant/tablesQrSpacesRepository.ts';

export class RestaurantRepository extends BaseRepository {
  readonly tablesQr = new TablesQrSpacesRepository();
  readonly suppliersAlerts = new SuppliersAlertsRepository();
  readonly menuStocks = new MenuStocksRepository(this.suppliersAlerts);
  readonly ordersPayments = new OrdersPaymentsRepository(this.tablesQr);
  readonly staffCrm = new StaffCrmReservationsRepository(this.tablesQr);
  readonly settingsBilling = new SettingsBillingRepository();
  readonly analytics = new AnalyticsReportsRepository();

  constructor() {
    super({ tableName: 'restaurants', tenantColumn: 'restaurant_id' });
  }

  // ── Analytics, Finance Summary, Expenses & Paginated Reports ──────────────
  async getDashboardMetrics(rid: string, trx?: Knex | Knex.Transaction) {
    return this.analytics.getDashboardMetrics(rid, trx);
  }
  async findFinanceSummary(rid: string, startDate?: string, endDate?: string, trx?: Knex | Knex.Transaction) {
    return this.analytics.findFinanceSummary(rid, startDate, endDate, trx);
  }
  async findExpenseById(expenseId: string, rid: string, trx?: Knex | Knex.Transaction) {
    return this.analytics.findExpenseById(expenseId, rid, trx);
  }
  async createExpense(params: Parameters<AnalyticsReportsRepository['createExpense']>[0], trx?: Knex | Knex.Transaction) {
    return this.analytics.createExpense(params, trx);
  }
  async updateExpense(expenseId: string, rid: string, updates: Parameters<AnalyticsReportsRepository['updateExpense']>[2], trx?: Knex | Knex.Transaction) {
    return this.analytics.updateExpense(expenseId, rid, updates, trx);
  }
  async deleteExpense(expenseId: string, rid: string, trx?: Knex | Knex.Transaction) {
    return this.analytics.deleteExpense(expenseId, rid, trx);
  }
  async findOrdersForCsvExport(rid: string, startDate?: string, endDate?: string, trx?: Knex | Knex.Transaction) {
    return this.analytics.findOrdersForCsvExport(rid, startDate, endDate, trx);
  }
  async findOrdersWithItemsPaginated(rid: string, filters: Parameters<AnalyticsReportsRepository['findOrdersWithItemsPaginated']>[1] = {}, trx?: Knex | Knex.Transaction) {
    return this.analytics.findOrdersWithItemsPaginated(rid, filters, trx);
  }
  async findPaymentsPaginated(rid: string, filters: Parameters<AnalyticsReportsRepository['findPaymentsPaginated']>[1] = {}, trx?: Knex | Knex.Transaction) {
    return this.analytics.findPaymentsPaginated(rid, filters, trx);
  }
  async findAuditLogsPaginated(rid: string, filters: Parameters<AnalyticsReportsRepository['findAuditLogsPaginated']>[1] = {}, trx?: Knex | Knex.Transaction) {
    return this.analytics.findAuditLogsPaginated(rid, filters, trx);
  }

  // ── Menu Categories, Menu Items, Recipes & Commercial Stock ───────────────
  async findMenuCategories(rid: string, trx?: Knex | Knex.Transaction) {
    return this.menuStocks.findMenuCategories(rid, trx);
  }
  async findMenuItems(rid: string, trx?: Knex | Knex.Transaction) {
    return this.menuStocks.findMenuItems(rid, trx);
  }
  async countCategories(rid: string, trx?: Knex | Knex.Transaction) {
    return this.menuStocks.countCategories(rid, trx);
  }
  async createCategory(rid: string, name: string, station: string, sortOrder: number, trx?: Knex | Knex.Transaction) {
    return this.menuStocks.createCategory(rid, name, station, sortOrder, trx);
  }
  async findCategory(categoryId: string, rid: string, trx?: Knex | Knex.Transaction) {
    return this.menuStocks.findCategory(categoryId, rid, trx);
  }
  async updateCategory(categoryId: string, rid: string, updates: Parameters<MenuStocksRepository['updateCategory']>[2], trx?: Knex | Knex.Transaction) {
    return this.menuStocks.updateCategory(categoryId, rid, updates, trx);
  }
  async countItemsInCategory(categoryId: string, rid: string, trx?: Knex | Knex.Transaction) {
    return this.menuStocks.countItemsInCategory(categoryId, rid, trx);
  }
  async deleteCategory(categoryId: string, rid: string, trx?: Knex | Knex.Transaction) {
    return this.menuStocks.deleteCategory(categoryId, rid, trx);
  }
  async createMenuItem(params: Parameters<MenuStocksRepository['createMenuItem']>[0], trx?: Knex | Knex.Transaction) {
    return this.menuStocks.createMenuItem(params, trx);
  }
  async findMenuItemById(itemId: string, rid: string, trx?: Knex | Knex.Transaction) {
    return this.menuStocks.findMenuItemById(itemId, rid, trx);
  }
  async countOrderReferencesForMenuItem(itemId: string, trx?: Knex | Knex.Transaction) {
    return this.menuStocks.countOrderReferencesForMenuItem(itemId, trx);
  }
  async deleteMenuItem(itemId: string, rid: string, trx?: Knex | Knex.Transaction) {
    return this.menuStocks.deleteMenuItem(itemId, rid, trx);
  }
  async updateMenuItem(itemId: string, rid: string, updates: Parameters<MenuStocksRepository['updateMenuItem']>[2], trx?: Knex | Knex.Transaction) {
    return this.menuStocks.updateMenuItem(itemId, rid, updates, trx);
  }
  async findMenuItemStockAdjustments(rid: string, trx?: Knex | Knex.Transaction) {
    return this.menuStocks.findMenuItemStockAdjustments(rid, trx);
  }
  async insertMenuItemStockAdjustment(params: Parameters<MenuStocksRepository['insertMenuItemStockAdjustment']>[0], trx?: Knex | Knex.Transaction) {
    return this.menuStocks.insertMenuItemStockAdjustment(params, trx);
  }
  async createProductStockForMenuItem(params: Parameters<MenuStocksRepository['createProductStockForMenuItem']>[0], trx?: Knex | Knex.Transaction) {
    return this.menuStocks.createProductStockForMenuItem(params, trx);
  }
  async upsertOrIncrementProductStockForMenuItem(params: Parameters<MenuStocksRepository['upsertOrIncrementProductStockForMenuItem']>[0], trx?: Knex | Knex.Transaction) {
    return this.menuStocks.upsertOrIncrementProductStockForMenuItem(params, trx);
  }
  async syncProductStockMetadata(stockId: string, rid: string, updates: Parameters<MenuStocksRepository['syncProductStockMetadata']>[2], trx?: Knex | Knex.Transaction) {
    return this.menuStocks.syncProductStockMetadata(stockId, rid, updates, trx);
  }
  async adjustMenuItemCommercialStock(params: Parameters<MenuStocksRepository['adjustMenuItemCommercialStock']>[0], trx?: Knex | Knex.Transaction) {
    return this.menuStocks.adjustMenuItemCommercialStock(params, trx);
  }
  async findMenuRecipes(rid: string, menuItemId?: string, trx?: Knex | Knex.Transaction) {
    return this.menuStocks.findMenuRecipes(rid, menuItemId, trx);
  }
  async replaceMenuItemRecipe(rid: string, menuItemId: string, lines: Parameters<MenuStocksRepository['replaceMenuItemRecipe']>[2], trx?: Knex | Knex.Transaction) {
    return this.menuStocks.replaceMenuItemRecipe(rid, menuItemId, lines, trx);
  }
  async deductStocksForOrderItems(params: Parameters<MenuStocksRepository['deductStocksForOrderItems']>[0], trx?: Knex | Knex.Transaction) {
    return this.menuStocks.deductStocksForOrderItems(params, trx);
  }
  async deductSellableMenuStocks(params: Parameters<MenuStocksRepository['deductSellableMenuStocks']>[0], trx?: Knex | Knex.Transaction) {
    return this.menuStocks.deductSellableMenuStocks(params, trx);
  }
  async restoreStocksForCancelledOrder(params: Parameters<MenuStocksRepository['restoreStocksForCancelledOrder']>[0], trx?: Knex | Knex.Transaction) {
    return this.menuStocks.restoreStocksForCancelledOrder(params, trx);
  }
  async restoreSellableMenuStocksForCancelledOrder(params: Parameters<MenuStocksRepository['restoreSellableMenuStocksForCancelledOrder']>[0], trx?: Knex | Knex.Transaction) {
    return this.menuStocks.restoreSellableMenuStocksForCancelledOrder(params, trx);
  }

  // ── Orders, Sequences, Prep, Payments, Refunds & Receipts ─────────────────
  async findOrdersWithItems(rid: string, trx?: Knex | Knex.Transaction) {
    return this.ordersPayments.findOrdersWithItems(rid, trx);
  }
  async findOrderByIdempotencyKey(rid: string, key: string, trx?: Knex | Knex.Transaction) {
    return this.ordersPayments.findOrderByIdempotencyKey(rid, key, trx);
  }
  async findRestaurantTaxAndMode(rid: string, trx?: Knex | Knex.Transaction) {
    return this.ordersPayments.findRestaurantTaxAndMode(rid, trx);
  }
  async countOrders(rid: string, trx?: Knex | Knex.Transaction) {
    return this.ordersPayments.countOrders(rid, trx);
  }
  async allocateNextSequence(rid: string, kind: 'order' | 'b2b' | 'z' | 'purchaseOrder' | 'fne' | 'acc', trx: Knex | Knex.Transaction) {
    return this.ordersPayments.allocateNextSequence(rid, kind, trx);
  }
  async findMenuItemWithStation(menuItemId: string, rid: string, trx?: Knex | Knex.Transaction) {
    return this.ordersPayments.findMenuItemWithStation(menuItemId, rid, trx);
  }
  async insertPosOrder(params: Parameters<OrdersPaymentsRepository['insertPosOrder']>[0], trx?: Knex | Knex.Transaction) {
    return this.ordersPayments.insertPosOrder(params, trx);
  }
  async findOrderForUpdate(orderId: string, rid: string, trx?: Knex | Knex.Transaction) {
    return this.ordersPayments.findOrderForUpdate(orderId, rid, trx);
  }
  async findOrderItemsForPrep(orderId: string, trx?: Knex | Knex.Transaction) {
    return this.ordersPayments.findOrderItemsForPrep(orderId, trx);
  }
  async updateOrderItemsPrepStatusByIds(orderId: string, itemIds: string[], prepStatus: string, trx?: Knex | Knex.Transaction) {
    return this.ordersPayments.updateOrderItemsPrepStatusByIds(orderId, itemIds, prepStatus, trx);
  }
  async updateOrderStatusOnly(orderId: string, rid: string, status: string, trx?: Knex | Knex.Transaction) {
    return this.ordersPayments.updateOrderStatusOnly(orderId, rid, status, trx);
  }
  async updateOrderAndPrepStatus(orderId: string, rid: string, status: string, tableId: string | null, trx?: Knex | Knex.Transaction) {
    return this.ordersPayments.updateOrderAndPrepStatus(orderId, rid, status, tableId, trx);
  }
  async findPayments(rid: string, startDate?: string, endDate?: string, trx?: Knex | Knex.Transaction) {
    return this.ordersPayments.findPayments(rid, startDate, endDate, trx);
  }
  async hasPendingOrderPayments(orderId: string, rid: string, trx?: Knex | Knex.Transaction) {
    return this.ordersPayments.hasPendingOrderPayments(orderId, rid, trx);
  }
  async findPaymentByIdempotencyKey(rid: string, key: string, trx?: Knex | Knex.Transaction) {
    return this.ordersPayments.findPaymentByIdempotencyKey(rid, key, trx);
  }
  async findPaymentsByIdempotencyKeyGroup(rid: string, key: string, trx?: Knex | Knex.Transaction) {
    return this.ordersPayments.findPaymentsByIdempotencyKeyGroup(rid, key, trx);
  }
  async insertPaymentAndSettleOrder(params: Parameters<OrdersPaymentsRepository['insertPaymentAndSettleOrder']>[0], trx?: Knex | Knex.Transaction) {
    return this.ordersPayments.insertPaymentAndSettleOrder(params, trx);
  }
  async findPaymentRefundByIdempotencyKey(rid: string, paymentId: string, idempotencyKey: string, trx?: Knex | Knex.Transaction) {
    return this.ordersPayments.findPaymentRefundByIdempotencyKey(rid, paymentId, idempotencyKey, trx);
  }
  async findPaymentForRefund(paymentId: string, rid: string, trx?: Knex | Knex.Transaction) {
    return this.ordersPayments.findPaymentForRefund(paymentId, rid, trx);
  }
  async markPaymentRefunded(params: Parameters<OrdersPaymentsRepository['markPaymentRefunded']>[0], trx?: Knex | Knex.Transaction) {
    return this.ordersPayments.markPaymentRefunded(params, trx);
  }
  async findOrderForReceipt(orderId: string, rid: string, trx?: Knex | Knex.Transaction) {
    return this.ordersPayments.findOrderForReceipt(orderId, rid, trx);
  }

  // ── Tables, QR Codes & Spaces ─────────────────────────────────────────────
  async findTableById(tableId: string, rid: string, trx?: Knex | Knex.Transaction) {
    return this.tablesQr.findTableById(tableId, rid, trx);
  }
  async findTablesForUpdate(tableIds: string[], rid: string, trx?: Knex | Knex.Transaction) {
    return this.tablesQr.findTablesForUpdate(tableIds, rid, trx);
  }
  async releaseTableIfIdle(tableId: string | null | undefined, rid: string, trx?: Knex | Knex.Transaction) {
    return this.tablesQr.releaseTableIfIdle(tableId, rid, trx);
  }
  async findTablesWithQrAndActiveOrder(rid: string, trx?: Knex | Knex.Transaction) {
    return this.tablesQr.findTablesWithQrAndActiveOrder(rid, trx);
  }
  async findUnassignedQrCodes(rid: string, trx?: Knex | Knex.Transaction) {
    return this.tablesQr.findUnassignedQrCodes(rid, trx);
  }
  async createUnassignedQrCode(rid: string, trx?: Knex | Knex.Transaction) {
    return this.tablesQr.createUnassignedQrCode(rid, trx);
  }
  async assignQrCodeToTable(qrId: string, tableId: string, rid: string, trx?: Knex | Knex.Transaction) {
    return this.tablesQr.assignQrCodeToTable(qrId, tableId, rid, trx);
  }
  async findSpaces(rid: string, trx?: Knex | Knex.Transaction) {
    return this.tablesQr.findSpaces(rid, trx);
  }
  async findSpaceById(spaceId: string, rid: string, trx?: Knex | Knex.Transaction) {
    return this.tablesQr.findSpaceById(spaceId, rid, trx);
  }
  async findSpaceByName(rid: string, name: string, trx?: Knex | Knex.Transaction) {
    return this.tablesQr.findSpaceByName(rid, name, trx);
  }
  async createSpace(params: Parameters<TablesQrSpacesRepository['createSpace']>[0], trx?: Knex | Knex.Transaction) {
    return this.tablesQr.createSpace(params, trx);
  }
  async updateSpace(spaceId: string, rid: string, updates: Parameters<TablesQrSpacesRepository['updateSpace']>[2], trx?: Knex | Knex.Transaction) {
    return this.tablesQr.updateSpace(spaceId, rid, updates, trx);
  }
  async countTablesInSpace(spaceId: string, rid: string, trx?: Knex | Knex.Transaction) {
    return this.tablesQr.countTablesInSpace(spaceId, rid, trx);
  }
  async deleteSpace(spaceId: string, rid: string, trx?: Knex | Knex.Transaction) {
    return this.tablesQr.deleteSpace(spaceId, rid, trx);
  }
  async createTableWithQr(
    rid: string,
    zone: string,
    label: string,
    capacity: number,
    posX?: number,
    posY?: number,
    shape: 'ROUND' | 'RECT' | 'SQUARE' = 'ROUND',
    assignedWaiterUserId?: string | null,
    assignedWaiterName?: string,
    trx?: Knex | Knex.Transaction,
    spaceId?: string | null,
  ) {
    return this.tablesQr.createTableWithQr(
      rid,
      zone,
      label,
      capacity,
      posX,
      posY,
      shape,
      assignedWaiterUserId,
      assignedWaiterName,
      trx,
      spaceId,
    );
  }
  async updateTable(tableId: string, rid: string, updates: Parameters<TablesQrSpacesRepository['updateTable']>[2], trx?: Knex | Knex.Transaction) {
    return this.tablesQr.updateTable(tableId, rid, updates, trx);
  }
  async findActiveOrdersForTable(tableId: string, rid: string, trx?: Knex | Knex.Transaction) {
    return this.tablesQr.findActiveOrdersForTable(tableId, rid, trx);
  }
  async deleteTable(tableId: string, rid: string, trx?: Knex | Knex.Transaction) {
    return this.tablesQr.deleteTable(tableId, rid, trx);
  }
  async transferTableOrders(rid: string, sourceTableId: string, targetTableId: string, trx?: Knex | Knex.Transaction) {
    return this.tablesQr.transferTableOrders(rid, sourceTableId, targetTableId, trx);
  }
  async mergeTablesOrders(
    rid: string,
    sourceTableId: string,
    targetTableId: string,
    sourceOrders: Parameters<TablesQrSpacesRepository['mergeTablesOrders']>[3],
    targetActiveOrderId: string | null,
    trx?: Knex | Knex.Transaction,
  ) {
    return this.tablesQr.mergeTablesOrders(rid, sourceTableId, targetTableId, sourceOrders, targetActiveOrderId, trx);
  }
  async updateTableStatus(tableId: string, rid: string, status: string, trx?: Knex | Knex.Transaction) {
    return this.tablesQr.updateTableStatus(tableId, rid, status, trx);
  }
  async regenerateTableQr(tableId: string, rid: string, trx?: Knex | Knex.Transaction) {
    return this.tablesQr.regenerateTableQr(tableId, rid, trx);
  }

  // ── Stocks, Purchase Orders, Alert Settings & Notifications ───────────────
  async findStocksAndMovements(rid: string, trx?: Knex | Knex.Transaction) {
    return this.suppliersAlerts.findStocksAndMovements(rid, trx);
  }
  async createStockItem(params: Parameters<SuppliersAlertsRepository['createStockItem']>[0], trx?: Knex | Knex.Transaction) {
    return this.suppliersAlerts.createStockItem(params, trx);
  }
  async getRestaurantStockOutPolicy(rid: string, trx?: Knex | Knex.Transaction) {
    return this.suppliersAlerts.getRestaurantStockOutPolicy(rid, trx);
  }
  async findStocksForUpdate(stockIds: string[], rid: string, trx?: Knex | Knex.Transaction) {
    return this.suppliersAlerts.findStocksForUpdate(stockIds, rid, trx);
  }
  async findStockById(stockId: string, rid: string, trx?: Knex | Knex.Transaction) {
    return this.suppliersAlerts.findStockById(stockId, rid, trx);
  }
  async findLinkedControlledStockForBulk(bulkStockId: string, rid: string, trx?: Knex | Knex.Transaction) {
    return this.suppliersAlerts.findLinkedControlledStockForBulk(bulkStockId, rid, trx);
  }
  async updateStockItem(stockId: string, rid: string, updates: Parameters<SuppliersAlertsRepository['updateStockItem']>[2], trx?: Knex | Knex.Transaction) {
    return this.suppliersAlerts.updateStockItem(stockId, rid, updates, trx);
  }
  async countRecipeReferencesForStock(stockId: string, rid: string, trx?: Knex | Knex.Transaction) {
    return this.suppliersAlerts.countRecipeReferencesForStock(stockId, rid, trx);
  }
  async countStockDependencies(stockId: string, rid: string, trx?: Knex | Knex.Transaction) {
    return this.suppliersAlerts.countStockDependencies(stockId, rid, trx);
  }
  async deleteStockItem(stockId: string, rid: string, trx?: Knex | Knex.Transaction) {
    return this.suppliersAlerts.deleteStockItem(stockId, rid, trx);
  }
  async listRawStockCategories(rid: string, trx?: Knex | Knex.Transaction) {
    return this.suppliersAlerts.listRawStockCategories(rid, trx);
  }
  async ensureRawStockCategory(rid: string, rawName: string, trx?: Knex | Knex.Transaction) {
    return this.suppliersAlerts.ensureRawStockCategory(rid, rawName, trx);
  }
  async deleteRawStockCategory(categoryId: string, rid: string, trx?: Knex | Knex.Transaction) {
    return this.suppliersAlerts.deleteRawStockCategory(categoryId, rid, trx);
  }
  async findCriticalStocks(rid: string, trx?: Knex | Knex.Transaction) {
    return this.suppliersAlerts.findCriticalStocks(rid, trx);
  }
  async findPurchaseOrders(rid: string, trx?: Knex | Knex.Transaction) {
    return this.suppliersAlerts.findPurchaseOrders(rid, trx);
  }
  async countPurchaseOrders(rid: string, trx?: Knex | Knex.Transaction) {
    return this.suppliersAlerts.countPurchaseOrders(rid, trx);
  }
  async insertPurchaseOrder(params: Parameters<SuppliersAlertsRepository['insertPurchaseOrder']>[0], trx?: Knex | Knex.Transaction) {
    return this.suppliersAlerts.insertPurchaseOrder(params, trx);
  }
  async findPurchaseOrderById(poId: string, rid: string, trx?: Knex | Knex.Transaction) {
    return this.suppliersAlerts.findPurchaseOrderById(poId, rid, trx);
  }
  async updatePurchaseOrderStatus(poId: string, rid: string, status: string, receivedAt?: string | null, trx?: Knex | Knex.Transaction) {
    return this.suppliersAlerts.updatePurchaseOrderStatus(poId, rid, status, receivedAt, trx);
  }
  async applyStockMovement(params: Parameters<SuppliersAlertsRepository['applyStockMovement']>[0], trx?: Knex | Knex.Transaction) {
    return this.suppliersAlerts.applyStockMovement(params, trx);
  }
  async createPurchaseOrderExpenseIfMissing(params: Parameters<SuppliersAlertsRepository['createPurchaseOrderExpenseIfMissing']>[0], trx?: Knex | Knex.Transaction) {
    return this.suppliersAlerts.createPurchaseOrderExpenseIfMissing(params, trx);
  }
  async findRestaurantNameById(rid: string, trx?: Knex | Knex.Transaction) {
    return this.suppliersAlerts.findRestaurantNameById(rid, trx);
  }
  async findStockAlertSettings(rid: string, trx?: Knex | Knex.Transaction) {
    return this.suppliersAlerts.findStockAlertSettings(rid, trx);
  }
  async upsertStockAlertSettings(params: Parameters<SuppliersAlertsRepository['upsertStockAlertSettings']>[0], trx?: Knex | Knex.Transaction) {
    return this.suppliersAlerts.upsertStockAlertSettings(params, trx);
  }
  async findManagerEmailsForRestaurant(rid: string, trx?: Knex | Knex.Transaction) {
    return this.suppliersAlerts.findManagerEmailsForRestaurant(rid, trx);
  }
  async createNotification(params: Parameters<SuppliersAlertsRepository['createNotification']>[0], trx?: Knex | Knex.Transaction) {
    return this.suppliersAlerts.createNotification(params, trx);
  }
  async updateNotificationEmailStatus(notificationId: string, emailDispatched: boolean, emailStatus: 'SENT' | 'QUEUED_NO_SMTP' | 'SKIPPED' | 'FAILED', trx?: Knex | Knex.Transaction) {
    return this.suppliersAlerts.updateNotificationEmailStatus(notificationId, emailDispatched, emailStatus, trx);
  }
  async findNotificationOrderDetailsMap(rid: string, orderIds: string[], trx?: Knex | Knex.Transaction) {
    return this.suppliersAlerts.findNotificationOrderDetailsMap(rid, orderIds, trx);
  }
  async findNotificationsForRestaurant(rid: string, limit = 40, viewer?: { userId: string; role: string }, trx?: Knex | Knex.Transaction) {
    return this.suppliersAlerts.findNotificationsForRestaurant(rid, limit, viewer, trx);
  }
  async markNotificationsRead(rid: string, notificationId?: string, viewer?: { userId: string; role: string; allowStockAlertDismiss?: boolean }, trx?: Knex | Knex.Transaction) {
    return this.suppliersAlerts.markNotificationsRead(rid, notificationId, viewer, trx);
  }
  async findRecentStockAlerts(rid: string, limit = 15, trx?: Knex | Knex.Transaction) {
    return this.suppliersAlerts.findRecentStockAlerts(rid, limit, trx);
  }

  // ── Staff, PINs, CRM Customers & Reservations ─────────────────────────────
  async findStaffMembers(rid: string, trx?: Knex | Knex.Transaction) {
    return this.staffCrm.findStaffMembers(rid, trx);
  }
  async findPinDirectory(rid: string, trx?: Knex | Knex.Transaction) {
    return this.staffCrm.findPinDirectory(rid, trx);
  }
  async findPosPinOperators(rid: string, trx?: Knex | Knex.Transaction) {
    return this.staffCrm.findPosPinOperators(rid, trx);
  }
  async findUserByEmail(email: string, trx?: Knex | Knex.Transaction) {
    return this.staffCrm.findUserByEmail(email, trx);
  }
  async findUserByUsername(username: string, trx?: Knex | Knex.Transaction) {
    return this.staffCrm.findUserByUsername(username, trx);
  }
  async createStaffUserAndMember(params: Parameters<StaffCrmReservationsRepository['createStaffUserAndMember']>[0], trx?: Knex | Knex.Transaction) {
    return this.staffCrm.createStaffUserAndMember(params, trx);
  }
  async findMemberById(memberId: string, rid: string, trx?: Knex | Knex.Transaction) {
    return this.staffCrm.findMemberById(memberId, rid, trx);
  }
  async updateStaffMember(memberId: string, rid: string, userId: string, updates: Parameters<StaffCrmReservationsRepository['updateStaffMember']>[3], trx?: Knex | Knex.Transaction) {
    return this.staffCrm.updateStaffMember(memberId, rid, userId, updates, trx);
  }
  async deleteStaffMember(memberId: string, rid: string, userId: string, trx?: Knex | Knex.Transaction) {
    return this.staffCrm.deleteStaffMember(memberId, rid, userId, trx);
  }
  async findCustomers(rid: string, trx?: Knex | Knex.Transaction) {
    return this.staffCrm.findCustomers(rid, trx);
  }
  async findCustomerById(customerId: string, rid: string, trx?: Knex | Knex.Transaction) {
    return this.staffCrm.findCustomerById(customerId, rid, trx);
  }
  async createCustomer(params: Parameters<StaffCrmReservationsRepository['createCustomer']>[0], trx?: Knex | Knex.Transaction) {
    return this.staffCrm.createCustomer(params, trx);
  }
  async updateCustomer(customerId: string, rid: string, updates: Parameters<StaffCrmReservationsRepository['updateCustomer']>[2], trx?: Knex | Knex.Transaction) {
    return this.staffCrm.updateCustomer(customerId, rid, updates, trx);
  }
  async deleteCustomer(customerId: string, rid: string, trx?: Knex | Knex.Transaction) {
    return this.staffCrm.deleteCustomer(customerId, rid, trx);
  }
  async findReservations(rid: string, filters?: { date?: string; status?: string }, trx?: Knex | Knex.Transaction) {
    return this.staffCrm.findReservations(rid, filters, trx);
  }
  async assertTableReservationSlotAvailable(params: Parameters<StaffCrmReservationsRepository['assertTableReservationSlotAvailable']>[0], trx?: Knex | Knex.Transaction) {
    return this.staffCrm.assertTableReservationSlotAvailable(params, trx);
  }
  async createReservation(params: Parameters<StaffCrmReservationsRepository['createReservation']>[0], trx?: Knex | Knex.Transaction) {
    return this.staffCrm.createReservation(params, trx);
  }
  async findReservationById(id: string, rid: string, trx?: Knex | Knex.Transaction) {
    return this.staffCrm.findReservationById(id, rid, trx);
  }
  async updateReservationStatus(id: string, rid: string, status: string, trx?: Knex | Knex.Transaction) {
    return this.staffCrm.updateReservationStatus(id, rid, status, trx);
  }
  async updateReservation(id: string, rid: string, updates: Parameters<StaffCrmReservationsRepository['updateReservation']>[2], trx?: Knex | Knex.Transaction) {
    return this.staffCrm.updateReservation(id, rid, updates, trx);
  }
  async updateReservationWhatsappDispatch(id: string, rid: string, updates: Parameters<StaffCrmReservationsRepository['updateReservationWhatsappDispatch']>[2], trx?: Knex | Knex.Transaction) {
    return this.staffCrm.updateReservationWhatsappDispatch(id, rid, updates, trx);
  }

  // ── Settings, SaaS Billing, WhatsApp Logs & Support Tickets ───────────────
  async findRestaurantSettings(rid: string, trx?: Knex | Knex.Transaction) {
    return this.settingsBilling.findRestaurantSettings(rid, trx);
  }
  async findSubscriptionPortal(rid: string, trx?: Knex | Knex.Transaction) {
    return this.settingsBilling.findSubscriptionPortal(rid, trx);
  }
  async findPlanById(planId: string, trx?: Knex | Knex.Transaction) {
    return this.settingsBilling.findPlanById(planId, trx);
  }
  async findCurrentSubscriptionRow(rid: string, trx?: Knex | Knex.Transaction) {
    return this.settingsBilling.findCurrentSubscriptionRow(rid, trx);
  }
  async updateSubscriptionAutoRenew(rid: string, autoRenew: boolean, preferredPaymentMethod?: string, trx?: Knex | Knex.Transaction) {
    return this.settingsBilling.updateSubscriptionAutoRenew(rid, autoRenew, preferredPaymentMethod, trx);
  }
  async createPendingSubscriptionInvoice(params: Parameters<SettingsBillingRepository['createPendingSubscriptionInvoice']>[0], trx?: Knex | Knex.Transaction) {
    return this.settingsBilling.createPendingSubscriptionInvoice(params, trx);
  }
  async findSubscriptionInvoiceByIdOrToken(params: Parameters<SettingsBillingRepository['findSubscriptionInvoiceByIdOrToken']>[0], trx?: Knex | Knex.Transaction) {
    return this.settingsBilling.findSubscriptionInvoiceByIdOrToken(params, trx);
  }
  async markPendingSubscriptionInvoiceTerminalStatus(invoiceId: string, status: 'CANCELLED' | 'FAILED', trx?: Knex | Knex.Transaction) {
    return this.settingsBilling.markPendingSubscriptionInvoiceTerminalStatus(invoiceId, status, trx);
  }
  async completePendingSubscriptionInvoice(params: Parameters<SettingsBillingRepository['completePendingSubscriptionInvoice']>[0], trx?: Knex | Knex.Transaction) {
    return this.settingsBilling.completePendingSubscriptionInvoice(params, trx);
  }
  async activateRestaurantSubscriptionCheckout(params: Parameters<SettingsBillingRepository['activateRestaurantSubscriptionCheckout']>[0], trx?: Knex | Knex.Transaction) {
    return this.settingsBilling.activateRestaurantSubscriptionCheckout(params, trx);
  }
  async findWhatsappLogs(rid: string, limit = 30, trx?: Knex | Knex.Transaction) {
    return this.settingsBilling.findWhatsappLogs(rid, limit, trx);
  }
  async updateRestaurantSettings(rid: string, params: Parameters<SettingsBillingRepository['updateRestaurantSettings']>[1], trx?: Knex | Knex.Transaction) {
    return this.settingsBilling.updateRestaurantSettings(rid, params, trx);
  }
  async findTicketsForRestaurant(rid: string, trx?: Knex | Knex.Transaction) {
    return this.settingsBilling.findTicketsForRestaurant(rid, trx);
  }
  async createSupportTicket(params: Parameters<SettingsBillingRepository['createSupportTicket']>[0], trx?: Knex | Knex.Transaction) {
    return this.settingsBilling.createSupportTicket(params, trx);
  }
}

export const restaurantRepository = createScopedRepositoryProxy(
  new RestaurantRepository(),
);
