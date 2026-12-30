import React, { useEffect, useMemo, useState } from 'react';
import { Link, useParams } from 'react-router-dom';
import { useTranslation } from 'react-i18next';
import {
  AlarmClock,
  BellRing,
  Brush,
  CheckCircle2,
  Clock,
  ExternalLink,
  LogOut,
  MapPin,
  Minus,
  Phone,
  Plus,
  Search,
  ShoppingBag,
  Sparkles,
  UtensilsCrossed,
  Wrench,
  X,
} from 'lucide-react';
import { formatFcfa } from '../utils/format';
import { sanitizeImageSrc } from '../utils/safeUrl';
import type { HotelServiceRequestType } from '../shared/hotel';

interface RoomPortalCategory {
  id: string;
  name: string;
  station?: string;
}

interface RoomPortalItem {
  id: string;
  categoryId: string;
  name: string;
  description?: string;
  priceXof: number;
  effectivePriceXof?: number;
  imageUrl?: string | null;
  promoLabel?: string | null;
}

interface RoomPortalContext {
  hotel: {
    slug: string;
    name: string;
    restaurantName: string;
    logoUrl: string | null;
    city: string;
    address: string;
    phone: string;
    currency: string;
    taxRatePercent: number;
    openingHours: string;
    starRating: number;
    defaultCheckInTime: string;
    defaultCheckOutTime: string;
  };
  room: {
    number: string;
    floor: string;
    roomTypeName: string;
    roomTypeDescription: string;
  };
  menuEnabled: boolean;
  linkedQrToken: string | null;
  categories: RoomPortalCategory[];
  items: RoomPortalItem[];
}

function sanitizeTelHref(raw: string): string {
  const cleaned = raw.replace(/[^\d+]/g, '');
  return cleaned ? `tel:${cleaned}` : '';
}

function getSafeImageUrl(raw?: string | null): string | null {
  return sanitizeImageSrc(raw);
}

