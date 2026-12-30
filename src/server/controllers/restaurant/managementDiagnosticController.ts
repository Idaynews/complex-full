import type { Request, Response } from 'express';
import { setAuthCookie } from '../../auth.ts';
import { hasPermission } from '../../rbac.ts';
import { resolveSafeBaseUrl } from '../authController.ts';
import { authService } from '../../services/authService.ts';
import { restaurantService } from '../../services/restaurantService.ts';
import { handleControllerError } from '../../services/errors.ts';

export const managementDiagnosticController = {
  async getManagementOverview(req: Request, res: Response) {
    try {
      const overview = await restaurantService.getManagementOverview(req.auth!.restaurantId!, {
        startDate: req.query.startDate,
        endDate: req.query.endDate,
      });
      res.json(overview);
    } catch (err) {
      handleControllerError(res, err, 'Erreur chargement espace de gestion.');
    }
  },

  async listTreasury(req: Request, res: Response) {
    try {
      const data = await restaurantService.listTreasury(req.auth!.restaurantId!, {
        accountId: req.query.accountId,
        startDate: req.query.startDate,
        endDate: req.query.endDate,
        direction: req.query.direction,
        limit: req.query.limit,
        offset: req.query.offset,
      });
      res.json(data);
    } catch (err) {
      handleControllerError(res, err, 'Erreur chargement trésorerie.');
    }
  },

  async createTreasuryAccount(req: Request, res: Response) {
    try {
      const account = await restaurantService.createTreasuryAccount(req.auth!, req.body || {});
      res.status(201).json({ account });
    } catch (err) {
      handleControllerError(res, err, 'Erreur création compte de trésorerie.');
    }
  },

  async updateTreasuryAccount(req: Request, res: Response) {
    try {
      const account = await restaurantService.updateTreasuryAccount(
        req.auth!,
        String(req.params.id),
        req.body || {},
      );
      res.json({ account });
    } catch (err) {
      handleControllerError(res, err, 'Erreur mise à jour compte de trésorerie.');
    }
  },

  async recordManualTreasuryMovement(req: Request, res: Response) {
    try {
      const movement = await restaurantService.recordManualTreasuryMovement(req.auth!, req.body || {});
      res.status(201).json({ movement });
    } catch (err) {
      handleControllerError(res, err, 'Erreur enregistrement mouvement de trésorerie.');
    }
  },

  async transferTreasuryBetweenAccounts(req: Request, res: Response) {
    try {
      const result = await restaurantService.transferTreasuryBetweenAccounts(req.auth!, req.body || {});
      res.status(201).json(result);
    } catch (err) {
      handleControllerError(res, err, 'Erreur transfert inter-comptes.');
    }
  },

  async listSuppliersAndPayments(req: Request, res: Response) {
    try {
      const data = await restaurantService.listSuppliersAndPayments(req.auth!.restaurantId!);
      res.json(data);
    } catch (err) {
      handleControllerError(res, err, 'Erreur chargement fournisseurs et règlements.');
    }
  },

  async createSupplier(req: Request, res: Response) {
    try {
      const supplier = await restaurantService.createSupplier(req.auth!, req.body || {});
      res.status(201).json({ supplier });
    } catch (err) {
      handleControllerError(res, err, 'Erreur création fournisseur.');
    }
  },

  async updateSupplier(req: Request, res: Response) {
    try {
      const result = await restaurantService.updateSupplier(req.auth!, String(req.params.id), req.body || {});
      res.json(result);
    } catch (err) {
      handleControllerError(res, err, 'Erreur mise à jour fournisseur.');
    }
  },

  async recordSupplierPayment(req: Request, res: Response) {
    try {
      const result = await restaurantService.recordSupplierPayment(req.auth!, req.body || {});
      res.status(201).json(result);
    } catch (err) {
      handleControllerError(res, err, 'Erreur enregistrement règlement fournisseur.');
    }
  },

  async listPayroll(req: Request, res: Response) {
    try {
      const data = await restaurantService.listPayroll(req.auth!.restaurantId!, req.query.periodMonth);
      res.json(data);
    } catch (err) {
      handleControllerError(res, err, 'Erreur chargement paie et rémunérations.');
    }
  },

  async generatePayrollForMonth(req: Request, res: Response) {
    try {
      const result = await restaurantService.generatePayrollForMonth(req.auth!, req.body?.periodMonth);
      res.json(result);
    } catch (err) {
      handleControllerError(res, err, 'Erreur calcul automatique de la paie.');
    }
  },

  async updatePayrollEntry(req: Request, res: Response) {
    try {
      const result = await restaurantService.updatePayrollEntry(req.auth!, String(req.params.id), req.body || {});
      res.json(result);
    } catch (err) {
      handleControllerError(res, err, 'Erreur mise à jour fiche de paie.');
    }
  },

  async payPayrollEntry(req: Request, res: Response) {
    try {
      const result = await restaurantService.payPayrollEntry(req.auth!, String(req.params.id), req.body || {});
      res.json(result);
    } catch (err) {
      handleControllerError(res, err, 'Erreur versement salaire.');
    }
  },

  async listCustomerCredits(req: Request, res: Response) {
    try {
      const data = await restaurantService.listCustomerCredits(req.auth!.restaurantId!);
      res.json(data);
    } catch (err) {
      handleControllerError(res, err, 'Erreur chargement crédits et ardoises clients.');
    }
  },

  async recordCustomerCreditTx(req: Request, res: Response) {
    try {
      const result = await restaurantService.recordCustomerCreditTx(
        req.auth!,
        String(req.params.customerId),
        req.body || {},
      );
      res.status(201).json(result);
    } catch (err) {
      handleControllerError(res, err, 'Erreur opération ardoise client.');
    }
  },

  async updateCustomerCreditLimit(req: Request, res: Response) {
    try {
      const result = await restaurantService.updateCustomerCreditLimit(
        req.auth!,
        String(req.params.customerId),
        Number(req.body?.creditLimitXof ?? 0),
      );
      res.json(result);
    } catch (err) {
      handleControllerError(res, err, 'Erreur mise à jour plafond client.');
    }
  },

  async getControlsAndAnomalies(req: Request, res: Response) {
    try {
      const anomalies = await restaurantService.getControlsAndAnomalies(req.auth!.restaurantId!);
      res.json({ anomalies });
    } catch (err) {
      handleControllerError(res, err, 'Erreur contrôles et détection d’anomalies.');
    }
  },

  async getFinancialSettings(req: Request, res: Response) {
    try {
      const settings = await restaurantService.getFinancialSettings(req.auth!.restaurantId!);
      res.json({ settings });
    } catch (err) {
      handleControllerError(res, err, 'Erreur chargement paramètres financiers.');
    }
  },

  async updateFinancialSettings(req: Request, res: Response) {
    try {
      const settings = await restaurantService.updateFinancialSettings(req.auth!, req.body || {});
      res.json({ settings });
    } catch (err) {
      handleControllerError(res, err, 'Erreur sauvegarde paramètres financiers.');
    }
  },

  async runDiagnostic(req: Request, res: Response) {
    try {
      const canProbeNetwork = hasPermission(req.auth!.permissions, 'settings:write');
      const report = await restaurantService.runSystemDiagnostic(req.auth!, {
        probeNetwork: canProbeNetwork && req.body?.probeNetwork !== false,
      });
      res.json(report);
    } catch (err) {
      handleControllerError(res, err, 'Erreur lors de l’exécution du diagnostic système.');
    }
  },

  async runIntegrityTests(req: Request, res: Response) {
    try {
      const report = await restaurantService.runIntegrityTests(req.auth!);
      res.json(report);
    } catch (err) {
      handleControllerError(res, err, 'Erreur lors de l’exécution des tests d’intégrité.');
    }
  },
};
