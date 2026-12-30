import { Router } from 'express';
import {
  bindTenantRlsScope,
  requireActiveRestaurant,
  requireAnyPermission,
  requireAuth,
  requirePermission,
  requirePlanFeature,
} from '../auth.ts';
import { restaurantController } from '../controllers/restaurantController.ts';
import { operationsController } from '../controllers/operationsController.ts';
import { resolveSafeBaseUrl } from '../controllers/authController.ts';
import {
  exportWorkspaceCsv,
  getWorkspaceActivitySummary,
  globalWorkspaceSearch,
} from '../services/workspaceService.ts';
import { handleControllerError } from '../services/errors.ts';
import { listUnifiedCrmContacts } from '../services/restaurant/unifiedCrmService.ts';
import { posOfflineVaultRouter } from './posOfflineVault.ts';
import { hotelRouter } from './hotel.ts';
import { validateBody, validateQuery } from '../validation/validate.ts';
import {
  adjustLoyaltySchema,
  assignQrToTableSchema,
  auditLogsQuerySchema,
  autoRenewSchema,
  clockWithPinSchema,
  closeRegisterSchema,
  createB2bInvoiceSchema,
  createBranchVenueSchema,
  createCategorySchema,
  createComboSchema,
  createCustomerSchema,
  createExpenseSchema,
  createInventoryCountSchema,
  createMenuItemSchema,
  createPosOrderSchema,
  createPromotionSchema,
  createPurchaseOrderSchema,
  createReservationSchema,
  createShiftSchema,
  createStaffSchema,
  createSpaceSchema,
  updateSpaceSchema,
  createStockSchema,
  createTableSchema,
  createTicketSchema,
  dateRangeQuerySchema,
  markNotificationsReadSchema,
  mergeTablesSchema,
  moveStockSchema,
  menuItemStockRestockSchema, menuItemStockAdjustmentSchema,
  reportManualStockDecreaseSchema,
  openRegisterSchema,
  ordersQuerySchema,
  payOrderSchema,
  paymentsQuerySchema,
  posPinSwitchSchema,
  printEscposSchema,
  recordWasteSchema,
  refundPaymentSchema,
  registerQuerySchema,
  renewSubscriptionSchema,
  replyReviewSchema,
  sendB2bInvoiceSchema,
  stockAlertConfigSchema,
  subscriptionCheckoutSchema,
  subscriptionVerifySchema,
  transferKitchenStockSchema,
  createRawStockCategorySchema,
  openStockControlSessionSchema,
  importToStockControlSessionSchema,
  closeStockControlSessionSchema,
  transferTableSchema,
  updateB2bInvoiceSchema,
  updateB2bStatusSchema,
  updateCategorySchema,
  updateComboSchema,
  updateCustomerSchema,
  updateExpenseSchema,
  updateMenuItemSchema,
  updateOrderItemPrepStatusSchema,
  updateOrderItemPrepStatusSchema as updateOrderPrepStatusSchema,
  updateOrderStatusSchema,
  updatePromotionSchema,
  updatePurchaseOrderStatusSchema,
  updateRecipeSchema,
  updateReservationSchema,
  updateReservationStatusSchema,
  updateSettingsSchema,
  updateStaffSchema,
  updateStockSchema,
  updateTableSchema,
  updateTableStatusSchema,
  whatsappReceiptSchema,
  reservationsQuerySchema,
  sendReservationWhatsappSchema,
  updateFneSettingsSchema,
  certifyFneInvoiceSchema,
  createFneCreditNoteSchema,
  accountingQuerySchema,
  createAccountingAccountSchema,
  toggleAccountingAccountSchema,
  createAccountingEntrySchema,
  createAccountingArchiveSchema,
  monthlyFiscalReportQuerySchema,
  treasuryQuerySchema,
  createTreasuryAccountSchema,
  updateTreasuryAccountSchema,
  manualTreasuryMovementSchema,
  transferTreasurySchema,
  createSupplierSchema,
  updateSupplierSchema,
  recordSupplierPaymentSchema,
  payrollQuerySchema,
  generatePayrollSchema,
  updatePayrollEntrySchema,
  payPayrollEntrySchema,
  customerCreditTxSchema,
  updateCustomerCreditLimitSchema,
  updateFinancialSettingsSchema,
  changeSubscriptionPlanSchema,
  cancelSubscriptionSchema,
  reactivateSubscriptionSchema,
  createOrganizationEstablishmentSchema,
  runDiagnosticSchema,
  runIntegrityTestsSchema,
} from '../validation/restaurantSchemas.ts';

export const restaurantRouter = Router();

restaurantRouter.use(requireAuth, requireActiveRestaurant, bindTenantRlsScope);
restaurantRouter.use('/pos-offline-vault', requirePlanFeature('offline_vault'), posOfflineVaultRouter);

// 1. OWNER / MANAGEMENT DASHBOARD
restaurantRouter.get(
  '/dashboard',
  requirePermission('dashboard:read'),
  restaurantController.getDashboard,
);

