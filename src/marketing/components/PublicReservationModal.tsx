import React, { useCallback, useEffect, useMemo, useState } from 'react';
import { useTranslation } from 'react-i18next';
import {
  CalendarCheck,
  CheckCircle2,
  Clock,
  CreditCard,
  ExternalLink,
  MapPin,
  Phone,
  RefreshCw,
  Search,
  ShieldCheck,
  Smartphone,
  Star,
  Store,
  Users,
  X,
} from 'lucide-react';
import type { PublicReservationRestaurant } from '../../types';
import { getCsrfCookieToken } from '../../services/api';
import { sanitizeExternalHref } from '../../utils/safeUrl';
import {
  formatDateTimeFr,
  formatFcfa,
  parseIntInput,
  preventDecimalKeyDown,
} from '../../utils/format';

async function fetchWithCsrf(url: string, init: RequestInit): Promise<Response> {
  const buildHeaders = (csrfToken: string | null): HeadersInit => ({
    ...(init.headers as Record<string, string> | undefined),
    'X-CSRF-Token': csrfToken || '',
  });
  const csrfBefore = getCsrfCookieToken();
  const res = await fetch(url, {
    ...init,
    credentials: 'include',
    headers: buildHeaders(csrfBefore),
  });
  if (res.status === 403 && !csrfBefore) {
    const bootstrapped = getCsrfCookieToken();
    if (bootstrapped) {
      return fetch(url, {
        ...init,
        credentials: 'include',
        headers: buildHeaders(bootstrapped),
      });
    }
  }
  return res;
}

interface PublicReservationModalProps {
  open: boolean;
  onClose: () => void;
}

interface ReservationReceipt {
  id: string;
  customerName: string;
  customerPhone: string;
  customerEmail: string;
  partySize: number;
  reservedAt: string;
  depositRequiredXof: number;
  depositPaidXof: number;
  depositPaymentMethod: string;
  depositPaymentRef: string;
  restaurant: {
    id: string;
    name: string;
    slug: string;
    city: string;
    address: string;
    phone: string;
    openingHours: string;
  };
}

type DepositMethod = 'WAVE' | 'ORANGE_MONEY' | 'MTN_MOMO' | 'CARD';

function getDefaultDateTimeLocal(): string {
  const dt = new Date(Date.now() + 3 * 3600 * 1000);
  const pad = (n: number) => String(n).padStart(2, '0');
  return `${dt.getFullYear()}-${pad(dt.getMonth() + 1)}-${pad(dt.getDate())}T${pad(dt.getHours())}:${pad(dt.getMinutes())}`;
}

