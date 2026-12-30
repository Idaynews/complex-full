import { Router } from 'express';
import { bindPublicRlsScope } from '../auth.ts';
import { publicRateLimit } from '../rateLimit.ts';
import { publicController } from '../controllers/publicController.ts';
import { validateBody, validateQuery } from '../validation/validate.ts';
import {
  callWaiterSchema,
  confirmPublicReservationDepositSchema,
  contactLeadSchema,
  deliveryQuoteSchema,
  demoRequestSchema,
  paymentWebhookSchema,
  publicOrderPaymentSchema,
  publicReservationCheckoutSchema,
  publicReservationSchema,
  publicReviewSchema,
  publicServiceRatingSchema,
  reverseGeocodeQuerySchema,
  submitPublicOrderSchema,
} from '../validation/publicSchemas.ts';
import {
  createHotelRoomMenuOrderSchema,
  createHotelServiceRequestSchema,
  hotelPriceQuoteQuerySchema,
  publicHotelBookingSchema,
} from '../validation/hotelSchemas.ts';
import {
  buildIcsByExportToken,
  calculatePriceQuote,
  createPublicHotelBooking,
  createServiceRequest,
  getPublicHotelContext,
  listPublicHotelProperties,
} from '../services/restaurant/hotelSuiteService.ts';
import {
  generateHotelRoomQrSvg,
  getPublicHotelRoomContext,
  submitPublicHotelRoomOrder,
} from '../services/public/hotelRoomQrService.ts';
import { resolveSafeBaseUrl } from '../controllers/authController.ts';
import { handleControllerError } from '../services/errors.ts';

export const publicRouter = Router();

publicRouter.use(bindPublicRlsScope);

publicRouter.get('/plans', publicController.getPlans);
publicRouter.get('/settings', publicController.getSettings);
publicRouter.post(
  '/contact',
  publicRateLimit({ scope: 'public-contact', maxAttempts: 8, windowMs: 15 * 60_000, message: 'Trop de messages envoyés. Réessayez plus tard.' }),
  validateBody(contactLeadSchema),
  publicController.submitContact,
);
publicRouter.post(
  '/demo-requests',
  publicRateLimit({ scope: 'public-demo-request', maxAttempts: 6, windowMs: 15 * 60_000, message: 'Trop de demandes de démo envoyées. Réessayez plus tard.' }),
  validateBody(demoRequestSchema),
  publicController.submitDemoRequest,
);
publicRouter.get(
  '/reservations/restaurants',
  publicController.getReservationRestaurants,
);
publicRouter.post(
  '/reservations',
  publicRateLimit({ scope: 'public-reservation', maxAttempts: 12, windowMs: 15 * 60_000, message: 'Trop de demandes de réservation. Réessayez plus tard.' }),
  validateBody(publicReservationSchema),
  publicController.submitPublicReservation,
);
publicRouter.post(
  '/reservations/checkout',
  publicRateLimit({
    scope: 'reservation-checkout',
    maxAttempts: 12,
    windowMs: 10 * 60_000,
    message: 'Trop de tentatives de paiement. Réessayez plus tard.',
  }),
  validateBody(publicReservationCheckoutSchema),
  publicController.initiatePublicReservationCheckout,
);
publicRouter.post(
  '/reservations/:id/confirm-deposit',
  publicRateLimit({
    scope: 'reservation-confirm',
    maxAttempts: 20,
    windowMs: 10 * 60_000,
    message: 'Trop de tentatives de confirmation. Réessayez plus tard.',
  }),
  validateBody(confirmPublicReservationDepositSchema),
  publicController.confirmPublicReservationDeposit,
);
publicRouter.get(
  '/reservations/:id/status',
  publicController.getPublicReservationStatus,
);

