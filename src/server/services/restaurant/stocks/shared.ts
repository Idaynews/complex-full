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

export async function resolveStockAlertRecipients(
  rid: string,
  customEmailsCsv: string,
): Promise<string[]> {
  const parsed = customEmailsCsv
    .split(/[,;\s]+/)
    .map((e) => e.trim().toLowerCase())
    .filter((e) => e.includes('@'));
  if (parsed.length > 0) {
    return Array.from(new Set(parsed));
  }
  return restaurantRepository.findManagerEmailsForRestaurant(rid);
}

