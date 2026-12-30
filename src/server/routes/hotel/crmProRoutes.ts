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

export function registerHotelCrmProRoutes(hotelRouter: Router): void {
// =========================================================================
// CRM HÔTELIER PRO — PROFIL 360°, DOCUMENTS, RÉCLAMATIONS, FIDÉLITÉ,
// CONTRATS ENTREPRISES, CAMPAGNES, AUTOMATISATIONS & CONFIDENTIALITÉ
// =========================================================================

hotelRouter.get('/crm/overview', requirePermission('hotel:read'), async (req, res) => {
  try {
    const rid = requireRid(req);
    const overview = await getCrmOverview(rid);
    res.json({ overview });
  } catch (err) {
    handleControllerError(res, err, 'Impossible de charger la synthèse CRM.');
  }
});

hotelRouter.get('/guests/:id/profile', requirePermission('hotel:read'), async (req, res) => {
  try {
    const rid = requireRid(req);
    const profile = await getGuestProfile360(rid, req.auth!, String(req.params.id));
    res.json({ profile });
  } catch (err) {
    handleControllerError(res, err, 'Impossible de charger le profil client 360°.');
  }
});

hotelRouter.post(
  '/guests/:id/sensitive/reveal',
  requirePermission('hotel:manage'),
  validateBody(revealGuestSensitiveSchema),
  async (req, res) => {
    try {
      const rid = requireRid(req);
      const data = await revealGuestSensitiveData(
        rid,
        req.auth!,
        String(req.params.id),
        req.body.reason,
      );
      res.json(data);
    } catch (err) {
      handleControllerError(res, err, 'Impossible de consulter cette donnée sensible.');
    }
  },
);

hotelRouter.get('/guests/:id/documents', requirePermission('hotel:read'), async (req, res) => {
  try {
    const rid = requireRid(req);
    const documents = await listGuestDocuments(rid, String(req.params.id));
    res.json({ documents });
  } catch (err) {
    handleControllerError(res, err, 'Impossible de charger les documents du client.');
  }
});

hotelRouter.post(
  '/guests/:id/documents',
  requirePermission('hotel:write'),
  validateBody(createGuestDocumentSchema),
  async (req, res) => {
    try {
      const rid = requireRid(req);
      const document = await createGuestDocument(rid, req.auth!, String(req.params.id), req.body);
      res.status(201).json({ document });
    } catch (err) {
      handleControllerError(res, err, 'Impossible d’ajouter le document protégé.');
    }
  },
);

hotelRouter.post(
  '/guests/:id/documents/:docId/access',
  requirePermission('hotel:manage'),
  validateBody(accessGuestDocumentSchema),
  async (req, res) => {
    try {
      const rid = requireRid(req);
      const payload = await accessGuestDocument(
        rid,
        req.auth!,
        String(req.params.id),
        String(req.params.docId),
        req.body,
      );
      res.json(payload);
    } catch (err) {
      handleControllerError(res, err, 'Accès refusé ou document introuvable.');
    }
  },
);

hotelRouter.delete(
  '/guests/:id/documents/:docId',
  requirePermission('hotel:manage'),
  async (req, res) => {
    try {
      const rid = requireRid(req);
      await deleteGuestDocument(rid, req.auth!, String(req.params.id), String(req.params.docId));
      res.json({ ok: true });
    } catch (err) {
      handleControllerError(res, err, 'Impossible de supprimer ce document.');
    }
  },
);

hotelRouter.patch(
  '/guests/:id/consent',
  requirePermission('hotel:write'),
  validateBody(updateGuestConsentSchema),
  async (req, res) => {
    try {
      const rid = requireRid(req);
      const guest = await updateGuestConsent(rid, req.auth!, String(req.params.id), req.body);
      res.json({ guest });
    } catch (err) {
      handleControllerError(res, err, 'Impossible de mettre à jour les consentements.');
    }
  },
);

hotelRouter.post(
  '/guests/:id/loyalty/adjust',
  requirePermission('hotel:manage'),
  validateBody(adjustGuestLoyaltySchema),
  async (req, res) => {
    try {
      const rid = requireRid(req);
      const result = await adjustGuestLoyaltyPoints(rid, req.auth!, String(req.params.id), req.body);
      res.status(201).json(result);
    } catch (err) {
      handleControllerError(res, err, 'Impossible d’ajuster les points de fidélité.');
    }
  },
);

hotelRouter.post(
  '/guests/:id/anonymize',
  requirePermission('hotel:manage'),
  validateBody(anonymizeGuestSchema),
  async (req, res) => {
    try {
      const rid = requireRid(req);
      const guest = await anonymizeGuest(rid, req.auth!, String(req.params.id), req.body.reason);
      res.json({ guest });
    } catch (err) {
      handleControllerError(res, err, 'Impossible d’anonymiser cette fiche client.');
    }
  },
);

// Réclamations clients
hotelRouter.get('/crm/complaints', requirePermission('hotel:read'), async (req, res) => {
  try {
    const rid = requireRid(req);
    const guestId = typeof req.query.guestId === 'string' && req.query.guestId ? req.query.guestId : undefined;
    const status = typeof req.query.status === 'string' && req.query.status ? req.query.status : undefined;
    const severity = typeof req.query.severity === 'string' && req.query.severity ? req.query.severity : undefined;
    const complaints = await listGuestComplaints(rid, { guestId, status, severity });
    res.json({ complaints });
  } catch (err) {
    handleControllerError(res, err, 'Impossible de charger les réclamations.');
  }
});

hotelRouter.post(
  '/crm/complaints',
  requirePermission('hotel:write'),
  validateBody(createGuestComplaintSchema),
  async (req, res) => {
    try {
      const rid = requireRid(req);
      const complaint = await createGuestComplaint(rid, req.auth!, req.body);
      res.status(201).json({ complaint });
    } catch (err) {
      handleControllerError(res, err, 'Impossible d’enregistrer la réclamation.');
    }
  },
);

hotelRouter.patch(
  '/crm/complaints/:id',
  requirePermission('hotel:write'),
  validateBody(updateGuestComplaintSchema),
  async (req, res) => {
    try {
      const rid = requireRid(req);
      const complaint = await updateGuestComplaint(rid, req.auth!, String(req.params.id), req.body);
      res.json({ complaint });
    } catch (err) {
      handleControllerError(res, err, 'Impossible de mettre à jour la réclamation.');
    }
  },
);

hotelRouter.delete(
  '/crm/complaints/:id',
  requirePermission('hotel:manage'),
  async (req, res) => {
    try {
      const rid = requireRid(req);
      await deleteGuestComplaint(rid, req.auth!, String(req.params.id));
      res.json({ ok: true });
    } catch (err) {
      handleControllerError(res, err, 'Impossible de supprimer la réclamation.');
    }
  },
);

// Fidélité (ledger global)
hotelRouter.get('/crm/loyalty/transactions', requirePermission('hotel:read'), async (req, res) => {
  try {
    const rid = requireRid(req);
    const guestId = typeof req.query.guestId === 'string' && req.query.guestId ? req.query.guestId : undefined;
    const transactions = await listLoyaltyTransactions(rid, guestId);
    res.json({ transactions });
  } catch (err) {
    handleControllerError(res, err, 'Impossible de charger l’historique de fidélité.');
  }
});

// Entreprises 360° & Contrats négociés
hotelRouter.get('/companies/:id/detail', requirePermission('hotel:read'), async (req, res) => {
  try {
    const rid = requireRid(req);
    const detail = await getCompanyDetail360(rid, String(req.params.id));
    res.json({ detail });
  } catch (err) {
    handleControllerError(res, err, 'Impossible de charger le détail entreprise.');
  }
});

hotelRouter.get('/companies/:id/contracts', requirePermission('hotel:read'), async (req, res) => {
  try {
    const rid = requireRid(req);
    const contracts = await listCompanyContracts(rid, String(req.params.id));
    res.json({ contracts });
  } catch (err) {
    handleControllerError(res, err, 'Impossible de charger les contrats entreprise.');
  }
});

hotelRouter.post(
  '/companies/:id/contracts',
  requirePermission('hotel:manage'),
  validateBody(createCompanyContractSchema),
  async (req, res) => {
    try {
      const rid = requireRid(req);
      const contract = await createCompanyContract(rid, req.auth!, String(req.params.id), req.body);
      res.status(201).json({ contract });
    } catch (err) {
      handleControllerError(res, err, 'Impossible de créer le contrat entreprise.');
    }
  },
);

hotelRouter.patch(
  '/companies/:id/contracts/:contractId',
  requirePermission('hotel:manage'),
  validateBody(updateCompanyContractSchema),
  async (req, res) => {
    try {
      const rid = requireRid(req);
      const contract = await updateCompanyContract(
        rid,
        req.auth!,
        String(req.params.id),
        String(req.params.contractId),
        req.body,
      );
      res.json({ contract });
    } catch (err) {
      handleControllerError(res, err, 'Impossible de modifier le contrat entreprise.');
    }
  },
);

hotelRouter.delete(
  '/companies/:id/contracts/:contractId',
  requirePermission('hotel:manage'),
  async (req, res) => {
    try {
      const rid = requireRid(req);
      await deleteCompanyContract(rid, req.auth!, String(req.params.id), String(req.params.contractId));
      res.json({ ok: true });
    } catch (err) {
      handleControllerError(res, err, 'Impossible de supprimer le contrat entreprise.');
    }
  },
);

// Campagnes de communication
hotelRouter.get('/crm/campaigns', requirePermission('hotel:read'), async (req, res) => {
  try {
    const rid = requireRid(req);
    const campaigns = await listCampaigns(rid);
    res.json({ campaigns });
  } catch (err) {
    handleControllerError(res, err, 'Impossible de charger les campagnes CRM.');
  }
});

hotelRouter.post(
  '/crm/campaigns',
  requirePermission('hotel:manage'),
  validateBody(createCrmCampaignSchema),
  async (req, res) => {
    try {
      const rid = requireRid(req);
      const campaign = await createCampaign(rid, req.auth!, req.body);
      res.status(201).json({ campaign });
    } catch (err) {
      handleControllerError(res, err, 'Impossible de créer la campagne CRM.');
    }
  },
);

hotelRouter.post(
  '/crm/campaigns/:id/send',
  requirePermission('hotel:manage'),
  async (req, res) => {
    try {
      const rid = requireRid(req);
      const campaign = await sendCampaign(rid, req.auth!, String(req.params.id));
      res.json({ campaign });
    } catch (err) {
      handleControllerError(res, err, 'Impossible d’envoyer la campagne CRM.');
    }
  },
);

// Notifications automatiques
hotelRouter.get('/crm/automations', requirePermission('hotel:read'), async (req, res) => {
  try {
    const rid = requireRid(req);
    const rules = await listAutomationRules(rid);
    res.json({ rules });
  } catch (err) {
    handleControllerError(res, err, 'Impossible de charger les règles de notification.');
  }
});

hotelRouter.put(
  '/crm/automations/:eventType',
  requirePermission('hotel:manage'),
  validateBody(upsertCrmAutomationRuleSchema),
  async (req, res) => {
    try {
      const rid = requireRid(req);
      const eventType = String(req.params.eventType).toUpperCase() as HotelMessageEventType;
      const allowed = new Set<HotelMessageEventType>([
        'BOOKING_CONFIRM',
        'PRE_ARRIVAL',
        'CHECK_IN_WELCOME',
        'CHECK_OUT_RECEIPT',
        'LOYALTY_UPGRADE',
        'BIRTHDAY',
        'WINBACK',
        'CAMPAIGN',
        'CUSTOM',
      ]);
      if (!allowed.has(eventType)) {
        throw new AppError(400, 'Type d’événement automatique invalide.');
      }
      const rule = await upsertAutomationRule(rid, req.auth!, eventType, req.body);
      res.json({ rule });
    } catch (err) {
      handleControllerError(res, err, 'Impossible d’enregistrer la règle automatique.');
    }
  },
);

// Conservation des données & journal des accès sensibles
hotelRouter.get('/crm/retention/candidates', requirePermission('hotel:manage'), async (req, res) => {
  try {
    const rid = requireRid(req);
    const candidates = await listRetentionCandidates(rid);
    res.json({ candidates });
  } catch (err) {
    handleControllerError(res, err, 'Impossible de charger les fiches à échéance.');
  }
});

hotelRouter.get('/crm/access-logs', requirePermission('hotel:manage'), async (req, res) => {
  try {
    const rid = requireRid(req);
    const guestId = typeof req.query.guestId === 'string' && req.query.guestId ? req.query.guestId : undefined;
    const logs = await listSensitiveAccessLogs(rid, guestId);
    res.json({ logs });
  } catch (err) {
    handleControllerError(res, err, 'Impossible de charger le journal des consultations sensibles.');
  }
});

}
