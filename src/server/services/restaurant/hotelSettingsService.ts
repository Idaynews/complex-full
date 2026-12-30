import { type AuthContext, recordAudit } from '../../auth.ts';
import { withTransaction } from '../../knex.ts';
import { broadcastRestaurantEvent } from '../../ws.ts';
import { assertTenantId } from './shared.ts';
import {
  ALL_HOTEL_PAYMENT_METHODS,
  type HotelPaymentMethod,
  type HotelSettings,
} from '../../../shared/hotel.ts';

function parsePaymentMethods(raw: unknown): HotelPaymentMethod[] {
  try {
    const parsed = JSON.parse(String(raw || '[]'));
    if (Array.isArray(parsed)) {
      const valid = parsed.filter((m): m is HotelPaymentMethod =>
        ALL_HOTEL_PAYMENT_METHODS.includes(m as HotelPaymentMethod),
      );
      if (valid.length > 0) return Array.from(new Set(valid));
    }
  } catch {
    // Fallback to all methods
  }
  return [...ALL_HOTEL_PAYMENT_METHODS];
}

import { toBool } from './hotelSharedUtils.ts';

function buildDefaultSettings(
  restaurantId: string,
  restaurant?: Record<string, unknown> | null,
): HotelSettings {
  const baseName = restaurant?.name ? `${String(restaurant.name)} — Hôtel` : 'Hôtel';
  return {
    restaurantId,
    hotelName: baseName,
    hotelPhone: String(restaurant?.phone || ''),
    hotelEmail: String(restaurant?.email || ''),
    hotelAddress: String(restaurant?.address || restaurant?.city || ''),
    starRating: 3,
    defaultCheckInTime: '14:00',
    defaultCheckOutTime: '12:00',
    lateCheckOutFeePercent: 50,
    requireGuestIdOnCheckIn: true,
    allowPendingBalanceCheckOut: false,
    autoDirtyOnCheckOut: true,
    cityTaxPerNightXof: 0,
    vatRatePercent: 18,
    invoicePrefix: 'HTL',
    receiptFooter: '',
    cancellationPolicy:
      'Annulation gratuite jusqu’à 24h avant l’arrivée prévue. Au-delà, la première nuitée peut être facturée.',
    acceptedPaymentMethods: [...ALL_HOTEL_PAYMENT_METHODS],
    updatedAt: '',
  };
}

function mapSettingsRow(row: Record<string, unknown>): HotelSettings {
  return {
    restaurantId: String(row.restaurant_id),
    hotelName: String(row.hotel_name || ''),
    hotelPhone: String(row.hotel_phone || ''),
    hotelEmail: String(row.hotel_email || ''),
    hotelAddress: String(row.hotel_address || ''),
    starRating: Math.min(5, Math.max(1, Math.round(Number(row.star_rating || 3)))),
    defaultCheckInTime: String(row.default_check_in_time || '14:00'),
    defaultCheckOutTime: String(row.default_check_out_time || '12:00'),
    lateCheckOutFeePercent: Math.max(0, Math.round(Number(row.late_check_out_fee_percent ?? 50))),
    requireGuestIdOnCheckIn: toBool(row.require_guest_id_on_check_in, true),
    allowPendingBalanceCheckOut: toBool(row.allow_pending_balance_check_out, false),
    autoDirtyOnCheckOut: toBool(row.auto_dirty_on_check_out, true),
    cityTaxPerNightXof: Math.max(0, Math.round(Number(row.city_tax_per_night_xof ?? 0))),
    vatRatePercent: Math.max(0, Number(row.vat_rate_percent ?? 18)),
    invoicePrefix: String(row.invoice_prefix || 'HTL'),
    receiptFooter: String(row.receipt_footer || ''),
    cancellationPolicy: String(row.cancellation_policy || ''),
    acceptedPaymentMethods: parsePaymentMethods(row.accepted_payment_methods_json),
    updatedAt: String(row.updated_at || ''),
  };
}

export async function getHotelSettings(restaurantId: string): Promise<HotelSettings> {
  assertTenantId(restaurantId);
  const rid = restaurantId;
  return withTransaction(async (trx) => {
    const row = await trx('hotel_settings').where({ restaurant_id: rid }).first();
    if (row) {
      return mapSettingsRow(row as Record<string, unknown>);
    }
    const rest = await trx('restaurants')
      .where({ id: rid })
      .select('name', 'phone', 'email', 'address', 'city')
      .first();
    return buildDefaultSettings(rid, (rest as Record<string, unknown> | undefined) ?? null);
  });
}

