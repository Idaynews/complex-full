import React, { useCallback, useEffect, useMemo, useState } from 'react';
import { Link } from 'react-router-dom';
import { useTranslation } from 'react-i18next';
import {
  BedDouble,
  Calendar,
  CheckCircle2,
  ExternalLink,
  MapPin,
  Search,
  ShieldCheck,
  Star,
  Tag,
  Users,
  X,
} from 'lucide-react';
import {
  HOTEL_BOARD_PLAN_LABELS,
  type HotelBoardPlan,
  type HotelPriceQuote,
} from '../../shared/hotel';
import { getCsrfCookieToken } from '../../services/api';
import {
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

interface PublicHotelProperty {
  restaurantId: string;
  slug: string;
  hotelName: string;
  city: string;
  address: string;
  phone: string;
  starRating: number;
  defaultCheckInTime: string;
  defaultCheckOutTime: string;
  cancellationPolicy: string;
  cityTaxPerNightXof: number;
  roomTypesCount: number;
  totalRooms: number;
  minRateXof: number;
  roomTypeNames: string[];
}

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
  availableRooms?: number;
}

interface PublicHotelDetail {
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

interface RoomBookingReceipt {
  id: string;
  reference: string;
  roomNumber: string;
  roomTypeName?: string;
  checkInDate: string;
  checkOutDate: string;
  nightsCount: number;
  totalXof: number;
  cityTaxTotalXof: number;
  discountXof?: number;
  hotelName: string;
  slug?: string;
}

interface PublicRoomReservationModalProps {
  open: boolean;
  onClose: () => void;
}

function addDaysIso(base: Date, days: number): string {
  const d = new Date(base);
  d.setDate(d.getDate() + days);
  return d.toISOString().slice(0, 10);
}

function todayIsoDate(): string {
  return new Date().toISOString().slice(0, 10);
}

export function PublicRoomReservationModal({
  open,
  onClose,
}: PublicRoomReservationModalProps) {
  const { t } = useTranslation();
  const todayIso = useMemo(() => todayIsoDate(), []);
  const [properties, setProperties] = useState<PublicHotelProperty[]>([]);
  const [loadingList, setLoadingList] = useState(false);
  const [listError, setListError] = useState('');
  const [searchQuery, setSearchQuery] = useState('');
  const [selectedSlug, setSelectedSlug] = useState('');

  const [detail, setDetail] = useState<PublicHotelDetail | null>(null);
  const [loadingDetail, setLoadingDetail] = useState(false);
  const [detailError, setDetailError] = useState('');

  const [checkInDate, setCheckInDate] = useState(() => addDaysIso(new Date(), 1));
  const [checkOutDate, setCheckOutDate] = useState(() => addDaysIso(new Date(), 3));
  const [selectedRoomTypeId, setSelectedRoomTypeId] = useState('');
  const [adults, setAdults] = useState(2);
  const [children, setChildren] = useState(0);
  const [boardPlan, setBoardPlan] = useState<HotelBoardPlan>('RO');
  const [promoCode, setPromoCode] = useState('');

  const [guestName, setGuestName] = useState('');
  const [guestPhone, setGuestPhone] = useState('');
  const [guestEmail, setGuestEmail] = useState('');
  const [notes, setNotes] = useState('');
  const [acceptedPolicy, setAcceptedPolicy] = useState(false);

  const [quote, setQuote] = useState<HotelPriceQuote | null>(null);
  const [loadingQuote, setLoadingQuote] = useState(false);
  const [submitting, setSubmitting] = useState(false);
  const [submitError, setSubmitError] = useState('');
  const [receipt, setReceipt] = useState<RoomBookingReceipt | null>(null);

  const loadProperties = useCallback(async () => {
    setLoadingList(true);
    setListError('');
    try {
      const res = await fetch('/api/public/hotel/properties');
      const json = (await res.json().catch(() => ({}))) as {
        properties?: PublicHotelProperty[];
        error?: string;
      };
      if (!res.ok) {
        throw new Error(json.error || t('publicRoomReservation.loadError'));
      }
      const list = json.properties || [];
      setProperties(list);
      setSelectedSlug((prev) =>
        prev && list.some((p) => p.slug === prev) ? prev : list[0]?.slug || '',
      );
    } catch (err) {
      setListError(
        err instanceof Error
          ? err.message
          : t('publicRoomReservation.loadNetworkError'),
      );
    } finally {
      setLoadingList(false);
    }
  }, [t]);

  useEffect(() => {
    if (!open) return;
    void loadProperties();
  }, [open, loadProperties]);

  useEffect(() => {
    if (!open) return;
    const onKeyDown = (e: KeyboardEvent) => {
      if (e.key === 'Escape') onClose();
    };
    window.addEventListener('keydown', onKeyDown);
    return () => window.removeEventListener('keydown', onKeyDown);
  }, [open, onClose]);

  const loadHotelDetail = useCallback(async () => {
    if (!selectedSlug) {
      setDetail(null);
      return;
    }
    setLoadingDetail(true);
    setDetailError('');
    try {
      const qs = new URLSearchParams();
      if (checkInDate && checkOutDate && checkOutDate > checkInDate) {
        qs.set('checkInDate', checkInDate);
        qs.set('checkOutDate', checkOutDate);
      }
      const queryStr = qs.toString();
      const res = await fetch(
        `/api/public/hotel/${encodeURIComponent(selectedSlug)}${queryStr ? `?${queryStr}` : ''}`,
      );
      const json = (await res.json().catch(() => ({}))) as {
        hotel?: PublicHotelDetail;
        error?: string;
      };
      if (!res.ok || !json.hotel) {
        throw new Error(json.error || t('publicRoomReservation.loadRoomsError'));
      }
      const hotelData = json.hotel;
      setDetail(hotelData);
      setSelectedRoomTypeId((prev) => {
        const stillValid = hotelData.roomTypes.find(
          (rt) => rt.id === prev && (rt.availableRooms ?? rt.totalRooms) > 0,
        );
        if (stillValid) return prev;
        const firstAvailable = hotelData.roomTypes.find(
          (rt) => (rt.availableRooms ?? rt.totalRooms) > 0,
        );
        return firstAvailable?.id || hotelData.roomTypes[0]?.id || '';
      });
    } catch (err) {
      setDetailError(
        err instanceof Error ? err.message : t('publicRoomReservation.loadAvailError'),
      );
    } finally {
      setLoadingDetail(false);
    }
  }, [selectedSlug, checkInDate, checkOutDate, t]);

  useEffect(() => {
    if (!open || !selectedSlug) return;
    void loadHotelDetail();
  }, [open, selectedSlug, loadHotelDetail]);

  const loadQuote = useCallback(async () => {
    if (
      !selectedSlug ||
      !selectedRoomTypeId ||
      !checkInDate ||
      !checkOutDate ||
      checkOutDate <= checkInDate
    ) {
      setQuote(null);
      return;
    }
    setLoadingQuote(true);
    try {
      const qs = new URLSearchParams({
        roomTypeId: selectedRoomTypeId,
        checkInDate,
        checkOutDate,
      });
      if (promoCode.trim()) qs.set('promoCode', promoCode.trim().toUpperCase());
      const res = await fetch(
        `/api/public/hotel/${encodeURIComponent(selectedSlug)}/quote?${qs.toString()}`,
      );
      if (!res.ok) {
        setQuote(null);
        return;
      }
      const json = (await res.json().catch(() => ({}))) as {
        quote?: HotelPriceQuote;
      };
      setQuote(json.quote || null);
    } catch {
      setQuote(null);
    } finally {
      setLoadingQuote(false);
    }
  }, [selectedSlug, selectedRoomTypeId, checkInDate, checkOutDate, promoCode]);

  useEffect(() => {
    if (!open) return;
    const timer = window.setTimeout(() => void loadQuote(), 220);
    return () => window.clearTimeout(timer);
  }, [open, loadQuote]);

  const filteredProperties = useMemo(() => {
    const q = searchQuery.trim().toLowerCase();
    if (!q) return properties;
    return properties.filter(
      (p) =>
        p.hotelName.toLowerCase().includes(q) ||
        p.city.toLowerCase().includes(q) ||
        p.address.toLowerCase().includes(q),
    );
  }, [properties, searchQuery]);

  const selectedRoomType = useMemo(
    () => detail?.roomTypes.find((rt) => rt.id === selectedRoomTypeId) || null,
    [detail, selectedRoomTypeId],
  );

  const dateRangeValid =
    Boolean(checkInDate && checkOutDate) &&
    checkInDate >= todayIso &&
    checkOutDate > checkInDate;

  const selectedRoomAvailable = selectedRoomType
    ? (selectedRoomType.availableRooms ?? selectedRoomType.totalRooms) > 0
    : false;

  const handleSelectProperty = (slug: string) => {
    setSelectedSlug(slug);
    setSelectedRoomTypeId('');
    setAcceptedPolicy(false);
    setSubmitError('');
    setQuote(null);
  };

  const handleResetAndClose = () => {
    setReceipt(null);
    setSubmitError('');
    onClose();
  };

  const handleStartNew = () => {
    setReceipt(null);
    setSubmitError('');
    setAcceptedPolicy(false);
    setNotes('');
    setPromoCode('');
    setCheckInDate(addDaysIso(new Date(), 1));
    setCheckOutDate(addDaysIso(new Date(), 3));
  };

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    setSubmitError('');

    if (!detail || !selectedSlug) {
      setSubmitError(t('publicRoomReservation.errChooseHotel'));
      return;
    }
    if (!dateRangeValid) {
      setSubmitError(t('publicRoomReservation.errDates'));
      return;
    }
    if (!selectedRoomTypeId || !selectedRoomType) {
      setSubmitError(t('publicRoomReservation.errRoomType'));
      return;
    }
    if (!selectedRoomAvailable) {
      setSubmitError(t('publicRoomReservation.errSoldOut'));
      return;
    }
    if (guestName.trim().length < 2) {
      setSubmitError(t('publicRoomReservation.errName'));
      return;
    }
    if (guestPhone.replace(/[^\d]/g, '').length < 6) {
      setSubmitError(t('publicRoomReservation.errPhone'));
      return;
    }
    if (guestEmail.trim() && !/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(guestEmail.trim())) {
      setSubmitError(t('publicRoomReservation.errEmail'));
      return;
    }
    if (!acceptedPolicy) {
      setSubmitError(t('publicRoomReservation.errPolicy'));
      return;
    }

    setSubmitting(true);
    try {
      const res = await fetchWithCsrf(
        `/api/public/hotel/${encodeURIComponent(selectedSlug)}/book`,
        {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({
            roomTypeId: selectedRoomTypeId,
            guestName: guestName.trim(),
            guestPhone: guestPhone.trim(),
            guestEmail: guestEmail.trim(),
            adults,
            children,
            checkInDate,
            checkOutDate,
            boardPlan,
            promoCode: promoCode.trim().toUpperCase(),
            notes: notes.trim(),
          }),
        },
      );
      const json = (await res.json().catch(() => ({}))) as {
        booking?: RoomBookingReceipt;
        error?: string;
      };
      if (!res.ok || !json.booking) {
        throw new Error(json.error || t('publicRoomReservation.errBookFailed'));
      }
      setReceipt(json.booking);
    } catch (err) {
      setSubmitError(
        err instanceof Error
          ? err.message
          : t('publicRoomReservation.errBookNetwork'),
      );
    } finally {
      setSubmitting(false);
    }
  };

