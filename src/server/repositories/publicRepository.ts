import type { Knex } from 'knex';
import { BaseRepository, createScopedRepositoryProxy } from './BaseRepository.ts';
import { CatalogPublicRepository } from './public/catalogPublicRepository.ts';
import { EngagementPublicRepository } from './public/engagementPublicRepository.ts';
import { OrderingPublicRepository } from './public/orderingPublicRepository.ts';
import { PaymentsWebhooksPublicRepository } from './public/paymentsWebhooksPublicRepository.ts';

export class PublicRepository extends BaseRepository {
  readonly catalog = new CatalogPublicRepository();
  readonly engagement = new EngagementPublicRepository();
  readonly ordering = new OrderingPublicRepository(this.engagement);
  readonly payments = new PaymentsWebhooksPublicRepository(this.ordering);

  constructor() {
    super({ tableName: 'qr_codes', tenantColumn: 'restaurant_id' });
  }

  // ── Catalog, Storefronts & Marketing Leads ────────────────────────────────
  async findActivePlans(trx?: Knex | Knex.Transaction) {
    return this.catalog.findActivePlans(trx);
  }
  async findAllPlatformSettings(trx?: Knex | Knex.Transaction) {
    return this.catalog.findAllPlatformSettings(trx);
  }
  async createLead(params: Parameters<CatalogPublicRepository['createLead']>[0], trx?: Knex | Knex.Transaction) {
    return this.catalog.createLead(params, trx);
  }
  async findQrContextByToken(token: string, trx?: Knex | Knex.Transaction) {
    return this.catalog.findQrContextByToken(token, trx);
  }
  async findStorefrontBySlug(slug: string, trx?: Knex | Knex.Transaction) {
    return this.catalog.findStorefrontBySlug(slug, trx);
  }
  async findActiveRestaurantBySlug(slug: string, trx?: Knex | Knex.Transaction) {
    return this.catalog.findActiveRestaurantBySlug(slug, trx);
  }
  async findActiveCategories(restaurantId: string, trx?: Knex | Knex.Transaction) {
    return this.catalog.findActiveCategories(restaurantId, trx);
  }
  async findAvailableMenuItems(restaurantId: string, trx?: Knex | Knex.Transaction) {
    return this.catalog.findAvailableMenuItems(restaurantId, trx);
  }
  async findPublicReservationRestaurants(trx?: Knex | Knex.Transaction) {
    return this.catalog.findPublicReservationRestaurants(trx);
  }
  async findPublicStorefronts(trx?: Knex | Knex.Transaction) {
    return this.catalog.findPublicStorefronts(trx);
  }
  async findPublicRestaurantForReservation(idOrSlug: string, trx?: Knex | Knex.Transaction) {
    return this.catalog.findPublicRestaurantForReservation(idOrSlug, trx);
  }