// 2. MENU & CATALOG
restaurantRouter.get(
  '/menu',
  requirePermission('menu:read'),
  restaurantController.getMenu,
);
restaurantRouter.post(
  '/menu/categories',
  requirePermission('menu:write'),
  validateBody(createCategorySchema),
  restaurantController.createCategory,
);
restaurantRouter.patch(
  '/menu/categories/:id',
  requirePermission('menu:write'),
  validateBody(updateCategorySchema),
  restaurantController.updateCategory,
);
restaurantRouter.delete(
  '/menu/categories/:id',
  requirePermission('menu:write'),
  restaurantController.deleteCategory,
);
restaurantRouter.post(
  '/menu/items',
  requirePermission('menu:write'),
  validateBody(createMenuItemSchema),
  restaurantController.createMenuItem,
);
restaurantRouter.post(
  '/menu/items/:id/stock',
  requirePermission('stocks:write'),
  requirePlanFeature('stocks_recipes'),
  validateBody(menuItemStockRestockSchema),
  restaurantController.addMenuItemStock,
);
restaurantRouter.post(
  '/menu/items/:id/stock-adjustment',
  requirePermission('stocks:write'),
  requirePlanFeature('stocks_recipes'),
  validateBody(menuItemStockAdjustmentSchema),
  restaurantController.adjustMenuItemStock,
);
restaurantRouter.patch(
  '/menu/items/:id',
  requirePermission('menu:write'),
  validateBody(updateMenuItemSchema),
  restaurantController.updateMenuItem,
);
restaurantRouter.delete(
  '/menu/items/:id',
  requirePermission('menu:write'),
  restaurantController.deleteMenuItem,
);
restaurantRouter.get(
  '/recipes',
  requirePermission('menu:write'),
  requirePlanFeature('stocks_recipes'),
  restaurantController.getRecipes,
);
restaurantRouter.put(
  '/menu/items/:id/recipe',
  requirePermission('menu:write'),
  requirePlanFeature('stocks_recipes'),
  validateBody(updateRecipeSchema),
  restaurantController.updateMenuItemRecipe,
);

// 3. ORDERS & KDS
restaurantRouter.get(
  '/orders',
  requirePermission('orders:read'),
  requirePlanFeature('orders'),
  validateQuery(ordersQuerySchema),
  restaurantController.getOrders,
);
restaurantRouter.post(
  '/orders',
  requirePermission('orders:write'),
  requirePlanFeature('orders'),
  validateBody(createPosOrderSchema),
  restaurantController.createPosOrder,
);
restaurantRouter.patch(
  '/orders/:id/prep-status',
  requireAnyPermission([
    'kitchen:write',
    'kitchen:write:KITCHEN',
    'kitchen:write:BAR',
  ]),
  requirePlanFeature('kds'),
  validateBody(updateOrderPrepStatusSchema),
  restaurantController.updateOrderPrepStatus,
);
restaurantRouter.patch(
  '/orders/:id/items/:itemId/prep-status',
  requireAnyPermission([
    'kitchen:write',
    'kitchen:write:KITCHEN',
    'kitchen:write:BAR',
  ]),
  requirePlanFeature('kds'),
  validateBody(updateOrderItemPrepStatusSchema),
  restaurantController.updateOrderItemPrepStatus,
);
restaurantRouter.patch(
  '/orders/:id/status',
  requireAnyPermission(['orders:write', 'kitchen:write']),
  requirePlanFeature('orders'),
  validateBody(updateOrderStatusSchema),
  restaurantController.updateOrderStatus,
);
restaurantRouter.post(
  '/orders/:id/whatsapp-receipt',
  requirePermission('orders:write'),
  requirePlanFeature('whatsapp'),
  validateBody(whatsappReceiptSchema),
  restaurantController.sendOrderWhatsappReceipt,
);

// 4. POS PAYMENTS & REFUNDS
restaurantRouter.get(
  '/payments',
  requireAnyPermission(['pos:use', 'finance:read']),
  requirePlanFeature('pos'),
  validateQuery(paymentsQuerySchema),
  restaurantController.getPayments,
);
restaurantRouter.post(
  '/orders/:id/pay',
  requirePermission('pos:pay'),
  requirePlanFeature('pos'),
  validateBody(payOrderSchema),
  restaurantController.payOrder,
);
restaurantRouter.get(
  '/pos/operators',
  requirePermission('pos:use'),
  requirePlanFeature('pos'),
  restaurantController.getPosPinOperators,
);
restaurantRouter.post(
  '/pos/pin-switch',
  requirePermission('pos:use'),
  requirePlanFeature('pos'),
  validateBody(posPinSwitchSchema),
  restaurantController.posPinSwitch,
);
restaurantRouter.post(
  '/payments/:id/refund',
  requirePermission('pos:refund'),
  requirePlanFeature('pos'),
  validateBody(refundPaymentSchema),
  restaurantController.refundPayment,
);

