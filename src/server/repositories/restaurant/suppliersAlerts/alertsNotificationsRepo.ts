import type { Knex } from 'knex';
import { generateId } from '../../../db.ts';
import { getDbClientType } from '../../../knex.ts';
import { decryptSecret, encryptSecret } from '../../../secrets.ts';
import {
  convertStockUnit,
  roundStockQty,
  type StockOutPolicy,
} from '../../../../shared/stockUnits.ts';
import {
  DEFAULT_RAW_BULK_CATEGORIES,
  normalizeRawCategoryName,
} from '../../../../shared/stockCategories.ts';
import type {
  NotificationOrderDetails,
  NotificationOrderDetailsItem,
} from '../../../../types/index.ts';
import { BaseRepository } from '../../BaseRepository.ts';
import { PurchaseOrdersAlertsBaseRepository } from './purchaseOrdersRepo.ts';

export class AlertsNotificationsBaseRepository extends PurchaseOrdersAlertsBaseRepository {
  async findStockAlertSettings(rid: string, trx?: Knex | Knex.Transaction) {
    const row = (await this.kx(trx)('stock_alert_settings')
      .select(
        'restaurant_id as restaurantId',
        'in_app_enabled as inAppEnabled',
        'email_enabled as emailEnabled',
        'recipient_emails as recipientEmails',
        'smtp_host as smtpHost',
        'smtp_port as smtpPort',
        'smtp_secure as smtpSecure',
        'smtp_user as smtpUser',
        'smtp_pass as smtpPass',
        'smtp_from as smtpFrom',
        'updated_at as updatedAt',
      )
      .where('restaurant_id', rid)
      .first()) as
      | {
          restaurantId: string;
          inAppEnabled: number;
          emailEnabled: number;
          recipientEmails: string;
          smtpHost: string;
          smtpPort: number;
          smtpSecure: number;
          smtpUser: string;
          smtpPass: string;
          smtpFrom: string;
          updatedAt: string;
        }
      | undefined;

    if (!row) {
      return {
        restaurantId: rid,
        inAppEnabled: true,
        emailEnabled: true,
        recipientEmails: '',
        smtpHost: '',
        smtpPort: 587,
        smtpSecure: false,
        smtpUser: '',
        smtpPass: '',
        smtpFrom: '',
        updatedAt: new Date().toISOString(),
      };
    }

    return {
      restaurantId: row.restaurantId,
      inAppEnabled: Boolean(row.inAppEnabled),
      emailEnabled: Boolean(row.emailEnabled),
      recipientEmails: row.recipientEmails,
      smtpHost: row.smtpHost || '',
      smtpPort: Number(row.smtpPort || 587),
      smtpSecure: Boolean(row.smtpSecure),
      smtpUser: row.smtpUser || '',
      smtpPass: decryptSecret(row.smtpPass || ''),
      smtpFrom: row.smtpFrom || '',
      updatedAt: row.updatedAt,
    };
  }

  async upsertStockAlertSettings(
    params: {
      rid: string;
      inAppEnabled: boolean;
      emailEnabled: boolean;
      recipientEmails: string;
      smtpHost: string;
      smtpPort: number;
      smtpSecure: boolean;
      smtpUser: string;
      smtpPass?: string;
      smtpFrom: string;
    },
    trx?: Knex | Knex.Transaction,
  ) {
    const now = new Date().toISOString();
    const current = await this.findStockAlertSettings(params.rid, trx);
    const rawNextPass =
      params.smtpPass && params.smtpPass.trim().length > 0
        ? params.smtpPass
        : current.smtpPass;
    const nextPass = rawNextPass ? encryptSecret(rawNextPass) : '';

    await this.kx(trx)('stock_alert_settings')
      .insert({
        restaurant_id: params.rid,
        in_app_enabled: params.inAppEnabled ? 1 : 0,
        email_enabled: params.emailEnabled ? 1 : 0,
        recipient_emails: params.recipientEmails,
        smtp_host: params.smtpHost,
        smtp_port: params.smtpPort,
        smtp_secure: params.smtpSecure ? 1 : 0,
        smtp_user: params.smtpUser,
        smtp_pass: nextPass,
        smtp_from: params.smtpFrom,
        updated_at: now,
      })
      .onConflict('restaurant_id')
      .merge({
        in_app_enabled: params.inAppEnabled ? 1 : 0,
        email_enabled: params.emailEnabled ? 1 : 0,
        recipient_emails: params.recipientEmails,
        smtp_host: params.smtpHost,
        smtp_port: params.smtpPort,
        smtp_secure: params.smtpSecure ? 1 : 0,
        smtp_user: params.smtpUser,
        smtp_pass: nextPass,
        smtp_from: params.smtpFrom,
        updated_at: now,
      });

    return this.findStockAlertSettings(params.rid, trx);
  }

