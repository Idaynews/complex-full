import type { Request, Response } from 'express';
import { setAuthCookie } from '../../auth.ts';
import { hasPermission } from '../../rbac.ts';
import { resolveSafeBaseUrl } from '../authController.ts';
import { authService } from '../../services/authService.ts';
import { restaurantService } from '../../services/restaurantService.ts';
import { handleControllerError } from '../../services/errors.ts';

export const tablesStocksController = {
  async getTables(req: Request, res: Response) {
    try {
      const rid = req.auth!.restaurantId!;
      const canReadQr =
        req.auth!.permissions.includes('qr:read') ||
        req.auth!.permissions.includes('superadmin:all');
      const [tables, unassignedQrCodes] = await Promise.all([
        restaurantService.getTables(rid),
        canReadQr ? restaurantService.getUnassignedQrCodes(rid) : Promise.resolve([]),
      ]);
      const visibleTables = canReadQr
        ? tables
        : tables.map(({ qrToken: _qrToken, ...table }) => table);
      res.json({ tables: visibleTables, unassignedQrCodes });
    } catch (err) {
      handleControllerError(res, err, 'Erreur chargement tables.');
    }
  },

  async createUnassignedQrCode(req: Request, res: Response) {
    try {
      const result = await restaurantService.createUnassignedQrCode(req.auth!);
      res.status(201).json(result);
    } catch (err) {
      handleControllerError(res, err, 'Erreur création QR code.');
    }
  },

  async assignQrToTable(req: Request, res: Response) {
    try {
      const result = await restaurantService.assignQrToTable(
        req.auth!,
        String(req.params.id),
        req.body || {},
      );
      res.json(result);
    } catch (err) {
      handleControllerError(res, err, 'Erreur affectation QR code.');
    }
  },

  async getSpaces(req: Request, res: Response) { try { res.json(await restaurantService.getSpaces(req.auth!.restaurantId!)); } catch (err) { handleControllerError(res, err, 'Erreur chargement des espaces.'); } },
  async createSpace(req: Request, res: Response) { try { res.status(201).json(await restaurantService.createSpace(req.auth!, req.body || {})); } catch (err) { handleControllerError(res, err, 'Erreur création espace.'); } },
  async updateSpace(req: Request, res: Response) { try { await restaurantService.updateSpace(req.auth!, String(req.params.id), req.body || {}); res.json({ ok: true }); } catch (err) { handleControllerError(res, err, 'Erreur modification espace.'); } },
  async deleteSpace(req: Request, res: Response) { try { await restaurantService.deleteSpace(req.auth!, String(req.params.id)); res.json({ ok: true }); } catch (err) { handleControllerError(res, err, 'Erreur suppression espace.'); } },

  async createTable(req: Request, res: Response) {
    try {
      const result = await restaurantService.createTable(
        req.auth!.restaurantId!,
        req.body || {},
      );
      res.status(201).json(result);
    } catch (err) {
      handleControllerError(res, err, 'Erreur création table.');
    }
  },

  async updateTable(req: Request, res: Response) {
    try {
      await restaurantService.updateTable(
        req.auth!.restaurantId!,
        String(req.params.id),
        req.body || {},
      );
      res.json({ ok: true });
    } catch (err) {
      handleControllerError(res, err, 'Erreur modification table.');
    }
  },

  async deleteTable(req: Request, res: Response) {
    try {
      await restaurantService.deleteTable(req.auth!, String(req.params.id));
      res.json({ ok: true });
    } catch (err) {
      handleControllerError(res, err, 'Erreur suppression table.');
    }
  },

  async transferTable(req: Request, res: Response) {
    try {
      await restaurantService.transferTable(
        req.auth!,
        String(req.params.id),
        req.body || {},
      );
      res.json({ ok: true });
    } catch (err) {
      handleControllerError(res, err, 'Erreur transfert de table.');
    }
  },

  async mergeTables(req: Request, res: Response) {
    try {
      await restaurantService.mergeTables(
        req.auth!,
        String(req.params.id),
        req.body || {},
      );
      res.json({ ok: true });
    } catch (err) {
      handleControllerError(res, err, 'Erreur fusion de tables.');
    }
  },

  async updateTableStatus(req: Request, res: Response) {
    try {
      await restaurantService.updateTableStatus(
        req.auth!.restaurantId!,
        String(req.params.id),
        req.body?.status,
      );
      res.json({ ok: true });
    } catch (err) {
      handleControllerError(res, err, 'Erreur mise à jour table.');
    }
  },

  async regenerateTableQr(req: Request, res: Response) {
    try {
      const result = await restaurantService.regenerateTableQr(
        req.auth!,
        String(req.params.id),
      );
      res.json(result);
    } catch (err) {
      handleControllerError(res, err, 'Erreur régénération QR.');
    }
  },

  async getStocks(req: Request, res: Response) {
    try {
      const data = await restaurantService.getStocks(req.auth!.restaurantId!);
      const canReadCosts = req.auth!.permissions.includes('stocks:write');
      res.json({
        ...data,
        stocks: canReadCosts
          ? data.stocks
          : data.stocks.map((stock) => ({
              ...stock,
              unitCostXof: 0,
              supplierName: '',
            })),
      });
    } catch (err) {
      handleControllerError(res, err, 'Erreur chargement stocks.');
    }
  },

  async createStockItem(req: Request, res: Response) {
    try {
      const id = await restaurantService.createStockItem(
        req.auth!,
        req.body || {},
      );
      res.status(201).json({ id });
    } catch (err) {
      handleControllerError(res, err, 'Erreur ajout ingrédient.');
    }
  },

  async updateStockItem(req: Request, res: Response) {
    try {
      const result = await restaurantService.updateStockItem(
        req.auth!,
        String(req.params.id),
        req.body || {},
      );
      res.json(result);
    } catch (err) {
      handleControllerError(res, err, 'Erreur modification ingrédient.');
    }
  },

  async deleteStockItem(req: Request, res: Response) {
    try {
      await restaurantService.deleteStockItem(req.auth!, String(req.params.id));
      res.json({ ok: true });
    } catch (err) {
      handleControllerError(res, err, 'Erreur suppression ingrédient.');
    }
  },

  async getPurchaseOrders(req: Request, res: Response) {
    try {
      const purchaseOrders = await restaurantService.getPurchaseOrders(
        req.auth!.restaurantId!,
      );
      res.json({ purchaseOrders });
    } catch (err) {
      handleControllerError(res, err, 'Erreur chargement bons de commande.');
    }
  },

  async createPurchaseOrder(req: Request, res: Response) {
    try {
      const result = await restaurantService.createPurchaseOrder(
        req.auth!,
        req.body || {},
      );
      res.status(201).json({ purchaseOrder: result });
    } catch (err) {
      handleControllerError(res, err, 'Erreur création bon de commande.');
    }
  },

  async updatePurchaseOrderStatus(req: Request, res: Response) {
    try {
      await restaurantService.updatePurchaseOrderStatus(
        req.auth!,
        String(req.params.id),
        req.body?.status,
      );
      res.json({ ok: true });
    } catch (err) {
      handleControllerError(res, err, 'Erreur mise à jour bon de commande.');
    }
  },

  async reportManualStockDecrease(req: Request, res: Response) {
    try {
      const result = await restaurantService.reportManualStockDecrease(
        req.auth!,
        String(req.params.id),
        req.body || {},
      );
      res.json(result);
    } catch (err) {
      handleControllerError(res, err, 'Erreur signalement baisse de composant.');
    }
  },

  async moveStock(req: Request, res: Response) {
    try {
      const result = await restaurantService.moveStock(
        req.auth!,
        String(req.params.id),
        req.body || {},
      );
      res.json(result);
    } catch (err) {
      handleControllerError(res, err, 'Erreur mouvement stock.');
    }
  },

  async transferKitchenStock(req: Request, res: Response) {
    try {
      const result = await restaurantService.transferKitchenStock(
        req.auth!,
        req.body || {},
      );
      res.json(result);
    } catch (err) {
      handleControllerError(res, err, 'Erreur transfert stock cuisine.');
    }
  },

  async listRawStockCategories(req: Request, res: Response) {
    try {
      const rawCategories = await restaurantService.listRawStockCategories(
        req.auth!.restaurantId!,
      );
      res.json({ rawCategories });
    } catch (err) {
      handleControllerError(res, err, 'Erreur chargement catégories de stock brut.');
    }
  },

  async createRawStockCategory(req: Request, res: Response) {
    try {
      const result = await restaurantService.createRawStockCategory(
        req.auth!,
        req.body || {},
      );
      res.status(201).json(result);
    } catch (err) {
      handleControllerError(res, err, 'Erreur création catégorie de stock brut.');
    }
  },

  async deleteRawStockCategory(req: Request, res: Response) {
    try {
      const result = await restaurantService.deleteRawStockCategory(
        req.auth!,
        String(req.params.id),
      );
      res.json(result);
    } catch (err) {
      handleControllerError(res, err, 'Erreur suppression catégorie de stock brut.');
    }
  },

  async listStockControlSessions(req: Request, res: Response) {
    try {
      const data = await restaurantService.listStockControlSessions(
        req.auth!.restaurantId!,
      );
      res.json(data);
    } catch (err) {
      handleControllerError(res, err, 'Erreur chargement sessions de contrôle de stock.');
    }
  },

  async openStockControlSession(req: Request, res: Response) {
    try {
      const result = await restaurantService.openStockControlSession(
        req.auth!,
        req.body || {},
      );
      res.status(201).json(result);
    } catch (err) {
      handleControllerError(res, err, 'Erreur ouverture session de contrôle de stock.');
    }
  },

  async importToStockControlSession(req: Request, res: Response) {
    try {
      const result = await restaurantService.importToStockControlSession(
        req.auth!,
        String(req.params.id),
        req.body || {},
      );
      res.json(result);
    } catch (err) {
      handleControllerError(res, err, 'Erreur import vers session de contrôle.');
    }
  },

  async closeStockControlSession(req: Request, res: Response) {
    try {
      const result = await restaurantService.closeStockControlSession(
        req.auth!,
        String(req.params.id),
        req.body || {},
      );
      res.json(result);
    } catch (err) {
      handleControllerError(res, err, 'Erreur clôture session de contrôle de stock.');
    }
  },

  async getStockAlertConfig(req: Request, res: Response) {
    try {
      const data = await restaurantService.getStockAlertConfig(
        req.auth!.restaurantId!,
      );
      res.json(data);
    } catch (err) {
      handleControllerError(
        res,
        err,
        'Erreur chargement configuration alertes stock.',
      );
    }
  },

  async updateStockAlertConfig(req: Request, res: Response) {
    try {
      const settings = await restaurantService.updateStockAlertConfig(
        req.auth!,
        req.body || {},
      );
      res.json({ settings });
    } catch (err) {
      handleControllerError(
        res,
        err,
        'Erreur mise à jour configuration alertes stock.',
      );
    }
  },

  async triggerManualStockAlert(req: Request, res: Response) {
    try {
      const result = await restaurantService.triggerManualStockAlert(
        req.auth!,
        String(req.params.id),
      );
      res.json(result);
    } catch (err) {
      handleControllerError(res, err, 'Erreur envoi alerte stock.');
    }
  },

  async testStockAlertEmail(req: Request, res: Response) {
    try {
      const result = await restaurantService.testStockAlertEmail(req.auth!);
      res.json(result);
    } catch (err) {
      handleControllerError(res, err, 'Erreur test SMTP.');
    }
  },

  async dispatchCriticalStockAlerts(req: Request, res: Response) {
    try {
      const result = await restaurantService.dispatchCriticalStocksSummary(
        req.auth!,
      );
      res.json(result);
    } catch (err) {
      handleControllerError(
        res,
        err,
        'Erreur envoi bilan critique des stocks.',
      );
    }
  },

  async getNotifications(req: Request, res: Response) {
    try {
      const data = await restaurantService.getNotifications(req.auth!);
      res.json(data);
    } catch (err) {
      handleControllerError(res, err, 'Erreur chargement notifications.');
    }
  },

  async markNotificationsRead(req: Request, res: Response) {
    try {
      await restaurantService.markNotificationsRead(req.auth!, req.body || {});
      res.json({ ok: true });
    } catch (err) {
      handleControllerError(res, err, 'Erreur mise à jour notifications.');
    }
  },

};