// 5. TABLES, SPACES & QR CODES
restaurantRouter.get(
  '/spaces',
  requirePermission('floor:read'),
  requirePlanFeature('tables_floor'),
  restaurantController.getSpaces,
);
restaurantRouter.post(
  '/spaces',
  requirePermission('floor:manage'),
  requirePlanFeature('tables_floor'),
  validateBody(createSpaceSchema),
  restaurantController.createSpace,
);
restaurantRouter.patch(
  '/spaces/:id',
  requirePermission('floor:manage'),
  requirePlanFeature('tables_floor'),
  validateBody(updateSpaceSchema),
  restaurantController.updateSpace,
);
restaurantRouter.delete(
  '/spaces/:id',
  requirePermission('floor:manage'),
  requirePlanFeature('tables_floor'),
  restaurantController.deleteSpace,
);
restaurantRouter.get(
  '/tables',
  requirePermission('floor:read'),
  requirePlanFeature('tables_floor'),
  restaurantController.getTables,
);
restaurantRouter.post(
  '/tables/qr',
  requirePermission('qr:manage'),
  requirePlanFeature('qr_menu'),
  restaurantController.createUnassignedQrCode,
);
restaurantRouter.patch(
  '/tables/:id/qr-assign',
  requirePermission('qr:manage'),
  requirePlanFeature('qr_menu'),
  validateBody(assignQrToTableSchema),
  restaurantController.assignQrToTable,
);
restaurantRouter.post(
  '/tables',
  requirePermission('floor:manage'),
  requirePlanFeature('tables_floor'),
  validateBody(createTableSchema),
  restaurantController.createTable,
);
restaurantRouter.patch(
  '/tables/:id',
  requirePermission('floor:manage'),
  requirePlanFeature('tables_floor'),
  validateBody(updateTableSchema),
  restaurantController.updateTable,
);
restaurantRouter.delete(
  '/tables/:id',
  requirePermission('floor:manage'),
  requirePlanFeature('tables_floor'),
  restaurantController.deleteTable,
);
restaurantRouter.post(
  '/tables/:id/transfer',
  requirePermission('floor:write'),
  requirePlanFeature('tables_floor'),
  validateBody(transferTableSchema),
  restaurantController.transferTable,
);
restaurantRouter.post(
  '/tables/:id/merge',
  requirePermission('floor:write'),
  requirePlanFeature('tables_floor'),
  validateBody(mergeTablesSchema),
  restaurantController.mergeTables,
);
restaurantRouter.patch(
  '/tables/:id/status',
  requirePermission('floor:write'),
  requirePlanFeature('tables_floor'),
  validateBody(updateTableStatusSchema),
  restaurantController.updateTableStatus,
);
restaurantRouter.post(
  '/tables/:id/qr-regenerate',
  requirePermission('qr:manage'),
  requirePlanFeature('qr_menu'),
  restaurantController.regenerateTableQr,
);

// 6. STOCKS, PURCHASE ORDERS & AUTOMATED ALERTS
restaurantRouter.use(
  ['/stocks', '/stock-control-sessions', '/purchase-orders'],
  requirePlanFeature('stocks_recipes'),
);
restaurantRouter.get(
  '/stocks',
  requirePermission('stocks:read'),
  restaurantController.getStocks,
);
restaurantRouter.post(
  '/stocks',
  requirePermission('stocks:write'),
  validateBody(createStockSchema),
  restaurantController.createStockItem,
);
restaurantRouter.patch(
  '/stocks/:id',
  requirePermission('stocks:write'),
  validateBody(updateStockSchema),
  restaurantController.updateStockItem,
);
restaurantRouter.delete(
  '/stocks/:id',
  requirePermission('stocks:write'),
  restaurantController.deleteStockItem,
);
restaurantRouter.post(
  '/stocks/:id/report-decrease',
  requirePermission('stocks:report-decrease'),
  validateBody(reportManualStockDecreaseSchema),
  restaurantController.reportManualStockDecrease,
);
restaurantRouter.post(
  '/stocks/kitchen-transfer',
  requirePermission('stocks:write'),
  validateBody(transferKitchenStockSchema),
  restaurantController.transferKitchenStock,
);
restaurantRouter.get(
  '/stocks/raw-categories',
  requirePermission('stocks:read'),
  restaurantController.listRawStockCategories,
);
restaurantRouter.post(
  '/stocks/raw-categories',
  requirePermission('stocks:write'),
  validateBody(createRawStockCategorySchema),
  restaurantController.createRawStockCategory,
);
restaurantRouter.delete(
  '/stocks/raw-categories/:id',
  requirePermission('stocks:write'),
  restaurantController.deleteRawStockCategory,
);
restaurantRouter.get(
  '/stock-control-sessions',
  requirePermission('stocks:read'),
  restaurantController.listStockControlSessions,
);
restaurantRouter.post(
  '/stock-control-sessions',
  requirePermission('stocks:write'),
  validateBody(openStockControlSessionSchema),
  restaurantController.openStockControlSession,
);
restaurantRouter.post(
  '/stock-control-sessions/:id/import',
  requirePermission('stocks:write'),
  validateBody(importToStockControlSessionSchema),
  restaurantController.importToStockControlSession,
);
restaurantRouter.post(
  '/stock-control-sessions/:id/close',
  requirePermission('stocks:write'),
  validateBody(closeStockControlSessionSchema),
  restaurantController.closeStockControlSession,
);
restaurantRouter.post(
  '/stocks/:id/move',
  requirePermission('stocks:write'),
  validateBody(moveStockSchema),
  restaurantController.moveStock,
);
restaurantRouter.get(
  '/purchase-orders',
  requirePermission('stocks:write'),
  restaurantController.getPurchaseOrders,
);
restaurantRouter.post(
  '/purchase-orders',
  requirePermission('stocks:write'),
  validateBody(createPurchaseOrderSchema),
  restaurantController.createPurchaseOrder,
);
restaurantRouter.patch(
  '/purchase-orders/:id/status',
  requirePermission('stocks:write'),
  validateBody(updatePurchaseOrderStatusSchema),
  restaurantController.updatePurchaseOrderStatus,
);
restaurantRouter.get(
  '/stocks/alerts/config',
  requirePermission('stocks:write'),
  restaurantController.getStockAlertConfig,
);
restaurantRouter.patch(
  '/stocks/alerts/config',
  requirePermission('stocks:write'),
  validateBody(stockAlertConfigSchema),
  restaurantController.updateStockAlertConfig,
);
restaurantRouter.post(
  '/stocks/:id/alert-test',
  requirePermission('stocks:write'),
  restaurantController.triggerManualStockAlert,
);
restaurantRouter.post(
  '/stocks/alerts/test-email',
  requirePermission('stocks:write'),
  restaurantController.testStockAlertEmail,
);
restaurantRouter.post(
  '/stocks/alerts/dispatch-critical',
  requirePermission('stocks:write'),
  restaurantController.dispatchCriticalStockAlerts,
);

