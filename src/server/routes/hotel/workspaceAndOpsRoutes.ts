import { Router } from 'express';
import { requireAnyPermission, requirePermission } from '../../auth.ts';
import { validateBody, validateQuery } from '../../validation/validate.ts';
import { handleControllerError, AppError } from '../../services/errors.ts';
import {
  addFolioItem,
  addHotelPayment,
  cancelStay,
  checkAvailability,
  checkAvailabilityConflict,
  checkInStay,
  checkOutStay,
  createMultiRoomStay,
  createRoom,
  createRoomBlock,
  createRoomType,
  createStay,
  deleteRoom,
  deleteRoomType,
  getHotelDashboard,
  getStayDetail,
  getStayHistory,
  listRoomBlocks,
  listRooms,
  listRoomTypes,
  listStays,
  releaseRoomBlock,
  removeFolioItem,
  updateHousekeepingStatus,
  updateRoom,
  updateRoomType,
  updateStay,
} from '../../services/restaurant/hotelService.ts';
import {
  createHotelExpense,
  deleteHotelExpense,
  exportHotelFinanceCsv,
  getHotelFinanceSummary,
  listHotelExpenses,
  updateHotelExpense,
} from '../../services/restaurant/hotelFinanceService.ts';
import {
  getHotelSettings,
  updateHotelSettings,
} from '../../services/restaurant/hotelSettingsService.ts';
import {
  createHotelB2bInvoice,
  createHotelPayrollEntry,
  createHotelPurchaseOrder,
  createHotelSupplier,
  deleteHotelB2bInvoice,
  deleteHotelPayrollEntry,
  deleteHotelPurchaseOrder,
  deleteHotelSupplier,
  getHotelCashierWorkspace,
  getHotelFinanceWorkspace,
  openHotelCashSession,
  closeHotelCashSession,
  updateHotelB2bInvoice,
  updateHotelPayrollEntry,
  updateHotelPurchaseOrder,
  updateHotelSupplier,
} from '../../services/restaurant/hotelFinanceWorkspaceService.ts';
import {
  calculatePriceQuote,
  chargeRestaurantOrderToRoom,
  createCompany,
  createGuest,
  createHotelRestaurantOrder,
  createIcalFeed,
  createInventoryItem,
  createMaintenanceTicket,
  createRateRule,
  createServiceRequest,
  deleteCompany,
  deleteGuest,
  deleteIcalFeed,
  deleteInventoryItem,
  deleteMaintenanceTicket,
  deleteRateRule,
  exportPoliceRegisterCsv,
  getStayInvoicePayload,
  listActiveOccupiedStaysForPos,
  listCompanies,
  listGuests,
  listHotelMessages,
  listIcalFeeds,
  listInventoryItems,
  listInventoryMovements,
  getRoomMaintenanceHistory,
  listMaintenanceTickets,
  validateMaintenanceReturnToService,
  listNightAudits,
  listRateRules,
  listServiceRequests,
  recordInventoryMovement,
  runNightAudit,
  sendHotelMessage,
  syncIcalFeed,
  updateCompany,
  updateGuest,
  updateInventoryItem,
  updateMaintenanceTicket,
  updateRateRule,
  updateServiceRequestStatus,
} from '../../services/restaurant/hotelSuiteService.ts';
import {
  accessGuestDocument,
  adjustGuestLoyaltyPoints,
  anonymizeGuest,
  createCampaign,
  createCompanyContract,
  createGuestComplaint,
  createGuestDocument,
  deleteCompanyContract,
  deleteGuestComplaint,
  deleteGuestDocument,
  getCompanyDetail360,
  getCrmOverview,
  getGuestProfile360,
  listAutomationRules,
  listCampaigns,
  listCompanyContracts,
  listGuestComplaints,
  listGuestDocuments,
  listLoyaltyTransactions,
  listRetentionCandidates,
  listSensitiveAccessLogs,
  revealGuestSensitiveData,
  sendCampaign,
  updateCompanyContract,
  updateGuestComplaint,
  updateGuestConsent,
  upsertAutomationRule,
} from '../../services/restaurant/hotelCrmService.ts';
import {
  billComplexOrderToFolio,
  createComplexServiceOrder,
  createHousekeepingTask,
  createLostAndFound,
  deleteComplexCatalogItem,
  getOperationsSummary,
  inspectHousekeepingTask,
  listAssignableHotelStaff,
  listComplexCatalog,
  listComplexServiceOrders,
  listHousekeepingLogs,
  listHousekeepingTasks,
  listLostAndFound,
  listOpsNotifications,
  markAllOpsNotificationsRead,
  markOpsNotificationRead,
  reportHousekeepingAnomaly,
  updateComplexServiceOrder,
  updateHousekeepingTask,
  updateLostAndFound,
  upsertComplexCatalogItem,
} from '../../services/restaurant/hotelOperationsService.ts';
import {
  createIntercompanySettlement,
  createInterEntityRequest,
  getBreakfastForecast,
  getComplexDirectionOverview,
  getComplexLivePulse,
  listInterEntityRequests,
  updateInterEntityRequestStatus,
} from '../../services/restaurant/complexDirectionService.ts';
import {
  createHotelEmployee,
  deleteHotelEmployee,
  listHotelEmployees,
  updateHotelEmployee,
  upsertHotelEmployeeAccess,
} from '../../services/restaurant/hotelStaffService.ts';
import {
  cancelHotelStaySchema,
  checkOutHotelStaySchema,
  createHotelExpenseSchema,
  createHotelFolioItemSchema,
  createHotelPaymentSchema,
  createHotelRoomBlockSchema,
  createHotelRoomSchema,
  createHotelRoomTypeSchema,
  createHotelStaySchema,
  createMultiRoomStaySchema,
  hotelAvailabilityConflictQuerySchema,
  hotelAvailabilityQuerySchema,
  hotelDashboardQuerySchema,
  hotelFinanceQuerySchema,
  listHotelStaysQuerySchema,
  updateHotelExpenseSchema,
  updateHotelHousekeepingSchema,
  updateHotelRoomSchema,
  updateHotelRoomTypeSchema,
  updateHotelSettingsSchema,
  updateHotelStaySchema,
  createHotelGuestSchema,
  updateHotelGuestSchema,
  createHotelCompanySchema,
  updateHotelCompanySchema,
  createHotelRateRuleSchema,
  updateHotelRateRuleSchema,
  hotelPriceQuoteQuerySchema,
  createHotelMaintenanceTicketSchema,
  updateHotelMaintenanceTicketSchema,
  createHotelInventoryItemSchema,
  updateHotelInventoryItemSchema,
  createHotelInventoryMovementSchema,
  createHotelServiceRequestSchema,
  updateHotelServiceRequestSchema,
  createHotelIcalFeedSchema,
  runHotelNightAuditSchema,
  sendHotelMessageSchema,
  chargeOrderToRoomSchema,
  createHotelRestaurantOrderSchema,
  createHotelSupplierSchema,
  updateHotelSupplierSchema,
  createHotelPurchaseOrderSchema,
  updateHotelPurchaseOrderSchema,
  openHotelCashSessionSchema,
  closeHotelCashSessionSchema,
  createHotelPayrollSchema,
  updateHotelPayrollSchema,
  createHotelB2bInvoiceSchema,
  updateHotelB2bInvoiceSchema,
  createIntercompanySettlementSchema,
  createInterEntityRequestSchema,
  updateInterEntityRequestSchema,
  createHotelEmployeeSchema,
  updateHotelEmployeeSchema,
  upsertHotelEmployeeAccessSchema,
  validateMaintenanceReturnSchema,
  createHousekeepingTaskSchema,
  updateHousekeepingTaskSchema,
  inspectHousekeepingTaskSchema,
  reportHousekeepingAnomalySchema,
  createLostAndFoundSchema,
  updateLostAndFoundSchema,
  upsertComplexCatalogItemSchema,
  createComplexServiceOrderSchema,
  updateComplexServiceOrderSchema,
  billComplexOrderToFolioSchema,
  revealGuestSensitiveSchema,
  createGuestDocumentSchema,
  accessGuestDocumentSchema,
  createGuestComplaintSchema,
  updateGuestComplaintSchema,
  adjustGuestLoyaltySchema,
  createCompanyContractSchema,
  updateCompanyContractSchema,
  createCrmCampaignSchema,
  upsertCrmAutomationRuleSchema,
  updateGuestConsentSchema,
  anonymizeGuestSchema,
} from '../../validation/hotelSchemas.ts';
import type {
  HotelComplexServiceCategory,
  HotelComplexServiceOrderStatus,
  HotelExpenseCategory,
  HotelHousekeepingTaskStatus,
  HotelLostItemStatus,
  HotelMaintenanceStatus,
  HotelMessageEventType,
  HotelOpsNotificationTargetDept,
  HotelServiceRequestStatus,
  HotelStayStatus,
} from '../../../shared/hotel.ts';

