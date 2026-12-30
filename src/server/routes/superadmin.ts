import { Router } from 'express';
import { bindSuperAdminRlsScope, requireAuth, requireSuperAdmin } from '../auth.ts';
import { superadminController } from '../controllers/superadminController.ts';
import { handleControllerError } from '../services/errors.ts';
import { validateBody, validateQuery } from '../validation/validate.ts';
import {
  convertLeadSchema,
  createManualInvoiceSchema,
  createPlanSchema,
  createRestaurantAdminSchema,
  createSuperAdminSchema,
  createTicketAdminSchema,
  replyTicketAdminSchema,
  saasReconcileInvoiceSchema,
  saasSubscribersQuerySchema,
  saasSubscriptionActionSchema,
  saasTransactionsQuerySchema,
  superadminAuditQuerySchema,
  superadminAuditVerifyQuerySchema,
  superadminCronRunSchema,
  superadminDiagnosticRunSchema,
  superadminIntegrityTestsSchema,
  superadminTicketQuerySchema,
  testSmtpSchema,
  updateInvoiceStatusSchema,
  updateLeadSchema,
  updatePlanSchema,
  updatePlatformSettingsSchema,
  updateRestaurantAdminSchema,
  updateRestaurantStatusAdminSchema,
  updateSubscriptionAdminSchema,
  updateUserStatusSchema,
} from '../validation/superadminSchemas.ts';

export const superAdminRouter = Router();

superAdminRouter.use(requireAuth, requireSuperAdmin, bindSuperAdminRlsScope);

// 1. PLATFORM SUPER-ADMIN DASHBOARD
superAdminRouter.get('/dashboard', superadminController.getDashboard);

// 2. RESTAURANTS MANAGEMENT
superAdminRouter.get('/restaurants', superadminController.listRestaurants);
superAdminRouter.get('/restaurants/:id', superadminController.getRestaurantDetail);
superAdminRouter.post(
  '/restaurants',
  validateBody(createRestaurantAdminSchema),
  superadminController.createRestaurant,
);
superAdminRouter.patch(
  '/restaurants/:id',
  validateBody(updateRestaurantAdminSchema),
  superadminController.updateRestaurant,
);
superAdminRouter.patch(
  '/restaurants/:id/status',
  validateBody(updateRestaurantStatusAdminSchema),
  superadminController.updateRestaurantStatus,
);
superAdminRouter.post(
  '/restaurants/:id/owner-invite',
  superadminController.resendOwnerActivation,
);

// 3. PLANS & SUBSCRIPTIONS
superAdminRouter.get('/plans', superadminController.listPlans);
superAdminRouter.post(
  '/plans',
  validateBody(createPlanSchema),
  superadminController.createPlan,
);
superAdminRouter.patch(
  '/plans/:id',
  validateBody(updatePlanSchema),
  superadminController.updatePlan,
);
superAdminRouter.get('/subscriptions', superadminController.listSubscriptions);
superAdminRouter.patch(
  '/subscriptions/:id',
  validateBody(updateSubscriptionAdminSchema),
  superadminController.updateSubscription,
);

// 4. PLATFORM BILLING (Circuit A)
superAdminRouter.get('/billing', superadminController.listInvoices);
superAdminRouter.post(
  '/billing',
  validateBody(createManualInvoiceSchema),
  superadminController.createManualInvoice,
);
superAdminRouter.post(
  '/billing/:id/mark-paid',
  superadminController.markInvoicePaid,
);
superAdminRouter.patch(
  '/billing/:id/status',
  validateBody(updateInvoiceStatusSchema),
  superadminController.updateInvoiceStatus,
);

// 5. USERS & SESSION REVOCATION
superAdminRouter.get('/users', superadminController.listUsers);
superAdminRouter.post(
  '/users/superadmin',
  validateBody(createSuperAdminSchema),
  superadminController.createSuperAdmin,
);
superAdminRouter.patch(
  '/users/:id/status',
  validateBody(updateUserStatusSchema),
  superadminController.updateUserStatus,
);
superAdminRouter.post(
  '/users/:id/revoke-sessions',
  superadminController.revokeUserSessions,
);
superAdminRouter.post(
  '/users/:id/verify-email',
  superadminController.verifyUserEmail,
);
superAdminRouter.post(
  '/users/:id/reset-password',
  superadminController.triggerUserPasswordReset,
);

// 6. SUPPORT TICKETS & LEADS
superAdminRouter.get(
  '/tickets',
  validateQuery(superadminTicketQuerySchema),
  superadminController.listTickets,
);
superAdminRouter.post(
  '/tickets',
  validateBody(createTicketAdminSchema),
  superadminController.createTicket,
);
superAdminRouter.post(
  '/tickets/:id/reply',
  validateBody(replyTicketAdminSchema),
  superadminController.replyToTicket,
);
superAdminRouter.patch(
  '/leads/:id',
  validateBody(updateLeadSchema),
  superadminController.updateLead,
);
superAdminRouter.post(
  '/leads/:id/convert',
  validateBody(convertLeadSchema),
  superadminController.convertLead,
);