export function PublicHotelRoomPage() {
  const { t } = useTranslation();
  const { slug = '', roomNumber = '' } = useParams();
  const decodedRoom = useMemo(() => {
    try {
      return decodeURIComponent(roomNumber);
    } catch {
      return roomNumber;
    }
  }, [roomNumber]);

  const requestOptions: Array<{
    type: HotelServiceRequestType;
    label: string;
    desc: string;
    icon: React.ComponentType<{ className?: string }>;
  }> = [
    {
      type: 'HOUSEKEEPING',
      label: t('publicHotelRoom.reqHousekeepingLabel'),
      desc: t('publicHotelRoom.reqHousekeepingDesc'),
      icon: Brush,
    },
    {
      type: 'ROOM_SERVICE',
      label: t('publicHotelRoom.reqRoomServiceLabel'),
      desc: t('publicHotelRoom.reqRoomServiceDesc'),
      icon: UtensilsCrossed,
    },
    {
      type: 'WAKE_UP',
      label: t('publicHotelRoom.reqWakeUpLabel'),
      desc: t('publicHotelRoom.reqWakeUpDesc'),
      icon: AlarmClock,
    },
    {
      type: 'MAINTENANCE',
      label: t('publicHotelRoom.reqMaintenanceLabel'),
      desc: t('publicHotelRoom.reqMaintenanceDesc'),
      icon: Wrench,
    },
  ];

  const [ctx, setCtx] = useState<RoomPortalContext | null>(null);
  const [loading, setLoading] = useState(true);
  const [loadError, setLoadError] = useState<string | null>(null);
  const [activeTab, setActiveTab] = useState<'menu' | 'concierge'>('menu');

  // Menu state
  const [selectedCategoryId, setSelectedCategoryId] = useState<string>('ALL');
  const [searchQuery, setSearchQuery] = useState('');
  const [cart, setCart] = useState<Record<string, number>>({});
  const [cartOpen, setCartOpen] = useState(false);
  const [guestName, setGuestName] = useState('');
  const [guestPhone, setGuestPhone] = useState('');
  const [orderNotes, setOrderNotes] = useState('');
  const [billingPreference, setBillingPreference] = useState<'ROOM_FOLIO' | 'ON_DELIVERY'>(
    'ROOM_FOLIO',
  );
  const [ordering, setOrdering] = useState(false);
  const [orderError, setOrderError] = useState<string | null>(null);
  const [orderConfirmation, setOrderConfirmation] = useState<{
    orderNumber: string;
    totalXof: number;
    billingPreference: 'ROOM_FOLIO' | 'ON_DELIVERY';
  } | null>(null);

  // Concierge state
  const [requestType, setRequestType] = useState<HotelServiceRequestType>('HOUSEKEEPING');
  const [wakeUpTime, setWakeUpTime] = useState('07:00');
  const [message, setMessage] = useState('');
  const [submittingReq, setSubmittingReq] = useState(false);
  const [reqSent, setReqSent] = useState(false);
  const [reqError, setReqError] = useState<string | null>(null);

  useEffect(() => {
    let cancelled = false;
    setLoading(true);
    setLoadError(null);
    fetch(
      `/api/public/hotel/${encodeURIComponent(slug)}/room/${encodeURIComponent(
        decodedRoom,
      )}`,
    )
      .then(async (res) => {
        const data = await res.json();
        if (!res.ok) {
          throw new Error(data?.error || t('publicHotelRoom.loadError'));
        }
        return data as RoomPortalContext;
      })
      .then((data) => {
        if (cancelled) return;
        setCtx(data);
        if (!data.menuEnabled || data.items.length === 0) {
          setActiveTab('concierge');
        }
      })
      .catch((err) => {
        if (cancelled) return;
        setLoadError(
          err instanceof Error ? err.message : t('publicHotelRoom.loadFallback'),
        );
      })
      .finally(() => {
        if (!cancelled) setLoading(false);
      });
    return () => {
      cancelled = true;
    };
  }, [slug, decodedRoom, t]);

  const filteredItems = useMemo(() => {
    if (!ctx) return [];
    const q = searchQuery.trim().toLowerCase();
    return ctx.items.filter((item) => {
      if (selectedCategoryId !== 'ALL' && item.categoryId !== selectedCategoryId) {
        return false;
      }
      if (!q) return true;
      return (
        item.name.toLowerCase().includes(q) ||
        (item.description || '').toLowerCase().includes(q)
      );
    });
  }, [ctx, searchQuery, selectedCategoryId]);

  const cartLines = useMemo(() => {
    if (!ctx) return [];
    return Object.entries(cart)
      .filter(([, qty]) => qty > 0)
      .map(([itemId, qty]) => {
        const item = ctx.items.find((i) => i.id === itemId);
        if (!item) return null;
        const unitPrice = Number(item.effectivePriceXof ?? item.priceXof ?? 0);
        return { item, qty, unitPrice, lineTotal: unitPrice * qty };
      })
      .filter(
        (line): line is { item: RoomPortalItem; qty: number; unitPrice: number; lineTotal: number } =>
          line !== null,
      );
  }, [cart, ctx]);

  const cartCount = useMemo(
    () => cartLines.reduce((acc, l) => acc + l.qty, 0),
    [cartLines],
  );
  const cartTotalXof = useMemo(
    () => cartLines.reduce((acc, l) => acc + l.lineTotal, 0),
    [cartLines],
  );

  const updateCartQty = (itemId: string, delta: number) => {
    setCart((prev) => {
      const nextQty = Math.max(0, Math.min(50, (prev[itemId] || 0) + delta));
      if (nextQty === 0) {
        const copy = { ...prev };
        delete copy[itemId];
        return copy;
      }
      return { ...prev, [itemId]: nextQty };
    });
  };

  const handlePlaceOrder = async (e: React.FormEvent) => {
    e.preventDefault();
    if (cartLines.length === 0) return;
    setOrdering(true);
    setOrderError(null);
    try {
      const idempotencyKey =
        typeof crypto !== 'undefined' && typeof crypto.randomUUID === 'function'
          ? crypto.randomUUID()
          : `${Date.now()}-${Math.random().toString(36).slice(2, 10)}`;

      const res = await fetch(
        `/api/public/hotel/${encodeURIComponent(slug)}/room/${encodeURIComponent(
          decodedRoom,
        )}/menu-order`,
        {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({
            customerName: guestName.trim(),
            customerPhone: guestPhone.trim(),
            notes: orderNotes.trim(),
            billingPreference,
            idempotencyKey,
            items: cartLines.map((line) => ({
              menuItemId: line.item.id,
              quantity: line.qty,
            })),
          }),
        },
      );
      const data = await res.json();
      if (!res.ok) throw new Error(data?.error || t('publicHotelRoom.orderError'));
      setOrderConfirmation({
        orderNumber: String(data.order?.orderNumber || ''),
        totalXof: Math.round(Number(data.order?.totalXof || cartTotalXof)),
        billingPreference,
      });
      setCart({});
      setOrderNotes('');
      setCartOpen(false);
    } catch (err) {
      setOrderError(err instanceof Error ? err.message : t('publicHotelRoom.orderErrorGeneric'));
    } finally {
      setOrdering(false);
    }
  };

  const handleConciergeSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    setSubmittingReq(true);
    setReqError(null);
    try {
      const res = await fetch(
        `/api/public/hotel/${encodeURIComponent(slug)}/room-request`,
        {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({
            roomNumber: decodedRoom,
            requestType,
            message: message.trim(),
            wakeUpTime: requestType === 'WAKE_UP' ? wakeUpTime : null,
          }),
        },
      );
      const data = await res.json();
      if (!res.ok) throw new Error(data?.error || t('publicHotelRoom.reqError'));
      setReqSent(true);
      setMessage('');
    } catch (err) {
      setReqError(err instanceof Error ? err.message : t('publicHotelRoom.reqErrorGeneric'));
    } finally {
      setSubmittingReq(false);
    }
  };

  const telHref = ctx?.hotel.phone ? sanitizeTelHref(ctx.hotel.phone) : '';
  const safeLogoUrl = getSafeImageUrl(ctx?.hotel.logoUrl);

  return (
    <div className="min-h-screen bg-[#F6F8FB] pb-28 text-slate-900">
      <div className="max-w-lg mx-auto px-4 pt-5 space-y-4">
        {/* Hero Header */}
        <header className="rounded-3xl bg-[#1D2623] text-white p-5 shadow-lg space-y-3">
          <div className="flex items-start justify-between gap-3">
            <div className="flex items-center gap-3 min-w-0">
              {safeLogoUrl ? (
                <img
                  src={safeLogoUrl}
                  alt={ctx?.hotel.name || t('publicHotelRoom.hotelFallback')}
                  className="w-11 h-11 rounded-2xl object-cover bg-white/10 shrink-0"
                />
              ) : (
                <div className="w-11 h-11 rounded-2xl bg-[#2E8A73]/20 text-[#2E8A73] dark:text-[#56C0A6] flex items-center justify-center shrink-0">
                  <BellRing className="w-5 h-5" />
                </div>
              )}
              <div className="min-w-0">
                <p className="text-[11px] font-semibold text-[#5EEAD4] uppercase tracking-wider truncate">
                  {ctx?.hotel.name || t('publicHotelRoom.portalFallback')}
                </p>
                <h1 className="text-xl font-extrabold leading-tight">
                  {t('publicHotelRoom.roomTitle', { num: decodedRoom })}
                </h1>
                {ctx && (
                  <p className="text-[11px] text-slate-300 truncate">
                    {ctx.room.roomTypeName}
                    {ctx.room.floor ? ` · ${ctx.room.floor}` : ''}
                  </p>
                )}
              </div>
            </div>
            <div className="flex items-center gap-1.5 shrink-0">
              {telHref && (
                <a
                  href={telHref}
                  className="inline-flex items-center gap-1.5 rounded-lg bg-white/10 hover:bg-white/20 px-2.5 py-1.5 text-[11px] font-medium text-white shrink-0"
                  aria-label={t('publicHotelRoom.callReceptionAria')}
                >
                  <Phone className="w-3.5 h-3.5 text-[#5EEAD4]" />
                  <span className="hidden sm:inline">{t('publicHotelRoom.reception')}</span>
                </a>
              )}
              <Link
                to={slug ? `/hotel/${encodeURIComponent(slug)}` : '/'}
                data-testid="room-portal-exit-btn"
                className="inline-flex items-center gap-1 rounded-lg border border-white/20 hover:bg-white/10 px-2.5 py-1.5 text-[11px] font-medium text-white shrink-0"
                aria-label={t('publicHotelRoom.exitAria')}
              >
                <LogOut className="w-3.5 h-3.5" />
                <span>{t('publicHotelRoom.exit')}</span>
              </Link>
            </div>
          </div>

          {ctx && (ctx.hotel.defaultCheckInTime || ctx.hotel.defaultCheckOutTime || ctx.hotel.city) && (
            <div className="flex flex-wrap items-center gap-x-4 gap-y-1 pt-2 border-t border-white/10 text-[11px] text-slate-300">
              {(ctx.hotel.defaultCheckInTime || ctx.hotel.defaultCheckOutTime) && (
                <span className="inline-flex items-center gap-1">
                  <Clock className="w-3 h-3 text-[#1F6F5C] dark:text-[#56C0A6]" />
                  {t('publicHotelRoom.checkinCheckout', {
                    checkIn: ctx.hotel.defaultCheckInTime || '14:00',
                    checkOut: ctx.hotel.defaultCheckOutTime || '12:00',
                  })}
                </span>
              )}
              {ctx.hotel.city && (
                <span className="inline-flex items-center gap-1">
                  <MapPin className="w-3 h-3 text-[#5EEAD4]" />
                  {ctx.hotel.city}
                </span>
              )}
            </div>
          )}
        </header>

        {/* Loading / Error states */}
        {loading ? (
          <div className="rounded-3xl bg-white border border-slate-200 p-8 text-center text-xs text-slate-500">
            {t('publicHotelRoom.loading')}
          </div>
        ) : loadError ? (
          <div className="rounded-3xl bg-rose-50 border border-rose-200 p-6 text-center space-y-2">
            <p className="text-sm font-extrabold text-rose-800">
              {t('publicHotelRoom.unavailableTitle')}
            </p>
            <p className="text-xs text-rose-700">{loadError}</p>
          </div>
        ) : (
          <>
            {/* Unified Switcher: Menu QR & Conciergerie */}
            <div className="grid grid-cols-2 gap-1.5 rounded-2xl bg-white border border-slate-200 p-1.5 shadow-sm">
              <button
                type="button"
                onClick={() => setActiveTab('menu')}
                className={`flex items-center justify-center gap-2 rounded-xl py-2.5 text-xs font-extrabold transition-colors cursor-pointer ${
                  activeTab === 'menu'
                    ? 'bg-[#1F6F5C] text-white shadow-sm'
                    : 'text-slate-600 hover:bg-slate-50'
                }`}
              >
                <UtensilsCrossed className="w-4 h-4" />
                <span>{t('publicHotelRoom.tabMenu')}</span>
                {cartCount > 0 && (
                  <span
                    className={`rounded-full px-1.5 py-0.5 text-[10px] font-bold ${
                      activeTab === 'menu'
                        ? 'bg-white/25 text-white'
                        : 'bg-[#1F6F5C] text-white'
                    }`}
                  >
                    {cartCount}
                  </span>
                )}
              </button>
              <button
                type="button"
                onClick={() => setActiveTab('concierge')}
                className={`flex items-center justify-center gap-2 rounded-xl py-2.5 text-xs font-extrabold transition-colors cursor-pointer ${
                  activeTab === 'concierge'
                    ? 'bg-[#2E8A73] text-white shadow-sm'
                    : 'text-slate-600 hover:bg-slate-50'
                }`}
              >
                <Sparkles className="w-4 h-4" />
                <span>{t('publicHotelRoom.tabConcierge')}</span>
              </button>
            </div>

            {/* TAB 1: MENU QR & ROOM SERVICE */}
            {activeTab === 'menu' && (
              <div className="space-y-4">
                {orderConfirmation && (
                  <div className="rounded-3xl border border-emerald-200 bg-emerald-50 p-5 space-y-2 text-xs">
                    <div className="flex items-center gap-2 text-emerald-800 font-extrabold text-sm">
                      <CheckCircle2 className="w-5 h-5 text-emerald-600 shrink-0" />
                      <span>
                        {t('publicHotelRoom.orderSentTitle', { num: orderConfirmation.orderNumber })}
                      </span>
                    </div>
                    <p className="text-emerald-700">
                      {t('publicHotelRoom.amountLabel')}
                      <strong>{formatFcfa(orderConfirmation.totalXof)}</strong> ·{' '}
                      {orderConfirmation.billingPreference === 'ROOM_FOLIO'
                        ? t('publicHotelRoom.billingFolioDesc')
                        : t('publicHotelRoom.billingDeliveryDesc')}
                    </p>
                    <p className="text-[11px] text-emerald-700/90">
                      {t('publicHotelRoom.orderSentFollowup', { num: decodedRoom })}
                    </p>
                    <button
                      type="button"
                      onClick={() => setOrderConfirmation(null)}
                      className="mt-1 inline-flex items-center rounded-lg bg-emerald-600 px-3 py-1.5 text-[11px] font-bold text-white cursor-pointer"
                    >
                      {t('publicHotelRoom.newOrder')}
                    </button>
                  </div>
                )}

                {ctx?.linkedQrToken && (
                  <Link
                    to={`/q/${encodeURIComponent(ctx.linkedQrToken)}`}
                    className="flex items-center justify-between gap-2 rounded-2xl border border-[#1F6F5C]/30 bg-[#FFF5EE] px-4 py-3 text-xs font-bold text-[#9A3412] hover:bg-[#FFEDE0]"
                  >
                    <span className="inline-flex items-center gap-2">
                      <UtensilsCrossed className="w-4 h-4 text-[#1F6F5C] dark:text-[#56C0A6]" />
                      <span>{t('publicHotelRoom.linkedTableQr')}</span>
                    </span>
                    <ExternalLink className="w-3.5 h-3.5 shrink-0" />
                  </Link>
                )}

                {!ctx?.menuEnabled || ctx.items.length === 0 ? (
                  <div className="rounded-3xl border border-slate-200 bg-white p-6 text-center space-y-3 text-xs">
                    <UtensilsCrossed className="w-8 h-8 mx-auto text-slate-300" />
                    <p className="font-extrabold text-slate-800">
                      {t('publicHotelRoom.menuUnavailableTitle')}
                    </p>
                    <p className="text-slate-500">
                      {t('publicHotelRoom.menuUnavailableDesc')}
                    </p>
                    <button
                      type="button"
                      onClick={() => {
                        setRequestType('ROOM_SERVICE');
                        setActiveTab('concierge');
                      }}
                      className="rounded-xl bg-[#2E8A73] px-4 py-2 font-bold text-white cursor-pointer"
                    >
                      {t('publicHotelRoom.requestRoomService')}
                    </button>
                  </div>
                ) : (
                  <>
                    {/* Search & Category filters */}
                    <div className="space-y-2.5">
                      <div className="relative">
                        <Search className="w-4 h-4 text-slate-400 absolute left-3.5 top-1/2 -translate-y-1/2" />
                        <input
                          type="search"
                          value={searchQuery}
                          onChange={(e) => setSearchQuery(e.target.value)}
                          placeholder={t('publicHotelRoom.searchPlaceholder')}
                          className="w-full rounded-2xl border border-slate-200 bg-white pl-10 pr-4 py-2.5 text-xs font-medium outline-none focus:border-[#1F6F5C]"
                        />
                      </div>

                      <div className="flex gap-1.5 overflow-x-auto pb-1">
                        <button
                          type="button"
                          onClick={() => setSelectedCategoryId('ALL')}
                          className={`shrink-0 rounded-xl px-3.5 py-1.5 text-[11px] font-bold border cursor-pointer ${
                            selectedCategoryId === 'ALL'
                              ? 'bg-[#1D2623] text-white border-[#1D2623]'
                              : 'bg-white text-slate-600 border-slate-200'
                          }`}
                        >
                          {t('publicHotelRoom.allCount', { count: ctx.items.length })}
                        </button>
                        {ctx.categories.map((cat) => (
                          <button
                            key={cat.id}
                            type="button"
                            onClick={() => setSelectedCategoryId(cat.id)}
                            className={`shrink-0 rounded-xl px-3.5 py-1.5 text-[11px] font-bold border cursor-pointer ${
                              selectedCategoryId === cat.id
                                ? 'bg-[#1D2623] text-white border-[#1D2623]'
                                : 'bg-white text-slate-600 border-slate-200'
                            }`}
                          >
                            {cat.name}
                          </button>
                        ))}
                      </div>
                    </div>

                    {/* Menu Items List */}
                    {filteredItems.length === 0 ? (
                      <div className="rounded-2xl border border-slate-200 bg-white p-6 text-center text-xs text-slate-500">
                        {t('publicHotelRoom.noMatch')}
                      </div>
                    ) : (
                      <div className="space-y-2.5">
                        {filteredItems.map((item) => {
                          const qty = cart[item.id] || 0;
                          const price = Number(item.effectivePriceXof ?? item.priceXof ?? 0);
                          const hasPromo =
                            item.effectivePriceXof !== undefined &&
                            item.effectivePriceXof < item.priceXof;
                          const safeImg = getSafeImageUrl(item.imageUrl);
                          return (
                            <div
                              key={item.id}
                              className="flex items-center gap-3 rounded-2xl border border-slate-200 bg-white p-3 shadow-xs"
                            >
                              {safeImg ? (
                                <img
                                  src={safeImg}
                                  alt={item.name}
                                  className="w-16 h-16 rounded-xl object-cover shrink-0 bg-slate-100"
                                />
                              ) : (
                                <div className="w-16 h-16 rounded-xl bg-slate-100 flex items-center justify-center shrink-0 text-slate-300">
                                  <UtensilsCrossed className="w-5 h-5" />
                                </div>
                              )}
                              <div className="flex-1 min-w-0">
                                <div className="flex items-center gap-1.5">
                                  <h3 className="text-xs font-extrabold text-slate-900 truncate">
                                    {item.name}
                                  </h3>
                                  {item.promoLabel && (
                                    <span className="shrink-0 rounded-md bg-orange-100 px-1.5 py-0.5 text-[9px] font-bold text-[#185849]">
                                      {item.promoLabel}
                                    </span>
                                  )}
                                </div>
                                {item.description && (
                                  <p className="text-[11px] text-slate-500 line-clamp-2 mt-0.5">
                                    {item.description}
                                  </p>
                                )}
                                <div className="mt-1.5 flex items-center gap-2">
                                  <span className="text-xs font-extrabold text-[#1D2623] tabular-nums">
                                    {formatFcfa(price)}
                                  </span>
                                  {hasPromo && (
                                    <span className="text-[10px] text-slate-400 line-through tabular-nums">
                                      {formatFcfa(item.priceXof)}
                                    </span>
                                  )}
                                </div>
                              </div>
                              <div className="shrink-0">
                                {qty === 0 ? (
                                  <button
                                    type="button"
                                    onClick={() => updateCartQty(item.id, 1)}
                                    aria-label={t('publicHotelRoom.addAria', { name: item.name })}
                                    className="w-9 h-9 rounded-xl bg-[#1F6F5C] hover:bg-[#185849] text-white flex items-center justify-center cursor-pointer"
                                  >
                                    <Plus className="w-4 h-4" />
                                  </button>
                                ) : (
                                  <div className="flex items-center gap-1 rounded-xl bg-slate-100 p-1">
                                    <button
                                      type="button"
                                      onClick={() => updateCartQty(item.id, -1)}
                                      aria-label={t('publicHotelRoom.removeAria', { name: item.name })}
                                      className="w-7 h-7 rounded-lg bg-white text-slate-700 flex items-center justify-center shadow-xs cursor-pointer"
                                    >
                                      <Minus className="w-3.5 h-3.5" />
                                    </button>
                                    <span className="w-5 text-center text-xs font-extrabold tabular-nums">
                                      {qty}
                                    </span>
                                    <button
                                      type="button"
                                      onClick={() => updateCartQty(item.id, 1)}
                                      aria-label={t('publicHotelRoom.addMoreAria', { name: item.name })}
                                      className="w-7 h-7 rounded-lg bg-[#1F6F5C] text-white flex items-center justify-center cursor-pointer"
                                    >
                                      <Plus className="w-3.5 h-3.5" />
                                    </button>
                                  </div>
                                )}
                              </div>
                            </div>
                          );
                        })}
                      </div>
                    )}
                  </>
                )}
              </div>
            )}

            {/* TAB 2: CONCIERGERIE HÔTEL */}
            {activeTab === 'concierge' && (
              <div>
                {reqSent ? (
                  <div className="rounded-3xl border border-emerald-200 bg-white p-8 text-center space-y-4">
                    <CheckCircle2 className="w-12 h-12 mx-auto text-emerald-600" />
                    <h2 className="text-lg font-extrabold">
                      {t('publicHotelRoom.reqSentTitle')}
                    </h2>
                    <p className="text-xs text-slate-600">
                      {t('publicHotelRoom.reqSentDesc', { num: decodedRoom })}
                    </p>
                    <button
                      type="button"
                      onClick={() => setReqSent(false)}
                      className="rounded-xl bg-[#2E8A73] text-white px-5 py-2.5 text-xs font-bold cursor-pointer"
                    >
                      {t('publicHotelRoom.anotherRequest')}
                    </button>
                  </div>
                ) : (
                  <form
                    onSubmit={handleConciergeSubmit}
                    className="rounded-3xl border border-slate-200 bg-white p-5 space-y-4 text-xs shadow-sm"
                  >
                    <p className="font-extrabold text-slate-800">
                      {t('publicHotelRoom.conciergePrompt')}
                    </p>
                    <div className="grid grid-cols-2 gap-2.5">
                      {requestOptions.map((opt) => {
                        const Icon = opt.icon;
                        const active = requestType === opt.type;
                        return (
                          <button
                            key={opt.type}
                            type="button"
                            onClick={() => setRequestType(opt.type)}
                            className={`rounded-2xl border-2 p-3 text-left space-y-1 cursor-pointer transition-colors ${
                              active
                                ? 'border-[#2E8A73] bg-[#2E8A73]/10'
                                : 'border-slate-200 hover:border-slate-300'
                            }`}
                          >
                            <Icon className="w-5 h-5 text-[#2E8A73] dark:text-[#56C0A6]" />
                            <div className="font-extrabold text-slate-900">{opt.label}</div>
                            <div className="text-[10px] text-slate-500">{opt.desc}</div>
                          </button>
                        );
                      })}
                    </div>

                    {requestType === 'WAKE_UP' && (
                      <div>
                        <label className="block font-semibold text-slate-700 mb-1">
                          {t('publicHotelRoom.desiredTime')}
                        </label>
                        <input
                          type="time"
                          value={wakeUpTime}
                          onChange={(e) => setWakeUpTime(e.target.value)}
                          className="w-full rounded-xl border border-slate-300 px-3 py-2 font-bold"
                        />
                      </div>
                    )}

                    <div>
                      <label className="block font-semibold text-slate-700 mb-1">
                        {t('publicHotelRoom.detailsOptional')}
                      </label>
                      <textarea
                        rows={3}
                        value={message}
                        onChange={(e) => setMessage(e.target.value)}
                        placeholder={t('publicHotelRoom.detailsPlaceholder')}
                        className="w-full rounded-xl border border-slate-300 px-3 py-2"
                      />
                    </div>

                    {reqError && (
                      <p className="rounded-xl bg-rose-50 border border-rose-200 px-3 py-2 text-rose-700 font-semibold">
                        {reqError}
                      </p>
                    )}

                    <button
                      type="submit"
                      disabled={submittingReq}
                      className="w-full rounded-xl bg-[#2E8A73] hover:bg-[#23725E] text-white py-3 font-extrabold disabled:opacity-50 cursor-pointer"
                    >
                      {submittingReq ? t('publicHotelRoom.sending') : t('publicHotelRoom.sendConcierge')}
                    </button>
                  </form>
                )}
              </div>
            )}
          </>
        )}
      </div>

      {/* Sticky Cart Bar */}
      {activeTab === 'menu' && cartCount > 0 && !cartOpen && (
        <div className="fixed inset-x-0 bottom-0 p-4 bg-gradient-to-t from-[#F6F8FB] via-[#F6F8FB] to-transparent">
          <div className="max-w-lg mx-auto">
            <button
              type="button"
              onClick={() => setCartOpen(true)}
              className="w-full flex items-center justify-between rounded-2xl bg-[#1D2623] text-white px-5 py-3.5 shadow-xl cursor-pointer"
            >
              <span className="flex items-center gap-2.5 text-xs font-extrabold">
                <span className="inline-flex items-center justify-center w-6 h-6 rounded-lg bg-[#1F6F5C] text-white tabular-nums">
                  {cartCount}
                </span>
                <ShoppingBag className="w-4 h-4 text-[#5EEAD4]" />
                <span>{t('publicHotelRoom.viewRoomOrder')}</span>
              </span>
              <span className="text-sm font-extrabold tabular-nums">
                {formatFcfa(cartTotalXof)}
              </span>
            </button>
          </div>
        </div>
      )}

      {/* Cart Checkout Modal */}
      {cartOpen && (
        <div className="fixed inset-0 z-50 bg-slate-900/60 backdrop-blur-xs flex items-end sm:items-center justify-center p-0 sm:p-4">
          <div className="w-full max-w-lg rounded-t-3xl sm:rounded-3xl bg-white max-h-[90vh] flex flex-col overflow-hidden shadow-2xl">
            <div className="flex items-center justify-between px-5 py-4 border-b border-slate-200">
              <div>
                <h2 className="text-sm font-extrabold text-slate-900">
                  {t('publicHotelRoom.cartTitle', { num: decodedRoom })}
                </h2>
                <p className="text-[11px] text-slate-500">
                  {t('publicHotelRoom.cartSubtitle')}
                </p>
              </div>
              <button
                type="button"
                onClick={() => setCartOpen(false)}
                aria-label={t('publicHotelRoom.closeCartAria')}
                className="rounded-lg p-1.5 hover:bg-slate-100 cursor-pointer"
              >
                <X className="w-4 h-4" />
              </button>
            </div>

            <form onSubmit={handlePlaceOrder} className="flex-1 overflow-y-auto p-5 space-y-4 text-xs">
              <div className="divide-y divide-slate-100 rounded-2xl border border-slate-200 bg-slate-50 px-3">
                {cartLines.map(({ item, qty, lineTotal }) => (
                  <div key={item.id} className="py-2.5 flex items-center justify-between gap-2">
                    <div className="min-w-0">
                      <p className="font-bold text-slate-900 truncate">{item.name}</p>
                      <p className="text-[11px] text-slate-500 tabular-nums">
                        {qty} × {formatFcfa(lineTotal / qty)}
                      </p>
                    </div>
                    <div className="flex items-center gap-2 shrink-0">
                      <span className="font-extrabold tabular-nums">
                        {formatFcfa(lineTotal)}
                      </span>
                      <button
                        type="button"
                        onClick={() => updateCartQty(item.id, -1)}
                        className="w-6 h-6 rounded-lg border border-slate-200 bg-white flex items-center justify-center cursor-pointer"
                      >
                        <Minus className="w-3 h-3" />
                      </button>
                    </div>
                  </div>
                ))}
              </div>

              <div className="space-y-2">
                <p className="font-bold text-slate-700">
                  {t('publicHotelRoom.billingMethodTitle')}
                </p>
                <div className="grid grid-cols-2 gap-2">
                  <button
                    type="button"
                    onClick={() => setBillingPreference('ROOM_FOLIO')}
                    className={`rounded-xl border-2 p-2.5 text-left cursor-pointer ${
                      billingPreference === 'ROOM_FOLIO'
                        ? 'border-[#2E8A73] bg-[#2E8A73]/10'
                        : 'border-slate-200'
                    }`}
                  >
                    <p className="font-extrabold text-slate-900">
                      {t('publicHotelRoom.folioTitle')}
                    </p>
                    <p className="text-[10px] text-slate-500">
                      {t('publicHotelRoom.folioDesc')}
                    </p>
                  </button>
                  <button
                    type="button"
                    onClick={() => setBillingPreference('ON_DELIVERY')}
                    className={`rounded-xl border-2 p-2.5 text-left cursor-pointer ${
                      billingPreference === 'ON_DELIVERY'
                        ? 'border-[#1F6F5C] bg-[#1F6F5C]/10'
                        : 'border-slate-200'
                    }`}
                  >
                    <p className="font-extrabold text-slate-900">
                      {t('publicHotelRoom.onDeliveryTitle')}
                    </p>
                    <p className="text-[10px] text-slate-500">
                      {t('publicHotelRoom.onDeliveryDesc')}
                    </p>
                  </button>
                </div>
              </div>

              <div className="grid grid-cols-1 sm:grid-cols-2 gap-2.5">
                <div>
                  <label className="block font-semibold text-slate-600 mb-1">
                    {t('publicHotelRoom.yourNameLabel')}
                  </label>
                  <input
                    type="text"
                    value={guestName}
                    onChange={(e) => setGuestName(e.target.value)}
                    placeholder={t('publicHotelRoom.yourNamePlaceholder')}
                    className="w-full rounded-xl border border-slate-300 px-3 py-2"
                  />
                </div>
                <div>
                  <label className="block font-semibold text-slate-600 mb-1">
                    {t('publicHotelRoom.phoneLabel')}
                  </label>
                  <input
                    type="tel"
                    value={guestPhone}
                    onChange={(e) => setGuestPhone(e.target.value)}
                    placeholder="+225…"
                    className="w-full rounded-xl border border-slate-300 px-3 py-2"
                  />
                </div>
              </div>

              <div>
                <label className="block font-semibold text-slate-600 mb-1">
                  {t('publicHotelRoom.notesLabel')}
                </label>
                <textarea
                  rows={2}
                  value={orderNotes}
                  onChange={(e) => setOrderNotes(e.target.value)}
                  placeholder={t('publicHotelRoom.notesPlaceholder')}
                  className="w-full rounded-xl border border-slate-300 px-3 py-2"
                />
              </div>

              {orderError && (
                <p className="rounded-xl bg-rose-50 border border-rose-200 px-3 py-2 text-rose-700 font-semibold">
                  {orderError}
                </p>
              )}

              <div className="flex items-center justify-between pt-2 border-t border-slate-200">
                <span className="text-slate-600 font-semibold">
                  {t('publicHotelRoom.totalEstimatedTtc')}
                </span>
                <span className="text-lg font-extrabold text-[#1D2623] tabular-nums">
                  {formatFcfa(cartTotalXof)}
                </span>
              </div>

              <button
                type="submit"
                disabled={ordering || cartLines.length === 0}
                className="w-full rounded-xl bg-[#1F6F5C] hover:bg-[#185849] text-white py-3 font-extrabold disabled:opacity-50 cursor-pointer"
              >
                {ordering ? t('publicHotelRoom.sendingKitchen') : t('publicHotelRoom.orderToRoom')}
              </button>
            </form>
          </div>
        </div>
      )}
    </div>
  );
}