export async function updateHotelSettings(
  restaurantId: string,
  auth: AuthContext,
  patch: Partial<Omit<HotelSettings, 'restaurantId' | 'updatedAt'>>,
): Promise<HotelSettings> {
  assertTenantId(restaurantId);
  const rid = restaurantId;
  const now = new Date().toISOString();
  const next = await withTransaction(async (trx) => {
    const existing = await trx('hotel_settings').where({ restaurant_id: rid }).first();
    const rest = existing
      ? null
      : await trx('restaurants')
          .where({ id: rid })
          .select('name', 'phone', 'email', 'address', 'city')
          .first();
    const current = existing
      ? mapSettingsRow(existing as Record<string, unknown>)
      : buildDefaultSettings(rid, (rest as Record<string, unknown> | undefined) ?? null);

    const nextSettings: HotelSettings = {
    restaurantId: rid,
    hotelName: patch.hotelName !== undefined ? patch.hotelName : current.hotelName,
    hotelPhone: patch.hotelPhone !== undefined ? patch.hotelPhone : current.hotelPhone,
    hotelEmail: patch.hotelEmail !== undefined ? patch.hotelEmail : current.hotelEmail,
    hotelAddress: patch.hotelAddress !== undefined ? patch.hotelAddress : current.hotelAddress,
    starRating: patch.starRating !== undefined ? patch.starRating : current.starRating,
    defaultCheckInTime:
      patch.defaultCheckInTime !== undefined
        ? patch.defaultCheckInTime
        : current.defaultCheckInTime,
    defaultCheckOutTime:
      patch.defaultCheckOutTime !== undefined
        ? patch.defaultCheckOutTime
        : current.defaultCheckOutTime,
    lateCheckOutFeePercent:
      patch.lateCheckOutFeePercent !== undefined
        ? patch.lateCheckOutFeePercent
        : current.lateCheckOutFeePercent,
    requireGuestIdOnCheckIn:
      patch.requireGuestIdOnCheckIn !== undefined
        ? patch.requireGuestIdOnCheckIn
        : current.requireGuestIdOnCheckIn,
    allowPendingBalanceCheckOut:
      patch.allowPendingBalanceCheckOut !== undefined
        ? patch.allowPendingBalanceCheckOut
        : current.allowPendingBalanceCheckOut,
    autoDirtyOnCheckOut:
      patch.autoDirtyOnCheckOut !== undefined
        ? patch.autoDirtyOnCheckOut
        : current.autoDirtyOnCheckOut,
    cityTaxPerNightXof:
      patch.cityTaxPerNightXof !== undefined
        ? patch.cityTaxPerNightXof
        : current.cityTaxPerNightXof,
    vatRatePercent:
      patch.vatRatePercent !== undefined ? patch.vatRatePercent : current.vatRatePercent,
    invoicePrefix:
      patch.invoicePrefix !== undefined
        ? patch.invoicePrefix.toUpperCase()
        : current.invoicePrefix,
    receiptFooter:
      patch.receiptFooter !== undefined ? patch.receiptFooter : current.receiptFooter,
    cancellationPolicy:
      patch.cancellationPolicy !== undefined
        ? patch.cancellationPolicy
        : current.cancellationPolicy,
    acceptedPaymentMethods:
      patch.acceptedPaymentMethods !== undefined
        ? Array.from(new Set(patch.acceptedPaymentMethods))
        : current.acceptedPaymentMethods,
    updatedAt: now,
  };

  const payload = {
    hotel_name: nextSettings.hotelName,
    hotel_phone: nextSettings.hotelPhone,
    hotel_email: nextSettings.hotelEmail,
    hotel_address: nextSettings.hotelAddress,
    star_rating: nextSettings.starRating,
    default_check_in_time: nextSettings.defaultCheckInTime,
    default_check_out_time: nextSettings.defaultCheckOutTime,
    late_check_out_fee_percent: nextSettings.lateCheckOutFeePercent,
    require_guest_id_on_check_in: nextSettings.requireGuestIdOnCheckIn,
    allow_pending_balance_check_out: nextSettings.allowPendingBalanceCheckOut,
    auto_dirty_on_check_out: nextSettings.autoDirtyOnCheckOut,
    city_tax_per_night_xof: nextSettings.cityTaxPerNightXof,
    vat_rate_percent: nextSettings.vatRatePercent,
    invoice_prefix: nextSettings.invoicePrefix,
    receipt_footer: nextSettings.receiptFooter,
    cancellation_policy: nextSettings.cancellationPolicy,
    accepted_payment_methods_json: JSON.stringify(nextSettings.acceptedPaymentMethods),
    updated_at: now,
  };

    if (existing) {
      await trx('hotel_settings').where({ restaurant_id: rid }).update(payload);
    } else {
      await trx('hotel_settings').insert({ restaurant_id: rid, ...payload });
    }

    await recordAudit(trx, {
      actorUserId: auth.userId,
      actorEmail: auth.email,
      actorRole: auth.role,
      restaurantId: rid,
      action: 'HOTEL_SETTINGS_UPDATED',
      targetType: 'HOTEL_SETTINGS',
      targetId: rid,
      details: `${nextSettings.hotelName} (préfixe ${nextSettings.invoicePrefix})`,
    });

    return nextSettings;
  });

  broadcastRestaurantEvent(rid, 'hotel:updated', { scope: 'settings' });
  return next;
}
