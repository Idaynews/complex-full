import { generateId, getKnex, withTransaction } from '../../../db.ts';
import { type AuthContext, recordAudit } from '../../../auth.ts';
import { broadcastRestaurantEvent } from '../../../ws.ts';
import { restaurantRepository } from '../../../repositories/restaurantRepository.ts';
import { AppError } from '../../errors.ts';
import {
  isEnvSmtpConfigured,
  sendCriticalStockAlertEmail,
  sendCriticalStockSummaryEmail,
  sendSmtpTestEmail,
} from '../../mailer.ts';
import { isDisallowedInternalHost } from '../../printerRelay.ts';
import { convertStockUnit, roundStockQty } from '../../../../shared/stockUnits.ts';
import { normalizeRawCategoryName } from '../../../../shared/stockCategories.ts';
import { assertTenantId } from '../shared.ts';
import { enqueueFailedEmail } from '../../emailQueueService.ts';
import { autoPostOperationalSourceInTx } from '../accountingService.ts';
import { resolveStockAlertRecipients } from './shared.ts';
import { dispatchCriticalStockAlert } from './categoriesAndAlerts.ts';

export async function getStockAlertConfig(rid: string) {
  assertTenantId(rid);
  const settings = await restaurantRepository.findStockAlertSettings(rid);
  const resolvedRecipients = await resolveStockAlertRecipients(
    rid,
    settings.recipientEmails,
  );
  const recentAlerts = await restaurantRepository.findRecentStockAlerts(rid);
  return {
    settings: {
      restaurantId: settings.restaurantId,
      inAppEnabled: settings.inAppEnabled,
      emailEnabled: settings.emailEnabled,
      recipientEmails: settings.recipientEmails,
      resolvedRecipients,
      smtpHost: settings.smtpHost,
      smtpPort: settings.smtpPort,
      smtpSecure: settings.smtpSecure,
      smtpUser: settings.smtpUser,
      smtpFrom: settings.smtpFrom,
      smtpPassConfigured: Boolean(settings.smtpPass && settings.smtpPass.length > 0),
      envSmtpConfigured: isEnvSmtpConfigured(),
      updatedAt: settings.updatedAt,
    },
    recentAlerts,
  };
}

export async function updateStockAlertConfig(
  auth: AuthContext,
  body: Record<string, unknown>,
) {
  const rid = auth.restaurantId!;
  const {
    inAppEnabled,
    emailEnabled,
    recipientEmails,
    smtpHost,
    smtpPort,
    smtpSecure,
    smtpUser,
    smtpPass,
    smtpFrom,
  } = body || {};
  const current = await restaurantRepository.findStockAlertSettings(rid);

  const nextSmtpHost =
    typeof smtpHost === 'string' ? smtpHost.trim() : current.smtpHost;
  if (nextSmtpHost && isDisallowedInternalHost(nextSmtpHost)) {
    throw new AppError(
      400,
      'Hôte SMTP refusé pour des raisons de sécurité (boucle locale ou métadonnées).',
    );
  }

  const updated = await restaurantRepository.upsertStockAlertSettings({
    rid,
    inAppEnabled:
      typeof inAppEnabled === 'boolean' ? inAppEnabled : current.inAppEnabled,
    emailEnabled:
      typeof emailEnabled === 'boolean' ? emailEnabled : current.emailEnabled,
    recipientEmails:
      typeof recipientEmails === 'string'
        ? recipientEmails.trim()
        : current.recipientEmails,
    smtpHost: nextSmtpHost,
    smtpPort: Number.isFinite(Number(smtpPort))
      ? Math.max(1, Math.min(65535, Number(smtpPort)))
      : current.smtpPort,
    smtpSecure: typeof smtpSecure === 'boolean' ? smtpSecure : current.smtpSecure,
    smtpUser: typeof smtpUser === 'string' ? smtpUser.trim() : current.smtpUser,
    smtpPass: typeof smtpPass === 'string' ? smtpPass : undefined,
    smtpFrom: typeof smtpFrom === 'string' ? smtpFrom.trim() : current.smtpFrom,
  });

  await recordAudit(getKnex(), {
    actorUserId: auth.userId,
    actorEmail: auth.email,
    actorRole: auth.role,
    restaurantId: rid,
    action: 'STOCK_ALERT_CONFIG_UPDATED',
    targetType: 'RESTAURANT',
    targetId: rid,
    details: `inApp=${updated.inAppEnabled} email=${updated.emailEnabled} smtp=${updated.smtpHost || 'ENV'}`,
  });

  return {
    restaurantId: updated.restaurantId,
    inAppEnabled: updated.inAppEnabled,
    emailEnabled: updated.emailEnabled,
    recipientEmails: updated.recipientEmails,
    resolvedRecipients: await resolveStockAlertRecipients(rid, updated.recipientEmails),
    smtpHost: updated.smtpHost,
    smtpPort: updated.smtpPort,
    smtpSecure: updated.smtpSecure,
    smtpUser: updated.smtpUser,
    smtpFrom: updated.smtpFrom,
    smtpPassConfigured: Boolean(updated.smtpPass && updated.smtpPass.length > 0),
    envSmtpConfigured: isEnvSmtpConfigured(),
    updatedAt: updated.updatedAt,
  };
}

