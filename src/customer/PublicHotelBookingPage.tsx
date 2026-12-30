import React, { useCallback, useEffect, useState } from 'react';
import { useParams } from 'react-router-dom';
import { useTranslation } from 'react-i18next';
import {
  BedDouble,
  Calendar,
  CheckCircle2,
  MapPin,
  Phone,
  Star,
  Tag,
  Users,
} from 'lucide-react';
import {
  HOTEL_BOARD_PLAN_LABELS,
  type HotelBoardPlan,
  type HotelPriceQuote,
} from '../shared/hotel';
import { formatFcfa } from '../utils/format';

interface PublicRoomType {
  id: string;
  name: string;
  code: string;
  description: string;
  baseRateXof: number;
  capacityAdults: number;
  capacityChildren: number;
  amenities: string[];
  totalRooms: number;
}

interface PublicHotelContext {
  restaurantId: string;
  slug: string;
  hotelName: string;
  city: string;
  phone: string;
  email: string;
  address: string;
  starRating: number;
  defaultCheckInTime: string;
  defaultCheckOutTime: string;
  cancellationPolicy: string;
  cityTaxPerNightXof: number;
  roomTypes: PublicRoomType[];
}

interface BookingResult {
  id: string;
  reference: string;
  roomNumber: string;
  checkInDate: string;
  checkOutDate: string;
  nightsCount: number;
  totalXof: number;
  cityTaxTotalXof: number;
  hotelName: string;
}

function addDaysIso(base: Date, days: number): string {
  const d = new Date(base);
  d.setDate(d.getDate() + days);
  return d.toISOString().slice(0, 10);
}