// IN-APP NOTIFICATIONS
restaurantRouter.get(
  '/notifications',
  restaurantController.getNotifications,
);
restaurantRouter.patch(
  '/notifications/read',
  validateBody(markNotificationsReadSchema),
  restaurantController.markNotificationsRead,
);

// 7. STAFF, PIN DIRECTORY & GRANULAR PERMISSIONS
restaurantRouter.get(
  '/staff/pin-directory',
  requirePermission('floor:read'),
  restaurantController.getPinDirectory,
);
restaurantRouter.get(
  '/staff',
  requirePermission('staff:read'),
  restaurantController.getStaff,
);
restaurantRouter.post(
  '/staff',
  requirePermission('staff:manage'),
  validateBody(createStaffSchema),
  restaurantController.createStaff,
);
restaurantRouter.post(
  '/staff/:memberId/resend-invite',
  requirePermission('staff:manage'),
  restaurantController.resendStaffInvite,
);
restaurantRouter.patch(
  '/staff/:memberId',
  requirePermission('staff:manage'),
  validateBody(updateStaffSchema),
  restaurantController.updateStaff,
);
restaurantRouter.delete(
  '/staff/:memberId',
  requirePermission('staff:manage'),
  restaurantController.deleteStaff,
);

// 8. CUSTOMERS & RESERVATIONS
restaurantRouter.use('/customers', requirePlanFeature('customers_loyalty'));
restaurantRouter.use('/reservations', requirePlanFeature('reservations'));
restaurantRouter.get(
  '/customers',
  requirePermission('customers:read'),
  restaurantController.getCustomers,
);
restaurantRouter.post(
  '/customers',
  requirePermission('customers:write'),
  validateBody(createCustomerSchema),
  restaurantController.createCustomer,
);
restaurantRouter.patch(
  '/customers/:id',
  requirePermission('customers:write'),
  validateBody(updateCustomerSchema),
  restaurantController.updateCustomer,
);
restaurantRouter.delete(
  '/customers/:id',
  requirePermission('customers:write'),
  restaurantController.deleteCustomer,
);
restaurantRouter.get(
  '/crm/unified',
  requireAnyPermission(['customers:read', 'hotel:read']),
  async (req, res) => {
    try {
      const data = await listUnifiedCrmContacts(req.auth!, {
        search: typeof req.query.search === 'string' ? req.query.search : undefined,
        source: typeof req.query.source === 'string' ? req.query.source : undefined,
        limit:
          req.query.limit !== undefined ? Number(req.query.limit) : undefined,
      });
      res.json(data);
    } catch (err) {
      handleControllerError(res, err, 'Erreur chargement CRM unifié.');
    }
  },
);
restaurantRouter.get(
  '/reservations',
  requirePermission('reservations:read'),
  validateQuery(reservationsQuerySchema),
  restaurantController.getReservations,
);
restaurantRouter.post(
  '/reservations',
  requirePermission('reservations:write'),
  validateBody(createReservationSchema),
  restaurantController.createReservation,
);
restaurantRouter.patch(
  '/reservations/:id',
  requirePermission('reservations:write'),
  validateBody(updateReservationSchema),
  restaurantController.updateReservation,
);
restaurantRouter.patch(
  '/reservations/:id/status',
  requirePermission('reservations:write'),
  validateBody(updateReservationStatusSchema),
  restaurantController.updateReservationStatus,
);
restaurantRouter.post(
  '/reservations/:id/whatsapp',
  requirePermission('reservations:write'),
  requirePlanFeature('whatsapp'),
  validateBody(sendReservationWhatsappSchema),
  restaurantController.sendReservationWhatsapp,
);

// 9. FINANCE, EXPENSES, REPORTS & CSV EXPORT
restaurantRouter.use(['/finance', '/expenses', '/reports'], requirePlanFeature('finance_accounting'));
restaurantRouter.get(
  '/finance',
  requirePermission('finance:read'),
  validateQuery(dateRangeQuerySchema),
  restaurantController.getFinance,
);
restaurantRouter.post(
  '/expenses',
  requirePermission('finance:write'),
  validateBody(createExpenseSchema),
  restaurantController.createExpense,
);
restaurantRouter.patch(
  '/expenses/:id',
  requirePermission('finance:write'),
  validateBody(updateExpenseSchema),
  restaurantController.updateExpense,
);
restaurantRouter.delete(
  '/expenses/:id',
  requirePermission('finance:write'),
  restaurantController.deleteExpense,
);
restaurantRouter.get(
  '/reports/export',
  requirePermission('reports:read'),
  validateQuery(dateRangeQuerySchema),
  restaurantController.exportOrdersCsv,
);

