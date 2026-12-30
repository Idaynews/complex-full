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

export async function getStocks(rid: string) {
  const [data, rawCategories] = await Promise.all([
    restaurantRepository.findStocksAndMovements(rid),
    restaurantRepository.listRawStockCategories(rid),
  ]);
  return { ...data, rawCategories };
}

export async function listRawStockCategories(rid: string) {
  assertTenantId(rid);
  return restaurantRepository.listRawStockCategories(rid);
}

export async function createRawStockCategory(
  auth: AuthContext,
  body: Record<string, unknown>,
) {
  const rid = auth.restaurantId!;
  assertTenantId(rid);
  const cleanName = normalizeRawCategoryName(body?.name);
  if (cleanName.length < 2) {
    throw new AppError(400, 'Nom de catégorie de stock brut requis (2 caractères min.).');
  }
  const result = await withTransaction(async (trx) => {
    const category = await restaurantRepository.ensureRawStockCategory(rid, cleanName, trx);
    if (!category) {
      throw new AppError(400, 'Nom de catégorie de stock brut invalide.');
    }
    await recordAudit(trx, {
      actorUserId: auth.userId,
      actorEmail: auth.email,
      actorRole: auth.role,
      restaurantId: rid,
      action: 'RAW_STOCK_CATEGORY_CREATED',
      targetType: 'STOCK_RAW_CATEGORY',
      targetId: category.id,
      details: `Catégorie stock brut créée/confirmée : ${category.name}`,
    });
    const rawCategories = await restaurantRepository.listRawStockCategories(rid, trx);
    return { category, rawCategories };
  });
  broadcastRestaurantEvent(rid, 'stock:updated', { rawCategoryId: result.category.id });
  return result;
}

export async function deleteRawStockCategory(auth: AuthContext, categoryId: string) {
  const rid = auth.restaurantId!;
  assertTenantId(rid);
  const deleted = await withTransaction(async (trx) => {
    const removed = await restaurantRepository.deleteRawStockCategory(categoryId, rid, trx);
    if (!removed) {
      throw new AppError(404, 'Catégorie de stock brut introuvable ou protégée.');
    }
    await recordAudit(trx, {
      actorUserId: auth.userId,
      actorEmail: auth.email,
      actorRole: auth.role,
      restaurantId: rid,
      action: 'RAW_STOCK_CATEGORY_DELETED',
      targetType: 'STOCK_RAW_CATEGORY',
      targetId: removed.id,
      details: `Catégorie stock brut supprimée : ${removed.name}`,
    });
    return removed;
  });
  broadcastRestaurantEvent(rid, 'stock:updated', { rawCategoryId: deleted.id });
  return { ok: true };
}

export async function dispatchCriticalStockAlert(params: {
  restaurantId?: string;
  auth?: AuthContext;
  stockId: string;
  stockName: string;
  stockSection?: 'KITCHEN' | 'BEVERAGE';
  quantity: number;
  minThreshold: number;
  unit: string;
  supplierName: string;
}) {
  const rid = params.restaurantId || params.auth?.restaurantId;
  if (!rid) {
    throw new AppError(400, 'Identifiant restaurant requis.');
  }
  const settings = await restaurantRepository.findStockAlertSettings(rid);
  const recipients = await resolveStockAlertRecipients(rid, settings.recipientEmails);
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
    emailResult = await sendCriticalStockAlertEmail({
      restaurantName,
      stockName: params.stockName,
      stockSection: params.stockSection,
      quantity: params.quantity,
      minThreshold: params.minThreshold,
      unit: params.unit,
      supplierName: params.supplierName,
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

  const title = `Stock critique : ${params.stockName}`;
  const message = `${params.stockName} est à ${params.quantity} ${params.unit} (seuil minimal : ${params.minThreshold} ${params.unit}).`;

  let notification = null;
  if (settings.inAppEnabled) {
    notification = await restaurantRepository.createNotification({
      rid,
      type: 'STOCK_CRITICAL',
      title,
      message,
      stockId: params.stockId,
      emailDispatched: emailResult.dispatched,
      emailRecipients: emailResult.recipients.join(', '),
      emailStatus: emailResult.status,
    });
  }

  if (emailResult.status === 'FAILED') {
    await enqueueFailedEmail({
      restaurantId: rid,
      notificationId: notification?.id ?? null,
      jobType: 'CRITICAL_STOCK_ALERT',
      recipientEmail: emailResult.recipients.join(', '),
      subject: `[Resto’MAX] Alerte stock critique : ${params.stockName} (${restaurantName})`,
      payload: {
        restaurantName,
        stockName: params.stockName,
        stockSection: params.stockSection,
        quantity: params.quantity,
        minThreshold: params.minThreshold,
        unit: params.unit,
        supplierName: params.supplierName,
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
    actorUserId: params.auth?.userId ?? null,
    actorEmail: params.auth?.email ?? 'system@restomax.ci',
    actorRole: params.auth?.role ?? 'SYSTEM',
    restaurantId: rid,
    action: 'STOCK_CRITICAL_ALERT',
    targetType: 'STOCK',
    targetId: params.stockId,
    details: `${params.stockName}: ${params.quantity}/${params.minThreshold} ${params.unit} (email=${emailResult.status}${emailResult.errorMessage ? ` · ${emailResult.errorMessage}` : ''})`,
  });

  broadcastRestaurantEvent(rid, 'stock:alert', {
    stockId: params.stockId,
    name: params.stockName,
    quantity: params.quantity,
    minThreshold: params.minThreshold,
    unit: params.unit,
    notificationId: notification?.id || null,
    emailStatus: emailResult.status,
  });

  return {
    notification,
    emailStatus: emailResult.status,
    recipients: emailResult.recipients,
    errorMessage: emailResult.errorMessage,
  };
}