  // ── QR Sessions, Public Ordering, Tracking & Table Calls ──────────────────
  async createQrTableSession(params: Parameters<OrderingPublicRepository['createQrTableSession']>[0], trx?: Knex | Knex.Transaction) {
    return this.ordering.createQrTableSession(params, trx);
  }
  async findQrTableSession(sessionId: string, trx?: Knex | Knex.Transaction) {
    return this.ordering.findQrTableSession(sessionId, trx);
  }
  async findQrTableSessionForUpdate(sessionId: string, trx: Knex.Transaction) {
    return this.ordering.findQrTableSessionForUpdate(sessionId, trx);
  }
  async findQrOrderForSession(orderId: string, restaurantId: string, trx: Knex.Transaction) {
    return this.ordering.findQrOrderForSession(orderId, restaurantId, trx);
  }
  async updateQrTableSessionOrder(sessionId: string, restaurantId: string, tableId: string, orderId: string, trx?: Knex | Knex.Transaction) {
    return this.ordering.updateQrTableSessionOrder(sessionId, restaurantId, tableId, orderId, trx);
  }
  async findOpenQrOrderForTable(restaurantId: string, tableId: string, trx?: Knex | Knex.Transaction) {
    return this.ordering.findOpenQrOrderForTable(restaurantId, tableId, trx);
  }
  async findSessionOwningQrOrder(orderId: string, restaurantId: string, trx?: Knex | Knex.Transaction) {
    return this.ordering.findSessionOwningQrOrder(orderId, restaurantId, trx);
  }
  async appendQrOrderLinesAndUpdateInvoice(params: Parameters<OrderingPublicRepository['appendQrOrderLinesAndUpdateInvoice']>[0], trx?: Knex | Knex.Transaction) {
    return this.ordering.appendQrOrderLinesAndUpdateInvoice(params, trx);
  }
  async findQrOrderAdditionByIdempotencyKey(restaurantId: string, idempotencyKey: string, trx?: Knex | Knex.Transaction) {
    return this.ordering.findQrOrderAdditionByIdempotencyKey(restaurantId, idempotencyKey, trx);
  }
  async insertQrOrderAddition(params: Parameters<OrderingPublicRepository['insertQrOrderAddition']>[0], trx: Knex.Transaction) {
    return this.ordering.insertQrOrderAddition(params, trx);
  }
  async findOrderByIdempotencyKey(restaurantId: string, idempotencyKey: string, trx?: Knex | Knex.Transaction) {
    return this.ordering.findOrderByIdempotencyKey(restaurantId, idempotencyKey, trx);
  }
  async countOrdersForRestaurant(restaurantId: string, trx?: Knex | Knex.Transaction) {
    return this.ordering.countOrdersForRestaurant(restaurantId, trx);
  }
  async findMenuItemWithStation(menuItemId: string, restaurantId: string, trx?: Knex | Knex.Transaction) {
    return this.ordering.findMenuItemWithStation(menuItemId, restaurantId, trx);
  }
  async insertPublicOrderTransaction(params: Parameters<OrderingPublicRepository['insertPublicOrderTransaction']>[0], trx?: Knex | Knex.Transaction) {
    return this.ordering.insertPublicOrderTransaction(params, trx);
  }
  async findTrackedQrOrder(token: string, orderId: string, trx?: Knex | Knex.Transaction) {
    return this.ordering.findTrackedQrOrder(token, orderId, trx);
  }
  async findTrackedStorefrontOrder(slug: string, orderId: string, trx?: Knex | Knex.Transaction) {
    return this.ordering.findTrackedStorefrontOrder(slug, orderId, trx);
  }
  async updateOrderCustomerPhone(orderId: string, restaurantId: string, phone: string, trx?: Knex | Knex.Transaction) {
    return this.ordering.updateOrderCustomerPhone(orderId, restaurantId, phone, trx);
  }
  async findQrCodeForUpdate(token: string, restaurantId: string, trx: Knex.Transaction) {
    return this.ordering.findQrCodeForUpdate(token, restaurantId, trx);
  }
  async findOrderForUpdate(orderId: string, restaurantId: string, trx?: Knex | Knex.Transaction) {
    return this.ordering.findOrderForUpdate(orderId, restaurantId, trx);
  }
  async createTableCall(params: Parameters<OrderingPublicRepository['createTableCall']>[0], trx?: Knex | Knex.Transaction) {
    return this.ordering.createTableCall(params, trx);
  }

