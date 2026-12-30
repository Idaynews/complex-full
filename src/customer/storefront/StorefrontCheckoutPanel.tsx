import type { FormEvent } from 'react';
import { useTranslation } from 'react-i18next';
import {
  CreditCard,
  Gift,
  Loader2,
  Minus,
  Plus,
  RefreshCw,
  Smartphone,
  Tag,
  Trash2,
  Truck,
  X,
} from 'lucide-react';
import type { DeliveryZone } from '../../types';
import { formatFcfa } from '../../utils/format';
import {
  GoogleMapsDeliveryPicker,
  type GoogleMapsLocationValue,
} from '../GoogleMapsDeliveryPicker';
import type {
  CartEntry,
  DeliveryQuoteState,
  StorefrontPayload,
} from './storefrontTypes';

interface StorefrontCheckoutPanelProps {
  restaurant: StorefrontPayload['restaurant'];
  orderType: 'CLICK_COLLECT' | 'DELIVERY';
  cart: CartEntry[];
  onDecrementCart: (key: string) => void;
  onIncrementCart: (key: string) => void;
  onRemoveCart: (key: string) => void;
  customerName: string;
  onChangeCustomerName: (value: string) => void;
  customerPhone: string;
  onChangeCustomerPhone: (value: string) => void;
  customerEmail: string;
  onChangeCustomerEmail: (value: string) => void;
  scheduledSlot: string;
  onChangeScheduledSlot: (value: string) => void;
  selectedZoneId: string;
  onChangeSelectedZoneId: (value: string) => void;
  selectedZone: DeliveryZone | null;
  deliveryLocation: GoogleMapsLocationValue;
  onChangeDeliveryLocation: (value: GoogleMapsLocationValue) => void;
  quotaExceededGlobal: boolean;
  deliveryQuote: DeliveryQuoteState;
  onRefreshDeliveryQuote: () => void;
  baseDeliveryFee: number;
  perKmDeliveryFee: number;
  promoCode: string;
  onChangePromoCode: (value: string) => void;
  loyaltyBalance: { points: number; xofPerPoint: number } | null;
  useLoyaltyPoints: boolean;
  onChangeUseLoyaltyPoints: (checked: boolean) => void;
  checkingLoyalty: boolean;
  onLookupLoyalty: () => void;
  orderNotes: string;
  onChangeOrderNotes: (value: string) => void;
  payNow: boolean;
  onChangePayNow: (checked: boolean) => void;
  paymentMethod: 'WAVE' | 'ORANGE_MONEY' | 'MTN_MOMO' | 'CARD';
  onChangePaymentMethod: (
    method: 'WAVE' | 'ORANGE_MONEY' | 'MTN_MOMO' | 'CARD',
  ) => void;
  deliveryFeeXof: number;
  loyaltyDiscountPreview: number;
  estimatedTotalXof: number;
  submitting: boolean;
  onClose: () => void;
  onSubmit: (e: FormEvent) => void;
}