export async function testStockAlertEmail(auth: AuthContext) {
  const rid = auth.restaurantId!;
  const settings = await restaurantRepository.findStockAlertSettings(rid);
  const recipients = await resolveStockAlertRecipients(rid, settings.recipientEmails);
  const restaurantName = await restaurantRepository.findRestaurantNameById(rid);
  return sendSmtpTestEmail({
    restaurantName,
    recipients,
    smtpConfig: settings.smtpHost
      ? {
          host: settings.smtpHost,
          port: settings.smtpPort,
          secure: settings.smtpSecure,
          user: settings.smtpUser,
          pass: settings.smtpPass,
          from: settings.smtpFrom,
        }
      : undefined,
  });
}

export async function triggerManualStockAlert(auth: AuthContext, stockId: string) {
  const rid = auth.restaurantId!;
  const stock = await restaurantRepository.findStockById(stockId, rid);
  if (!stock) {
    throw new AppError(404, 'Article de stock introuvable.');
  }
  return dispatchCriticalStockAlert({
    auth,
    stockId: stock.id,
    stockName: stock.name,
    stockSection: stock.stock_section === 'BEVERAGE' ? 'BEVERAGE' : 'KITCHEN',
    quantity: stock.quantity,
    minThreshold: stock.min_threshold,
    unit: stock.unit,
    supplierName: stock.supplier_name,
  });
}