  async findManagerEmailsForRestaurant(
    rid: string,
    trx?: Knex | Knex.Transaction,
  ): Promise<string[]> {
    const rows = (await this.kx(trx)('restaurant_members as rm')
      .join('users as u', 'u.id', 'rm.user_id')
      .distinct('u.email')
      .where({
        'rm.restaurant_id': rid,
        'rm.status': 'ACTIVE',
        'u.status': 'ACTIVE',
      })
      .whereNotNull('u.email')
      .where('u.email', '!=', '')
      .whereIn('rm.role', ['OWNER', 'MANAGER'])) as Array<{ email: string }>;
    return rows.map((r) => r.email);
  }

  async createNotification(
    params: {
      rid: string;
      type: string;
      title: string;
      message: string;
      stockId: string | null;
      targetUserId?: string | null;
      orderId?: string | null;
      tableId?: string | null;
      emailDispatched: boolean;
      emailRecipients: string;
      emailStatus: 'SENT' | 'QUEUED_NO_SMTP' | 'SKIPPED' | 'FAILED';
    },
    trx?: Knex | Knex.Transaction,
  ) {
    const id = generateId('ntf');
    const now = new Date().toISOString();
    await this.kx(trx)('notifications').insert({
      id,
      restaurant_id: params.rid,
      type: params.type,
      title: params.title,
      message: params.message,
      stock_id: params.stockId,
      target_user_id: params.targetUserId ?? null,
      order_id: params.orderId ?? null,
      table_id: params.tableId ?? null,
      email_dispatched: params.emailDispatched ? 1 : 0,
      email_recipients: params.emailRecipients,
      email_status: params.emailStatus,
      is_read: 0,
      created_at: now,
    });
    return {
      id,
      restaurantId: params.rid,
      type: params.type,
      title: params.title,
      message: params.message,
      stockId: params.stockId,
      targetUserId: params.targetUserId ?? null,
      orderId: params.orderId ?? null,
      tableId: params.tableId ?? null,
      emailDispatched: params.emailDispatched,
      emailRecipients: params.emailRecipients,
      emailStatus: params.emailStatus,
      isRead: false,
      createdAt: now,
    };
  }

  async updateNotificationEmailStatus(
    notificationId: string,
    emailDispatched: boolean,
    emailStatus: 'SENT' | 'QUEUED_NO_SMTP' | 'SKIPPED' | 'FAILED',
    trx?: Knex | Knex.Transaction,
  ) {
    await this.kx(trx)('notifications')
      .where('id', notificationId)
      .update({
        email_dispatched: emailDispatched ? 1 : 0,
        email_status: emailStatus,
      });
  }

  async findNotificationOrderDetailsMap(
    rid: string,
    orderIds: string[],
    trx?: Knex | Knex.Transaction,
  ): Promise<Map<string, NotificationOrderDetails>> {
    const uniqueIds = Array.from(
      new Set(orderIds.map((id) => id.trim()).filter(Boolean)),
    );
    const result = new Map<string, NotificationOrderDetails>();
    if (uniqueIds.length === 0) return result;

    const conn = this.kx(trx);
    const orderRows = (await conn('orders as o')
      .leftJoin('dining_tables as dt', function () {
        this.on('dt.id', '=', 'o.table_id').andOn(
          'dt.restaurant_id',
          '=',
          'o.restaurant_id',
        );
      })
      .select(
        'o.id',
        'o.order_number',
        'o.order_type',
        'o.status',
        'o.table_id',
        'o.customer_name',
        'o.total_xof',
        'o.notes',
        'dt.label as table_label',
        'dt.zone as table_zone',
        'dt.assigned_waiter_name as waiter_name',
      )
      .where('o.restaurant_id', rid)
      .whereIn('o.id', uniqueIds)) as Array<{
      id: string;
      order_number: string;
      order_type: string;
      status: string;
      table_id: string | null;
      customer_name: string;
      total_xof: number;
      notes: string;
      table_label: string | null;
      table_zone: string | null;
      waiter_name: string | null;
    }>;

    if (orderRows.length === 0) return result;

    const itemRows = (await conn('order_items')
      .select(
        'order_id',
        'name',
        'quantity',
        'unit_price_xof',
        'line_total_xof',
        'options_summary',
        'notes',
        'station',
      )
      .whereIn('order_id', uniqueIds)
      .orderBy('id', 'asc')) as Array<{
      order_id: string;
      name: string;
      quantity: number;
      unit_price_xof: number;
      line_total_xof: number;
      options_summary: string;
      notes: string;
      station: string;
    }>;

    const itemsByOrder = new Map<string, NotificationOrderDetailsItem[]>();
    for (const item of itemRows) {
      const list = itemsByOrder.get(item.order_id) ?? [];
      list.push({
        name: String(item.name),
        quantity: Number(item.quantity),
        unitPriceXof: Number(item.unit_price_xof),
        lineTotalXof: Number(item.line_total_xof),
        optionsSummary: String(item.options_summary || ''),
        notes: String(item.notes || ''),
        station: String(item.station || ''),
      });
      itemsByOrder.set(item.order_id, list);
    }

    for (const row of orderRows) {
      result.set(row.id, {
        orderId: row.id,
        orderNumber: row.order_number,
        orderType: row.order_type,
        status: row.status,
        tableId: row.table_id ?? null,
        tableLabel: row.table_label ?? null,
        tableZone: row.table_zone ?? null,
        waiterName: row.waiter_name || null,
        customerName: row.customer_name || 'Client',
        totalXof: Number(row.total_xof || 0),
        notes: String(row.notes || ''),
        items: itemsByOrder.get(row.id) ?? [],
      });
    }

    return result;
  }

