import type { Request, Response } from 'express';
import { setAuthCookie } from '../../auth.ts';
import { hasPermission } from '../../rbac.ts';
import { resolveSafeBaseUrl } from '../authController.ts';
import { authService } from '../../services/authService.ts';
import { restaurantService } from '../../services/restaurantService.ts';
import { handleControllerError } from '../../services/errors.ts';

export const financeSettingsController = {
  async getFinance(req: Request, res: Response) {
    try {
      const data = await restaurantService.getFinanceSummary(
        req.auth!.restaurantId!,
        {
          startDate: req.query.startDate,
          endDate: req.query.endDate,
        },
      );
      res.json(data);
    } catch (err) {
      handleControllerError(res, err, 'Erreur chargement finances.');
    }
  },

  async createExpense(req: Request, res: Response) {
    try {
      const id = await restaurantService.createExpense(
        req.auth!,
        req.body || {},
      );
      res.status(201).json({ id });
    } catch (err) {
      handleControllerError(res, err, 'Erreur création dépense.');
    }
  },

  async updateExpense(req: Request, res: Response) {
    try {
      await restaurantService.updateExpense(
        req.auth!,
        String(req.params.id),
        req.body || {},
      );
      res.json({ ok: true });
    } catch (err) {
      handleControllerError(res, err, 'Erreur modification dépense.');
    }
  },

  async deleteExpense(req: Request, res: Response) {
    try {
      await restaurantService.deleteExpense(req.auth!, String(req.params.id));
      res.json({ ok: true });
    } catch (err) {
      handleControllerError(res, err, 'Erreur suppression dépense.');
    }
  },

  async exportOrdersCsv(req: Request, res: Response) {
    try {
      const csv = await restaurantService.exportOrdersCsv(req.auth!.restaurantId!, {
        startDate: req.query.startDate,
        endDate: req.query.endDate,
      });
      res.setHeader('Content-Type', 'text/csv; charset=utf-8');
      res.setHeader(
        'Content-Disposition',
        'attachment; filename="rapport-ventes-restomax.csv"',
      );
      res.send(csv);
    } catch (err) {
      handleControllerError(res, err, 'Erreur export CSV.');
    }
  },

  async getSettings(req: Request, res: Response) {
    try {
      const data = await restaurantService.getSettings(req.auth!.restaurantId!);
      res.json(data);
    } catch (err) {
      handleControllerError(res, err, 'Erreur chargement paramètres.');
    }
  },

  async updateSettings(req: Request, res: Response) {
    try {
      await restaurantService.updateSettings(req.auth!, req.body || {});
      res.json({ ok: true });
    } catch (err) {
      handleControllerError(res, err, 'Erreur mise à jour paramètres.');
    }
  },

  async getSubscriptionPortal(req: Request, res: Response) {
    try {
      const data = await restaurantService.getSubscriptionPortal(
        req.auth!.restaurantId!,
      );
      res.json(data);
    } catch (err) {
      handleControllerError(res, err, 'Erreur chargement portail abonnement.');
    }
  },

  async checkoutSubscription(req: Request, res: Response) {
    try {
      const baseUrl = resolveSafeBaseUrl(req);
      const result = await restaurantService.checkoutSubscription(
        req.auth!,
        req.body || {},
        baseUrl,
      );
      res.status(201).json(result);
    } catch (err) {
      handleControllerError(res, err, 'Erreur paiement abonnement.');
    }
  },

  async verifySubscription(req: Request, res: Response) {
    try {
      const result = await restaurantService.verifySubscriptionPayment(
        req.auth!,
        req.body || {},
      );
      res.json(result);
    } catch (err) {
      handleControllerError(res, err, 'Erreur vérification du paiement en ligne.');
    }
  },

  async updateAutoRenew(req: Request, res: Response) {
    try {
      const result = await restaurantService.updateSubscriptionAutoRenew(
        req.auth!,
        req.body || {},
      );
      res.json(result);
    } catch (err) {
      handleControllerError(res, err, 'Erreur mise à jour renouvellement automatique.');
    }
  },

  async renewSubscription(req: Request, res: Response) {
    try {
      const baseUrl = resolveSafeBaseUrl(req);
      const result = await restaurantService.renewSubscriptionNow(
        req.auth!,
        req.body || {},
        baseUrl,
      );
      res.status(201).json(result);
    } catch (err) {
      handleControllerError(res, err, 'Erreur renouvellement abonnement.');
    }
  },

  async printEscposTicket(req: Request, res: Response) {
    try {
      const result = await restaurantService.printEscposTicket(
        req.auth!,
        req.body || {},
      );
      res.json(result);
    } catch (err) {
      handleControllerError(res, err, 'Erreur impression thermique ESC/POS.');
    }
  },

  async getTickets(req: Request, res: Response) {
    try {
      const tickets = await restaurantService.getTickets(req.auth!.restaurantId!);
      res.json({ tickets });
    } catch (err) {
      handleControllerError(res, err, 'Erreur chargement tickets.');
    }
  },

  async createTicket(req: Request, res: Response) {
    try {
      const id = await restaurantService.createTicket(req.auth!, req.body || {});
      res.status(201).json({ id });
    } catch (err) {
      handleControllerError(res, err, 'Erreur création ticket.');
    }
  },

  async getAuditLogs(req: Request, res: Response) {
    try {
      const result = await restaurantService.getAuditLogs(req.auth!.restaurantId!, {
        page: req.query.page,
        limit: req.query.limit,
        action: req.query.action,
        targetType: req.query.targetType,
        search: req.query.search ?? req.query.q,
        startDate: req.query.startDate,
        endDate: req.query.endDate,
        sortDir: req.query.sortDir,
      });
      res.json(result);
    } catch (err) {
      handleControllerError(res, err, 'Erreur chargement du journal d’audit.');
    }
  },

  async verifyAuditLogsChain(req: Request, res: Response) {
    try {
      const verification = await restaurantService.verifyAuditLogsChain(
        req.auth!.restaurantId!,
      );
      res.json(verification);
    } catch (err) {
      handleControllerError(res, err, 'Erreur vérification intégrité journal d’audit.');
    }
  },

  // ── FNE (FACTURE NORMALISEE ELECTRONIQUE) ──────────────────────────────────
};
