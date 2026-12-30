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

export function registerHotelSuiteRoutes(hotelRouter: Router): void {
// =========================================================================
// CRM CLIENTS HÔTEL
// =========================================================================

hotelRouter.get('/guests', requirePermission('hotel:read'), async (req, res) => {
  try {
    const rid = requireRid(req);
    const search = typeof req.query.search === 'string' ? req.query.search : undefined;
    const segment = typeof req.query.segment === 'string' ? req.query.segment : undefined;
    const companyId = typeof req.query.companyId === 'string' ? req.query.companyId : undefined;
    const vip =
      req.query.vip === 'true' || req.query.vip === '1'
        ? true
        : req.query.vip === 'false' || req.query.vip === '0'
          ? false
          : undefined;
    const blacklisted =
      req.query.blacklisted === 'true' || req.query.blacklisted === '1'
        ? true
        : req.query.blacklisted === 'false' || req.query.blacklisted === '0'
          ? false
          : undefined;
    const retentionDue = req.query.retentionDue === 'true' || req.query.retentionDue === '1';
    const guests = await listGuests(rid, {
      search,
      segment,
      vip,
      blacklisted,
      companyId,
      retentionDue,
    });
    res.json({ guests });
  } catch (err) {
    handleControllerError(res, err, 'Impossible de charger les fiches clients.');
  }
});

hotelRouter.post(
  '/guests',
  requirePermission('hotel:write'),
  validateBody(createHotelGuestSchema),
  async (req, res) => {
    try {
      const rid = requireRid(req);
      const guest = await createGuest(rid, req.auth!, req.body);
      res.status(201).json({ guest });
    } catch (err) {
      handleControllerError(res, err, 'Impossible de créer la fiche client.');
    }
  },
);

hotelRouter.patch(
  '/guests/:id',
  requirePermission('hotel:write'),
  validateBody(updateHotelGuestSchema),
  async (req, res) => {
    try {
      const rid = requireRid(req);
      const guest = await updateGuest(rid, req.auth!, String(req.params.id), req.body);
      res.json({ guest });
    } catch (err) {
      handleControllerError(res, err, 'Impossible de modifier la fiche client.');
    }
  },
);

hotelRouter.delete('/guests/:id', requirePermission('hotel:manage'), async (req, res) => {
  try {
    const rid = requireRid(req);
    await deleteGuest(rid, req.auth!, String(req.params.id));
    res.json({ ok: true });
  } catch (err) {
    handleControllerError(res, err, 'Impossible de supprimer la fiche client.');
  }
});

// =========================================================================
// COMPTES ENTREPRISES & AGENCES
// =========================================================================

hotelRouter.get('/companies', requirePermission('hotel:read'), async (req, res) => {
  try {
    const rid = requireRid(req);
    const companies = await listCompanies(rid);
    res.json({ companies });
  } catch (err) {
    handleControllerError(res, err, 'Impossible de charger les comptes entreprises.');
  }
});

hotelRouter.post(
  '/companies',
  requirePermission('hotel:manage'),
  validateBody(createHotelCompanySchema),
  async (req, res) => {
    try {
      const rid = requireRid(req);
      const company = await createCompany(rid, req.auth!, req.body);
      res.status(201).json({ company });
    } catch (err) {
      handleControllerError(res, err, 'Impossible de créer le compte entreprise.');
    }
  },
);

hotelRouter.patch(
  '/companies/:id',
  requirePermission('hotel:manage'),
  validateBody(updateHotelCompanySchema),
  async (req, res) => {
    try {
      const rid = requireRid(req);
      const company = await updateCompany(rid, req.auth!, String(req.params.id), req.body);
      res.json({ company });
    } catch (err) {
      handleControllerError(res, err, 'Impossible de modifier le compte entreprise.');
    }
  },
);

hotelRouter.delete('/companies/:id', requirePermission('hotel:manage'), async (req, res) => {
  try {
    const rid = requireRid(req);
    await deleteCompany(rid, req.auth!, String(req.params.id));
    res.json({ ok: true });
  } catch (err) {
    handleControllerError(res, err, 'Impossible de supprimer le compte entreprise.');
  }
});

// =========================================================================
// TARIFICATION DYNAMIQUE, SAISONS & CODES PROMO
// =========================================================================

hotelRouter.get('/rate-rules', requirePermission('hotel:read'), async (req, res) => {
  try {
    const rid = requireRid(req);
    const rules = await listRateRules(rid);
    res.json({ rules });
  } catch (err) {
    handleControllerError(res, err, 'Impossible de charger les règles tarifaires.');
  }
});

hotelRouter.get(
  '/price-quote',
  requirePermission('hotel:read'),
  validateQuery(hotelPriceQuoteQuerySchema),
  async (req, res) => {
    try {
      const rid = requireRid(req);
      const q = res.locals.validatedQuery as {
        roomTypeId: string;
        checkInDate: string;
        checkOutDate: string;
        promoCode?: string;
        companyId?: string;
        overrideNightlyRateXof?: number;
        manualDiscountXof?: number;
      };
      const quote = await calculatePriceQuote(rid, q, req.auth!);
      res.json({ quote });
    } catch (err) {
      handleControllerError(res, err, 'Impossible de calculer le devis.');
    }
  },
);

hotelRouter.post(
  '/rate-rules',
  requirePermission('hotel:manage'),
  validateBody(createHotelRateRuleSchema),
  async (req, res) => {
    try {
      const rid = requireRid(req);
      const rule = await createRateRule(rid, req.auth!, req.body);
      res.status(201).json({ rule });
    } catch (err) {
      handleControllerError(res, err, 'Impossible de créer la règle tarifaire.');
    }
  },
);

hotelRouter.patch(
  '/rate-rules/:id',
  requirePermission('hotel:manage'),
  validateBody(updateHotelRateRuleSchema),
  async (req, res) => {
    try {
      const rid = requireRid(req);
      const rule = await updateRateRule(rid, req.auth!, String(req.params.id), req.body);
      res.json({ rule });
    } catch (err) {
      handleControllerError(res, err, 'Impossible de modifier la règle tarifaire.');
    }
  },
);

hotelRouter.delete('/rate-rules/:id', requirePermission('hotel:manage'), async (req, res) => {
  try {
    const rid = requireRid(req);
    await deleteRateRule(rid, req.auth!, String(req.params.id));
    res.json({ ok: true });
  } catch (err) {
    handleControllerError(res, err, 'Impossible de supprimer la règle tarifaire.');
  }
});

// =========================================================================
// TICKETS DE MAINTENANCE
// =========================================================================

hotelRouter.get('/maintenance', requirePermission('hotel:read'), async (req, res) => {
  try {
    const rid = requireRid(req);
    const status =
      typeof req.query.status === 'string' && req.query.status
        ? (req.query.status as HotelMaintenanceStatus)
        : undefined;
    const tickets = await listMaintenanceTickets(rid, status);
    res.json({ tickets });
  } catch (err) {
    handleControllerError(res, err, 'Impossible de charger les tickets de maintenance.');
  }
});

hotelRouter.post(
  '/maintenance',
  requirePermission('hotel:write'),
  validateBody(createHotelMaintenanceTicketSchema),
  async (req, res) => {
    try {
      const rid = requireRid(req);
      const ticket = await createMaintenanceTicket(rid, req.auth!, req.body);
      res.status(201).json({ ticket });
    } catch (err) {
      handleControllerError(res, err, 'Impossible de créer le ticket de maintenance.');
    }
  },
);

hotelRouter.patch(
  '/maintenance/:id',
  requirePermission('hotel:write'),
  validateBody(updateHotelMaintenanceTicketSchema),
  async (req, res) => {
    try {
      const rid = requireRid(req);
      const ticket = await updateMaintenanceTicket(
        rid,
        req.auth!,
        String(req.params.id),
        req.body,
      );
      res.json({ ticket });
    } catch (err) {
      handleControllerError(res, err, 'Impossible de mettre à jour le ticket de maintenance.');
    }
  },
);

hotelRouter.get('/maintenance/rooms/:roomId/history', requirePermission('hotel:read'), async (req, res) => {
  try {
    const rid = requireRid(req);
    const tickets = await getRoomMaintenanceHistory(rid, String(req.params.roomId));
    res.json({ tickets });
  } catch (err) {
    handleControllerError(res, err, 'Impossible de charger l’historique maintenance.');
  }
});

hotelRouter.post(
  '/maintenance/:id/validate-return',
  requirePermission('hotel:write'),
  validateBody(validateMaintenanceReturnSchema),
  async (req, res) => {
    try {
      const rid = requireRid(req);
      const ticket = await validateMaintenanceReturnToService(
        rid,
        req.auth!,
        String(req.params.id),
        req.body,
      );
      res.json({ ticket });
    } catch (err) {
      handleControllerError(res, err, 'Impossible de valider la remise en service.');
    }
  },
);

hotelRouter.delete('/maintenance/:id', requirePermission('hotel:manage'), async (req, res) => {
  try {
    const rid = requireRid(req);
    await deleteMaintenanceTicket(rid, req.auth!, String(req.params.id));
    res.json({ ok: true });
  } catch (err) {
    handleControllerError(res, err, 'Impossible de supprimer le ticket.');
  }
});

// =========================================================================
// STOCKS HÔTEL, LINGE & MINIBAR
// =========================================================================

hotelRouter.get('/inventory', requirePermission('hotel:read'), async (req, res) => {
  try {
    const rid = requireRid(req);
    const [items, movements] = await Promise.all([
      listInventoryItems(rid),
      listInventoryMovements(rid),
    ]);
    res.json({ items, movements });
  } catch (err) {
    handleControllerError(res, err, 'Impossible de charger les stocks hôtel.');
  }
});

hotelRouter.post(
  '/inventory',
  requirePermission('hotel:write'),
  validateBody(createHotelInventoryItemSchema),
  async (req, res) => {
    try {
      const rid = requireRid(req);
      const item = await createInventoryItem(rid, req.auth!, req.body);
      res.status(201).json({ item });
    } catch (err) {
      handleControllerError(res, err, 'Impossible d’ajouter l’article.');
    }
  },
);

hotelRouter.patch(
  '/inventory/:id',
  requirePermission('hotel:write'),
  validateBody(updateHotelInventoryItemSchema),
  async (req, res) => {
    try {
      const rid = requireRid(req);
      const item = await updateInventoryItem(rid, req.auth!, String(req.params.id), req.body);
      res.json({ item });
    } catch (err) {
      handleControllerError(res, err, 'Impossible de modifier l’article.');
    }
  },
);

hotelRouter.delete('/inventory/:id', requirePermission('hotel:manage'), async (req, res) => {
  try {
    const rid = requireRid(req);
    await deleteInventoryItem(rid, req.auth!, String(req.params.id));
    res.json({ ok: true });
  } catch (err) {
    handleControllerError(res, err, 'Impossible de supprimer l’article.');
  }
});

hotelRouter.post(
  '/inventory/:id/movements',
  requirePermission('hotel:write'),
  validateBody(createHotelInventoryMovementSchema),
  async (req, res) => {
    try {
      const rid = requireRid(req);
      const item = await recordInventoryMovement(
        rid,
        req.auth!,
        String(req.params.id),
        req.body,
      );
      res.status(201).json({ item });
    } catch (err) {
      handleControllerError(res, err, 'Impossible d’enregistrer le mouvement de stock.');
    }
  },
);

// =========================================================================
// DEMANDES QR EN CHAMBRE
// =========================================================================

hotelRouter.get('/service-requests', requirePermission('hotel:read'), async (req, res) => {
  try {
    const rid = requireRid(req);
    const status =
      typeof req.query.status === 'string' && req.query.status
        ? (req.query.status as HotelServiceRequestStatus)
        : undefined;
    const requests = await listServiceRequests(rid, status);
    res.json({ requests });
  } catch (err) {
    handleControllerError(res, err, 'Impossible de charger les demandes en chambre.');
  }
});

hotelRouter.post(
  '/service-requests',
  requirePermission('hotel:write'),
  validateBody(createHotelServiceRequestSchema),
  async (req, res) => {
    try {
      const rid = requireRid(req);
      const request = await createServiceRequest(rid, req.body);
      res.status(201).json({ request });
    } catch (err) {
      handleControllerError(res, err, 'Impossible de créer la demande en chambre.');
    }
  },
);

hotelRouter.patch(
  '/service-requests/:id',
  requirePermission('hotel:write'),
  validateBody(updateHotelServiceRequestSchema),
  async (req, res) => {
    try {
      const rid = requireRid(req);
      const request = await updateServiceRequestStatus(
        rid,
        req.auth!,
        String(req.params.id),
        req.body.status,
      );
      res.json({ request });
    } catch (err) {
      handleControllerError(res, err, 'Impossible de mettre à jour la demande.');
    }
  },
);

// =========================================================================
// SYNCHRONISATION iCal (BOOKING / AIRBNB / EXPEDIA)
// =========================================================================

hotelRouter.get('/ical-feeds', requirePermission('hotel:read'), async (req, res) => {
  try {
    const rid = requireRid(req);
    const feeds = await listIcalFeeds(rid);
    res.json({ feeds });
  } catch (err) {
    handleControllerError(res, err, 'Impossible de charger les flux iCal.');
  }
});

hotelRouter.post(
  '/ical-feeds',
  requirePermission('hotel:manage'),
  validateBody(createHotelIcalFeedSchema),
  async (req, res) => {
    try {
      const rid = requireRid(req);
      const feed = await createIcalFeed(rid, req.auth!, req.body);
      res.status(201).json({ feed });
    } catch (err) {
      handleControllerError(res, err, 'Impossible de créer le flux iCal.');
    }
  },
);

hotelRouter.post('/ical-feeds/:id/sync', requirePermission('hotel:manage'), async (req, res) => {
  try {
    const rid = requireRid(req);
    const result = await syncIcalFeed(rid, req.auth!, String(req.params.id));
    res.json(result);
  } catch (err) {
    handleControllerError(res, err, 'Synchronisation iCal impossible.');
  }
});

hotelRouter.delete('/ical-feeds/:id', requirePermission('hotel:manage'), async (req, res) => {
  try {
    const rid = requireRid(req);
    await deleteIcalFeed(rid, req.auth!, String(req.params.id));
    res.json({ ok: true });
  } catch (err) {
    handleControllerError(res, err, 'Impossible de supprimer le flux iCal.');
  }
});

// =========================================================================
// CLÔTURE DE NUIT (NIGHT AUDIT)
// =========================================================================

hotelRouter.get('/night-audits', requirePermission('hotel:read'), async (req, res) => {
  try {
    const rid = requireRid(req);
    const audits = await listNightAudits(rid);
    res.json({ audits });
  } catch (err) {
    handleControllerError(res, err, 'Impossible de charger les clôtures de nuit.');
  }
});

hotelRouter.post(
  '/night-audits',
  requirePermission('hotel:manage'),
  validateBody(runHotelNightAuditSchema),
  async (req, res) => {
    try {
      const rid = requireRid(req);
      const audit = await runNightAudit(rid, req.auth!, req.body);
      res.status(201).json({ audit });
    } catch (err) {
      handleControllerError(res, err, 'Impossible d’exécuter la clôture de nuit.');
    }
  },
);

// =========================================================================
// NOTIFICATIONS AUTOMATISÉES (WHATSAPP / SMS / EMAIL)
// =========================================================================

hotelRouter.get('/messages', requirePermission('hotel:read'), async (req, res) => {
  try {
    const rid = requireRid(req);
    const stayId = typeof req.query.stayId === 'string' && req.query.stayId ? req.query.stayId : undefined;
    const guestId = typeof req.query.guestId === 'string' && req.query.guestId ? req.query.guestId : undefined;
    const companyId = typeof req.query.companyId === 'string' && req.query.companyId ? req.query.companyId : undefined;
    const campaignId = typeof req.query.campaignId === 'string' && req.query.campaignId ? req.query.campaignId : undefined;
    const messages = await listHotelMessages(rid, { stayId, guestId, companyId, campaignId });
    res.json({ messages });
  } catch (err) {
    handleControllerError(res, err, 'Impossible de charger le journal des messages.');
  }
});

hotelRouter.post(
  '/messages',
  requirePermission('hotel:write'),
  validateBody(sendHotelMessageSchema),
  async (req, res) => {
    try {
      const rid = requireRid(req);
      const message = await sendHotelMessage(rid, req.auth!, req.body);
      res.status(201).json({ message });
    } catch (err) {
      handleControllerError(res, err, 'Impossible d’enregistrer le message.');
    }
  },
);

// =========================================================================
// PONT HÔTEL -> RESTAURANT (COMMANDE CHAMBRE)
// =========================================================================

hotelRouter.post(
  '/stays/:id/restaurant-order',
  requirePermission('hotel:write'),
  validateBody(createHotelRestaurantOrderSchema),
  async (req, res) => {
    try {
      const rid = requireRid(req);
      const result = await createHotelRestaurantOrder(rid, req.auth!, String(req.params.id), req.body);
      res.status(201).json(result);
    } catch (err) {
      handleControllerError(res, err, 'Impossible de transmettre la commande au restaurant.');
    }
  },
);

}