  async findNotificationsForRestaurant(
    rid: string,
    limit = 40,
    viewer?: { userId: string; role: string },
    trx?: Knex | Knex.Transaction,
  ) {
    const conn = this.kx(trx);
    const restrictToTarget =
      viewer && !['OWNER', 'MANAGER', 'SUPER_ADMIN'].includes(viewer.role);

    const qb = conn('notifications')
      .select(
        'id',
        'restaurant_id as restaurantId',
        'type',
        'title',
        'message',
        'stock_id as stockId',
        'target_user_id as targetUserId',
        'order_id as orderId',
        'table_id as tableId',
        'email_dispatched as emailDispatched',
        'email_recipients as emailRecipients',
        'email_status as emailStatus',
        'is_read as isRead',
        'created_at as createdAt',
      )
      .where('restaurant_id', rid);

    if (restrictToTarget) {
      qb.andWhere((sub) => {
        sub.whereNull('target_user_id').orWhere('target_user_id', viewer!.userId);
      });
    }

    const rows = (await qb
      .orderBy('created_at', 'desc')
      .limit(limit)) as Array<Record<string, unknown>>;

    const orderIds = rows
      .map((r) => (r.orderId ? String(r.orderId) : ''))
      .filter(Boolean);
    const detailsMap = await this.findNotificationOrderDetailsMap(rid, orderIds, trx);

    return rows.map((r) => {
      const orderId = r.orderId ? String(r.orderId) : null;
      return {
        id: String(r.id),
        restaurantId: String(r.restaurantId),
        type: String(r.type),
        title: String(r.title),
        message: String(r.message),
        stockId: r.stockId ? String(r.stockId) : null,
        targetUserId: r.targetUserId ? String(r.targetUserId) : null,
        orderId,
        tableId: r.tableId ? String(r.tableId) : null,
        orderDetails: orderId ? (detailsMap.get(orderId) ?? null) : null,
        emailDispatched: Boolean(r.emailDispatched),
        emailRecipients: String(r.emailRecipients || ''),
        emailStatus: String(r.emailStatus || 'SKIPPED') as
          | 'SENT'
          | 'QUEUED_NO_SMTP'
          | 'SKIPPED'
          | 'FAILED',
        isRead: Boolean(r.isRead),
        createdAt: String(r.createdAt),
      };
    });
  }

  async markNotificationsRead(
    rid: string,
    notificationId?: string,
    viewer?: { userId: string; role: string; allowStockAlertDismiss?: boolean },
    trx?: Knex | Knex.Transaction,
  ) {
    const conn = this.kx(trx);
    const restrictToTarget =
      viewer && !['OWNER', 'MANAGER', 'SUPER_ADMIN'].includes(viewer.role);

    const qb = conn('notifications').where('restaurant_id', rid);
    if (notificationId) {
      qb.andWhere('id', notificationId);
    }
    if (viewer?.allowStockAlertDismiss === false) {
      qb.andWhereNot('type', 'STOCK_CRITICAL');
    }
    if (restrictToTarget) {
      qb.andWhere((sub) => {
        sub.whereNull('target_user_id').orWhere('target_user_id', viewer!.userId);
      });
    }
    await qb.update({ is_read: 1 });
  }

  async findRecentStockAlerts(
    rid: string,
    limit = 15,
    trx?: Knex | Knex.Transaction,
  ) {
    const rows = (await this.kx(trx)('notifications')
      .select(
        'id',
        'restaurant_id as restaurantId',
        'type',
        'title',
        'message',
        'stock_id as stockId',
        'email_dispatched as emailDispatched',
        'email_recipients as emailRecipients',
        'email_status as emailStatus',
        'is_read as isRead',
        'created_at as createdAt',
      )
      .where({ restaurant_id: rid, type: 'STOCK_CRITICAL' })
      .orderBy('created_at', 'desc')
      .limit(limit)) as Array<Record<string, unknown>>;

    return rows.map((r) => ({
      id: String(r.id),
      restaurantId: String(r.restaurantId),
      type: String(r.type),
      title: String(r.title),
      message: String(r.message),
      stockId: r.stockId ? String(r.stockId) : null,
      emailDispatched: Boolean(r.emailDispatched),
      emailRecipients: String(r.emailRecipients || ''),
      emailStatus: String(r.emailStatus || 'SKIPPED') as
        | 'SENT'
        | 'QUEUED_NO_SMTP'
        | 'SKIPPED'
        | 'FAILED',
      isRead: Boolean(r.isRead),
      createdAt: String(r.createdAt),
    }));
  }
}