export function requireRid(req: import('express').Request): string {
  const rid = req.auth?.restaurantId;
  if (!rid) {
    throw new AppError(403, 'Aucun établissement actif dans la session.');
  }
  return rid;
}

export function registerHotelWorkspaceAndOpsRoutes(hotelRouter: Router): void {
// =========================================================================
// WORKSPACE FINANCE 100% HÔTEL (12 MODULES + B2B & FNE ISOLÉS)
// =========================================================================

hotelRouter.get(
  '/finance/workspace',
  requirePermission('finance:read'),
  validateQuery(hotelFinanceQuerySchema),
  async (req, res) => {
    try {
      const rid = requireRid(req);
      const q = res.locals.validatedQuery as { from?: string; to?: string };
      const workspace = await getHotelFinanceWorkspace(rid, q);
      res.json(workspace);
    } catch (err) {
      handleControllerError(res, err, 'Impossible de charger l’espace financier hôtel.');
    }
  },
);

// Fournisseurs hôtel
hotelRouter.post(
  '/finance/suppliers',
  requirePermission('finance:write'),
  validateBody(createHotelSupplierSchema),
  async (req, res) => {
    try {
      const rid = requireRid(req);
      const supplier = await createHotelSupplier(rid, req.auth!, req.body);
      res.status(201).json({ supplier });
    } catch (err) {
      handleControllerError(res, err, 'Impossible d’ajouter le fournisseur hôtel.');
    }
  },
);

hotelRouter.patch(
  '/finance/suppliers/:id',
  requirePermission('finance:write'),
  validateBody(updateHotelSupplierSchema),
  async (req, res) => {
    try {
      const rid = requireRid(req);
      const supplier = await updateHotelSupplier(rid, req.auth!, String(req.params.id), req.body);
      res.json({ supplier });
    } catch (err) {
      handleControllerError(res, err, 'Impossible de modifier le fournisseur hôtel.');
    }
  },
);

hotelRouter.delete('/finance/suppliers/:id', requirePermission('finance:write'), async (req, res) => {
  try {
    const rid = requireRid(req);
    await deleteHotelSupplier(rid, req.auth!, String(req.params.id));
    res.json({ ok: true });
  } catch (err) {
    handleControllerError(res, err, 'Impossible de supprimer le fournisseur hôtel.');
  }
});

// Bons de commande hôtel
hotelRouter.post(
  '/finance/purchase-orders',
  requirePermission('finance:write'),
  validateBody(createHotelPurchaseOrderSchema),
  async (req, res) => {
    try {
      const rid = requireRid(req);
      const purchaseOrder = await createHotelPurchaseOrder(rid, req.auth!, req.body);
      res.status(201).json({ purchaseOrder });
    } catch (err) {
      handleControllerError(res, err, 'Impossible de créer le bon de commande hôtel.');
    }
  },
);

hotelRouter.patch(
  '/finance/purchase-orders/:id',
  requirePermission('finance:write'),
  validateBody(updateHotelPurchaseOrderSchema),
  async (req, res) => {
    try {
      const rid = requireRid(req);
      const purchaseOrder = await updateHotelPurchaseOrder(rid, req.auth!, String(req.params.id), req.body);
      res.json({ purchaseOrder });
    } catch (err) {
      handleControllerError(res, err, 'Impossible de modifier le bon de commande hôtel.');
    }
  },
);

hotelRouter.delete('/finance/purchase-orders/:id', requirePermission('finance:write'), async (req, res) => {
  try {
    const rid = requireRid(req);
    await deleteHotelPurchaseOrder(rid, req.auth!, String(req.params.id));
    res.json({ ok: true });
  } catch (err) {
    handleControllerError(res, err, 'Impossible de supprimer le bon de commande hôtel.');
  }
});

// Caisses réception hôtel
hotelRouter.post(
  '/finance/cash-sessions/open',
  requirePermission('finance:write'),
  validateBody(openHotelCashSessionSchema),
  async (req, res) => {
    try {
      const rid = requireRid(req);
      const session = await openHotelCashSession(rid, req.auth!, req.body);
      res.status(201).json({ session });
    } catch (err) {
      handleControllerError(res, err, 'Impossible d’ouvrir la caisse réception.');
    }
  },
);

hotelRouter.post(
  '/finance/cash-sessions/:id/close',
  requirePermission('finance:write'),
  validateBody(closeHotelCashSessionSchema),
  async (req, res) => {
    try {
      const rid = requireRid(req);
      const session = await closeHotelCashSession(rid, req.auth!, String(req.params.id), req.body);
      res.json({ session });
    } catch (err) {
      handleControllerError(res, err, 'Impossible de clôturer la caisse réception.');
    }
  },
);

// Personnel & paie hôtel
hotelRouter.post(
  '/finance/payroll',
  requirePermission('finance:write'),
  validateBody(createHotelPayrollSchema),
  async (req, res) => {
    try {
      const rid = requireRid(req);
      const entry = await createHotelPayrollEntry(rid, req.auth!, req.body);
      res.status(201).json({ entry });
    } catch (err) {
      handleControllerError(res, err, 'Impossible d’enregistrer la rémunération hôtel.');
    }
  },
);

hotelRouter.patch(
  '/finance/payroll/:id',
  requirePermission('finance:write'),
  validateBody(updateHotelPayrollSchema),
  async (req, res) => {
    try {
      const rid = requireRid(req);
      const entry = await updateHotelPayrollEntry(rid, req.auth!, String(req.params.id), req.body);
      res.json({ entry });
    } catch (err) {
      handleControllerError(res, err, 'Impossible de modifier la fiche de paie hôtel.');
    }
  },
);

hotelRouter.delete('/finance/payroll/:id', requirePermission('finance:write'), async (req, res) => {
  try {
    const rid = requireRid(req);
    await deleteHotelPayrollEntry(rid, req.auth!, String(req.params.id));
    res.json({ ok: true });
  } catch (err) {
    handleControllerError(res, err, 'Impossible de supprimer la fiche de paie hôtel.');
  }
});

// Factures B2B & FNE hôtel
hotelRouter.post(
  '/finance/b2b-invoices',
  requirePermission('finance:write'),
  validateBody(createHotelB2bInvoiceSchema),
  async (req, res) => {
    try {
      const rid = requireRid(req);
      const invoice = await createHotelB2bInvoice(rid, req.auth!, req.body);
      res.status(201).json({ invoice });
    } catch (err) {
      handleControllerError(res, err, 'Impossible de créer le document B2B hôtel.');
    }
  },
);

hotelRouter.patch(
  '/finance/b2b-invoices/:id',
  requirePermission('finance:write'),
  validateBody(updateHotelB2bInvoiceSchema),
  async (req, res) => {
    try {
      const rid = requireRid(req);
      const invoice = await updateHotelB2bInvoice(rid, req.auth!, String(req.params.id), req.body);
      res.json({ invoice });
    } catch (err) {
      handleControllerError(res, err, 'Impossible de modifier le document B2B hôtel.');
    }
  },
);

hotelRouter.delete('/finance/b2b-invoices/:id', requirePermission('finance:write'), async (req, res) => {
  try {
    const rid = requireRid(req);
    await deleteHotelB2bInvoice(rid, req.auth!, String(req.params.id));
    res.json({ ok: true });
  } catch (err) {
    handleControllerError(res, err, 'Impossible de supprimer le document B2B hôtel.');
  }
});

// =========================================================================
// DIRECTION DU COMPLEXE & FLUX BIDIRECTIONNELS HÔTEL ↔ RESTAURANT
// =========================================================================

hotelRouter.get(
  '/direction/live-pulse',
  requireAnyPermission(['hotel:read', 'finance:read', 'dashboard:read']),
  async (req, res) => {
    try {
      const rid = requireRid(req);
      const pulse = await getComplexLivePulse(rid);
      res.json(pulse);
    } catch (err) {
      handleControllerError(res, err, 'Impossible de charger les indicateurs temps réel du complexe.');
    }
  },
);

hotelRouter.get(
  '/direction/overview',
  requirePermission('finance:read'),
  validateQuery(hotelFinanceQuerySchema),
  async (req, res) => {
    try {
      const rid = requireRid(req);
      const q = res.locals.validatedQuery as { from?: string; to?: string };
      const overview = await getComplexDirectionOverview(rid, q);
      res.json(overview);
    } catch (err) {
      handleControllerError(res, err, 'Impossible de charger le cockpit Direction Complexe.');
    }
  },
);

hotelRouter.get(
  '/direction/breakfast-forecast',
  requireAnyPermission(['hotel:read', 'orders:read', 'kitchen:read']),
  async (req, res) => {
    try {
      const rid = requireRid(req);
      const forecast = await getBreakfastForecast(rid);
      res.json({ forecast });
    } catch (err) {
      handleControllerError(res, err, 'Impossible de charger la prévision petits-déjeuners.');
    }
  },
);

hotelRouter.get(
  '/direction/requests',
  requireAnyPermission(['hotel:read', 'orders:read', 'kitchen:read']),
  async (req, res) => {
    try {
      const rid = requireRid(req);
      const status = typeof req.query.status === 'string' ? req.query.status : undefined;
      const direction = typeof req.query.direction === 'string' ? req.query.direction : undefined;
      const requests = await listInterEntityRequests(rid, { status, direction });
      res.json({ requests });
    } catch (err) {
      handleControllerError(res, err, 'Impossible de charger les demandes inter-entités.');
    }
  },
);

hotelRouter.post(
  '/direction/requests',
  requireAnyPermission(['hotel:write', 'orders:write']),
  validateBody(createInterEntityRequestSchema),
  async (req, res) => {
    try {
      const rid = requireRid(req);
      const request = await createInterEntityRequest(rid, req.auth!, req.body);
      res.status(201).json({ request });
    } catch (err) {
      handleControllerError(res, err, 'Impossible de créer la demande inter-entités.');
    }
  },
);

hotelRouter.patch(
  '/direction/requests/:id',
  requireAnyPermission(['hotel:write', 'orders:write']),
  validateBody(updateInterEntityRequestSchema),
  async (req, res) => {
    try {
      const rid = requireRid(req);
      const request = await updateInterEntityRequestStatus(
        rid,
        req.auth!,
        String(req.params.id),
        req.body.status,
      );
      res.json({ request });
    } catch (err) {
      handleControllerError(res, err, 'Impossible de mettre à jour la demande inter-entités.');
    }
  },
);

hotelRouter.post(
  '/direction/settlements',
  requirePermission('finance:write'),
  validateBody(createIntercompanySettlementSchema),
  async (req, res) => {
    try {
      const rid = requireRid(req);
      const settlement = await createIntercompanySettlement(rid, req.auth!, req.body);
      res.status(201).json({ settlement });
    } catch (err) {
      handleControllerError(res, err, 'Impossible d’enregistrer la rétrocession inter-entités.');
    }
  },
);

// =========================================================================
// PERSONNEL HÔTELIER DÉDIÉ (STRICTEMENT ISOLÉ DU RESTAURANT)
// =========================================================================

hotelRouter.get(
  '/staff',
  requireAnyPermission(['staff:read', 'hotel:manage', 'finance:read']),
  async (req, res) => {
    try {
      const rid = requireRid(req);
      const department = typeof req.query.department === 'string' ? req.query.department : undefined;
      const status = typeof req.query.status === 'string' ? req.query.status : undefined;
      const search = typeof req.query.search === 'string' ? req.query.search : undefined;
      const result = await listHotelEmployees(rid, { department, status, search });
      res.json(result);
    } catch (err) {
      handleControllerError(res, err, 'Impossible de charger le personnel hôtelier.');
    }
  },
);

hotelRouter.post(
  '/staff',
  requirePermission('staff:manage'),
  validateBody(createHotelEmployeeSchema),
  async (req, res) => {
    try {
      const rid = requireRid(req);
      const employee = await createHotelEmployee(rid, req.auth!, req.body);
      res.status(201).json({ employee });
    } catch (err) {
      handleControllerError(res, err, 'Impossible d’ajouter le collaborateur hôtel.');
    }
  },
);

hotelRouter.patch(
  '/staff/:id',
  requirePermission('staff:manage'),
  validateBody(updateHotelEmployeeSchema),
  async (req, res) => {
    try {
      const rid = requireRid(req);
      const employee = await updateHotelEmployee(rid, req.auth!, String(req.params.id), req.body);
      res.json({ employee });
    } catch (err) {
      handleControllerError(res, err, 'Impossible de modifier le collaborateur hôtel.');
    }
  },
);

hotelRouter.put(
  '/staff/:id/access',
  requirePermission('staff:manage'),
  validateBody(upsertHotelEmployeeAccessSchema),
  async (req, res) => {
    try {
      const rid = requireRid(req);
      const employee = await upsertHotelEmployeeAccess(rid, req.auth!, String(req.params.id), req.body);
      res.json({ employee });
    } catch (err) {
      handleControllerError(res, err, 'Impossible de mettre à jour l’accès PMS hôtel.');
    }
  },
);

hotelRouter.delete(
  '/staff/:id',
  requirePermission('staff:manage'),
  async (req, res) => {
    try {
      const rid = requireRid(req);
      await deleteHotelEmployee(rid, req.auth!, String(req.params.id));
      res.json({ ok: true });
    } catch (err) {
      handleControllerError(res, err, 'Impossible de supprimer le collaborateur hôtel.');
    }
  },
);

// =========================================================================
// OPÉRATIONS HÔTELIÈRES PRO (HOUSEKEEPING, OBJETS OUBLIÉS, COMPLEXE, NOTIFS)
// =========================================================================

hotelRouter.get('/operations/summary', requirePermission('hotel:read'), async (req, res) => {
  try {
    const rid = requireRid(req);
    const date = typeof req.query.date === 'string' && /^\d{4}-\d{2}-\d{2}$/.test(req.query.date)
      ? req.query.date
      : undefined;
    const summary = await getOperationsSummary(rid, req.auth!, date);
    res.json({ summary });
  } catch (err) {
    handleControllerError(res, err, 'Impossible de charger la synthèse des opérations.');
  }
});

hotelRouter.get('/operations/assignable-staff', requirePermission('hotel:read'), async (req, res) => {
  try {
    const rid = requireRid(req);
    const staff = await listAssignableHotelStaff(rid);
    res.json({ staff });
  } catch (err) {
    handleControllerError(res, err, 'Impossible de charger la liste du personnel.');
  }
});

// Notifications opérations
hotelRouter.get('/operations/notifications', requirePermission('hotel:read'), async (req, res) => {
  try {
    const rid = requireRid(req);
    const unreadOnly = req.query.unreadOnly === 'true' || req.query.unreadOnly === '1';
    const department =
      typeof req.query.department === 'string' && req.query.department
        ? (req.query.department as HotelOpsNotificationTargetDept)
        : undefined;
    const notifications = await listOpsNotifications(rid, req.auth!, { unreadOnly, department });
    res.json({ notifications });
  } catch (err) {
    handleControllerError(res, err, 'Impossible de charger les notifications.');
  }
});

hotelRouter.post('/operations/notifications/read-all', requirePermission('hotel:read'), async (req, res) => {
  try {
    const rid = requireRid(req);
    const count = await markAllOpsNotificationsRead(rid, req.auth!);
    res.json({ ok: true, count });
  } catch (err) {
    handleControllerError(res, err, 'Impossible de marquer les notifications comme lues.');
  }
});

hotelRouter.post('/operations/notifications/:id/read', requirePermission('hotel:read'), async (req, res) => {
  try {
    const rid = requireRid(req);
    await markOpsNotificationRead(rid, req.auth!, String(req.params.id));
    res.json({ ok: true });
  } catch (err) {
    handleControllerError(res, err, 'Impossible de marquer la notification comme lue.');
  }
});

// Tâches Housekeeping & planning quotidien
hotelRouter.get('/housekeeping/tasks', requirePermission('hotel:read'), async (req, res) => {
  try {
    const rid = requireRid(req);
    const date = typeof req.query.date === 'string' && req.query.date ? req.query.date : undefined;
    const status =
      typeof req.query.status === 'string' && req.query.status
        ? (req.query.status as HotelHousekeepingTaskStatus)
        : undefined;
    const roomId = typeof req.query.roomId === 'string' && req.query.roomId ? req.query.roomId : undefined;
    const assignedEmployeeId =
      typeof req.query.assignedEmployeeId === 'string' && req.query.assignedEmployeeId
        ? req.query.assignedEmployeeId
        : undefined;
    const mineOnly = req.query.mineOnly === 'true' || req.query.mineOnly === '1';
    const tasks = await listHousekeepingTasks(rid, req.auth!, {
      date,
      status,
      roomId,
      assignedEmployeeId,
      mineOnly,
    });
    res.json({ tasks });
  } catch (err) {
    handleControllerError(res, err, 'Impossible de charger les tâches ménage.');
  }
});

hotelRouter.post(
  '/housekeeping/tasks',
  requirePermission('hotel:write'),
  validateBody(createHousekeepingTaskSchema),
  async (req, res) => {
    try {
      const rid = requireRid(req);
      const task = await createHousekeepingTask(rid, req.auth!, req.body);
      res.status(201).json({ task });
    } catch (err) {
      handleControllerError(res, err, 'Impossible de créer la tâche de ménage.');
    }
  },
);

hotelRouter.patch(
  '/housekeeping/tasks/:id',
  requirePermission('hotel:write'),
  validateBody(updateHousekeepingTaskSchema),
  async (req, res) => {
    try {
      const rid = requireRid(req);
      const task = await updateHousekeepingTask(rid, req.auth!, String(req.params.id), req.body);
      res.json({ task });
    } catch (err) {
      handleControllerError(res, err, 'Impossible de mettre à jour la tâche de ménage.');
    }
  },
);

hotelRouter.post(
  '/housekeeping/tasks/:id/inspect',
  requirePermission('hotel:write'),
  validateBody(inspectHousekeepingTaskSchema),
  async (req, res) => {
    try {
      const rid = requireRid(req);
      const task = await inspectHousekeepingTask(rid, req.auth!, String(req.params.id), req.body);
      res.json({ task });
    } catch (err) {
      handleControllerError(res, err, 'Impossible d’enregistrer le contrôle qualité.');
    }
  },
);

hotelRouter.post(
  '/housekeeping/tasks/:id/anomaly',
  requirePermission('hotel:write'),
  validateBody(reportHousekeepingAnomalySchema),
  async (req, res) => {
    try {
      const rid = requireRid(req);
      const result = await reportHousekeepingAnomaly(rid, req.auth!, String(req.params.id), req.body);
      res.status(201).json(result);
    } catch (err) {
      handleControllerError(res, err, 'Impossible de signaler l’anomalie.');
    }
  },
);

hotelRouter.get('/housekeeping/logs', requirePermission('hotel:read'), async (req, res) => {
  try {
    const rid = requireRid(req);
    const roomId = typeof req.query.roomId === 'string' && req.query.roomId ? req.query.roomId : undefined;
    const logs = await listHousekeepingLogs(rid, { roomId });
    res.json({ logs });
  } catch (err) {
    handleControllerError(res, err, 'Impossible de charger l’historique de nettoyage.');
  }
});

// Objets oubliés (Lost & Found)
hotelRouter.get('/housekeeping/lost-and-found', requirePermission('hotel:read'), async (req, res) => {
  try {
    const rid = requireRid(req);
    const status =
      typeof req.query.status === 'string' && req.query.status
        ? (req.query.status as HotelLostItemStatus)
        : undefined;
    const items = await listLostAndFound(rid, status);
    res.json({ items });
  } catch (err) {
    handleControllerError(res, err, 'Impossible de charger les objets oubliés.');
  }
});

hotelRouter.post(
  '/housekeeping/lost-and-found',
  requirePermission('hotel:write'),
  validateBody(createLostAndFoundSchema),
  async (req, res) => {
    try {
      const rid = requireRid(req);
      const item = await createLostAndFound(rid, req.auth!, req.body);
      res.status(201).json({ item });
    } catch (err) {
      handleControllerError(res, err, 'Impossible d’enregistrer l’objet oublié.');
    }
  },
);

hotelRouter.patch(
  '/housekeeping/lost-and-found/:id',
  requirePermission('hotel:write'),
  validateBody(updateLostAndFoundSchema),
  async (req, res) => {
    try {
      const rid = requireRid(req);
      const item = await updateLostAndFound(rid, req.auth!, String(req.params.id), req.body);
      res.json({ item });
    } catch (err) {
      handleControllerError(res, err, 'Impossible de mettre à jour l’objet oublié.');
    }
  },
);

// Opérations du complexe (Room Service, Blanchisserie, Spa, Piscine, Activités, Événementiel)
hotelRouter.get('/complex-services/catalog', requirePermission('hotel:read'), async (req, res) => {
  try {
    const rid = requireRid(req);
    const category =
      typeof req.query.category === 'string' && req.query.category
        ? (req.query.category as HotelComplexServiceCategory)
        : undefined;
    const items = await listComplexCatalog(rid, category);
    res.json({ items });
  } catch (err) {
    handleControllerError(res, err, 'Impossible de charger le catalogue des prestations.');
  }
});

hotelRouter.post(
  '/complex-services/catalog',
  requirePermission('hotel:manage'),
  validateBody(upsertComplexCatalogItemSchema),
  async (req, res) => {
    try {
      const rid = requireRid(req);
      const item = await upsertComplexCatalogItem(rid, req.auth!, req.body);
      res.status(201).json({ item });
    } catch (err) {
      handleControllerError(res, err, 'Impossible d’enregistrer la prestation au catalogue.');
    }
  },
);

hotelRouter.delete('/complex-services/catalog/:id', requirePermission('hotel:manage'), async (req, res) => {
  try {
    const rid = requireRid(req);
    await deleteComplexCatalogItem(rid, String(req.params.id));
    res.json({ ok: true });
  } catch (err) {
    handleControllerError(res, err, 'Impossible de supprimer la prestation.');
  }
});

hotelRouter.get('/complex-services/orders', requirePermission('hotel:read'), async (req, res) => {
  try {
    const rid = requireRid(req);
    const category =
      typeof req.query.category === 'string' && req.query.category
        ? (req.query.category as HotelComplexServiceCategory)
        : undefined;
    const status =
      typeof req.query.status === 'string' && req.query.status
        ? (req.query.status as HotelComplexServiceOrderStatus)
        : undefined;
    const stayId = typeof req.query.stayId === 'string' && req.query.stayId ? req.query.stayId : undefined;
    const orders = await listComplexServiceOrders(rid, { category, status, stayId });
    res.json({ orders });
  } catch (err) {
    handleControllerError(res, err, 'Impossible de charger les prestations commandées.');
  }
});

hotelRouter.post(
  '/complex-services/orders',
  requirePermission('hotel:write'),
  validateBody(createComplexServiceOrderSchema),
  async (req, res) => {
    try {
      const rid = requireRid(req);
      const order = await createComplexServiceOrder(rid, req.auth!, req.body);
      res.status(201).json({ order });
    } catch (err) {
      handleControllerError(res, err, 'Impossible de créer la prestation.');
    }
  },
);

hotelRouter.patch(
  '/complex-services/orders/:id',
  requirePermission('hotel:write'),
  validateBody(updateComplexServiceOrderSchema),
  async (req, res) => {
    try {
      const rid = requireRid(req);
      const order = await updateComplexServiceOrder(rid, req.auth!, String(req.params.id), req.body);
      res.json({ order });
    } catch (err) {
      handleControllerError(res, err, 'Impossible de mettre à jour la prestation.');
    }
  },
);

hotelRouter.post(
  '/complex-services/orders/:id/bill-folio',
  requirePermission('hotel:write'),
  validateBody(billComplexOrderToFolioSchema),
  async (req, res) => {
    try {
      const rid = requireRid(req);
      const order = await billComplexOrderToFolio(
        rid,
        req.auth!,
        String(req.params.id),
        req.body?.stayId,
      );
      res.json({ order });
    } catch (err) {
      handleControllerError(res, err, 'Impossible de facturer cette prestation sur le folio.');
    }
  },
);

}