// 10. SETTINGS, SAAS SUBSCRIPTION PORTAL, WHATSAPP & SUPPORT TICKETS
restaurantRouter.get(
  '/settings',
  requirePermission('settings:read'),
  restaurantController.getSettings,
);
restaurantRouter.patch(
  '/settings',
  requirePermission('settings:write'),
  validateBody(updateSettingsSchema),
  restaurantController.updateSettings,
);
restaurantRouter.get(
  '/subscription',
  requirePermission('settings:read'),
  restaurantController.getSubscriptionPortal,
);
restaurantRouter.post(
  '/subscription/checkout',
  requirePermission('settings:write'),
  validateBody(subscriptionCheckoutSchema),
  restaurantController.checkoutSubscription,
);
restaurantRouter.post(
  '/subscription/verify',
  requirePermission('settings:write'),
  validateBody(subscriptionVerifySchema),
  restaurantController.verifySubscription,
);
restaurantRouter.patch(
  '/subscription/auto-renew',
  requirePermission('settings:write'),
  validateBody(autoRenewSchema),
  restaurantController.updateAutoRenew,
);
restaurantRouter.post(
  '/subscription/renew-now',
  requirePermission('settings:write'),
  validateBody(renewSubscriptionSchema),
  restaurantController.renewSubscription,
);
restaurantRouter.post(
  '/subscription/change-plan',
  requirePermission('settings:write'),
  validateBody(changeSubscriptionPlanSchema),
  async (req, res) => {
    try {
      const { changeSubscriptionPlan } = await import('../services/saasBillingService.ts');
      const baseUrl = resolveSafeBaseUrl(req);
      const result = await changeSubscriptionPlan(req.auth!, req.body, baseUrl);
      res.json(result);
    } catch (err) {
      handleControllerError(res, err, 'Erreur changement de formule.');
    }
  },
);
restaurantRouter.post(
  '/subscription/cancel',
  requirePermission('settings:write'),
  validateBody(cancelSubscriptionSchema),
  async (req, res) => {
    try {
      const { cancelSubscription } = await import('../services/saasBillingService.ts');
      const result = await cancelSubscription(req.auth!, req.body);
      res.json(result);
    } catch (err) {
      handleControllerError(res, err, 'Erreur résiliation abonnement.');
    }
  },
);
restaurantRouter.post(
  '/subscription/reactivate',
  requirePermission('settings:write'),
  validateBody(reactivateSubscriptionSchema),
  async (req, res) => {
    try {
      const { reactivateSubscription } = await import('../services/saasBillingService.ts');
      const baseUrl = resolveSafeBaseUrl(req);
      const result = await reactivateSubscription(req.auth!, req.body, baseUrl);
      res.json(result);
    } catch (err) {
      handleControllerError(res, err, 'Erreur réactivation abonnement.');
    }
  },
);
restaurantRouter.get(
  '/subscription/history',
  requirePermission('settings:read'),
  async (req, res) => {
    try {
      const { listSaasBillingHistory } = await import('../services/saasBillingService.ts');
      const result = await listSaasBillingHistory(req.auth!.restaurantId!);
      res.json(result);
    } catch (err) {
      handleControllerError(res, err, 'Erreur chargement historique.');
    }
  },
);
restaurantRouter.post(
  '/subscription/notifications/:id/read',
  requirePermission('settings:read'),
  async (req, res) => {
    try {
      const { markSaasNotificationRead } = await import('../services/saasBillingService.ts');
      const result = await markSaasNotificationRead(req.auth!, String(req.params.id));
      res.json(result);
    } catch (err) {
      handleControllerError(res, err, 'Erreur notification.');
    }
  },
);
restaurantRouter.post(
  '/subscription/invoices/:id/reconcile',
  requirePermission('settings:write'),
  async (req, res) => {
    try {
      const { reconcileSaasInvoice } = await import('../services/saasBillingService.ts');
      const result = await reconcileSaasInvoice(req.auth!, String(req.params.id));
      res.json(result);
    } catch (err) {
      handleControllerError(res, err, 'Erreur vérification facture.');
    }
  },
);
restaurantRouter.get(
  '/subscription/providers',
  requirePermission('settings:read'),
  async (_req, res) => {
    const { SAAS_PAYMENT_PROVIDERS } = await import('../../shared/saasBilling.ts');
    res.json({ providers: SAAS_PAYMENT_PROVIDERS });
  },
);
restaurantRouter.get(
  '/organization',
  requirePermission('settings:read'),
  async (req, res) => {
    try {
      const { getOrganizationOverview } = await import('../services/saasBillingService.ts');
      const result = await getOrganizationOverview(req.auth!.restaurantId!);
      res.json(result);
    } catch (err) {
      handleControllerError(res, err, 'Erreur chargement organisation.');
    }
  },
);
restaurantRouter.post(
  '/organization/establishments',
  requirePermission('settings:write'),
  validateBody(createOrganizationEstablishmentSchema),
  async (req, res) => {
    try {
      const { createOrganizationEstablishment } = await import('../services/saasBillingService.ts');
      const result = await createOrganizationEstablishment(req.auth!, req.body);
      res.status(201).json(result);
    } catch (err) {
      handleControllerError(res, err, 'Erreur création établissement.');
    }
  },
);
restaurantRouter.get(
  '/whatsapp/logs',
  requirePermission('settings:read'),
  requirePlanFeature('whatsapp'),
  restaurantController.getWhatsappLogs,
);
restaurantRouter.post(
  '/print/escpos',
  requirePermission('pos:use'),
  requirePlanFeature('pos'),
  validateBody(printEscposSchema),
  restaurantController.printEscposTicket,
);
restaurantRouter.get(
  '/tickets',
  requirePermission('settings:read'),
  restaurantController.getTickets,
);
restaurantRouter.post(
  '/tickets',
  requireAnyPermission(['settings:write', 'finance:write']),
  validateBody(createTicketSchema),
  restaurantController.createTicket,
);
restaurantRouter.get(
  '/audit-logs',
  requirePermission('audit:read'),
  validateQuery(auditLogsQuerySchema),
  restaurantController.getAuditLogs,
);
restaurantRouter.get(
  '/audit-logs/verify',
  requirePermission('audit:read'),
  restaurantController.verifyAuditLogsChain,
);

