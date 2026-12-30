import type { Request, Response } from 'express';
import { setAuthCookie } from '../../auth.ts';
import { hasPermission } from '../../rbac.ts';
import { resolveSafeBaseUrl } from '../authController.ts';
import { authService } from '../../services/authService.ts';
import { restaurantService } from '../../services/restaurantService.ts';
import { handleControllerError } from '../../services/errors.ts';

export const menuOrdersController = {
  async getDashboard(req: Request, res: Response) {
    try {
      const data = await restaurantService.getDashboard(req.auth!);
      res.json(data);
    } catch (err) {
      handleControllerError(res, err, 'Erreur chargement dashboard.');
    }
  },

  async getMenu(req: Request, res: Response) {
    try {
      const menu = await restaurantService.getMenu(req.auth!);
      res.json(menu);
    } catch (err) {
      handleControllerError(res, err, 'Erreur chargement menu.');
    }
  },

  async createCategory(req: Request, res: Response) {
    try {
      const category = await restaurantService.createCategory(
        req.auth!.restaurantId!,
        req.body || {},
      );
      res.status(201).json({ category });
    } catch (err) {
      handleControllerError(res, err, 'Erreur création catégorie.');
    }
  },

  async updateCategory(req: Request, res: Response) {
    try {
      await restaurantService.updateCategory(
        req.auth!.restaurantId!,
        String(req.params.id),
        req.body || {},
      );
      res.json({ ok: true });
    } catch (err) {
      handleControllerError(res, err, 'Erreur mise à jour catégorie.');
    }
  },

  async deleteCategory(req: Request, res: Response) {
    try {
      await restaurantService.deleteCategory(req.auth!, String(req.params.id));
      res.json({ ok: true });
    } catch (err) {
      handleControllerError(res, err, 'Erreur suppression catégorie.');
    }
  },

  async createMenuItem(req: Request, res: Response) {
    try {
      const id = await restaurantService.createMenuItem(req.auth!, req.body || {});
      res.status(201).json({ id });
    } catch (err) {
      handleControllerError(res, err, 'Erreur création article.');
    }
  },

  async addMenuItemStock(req: Request, res: Response) {
    try {
      const result = await restaurantService.addMenuItemStock(
        req.auth!,
        String(req.params.id),
        req.body || {},
      );
      res.json(result);
    } catch (err) {
      handleControllerError(res, err, 'Erreur réapprovisionnement article.');
    }
  },

  async adjustMenuItemStock(req: Request, res: Response) {
    try {
      const result = await restaurantService.adjustMenuItemStock(req.auth!, String(req.params.id), req.body || {});
      res.json(result);
    } catch (err) {
      handleControllerError(res, err, 'Erreur ajustement stock article.');
    }
  },

  async updateMenuItem(req: Request, res: Response) {
    try {
      await restaurantService.updateMenuItem(
        req.auth!,
        String(req.params.id),
        req.body || {},
      );
      res.json({ ok: true });
    } catch (err) {
      handleControllerError(res, err, 'Erreur mise à jour article.');
    }
  },

  async deleteMenuItem(req: Request, res: Response) {
    try {
      await restaurantService.deleteMenuItem(req.auth!, String(req.params.id));
      res.json({ ok: true });
    } catch (err) {
      handleControllerError(res, err, 'Erreur suppression article.');
    }
  },

  async getRecipes(req: Request, res: Response) {
    try {
      const menuItemId =
        typeof req.query.menuItemId === 'string' ? req.query.menuItemId : undefined;
      const recipes = await restaurantService.getRecipes(
        req.auth!.restaurantId!,
        menuItemId,
      );
      res.json({ recipes });
    } catch (err) {
      handleControllerError(res, err, 'Erreur chargement fiches techniques.');
    }
  },

  async updateMenuItemRecipe(req: Request, res: Response) {
    try {
      const recipes = await restaurantService.updateMenuItemRecipe(
        req.auth!,
        String(req.params.id),
        req.body || {},
      );
      res.json({ recipes });
    } catch (err) {
      handleControllerError(res, err, 'Erreur mise à jour fiche technique.');
    }
  },

  async getOrders(req: Request, res: Response) {
    try {
      const result = await restaurantService.getOrders(req.auth!, {
        page: req.query.page,
        limit: req.query.limit,
        status: req.query.status,
        orderType: req.query.orderType,
        tableId: req.query.tableId,
        search: req.query.search ?? req.query.q,
        startDate: req.query.startDate,
        endDate: req.query.endDate,
        sortBy: req.query.sortBy,
        sortDir: req.query.sortDir,
      });
      res.json(result);
    } catch (err) {
      handleControllerError(res, err, 'Erreur chargement commandes.');
    }
  },

  async createPosOrder(req: Request, res: Response) {
    try {
      const offlineOriginHeader = String(req.headers['x-offline-origin'] || '').trim();
      const offlineMeta =
        offlineOriginHeader === 'pos-queue'
          ? {
              origin: 'pos-queue' as const,
              createdAt: String(req.headers['x-offline-created-at'] || '').slice(0, 64),
              localRef: String(req.headers['x-offline-ref'] || '').slice(0, 64),
            }
          : undefined;
      const result = await restaurantService.createPosOrder(
        req.auth!,
        req.body || {},
        offlineMeta,
      );
      if (result.deduplicated) {
        res.status(200).json({ order: result.order, deduplicated: true });
        return;
      }
      res.status(201).json({ order: result.order });
    } catch (err) {
      handleControllerError(res, err, 'Erreur création commande.');
    }
  },

  async updateOrderPrepStatus(req: Request, res: Response) {
    try {
      const result = await restaurantService.updateOrderPrepStatus(
        req.auth!, String(req.params.id), req.body?.prepStatus, req.body?.station,
      );
      res.json(result);
    } catch (err) {
      handleControllerError(res, err, 'Erreur mise à jour globale de préparation.');
    }
  },

  async updateOrderItemPrepStatus(req: Request, res: Response) {
    try {
      const result = await restaurantService.updateOrderItemPrepStatus(
        req.auth!,
        String(req.params.id),
        String(req.params.itemId),
        req.body?.prepStatus,
      );
      res.json(result);
    } catch (err) {
      handleControllerError(res, err, 'Erreur mise à jour préparation article.');
    }
  },

  async updateOrderStatus(req: Request, res: Response) {
    try {
      await restaurantService.updateOrderStatus(
        req.auth!,
        String(req.params.id),
        req.body?.status,
      );
      res.json({ ok: true });
    } catch (err) {
      handleControllerError(res, err, 'Erreur mise à jour commande.');
    }
  },

  async getPayments(req: Request, res: Response) {
    try {
      const result = await restaurantService.getPayments(req.auth!.restaurantId!, {
        page: req.query.page,
        limit: req.query.limit,
        status: req.query.status,
        method: req.query.method,
        search: req.query.search ?? req.query.q,
        startDate: req.query.startDate,
        endDate: req.query.endDate,
        sortBy: req.query.sortBy,
        sortDir: req.query.sortDir,
      });
      res.json(result);
    } catch (err) {
      handleControllerError(res, err, 'Erreur chargement paiements.');
    }
  },

  async payOrder(req: Request, res: Response) {
    try {
      const offlineOriginHeader = String(req.headers['x-offline-origin'] || '').trim();
      const offlineMeta =
        offlineOriginHeader === 'pos-queue'
          ? {
              origin: 'pos-queue' as const,
              createdAt: String(req.headers['x-offline-created-at'] || '').slice(0, 64),
              localRef: String(req.headers['x-offline-ref'] || '').slice(0, 64),
            }
          : undefined;
      const result = await restaurantService.payOrder(
        req.auth!,
        String(req.params.id),
        req.body || {},
        offlineMeta,
      );
      if (result.deduplicated) {
        const isDeduplicatedFullyPaid =
          'fullyPaid' in result
            ? result.fullyPaid
            : Boolean(
                result.payments?.some((p: { fullyPaid?: boolean }) => p.fullyPaid) ??
                  (result.payment as { fullyPaid?: boolean } | undefined)?.fullyPaid,
              );
        res.status(200).json({
          payment: result.payment,
          payments: result.payments,
          fullyPaid: isDeduplicatedFullyPaid,
          deduplicated: true,
        });
        return;
      }
      const isFullyPaid = Boolean(
        result.payments?.some((p: { fullyPaid?: boolean }) => p.fullyPaid) ??
          (result.payment as { fullyPaid?: boolean } | undefined)?.fullyPaid,
      );
      res.status(201).json({
        payment: result.payment,
        payments: result.payments,
        fullyPaid: isFullyPaid,
        pointsEarned: result.pointsEarned ?? 0,
      });
    } catch (err) {
      handleControllerError(res, err, 'Erreur lors de l’encaissement.');
    }
  },

  async refundPayment(req: Request, res: Response) {
    try {
      const result = await restaurantService.refundPayment(
        req.auth!,
        String(req.params.id),
        req.body || {},
      );
      res.json({ ok: true, ...result });
    } catch (err) {
      handleControllerError(res, err, 'Erreur remboursement.');
    }
  },

};