export function PublicReservationModal({
  open,
  onClose,
}: PublicReservationModalProps) {
  const { t } = useTranslation();
  const [restaurants, setRestaurants] = useState<PublicReservationRestaurant[]>([]);
  const [loadingList, setLoadingList] = useState(false);
  const [listError, setListError] = useState('');
  const [searchQuery, setSearchQuery] = useState('');
  const [selectedId, setSelectedId] = useState<string>('');

  const [customerName, setCustomerName] = useState('');
  const [customerPhone, setCustomerPhone] = useState('');
  const [customerEmail, setCustomerEmail] = useState('');
  const [partySize, setPartySize] = useState(2);
  const [reservedAt, setReservedAt] = useState(getDefaultDateTimeLocal);
  const [notes, setNotes] = useState('');
  const [acceptedConditions, setAcceptedConditions] = useState(false);

  const [paymentMethod, setPaymentMethod] = useState<DepositMethod>('WAVE');
  const [paymentPhone, setPaymentPhone] = useState('');
  const [submitting, setSubmitting] = useState(false);
  const [confirmingPayment, setConfirmingPayment] = useState(false);
  const [submitError, setSubmitError] = useState('');
  const [pendingCheckout, setPendingCheckout] = useState<{
    reservationId: string;
    reservationToken: string;
    checkoutUrl: string | null;
    simulated: boolean;
    depositRequiredXof: number;
    paymentMethod: string;
    restaurantName: string;
    customerName: string;
    reservedAt: string;
    partySize: number;
  } | null>(null);
  const [receipt, setReceipt] = useState<ReservationReceipt | null>(null);

  const loadRestaurants = useCallback(async () => {
    setLoadingList(true);
    setListError('');
    try {
      const res = await fetch('/api/public/reservations/restaurants');
      const json = (await res.json().catch(() => ({}))) as {
        restaurants?: PublicReservationRestaurant[];
        error?: string;
      };
      if (!res.ok) {
        throw new Error(json.error || t('publicReservation.loadError'));
      }
      const list = json.restaurants || [];
      setRestaurants(list);
      setSelectedId((prev) =>
        prev && list.some((r) => r.id === prev) ? prev : list[0]?.id || '',
      );
    } catch (err) {
      setListError(
        err instanceof Error
          ? err.message
          : t('publicReservation.loadNetworkError'),
      );
    } finally {
      setLoadingList(false);
    }
  }, [t]);

  useEffect(() => {
    if (!open) return;
    void loadRestaurants();
  }, [open, loadRestaurants]);

  useEffect(() => {
    if (!open) return;
    const onKeyDown = (e: KeyboardEvent) => {
      if (e.key === 'Escape') onClose();
    };
    window.addEventListener('keydown', onKeyDown);
    return () => window.removeEventListener('keydown', onKeyDown);
  }, [open, onClose]);

  const filteredRestaurants = useMemo(() => {
    const q = searchQuery.trim().toLowerCase();
    if (!q) return restaurants;
    return restaurants.filter(
      (r) =>
        r.name.toLowerCase().includes(q) ||
        r.city.toLowerCase().includes(q) ||
        r.address.toLowerCase().includes(q),
    );
  }, [restaurants, searchQuery]);

  const selectedRestaurant = useMemo(
    () => restaurants.find((r) => r.id === selectedId) || null,
    [restaurants, selectedId],
  );

  const handleSelectRestaurant = (id: string) => {
    setSelectedId(id);
    setAcceptedConditions(false);
    setSubmitError('');
  };

  const handleResetAndClose = () => {
    setPendingCheckout(null);
    setReceipt(null);
    setSubmitError('');
    onClose();
  };

  const handleStartNew = () => {
    setPendingCheckout(null);
    setReceipt(null);
    setAcceptedConditions(false);
    setNotes('');
    setSubmitError('');
    setReservedAt(getDefaultDateTimeLocal());
  };

  const handleConfirmPendingDeposit = useCallback(
    async (silent = false) => {
      if (!pendingCheckout) return;
      if (!silent) {
        setConfirmingPayment(true);
        setSubmitError('');
      }
      try {
        const res = await fetchWithCsrf(
          `/api/public/reservations/${encodeURIComponent(pendingCheckout.reservationId)}/confirm-deposit`,
          {
            method: 'POST',
            headers: {
              'Content-Type': 'application/json',
              'X-Reservation-Tracking-Token': pendingCheckout.reservationToken,
            },
            body: JSON.stringify({
              reservationToken: pendingCheckout.reservationToken,
            }),
          },
        );
        const json = (await res.json().catch(() => ({}))) as {
          error?: string;
          completed?: boolean;
          providerMessage?: string;
          reservation?: ReservationReceipt;
          restaurant?: ReservationReceipt['restaurant'];
        };
        if (!res.ok) {
          throw new Error(json.error || t('publicReservation.confirmError'));
        }
        if (json.completed && json.reservation && json.restaurant) {
          setReceipt({
            ...json.reservation,
            restaurant: json.restaurant,
          });
          setPendingCheckout(null);
        } else if (!silent) {
          setSubmitError(
            json.providerMessage || t('publicReservation.paymentStillPending'),
          );
        }
      } catch (err) {
        if (!silent) {
          setSubmitError(
            err instanceof Error
              ? err.message
              : t('publicReservation.verifyError'),
          );
        }
      } finally {
        if (!silent) {
          setConfirmingPayment(false);
        }
      }
    },
    [pendingCheckout, t],
  );

  useEffect(() => {
    if (!open || !pendingCheckout || pendingCheckout.simulated) return;
    const timer = window.setInterval(async () => {
      try {
        const res = await fetch(
          `/api/public/reservations/${encodeURIComponent(pendingCheckout.reservationId)}/status`,
          {
            headers: {
              'X-Reservation-Tracking-Token': pendingCheckout.reservationToken,
            },
          },
        );
        if (!res.ok) return;
        const json = (await res.json().catch(() => ({}))) as {
          reservation?: ReservationReceipt & { depositStatus?: string };
          restaurant?: ReservationReceipt['restaurant'];
        };
        if (
          json.reservation &&
          json.restaurant &&
          (json.reservation.depositStatus === 'PAID' ||
            json.reservation.depositPaidXof > 0)
        ) {
          setReceipt({
            ...json.reservation,
            restaurant: json.restaurant,
          });
          setPendingCheckout(null);
        }
      } catch {
        // Ignore transient poll failure
      }
    }, 4000);
    return () => window.clearInterval(timer);
  }, [open, pendingCheckout]);

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!selectedRestaurant) {
      setSubmitError(t('publicReservation.errChooseRestaurant'));
      return;
    }
    setSubmitError('');

    if (customerName.trim().length < 2) {
      setSubmitError(t('publicReservation.errName'));
      return;
    }
    if (customerPhone.replace(/[^\d]/g, '').length < 6) {
      setSubmitError(t('publicReservation.errPhone'));
      return;
    }
    if (!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(customerEmail.trim())) {
      setSubmitError(t('publicReservation.errEmail'));
      return;
    }
    if (!acceptedConditions) {
      setSubmitError(t('publicReservation.errConditions'));
      return;
    }
    const effectivePayPhone = paymentPhone.trim() || customerPhone.trim();
    const requiresDeposit = selectedRestaurant.reservationDepositXof > 0;
    if (
      requiresDeposit &&
      paymentMethod !== 'CARD' &&
      effectivePayPhone.replace(/[^\d]/g, '').length < 6
    ) {
      setSubmitError(t('publicReservation.errMobileMoneyPhone'));
      return;
    }

    setSubmitting(true);
    try {
      const parsedDate = new Date(reservedAt);
      if (Number.isNaN(parsedDate.getTime())) {
        throw new Error(t('publicReservation.errDateTime'));
      }

      if (!requiresDeposit) {
        const res = await fetchWithCsrf('/api/public/reservations', {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({
            restaurantId: selectedRestaurant.id,
            customerName: customerName.trim(),
            customerPhone: customerPhone.trim(),
            customerEmail: customerEmail.trim(),
            partySize,
            reservedAt: parsedDate.toISOString(),
            notes: notes.trim(),
            acceptedConditions,
          }),
        });
        const json = (await res.json().catch(() => ({}))) as {
          error?: string;
          reservation?: ReservationReceipt;
          restaurant?: ReservationReceipt['restaurant'];
        };
        if (!res.ok || !json.reservation || !json.restaurant) {
          throw new Error(json.error || t('publicReservation.errFinalize'));
        }
        setReceipt({
          ...json.reservation,
          restaurant: json.restaurant,
        });
        return;
      }

      const res = await fetchWithCsrf('/api/public/reservations/checkout', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          restaurantId: selectedRestaurant.id,
          customerName: customerName.trim(),
          customerPhone: customerPhone.trim(),
          customerEmail: customerEmail.trim(),
          partySize,
          reservedAt: parsedDate.toISOString(),
          notes: notes.trim(),
          acceptedConditions,
          paymentMethod,
          paymentPhone:
            paymentMethod !== 'CARD' ? effectivePayPhone : undefined,
        }),
      });

      const json = (await res.json().catch(() => ({}))) as {
        error?: string;
        requiresPayment?: boolean;
        simulated?: boolean;
        checkoutUrl?: string | null;
        reservationToken?: string;
        reservation?: ReservationReceipt & { depositStatus?: string };
        restaurant?: ReservationReceipt['restaurant'];
      };

      if (!res.ok || !json.reservation || !json.restaurant) {
        throw new Error(json.error || t('publicReservation.errInitDeposit'));
      }

      if (json.requiresPayment === false || json.reservation.depositStatus === 'PAID') {
        setReceipt({
          ...json.reservation,
          restaurant: json.restaurant,
        });
        return;
      }

      if (!json.reservationToken) {
        throw new Error(t('publicReservation.errMissingToken'));
      }

      setPendingCheckout({
        reservationId: json.reservation.id,
        reservationToken: json.reservationToken,
        checkoutUrl: json.checkoutUrl || null,
        simulated: Boolean(json.simulated),
        depositRequiredXof: json.reservation.depositRequiredXof,
        paymentMethod,
        restaurantName: json.restaurant.name,
        customerName: json.reservation.customerName,
        reservedAt: json.reservation.reservedAt,
        partySize: json.reservation.partySize,
      });
    } catch (err) {
      setSubmitError(
        err instanceof Error
          ? err.message
          : t('publicReservation.errSubmitGeneric'),
      );
    } finally {
      setSubmitting(false);
    }
  };

  if (!open) return null;

  const depositXof = selectedRestaurant?.reservationDepositXof ?? 0;

  return (
    <div
      className="fixed inset-0 z-50 flex items-center justify-center p-3 sm:p-5 bg-[#1D2623]/65 backdrop-blur-xs"
      role="dialog"
      aria-modal="true"
      aria-labelledby="public-reservation-title"
      data-testid="public-reservation-modal"
      onClick={(e) => {
        if (e.target === e.currentTarget) handleResetAndClose();
      }}
    >
      <div className="w-full max-w-5xl max-h-[92vh] bg-white rounded-2xl border border-slate-200 shadow-2xl flex flex-col overflow-hidden">
        {/* Header */}
        <div className="px-5 sm:px-7 py-4 border-b border-slate-200 bg-[#1D2623] text-white flex items-center justify-between gap-4 shrink-0">
          <div className="flex items-center gap-3 min-w-0">
            <div className="w-10 h-10 rounded-xl bg-[#1F6F5C] text-white flex items-center justify-center shrink-0">
              <CalendarCheck className="w-5 h-5" />
            </div>
            <div className="min-w-0">
              <h2
                id="public-reservation-title"
                className="text-base sm:text-lg font-bold tracking-tight truncate"
              >
                {t('publicReservation.title')}
              </h2>
              <p className="text-xs text-slate-300 truncate">
                {t('publicReservation.subtitle')}
              </p>
            </div>
          </div>
          <button
            type="button"
            onClick={handleResetAndClose}
            className="p-2 rounded-lg text-slate-300 hover:text-white hover:bg-white/10 transition-colors cursor-pointer shrink-0"
            aria-label={t('publicReservation.closeAria')}
          >
            <X className="w-5 h-5" />
          </button>
        </div>

        {/* Body */}
        <div className="flex-1 overflow-y-auto p-5 sm:p-7 bg-[#F5F5F1]">
          {receipt ? (
            <div
              className="max-w-2xl mx-auto bg-white rounded-2xl border border-slate-200 p-6 sm:p-8 space-y-6"
              data-testid="public-reservation-receipt"
            >
              <div className="flex items-start gap-4">
                <div className="w-12 h-12 rounded-xl bg-[#2E8A73]/15 text-[#2E8A73] flex items-center justify-center shrink-0">
                  <CheckCircle2 className="w-7 h-7" />
                </div>
                <div>
                  <p className="text-xs font-bold uppercase tracking-wider text-[#2E8A73]">
                    {t('publicReservation.confirmedBadge')}
                  </p>
                  <h3 className="text-xl font-extrabold text-[#1D2623] mt-0.5">
                    {t('publicReservation.confirmedHeading', { name: receipt.customerName })}
                  </h3>
                  <p className="text-xs text-[#5B6662] mt-1 font-mono">
                    {t('publicReservation.refLine', { id: receipt.id })}
                    {receipt.depositPaymentRef
                      ? t('publicReservation.receiptSuffix', { ref: receipt.depositPaymentRef })
                      : ''}
                  </p>
                </div>
              </div>

              <div className="grid grid-cols-1 sm:grid-cols-2 gap-4 p-4 rounded-xl bg-[#F5F5F1] border border-slate-200 text-sm">
                <div>
                  <p className="text-xs font-semibold text-[#5B6662]">
                    {t('publicReservation.venueLabel')}
                  </p>
                  <p className="font-bold text-[#1D2623] mt-0.5">
                    {receipt.restaurant.name}
                  </p>
                  <p className="text-xs text-[#5B6662] mt-0.5">
                    {receipt.restaurant.address}
                    {receipt.restaurant.city ? `, ${receipt.restaurant.city}` : ''}
                  </p>
                  {receipt.restaurant.phone && (
                    <p className="text-xs text-[#5B6662] mt-0.5 font-mono">
                      {receipt.restaurant.phone}
                    </p>
                  )}
                </div>
                <div>
                  <p className="text-xs font-semibold text-[#5B6662]">
                    {t('publicReservation.visitDetailsLabel')}
                  </p>
                  <p className="font-bold text-[#1D2623] mt-0.5 tabular-nums">
                    {formatDateTimeFr(receipt.reservedAt)}
                  </p>
                  <p className="text-xs text-[#1D2623] mt-0.5 tabular-nums">
                    {t(
                      receipt.partySize > 1
                        ? 'publicReservation.personMany'
                        : 'publicReservation.personOne',
                      { count: receipt.partySize },
                    )}
                  </p>
                  <p className="text-xs text-[#5B6662] mt-0.5">
                    {t('publicReservation.contactLine', {
                      phone: receipt.customerPhone,
                      email: receipt.customerEmail,
                    })}
                  </p>
                </div>
              </div>

              <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3 p-4 rounded-xl border border-[#2E8A73]/30 bg-[#2E8A73]/5">
                <div>
                  <p className="text-xs font-semibold text-[#1D2623]">
                    {t('publicReservation.baseDepositPaid')}
                  </p>
                  <p className="text-xs text-[#5B6662]">
                    {receipt.depositPaidXof > 0
                      ? t('publicReservation.paidByConditions', {
                          method: receipt.depositPaymentMethod,
                        })
                      : t('publicReservation.noDepositConditions')}
                  </p>
                </div>
                <p className="text-lg font-extrabold text-[#2E8A73] tabular-nums">
                  {receipt.depositPaidXof > 0
                    ? formatFcfa(receipt.depositPaidXof)
                    : t('publicReservation.confirmedWord')}
                </p>
              </div>

              <div className="flex flex-wrap items-center justify-end gap-3 pt-2">
                <button
                  type="button"
                  onClick={handleStartNew}
                  className="px-4 py-2.5 rounded-lg border border-slate-300 bg-white hover:bg-slate-50 text-[#1D2623] text-xs font-semibold cursor-pointer"
                >
                  {t('publicReservation.newReservation')}
                </button>
                <button
                  type="button"
                  onClick={handleResetAndClose}
                  className="px-5 py-2.5 rounded-lg bg-[#1F6F5C] hover:bg-[#185849] text-white text-xs font-semibold cursor-pointer"
                >
                  {t('publicReservation.close')}
                </button>
              </div>
            </div>
          ) : pendingCheckout ? (
            <div
              className="max-w-xl mx-auto bg-white rounded-2xl border border-slate-200 p-6 sm:p-8 space-y-5"
              data-testid="public-reservation-payment-step"
            >
              <div className="flex items-start gap-3">
                <div className="w-11 h-11 rounded-xl bg-[#1F6F5C]/15 text-[#1F6F5C] flex items-center justify-center shrink-0">
                  <ShieldCheck className="w-6 h-6" />
                </div>
                <div>
                  <p className="text-[11px] font-bold uppercase tracking-wider text-[#1F6F5C]">
                    {t('publicReservation.finalStepBadge')}
                  </p>
                  <h3 className="text-lg font-extrabold text-[#1D2623] mt-0.5">
                    {t('publicReservation.finalStepHeading')}
                  </h3>
                  <p className="text-xs text-[#5B6662] mt-1">
                    {t('publicReservation.finalStepDesc', {
                      name: pendingCheckout.restaurantName,
                    })}
                  </p>
                </div>
              </div>

              <div className="rounded-xl bg-[#F5F5F1] border border-slate-200 p-4 space-y-2 text-xs">
                <div className="flex justify-between gap-2">
                  <span className="text-[#5B6662]">{t('publicReservation.caseRef')}</span>
                  <span className="font-mono font-bold text-[#1D2623]">
                    {pendingCheckout.reservationId}
                  </span>
                </div>
                <div className="flex justify-between gap-2">
                  <span className="text-[#5B6662]">{t('publicReservation.customerCovers')}</span>
                  <span className="font-semibold text-[#1D2623] tabular-nums">
                    {t('publicReservation.coversValue', {
                      name: pendingCheckout.customerName,
                      count: pendingCheckout.partySize,
                    })}
                  </span>
                </div>
                <div className="flex justify-between gap-2">
                  <span className="text-[#5B6662]">{t('publicReservation.dateTime')}</span>
                  <span className="font-semibold text-[#1D2623] tabular-nums">
                    {formatDateTimeFr(pendingCheckout.reservedAt)}
                  </span>
                </div>
                <div className="flex justify-between gap-2 pt-2 border-t border-slate-200">
                  <span className="font-bold text-[#1D2623]">
                    {t('publicReservation.depositToPay', {
                      method: pendingCheckout.paymentMethod,
                    })}
                  </span>
                  <span className="text-base font-extrabold text-[#1F6F5C] tabular-nums">
                    {formatFcfa(pendingCheckout.depositRequiredXof)}
                  </span>
                </div>
              </div>

              {(() => {
                const safeCheckoutUrl = sanitizeExternalHref(pendingCheckout.checkoutUrl);
                return safeCheckoutUrl ? (
                  <div className="space-y-3">
                    <a
                      href={safeCheckoutUrl}
                      target="_blank"
                      rel="noopener noreferrer"
                      className="w-full inline-flex items-center justify-center gap-2 px-5 py-3 rounded-xl bg-[#1D2623] hover:bg-[#1f2e42] text-white text-xs sm:text-sm font-bold transition-colors"
                    >
                      <ExternalLink className="w-4 h-4" />
                      <span>{t('publicReservation.openSecurePay')}</span>
                    </a>
                    <p className="text-[11px] text-[#5B6662] text-center">
                      {t('publicReservation.autoConfirmHint')}
                    </p>
                  </div>
                ) : (
                  <div className="rounded-xl border border-amber-200 bg-amber-50 p-3.5 text-xs text-amber-800">
                    {t('publicReservation.sandboxNotice')}
                  </div>
                );
              })()}

              {submitError && (
                <div
                  role="alert"
                  className="p-3 rounded-lg bg-red-50 border border-red-200 text-xs font-medium text-red-700"
                >
                  {submitError}
                </div>
              )}

              <div className="flex flex-wrap items-center justify-between gap-3 pt-2 border-t border-slate-100">
                <button
                  type="button"
                  onClick={() => {
                    setPendingCheckout(null);
                    setSubmitError('');
                  }}
                  className="px-4 py-2.5 rounded-lg border border-slate-300 text-xs font-semibold text-[#5B6662] hover:text-[#1D2623] cursor-pointer"
                >
                  {t('publicReservation.editRequest')}
                </button>
                <button
                  type="button"
                  disabled={confirmingPayment}
                  onClick={() => void handleConfirmPendingDeposit(false)}
                  data-testid="confirm-public-reservation-deposit-btn"
                  className="inline-flex items-center gap-2 px-5 py-2.5 rounded-lg bg-[#2E8A73] hover:bg-[#23725E] disabled:opacity-50 text-white text-xs sm:text-sm font-bold cursor-pointer"
                >
                  <RefreshCw
                    className={`w-4 h-4 ${confirmingPayment ? 'animate-spin' : ''}`}
                  />
                  <span>
                    {confirmingPayment
                      ? t('publicReservation.verifyingServer')
                      : pendingCheckout.simulated
                        ? t('publicReservation.confirmSandbox')
                        : t('publicReservation.verifyAndConfirm')}
                  </span>
                </button>
              </div>
            </div>
          ) : (
            <div className="grid grid-cols-1 lg:grid-cols-12 gap-6">
              {/* Left Column: Restaurant Picker */}
              <div className="lg:col-span-5 flex flex-col gap-3">
                <div className="bg-white rounded-xl border border-slate-200 p-4 space-y-3">
                  <div className="flex items-center justify-between gap-2">
                    <h3 className="text-sm font-bold text-[#1D2623] flex items-center gap-2">
                      <Store className="w-4 h-4 text-[#1F6F5C]" />
                      <span>{t('publicReservation.step1Title')}</span>
                    </h3>
                    <span className="text-xs text-[#5B6662] tabular-nums">
                      {t(
                        filteredRestaurants.length > 1
                          ? 'publicReservation.availMany'
                          : 'publicReservation.availOne',
                        { count: filteredRestaurants.length },
                      )}
                    </span>
                  </div>

                  <div className="relative">
                    <Search className="w-4 h-4 text-[#5B6662] absolute left-3 top-1/2 -translate-y-1/2" />
                    <input
                      type="text"
                      value={searchQuery}
                      onChange={(e) => setSearchQuery(e.target.value)}
                      placeholder={t('publicReservation.searchPlaceholder')}
                      className="w-full pl-9 pr-3 py-2 rounded-lg border border-slate-300 text-xs text-[#1D2623] placeholder:text-slate-400 focus:outline-none focus:border-[#1F6F5C]"
                    />
                  </div>
                </div>

                {loadingList ? (
                  <div className="bg-white rounded-xl border border-slate-200 p-6 text-center text-xs text-[#5B6662]">
                    {t('publicReservation.loadingRestaurants')}
                  </div>
                ) : listError ? (
                  <div className="bg-white rounded-xl border border-red-200 p-4 text-xs text-red-700 space-y-2">
                    <p>{listError}</p>
                    <button
                      type="button"
                      onClick={() => void loadRestaurants()}
                      className="font-semibold underline cursor-pointer"
                    >
                      {t('publicReservation.retry')}
                    </button>
                  </div>
                ) : filteredRestaurants.length === 0 ? (
                  <div className="bg-white rounded-xl border border-slate-200 p-6 text-center text-xs text-[#5B6662]">
                    {t('publicReservation.noMatch')}
                  </div>
                ) : (
                  <div className="space-y-2.5 max-h-[52vh] overflow-y-auto pr-1">
                    {filteredRestaurants.map((r) => {
                      const active = r.id === selectedId;
                      return (
                        <button
                          key={r.id}
                          type="button"
                          onClick={() => handleSelectRestaurant(r.id)}
                          data-testid={`reservation-restaurant-${r.slug}`}
                          className={`w-full text-left rounded-xl border p-4 transition-all cursor-pointer ${
                            active
                              ? 'bg-white border-[#1F6F5C] ring-2 ring-[#1F6F5C]/20'
                              : 'bg-white border-slate-200 hover:border-slate-300'
                          }`}
                        >
                          <div className="flex items-start justify-between gap-3">
                            <div className="min-w-0">
                              <p className="text-sm font-bold text-[#1D2623] truncate">
                                {r.name}
                              </p>
                              <p className="text-xs text-[#5B6662] mt-0.5 flex items-center gap-1">
                                <MapPin className="w-3.5 h-3.5 shrink-0 text-[#1F6F5C]" />
                                <span className="truncate">
                                  {r.city}
                                  {r.address ? ` · ${r.address}` : ''}
                                </span>
                              </p>
                            </div>
                            <div className="text-right shrink-0">
                              <span className="block text-[10px] font-semibold uppercase tracking-wide text-[#5B6662]">
                                {t('publicReservation.requiredAmountLabel')}
                              </span>
                              <span className="text-sm font-extrabold text-[#1D2623] tabular-nums">
                                {r.reservationDepositXof > 0
                                  ? formatFcfa(r.reservationDepositXof)
                                  : t('publicReservation.free')}
                              </span>
                            </div>
                          </div>

                          <div className="mt-2.5 pt-2.5 border-t border-slate-100 flex flex-wrap items-center gap-x-3 gap-y-1 text-[11px] text-[#5B6662]">
                            <span className="inline-flex items-center gap-1">
                              <Clock className="w-3 h-3" />
                              {r.openingHours}
                            </span>
                            {r.tablesCount > 0 && (
                              <>
                                <span aria-hidden="true">·</span>
                                <span className="tabular-nums">
                                  {t('publicReservation.tablesCount', { count: r.tablesCount })}
                                </span>
                              </>
                            )}
                            {r.reviewsCount > 0 && (
                              <>
                                <span aria-hidden="true">·</span>
                                <span className="inline-flex items-center gap-1 text-[#1D2623] font-semibold tabular-nums">
                                  <Star className="w-3 h-3 text-[#1F6F5C] fill-[#1F6F5C]" />
                                  {r.avgRating.toFixed(1)} ({r.reviewsCount})
                                </span>
                              </>
                            )}
                          </div>

                          {r.reservationConditions && (
                            <p className="mt-2 text-[11px] text-[#5B6662] line-clamp-2">
                              {r.reservationConditions}
                            </p>
                          )}
                        </button>
                      );
                    })}
                  </div>
                )}
              </div>

              {/* Right Column: Customer Contact Form + Conditions + Base Deposit Payment */}
              <form
                onSubmit={handleSubmit}
                className="lg:col-span-7 bg-white rounded-xl border border-slate-200 p-5 sm:p-6 space-y-5"
              >
                <div className="flex flex-wrap items-center justify-between gap-2 pb-3 border-b border-slate-100">
                  <div>
                    <h3 className="text-sm font-bold text-[#1D2623]">
                      {t('publicReservation.step2Title')}
                    </h3>
                    <p className="text-xs text-[#5B6662] mt-0.5">
                      {selectedRestaurant
                        ? t('publicReservation.forRestaurant', {
                            name: selectedRestaurant.name,
                            city: selectedRestaurant.city,
                          })
                        : t('publicReservation.selectLeftPrompt')}
                    </p>
                  </div>
                  {selectedRestaurant && (
                    <div className="text-right">
                      <p className="text-[11px] text-[#5B6662]">
                        {t('publicReservation.baseDepositRequired')}
                      </p>
                      <p className="text-base font-extrabold text-[#1F6F5C] tabular-nums">
                        {depositXof > 0 ? formatFcfa(depositXof) : t('publicReservation.noDeposit')}
                      </p>
                    </div>
                  )}
                </div>

                {/* Contact fields */}
                <div className="grid grid-cols-1 sm:grid-cols-2 gap-3.5">
                  <div className="sm:col-span-2">
                    <label className="block text-xs font-semibold text-[#1D2623] mb-1">
                      {t('publicReservation.fullNameLabel')}
                    </label>
                    <input
                      type="text"
                      required
                      value={customerName}
                      onChange={(e) => setCustomerName(e.target.value)}
                      placeholder={t('publicReservation.fullNamePlaceholder')}
                      className="w-full px-3 py-2 rounded-lg border border-slate-300 text-sm text-[#1D2623] focus:outline-none focus:border-[#1F6F5C]"
                    />
                  </div>
                  <div>
                    <label className="block text-xs font-semibold text-[#1D2623] mb-1">
                      {t('publicReservation.phoneLabel')}
                    </label>
                    <input
                      type="tel"
                      required
                      value={customerPhone}
                      onChange={(e) => setCustomerPhone(e.target.value)}
                      placeholder="+225 07 00 00 00 00"
                      className="w-full px-3 py-2 rounded-lg border border-slate-300 text-sm text-[#1D2623] focus:outline-none focus:border-[#1F6F5C]"
                    />
                  </div>
                  <div>
                    <label className="block text-xs font-semibold text-[#1D2623] mb-1">
                      {t('publicReservation.emailLabel')}
                    </label>
                    <input
                      type="email"
                      required
                      value={customerEmail}
                      onChange={(e) => setCustomerEmail(e.target.value)}
                      placeholder={t('publicReservation.emailPlaceholder')}
                      className="w-full px-3 py-2 rounded-lg border border-slate-300 text-sm text-[#1D2623] focus:outline-none focus:border-[#1F6F5C]"
                    />
                  </div>
                  <div>
                    <label className="block text-xs font-semibold text-[#1D2623] mb-1">
                      {t('publicReservation.dateTimeLabel')}
                    </label>
                    <input
                      type="datetime-local"
                      required
                      value={reservedAt}
                      onChange={(e) => setReservedAt(e.target.value)}
                      className="w-full px-3 py-2 rounded-lg border border-slate-300 text-sm text-[#1D2623] focus:outline-none focus:border-[#1F6F5C]"
                    />
                  </div>
                  <div>
                    <label className="block text-xs font-semibold text-[#1D2623] mb-1">
                      {t('publicReservation.partySizeLabel')}
                    </label>
                    <div className="relative">
                      <Users className="w-4 h-4 text-[#5B6662] absolute left-3 top-1/2 -translate-y-1/2" />
                      <input
                        type="number"
                        inputMode="numeric"
                        step={1}
                        min={1}
                        max={50}
                        required
                        value={partySize}
                        onKeyDown={(e) => preventDecimalKeyDown(e)}
                        onChange={(e) =>
                          setPartySize(parseIntInput(e.target.value, 1, 1, 50))
                        }
                        className="w-full pl-9 pr-3 py-2 rounded-lg border border-slate-300 text-sm text-[#1D2623] tabular-nums focus:outline-none focus:border-[#1F6F5C]"
                      />
                    </div>
                  </div>
                  <div className="sm:col-span-2">
                    <label className="block text-xs font-semibold text-[#1D2623] mb-1">
                      {t('publicReservation.notesLabel')}
                    </label>
                    <input
                      type="text"
                      value={notes}
                      onChange={(e) => setNotes(e.target.value)}
                      placeholder={t('publicReservation.notesPlaceholder')}
                      className="w-full px-3 py-2 rounded-lg border border-slate-300 text-sm text-[#1D2623] focus:outline-none focus:border-[#1F6F5C]"
                    />
                  </div>
                </div>

                {/* Restaurant conditions & required amount box */}
                {selectedRestaurant && (
                  <div className="rounded-xl border border-slate-200 bg-[#F5F5F1] p-4 space-y-3">
                    <div className="flex items-start gap-2.5">
                      <ShieldCheck className="w-4 h-4 text-[#2E8A73] shrink-0 mt-0.5" />
                      <div className="space-y-1">
                        <p className="text-xs font-bold text-[#1D2623]">
                          {t('publicReservation.conditionsTitle', { name: selectedRestaurant.name })}
                        </p>
                        <p className="text-xs text-[#5B6662] leading-relaxed">
                          {selectedRestaurant.reservationConditions ||
                            t('publicReservation.defaultConditions')}
                        </p>
                      </div>
                    </div>

                    <label className="flex items-start gap-2.5 text-xs text-[#1D2623] cursor-pointer pt-1">
                      <input
                        type="checkbox"
                        checked={acceptedConditions}
                        onChange={(e) => setAcceptedConditions(e.target.checked)}
                        className="mt-0.5"
                      />
                      <span>
                        {t('publicReservation.acceptPrefix')}
                        <strong>{selectedRestaurant.name}</strong>
                        {depositXof > 0
                          ? t('publicReservation.acceptDepositSuffix', {
                              amount: formatFcfa(depositXof),
                            })
                          : '.'}
                      </span>
                    </label>
                  </div>
                )}

                {/* Base Deposit Payment section */}
                {selectedRestaurant && depositXof > 0 && (
                  <div className="space-y-3 pt-1">
                    <div className="flex items-center justify-between">
                      <p className="text-xs font-bold text-[#1D2623]">
                        {t('publicReservation.step3Title', { amount: formatFcfa(depositXof) })}
                      </p>
                      <span className="text-[11px] text-[#5B6662]">
                        {t('publicReservation.paymentRequiredBadge')}
                      </span>
                    </div>

                    <div className="grid grid-cols-2 sm:grid-cols-4 gap-2">
                      {(
                        [
                          { id: 'WAVE', label: t('publicReservation.methodWave'), icon: Smartphone },
                          {
                            id: 'ORANGE_MONEY',
                            label: t('publicReservation.methodOrange'),
                            icon: Smartphone,
                          },
                          {
                            id: 'MTN_MOMO',
                            label: t('publicReservation.methodMtn'),
                            icon: Smartphone,
                          },
                          {
                            id: 'CARD',
                            label: t('publicReservation.methodCard'),
                            icon: CreditCard,
                          },
                        ] as const
                      ).map((m) => {
                        const Icon = m.icon;
                        const active = paymentMethod === m.id;
                        return (
                          <button
                            key={m.id}
                            type="button"
                            onClick={() => setPaymentMethod(m.id)}
                            className={`flex items-center justify-center gap-1.5 px-3 py-2 rounded-lg border text-xs font-semibold cursor-pointer transition-colors whitespace-nowrap ${
                              active
                                ? 'bg-[#1D2623] text-white border-[#1D2623]'
                                : 'bg-white text-[#1D2623] border-slate-300 hover:bg-slate-50'
                            }`}
                          >
                            <Icon className="w-3.5 h-3.5 shrink-0" />
                            <span>{m.label}</span>
                          </button>
                        );
                      })}
                    </div>

                    {paymentMethod !== 'CARD' && (
                      <div>
                        <label className="block text-[11px] font-semibold text-[#5B6662] mb-1">
                          {t('publicReservation.momoPhoneLabel')}
                        </label>
                        <div className="relative">
                          <Phone className="w-3.5 h-3.5 text-[#5B6662] absolute left-3 top-1/2 -translate-y-1/2" />
                          <input
                            type="tel"
                            value={paymentPhone}
                            onChange={(e) => setPaymentPhone(e.target.value)}
                            placeholder={
                              customerPhone || 'Ex: +225 07 00 00 00 00'
                            }
                            className="w-full pl-9 pr-3 py-2 rounded-lg border border-slate-300 text-xs text-[#1D2623] focus:outline-none focus:border-[#1F6F5C]"
                          />
                        </div>
                      </div>
                    )}
                  </div>
                )}

                {submitError && (
                  <div
                    role="alert"
                    className="p-3 rounded-lg bg-red-50 border border-red-200 text-xs font-medium text-red-700"
                  >
                    {submitError}
                  </div>
                )}

                <div className="flex flex-wrap items-center justify-between gap-3 pt-2 border-t border-slate-100">
                  <button
                    type="button"
                    onClick={handleResetAndClose}
                    className="px-4 py-2.5 rounded-lg border border-slate-300 text-xs font-semibold text-[#5B6662] hover:text-[#1D2623] cursor-pointer"
                  >
                    {t('publicReservation.cancel')}
                  </button>
                  <button
                    type="submit"
                    disabled={submitting || !selectedRestaurant}
                    data-testid="submit-public-reservation-btn"
                    className="px-6 py-2.5 rounded-lg bg-[#1F6F5C] hover:bg-[#185849] disabled:opacity-50 text-white text-xs sm:text-sm font-bold cursor-pointer whitespace-nowrap tabular-nums"
                  >
                    {submitting
                      ? t('publicReservation.submitting')
                      : depositXof > 0
                        ? t('publicReservation.submitPay', { amount: formatFcfa(depositXof) })
                        : t('publicReservation.submitFree')}
                  </button>
                </div>
              </form>
            </div>
          )}
        </div>
      </div>
    </div>
  );
}
