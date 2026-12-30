import type { Request, Response } from 'express';
import { setAuthCookie } from '../../auth.ts';
import { hasPermission } from '../../rbac.ts';
import { resolveSafeBaseUrl } from '../authController.ts';
import { authService } from '../../services/authService.ts';
import { restaurantService } from '../../services/restaurantService.ts';
import { handleControllerError } from '../../services/errors.ts';

export const fneAccountingController = {
  async getFneOverview(req: Request, res: Response) {
    try {
      const data = await restaurantService.getFneOverview(req.auth!.restaurantId!);
      res.json(data);
    } catch (err) {
      handleControllerError(res, err, 'Erreur chargement du module FNE.');
    }
  },

  async updateFneSettings(req: Request, res: Response) {
    try {
      const settings = await restaurantService.updateFneSettings(
        req.auth!,
        req.body || {},
      );
      res.json({ settings });
    } catch (err) {
      handleControllerError(res, err, 'Erreur configuration FNE.');
    }
  },

  async certifyFneInvoice(req: Request, res: Response) {
    try {
      const invoice = await restaurantService.certifyFneInvoice(
        req.auth!,
        req.body || {},
      );
      res.status(201).json({ invoice });
    } catch (err) {
      handleControllerError(res, err, 'Erreur normalisation facture FNE.');
    }
  },

  async issueFneCreditNote(req: Request, res: Response) {
    try {
      const invoice = await restaurantService.issueFneCreditNote(
        req.auth!,
        String(req.params.id),
        req.body || {},
      );
      res.status(201).json({ invoice });
    } catch (err) {
      handleControllerError(res, err, 'Erreur émission avoir FNE.');
    }
  },

  async retryFneInvoice(req: Request, res: Response) {
    try {
      const invoice = await restaurantService.retryFneInvoiceNow(
        req.auth!,
        String(req.params.id),
      );
      res.json({ invoice });
    } catch (err) {
      handleControllerError(res, err, 'Erreur relance synchronisation FNE.');
    }
  },

  // ── COMPTABILITE SYSCOHADA ─────────────────────────────────────────────────
  async getAccountingWorkspace(req: Request, res: Response) {
    try {
      const data = await restaurantService.getAccountingWorkspace(
        req.auth!.restaurantId!,
        {
          startDate: req.query.startDate,
          endDate: req.query.endDate,
          journalCode: req.query.journalCode,
          accountId: req.query.accountId,
          scope: req.query.scope,
        },
      );
      res.json(data);
    } catch (err) {
      handleControllerError(res, err, 'Erreur chargement de la comptabilité.');
    }
  },

  async syncAccounting(req: Request, res: Response) {
    try {
      const scope = req.body?.scope ?? req.query.scope;
      const result = await restaurantService.syncOperationsToAccounting(
        req.auth!,
        scope ? { scope } : undefined,
      );
      res.json(result);
    } catch (err) {
      handleControllerError(res, err, 'Erreur synchronisation comptable.');
    }
  },

  async createAccountingAccount(req: Request, res: Response) {
    try {
      const account = await restaurantService.createAccountingAccount(
        req.auth!,
        req.body || {},
      );
      res.status(201).json({ account });
    } catch (err) {
      handleControllerError(res, err, 'Erreur création compte comptable.');
    }
  },

  async toggleAccountingAccount(req: Request, res: Response) {
    try {
      const account = await restaurantService.toggleAccountingAccountActive(
        req.auth!,
        String(req.params.id),
        Boolean(req.body?.active),
      );
      res.json({ account });
    } catch (err) {
      handleControllerError(res, err, 'Erreur mise à jour compte comptable.');
    }
  },

  async createAccountingEntry(req: Request, res: Response) {
    try {
      const entry = await restaurantService.createAccountingEntry(
        req.auth!,
        req.body || {},
      );
      res.status(201).json({ entry });
    } catch (err) {
      handleControllerError(res, err, 'Erreur passation écriture comptable.');
    }
  },

  async reverseAccountingEntry(req: Request, res: Response) {
    try {
      const entry = await restaurantService.reverseAccountingEntry(
        req.auth!,
        String(req.params.id),
      );
      res.status(201).json({ entry });
    } catch (err) {
      handleControllerError(res, err, 'Erreur contre-passation écriture.');
    }
  },

  async exportAccountingCsv(req: Request, res: Response) {
    try {
      const csv = await restaurantService.exportAccountingCsv(
        req.auth!.restaurantId!,
        {
          startDate: req.query.startDate,
          endDate: req.query.endDate,
          journalCode: req.query.journalCode,
          scope: req.query.scope,
        },
      );
      const fileSuffix =
        String(req.query.scope || '').toUpperCase() === 'HOTEL'
          ? 'hotel'
          : 'restomax';
      res.setHeader('Content-Type', 'text/csv; charset=utf-8');
      res.setHeader(
        'Content-Disposition',
        `attachment; filename="grand-journal-syscohada-${fileSuffix}.csv"`,
      );
      res.send(csv);
    } catch (err) {
      handleControllerError(res, err, 'Erreur export comptable CSV.');
    }
  },

  async listAccountingArchives(req: Request, res: Response) {
    try {
      const archives = await restaurantService.listAccountingArchives(
        req.auth!.restaurantId!,
      );
      res.json({ archives });
    } catch (err) {
      handleControllerError(res, err, 'Erreur chargement archives comptables.');
    }
  },

  async createAccountingArchive(req: Request, res: Response) {
    try {
      const archive = await restaurantService.createAccountingArchive(
        req.auth!,
        req.body || {},
      );
      res.status(201).json({ archive });
    } catch (err) {
      handleControllerError(res, err, 'Erreur scellement archive comptable.');
    }
  },

  async verifyAccountingArchive(req: Request, res: Response) {
    try {
      const verification = await restaurantService.verifyAccountingArchive(
        req.auth!.restaurantId!,
        String(req.params.id),
      );
      res.json(verification);
    } catch (err) {
      handleControllerError(res, err, 'Erreur vérification archive comptable.');
    }
  },

  async exportAccountingArchiveJson(req: Request, res: Response) {
    try {
      const bundle = await restaurantService.exportAccountingArchiveJson(
        req.auth!.restaurantId!,
        String(req.params.id),
      );
      const filename = `archive-fiscale-${bundle.archive.periodMonth}-restomax.json`;
      res.setHeader('Content-Type', 'application/json; charset=utf-8');
      res.setHeader(
        'Content-Disposition',
        `attachment; filename="${filename}"`,
      );
      res.send(JSON.stringify(bundle, null, 2));
    } catch (err) {
      handleControllerError(res, err, 'Erreur export archive comptable signée.');
    }
  },

  async exportMonthlyFiscalReport(req: Request, res: Response) {
    try {
      const periodMonth = String(req.query.periodMonth || '').trim();
      const format = req.query.format === 'json' ? 'json' : 'csv';
      const report = await restaurantService.generateMonthlyFiscalReport(
        req.auth!.restaurantId!,
        periodMonth,
      );
      const safeMonth = report.periodMonth;
      res.setHeader('Cache-Control', 'no-store');
      res.setHeader('X-Content-Type-Options', 'nosniff');
      if (format === 'json') {
        res.setHeader('Content-Type', 'application/json; charset=utf-8');
        res.setHeader(
          'Content-Disposition',
          `attachment; filename="rapport-fiscal-syscohada-${safeMonth}.json"`,
        );
        res.send(JSON.stringify(report, null, 2));
        return;
      }
      const csv = restaurantService.formatMonthlyFiscalReportCsv(report);
      res.setHeader('Content-Type', 'text/csv; charset=utf-8');
      res.setHeader(
        'Content-Disposition',
        `attachment; filename="rapport-fiscal-syscohada-${safeMonth}.csv"`,
      );
      res.send(csv);
    } catch (err) {
      handleControllerError(
        res,
        err,
        'Erreur génération du rapport fiscal mensuel SYSCOHADA.',
      );
    }
  },

  // ── ESPACE DE GESTION INTÉGRÉ ──────────────────────────────────────────────
};
