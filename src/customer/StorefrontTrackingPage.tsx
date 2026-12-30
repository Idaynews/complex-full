import { useCallback, useEffect, useRef, useState } from 'react';
import { Link, useLocation, useParams } from 'react-router-dom';
import { useTranslation } from 'react-i18next';
import {
  ArrowLeft,
  CheckCircle2,
  CreditCard,
  ExternalLink,
  Gift,
  MapPin,
  Printer,
  RefreshCw,
  Smartphone,
  Star,
  Store,
  Truck,
  XCircle,
} from 'lucide-react';
import { apiFetch } from '../services/api';
import { RestaurantLogoAvatar } from '../components/RestaurantLogoAvatar';
import { useWebSocketRoom } from '../hooks/useWebSocket';
import { useToast } from '../components/Toast';
import {
  formatFcfa,
  formatTimeFr,
  getDeliveryStatusLabel,
} from '../utils/format';
import { sanitizeExternalHref } from '../utils/safeUrl';
import { ServiceRatingForm, type ServiceRatingPayload } from './ServiceRatingForm';
import type { CustomerReview } from '../types';

interface TrackedStorefrontOrder {
  id: string;
  orderNumber: string;
  orderType: 'CLICK_COLLECT' | 'DELIVERY';
  status: string;
  discountXof: number;
  deliveryFeeXof: number;
  deliveryZone: string;
  deliveryAddress: string;
  deliveryLat?: number | null;
  deliveryLng?: number | null;
  deliveryPlaceId?: string;
  deliveryDistanceKm?: number | null;
  deliveryDurationMin?: number | null;
  scheduledSlot: string;
  totalXof: number;
  paidXof: number;
  customerName: string;
  customerPhone: string;
  customerEmail?: string;
  promoCode: string;
  loyaltyPointsEarned: number;
  notes: string;
  restaurantName: string;
  restaurantLogoUrl?: string | null;
  restaurantSlug: string;
  restaurantAddress: string;
  restaurantPhone: string;
  createdAt: string;
  canReview: boolean;
  review: CustomerReview | null;
  trackingToken?: string;
  items: Array<{
    id: string;
    name: string;
    quantity: number;
    options_summary: string;
    line_total_xof: number;
  }>;
}

