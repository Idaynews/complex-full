import type { Request, Response } from 'express';
import { setAuthCookie } from '../../auth.ts';
import { hasPermission } from '../../rbac.ts';
import { resolveSafeBaseUrl } from '../authController.ts';
import { authService } from '../../services/authService.ts';
import { restaurantService } from '../../services/restaurantService.ts';
import { handleControllerError } from '../../services/errors.ts';

export const staffCustomersReservationsController = {
  async getStaff(req: Request, res: Response) {
    try {
      const data = await restaurantService.getStaff(req.auth!.restaurantId!);
      res.json(data);
    } catch (err) {
      handleControllerError(res, err, 'Erreur chargement équipe.');
    }
  },

  async getPinDirectory(req: Request, res: Response) {
    try {
      const directory = await restaurantService.getPinDirectory(
        req.auth!.restaurantId!,
      );
      res.json({ directory });
    } catch (err) {
      handleControllerError(res, err, 'Erreur annuaire PIN.');
    }
  },

  async getPosPinOperators(req: Request, res: Response) {
    try {
      const operators = await restaurantService.getPosPinOperators(
        req.auth!.restaurantId!,
      );
      res.json({ operators });
    } catch (err) {
      handleControllerError(res, err, 'Erreur chargement opérateurs POS.');
    }
  },

  async posPinSwitch(req: Request, res: Response) {
    try {
      const userAgent = String(req.headers['user-agent'] || '');
      const result = await authService.pinLogin(
        req.body || {},
        userAgent,
        req.auth!.restaurantId!,
        { allowedRoles: ['WAITER', 'CASHIER'] },
      );
      setAuthCookie(req, res, result.token);
      res.json(result);
    } catch (err) {
      handleControllerError(res, err, 'Erreur bascule rapide POS par code PIN.');
    }
  },

  async createStaff(req: Request, res: Response) {
    try {
      const result = await restaurantService.createStaff(
        req.auth!,
        req.body || {},
        resolveSafeBaseUrl(req),
      );
      res.status(201).json(result);
    } catch (err) {
      handleControllerError(res, err, 'Erreur création employé.');
    }
  },

  async resendStaffInvite(req: Request, res: Response) {
    try {
      const result = await restaurantService.resendStaffInvite(
        req.auth!,
        String(req.params.memberId),
        resolveSafeBaseUrl(req),
      );
      res.json(result);
    } catch (err) {
      handleControllerError(res, err, 'Erreur renvoi invitation employé.');
    }
  },

  async updateStaff(req: Request, res: Response) {
    try {
      await restaurantService.updateStaff(
        req.auth!,
        String(req.params.memberId),
        req.body || {},
      );
      res.json({ ok: true });
    } catch (err) {
      handleControllerError(res, err, 'Erreur mise à jour employé.');
    }
  },

  async deleteStaff(req: Request, res: Response) {
    try {
      await restaurantService.deleteStaff(req.auth!, String(req.params.memberId));
      res.json({ ok: true });
    } catch (err) {
      handleControllerError(res, err, 'Erreur suppression employé.');
    }
  },

  async getCustomers(req: Request, res: Response) {
    try {
      const customers = await restaurantService.getCustomers(req.auth!.restaurantId!);
      res.json({ customers });
    } catch (err) {
      handleControllerError(res, err, 'Erreur chargement clients.');
    }
  },

  async createCustomer(req: Request, res: Response) {
    try {
      const id = await restaurantService.createCustomer(
        req.auth!.restaurantId!,
        req.body || {},
      );
      res.status(201).json({ id });
    } catch (err) {
      handleControllerError(res, err, 'Erreur création client.');
    }
  },

  async updateCustomer(req: Request, res: Response) {
    try {
      await restaurantService.updateCustomer(
        req.auth!.restaurantId!,
        String(req.params.id),
        req.body || {},
      );
      res.json({ ok: true });
    } catch (err) {
      handleControllerError(res, err, 'Erreur mise à jour client.');
    }
  },

  async deleteCustomer(req: Request, res: Response) {
    try {
      await restaurantService.deleteCustomer(req.auth!, String(req.params.id));
      res.json({ ok: true });
    } catch (err) {
      handleControllerError(res, err, 'Erreur suppression client.');
    }
  },

  async getReservations(req: Request, res: Response) {
    try {
      const reservations = await restaurantService.getReservations(
        req.auth!.restaurantId!,
        {
          date: req.query.date,
          status: req.query.status,
        },
      );
      res.json({ reservations });
    } catch (err) {
      handleControllerError(res, err, 'Erreur chargement réservations.');
    }
  },

  async createReservation(req: Request, res: Response) {
    try {
      const result = await restaurantService.createReservation(
        req.auth!.restaurantId!,
        req.body || {},
      );
      res.status(201).json(result);
    } catch (err) {
      handleControllerError(res, err, 'Erreur création réservation.');
    }
  },

  async updateReservationStatus(req: Request, res: Response) {
    try {
      await restaurantService.updateReservationStatus(
        req.auth!.restaurantId!,
        String(req.params.id),
        req.body?.status,
      );
      res.json({ ok: true });
    } catch (err) {
      handleControllerError(res, err, 'Erreur mise à jour réservation.');
    }
  },

  async updateReservation(req: Request, res: Response) {
    try {
      await restaurantService.updateReservation(
        req.auth!.restaurantId!,
        String(req.params.id),
        req.body || {},
      );
      res.json({ ok: true });
    } catch (err) {
      handleControllerError(res, err, 'Erreur modification réservation.');
    }
  },

  async sendReservationWhatsapp(req: Request, res: Response) {
    try {
      const result = await restaurantService.sendReservationWhatsapp(
        req.auth!,
        String(req.params.id),
        req.body || {},
      );
      res.json(result);
    } catch (err) {
      handleControllerError(res, err, 'Erreur envoi WhatsApp réservation.');
    }
  },

  async sendOrderWhatsappReceipt(req: Request, res: Response) {
    try {
      const result = await restaurantService.sendOrderWhatsappReceipt(
        req.auth!,
        String(req.params.id),
        req.body || {},
      );
      res.json(result);
    } catch (err) {
      handleControllerError(res, err, 'Erreur envoi reçu WhatsApp.');
    }
  },

  async getWhatsappLogs(req: Request, res: Response) {
    try {
      const logs = await restaurantService.getWhatsappLogs(req.auth!.restaurantId!);
      res.json({ logs });
    } catch (err) {
      handleControllerError(res, err, 'Erreur chargement journaux WhatsApp.');
    }
  },

};