// 11. COMBOS, HAPPY HOUR & PROMO CODES
restaurantRouter.get('/combos', requirePermission('menu:read'), operationsController.listCombos);
restaurantRouter.post(
  '/combos',
  requirePermission('menu:write'),
  validateBody(createComboSchema),
  operationsController.createCombo,
);
restaurantRouter.patch(
  '/combos/:id',
  requirePermission('menu:write'),
  validateBody(updateComboSchema),
  operationsController.updateCombo,
);
restaurantRouter.delete('/combos/:id', requirePermission('menu:write'), operationsController.deleteCombo);

restaurantRouter.get('/promotions', requirePermission('menu:read'), operationsController.listPromotions);
restaurantRouter.post(
  '/promotions',
  requirePermission('menu:write'),
  validateBody(createPromotionSchema),
  operationsController.createPromotion,
);
restaurantRouter.patch(
  '/promotions/:id',
  requirePermission('menu:write'),
  validateBody(updatePromotionSchema),
  operationsController.updatePromotion,
);
restaurantRouter.delete('/promotions/:id', requirePermission('menu:write'), operationsController.deletePromotion);

// 12. CASH REGISTER & Z-REPORTS
restaurantRouter.use('/pos/register', requirePlanFeature('pos'));
restaurantRouter.get(
  '/pos/register',
  requireAnyPermission(['pos:use', 'finance:read']),
  validateQuery(registerQuerySchema),
  operationsController.getRegisterState,
);
restaurantRouter.get(
  '/pos/register/calendar',
  requireAnyPermission(['pos:use', 'finance:read']),
  validateQuery(registerQuerySchema),
  operationsController.getRevenueCalendar,
);
restaurantRouter.post(
  '/pos/register/open',
  requirePermission('pos:pay'),
  validateBody(openRegisterSchema),
  operationsController.openRegister,
);
restaurantRouter.post(
  '/pos/register/close',
  requirePermission('pos:pay'),
  validateBody(closeRegisterSchema),
  operationsController.closeRegister,
);

// 13. TABLE CALLS (WAITER / BILL)
restaurantRouter.use('/table-calls', requirePlanFeature('orders'));
restaurantRouter.get('/table-calls', requirePermission('orders:read'), operationsController.listTableCalls);
restaurantRouter.post('/table-calls/:id/ack', requireAnyPermission(['orders:write', 'floor:write']), operationsController.acknowledgeTableCall);

// 14. LOYALTY & CUSTOMER REVIEWS
restaurantRouter.get('/customers/:id/loyalty', requirePermission('customers:read'), operationsController.getCustomerLoyalty);
restaurantRouter.post(
  '/customers/:id/loyalty/adjust',
  requirePermission('customers:write'),
  validateBody(adjustLoyaltySchema),
  operationsController.adjustCustomerLoyalty,
);
restaurantRouter.get('/reviews', requirePermission('customers:read'), requirePlanFeature('customers_loyalty'), operationsController.listReviews);
restaurantRouter.post(
  '/reviews/:id/reply',
  requirePermission('customers:write'),
  requirePlanFeature('customers_loyalty'),
  validateBody(replyReviewSchema),
  operationsController.replyReview,
);

// 15. INVENTORY COUNTS & TYPED WASTE
restaurantRouter.get('/inventory-counts', requirePermission('stocks:write'), requirePlanFeature('stocks_recipes'), operationsController.listInventoryCounts);
restaurantRouter.post(
  '/inventory-counts',
  requirePermission('stocks:write'),
  requirePlanFeature('stocks_recipes'),
  validateBody(createInventoryCountSchema),
  operationsController.createInventoryCount,
);
restaurantRouter.post(
  '/inventory-counts/:id/validate',
  requirePermission('stocks:write'),
  requirePlanFeature('stocks_recipes'),
  operationsController.validateInventoryCount,
);
restaurantRouter.post(
  '/stocks/:id/waste',
  requirePermission('stocks:write'),
  requirePlanFeature('stocks_recipes'),
  validateBody(recordWasteSchema),
  operationsController.recordWaste,
);

// 16. STAFF SHIFTS & PIN TIME CLOCK
restaurantRouter.use('/shifts', requirePlanFeature('staff_hr'));
restaurantRouter.get('/shifts', requirePermission('staff:read'), operationsController.listShiftsAndClocks);
restaurantRouter.post(
  '/shifts',
  requirePermission('staff:manage'),
  validateBody(createShiftSchema),
  operationsController.createShift,
);
restaurantRouter.delete('/shifts/:id', requirePermission('staff:manage'), operationsController.deleteShift);
restaurantRouter.post(
  '/shifts/clock',
  requirePermission('pos:use'),
  validateBody(clockWithPinSchema),
  operationsController.clockWithPin,
);

// 17. B2B PROFORMA & INVOICES
restaurantRouter.use('/b2b-invoices', requirePlanFeature('b2b_fne'));
restaurantRouter.get('/b2b-invoices', requirePermission('finance:read'), operationsController.listB2bInvoices);
restaurantRouter.post(
  '/b2b-invoices',
  requirePermission('finance:write'),
  validateBody(createB2bInvoiceSchema),
  operationsController.createB2bInvoice,
);
restaurantRouter.patch(
  '/b2b-invoices/:id',
  requirePermission('finance:write'),
  validateBody(updateB2bInvoiceSchema),
  operationsController.updateB2bInvoice,
);
restaurantRouter.delete('/b2b-invoices/:id', requirePermission('finance:write'), operationsController.deleteB2bInvoice);
restaurantRouter.patch(
  '/b2b-invoices/:id/status',
  requirePermission('finance:write'),
  validateBody(updateB2bStatusSchema),
  operationsController.updateB2bStatus,
);
restaurantRouter.post(
  '/b2b-invoices/:id/send',
  requirePermission('finance:write'),
  validateBody(sendB2bInvoiceSchema),
  operationsController.sendB2bInvoice,
);
restaurantRouter.post('/b2b-invoices/:id/convert', requirePermission('finance:write'), operationsController.convertProforma);