// QR Table endpoints
publicRouter.get('/qr-image/:token', publicController.getQrImage);
publicRouter.get('/qr/:token', publicController.getQrMenuContext);
publicRouter.get(
  '/qr/:token/loyalty',
  publicRateLimit({ scope: 'loyalty-lookup', maxAttempts: 20, windowMs: 10 * 60_000, message: 'Trop de vérifications fidélité. Réessayez plus tard.' }),
  publicController.lookupQrLoyalty,
);
publicRouter.post(
  '/qr/:token/call',
  publicRateLimit({ scope: 'qr-waiter-call', maxAttempts: 10, windowMs: 5 * 60_000, message: 'Trop d’appels serveur. Patientez quelques instants.' }),
  validateBody(callWaiterSchema),
  publicController.callWaiterOrBill,
);
publicRouter.post(
  '/qr/:token/orders',
  publicRateLimit({ scope: 'qr-order', maxAttempts: 15, windowMs: 10 * 60_000, message: 'Trop de commandes envoyées. Réessayez dans quelques minutes.' }),
  validateBody(submitPublicOrderSchema),
  publicController.submitQrOrder,
);
publicRouter.get('/qr/:token/orders/:orderId', publicController.trackQrOrder);
publicRouter.post(
  '/qr/:token/orders/:orderId/pay',
  publicRateLimit({ scope: 'qr-payment', maxAttempts: 8, windowMs: 10 * 60_000, message: 'Trop de tentatives de paiement. Réessayez plus tard.' }),
  validateBody(publicOrderPaymentSchema),
  publicController.payQrOrder,
);
publicRouter.post(
  '/qr/:token/orders/:orderId/review',
  publicRateLimit({ scope: 'qr-review', maxAttempts: 5, windowMs: 60 * 60_000, message: 'Trop d’avis envoyés. Réessayez plus tard.' }),
  validateBody(publicReviewSchema),
  publicController.submitQrReview,
);
publicRouter.post(
  '/qr/:token/service-rating',
  publicRateLimit({ scope: 'qr-service-rating', maxAttempts: 10, windowMs: 60 * 60_000, message: 'Trop de notes de service envoyées. Réessayez plus tard.' }),
  validateBody(publicServiceRatingSchema),
  publicController.submitQrServiceRating,
);

// Storefront (Click & Collect & Delivery) endpoints
publicRouter.get('/storefronts', publicController.getStorefronts);
publicRouter.get(
  '/maps/reverse-geocode',
  publicRateLimit({ scope: 'maps-reverse-geocode', maxAttempts: 30, windowMs: 60_000, message: 'Trop de requêtes de géolocalisation. Patientez un instant.' }),
  validateQuery(reverseGeocodeQuerySchema),
  publicController.reverseGeocode,
);
publicRouter.get('/store/:slug', publicController.getStorefrontContext);
publicRouter.get(
  '/store/:slug/loyalty',
  publicRateLimit({ scope: 'loyalty-lookup', maxAttempts: 20, windowMs: 10 * 60_000, message: 'Trop de vérifications fidélité. Réessayez plus tard.' }),
  publicController.lookupStorefrontLoyalty,
);
publicRouter.post(
  '/store/:slug/delivery-quote',
  validateBody(deliveryQuoteSchema),
  publicController.quoteStorefrontDelivery,
);
publicRouter.post(
  '/store/:slug/orders',
  publicRateLimit({ scope: 'store-order', maxAttempts: 12, windowMs: 10 * 60_000, message: 'Trop de commandes envoyées. Réessayez dans quelques minutes.' }),
  validateBody(submitPublicOrderSchema),
  publicController.submitStorefrontOrder,
);
publicRouter.get('/store/:slug/orders/:orderId', publicController.trackStorefrontOrder);
publicRouter.post(
  '/store/:slug/orders/:orderId/pay',
  publicRateLimit({ scope: 'store-payment', maxAttempts: 8, windowMs: 10 * 60_000, message: 'Trop de tentatives de paiement. Réessayez plus tard.' }),
  validateBody(publicOrderPaymentSchema),
  publicController.payStorefrontOrder,
);
publicRouter.post(
  '/store/:slug/orders/:orderId/review',
  publicRateLimit({ scope: 'store-review', maxAttempts: 5, windowMs: 60 * 60_000, message: 'Trop d’avis envoyés. Réessayez plus tard.' }),
  validateBody(publicReviewSchema),
  publicController.submitStorefrontReview,
);
publicRouter.post(
  '/store/:slug/service-rating',
  publicRateLimit({ scope: 'store-service-rating', maxAttempts: 10, windowMs: 60 * 60_000, message: 'Trop de notes de service envoyées. Réessayez plus tard.' }),
  validateBody(publicServiceRatingSchema),
  publicController.submitStorefrontServiceRating,
);