  if (!open) return null;

  return (
    <div
      className="fixed inset-0 z-50 flex items-center justify-center p-3 sm:p-5 bg-[#1D2623]/65 backdrop-blur-xs"
      role="dialog"
      aria-modal="true"
      aria-labelledby="public-room-reservation-title"
      data-testid="public-room-reservation-modal"
      onClick={(e) => {
        if (e.target === e.currentTarget) handleResetAndClose();
      }}
    >
      <div className="w-full max-w-5xl max-h-[92vh] bg-white rounded-2xl border border-slate-200 shadow-2xl flex flex-col overflow-hidden">
        {/* Header */}
        <div className="px-5 sm:px-7 py-4 border-b border-slate-200 bg-[#1D2623] text-white flex items-center justify-between gap-4 shrink-0">
          <div className="flex items-center gap-3 min-w-0">
            <div className="w-10 h-10 rounded-xl bg-[#2E8A73] text-[#111926] flex items-center justify-center shrink-0">
              <BedDouble className="w-5 h-5" />
            </div>
            <div className="min-w-0">
              <h2
                id="public-room-reservation-title"
                className="text-base sm:text-lg font-bold tracking-tight truncate"
              >
                {t('publicRoomReservation.title')}
              </h2>
              <p className="text-xs text-slate-300 truncate">
                {t('publicRoomReservation.subtitle')}
              </p>
            </div>
          </div>
          <button
            type="button"
            onClick={handleResetAndClose}
            className="p-2 rounded-lg text-slate-300 hover:text-white hover:bg-white/10 transition-colors cursor-pointer shrink-0"
            aria-label={t('publicRoomReservation.closeAria')}
          >
            <X className="w-5 h-5" />
          </button>
        </div>

        {/* Body */}
        <div className="flex-1 overflow-y-auto p-5 sm:p-7 bg-[#F5F5F1]">
          {receipt ? (
            <div
              className="max-w-2xl mx-auto bg-white rounded-2xl border border-slate-200 p-6 sm:p-8 space-y-6"
              data-testid="public-room-reservation-receipt"
            >
              <div className="flex items-start gap-4">
                <div className="w-12 h-12 rounded-xl bg-[#2E8A73]/15 text-[#1B5B4B] flex items-center justify-center shrink-0">
                  <CheckCircle2 className="w-7 h-7" />
                </div>
                <div>
                  <p className="text-xs font-bold uppercase tracking-wider text-[#1B5B4B]">
                    {t('publicRoomReservation.bookedBadge')}
                  </p>
                  <h3 className="text-xl font-extrabold text-[#1D2623] mt-0.5">
                    {t('publicRoomReservation.bookedHeading', { name: guestName })}
                  </h3>
                  <p className="text-xs text-[#5B6662] mt-1 font-mono tabular-nums">
                    {t('publicRoomReservation.refLine', { ref: receipt.reference })}
                  </p>
                </div>
              </div>

              <div className="grid grid-cols-1 sm:grid-cols-2 gap-4 p-4 rounded-xl bg-[#F5F5F1] border border-slate-200 text-sm">
                <div>
                  <p className="text-xs font-semibold text-[#5B6662]">
                    {t('publicRoomReservation.hotelAndRoom')}
                  </p>
                  <p className="font-bold text-[#1D2623] mt-0.5">
                    {receipt.hotelName}
                  </p>
                  <p className="text-xs text-[#1D2623] mt-0.5">
                    {receipt.roomTypeName ? `${receipt.roomTypeName} · ` : ''}
                    {t('publicRoomReservation.roomPrefix', { num: receipt.roomNumber })}
                  </p>
                  {detail?.address && (
                    <p className="text-xs text-[#5B6662] mt-0.5">
                      {detail.address}
                      {detail.city ? `, ${detail.city}` : ''}
                    </p>
                  )}
                </div>
                <div>
                  <p className="text-xs font-semibold text-[#5B6662]">
                    {t('publicRoomReservation.stayDates')}
                  </p>
                  <p className="font-bold text-[#1D2623] mt-0.5 tabular-nums">
                    {receipt.checkInDate} → {receipt.checkOutDate}
                  </p>
                  <p className="text-xs text-[#1D2623] mt-0.5 tabular-nums">
                    {t(
                      receipt.nightsCount > 1
                        ? 'publicRoomReservation.nightsMany'
                        : 'publicRoomReservation.nightsOne',
                      { count: receipt.nightsCount },
                    )}{' '}
                    · {HOTEL_BOARD_PLAN_LABELS[boardPlan]}
                  </p>
                  <p className="text-xs text-[#5B6662] mt-0.5">
                    Check-in {detail?.defaultCheckInTime || '14:00'} · Check-out{' '}
                    {detail?.defaultCheckOutTime || '12:00'}
                  </p>
                </div>
              </div>

              <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3 p-4 rounded-xl border border-[#2E8A73]/30 bg-[#2E8A73]/5">
                <div>
                  <p className="text-xs font-semibold text-[#1D2623]">
                    {t('publicRoomReservation.totalOnArrival')}
                  </p>
                  <p className="text-xs text-[#5B6662] tabular-nums">
                    {receipt.discountXof && receipt.discountXof > 0
                      ? t('publicRoomReservation.discountApplied', {
                          amount: formatFcfa(receipt.discountXof),
                        })
                      : ''}
                    {receipt.cityTaxTotalXof > 0
                      ? t('publicRoomReservation.includesCityTax', {
                          amount: formatFcfa(receipt.cityTaxTotalXof),
                        })
                      : t('publicRoomReservation.noCityTax')}
                  </p>
                </div>
                <p className="text-lg font-extrabold text-[#1B5B4B] tabular-nums">
                  {formatFcfa(receipt.totalXof)}
                </p>
              </div>

              <div className="flex flex-wrap items-center justify-between gap-3 pt-2">
                {receipt.slug || selectedSlug ? (
                  <Link
                    to={`/hotel/${encodeURIComponent(receipt.slug || selectedSlug)}`}
                    onClick={handleResetAndClose}
                    className="inline-flex items-center gap-1.5 text-xs font-semibold text-[#1D2623] hover:text-[#1F6F5C] transition-colors"
                  >
                    <span>{t('publicRoomReservation.openHotelPage')}</span>
                    <ExternalLink className="w-3.5 h-3.5" />
                  </Link>
                ) : (
                  <span />
                )}
                <div className="flex flex-wrap items-center gap-3">
                  <button
                    type="button"
                    onClick={handleStartNew}
                    className="px-4 py-2.5 rounded-lg border border-slate-300 bg-white hover:bg-slate-50 text-[#1D2623] text-xs font-semibold cursor-pointer"
                  >
                    {t('publicRoomReservation.newReservation')}
                  </button>
                  <button
                    type="button"
                    onClick={handleResetAndClose}
                    className="px-5 py-2.5 rounded-lg bg-[#1F6F5C] hover:bg-[#185849] text-white text-xs font-semibold cursor-pointer"
                  >
                    {t('publicRoomReservation.close')}
                  </button>
                </div>
              </div>
            </div>
          ) : (
            <div className="grid grid-cols-1 lg:grid-cols-12 gap-6">
              {/* Left Column: Hotel Picker + Room Types */}
              <div className="lg:col-span-5 flex flex-col gap-3">
                <div className="bg-white rounded-xl border border-slate-200 p-4 space-y-3">
                  <div className="flex items-center justify-between gap-2">
                    <h3 className="text-sm font-bold text-[#1D2623] flex items-center gap-2">
                      <BedDouble className="w-4 h-4 text-[#1B5B4B]" />
                      <span>{t('publicRoomReservation.step1Title')}</span>
                    </h3>
                    <span className="text-xs text-[#5B6662] tabular-nums">
                      {t(
                        filteredProperties.length > 1
                          ? 'publicRoomReservation.availMany'
                          : 'publicRoomReservation.availOne',
                        { count: filteredProperties.length },
                      )}
                    </span>
                  </div>

                  {properties.length > 1 && (
                    <div className="relative">
                      <Search className="w-4 h-4 text-[#5B6662] absolute left-3 top-1/2 -translate-y-1/2" />
                      <input
                        type="text"
                        value={searchQuery}
                        onChange={(e) => setSearchQuery(e.target.value)}
                        placeholder={t('publicRoomReservation.searchPlaceholder')}
                        className="w-full pl-9 pr-3 py-2 rounded-lg border border-slate-300 text-xs text-[#1D2623] placeholder:text-slate-400 focus:outline-none focus:border-[#1B5B4B]"
                      />
                    </div>
                  )}

                  {loadingList ? (
                    <p className="text-xs text-[#5B6662] py-3">
                      {t('publicRoomReservation.loadingHotels')}
                    </p>
                  ) : listError ? (
                    <div className="text-xs text-red-700 space-y-2 py-2">
                      <p>{listError}</p>
                      <button
                        type="button"
                        onClick={() => void loadProperties()}
                        className="font-semibold underline cursor-pointer"
                      >
                        {t('publicRoomReservation.retry')}
                      </button>
                    </div>
                  ) : filteredProperties.length === 0 ? (
                    <p className="text-xs text-[#5B6662] py-3">
                      {t('publicRoomReservation.noHotels')}
                    </p>
                  ) : (
                    <div className="space-y-2 max-h-44 overflow-y-auto pr-0.5">
                      {filteredProperties.map((p) => {
                        const active = p.slug === selectedSlug;
                        return (
                          <button
                            key={p.restaurantId}
                            type="button"
                            onClick={() => handleSelectProperty(p.slug)}
                            data-testid={`room-reservation-hotel-${p.slug}`}
                            className={`w-full text-left rounded-xl border p-3.5 transition-colors cursor-pointer ${
                              active
                                ? 'bg-[#F5F5F1] border-[#1B5B4B] ring-1 ring-[#1B5B4B]/25'
                                : 'bg-white border-slate-200 hover:border-slate-300'
                            }`}
                          >
                            <div className="flex items-start justify-between gap-3">
                              <div className="min-w-0">
                                <p className="text-sm font-bold text-[#1D2623] truncate">
                                  {p.hotelName}
                                </p>
                                <p className="text-xs text-[#5B6662] mt-0.5 flex items-center gap-1">
                                  <MapPin className="w-3 h-3 shrink-0 text-[#1F6F5C]" />
                                  <span className="truncate">
                                    {p.city}
                                    {p.address ? ` · ${p.address}` : ''}
                                  </span>
                                </p>
                              </div>
                              <div className="text-right shrink-0">
                                <span className="block text-[10px] font-semibold uppercase tracking-wide text-[#5B6662]">
                                  {t('publicRoomReservation.fromLabel')}
                                </span>
                                <span className="text-sm font-extrabold text-[#1D2623] tabular-nums">
                                  {formatFcfa(p.minRateXof)}
                                </span>
                              </div>
                            </div>
                            <p className="mt-2 text-[11px] text-[#5B6662] flex flex-wrap items-center gap-x-2 gap-y-0.5 tabular-nums">
                              <span className="inline-flex items-center gap-0.5 text-[#185849] font-semibold">
                                <Star className="w-3 h-3 fill-[#1F6F5C] text-[#1F6F5C]" />
                                {p.starRating || 3}★
                              </span>
                              <span aria-hidden="true">·</span>
                              <span>
                                {t(
                                  p.totalRooms > 1
                                    ? 'publicRoomReservation.roomsMany'
                                    : 'publicRoomReservation.roomsOne',
                                  { count: p.totalRooms },
                                )}
                              </span>
                              <span aria-hidden="true">·</span>
                              <span>
                                {t(
                                  p.roomTypesCount > 1
                                    ? 'publicRoomReservation.categoriesMany'
                                    : 'publicRoomReservation.categoriesOne',
                                  { count: p.roomTypesCount },
                                )}
                              </span>
                            </p>
                          </button>
                        );
                      })}
                    </div>
                  )}
                </div>

                {/* Room Type Selection */}
                <div className="bg-white rounded-xl border border-slate-200 p-4 space-y-3">
                  <div className="flex items-center justify-between gap-2">
                    <h3 className="text-sm font-bold text-[#1D2623]">
                      {t('publicRoomReservation.step2Title')}
                    </h3>
                    {detail && (
                      <Link
                        to={`/hotel/${encodeURIComponent(detail.slug)}`}
                        onClick={handleResetAndClose}
                        className="inline-flex items-center gap-1 text-[11px] font-semibold text-[#1B5B4B] hover:underline whitespace-nowrap"
                      >
                        <span>{t('publicRoomReservation.dedicatedPage')}</span>
                        <ExternalLink className="w-3 h-3" />
                      </Link>
                    )}
                  </div>

                  {loadingDetail ? (
                    <p className="text-xs text-[#5B6662] py-4">
                      {t('publicRoomReservation.checkingAvail')}
                    </p>
                  ) : detailError ? (
                    <p className="text-xs text-red-700 py-2">{detailError}</p>
                  ) : !detail || detail.roomTypes.length === 0 ? (
                    <p className="text-xs text-[#5B6662] py-4">
                      {t('publicRoomReservation.selectHotelPrompt')}
                    </p>
                  ) : (
                    <div className="space-y-2.5 max-h-[36vh] overflow-y-auto pr-0.5">
                      {detail.roomTypes.map((rt) => {
                        const avail = rt.availableRooms ?? rt.totalRooms;
                        const soldOut = dateRangeValid && avail === 0;
                        const active = selectedRoomTypeId === rt.id;
                        return (
                          <button
                            key={rt.id}
                            type="button"
                            disabled={soldOut}
                            onClick={() => {
                              setSelectedRoomTypeId(rt.id);
                              setSubmitError('');
                            }}
                            data-testid={`room-type-${rt.code || rt.id}`}
                            className={`w-full text-left rounded-xl border p-3.5 transition-colors ${
                              soldOut
                                ? 'bg-slate-50 border-slate-200 opacity-60 cursor-not-allowed'
                                : active
                                  ? 'bg-white border-[#1F6F5C] ring-2 ring-[#1F6F5C]/20 cursor-pointer'
                                  : 'bg-white border-slate-200 hover:border-slate-300 cursor-pointer'
                            }`}
                          >
                            <div className="flex items-start justify-between gap-2">
                              <div className="min-w-0">
                                <p className="text-sm font-bold text-[#1D2623]">
                                  {rt.name}
                                </p>
                                {rt.description && (
                                  <p className="text-[11px] text-[#5B6662] mt-0.5 line-clamp-2">
                                    {rt.description}
                                  </p>
                                )}
                              </div>
                              <div className="text-right shrink-0">
                                <p className="text-sm font-extrabold text-[#1D2623] tabular-nums">
                                  {formatFcfa(rt.baseRateXof)}
                                </p>
                                <p className="text-[10px] text-[#5B6662]">
                                  {t('publicRoomReservation.perNight')}
                                </p>
                              </div>
                            </div>
                            <div className="mt-2 pt-2 border-t border-slate-100 flex flex-wrap items-center gap-x-2.5 gap-y-1 text-[11px] text-[#5B6662] tabular-nums">
                              <span className="inline-flex items-center gap-1">
                                <Users className="w-3 h-3" />
                                {t('publicRoomReservation.occAdults', { count: rt.capacityAdults })}
                                {rt.capacityChildren > 0
                                  ? t('publicRoomReservation.occChildren', { count: rt.capacityChildren })
                                  : ''}
                              </span>
                              <span aria-hidden="true">·</span>
                              <span
                                className={
                                  soldOut
                                    ? 'font-semibold text-red-700'
                                    : 'font-semibold text-[#1B5B4B]'
                                }
                              >
                                {soldOut
                                  ? t('publicRoomReservation.soldOut')
                                  : t(
                                      avail > 1
                                        ? 'publicRoomReservation.freeMany'
                                        : 'publicRoomReservation.freeOne',
                                      { count: avail },
                                    )}
                              </span>
                              {rt.amenities.length > 0 && (
                                <>
                                  <span aria-hidden="true">·</span>
                                  <span className="truncate max-w-[200px]">
                                    {rt.amenities.slice(0, 3).join(', ')}
                                  </span>
                                </>
                              )}
                            </div>
                          </button>
                        );
                      })}
                    </div>
                  )}
                </div>
              </div>

              {/* Right Column: Dates, Options, Guest Form & Quote */}
              <form
                onSubmit={handleSubmit}
                className="lg:col-span-7 bg-white rounded-xl border border-slate-200 p-5 sm:p-6 space-y-5"
              >
                <div className="flex flex-wrap items-center justify-between gap-2 pb-3 border-b border-slate-100">
                  <div>
                    <h3 className="text-sm font-bold text-[#1D2623] flex items-center gap-2">
                      <Calendar className="w-4 h-4 text-[#1F6F5C]" />
                      <span>{t('publicRoomReservation.step3Title')}</span>
                    </h3>
                    <p className="text-xs text-[#5B6662] mt-0.5">
                      {detail
                        ? `${detail.hotelName}${selectedRoomType ? ` · ${selectedRoomType.name}` : ''}`
                        : t('publicRoomReservation.selectLeftPrompt')}
                    </p>
                  </div>
                  {quote && (
                    <div className="text-right">
                      <p className="text-[11px] text-[#5B6662] tabular-nums">
                        {t(
                          quote.nightsCount > 1
                            ? 'publicRoomReservation.estNightsMany'
                            : 'publicRoomReservation.estNightsOne',
                          { count: quote.nightsCount },
                        )}
                      </p>
                      <p className="text-base font-extrabold text-[#1F6F5C] tabular-nums">
                        {formatFcfa(quote.totalXof)}
                      </p>
                    </div>
                  )}
                </div>

                {/* Dates & Occupancy */}
                <div className="grid grid-cols-2 sm:grid-cols-4 gap-3">
                  <div>
                    <label className="block text-xs font-semibold text-[#1D2623] mb-1">
                      {t('publicRoomReservation.arrivalLabel')}
                    </label>
                    <input
                      type="date"
                      required
                      min={todayIso}
                      value={checkInDate}
                      onChange={(e) => {
                        const next = e.target.value;
                        setCheckInDate(next);
                        if (next && checkOutDate <= next) {
                          const d = new Date(`${next}T00:00:00`);
                          if (!Number.isNaN(d.getTime())) {
                            setCheckOutDate(addDaysIso(d, 1));
                          }
                        }
                      }}
                      className="w-full px-2.5 py-2 rounded-lg border border-slate-300 text-xs sm:text-sm text-[#1D2623] tabular-nums focus:outline-none focus:border-[#1F6F5C]"
                    />
                  </div>
                  <div>
                    <label className="block text-xs font-semibold text-[#1D2623] mb-1">
                      {t('publicRoomReservation.departureLabel')}
                    </label>
                    <input
                      type="date"
                      required
                      min={checkInDate || todayIso}
                      value={checkOutDate}
                      onChange={(e) => setCheckOutDate(e.target.value)}
                      className="w-full px-2.5 py-2 rounded-lg border border-slate-300 text-xs sm:text-sm text-[#1D2623] tabular-nums focus:outline-none focus:border-[#1F6F5C]"
                    />
                  </div>
                  <div>
                    <label className="block text-xs font-semibold text-[#1D2623] mb-1">
                      {t('publicRoomReservation.adultsLabel')}
                    </label>
                    <input
                      type="number"
                      inputMode="numeric"
                      step={1}
                      min={1}
                      max={20}
                      required
                      value={adults}
                      onKeyDown={(e) => preventDecimalKeyDown(e)}
                      onChange={(e) => setAdults(parseIntInput(e.target.value, 1, 1, 20))}
                      className="w-full px-2.5 py-2 rounded-lg border border-slate-300 text-sm text-[#1D2623] tabular-nums focus:outline-none focus:border-[#1F6F5C]"
                    />
                  </div>
                  <div>
                    <label className="block text-xs font-semibold text-[#1D2623] mb-1">
                      {t('publicRoomReservation.childrenLabel')}
                    </label>
                    <input
                      type="number"
                      inputMode="numeric"
                      step={1}
                      min={0}
                      max={20}
                      value={children}
                      onKeyDown={(e) => preventDecimalKeyDown(e)}
                      onChange={(e) => setChildren(parseIntInput(e.target.value, 0, 0, 20))}
                      className="w-full px-2.5 py-2 rounded-lg border border-slate-300 text-sm text-[#1D2623] tabular-nums focus:outline-none focus:border-[#1F6F5C]"
                    />
                  </div>
                </div>

                {/* Board plan & Promo code */}
                <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                  <div>
                    <label className="block text-xs font-semibold text-[#1D2623] mb-1">
                      {t('publicRoomReservation.boardPlanLabel')}
                    </label>
                    <select
                      value={boardPlan}
                      onChange={(e) => setBoardPlan(e.target.value as HotelBoardPlan)}
                      className="w-full px-3 py-2 rounded-lg border border-slate-300 bg-white text-sm text-[#1D2623] focus:outline-none focus:border-[#1F6F5C]"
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
                    <label className="flex items-center gap-1 text-xs font-semibold text-[#1D2623] mb-1">
                      <Tag className="w-3.5 h-3.5 text-[#1F6F5C]" />
                      <span>{t('publicRoomReservation.promoLabel')}</span>
                    </label>
                    <input
                      type="text"
                      value={promoCode}
                      onChange={(e) => setPromoCode(e.target.value.toUpperCase())}
                      placeholder={t('publicRoomReservation.promoPlaceholder')}
                      className="w-full px-3 py-2 rounded-lg border border-slate-300 text-sm font-mono text-[#1D2623] focus:outline-none focus:border-[#1F6F5C]"
                    />
                  </div>
                </div>

                {/* Live Server Quote Breakdown */}
                {(quote || loadingQuote) && (
                  <div className="rounded-xl bg-[#F5F5F1] border border-slate-200 p-3.5 space-y-1.5 text-xs">
                    {loadingQuote && !quote ? (
                      <p className="text-[#5B6662]">
                        {t('publicRoomReservation.calculatingQuote')}
                      </p>
                    ) : quote ? (
                      <>
                        <div className="flex justify-between gap-2">
                          <span className="text-[#526071] tabular-nums">
                            {t(
                              quote.nightsCount > 1
                                ? 'publicRoomReservation.nightsMany'
                                : 'publicRoomReservation.nightsOne',
                              { count: quote.nightsCount },
                            )}{' '}
                            × {formatFcfa(quote.avgNightlyRateXof)}
                          </span>
                          <span className="font-semibold text-[#1D2623] tabular-nums">
                            {formatFcfa(quote.subtotalXof)}
                          </span>
                        </div>
                        {quote.discountXof > 0 && (
                          <div className="flex justify-between gap-2 text-[#1B5B4B]">
                            <span>{t('publicRoomReservation.discountPromo')}</span>
                            <span className="font-semibold tabular-nums">
                              -{formatFcfa(quote.discountXof)}
                            </span>
                          </div>
                        )}
                        {quote.cityTaxTotalXof > 0 && (
                          <div className="flex justify-between gap-2 text-[#5B6662]">
                            <span>{t('publicRoomReservation.cityTax')}</span>
                            <span className="tabular-nums">
                              {formatFcfa(quote.cityTaxTotalXof)}
                            </span>
                          </div>
                        )}
                        <div className="flex justify-between gap-2 pt-1.5 border-t border-slate-200 text-sm font-extrabold text-[#1D2623]">
                          <span>{t('publicRoomReservation.totalPayableAtHotel')}</span>
                          <span className="tabular-nums">{formatFcfa(quote.totalXof)}</span>
                        </div>
                      </>
                    ) : null}
                  </div>
                )}

                {/* Guest Details */}
                <div className="grid grid-cols-1 sm:grid-cols-2 gap-3.5">
                  <div className="sm:col-span-2">
                    <label className="block text-xs font-semibold text-[#1D2623] mb-1">
                      {t('publicRoomReservation.fullNameLabel')}
                    </label>
                    <input
                      type="text"
                      required
                      value={guestName}
                      onChange={(e) => setGuestName(e.target.value)}
                      placeholder={t('publicRoomReservation.fullNamePlaceholder')}
                      className="w-full px-3 py-2 rounded-lg border border-slate-300 text-sm text-[#1D2623] focus:outline-none focus:border-[#1F6F5C]"
                    />
                  </div>
                  <div>
                    <label className="block text-xs font-semibold text-[#1D2623] mb-1">
                      {t('publicRoomReservation.phoneLabel')}
                    </label>
                    <input
                      type="tel"
                      required
                      value={guestPhone}
                      onChange={(e) => setGuestPhone(e.target.value)}
                      placeholder="+225 07 00 00 00 00"
                      className="w-full px-3 py-2 rounded-lg border border-slate-300 text-sm text-[#1D2623] focus:outline-none focus:border-[#1F6F5C]"
                    />
                  </div>
                  <div>
                    <label className="block text-xs font-semibold text-[#1D2623] mb-1">
                      {t('publicRoomReservation.emailLabel')}
                    </label>
                    <input
                      type="email"
                      value={guestEmail}
                      onChange={(e) => setGuestEmail(e.target.value)}
                      placeholder={t('publicRoomReservation.emailPlaceholder')}
                      className="w-full px-3 py-2 rounded-lg border border-slate-300 text-sm text-[#1D2623] focus:outline-none focus:border-[#1F6F5C]"
                    />
                  </div>
                  <div className="sm:col-span-2">
                    <label className="block text-xs font-semibold text-[#1D2623] mb-1">
                      {t('publicRoomReservation.notesLabel')}
                    </label>
                    <input
                      type="text"
                      value={notes}
                      onChange={(e) => setNotes(e.target.value)}
                      placeholder={t('publicRoomReservation.notesPlaceholder')}
                      className="w-full px-3 py-2 rounded-lg border border-slate-300 text-sm text-[#1D2623] focus:outline-none focus:border-[#1F6F5C]"
                    />
                  </div>
                </div>

                {/* Cancellation / stay conditions */}
                {detail && (
                  <div className="rounded-xl border border-slate-200 bg-[#F5F5F1] p-3.5 space-y-2.5">
                    <div className="flex items-start gap-2.5">
                      <ShieldCheck className="w-4 h-4 text-[#1B5B4B] shrink-0 mt-0.5" />
                      <div className="space-y-0.5">
                        <p className="text-xs font-bold text-[#1D2623]">
                          {t('publicRoomReservation.policyTitle', {
                            checkIn: detail.defaultCheckInTime,
                            checkOut: detail.defaultCheckOutTime,
                          })}
                        </p>
                        <p className="text-xs text-[#5B6662] leading-relaxed">
                          {detail.cancellationPolicy || t('publicRoomReservation.defaultPolicy')}
                        </p>
                      </div>
                    </div>
                    <label className="flex items-start gap-2.5 text-xs text-[#1D2623] cursor-pointer">
                      <input
                        type="checkbox"
                        checked={acceptedPolicy}
                        onChange={(e) => setAcceptedPolicy(e.target.checked)}
                        className="mt-0.5"
                      />
                      <span>
                        {t('publicRoomReservation.acceptPrefix')}
                        <strong>{detail.hotelName}</strong>.
                      </span>
                    </label>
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
                    {t('publicRoomReservation.cancel')}
                  </button>
                  <button
                    type="submit"
                    disabled={submitting || !detail || !selectedRoomTypeId || !selectedRoomAvailable}
                    data-testid="submit-public-room-reservation-btn"
                    className="px-6 py-2.5 rounded-lg bg-[#1F6F5C] hover:bg-[#185849] disabled:opacity-50 text-white text-xs sm:text-sm font-bold cursor-pointer whitespace-nowrap tabular-nums"
                  >
                    {submitting
                      ? t('publicRoomReservation.submitting')
                      : quote
                        ? t('publicRoomReservation.confirmWithTotal', {
                            amount: formatFcfa(quote.totalXof),
                          })
                        : t('publicRoomReservation.confirmBtn')}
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