// 18. MULTI-VENUE BRANCHES & CONSOLIDATED VIEW
restaurantRouter.use('/venues', requirePlanFeature('multi_site'));
restaurantRouter.post(
  '/venues',
  requirePermission('settings:write'),
  validateBody(createBranchVenueSchema),
  operationsController.createBranchVenue,
);
restaurantRouter.get('/venues/consolidated', requirePermission('dashboard:read'), operationsController.getConsolidatedOverview);

// 19. FACTURE NORMALISEE ELECTRONIQUE (FNE)
restaurantRouter.use('/fne', requirePlanFeature('b2b_fne'));
restaurantRouter.get('/fne', requirePermission('finance:read'), restaurantController.getFneOverview);
restaurantRouter.patch(
  '/fne/settings',
  requirePermission('finance:write'),
  validateBody(updateFneSettingsSchema),
  restaurantController.updateFneSettings,
);
restaurantRouter.post(
  '/fne/certify',
  requirePermission('finance:write'),
  validateBody(certifyFneInvoiceSchema),
  restaurantController.certifyFneInvoice,
);
restaurantRouter.post(
  '/fne/:id/credit-note',
  requirePermission('finance:write'),
  validateBody(createFneCreditNoteSchema),
  restaurantController.issueFneCreditNote,
);
restaurantRouter.post(
  '/fne/:id/retry',
  requirePermission('finance:write'),
  restaurantController.retryFneInvoice,
);

// 20. COMPTABILITE GENERALE SYSCOHADA
restaurantRouter.use('/accounting', requirePlanFeature('finance_accounting'));
restaurantRouter.get(
  '/accounting',
  requirePermission('finance:read'),
  validateQuery(accountingQuerySchema),
  restaurantController.getAccountingWorkspace,
);
restaurantRouter.post(
  '/accounting/sync',
  requirePermission('finance:write'),
  restaurantController.syncAccounting,
);
restaurantRouter.post(
  '/accounting/accounts',
  requirePermission('finance:write'),
  validateBody(createAccountingAccountSchema),
  restaurantController.createAccountingAccount,
);
restaurantRouter.patch(
  '/accounting/accounts/:id',
  requirePermission('finance:write'),
  validateBody(toggleAccountingAccountSchema),
  restaurantController.toggleAccountingAccount,
);
restaurantRouter.post(
  '/accounting/entries',
  requirePermission('finance:write'),
  validateBody(createAccountingEntrySchema),
  restaurantController.createAccountingEntry,
);
restaurantRouter.post(
  '/accounting/entries/:id/reverse',
  requirePermission('finance:write'),
  restaurantController.reverseAccountingEntry,
);
restaurantRouter.get(
  '/accounting/export',
  requirePermission('reports:read'),
  validateQuery(accountingQuerySchema),
  restaurantController.exportAccountingCsv,
);
restaurantRouter.get(
  '/accounting/archives',
  requirePermission('finance:read'),
  restaurantController.listAccountingArchives,
);
restaurantRouter.post(
  '/accounting/archives',
  requirePermission('finance:write'),
  validateBody(createAccountingArchiveSchema),
  restaurantController.createAccountingArchive,
);
restaurantRouter.get(
  '/accounting/archives/:id/verify',
  requirePermission('finance:read'),
  restaurantController.verifyAccountingArchive,
);
restaurantRouter.post(
  '/accounting/archives/:id/verify',
  requirePermission('finance:read'),
  restaurantController.verifyAccountingArchive,
);
restaurantRouter.get(
  '/accounting/archives/:id/export',
  requirePermission('reports:read'),
  restaurantController.exportAccountingArchiveJson,
);
restaurantRouter.get(
  '/accounting/fiscal-report',
  requirePermission('reports:read'),
  validateQuery(monthlyFiscalReportQuerySchema),
  restaurantController.exportMonthlyFiscalReport,
);