export function StorefrontCheckoutPanel({
  restaurant,
  orderType,
  cart,
  onDecrementCart,
  onIncrementCart,
  onRemoveCart,
  customerName,
  onChangeCustomerName,
  customerPhone,
  onChangeCustomerPhone,
  customerEmail,
  onChangeCustomerEmail,
  scheduledSlot,
  onChangeScheduledSlot,
  selectedZoneId,
  onChangeSelectedZoneId,
  selectedZone,
  deliveryLocation,
  onChangeDeliveryLocation,
  quotaExceededGlobal,
  deliveryQuote,
  onRefreshDeliveryQuote,
  baseDeliveryFee,
  perKmDeliveryFee,
  promoCode,
  onChangePromoCode,
  loyaltyBalance,
  useLoyaltyPoints,
  onChangeUseLoyaltyPoints,
  checkingLoyalty,
  onLookupLoyalty,
  orderNotes,
  onChangeOrderNotes,
  payNow,
  onChangePayNow,
  paymentMethod,
  onChangePaymentMethod,
  deliveryFeeXof,
  loyaltyDiscountPreview,
  estimatedTotalXof,
  submitting,
  onClose,
  onSubmit,
}: StorefrontCheckoutPanelProps) {
  const { t } = useTranslation();

  return (
    <div
      className="fixed inset-0 z-50 bg-[#0F1413]/70 flex items-end sm:items-center justify-center p-0 sm:p-4"
      onClick={onClose}
    >
      <form
        onSubmit={onSubmit}
        className="bg-[var(--rm-surface)] border border-[var(--rm-border)] rounded-t-3xl sm:rounded-2xl max-w-lg w-full p-6 space-y-4 max-h-[92vh] overflow-y-auto"
        onClick={(e) => e.stopPropagation()}
      >
        <div className="flex items-center justify-between">
          <h3 className="text-lg font-bold text-[var(--rm-ink)]">
            {t('storefrontCheckout.title', {
              mode:
                orderType === 'DELIVERY'
                  ? t('storefrontCheckout.modeDelivery')
                  : t('storefrontCheckout.modePickup'),
            })}
          </h3>
          <button
            type="button"
            onClick={onClose}
            className="p-1.5 rounded-lg text-[var(--rm-ink-muted)]"
          >
            <X className="w-4 h-4" />
          </button>
        </div>

        <div className="divide-y divide-[var(--rm-border-subtle)]">
          {cart.map((c) => (
            <div
              key={c.key}
              className="py-2.5 flex items-center justify-between gap-2 text-xs"
            >
              <div className="min-w-0">
                <p className="font-bold text-[var(--rm-ink)]">
                  {c.kind === 'COMBO'
                    ? t('storefrontCheckout.comboPrefix', { name: c.combo?.name || '' })
                    : c.portionLabel
                      ? `${c.item?.name} · ${c.portionLabel}`
                      : c.item?.name}
                </p>
                {c.optionsLabel && (
                  <p className="text-[var(--rm-ink-muted)]">{c.optionsLabel}</p>
                )}
                <p className="font-bold text-[#1F6F5C] dark:text-[#56C0A6] tabular-nums">
                  {formatFcfa((c.unitPriceXof + c.optionsDelta) * c.quantity)}
                </p>
              </div>
              <div className="flex items-center gap-1.5 shrink-0">
                <button
                  type="button"
                  onClick={() => onDecrementCart(c.key)}
                  className="w-8 h-8 rounded-lg border border-[var(--rm-border)] flex items-center justify-center"
                >
                  <Minus className="w-3 h-3" />
                </button>
                <span className="w-5 text-center font-bold tabular-nums">
                  {c.quantity}
                </span>
                <button
                  type="button"
                  onClick={() => onIncrementCart(c.key)}
                  className="w-8 h-8 rounded-lg border border-[var(--rm-border)] flex items-center justify-center"
                >
                  <Plus className="w-3 h-3" />
                </button>
                <button
                  type="button"
                  onClick={() => onRemoveCart(c.key)}
                  className="w-7 h-8 text-[var(--rm-ink-muted)] hover:text-[#C24B4B] flex items-center justify-center"
                >
                  <Trash2 className="w-3.5 h-3.5" />
                </button>
              </div>
            </div>
          ))}
        </div>

        <div className="space-y-2.5">
          <p className="text-xs font-bold text-[var(--rm-ink)]">
            {t('storefrontCheckout.contactTitle')}
          </p>
          <div className="grid grid-cols-1 sm:grid-cols-2 gap-2.5">
            <input
              type="text"
              required
              data-testid="customer-name-input"
              placeholder={t('storefrontCheckout.namePlaceholder')}
              value={customerName}
              onChange={(e) => onChangeCustomerName(e.target.value)}
              className="px-3 py-2.5 rounded-xl border border-[var(--rm-border-input)] bg-[var(--rm-surface)] text-xs"
            />
            <input
              type="tel"
              required
              data-testid="customer-phone-input"
              placeholder={t('storefrontCheckout.phonePlaceholder')}
              value={customerPhone}
              onChange={(e) => onChangeCustomerPhone(e.target.value)}
              className="px-3 py-2.5 rounded-xl border border-[var(--rm-border-input)] bg-[var(--rm-surface)] text-xs"
            />
          </div>
          <input
            type="email"
            data-testid="customer-email-input"
            placeholder={t('storefrontCheckout.emailPlaceholder')}
            value={customerEmail}
            onChange={(e) => onChangeCustomerEmail(e.target.value)}
            className="w-full px-3 py-2.5 rounded-xl border border-[var(--rm-border-input)] bg-[var(--rm-surface)] text-xs"
          />
        </div>

        {orderType === 'CLICK_COLLECT' ? (
          <div className="space-y-1.5">
            <label className="text-xs font-bold text-[var(--rm-ink)]">
              {t('storefrontCheckout.pickupSlotLabel')}
            </label>
            <select
              value={scheduledSlot}
              onChange={(e) => onChangeScheduledSlot(e.target.value)}
              className="w-full px-3 py-2.5 rounded-xl border border-[var(--rm-border-input)] bg-[var(--rm-surface)] text-xs"
            >
              {restaurant.pickupSlots.map((slot) => (
                <option key={slot} value={slot}>
                  {slot}
                </option>
              ))}
            </select>
          </div>
        ) : (
          <div className="space-y-2.5">
            {restaurant.deliveryZones.length > 0 && (
              <div className="space-y-1">
                <label className="text-xs font-bold text-[var(--rm-ink)]">
                  {t('storefrontCheckout.deliveryZoneLabel')}
                </label>
                <select
                  value={selectedZoneId}
                  onChange={(e) => onChangeSelectedZoneId(e.target.value)}
                  data-testid="delivery-zone-select"
                  className="w-full px-3 py-2.5 rounded-xl border border-[var(--rm-border-input)] bg-[var(--rm-surface)] text-xs"
                >
                  <option value="">
                    {t('storefrontCheckout.autoDistanceOption', {
                      base: formatFcfa(baseDeliveryFee),
                      perKm: formatFcfa(perKmDeliveryFee),
                    })}
                  </option>
                  {restaurant.deliveryZones.map((z) => (
                    <option key={z.id} value={z.id}>
                      {t('storefrontCheckout.zoneFallbackOption', {
                        name: z.name,
                        fee: formatFcfa(z.feeXof),
                        min: formatFcfa(z.minOrderXof),
                      })}
                    </option>
                  ))}
                </select>
              </div>
            )}
            <GoogleMapsDeliveryPicker
              value={deliveryLocation}
              onChange={onChangeDeliveryLocation}
              quotaExceededGlobal={quotaExceededGlobal}
              restaurantCenter={
                typeof restaurant.latitude === 'number' &&
                typeof restaurant.longitude === 'number'
                  ? {
                      lat: restaurant.latitude,
                      lng: restaurant.longitude,
                    }
                  : null
              }
            />

            <div
              data-testid="delivery-quote-summary"
              className="rounded-xl border border-[var(--rm-border)] bg-[var(--rm-surface-muted)] p-3 space-y-1.5 text-xs"
            >
              <div className="flex items-center justify-between gap-2">
                <span className="font-bold text-[var(--rm-ink)] flex items-center gap-1.5">
                  <Truck className="w-3.5 h-3.5 text-[#23725E] dark:text-[#56C0A6]" />
                  <span>{t('storefrontCheckout.dynamicFeeTitle')}</span>
                </span>
                <button
                  type="button"
                  onClick={onRefreshDeliveryQuote}
                  disabled={deliveryQuote.loading}
                  data-testid="delivery-quote-refresh-btn"
                  className="inline-flex items-center gap-1 text-[11px] font-semibold text-[#1F6F5C] dark:text-[#56C0A6] hover:underline cursor-pointer disabled:opacity-50"
                >
                  {deliveryQuote.loading ? (
                    <Loader2 className="w-3 h-3 animate-spin" />
                  ) : (
                    <RefreshCw className="w-3 h-3" />
                  )}
                  <span>{t('storefrontCheckout.calculateBtn')}</span>
                </button>
              </div>

              {deliveryQuote.loading ? (
                <p className="text-[11px] text-[var(--rm-ink-muted)]">
                  {t('storefrontCheckout.calculatingMsg', { name: restaurant.name })}
                </p>
              ) : deliveryQuote.error ? (
                <p className="text-[11px] text-[#D97706]">
                  {deliveryQuote.error}
                </p>
              ) : deliveryQuote.data ? (
                <div className="space-y-1">
                  {deliveryQuote.data.distanceKm !== null ? (
                    <div className="flex items-center justify-between gap-2 font-semibold text-[var(--rm-ink)] tabular-nums">
                      <span>
                        {t('storefrontCheckout.distanceLine', {
                          km: deliveryQuote.data.distanceKm.toFixed(1),
                        })}
                        {deliveryQuote.data.durationMinutes
                          ? t('storefrontCheckout.durationSuffix', {
                              min: deliveryQuote.data.durationMinutes,
                            })
                          : ''}
                      </span>
                      <span className="text-[#23725E] dark:text-[#56C0A6] font-extrabold">
                        {formatFcfa(deliveryQuote.data.deliveryFeeXof)}
                      </span>
                    </div>
                  ) : (
                    <div className="flex items-center justify-between gap-2 font-semibold text-[var(--rm-ink)] tabular-nums">
                      <span>{t('storefrontCheckout.estimatedRateLabel')}</span>
                      <span className="text-[#23725E] dark:text-[#56C0A6] font-extrabold">
                        {formatFcfa(deliveryQuote.data.deliveryFeeXof)}
                      </span>
                    </div>
                  )}
                  <p className="text-[11px] text-[var(--rm-ink-muted)] tabular-nums">
                    {t('storefrontCheckout.basePlusPerKm', {
                      base: formatFcfa(deliveryQuote.data.baseFeeXof),
                      perKm: formatFcfa(deliveryQuote.data.perKmFeeXof),
                      provider:
                        deliveryQuote.data.provider === 'GOOGLE_ROUTES'
                          ? t('storefrontCheckout.providerGoogle')
                          : deliveryQuote.data.provider === 'HAVERSINE_FALLBACK'
                            ? t('storefrontCheckout.providerHaversine')
                            : t('storefrontCheckout.providerFallback'),
                    })}
                  </p>
                  {deliveryQuote.data.outOfRange && (
                    <p
                      data-testid="delivery-out-of-range-error"
                      className="text-[11px] font-bold text-[#C24B4B]"
                    >
                      {t('storefrontCheckout.outOfRange', { maxKm: deliveryQuote.data.maxKm })}
                    </p>
                  )}
                </div>
              ) : (
                <p className="text-[11px] text-[var(--rm-ink-muted)] tabular-nums">
                  {t('storefrontCheckout.defaultFeeHint', {
                    base: formatFcfa(baseDeliveryFee),
                    perKm: formatFcfa(perKmDeliveryFee),
                  })}
                </p>
              )}
            </div>
          </div>
        )}

        {/* Loyalty + Promo Code */}
        <div className="grid grid-cols-1 sm:grid-cols-2 gap-2.5">
          <div className="relative">
            <Tag className="w-3.5 h-3.5 text-[var(--rm-ink-muted)] absolute left-3 top-1/2 -translate-y-1/2" />
            <input
              type="text"
              placeholder={t('storefrontCheckout.promoPlaceholder')}
              value={promoCode}
              onChange={(e) => onChangePromoCode(e.target.value.toUpperCase())}
              className="w-full pl-9 pr-3 py-2 rounded-xl border border-[var(--rm-border-input)] bg-[var(--rm-surface)] text-xs font-mono"
            />
          </div>
          {restaurant.loyaltyEnabled && (
            <button
              type="button"
              disabled={checkingLoyalty}
              onClick={onLookupLoyalty}
              className="px-3 py-2 rounded-xl border border-[var(--rm-border)] bg-[var(--rm-surface-muted)] text-xs font-semibold flex items-center justify-center gap-1.5 cursor-pointer"
            >
              <Gift className="w-3.5 h-3.5 text-[#2E8A73] dark:text-[#56C0A6]" />
              <span>
                {checkingLoyalty
                  ? t('storefrontCheckout.checkingLoyalty')
                  : t('storefrontCheckout.checkLoyalty')}
              </span>
            </button>
          )}
        </div>

        {loyaltyBalance && loyaltyBalance.points > 0 && (
          <label className="flex items-center justify-between p-2.5 rounded-xl bg-[#2E8A73]/10 border border-[#2E8A73]/30 text-xs cursor-pointer">
            <span className="font-semibold text-[var(--rm-ink)]">
              {t('storefrontCheckout.usePointsLabel', {
                points: loyaltyBalance.points,
                amount: formatFcfa(loyaltyBalance.points * loyaltyBalance.xofPerPoint),
              })}
            </span>
            <input
              type="checkbox"
              checked={useLoyaltyPoints}
              onChange={(e) => onChangeUseLoyaltyPoints(e.target.checked)}
            />
          </label>
        )}

        <textarea
          rows={2}
          placeholder={t('storefrontCheckout.notesPlaceholder')}
          value={orderNotes}
          onChange={(e) => onChangeOrderNotes(e.target.value)}
          className="w-full px-3 py-2 rounded-xl border border-[var(--rm-border-input)] bg-[var(--rm-surface)] text-xs"
        />

        {/* Pre-Payment Before Preparation */}
        <div className="rounded-xl border border-[var(--rm-border)] p-3.5 space-y-3 bg-[var(--rm-surface-muted)]">
          <label className="flex items-center justify-between text-xs font-bold cursor-pointer">
            <span>{t('storefrontCheckout.payNowLabel')}</span>
            <input
              type="checkbox"
              checked={payNow}
              onChange={(e) => onChangePayNow(e.target.checked)}
            />
          </label>
          {payNow && (
            <div className="grid grid-cols-2 gap-2">
              {(
                [
                  { id: 'WAVE', label: t('storefrontCheckout.methodWave') },
                  { id: 'ORANGE_MONEY', label: t('storefrontCheckout.methodOrange') },
                  { id: 'MTN_MOMO', label: t('storefrontCheckout.methodMtn') },
                  { id: 'CARD', label: t('storefrontCheckout.methodCard') },
                ] as const
              ).map((m) => (
                <button
                  key={m.id}
                  type="button"
                  onClick={() => onChangePaymentMethod(m.id)}
                  className={`px-2.5 py-2 rounded-lg border text-xs font-semibold flex items-center justify-center gap-1.5 cursor-pointer ${
                    paymentMethod === m.id
                      ? 'border-[#1F6F5C] bg-[#1F6F5C]/12 text-[#1F6F5C] dark:text-[#56C0A6]'
                      : 'border-[var(--rm-border)] bg-[var(--rm-surface)]'
                  }`}
                >
                  {m.id === 'CARD' ? (
                    <CreditCard className="w-3.5 h-3.5" />
                  ) : (
                    <Smartphone className="w-3.5 h-3.5" />
                  )}
                  <span>{m.label}</span>
                </button>
              ))}
            </div>
          )}
        </div>

        <div className="space-y-1 pt-2 border-t border-[var(--rm-border)] text-xs">
          {deliveryFeeXof > 0 && (
            <div className="flex justify-between text-[var(--rm-ink-muted)]">
              <span>
                {t('storefrontCheckout.deliveryFeeLabel', {
                  detail:
                    deliveryQuote.data?.distanceKm !== null &&
                    deliveryQuote.data?.distanceKm !== undefined
                      ? `${deliveryQuote.data.distanceKm.toFixed(1)} km`
                      : selectedZone?.name || 'Google Maps',
                })}
              </span>
              <span
                data-testid="checkout-delivery-fee"
                className="tabular-nums font-semibold"
              >
                {formatFcfa(deliveryFeeXof)}
              </span>
            </div>
          )}
          {loyaltyDiscountPreview > 0 && (
            <div className="flex justify-between text-[#2E8A73] dark:text-[#56C0A6] font-semibold">
              <span>{t('storefrontCheckout.loyaltyDiscount')}</span>
              <span className="tabular-nums">
                -{formatFcfa(loyaltyDiscountPreview)}
              </span>
            </div>
          )}
          <div className="flex justify-between text-base font-extrabold text-[var(--rm-ink)] pt-1">
            <span>{t('storefrontCheckout.totalToPay')}</span>
            <span className="tabular-nums">{formatFcfa(estimatedTotalXof)}</span>
          </div>
        </div>

        <button
          type="submit"
          disabled={
            submitting ||
            Boolean(orderType === 'DELIVERY' && deliveryQuote.data?.outOfRange)
          }
          data-testid="storefront-submit-order-btn"
          className="w-full h-12 rounded-xl bg-[#1F6F5C] hover:bg-[#185849] text-white text-sm font-bold cursor-pointer disabled:opacity-60"
        >
          {submitting
            ? t('storefrontCheckout.submitting')
            : payNow
              ? t('storefrontCheckout.payAndOrder', { amount: formatFcfa(estimatedTotalXof) })
              : t('storefrontCheckout.confirmOrder', { amount: formatFcfa(estimatedTotalXof) })}
        </button>
      </form>
    </div>
  );
}
