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

export function registerHotelStaysAndFinanceRoutes(hotelRouter: Router): void {
// Tableau de bord hôtel
hotelRouter.get(
  '/dashboard',
  requirePermission('hotel:read'),
  validateQuery(hotelDashboardQuerySchema),
  async (req, res) => {
    try {
      const rid = requireRid(req);
      const q = res.locals.validatedQuery as { date?: string };
      const summary = await getHotelDashboard(rid, q?.date);
      res.json(summary);
    } catch (err) {
      handleControllerError(res, err, 'Impossible de charger le tableau de bord hôtel.');
    }
  },
);

// Disponibilité sur une plage de dates
hotelRouter.get(
  '/availability',
  requirePermission('hotel:read'),
  validateQuery(hotelAvailabilityQuerySchema),
  async (req, res) => {
    try {
      const rid = requireRid(req);
      const q = res.locals.validatedQuery as {
        checkIn: string;
        checkOut: string;
        roomTypeId?: string;
      };
      const rooms = await checkAvailability(rid, q);
      res.json({ rooms });
    } catch (err) {
      handleControllerError(res, err, 'Impossible de vérifier les disponibilités.');
    }
  },
);

// Détection de conflit temps réel sur une chambre
hotelRouter.get(
  '/availability/conflict',
  requirePermission('hotel:read'),
  validateQuery(hotelAvailabilityConflictQuerySchema),
  async (req, res) => {
    try {
      const rid = requireRid(req);
      const q = res.locals.validatedQuery as {
        roomId: string;
        checkIn: string;
        checkOut: string;
        excludeStayId?: string;
      };
      const result = await checkAvailabilityConflict(rid, q);
      res.json(result);
    } catch (err) {
      handleControllerError(res, err, 'Impossible de vérifier les conflits.');
    }
  },
);

// Blocages de chambres (indisponibilité planifiée)
hotelRouter.get('/room-blocks', requirePermission('hotel:read'), async (req, res) => {
  try {
    const rid = requireRid(req);
    const roomId = typeof req.query.roomId === 'string' && req.query.roomId ? req.query.roomId : undefined;
    const activeOnly = req.query.activeOnly === 'true' || req.query.activeOnly === '1';
    const blocks = await listRoomBlocks(rid, { roomId, status: activeOnly ? 'ACTIVE' : undefined });
    res.json({ blocks });
  } catch (err) {
    handleControllerError(res, err, 'Impossible de charger les blocages de chambres.');
  }
});

hotelRouter.post(
  '/room-blocks',
  requirePermission('hotel:write'),
  validateBody(createHotelRoomBlockSchema),
  async (req, res) => {
    try {
      const rid = requireRid(req);
      const block = await createRoomBlock(rid, req.auth!, req.body);
      res.status(201).json({ block });
    } catch (err) {
      handleControllerError(res, err, 'Impossible de bloquer la chambre.');
    }
  },
);

hotelRouter.post(
  '/room-blocks/:id/release',
  requirePermission('hotel:write'),
  async (req, res) => {
    try {
      const rid = requireRid(req);
      const block = await releaseRoomBlock(rid, req.auth!, String(req.params.id));
      res.json({ block });
    } catch (err) {
      handleControllerError(res, err, 'Impossible de lever le blocage.');
    }
  },
);

// Types de chambres
hotelRouter.get('/room-types', requirePermission('hotel:read'), async (req, res) => {
  try {
    const rid = requireRid(req);
    const roomTypes = await listRoomTypes(rid);
    res.json({ roomTypes });
  } catch (err) {
    handleControllerError(res, err, 'Impossible de charger les types de chambres.');
  }
});

hotelRouter.post(
  '/room-types',
  requirePermission('hotel:manage'),
  validateBody(createHotelRoomTypeSchema),
  async (req, res) => {
    try {
      const rid = requireRid(req);
      const roomType = await createRoomType(rid, req.auth!, req.body);
      res.status(201).json({ roomType });
    } catch (err) {
      handleControllerError(res, err, 'Impossible de créer le type de chambre.');
    }
  },
);

hotelRouter.patch(
  '/room-types/:id',
  requirePermission('hotel:manage'),
  validateBody(updateHotelRoomTypeSchema),
  async (req, res) => {
    try {
      const rid = requireRid(req);
      const roomType = await updateRoomType(rid, req.auth!, String(req.params.id), req.body);
      res.json({ roomType });
    } catch (err) {
      handleControllerError(res, err, 'Impossible de modifier le type de chambre.');
    }
  },
);

hotelRouter.delete('/room-types/:id', requirePermission('hotel:manage'), async (req, res) => {
  try {
    const rid = requireRid(req);
    await deleteRoomType(rid, req.auth!, String(req.params.id));
    res.json({ ok: true });
  } catch (err) {
    handleControllerError(res, err, 'Impossible de supprimer le type de chambre.');
  }
});

// Chambres & Housekeeping
hotelRouter.get('/rooms', requirePermission('hotel:read'), async (req, res) => {
  try {
    const rid = requireRid(req);
    const rooms = await listRooms(rid);
    res.json({ rooms });
  } catch (err) {
    handleControllerError(res, err, 'Impossible de charger les chambres.');
  }
});

hotelRouter.post(
  '/rooms',
  requirePermission('hotel:manage'),
  validateBody(createHotelRoomSchema),
  async (req, res) => {
    try {
      const rid = requireRid(req);
      const room = await createRoom(rid, req.auth!, req.body);
      res.status(201).json({ room });
    } catch (err) {
      handleControllerError(res, err, 'Impossible de créer la chambre.');
    }
  },
);

hotelRouter.patch(
  '/rooms/:id',
  requirePermission('hotel:manage'),
  validateBody(updateHotelRoomSchema),
  async (req, res) => {
    try {
      const rid = requireRid(req);
      const room = await updateRoom(rid, req.auth!, String(req.params.id), req.body);
      res.json({ room });
    } catch (err) {
      handleControllerError(res, err, 'Impossible de modifier la chambre.');
    }
  },
);

hotelRouter.patch(
  '/rooms/:id/housekeeping',
  requirePermission('hotel:write'),
  validateBody(updateHotelHousekeepingSchema),
  async (req, res) => {
    try {
      const rid = requireRid(req);
      const room = await updateHousekeepingStatus(rid, req.auth!, String(req.params.id), req.body);
      res.json({ room });
    } catch (err) {
      handleControllerError(res, err, 'Impossible de mettre à jour le statut ménage.');
    }
  },
);

hotelRouter.delete('/rooms/:id', requirePermission('hotel:manage'), async (req, res) => {
  try {
    const rid = requireRid(req);
    await deleteRoom(rid, req.auth!, String(req.params.id));
    res.json({ ok: true });
  } catch (err) {
    handleControllerError(res, err, 'Impossible de supprimer la chambre.');
  }
});

// Séjours & Réservations
hotelRouter.get(
  '/stays',
  requirePermission('hotel:read'),
  validateQuery(listHotelStaysQuerySchema),
  async (req, res) => {
    try {
      const rid = requireRid(req);
      const q = res.locals.validatedQuery as {
        status?: HotelStayStatus;
        search?: string;
        from?: string;
        to?: string;
      };
      const stays = await listStays(rid, q);
      res.json({ stays });
    } catch (err) {
      handleControllerError(res, err, 'Impossible de charger les séjours.');
    }
  },
);

hotelRouter.get('/stays/:id', requirePermission('hotel:read'), async (req, res) => {
  try {
    const rid = requireRid(req);
    const stay = await getStayDetail(rid, String(req.params.id));
    res.json({ stay });
  } catch (err) {
    handleControllerError(res, err, 'Impossible de charger le détail du séjour.');
  }
});

hotelRouter.get('/stays/:id/history', requirePermission('hotel:read'), async (req, res) => {
  try {
    const rid = requireRid(req);
    const history = await getStayHistory(rid, String(req.params.id));
    res.json({ history });
  } catch (err) {
    handleControllerError(res, err, 'Impossible de charger l’historique du séjour.');
  }
});

hotelRouter.post(
  '/stays/multi',
  requirePermission('hotel:write'),
  validateBody(createMultiRoomStaySchema),
  async (req, res) => {
    try {
      const rid = requireRid(req);
      const idempotencyKey =
        req.get('Idempotency-Key') || req.body?.idempotencyKey || undefined;
      const result = await createMultiRoomStay(rid, req.auth!, {
        ...req.body,
        idempotencyKey,
      });
      res.status(201).json(result);
    } catch (err) {
      handleControllerError(res, err, 'Impossible de créer la réservation multi-chambres.');
    }
  },
);

hotelRouter.post(
  '/stays',
  requirePermission('hotel:write'),
  validateBody(createHotelStaySchema),
  async (req, res) => {
    try {
      const rid = requireRid(req);
      const idempotencyKey =
        req.get('Idempotency-Key') || req.body?.idempotencyKey || undefined;
      const stay = await createStay(rid, req.auth!, {
        ...req.body,
        idempotencyKey,
      });
      res.status(201).json({ stay });
    } catch (err) {
      handleControllerError(res, err, 'Impossible de créer le séjour.');
    }
  },
);

hotelRouter.patch(
  '/stays/:id',
  requirePermission('hotel:write'),
  validateBody(updateHotelStaySchema),
  async (req, res) => {
    try {
      const rid = requireRid(req);
      const stay = await updateStay(rid, req.auth!, String(req.params.id), req.body);
      res.json({ stay });
    } catch (err) {
      handleControllerError(res, err, 'Impossible de modifier le séjour.');
    }
  },
);

hotelRouter.post(
  '/stays/:id/check-in',
  requirePermission('hotel:write'),
  async (req, res) => {
    try {
      const rid = requireRid(req);
      const stay = await checkInStay(rid, req.auth!, String(req.params.id));
      res.json({ stay });
    } catch (err) {
      handleControllerError(res, err, 'Impossible d’effectuer le check-in.');
    }
  },
);

hotelRouter.post(
  '/stays/:id/check-out',
  requirePermission('hotel:write'),
  validateBody(checkOutHotelStaySchema),
  async (req, res) => {
    try {
      const rid = requireRid(req);
      const stay = await checkOutStay(rid, req.auth!, String(req.params.id), req.body);
      res.json({ stay });
    } catch (err) {
      handleControllerError(res, err, 'Impossible d’effectuer le check-out.');
    }
  },
);

hotelRouter.post(
  '/stays/:id/cancel',
  requirePermission('hotel:write'),
  validateBody(cancelHotelStaySchema),
  async (req, res) => {
    try {
      const rid = requireRid(req);
      const stay = await cancelStay(
        rid,
        req.auth!,
        String(req.params.id),
        'CANCELLED',
        req.body?.reason,
      );
      res.json({ stay });
    } catch (err) {
      handleControllerError(res, err, 'Impossible d’annuler la réservation.');
    }
  },
);

hotelRouter.post(
  '/stays/:id/no-show',
  requirePermission('hotel:write'),
  validateBody(cancelHotelStaySchema),
  async (req, res) => {
    try {
      const rid = requireRid(req);
      const stay = await cancelStay(
        rid,
        req.auth!,
        String(req.params.id),
        'NO_SHOW',
        req.body?.reason,
      );
      res.json({ stay });
    } catch (err) {
      handleControllerError(res, err, 'Impossible de marquer le séjour en no-show.');
    }
  },
);

// Folio (nuitées, extras, room service)
hotelRouter.post(
  '/stays/:id/folio-items',
  requirePermission('hotel:write'),
  validateBody(createHotelFolioItemSchema),
  async (req, res) => {
    try {
      const rid = requireRid(req);
      const stay = await addFolioItem(rid, req.auth!, String(req.params.id), req.body);
      res.status(201).json({ stay });
    } catch (err) {
      handleControllerError(res, err, 'Impossible d’ajouter la prestation au folio.');
    }
  },
);

hotelRouter.delete(
  '/stays/:id/folio-items/:itemId',
  requirePermission('hotel:write'),
  async (req, res) => {
    try {
      const rid = requireRid(req);
      const stay = await removeFolioItem(
        rid,
        req.auth!,
        String(req.params.id),
        String(req.params.itemId),
      );
      res.json({ stay });
    } catch (err) {
      handleControllerError(res, err, 'Impossible de supprimer la prestation.');
    }
  },
);

// Paiements hôteliers
hotelRouter.post(
  '/stays/:id/payments',
  requirePermission('hotel:write'),
  validateBody(createHotelPaymentSchema),
  async (req, res) => {
    try {
      const rid = requireRid(req);
      const stay = await addHotelPayment(rid, req.auth!, String(req.params.id), req.body);
      res.status(201).json({ stay });
    } catch (err) {
      handleControllerError(res, err, 'Impossible d’enregistrer le paiement.');
    }
  },
);

// =========================================================================
// ESPACE FINANCIER HÔTEL DÉDIÉ
// =========================================================================

hotelRouter.get(
  '/finance/summary',
  requirePermission('finance:read'),
  validateQuery(hotelFinanceQuerySchema),
  async (req, res) => {
    try {
      const rid = requireRid(req);
      const q = res.locals.validatedQuery as { from?: string; to?: string };
      const summary = await getHotelFinanceSummary(rid, q);
      res.json(summary);
    } catch (err) {
      handleControllerError(res, err, 'Impossible de charger la synthèse financière de l’hôtel.');
    }
  },
);

hotelRouter.get(
  '/finance/export.csv',
  requirePermission('finance:read'),
  validateQuery(hotelFinanceQuerySchema),
  async (req, res) => {
    try {
      const rid = requireRid(req);
      const q = res.locals.validatedQuery as { from?: string; to?: string };
      const csv = await exportHotelFinanceCsv(rid, q);
      res.setHeader('Content-Type', 'text/csv; charset=utf-8');
      res.setHeader('Content-Disposition', `attachment; filename="${csv.filename}"`);
      res.send(csv.content);
    } catch (err) {
      handleControllerError(res, err, 'Impossible d’exporter les finances hôtel.');
    }
  },
);

hotelRouter.get(
  '/finance/expenses',
  requirePermission('finance:read'),
  validateQuery(hotelFinanceQuerySchema),
  async (req, res) => {
    try {
      const rid = requireRid(req);
      const q = res.locals.validatedQuery as {
        from?: string;
        to?: string;
        category?: HotelExpenseCategory;
      };
      const expenses = await listHotelExpenses(rid, q);
      res.json({ expenses });
    } catch (err) {
      handleControllerError(res, err, 'Impossible de charger les dépenses hôtelières.');
    }
  },
);

hotelRouter.post(
  '/finance/expenses',
  requirePermission('finance:write'),
  validateBody(createHotelExpenseSchema),
  async (req, res) => {
    try {
      const rid = requireRid(req);
      const expense = await createHotelExpense(rid, req.auth!, req.body);
      res.status(201).json({ expense });
    } catch (err) {
      handleControllerError(res, err, 'Impossible d’enregistrer la dépense hôtelière.');
    }
  },
);

hotelRouter.patch(
  '/finance/expenses/:id',
  requirePermission('finance:write'),
  validateBody(updateHotelExpenseSchema),
  async (req, res) => {
    try {
      const rid = requireRid(req);
      const expense = await updateHotelExpense(rid, req.auth!, String(req.params.id), req.body);
      res.json({ expense });
    } catch (err) {
      handleControllerError(res, err, 'Impossible de modifier la dépense hôtelière.');
    }
  },
);

hotelRouter.delete(
  '/finance/expenses/:id',
  requirePermission('finance:write'),
  async (req, res) => {
    try {
      const rid = requireRid(req);
      await deleteHotelExpense(rid, req.auth!, String(req.params.id));
      res.json({ ok: true });
    } catch (err) {
      handleControllerError(res, err, 'Impossible de supprimer la dépense hôtelière.');
    }
  },
);

// =========================================================================
// PARAMÈTRES HÔTEL DÉDIÉS
// =========================================================================

hotelRouter.get(
  '/settings',
  requirePermission('settings:read'),
  async (req, res) => {
    try {
      const rid = requireRid(req);
      const settings = await getHotelSettings(rid);
      res.json({ settings });
    } catch (err) {
      handleControllerError(res, err, 'Impossible de charger les paramètres de l’hôtel.');
    }
  },
);

hotelRouter.patch(
  '/settings',
  requirePermission('settings:write'),
  validateBody(updateHotelSettingsSchema),
  async (req, res) => {
    try {
      const rid = requireRid(req);
      const settings = await updateHotelSettings(rid, req.auth!, req.body);
      res.json({ settings });
    } catch (err) {
      handleControllerError(res, err, 'Impossible d’enregistrer les paramètres de l’hôtel.');
    }
  },
);

// =========================================================================
// FACTURE FOLIO & REGISTRE DE POLICE
// =========================================================================

hotelRouter.get('/stays/:id/invoice', requirePermission('hotel:read'), async (req, res) => {
  try {
    const rid = requireRid(req);
    const invoice = await getStayInvoicePayload(rid, String(req.params.id));
    res.json({ invoice });
  } catch (err) {
    handleControllerError(res, err, 'Impossible de générer la facture folio.');
  }
});

hotelRouter.get('/police-register.csv', requirePermission('hotel:read'), async (req, res) => {
  try {
    const rid = requireRid(req);
    const from = typeof req.query.from === 'string' ? req.query.from : undefined;
    const to = typeof req.query.to === 'string' ? req.query.to : undefined;
    const csv = await exportPoliceRegisterCsv(rid, { from, to }, req.auth!);
    res.setHeader('Content-Type', 'text/csv; charset=utf-8');
    res.setHeader('Content-Disposition', `attachment; filename="${csv.filename}"`);
    res.send(csv.content);
  } catch (err) {
    handleControllerError(res, err, 'Impossible d’exporter le registre de police.');
  }
});

// =========================================================================
// SYNERGIE RESTAURANT POS -> CHAMBRE (ROOM CHARGE)
// =========================================================================

hotelRouter.get('/pos/occupied-rooms', requirePermission('hotel:read'), async (req, res) => {
  try {
    const rid = requireRid(req);
    const stays = await listActiveOccupiedStaysForPos(rid);
    res.json({ stays });
  } catch (err) {
    handleControllerError(res, err, 'Impossible de charger les chambres occupées.');
  }
});

hotelRouter.post(
  '/pos/charge-room',
  requirePermission('hotel:write'),
  validateBody(chargeOrderToRoomSchema),
  async (req, res) => {
    try {
      const rid = requireRid(req);
      const stay = await chargeRestaurantOrderToRoom(rid, req.auth!, req.body);
      res.status(201).json({ stay });
    } catch (err) {
      handleControllerError(res, err, 'Impossible d’imputer l’addition sur la chambre.');
    }
  },
);

hotelRouter.get('/cashier/workspace', requirePermission('hotel:read'), async (req, res) => {
  try {
    const rid = requireRid(req);
    const workspace = await getHotelCashierWorkspace(rid);
    res.json(workspace);
  } catch (err) {
    handleControllerError(res, err, 'Impossible de charger la caisse hôtelière.');
  }
});

}