// 7. AUDIT LOGS & PLATFORM SETTINGS
superAdminRouter.get(
  '/audit',
  validateQuery(superadminAuditQuerySchema),
  superadminController.listAuditLogs,
);
superAdminRouter.get(
  '/audit/verify',
  validateQuery(superadminAuditVerifyQuerySchema),
  superadminController.verifyAuditChain,
);
superAdminRouter.get('/observability', superadminController.getObservability);
superAdminRouter.post('/observability/flush', superadminController.flushObservability);
superAdminRouter.get('/cron/runs', superadminController.listCronRuns);
superAdminRouter.post(
  '/cron/run',
  validateBody(superadminCronRunSchema),
  superadminController.runCronNow,
);
superAdminRouter.get('/settings', superadminController.getSettings);
superAdminRouter.patch(
  '/settings',
  validateBody(updatePlatformSettingsSchema),
  superadminController.updateSettings,
);
superAdminRouter.post(
  '/settings/test-smtp',
  validateBody(testSmtpSchema),
  superadminController.testSmtp,
);
superAdminRouter.post(
  '/diagnostic/run',
  validateBody(superadminDiagnosticRunSchema),
  superadminController.runDiagnostic,
);
superAdminRouter.post(
  '/diagnostic/integrity-tests',
  validateBody(superadminIntegrityTestsSchema),
  superadminController.runIntegrityTests,
);

// 8. SAAS COMMERCIALIZATION & LIFECYCLE ADMIN
superAdminRouter.get('/saas/dashboard', async (_req, res) => {
  try {
    const { getSaasCommercialDashboard } = await import('../services/saasBillingService.ts');
    res.json(await getSaasCommercialDashboard());
  } catch (err: unknown) {
    handleControllerError(res, err, 'Erreur tableau commercial SaaS.');
  }
});

superAdminRouter.get(
  '/saas/subscribers',
  validateQuery(saasSubscribersQuerySchema),
  async (_req, res) => {
    try {
      const { listSubscribersAdmin } = await import('../services/saasBillingService.ts');
      const q = res.locals.validatedQuery as {
        status?: string;
        search?: string;
        planId?: string;
      };
      const subscribers = await listSubscribersAdmin({
        status: q.status,
        search: q.search,
        planId: q.planId,
      });
      res.json({ subscribers });
    } catch (err: unknown) {
      handleControllerError(res, err, 'Erreur liste des abonnés.');
    }
  },
);

for (const action of ['suspend', 'reactivate', 'cancel', 'expire'] as const) {
  const statusMap = {
    suspend: 'SUSPENDED',
    reactivate: 'ACTIVE',
    cancel: 'CANCELLED',
    expire: 'EXPIRED',
  } as const;
  superAdminRouter.post(
    `/saas/subscriptions/:id/${action}`,
    validateBody(saasSubscriptionActionSchema),
    async (req, res) => {
      try {
        const { adminTransitionSubscription } = await import('../services/saasBillingService.ts');
        const reason = typeof req.body?.reason === 'string' && req.body.reason.trim() ? req.body.reason.trim() : undefined;
        const result = await adminTransitionSubscription(
          req.auth!,
          String(req.params.id),
          statusMap[action],
          reason,
        );
        res.json(result);
      } catch (err: unknown) {
        handleControllerError(res, err, 'Erreur transition abonnement.');
      }
    },
  );
}

superAdminRouter.get(
  '/saas/transactions',
  validateQuery(saasTransactionsQuerySchema),
  async (_req, res) => {
    try {
      const { listAllSaasTransactionsAdmin } = await import('../services/saasBillingService.ts');
      const q = res.locals.validatedQuery as { status?: string; provider?: string };
      const transactions = await listAllSaasTransactionsAdmin({
        status: q.status,
        provider: q.provider,
      });
      res.json({ transactions });
    } catch (err: unknown) {
      handleControllerError(res, err, 'Erreur transactions SaaS.');
    }
  },
);

superAdminRouter.post(
  '/saas/invoices/:id/reconcile',
  validateBody(saasReconcileInvoiceSchema),
  async (req, res) => {
    try {
      const { reconcileSaasInvoice } = await import('../services/saasBillingService.ts');
      const result = await reconcileSaasInvoice(req.auth!, String(req.params.id), {
        manualReference:
          typeof req.body?.manualReference === 'string' && req.body.manualReference.trim()
            ? req.body.manualReference.trim()
            : undefined,
        notes:
          typeof req.body?.notes === 'string' && req.body.notes.trim()
            ? req.body.notes.trim()
            : undefined,
      });
      res.json(result);
    } catch (err: unknown) {
      handleControllerError(res, err, 'Erreur rapprochement facture.');
    }
  },
);

superAdminRouter.get('/saas/webhook-events', async (_req, res) => {
  try {
    const { listWebhookEventsAdmin } = await import('../services/saasBillingService.ts');
    res.json({ events: await listWebhookEventsAdmin() });
  } catch (err: unknown) {
    handleControllerError(res, err, 'Erreur événements webhook.');
  }
});

superAdminRouter.post('/saas/notifications/run', async (_req, res) => {
  try {
    const { runSaasLifecycleAndNotifications } = await import('../services/saasBillingService.ts');
    res.json(await runSaasLifecycleAndNotifications(Date.now()));
  } catch (err: unknown) {
    handleControllerError(res, err, 'Erreur exécution cycle de vie.');
  }
});