export function StorefrontTrackingPage() {
  const { t } = useTranslation();
  const { slug, orderId } = useParams<{ slug: string; orderId: string }>();
  const location = useLocation();
  const trackingToken = new URLSearchParams(location.hash.replace(/^#/, '')).get('token') || '';
  const { notify } = useToast();
  const [order, setOrder] = useState<TrackedStorefrontOrder | null>(null);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const [payMethod, setPayMethod] = useState<
    'WAVE' | 'ORANGE_MONEY' | 'MTN_MOMO' | 'CARD'
  >('WAVE');
  const [paying, setPaying] = useState(false);
  const [submittingReview, setSubmittingReview] = useState(false);
  const payIdempotencyRef = useRef(`storepay-${globalThis.crypto.randomUUID()}`);

  const load = useCallback(() => {
    if (!slug || !orderId) return;
    if (!trackingToken) {
      setError(t('storefrontTracking.invalidLink'));
      setLoading(false);
      return;
    }
    apiFetch<{ order: TrackedStorefrontOrder }>(
      `/api/public/store/${encodeURIComponent(slug)}/orders/${encodeURIComponent(orderId)}`,
      { headers: { 'X-Order-Tracking-Token': trackingToken } },
    )
      .then((res) => {
        setOrder(res.order);
        setError(null);
      })
      .catch((err) => {
        setError(err instanceof Error ? err.message : t('storefrontTracking.notFound'));
      })
      .finally(() => setLoading(false));
  }, [slug, orderId, trackingToken, t]);

  useEffect(() => {
    load();
  }, [load]);

  useWebSocketRoom(
    orderId && order?.trackingToken ? `order:${orderId}` : null,
    () => load(),
    null,
    order?.trackingToken ?? null,
  );

  const handlePayNow = async () => {
    if (!slug || !order || paying) return;
    setPaying(true);
    try {
      const res = await apiFetch<{
        requiresConfirmation?: boolean;
        checkoutUrl?: string | null;
        payment?: { status?: string };
      }>(
        `/api/public/store/${encodeURIComponent(slug)}/orders/${encodeURIComponent(order.id)}/pay`,
        {
          method: 'POST',
          body: JSON.stringify({
            method: payMethod,
            phoneNumber: order.customerPhone,
            token: trackingToken,
            idempotencyKey: payIdempotencyRef.current,
          }),
        },
      );
      if (['PAID', 'FAILED', 'CANCELLED'].includes(String(res.payment?.status || ''))) {
        payIdempotencyRef.current = `storepay-${globalThis.crypto.randomUUID()}`;
      }
      if (['FAILED', 'CANCELLED'].includes(String(res.payment?.status || ''))) {
        notify(t('storefrontTracking.payFailed'), 'error');
        load();
        return;
      }
      if (res.payment?.status === 'PAID') {
        notify(t('storefrontTracking.payAlreadyPaid'), 'success');
        load();
        return;
      }
      const safeCheckoutUrl = sanitizeExternalHref(res.checkoutUrl);
      if (safeCheckoutUrl) {
        notify(t('storefrontTracking.payRedirect'), 'info');
        window.location.assign(safeCheckoutUrl);
        return;
      }
      if (res.requiresConfirmation || res.payment?.status === 'PENDING') {
        notify(t('storefrontTracking.payPending'), 'info');
        load();
        return;
      }
      notify(t('storefrontTracking.paySuccess'), 'success');
      load();
    } catch (err) {
      notify(err instanceof Error ? err.message : t('storefrontTracking.payError'), 'error');
    } finally {
      setPaying(false);
    }
  };

  const handleSubmitReview = async (payload: ServiceRatingPayload) => {
    if (!slug || !order || submittingReview) return;
    setSubmittingReview(true);
    try {
      await apiFetch(
        `/api/public/store/${encodeURIComponent(slug)}/orders/${encodeURIComponent(order.id)}/review`,
        {
          method: 'POST',
          body: JSON.stringify({
            ...payload,
            customerName: order.customerName,
            token: trackingToken,
          }),
        },
      );
      notify(t('storefrontTracking.reviewSuccess'), 'success');
      load();
    } catch (err) {
      notify(err instanceof Error ? err.message : t('storefrontTracking.reviewError'), 'error');
    } finally {
      setSubmittingReview(false);
    }
  };

  if (loading) {
    return (
      <div className="min-h-screen bg-[var(--rm-canvas)] flex items-center justify-center p-6 text-sm text-[var(--rm-ink-muted)]">
        {t('storefrontTracking.loading')}
      </div>
    );
  }

  if (error || !order) {
    return (
      <div className="min-h-screen bg-[var(--rm-canvas)] flex items-center justify-center p-6">
        <div className="bg-[var(--rm-surface)] rounded-2xl border border-[var(--rm-border)] max-w-md w-full p-7 text-center space-y-3">
          <XCircle className="w-8 h-8 text-[#C24B4B] mx-auto" />
          <h1 className="text-base font-bold text-[var(--rm-ink)]">
            {t('storefrontTracking.notFoundTitle')}
          </h1>
          <p className="text-xs text-[var(--rm-ink-muted)]">{error}</p>
          {slug && (
            <Link
              to={`/c/${encodeURIComponent(slug)}`}
              className="inline-flex px-4 py-2 rounded-xl bg-[#1D2623] text-white text-xs font-semibold"
            >
              {t('storefrontTracking.backToShop')}
            </Link>
          )}
        </div>
      </div>
    );
  }

  const remaining = Math.max(0, order.totalXof - order.paidXof);

  return (
    <div className="min-h-screen bg-[var(--rm-canvas)] text-[var(--rm-ink)] pb-16">
      <header className="sticky top-0 z-30 bg-[#1D2623] text-white px-4 py-3.5 border-b border-white/10">
        <div className="max-w-3xl mx-auto flex items-center justify-between gap-3">
          <Link
            to={`/c/${encodeURIComponent(slug || '')}`}
            className="inline-flex items-center gap-1.5 text-xs font-semibold text-slate-200 hover:text-white"
          >
            <ArrowLeft className="w-4 h-4" />
            <span>{t('storefrontTracking.shop')}</span>
          </Link>
          <div className="flex items-center gap-2.5 min-w-0">
            <RestaurantLogoAvatar
              logoUrl={order.restaurantLogoUrl}
              name={order.restaurantName}
              sizeClass="w-8 h-8"
              roundedClass="rounded-lg"
              textClass="text-[11px]"
              fallbackClassName="bg-[#27332F] text-[#1F6F5C] dark:text-[#56C0A6] border border-white/15"
              testId="storefront-tracking-restaurant-logo"
            />
            <div className="min-w-0 text-left">
              <h1 className="text-sm font-bold truncate">{order.restaurantName}</h1>
              <p className="text-[11px] text-slate-300 font-mono">
                {order.orderNumber} · {formatTimeFr(order.createdAt)}
              </p>
            </div>
          </div>
          <div className="flex items-center gap-1.5 shrink-0 no-print">
            <button
              type="button"
              onClick={() => window.print()}
              data-testid="storefront-tracking-print-btn"
              aria-label={t('storefrontTracking.printAria')}
              className="inline-flex items-center gap-1.5 h-8 px-2.5 rounded-lg border border-white/20 text-xs font-medium text-slate-200 hover:text-white hover:bg-white/10 transition-colors cursor-pointer whitespace-nowrap"
            >
              <Printer className="w-3.5 h-3.5 shrink-0" />
              <span className="hidden sm:inline">{t('storefrontTracking.print')}</span>
            </button>
            <button
              type="button"
              onClick={load}
              className="p-2 rounded-lg bg-white/10 hover:bg-white/15 cursor-pointer"
              aria-label={t('storefrontTracking.refreshAria')}
            >
              <RefreshCw className="w-4 h-4" />
            </button>
          </div>
        </div>
      </header>

      <main className="max-w-3xl mx-auto px-4 pt-5 space-y-5">
        <section className="bg-[#1D2623] text-white rounded-2xl p-6 space-y-2">
          <div className="flex items-center gap-2 text-xs text-slate-300">
            {order.orderType === 'DELIVERY' ? (
              <Truck className="w-4 h-4 text-[#1F6F5C] dark:text-[#56C0A6]" />
            ) : (
              <Store className="w-4 h-4 text-[#2E8A73] dark:text-[#56C0A6]" />
            )}
            <span>
              {order.orderType === 'DELIVERY'
                ? t('storefrontTracking.deliveryLine', { zone: order.deliveryZone })
                : t('storefrontTracking.pickupLine', { slot: order.scheduledSlot })}
            </span>
          </div>
          <h2 className="text-2xl font-extrabold text-[#2E8A73] dark:text-[#56C0A6]">
            {getDeliveryStatusLabel(order.status)}
          </h2>
          {order.orderType === 'DELIVERY' && order.deliveryAddress && (
            <div className="space-y-1.5 pt-1 text-xs text-slate-300">
              <p className="flex items-start gap-1.5">
                <MapPin className="w-3.5 h-3.5 text-[#1F6F5C] dark:text-[#56C0A6] shrink-0 mt-0.5" />
                <span>{t('storefrontTracking.addressLine', { address: order.deliveryAddress })}</span>
              </p>
              {typeof order.deliveryDistanceKm === 'number' && (
                <p
                  data-testid="tracking-delivery-distance"
                  className="pl-5 text-[11px] font-semibold text-[#2E8A73] dark:text-[#56C0A6] tabular-nums"
                >
                  {t('storefrontTracking.distanceLine', { km: order.deliveryDistanceKm.toFixed(1) })}
                  {typeof order.deliveryDurationMin === 'number'
                    ? t('storefrontTracking.durationSuffix', { min: order.deliveryDurationMin })
                    : ''}
                </p>
              )}
              {typeof order.deliveryLat === 'number' &&
                typeof order.deliveryLng === 'number' && (
                  <div className="flex flex-wrap items-center gap-3 pl-5 text-[11px]">
                    <span className="font-mono tabular-nums text-[#2E8A73] dark:text-[#56C0A6]">
                      GPS : {order.deliveryLat.toFixed(5)},{' '}
                      {order.deliveryLng.toFixed(5)}
                    </span>
                    <a
                      href={`https://www.google.com/maps/search/?api=1&query=${encodeURIComponent(
                        `${order.deliveryLat},${order.deliveryLng}`,
                      )}`}
                      target="_blank"
                      rel="noopener noreferrer"
                      data-testid="tracking-google-maps-link"
                      className="inline-flex items-center gap-1 font-semibold text-[#1F6F5C] dark:text-[#56C0A6] hover:underline"
                    >
                      <span>{t('storefrontTracking.openGoogleMaps')}</span>
                      <ExternalLink className="w-3 h-3" />
                    </a>
                  </div>
                )}
            </div>
          )}
          <div className="pt-1 text-[11px] text-slate-300 flex flex-wrap gap-3">
            <span>{t('storefrontTracking.customerPrefix', { name: order.customerName })}</span>
            {order.customerPhone && (
              <span>{t('storefrontTracking.phonePrefix', { phone: order.customerPhone })}</span>
            )}
            {order.customerEmail && (
              <span>{t('storefrontTracking.emailPrefix', { email: order.customerEmail })}</span>
            )}
          </div>
        </section>

        <section className="bg-[var(--rm-surface)] rounded-2xl border border-[var(--rm-border)] p-5 space-y-4">
          <h3 className="text-sm font-bold text-[var(--rm-ink)]">
            {t('storefrontTracking.detailsTitle')}
          </h3>
          <div className="divide-y divide-[var(--rm-border-subtle)] text-xs">
            {order.items.map((it) => (
              <div key={it.id} className="py-2.5 flex justify-between gap-2">
                <div>
                  <p className="font-semibold text-[var(--rm-ink)]">
                    {it.quantity}× {it.name}
                  </p>
                  {it.options_summary && (
                    <p className="text-[var(--rm-ink-muted)]">{it.options_summary}</p>
                  )}
                </div>
                <span className="font-bold tabular-nums">
                  {formatFcfa(it.line_total_xof)}
                </span>
              </div>
            ))}
          </div>

          <div className="pt-3 border-t border-[var(--rm-border)] space-y-1 text-xs">
            {order.deliveryFeeXof > 0 && (
              <div className="flex justify-between text-[var(--rm-ink-muted)]">
                <span>
                  {t('storefrontTracking.deliveryFee')}
                  {typeof order.deliveryDistanceKm === 'number'
                    ? ` (${order.deliveryDistanceKm.toFixed(1)} km)`
                    : ''}
                </span>
                <span data-testid="tracking-delivery-fee" className="tabular-nums">
                  {formatFcfa(order.deliveryFeeXof)}
                </span>
              </div>
            )}
            {order.discountXof > 0 && (
              <div className="flex justify-between text-[#2E8A73] dark:text-[#56C0A6] font-semibold">
                <span>{t('storefrontTracking.discount')}</span>
                <span className="tabular-nums">-{formatFcfa(order.discountXof)}</span>
              </div>
            )}
            <div className="flex justify-between text-base font-extrabold text-[var(--rm-ink)] pt-1">
              <span>{t('storefrontTracking.totalTtc')}</span>
              <span className="tabular-nums">{formatFcfa(order.totalXof)}</span>
            </div>
          </div>

          {remaining > 0 && order.status !== 'CANCELLED' ? (
            <div className="pt-3 border-t border-[var(--rm-border)] space-y-3">
              <p className="text-xs font-bold text-[var(--rm-ink)]">
                {t('storefrontTracking.payOnlineTitle', { amount: formatFcfa(remaining) })}
              </p>
              <div className="grid grid-cols-2 gap-2">
                {(
                  [
                    { id: 'WAVE', label: t('storefrontTracking.methodWave') },
                    { id: 'ORANGE_MONEY', label: t('storefrontTracking.methodOrange') },
                    { id: 'MTN_MOMO', label: t('storefrontTracking.methodMtn') },
                    { id: 'CARD', label: t('storefrontTracking.methodCard') },
                  ] as const
                ).map((m) => (
                  <button
                    key={m.id}
                    type="button"
                    onClick={() => setPayMethod(m.id)}
                    className={`px-3 py-2 rounded-xl border text-xs font-semibold flex items-center justify-center gap-1.5 cursor-pointer ${
                      payMethod === m.id
                        ? 'border-[#1F6F5C] bg-[#1F6F5C]/12 text-[#1F6F5C] dark:text-[#56C0A6]'
                        : 'border-[var(--rm-border)] bg-[var(--rm-surface-muted)]'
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
              <button
                type="button"
                disabled={paying}
                onClick={handlePayNow}
                className="w-full h-11 rounded-xl bg-[#2E8A73] text-white text-xs font-bold cursor-pointer disabled:opacity-50"
              >
                {paying
                  ? t('storefrontTracking.validating')
                  : t('storefrontTracking.payNow', { amount: formatFcfa(remaining) })}
              </button>
            </div>
          ) : (
            <div className="p-3 rounded-xl bg-[#2E8A73]/10 border border-[#2E8A73]/30 text-xs text-[#2E8A73] dark:text-[#56C0A6] space-y-1">
              <div className="flex items-center gap-2 font-bold">
                <CheckCircle2 className="w-4 h-4" />
                <span>{t('storefrontTracking.paidOnline')}</span>
              </div>
              {order.loyaltyPointsEarned > 0 && (
                <p className="flex items-center gap-1 pl-6 font-semibold">
                  <Gift className="w-3.5 h-3.5" />
                  {t('storefrontTracking.loyaltyEarned', { points: order.loyaltyPointsEarned })}
                </p>
              )}
            </div>
          )}
        </section>

        {(order.canReview || order.review) && (
          <section className="bg-[var(--rm-surface)] rounded-2xl border border-[var(--rm-border)] p-5 space-y-3">
            <h3 className="text-sm font-bold text-[var(--rm-ink)] flex items-center gap-2">
              <Star className="w-4 h-4 text-[#1F6F5C] dark:text-[#56C0A6] fill-[#1F6F5C]" />
              <span>{t('storefrontTracking.reviewTitle')}</span>
            </h3>
            {order.review ? (
              <div className="space-y-2 text-xs">
                <p className="font-bold text-[#1F6F5C] dark:text-[#56C0A6] tabular-nums">
                  {t('storefrontTracking.overallRating', { rating: order.review.rating })}
                </p>
                <div className="flex flex-wrap gap-3 text-[11px] text-[var(--rm-ink-muted)] tabular-nums">
                  <span>{t('storefrontTracking.serviceRating', { rating: order.review.serviceRating ?? order.review.rating })}</span>
                  <span>{t('storefrontTracking.foodRating', { rating: order.review.foodRating ?? order.review.rating })}</span>
                  <span>{t('storefrontTracking.speedRating', { rating: order.review.speedRating ?? order.review.rating })}</span>
                  {order.review.waiterName && (
                    <span>{t('storefrontTracking.waiterRating', { name: order.review.waiterName })}</span>
                  )}
                </div>
                {order.review.comment && (
                  <p className="italic text-[var(--rm-ink-muted)]">
                    « {order.review.comment} »
                  </p>
                )}
                {order.review.reply && (
                  <div className="p-3 rounded-xl bg-[var(--rm-surface-muted)] text-[var(--rm-ink)]">
                    <span className="font-bold">{t('storefrontTracking.replyPrefix')}</span>
                    {order.review.reply}
                  </div>
                )}
              </div>
            ) : (
              <ServiceRatingForm
                allowWaiterInput={false}
                submitting={submittingReview}
                submitLabel={t('storefrontTracking.reviewSubmit')}
                testIdPrefix="storefront-review"
                onSubmit={handleSubmitReview}
              />
            )}
          </section>
        )}
      </main>
    </div>
  );
}