export async function dispatchCriticalStocksSummary(auth: AuthContext) {
  const rid = auth.restaurantId!;
  const criticalStocks = await restaurantRepository.findCriticalStocks(rid);
  const settings = await restaurantRepository.findStockAlertSettings(rid);
  const recipients = await resolveStockAlertRecipients(rid, settings.recipientEmails);

  if (criticalStocks.length === 0) {
    return {
      criticalCount: 0,
      dispatched: false,
      status: 'SKIPPED' as const,
      recipients,
      message: 'Aucun ingrédient n’est actuellement sous son seuil critique.',
    };
  }

  const restaurantName = await restaurantRepository.findRestaurantNameById(rid);
  let emailResult: {
    dispatched: boolean;
    status: 'SENT' | 'QUEUED_NO_SMTP' | 'SKIPPED' | 'FAILED';
    recipients: string[];
    errorMessage?: string;
  } = {
    dispatched: false,
    status: 'SKIPPED',
    recipients,
  };

  if (settings.emailEnabled && recipients.length > 0) {
    emailResult = await sendCriticalStockSummaryEmail({
      restaurantName,
      items: criticalStocks.map((st) => ({
        name: st.name,
        stockSection: st.stockSection === 'BEVERAGE' ? 'BEVERAGE' : 'KITCHEN',
        quantity: st.quantity,
        minThreshold: st.minThreshold,
        unit: st.unit,
        unitCostXof: st.unitCostXof,
        supplierName: st.supplierName,
      })),
      recipients,
      smtpConfig: settings.smtpHost
        ? {
            host: settings.smtpHost,
            port: settings.smtpPort,
            secure: settings.smtpSecure,
            user: settings.smtpUser,
            pass: settings.smtpPass,
            from: settings.smtpFrom,
          }
        : undefined,
    });
  }

  let notification = null;
  if (settings.inAppEnabled) {
    const namesList = criticalStocks
      .slice(0, 5)
      .map((c) => `${c.name} (${c.quantity} ${c.unit})`)
      .join(', ');
    notification = await restaurantRepository.createNotification({
      rid,
      type: 'STOCK_CRITICAL',
      title: `Bilan stocks critiques (${criticalStocks.length} article${criticalStocks.length > 1 ? 's' : ''})`,
      message: `${namesList}${criticalStocks.length > 5 ? ` et ${criticalStocks.length - 5} autre(s)` : ''}.`,
      stockId: criticalStocks[0]?.id ?? null,
      emailDispatched: emailResult.dispatched,
      emailRecipients: emailResult.recipients.join(', '),
      emailStatus: emailResult.status,
    });
  }

  if (emailResult.status === 'FAILED') {
    await enqueueFailedEmail({
      restaurantId: rid,
      notificationId: notification?.id ?? null,
      jobType: 'CRITICAL_STOCK_SUMMARY',
      recipientEmail: emailResult.recipients.join(', '),
      subject: `[Resto’MAX] Bilan stocks critiques (${restaurantName})`,
      payload: {
        restaurantName,
        items: criticalStocks.map((st) => ({
          name: st.name,
          stockSection: st.stockSection === 'BEVERAGE' ? 'BEVERAGE' : 'KITCHEN',
          quantity: st.quantity,
          minThreshold: st.minThreshold,
          unit: st.unit,
          unitCostXof: st.unitCostXof,
          supplierName: st.supplierName,
        })),
        recipients,
        smtpConfig: settings.smtpHost
          ? {
              host: settings.smtpHost,
              port: settings.smtpPort,
              secure: settings.smtpSecure,
              user: settings.smtpUser,
              pass: settings.smtpPass,
              from: settings.smtpFrom,
            }
          : undefined,
      },
      errorMessage: emailResult.errorMessage,
    });
  }

  await recordAudit(getKnex(), {
    actorUserId: auth.userId,
    actorEmail: auth.email,
    actorRole: auth.role,
    restaurantId: rid,
    action: 'STOCK_CRITICAL_ALERT_BATCH',
    targetType: 'STOCK',
    targetId: criticalStocks[0]?.id ?? rid,
    details: `${criticalStocks.length} article(s) critique(s) (email=${emailResult.status}${emailResult.errorMessage ? ` · ${emailResult.errorMessage}` : ''})`,
  });

  broadcastRestaurantEvent(rid, 'stock:alert', {
    stockId: criticalStocks[0]?.id ?? null,
    criticalCount: criticalStocks.length,
    notificationId: notification?.id || null,
    emailStatus: emailResult.status,
  });

  return {
    criticalCount: criticalStocks.length,
    dispatched: emailResult.dispatched,
    status: emailResult.status,
    recipients: emailResult.recipients,
    errorMessage: emailResult.errorMessage,
    notification,
  };
}

export async function getNotifications(auth: AuthContext) {
  const rid = auth.restaurantId!;
  assertTenantId(rid);
  const canViewStockRecipients =
    auth.permissions.includes('stocks:write') ||
    auth.permissions.includes('superadmin:all');
  const notifications = await restaurantRepository.findNotificationsForRestaurant(
    rid,
    50,
    { userId: auth.userId, role: auth.role },
  );
  const sanitized = canViewStockRecipients
    ? notifications
    : notifications.map((n) => ({
        ...n,
        emailRecipients: '',
      }));
  const unreadCount = sanitized.filter((n) => !n.isRead).length;
  return { notifications: sanitized, unreadCount };
}

export async function markNotificationsRead(
  auth: AuthContext,
  body: Record<string, unknown>,
) {
  const rid = auth.restaurantId!;
  assertTenantId(rid);
  const id = typeof body?.id === 'string' ? body.id : undefined;
  const allowStockAlertDismiss =
    auth.permissions.includes('stocks:write') ||
    auth.permissions.includes('superadmin:all');
  await restaurantRepository.markNotificationsRead(
    rid,
    id,
    { userId: auth.userId, role: auth.role, allowStockAlertDismiss },
  );
  broadcastRestaurantEvent(rid, 'notifications:updated', { id: id || null });
}