  // ── Payments & Webhooks ───────────────────────────────────────────────────
  async findOrderForQrPayment(token: string, orderId: string, trx?: Knex | Knex.Transaction) {
    return this.payments.findOrderForQrPayment(token, orderId, trx);
  }
  async findOrderForStorefrontPayment(slug: string, orderId: string, trx?: Knex | Knex.Transaction) {
    return this.payments.findOrderForStorefrontPayment(slug, orderId, trx);
  }
  async findRestaurantPaymentConfigById(restaurantId: string, trx?: Knex | Knex.Transaction) {
    return this.payments.findRestaurantPaymentConfigById(restaurantId, trx);
  }
  async findQrPaymentByIdempotencyKey(restaurantId: string, idempotencyKey: string, trx?: Knex | Knex.Transaction) {
    return this.payments.findQrPaymentByIdempotencyKey(restaurantId, idempotencyKey, trx);
  }
  async findPendingPaymentForOrder(restaurantId: string, orderId: string, trx?: Knex | Knex.Transaction) {
    return this.payments.findPendingPaymentForOrder(restaurantId, orderId, trx);
  }
  async insertPublicOrderPayment(params: Parameters<PaymentsWebhooksPublicRepository['insertPublicOrderPayment']>[0], trx?: Knex | Knex.Transaction) {
    return this.payments.insertPublicOrderPayment(params, trx);
  }
  async findPaymentByIdOrToken(params: Parameters<PaymentsWebhooksPublicRepository['findPaymentByIdOrToken']>[0], trx?: Knex | Knex.Transaction) {
    return this.payments.findPaymentByIdOrToken(params, trx);
  }
  async confirmPendingOrderPayment(params: Parameters<PaymentsWebhooksPublicRepository['confirmPendingOrderPayment']>[0], trx?: Knex | Knex.Transaction) {
    return this.payments.confirmPendingOrderPayment(params, trx);
  }
  async markPendingPaymentTerminalStatus(paymentId: string, restaurantId: string, status: 'CANCELLED' | 'FAILED', trx?: Knex | Knex.Transaction) {
    return this.payments.markPendingPaymentTerminalStatus(paymentId, restaurantId, status, trx);
  }
  async findWebhookEventByKey(eventKey: string, trx?: Knex | Knex.Transaction) {
    return this.payments.findWebhookEventByKey(eventKey, trx);
  }
  async recordWebhookEvent(params: Parameters<PaymentsWebhooksPublicRepository['recordWebhookEvent']>[0], trx?: Knex | Knex.Transaction) {
    return this.payments.recordWebhookEvent(params, trx);
  }

  // ── Reviews & Online Reservations ─────────────────────────────────────────
  async findReviewByOrderId(orderId: string, trx?: Knex | Knex.Transaction) {
    return this.engagement.findReviewByOrderId(orderId, trx);
  }
  async findPublicRatingStats(restaurantId: string, trx?: Knex | Knex.Transaction) {
    return this.engagement.findPublicRatingStats(restaurantId, trx);
  }
  async findPublicRecentReviews(restaurantId: string, limit = 25, trx?: Knex | Knex.Transaction) {
    return this.engagement.findPublicRecentReviews(restaurantId, limit, trx);
  }
  async findServiceWaiterNames(restaurantId: string, trx?: Knex | Knex.Transaction) {
    return this.engagement.findServiceWaiterNames(restaurantId, trx);
  }
  async insertCustomerReview(params: Parameters<EngagementPublicRepository['insertCustomerReview']>[0], trx?: Knex | Knex.Transaction) {
    return this.engagement.insertCustomerReview(params, trx);
  }
  async findReservationByIdempotencyKey(restaurantId: string, idempotencyKey: string, trx?: Knex | Knex.Transaction) {
    return this.engagement.findReservationByIdempotencyKey(restaurantId, idempotencyKey, trx);
  }
  async findReservationByIdOrToken(params: Parameters<EngagementPublicRepository['findReservationByIdOrToken']>[0], trx?: Knex | Knex.Transaction) {
    return this.engagement.findReservationByIdOrToken(params, trx);
  }
  async insertPublicReservation(params: Parameters<EngagementPublicRepository['insertPublicReservation']>[0], trx?: Knex | Knex.Transaction) {
    return this.engagement.insertPublicReservation(params, trx);
  }
  async insertPendingDepositReservation(params: Parameters<EngagementPublicRepository['insertPendingDepositReservation']>[0], trx?: Knex | Knex.Transaction) {
    return this.engagement.insertPendingDepositReservation(params, trx);
  }
  async confirmPendingReservationDeposit(params: Parameters<EngagementPublicRepository['confirmPendingReservationDeposit']>[0], trx?: Knex | Knex.Transaction) {
    return this.engagement.confirmPendingReservationDeposit(params, trx);
  }
  async markPendingReservationDepositTerminalStatus(reservationId: string, restaurantId: string, terminalStatus: 'CANCELLED' | 'FAILED', trx?: Knex | Knex.Transaction) {
    return this.engagement.markPendingReservationDepositTerminalStatus(reservationId, restaurantId, terminalStatus, trx);
  }
}

export const publicRepository = createScopedRepositoryProxy(new PublicRepository());