export function PublicHotelBookingPage() {
  const { t } = useTranslation();
  const { slug = '' } = useParams();
  const [hotel, setHotel] = useState<PublicHotelContext | null>(null);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);

  const [selectedRoomTypeId, setSelectedRoomTypeId] = useState('');
  const [checkInDate, setCheckInDate] = useState(() => addDaysIso(new Date(), 1));
  const [checkOutDate, setCheckOutDate] = useState(() => addDaysIso(new Date(), 3));
  const [boardPlan, setBoardPlan] = useState<HotelBoardPlan>('RO');
  const [adults, setAdults] = useState(2);
  const [children, setChildren] = useState(0);
  const [promoCode, setPromoCode] = useState('');
  const [guestName, setGuestName] = useState('');
  const [guestPhone, setGuestPhone] = useState('');
  const [guestEmail, setGuestEmail] = useState('');
  const [notes, setNotes] = useState('');

  const [quote, setQuote] = useState<HotelPriceQuote | null>(null);
  const [submitting, setSubmitting] = useState(false);
  const [booking, setBooking] = useState<BookingResult | null>(null);
  const [submitError, setSubmitError] = useState<string | null>(null);

  useEffect(() => {
    let active = true;
    setLoading(true);
    setError(null);
    fetch(`/api/public/hotel/${encodeURIComponent(slug)}`)
      .then(async (res) => {
        const data = await res.json();
        if (!res.ok) throw new Error(data.error || t('publicHotelBooking.notFound'));
        return data.hotel as PublicHotelContext;
      })
      .then((ctx) => {
        if (!active) return;
        setHotel(ctx);
        if (ctx.roomTypes.length > 0) {
          setSelectedRoomTypeId(ctx.roomTypes[0].id);
        }
      })
      .catch((err) => {
        if (!active) return;
        setError(err instanceof Error ? err.message : t('publicHotelBooking.loadError'));
      })
      .finally(() => {
        if (active) setLoading(false);
      });
    return () => {
      active = false;
    };
  }, [slug, t]);

  const loadQuote = useCallback(async () => {
    if (!selectedRoomTypeId || !checkInDate || !checkOutDate || checkOutDate <= checkInDate) {
      setQuote(null);
      return;
    }
    try {
      const qs = new URLSearchParams({
        roomTypeId: selectedRoomTypeId,
        checkInDate,
        checkOutDate,
      });
      if (promoCode.trim()) qs.set('promoCode', promoCode.trim().toUpperCase());
      const res = await fetch(
        `/api/public/hotel/${encodeURIComponent(slug)}/quote?${qs.toString()}`,
      );
      if (!res.ok) return;
      const data = await res.json();
      setQuote(data.quote as HotelPriceQuote);
    } catch {
      // ignore quote preview failure
    }
  }, [slug, selectedRoomTypeId, checkInDate, checkOutDate, promoCode]);

  useEffect(() => {
    const timer = window.setTimeout(() => void loadQuote(), 250);
    return () => window.clearTimeout(timer);
  }, [loadQuote]);

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    setSubmitError(null);
    if (!selectedRoomTypeId) {
      setSubmitError(t('publicHotelBooking.errSelectRoomType'));
      return;
    }
    if (checkOutDate <= checkInDate) {
      setSubmitError(t('publicHotelBooking.errDatesOrder'));
      return;
    }
    setSubmitting(true);
    try {
      const res = await fetch(`/api/public/hotel/${encodeURIComponent(slug)}/book`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          roomTypeId: selectedRoomTypeId,
          guestName,
          guestPhone,
          guestEmail,
          adults,
          children,
          checkInDate,
          checkOutDate,
          boardPlan,
          promoCode: promoCode.trim().toUpperCase(),
          notes,
        }),
      });
      const data = await res.json();
      if (!res.ok) throw new Error(data.error || t('publicHotelBooking.errBookingFailed'));
      setBooking(data.booking as BookingResult);
    } catch (err) {
      setSubmitError(err instanceof Error ? err.message : t('publicHotelBooking.errBookingGeneric'));
    } finally {
      setSubmitting(false);
    }
  };

  if (loading) {
    return (
      <div className="min-h-screen flex items-center justify-center bg-slate-50 text-slate-600 text-sm">
        {t('publicHotelBooking.loading')}
      </div>
    );
  }

  if (error || !hotel) {
    return (
      <div className="min-h-screen flex items-center justify-center bg-slate-50 p-6">
        <div className="max-w-md w-full rounded-2xl border border-slate-200 bg-white p-8 text-center space-y-2">
          <BedDouble className="w-8 h-8 mx-auto text-slate-400" />
          <h1 className="text-lg font-extrabold text-slate-900">
            {t('publicHotelBooking.unavailableTitle')}
          </h1>
          <p className="text-xs text-slate-500">
            {error || t('publicHotelBooking.unavailableFallback')}
          </p>
        </div>
      </div>
    );
  }

  if (booking) {
    return (
      <div className="min-h-screen bg-slate-50 py-12 px-4">
        <div className="max-w-lg mx-auto rounded-3xl border border-emerald-200 bg-white p-8 text-center space-y-4 shadow-sm">
          <CheckCircle2 className="w-12 h-12 mx-auto text-emerald-600" />
          <h1 className="text-2xl font-extrabold text-slate-900">
            {t('publicHotelBooking.confirmedTitle')}
          </h1>
          <p className="text-sm text-slate-600">
            {t('publicHotelBooking.confirmedIntroPrefix')}
            <strong>{booking.hotelName}</strong>
            {t('publicHotelBooking.confirmedIntroSuffix')}
          </p>
          <div className="inline-block rounded-xl bg-emerald-50 border border-emerald-200 px-5 py-2.5 text-lg font-mono font-extrabold text-emerald-800">
            {booking.reference}
          </div>
          <div className="rounded-2xl bg-slate-50 p-4 text-left text-xs space-y-1.5 text-slate-700">
            <div className="flex justify-between">
              <span>{t('publicHotelBooking.assignedRoom')}</span>
              <strong>{t('publicHotelBooking.roomPrefix', { num: booking.roomNumber })}</strong>
            </div>
            <div className="flex justify-between">
              <span>{t('publicHotelBooking.arrival')}</span>
              <strong>
                {t('publicHotelBooking.fromTime', {
                  date: booking.checkInDate,
                  time: hotel.defaultCheckInTime,
                })}
              </strong>
            </div>
            <div className="flex justify-between">
              <span>{t('publicHotelBooking.departure')}</span>
              <strong>
                {t('publicHotelBooking.beforeTime', {
                  date: booking.checkOutDate,
                  time: hotel.defaultCheckOutTime,
                })}
              </strong>
            </div>
            <div className="flex justify-between">
              <span>{t('publicHotelBooking.duration')}</span>
              <strong>
                {t(
                  booking.nightsCount > 1
                    ? 'publicHotelBooking.nightsMany'
                    : 'publicHotelBooking.nightsOne',
                  { count: booking.nightsCount },
                )}
              </strong>
            </div>
            <div className="flex justify-between border-t border-slate-200 pt-2 text-sm font-extrabold text-slate-900">
              <span>{t('publicHotelBooking.totalEstimated')}</span>
              <span>{formatFcfa(booking.totalXof)}</span>
            </div>
          </div>
          <button
            type="button"
            onClick={() => setBooking(null)}
            className="rounded-xl bg-[#1D2623] text-white px-5 py-2.5 text-xs font-bold cursor-pointer"
          >
            {t('publicHotelBooking.bookAnother')}
          </button>
        </div>
      </div>
    );
  }

  return (
    <div className="min-h-screen bg-slate-50 text-slate-900">
      <header className="bg-[#1D2623] text-white py-10 px-4">
        <div className="max-w-5xl mx-auto space-y-2">
          <div className="flex items-center gap-1 text-amber-400">
            {Array.from({ length: hotel.starRating || 3 }).map((_, idx) => (
              <Star key={idx} className="w-4 h-4 fill-current" />
            ))}
          </div>
          <h1 className="text-3xl font-extrabold">{hotel.hotelName}</h1>
          <div className="flex flex-wrap items-center gap-4 text-xs text-slate-300">
            {(hotel.address || hotel.city) && (
              <span className="inline-flex items-center gap-1">
                <MapPin className="w-3.5 h-3.5 text-[#2E8A73] dark:text-[#56C0A6]" />
                {[hotel.address, hotel.city].filter(Boolean).join(', ')}
              </span>
            )}
            {hotel.phone && (
              <span className="inline-flex items-center gap-1">
                <Phone className="w-3.5 h-3.5 text-[#1F6F5C] dark:text-[#56C0A6]" />
                {hotel.phone}
              </span>
            )}
          </div>
        </div>
      </header>

      <main className="max-w-5xl mx-auto px-4 py-8 grid grid-cols-1 lg:grid-cols-3 gap-6">
        <section className="lg:col-span-2 space-y-4">
          <h2 className="text-lg font-extrabold">{t('publicHotelBooking.chooseRoomTitle')}</h2>
          {hotel.roomTypes.length === 0 ? (
            <div className="rounded-2xl border border-dashed border-slate-300 bg-white p-8 text-center text-sm text-slate-500">
              {t('publicHotelBooking.noRooms')}
            </div>
          ) : (
            <div className="space-y-3">
              {hotel.roomTypes.map((rt) => {
                const selected = selectedRoomTypeId === rt.id;
                return (
                  <button
                    key={rt.id}
                    type="button"
                    onClick={() => setSelectedRoomTypeId(rt.id)}
                    className={`w-full text-left rounded-2xl border-2 bg-white p-5 transition-colors cursor-pointer ${
                      selected
                        ? 'border-[#2E8A73] shadow-sm'
                        : 'border-slate-200 hover:border-slate-300'
                    }`}
                  >
                    <div className="flex flex-wrap items-start justify-between gap-3">
                      <div className="space-y-1">
                        <div className="flex items-center gap-2">
                          <h3 className="text-base font-extrabold">{rt.name}</h3>
                          <span className="rounded bg-slate-100 px-1.5 py-0.5 text-[10px] font-mono font-bold text-slate-500">
                            {rt.code}
                          </span>
                        </div>
                        {rt.description && (
                          <p className="text-xs text-slate-600">{rt.description}</p>
                        )}
                        <div className="flex items-center gap-3 text-xs text-slate-500 pt-1">
                          <span className="inline-flex items-center gap-1 font-semibold">
                            <Users className="w-3.5 h-3.5 text-[#2E8A73] dark:text-[#56C0A6]" />
                            {t(
                              rt.capacityAdults > 1
                                ? 'publicHotelBooking.adultsMany'
                                : 'publicHotelBooking.adultsOne',
                              { count: rt.capacityAdults },
                            )}
                            {rt.capacityChildren > 0
                              ? t('publicHotelBooking.childrenShort', { count: rt.capacityChildren })
                              : ''}
                          </span>
                          <span>
                            {t(
                              rt.totalRooms > 1
                                ? 'publicHotelBooking.roomsMany'
                                : 'publicHotelBooking.roomsOne',
                              { count: rt.totalRooms },
                            )}
                          </span>
                        </div>
                      </div>
                      <div className="text-right">
                        <p className="text-lg font-extrabold text-[#1F6F5C] dark:text-[#56C0A6]">
                          {formatFcfa(rt.baseRateXof)}
                        </p>
                        <p className="text-[11px] text-slate-500">
                          {t('publicHotelBooking.perNightFrom')}
                        </p>
                      </div>
                    </div>
                    {rt.amenities.length > 0 && (
                      <div className="flex flex-wrap gap-1.5 mt-3">
                        {rt.amenities.map((am) => (
                          <span
                            key={am}
                            className="rounded-md bg-slate-100 px-2 py-0.5 text-[10px] font-semibold text-slate-600"
                          >
                            {am}
                          </span>
                        ))}
                      </div>
                    )}
                  </button>
                );
              })}
            </div>
          )}

          {hotel.cancellationPolicy && (
            <div className="rounded-2xl border border-slate-200 bg-white p-4 text-xs text-slate-600">
              <strong className="text-slate-900">
                {t('publicHotelBooking.cancellationPolicy')}
              </strong>
              {hotel.cancellationPolicy}
            </div>
          )}
        </section>

        <section>
          <form
            onSubmit={handleSubmit}
            className="sticky top-6 rounded-2xl border border-slate-200 bg-white p-5 space-y-3.5 shadow-sm text-xs"
          >
            <h2 className="text-base font-extrabold flex items-center gap-2">
              <Calendar className="w-4 h-4 text-[#2E8A73] dark:text-[#56C0A6]" />
              <span>{t('publicHotelBooking.yourStayTitle')}</span>
            </h2>

            <div className="grid grid-cols-2 gap-2.5">
              <div>
                <label className="block font-semibold text-slate-700 mb-1">
                  {t('publicHotelBooking.arrivalLabel')}
                </label>
                <input
                  required
                  type="date"
                  value={checkInDate}
                  onChange={(e) => setCheckInDate(e.target.value)}
                  className="w-full rounded-xl border border-slate-300 px-2.5 py-2"
                />
              </div>
              <div>
                <label className="block font-semibold text-slate-700 mb-1">
                  {t('publicHotelBooking.departureLabel')}
                </label>
                <input
                  required
                  type="date"
                  value={checkOutDate}
                  onChange={(e) => setCheckOutDate(e.target.value)}
                  className="w-full rounded-xl border border-slate-300 px-2.5 py-2"
                />
              </div>
            </div>

            <div className="grid grid-cols-2 gap-2.5">
              <div>
                <label className="block font-semibold text-slate-700 mb-1">
                  {t('publicHotelBooking.adultsLabel')}
                </label>
                <input
                  type="number"
                  min={1}
                  max={20}
                  value={adults}
                  onChange={(e) => setAdults(Number(e.target.value || 1))}
                  className="w-full rounded-xl border border-slate-300 px-2.5 py-2"
                />
              </div>
              <div>
                <label className="block font-semibold text-slate-700 mb-1">
                  {t('publicHotelBooking.childrenLabel')}
                </label>
                <input
                  type="number"
                  min={0}
                  max={20}
                  value={children}
                  onChange={(e) => setChildren(Number(e.target.value || 0))}
                  className="w-full rounded-xl border border-slate-300 px-2.5 py-2"
                />
              </div>
            </div>

            <div>
              <label className="block font-semibold text-slate-700 mb-1">
                {t('publicHotelBooking.boardPlanLabel')}
              </label>
              <select
                value={boardPlan}
                onChange={(e) => setBoardPlan(e.target.value as HotelBoardPlan)}
                className="w-full rounded-xl border border-slate-300 px-2.5 py-2"
              >
                {(Object.entries(HOTEL_BOARD_PLAN_LABELS) as Array<[HotelBoardPlan, string]>).map(
                  ([key, label]) => (
                    <option key={key} value={key}>
                      {label}
                    </option>
                  ),
                )}
              </select>
            </div>

            <div>
              <label className="block font-semibold text-slate-700 mb-1 inline-flex items-center gap-1">
                <Tag className="w-3 h-3 text-[#1F6F5C] dark:text-[#56C0A6]" />{' '}
                {t('publicHotelBooking.promoLabel')}
              </label>
              <input
                type="text"
                value={promoCode}
                onChange={(e) => setPromoCode(e.target.value.toUpperCase())}
                placeholder={t('publicHotelBooking.promoPlaceholder')}
                className="w-full rounded-xl border border-slate-300 px-3 py-2 font-mono"
              />
            </div>

            {quote && (
              <div className="rounded-xl bg-slate-50 border border-slate-200 p-3 space-y-1">
                <div className="flex justify-between">
                  <span className="text-slate-600">
                    {t(
                      quote.nightsCount > 1
                        ? 'publicHotelBooking.nightsMany'
                        : 'publicHotelBooking.nightsOne',
                      { count: quote.nightsCount },
                    )}{' '}
                    × {formatFcfa(quote.avgNightlyRateXof)}
                  </span>
                  <span className="font-bold">{formatFcfa(quote.subtotalXof)}</span>
                </div>
                {quote.discountXof > 0 && (
                  <div className="flex justify-between text-emerald-700">
                    <span>{t('publicHotelBooking.discount')}</span>
                    <span className="font-bold">-{formatFcfa(quote.discountXof)}</span>
                  </div>
                )}
                {quote.cityTaxTotalXof > 0 && (
                  <div className="flex justify-between text-slate-500">
                    <span>{t('publicHotelBooking.cityTax')}</span>
                    <span>{formatFcfa(quote.cityTaxTotalXof)}</span>
                  </div>
                )}
                <div className="flex justify-between border-t border-slate-200 pt-1.5 text-sm font-extrabold text-slate-900">
                  <span>{t('publicHotelBooking.totalEstimated')}</span>
                  <span>{formatFcfa(quote.totalXof)}</span>
                </div>
              </div>
            )}

            <div className="border-t border-slate-200 pt-3 space-y-2.5">
              <input
                required
                placeholder={t('publicHotelBooking.fullNamePlaceholder')}
                value={guestName}
                onChange={(e) => setGuestName(e.target.value)}
                className="w-full rounded-xl border border-slate-300 px-3 py-2"
              />
              <input
                required
                placeholder={t('publicHotelBooking.phonePlaceholder')}
                value={guestPhone}
                onChange={(e) => setGuestPhone(e.target.value)}
                className="w-full rounded-xl border border-slate-300 px-3 py-2"
              />
              <input
                type="email"
                placeholder={t('publicHotelBooking.emailPlaceholder')}
                value={guestEmail}
                onChange={(e) => setGuestEmail(e.target.value)}
                className="w-full rounded-xl border border-slate-300 px-3 py-2"
              />
              <textarea
                rows={2}
                placeholder={t('publicHotelBooking.notesPlaceholder')}
                value={notes}
                onChange={(e) => setNotes(e.target.value)}
                className="w-full rounded-xl border border-slate-300 px-3 py-2"
              />
            </div>

            {submitError && (
              <p className="rounded-xl bg-rose-50 border border-rose-200 px-3 py-2 text-rose-700 font-semibold">
                {submitError}
              </p>
            )}

            <button
              type="submit"
              disabled={submitting || !selectedRoomTypeId}
              className="w-full rounded-xl bg-[#1F6F5C] hover:bg-[#185849] text-white py-3 font-extrabold disabled:opacity-50 cursor-pointer"
            >
              {submitting ? t('publicHotelBooking.submitting') : t('publicHotelBooking.submitBtn')}
            </button>
          </form>
        </section>
      </main>
    </div>
  );
}