// 21. ESPACE DE GESTION INTÉGRÉ
restaurantRouter.use('/management/payroll', requirePlanFeature('staff_hr'));
restaurantRouter.use(
  ['/management/overview', '/management/treasury', '/management/suppliers', '/management/customer-credits', '/management/controls', '/management/settings'],
  requirePlanFeature('finance_accounting'),
);
restaurantRouter.get(
  '/management/overview',
  requirePermission('finance:read'),
  validateQuery(dateRangeQuerySchema),
  restaurantController.getManagementOverview,
);
restaurantRouter.get(
  '/management/treasury',
  requirePermission('finance:read'),
  validateQuery(treasuryQuerySchema),
  restaurantController.listTreasury,
);
restaurantRouter.post(
  '/management/treasury/accounts',
  requirePermission('finance:write'),
  validateBody(createTreasuryAccountSchema),
  restaurantController.createTreasuryAccount,
);
restaurantRouter.patch(
  '/management/treasury/accounts/:id',
  requirePermission('finance:write'),
  validateBody(updateTreasuryAccountSchema),
  restaurantController.updateTreasuryAccount,
);
restaurantRouter.post(
  '/management/treasury/movements',
  requirePermission('finance:write'),
  validateBody(manualTreasuryMovementSchema),
  restaurantController.recordManualTreasuryMovement,
);
restaurantRouter.post(
  '/management/treasury/transfer',
  requirePermission('finance:write'),
  validateBody(transferTreasurySchema),
  restaurantController.transferTreasuryBetweenAccounts,
);
restaurantRouter.get(
  '/management/suppliers',
  requireAnyPermission(['finance:read', 'stocks:write']),
  restaurantController.listSuppliersAndPayments,
);
restaurantRouter.post(
  '/management/suppliers',
  requireAnyPermission(['finance:write', 'stocks:write']),
  validateBody(createSupplierSchema),
  restaurantController.createSupplier,
);
restaurantRouter.patch(
  '/management/suppliers/:id',
  requireAnyPermission(['finance:write', 'stocks:write']),
  validateBody(updateSupplierSchema),
  restaurantController.updateSupplier,
);
restaurantRouter.post(
  '/management/suppliers/payments',
  requirePermission('finance:write'),
  validateBody(recordSupplierPaymentSchema),
  restaurantController.recordSupplierPayment,
);
restaurantRouter.get(
  '/management/payroll',
  requireAnyPermission(['staff:read', 'finance:read']),
  validateQuery(payrollQuerySchema),
  restaurantController.listPayroll,
);
restaurantRouter.post(
  '/management/payroll/generate',
  requireAnyPermission(['staff:manage', 'finance:write']),
  validateBody(generatePayrollSchema),
  restaurantController.generatePayrollForMonth,
);
restaurantRouter.patch(
  '/management/payroll/:id',
  requireAnyPermission(['staff:manage', 'finance:write']),
  validateBody(updatePayrollEntrySchema),
  restaurantController.updatePayrollEntry,
);
restaurantRouter.post(
  '/management/payroll/:id/pay',
  requirePermission('finance:write'),
  validateBody(payPayrollEntrySchema),
  restaurantController.payPayrollEntry,
);
restaurantRouter.get(
  '/management/customer-credits',
  requireAnyPermission(['customers:read', 'finance:read']),
  restaurantController.listCustomerCredits,
);
restaurantRouter.post(
  '/management/customer-credits/:customerId/transactions',
  requireAnyPermission(['customers:write', 'finance:write']),
  validateBody(customerCreditTxSchema),
  restaurantController.recordCustomerCreditTx,
);
restaurantRouter.patch(
  '/management/customer-credits/:customerId/limit',
  requireAnyPermission(['customers:write', 'finance:write']),
  validateBody(updateCustomerCreditLimitSchema),
  restaurantController.updateCustomerCreditLimit,
);
restaurantRouter.get(
  '/management/controls',
  requireAnyPermission(['finance:read', 'audit:read']),
  restaurantController.getControlsAndAnomalies,
);
restaurantRouter.get(
  '/management/settings',
  requireAnyPermission(['finance:read', 'settings:read']),
  restaurantController.getFinancialSettings,
);
restaurantRouter.patch(
  '/management/settings',
  requireAnyPermission(['finance:write', 'settings:write']),
  validateBody(updateFinancialSettingsSchema),
  restaurantController.updateFinancialSettings,
);

// 22. DIAGNOSTIC SYSTÈME INTERACTIF
restaurantRouter.post(
  '/diagnostic/run',
  requirePermission('settings:read'),
  validateBody(runDiagnosticSchema),
  restaurantController.runDiagnostic,
);
restaurantRouter.post(
  '/diagnostic/integrity-tests',
  requirePermission('settings:read'),
  validateBody(runIntegrityTestsSchema),
  restaurantController.runIntegrityTests,
);

// 22b. RECHERCHE GLOBALE, EXPORTS CSV AUTORISÉS & ACTIVITÉ
restaurantRouter.get('/search', async (req, res) => {
  try {
    const q = typeof req.query.q === 'string' ? req.query.q : '';
    const limit = typeof req.query.limit === 'string' ? Number(req.query.limit) : 24;
    const data = await globalWorkspaceSearch(req.auth!, q, { limit });
    res.json(data);
  } catch (err: unknown) {
    handleControllerError(res, err, 'Erreur lors de la recherche globale.');
  }
});

restaurantRouter.get('/exports/:entity', async (req, res) => {
  try {
    const { entity } = req.params;
    const data = await exportWorkspaceCsv(req.auth!, entity, {
      search: typeof req.query.search === 'string' ? req.query.search : undefined,
      status: typeof req.query.status === 'string' ? req.query.status : undefined,
      from: typeof req.query.from === 'string' ? req.query.from : undefined,
      to: typeof req.query.to === 'string' ? req.query.to : undefined,
    });
    res.setHeader('Content-Type', 'text/csv; charset=utf-8');
    res.setHeader(
      'Content-Disposition',
      `attachment; filename="${data.filename.replace(/[^a-zA-Z0-9._-]/g, '_')}"`,
    );
    res.setHeader('X-Export-Row-Count', String(data.rowCount));
    res.setHeader('Cache-Control', 'no-store');
    res.status(200).send(data.csv);
  } catch (err: unknown) {
    handleControllerError(res, err, 'Erreur lors de l’export CSV.');
  }
});

restaurantRouter.get('/activity-summary', async (req, res) => {
  try {
    const limit = typeof req.query.limit === 'string' ? Number(req.query.limit) : 12;
    const data = await getWorkspaceActivitySummary(req.auth!, limit);
    res.json(data);
  } catch (err: unknown) {
    handleControllerError(res, err, 'Erreur lors du chargement de l’activité.');
  }
});

// 23. MODULE HÔTEL (PMS) — Protégé par l'option d'abonnement hotel_pms
restaurantRouter.use('/hotel', requirePlanFeature('hotel_pms'), hotelRouter);