// Public standalone customer reviews & service rating endpoints
publicRouter.get('/reviews/:slug', publicController.getPublicReviewsContext);
publicRouter.post(
  '/reviews/:slug',
  publicRateLimit({ scope: 'public-service-rating', maxAttempts: 10, windowMs: 60 * 60_000, message: 'Trop de notes de service envoyées. Réessayez plus tard.' }),
  validateBody(publicServiceRatingSchema),
  publicController.submitPublicServiceRating,
);

publicRouter.post(
  '/webhooks/payments',
  publicRateLimit({ scope: 'payment-webhook', maxAttempts: 300, windowMs: 60_000, message: 'Trop de notifications de paiement reçues.' }),
  validateBody(paymentWebhookSchema),
  publicController.handlePaymentWebhook,
);

// Public Hotel Booking Portal & Room QR Concierge
publicRouter.get(
  '/hotel/ical/:token',
  publicRateLimit({ scope: 'hotel-ical-export', maxAttempts: 60, windowMs: 60_000, message: 'Trop de requêtes de calendrier iCal.' }),
  async (req, res) => {
    try {
      const rawToken = String(req.params.token).replace(/\.ics$/i, '');
      const ics = await buildIcsByExportToken(rawToken);
      if (!ics) {
        res.status(404).send('Flux iCal introuvable.');
        return;
      }
      res.setHeader('Content-Type', 'text/calendar; charset=utf-8');
      res.send(ics);
    } catch (err) {
      handleControllerError(res, err, 'Impossible de générer le calendrier iCal.');
    }
  },
);

publicRouter.get(
  '/hotel/properties',
  publicRateLimit({ scope: 'hotel-properties', maxAttempts: 120, windowMs: 60_000, message: 'Trop de requêtes.' }),
  async (_req, res) => {
    try {
      const properties = await listPublicHotelProperties();
      res.json({ properties });
    } catch (err) {
      handleControllerError(res, err, 'Impossible de charger les établissements hôteliers.');
    }
  },
);

publicRouter.get(
  '/hotel/:slug',
  publicRateLimit({ scope: 'hotel-public-page', maxAttempts: 120, windowMs: 60_000, message: 'Trop de requêtes.' }),
  async (req, res) => {
    try {
      const checkInDate =
        typeof req.query.checkInDate === 'string' && /^\d{4}-\d{2}-\d{2}$/.test(req.query.checkInDate)
          ? req.query.checkInDate
          : undefined;
      const checkOutDate =
        typeof req.query.checkOutDate === 'string' && /^\d{4}-\d{2}-\d{2}$/.test(req.query.checkOutDate)
          ? req.query.checkOutDate
          : undefined;
      const ctx = await getPublicHotelContext(String(req.params.slug), {
        checkInDate,
        checkOutDate,
      });
      if (!ctx) {
        res.status(404).json({ error: 'Hôtel introuvable.' });
        return;
      }
      res.json({ hotel: ctx });
    } catch (err) {
      handleControllerError(res, err, 'Impossible de charger la page hôtel.');
    }
  },
);

publicRouter.get(
  '/hotel/:slug/quote',
  publicRateLimit({ scope: 'hotel-public-quote', maxAttempts: 60, windowMs: 60_000, message: 'Trop de demandes de devis. Réessayez dans un instant.' }),
  validateQuery(hotelPriceQuoteQuerySchema),
  async (req, res) => {
    try {
      const ctx = await getPublicHotelContext(String(req.params.slug));
      if (!ctx) {
        res.status(404).json({ error: 'Hôtel introuvable.' });
        return;
      }
      const q = res.locals.validatedQuery as {
        roomTypeId: string;
        checkInDate: string;
        checkOutDate: string;
        promoCode?: string;
      };
      const quote = await calculatePriceQuote(ctx.restaurantId, {
        roomTypeId: q.roomTypeId,
        checkInDate: q.checkInDate,
        checkOutDate: q.checkOutDate,
        promoCode: q.promoCode,
      });
      res.json({ quote });
    } catch (err) {
      handleControllerError(res, err, 'Impossible de calculer le tarif.');
    }
  },
);

publicRouter.post(
  '/hotel/:slug/book',
  publicRateLimit({ scope: 'hotel-booking', maxAttempts: 10, windowMs: 15 * 60_000, message: 'Trop de demandes de réservation. Réessayez plus tard.' }),
  validateBody(publicHotelBookingSchema),
  async (req, res) => {
    try {
      const booking = await createPublicHotelBooking(String(req.params.slug), req.body);
      res.status(201).json({ booking });
    } catch (err) {
      handleControllerError(res, err, 'Impossible d’enregistrer la réservation.');
    }
  },
);

publicRouter.get(
  '/hotel/:slug/room/:roomNumber/qr-image',
  publicRateLimit({ scope: 'hotel-room-qr', maxAttempts: 60, windowMs: 60_000, message: 'Trop de requêtes de QR code.' }),
  async (req, res) => {
    try {
      const baseUrl = resolveSafeBaseUrl(req);
      const svg = await generateHotelRoomQrSvg(
        String(req.params.slug),
        String(req.params.roomNumber),
        baseUrl,
      );
      res.setHeader('Content-Type', 'image/svg+xml');
      res.setHeader('Cache-Control', 'no-store');
      res.send(svg);
    } catch (err) {
      handleControllerError(res, err, 'Impossible de générer le QR code de la chambre.');
    }
  },
);

publicRouter.get(
  '/hotel/:slug/room/:roomNumber',
  publicRateLimit({ scope: 'hotel-room-context', maxAttempts: 90, windowMs: 60_000, message: 'Trop de requêtes. Patientez un instant.' }),
  async (req, res) => {
    try {
      const context = await getPublicHotelRoomContext(
        String(req.params.slug),
        String(req.params.roomNumber),
      );
      res.setHeader('Cache-Control', 'no-store');
      res.json(context);
    } catch (err) {
      handleControllerError(res, err, 'Impossible de charger l’espace chambre.');
    }
  },
);

publicRouter.post(
  '/hotel/:slug/room/:roomNumber/menu-order',
  publicRateLimit({
    scope: 'hotel-room-order',
    maxAttempts: 15,
    windowMs: 10 * 60_000,
    message: 'Trop de commandes envoyées. Réessayez dans quelques minutes.',
  }),
  validateBody(createHotelRoomMenuOrderSchema),
  async (req, res) => {
    try {
      const order = await submitPublicHotelRoomOrder(
        String(req.params.slug),
        String(req.params.roomNumber),
        req.body,
      );
      res.status(201).json({ order });
    } catch (err) {
      handleControllerError(res, err, 'Impossible d’enregistrer la commande Room Service.');
    }
  },
);

publicRouter.post(
  '/hotel/:slug/room-request',
  publicRateLimit({ scope: 'hotel-room-req', maxAttempts: 20, windowMs: 15 * 60_000, message: 'Trop de demandes envoyées. Réessayez plus tard.' }),
  validateBody(createHotelServiceRequestSchema),
  async (req, res) => {
    try {
      const ctx = await getPublicHotelContext(String(req.params.slug));
      if (!ctx) {
        res.status(404).json({ error: 'Hôtel introuvable.' });
        return;
      }
      const request = await createServiceRequest(ctx.restaurantId, req.body);
      res.status(201).json({ request });
    } catch (err) {
      handleControllerError(res, err, 'Impossible d’envoyer votre demande.');
    }
  },
);

