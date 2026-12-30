import React, { useEffect, useMemo, useState } from 'react';
import { useTranslation } from 'react-i18next';
import { Link } from 'react-router-dom';
import QRCode from 'qrcode';
import {
  BellRing,
  Copy,
  Download,
  ExternalLink,
  Printer,
  QrCode,
  Search,
  Sparkles,
  UtensilsCrossed,
} from 'lucide-react';
import { useAuth } from '../../app/providers/AuthProvider';
import { useToast } from '../../components/Toast';
import { triggerScopedPrint } from '../../utils/printMode';
import { HOTEL_ROOM_STATUS_LABELS, type HotelRoom } from '../../shared/hotel';
import { ROOM_STATUS_BADGE } from './hotelUi';

function RoomQrImage({
  url,
  alt,
  sizeClass = 'w-40 h-40',
}: {
  url: string;
  alt: string;
  sizeClass?: string;
}) {
  const { t } = useTranslation();
  const [src, setSrc] = useState<string | null>(null);
  const [failed, setFailed] = useState(false);

  useEffect(() => {
    let active = true;
    setSrc(null);
    setFailed(false);
    QRCode.toDataURL(url, {
      errorCorrectionLevel: 'M',
      margin: 2,
      width: 360,
      color: { dark: '#1D2623', light: '#FFFFFF' },
    })
      .then((dataUrl) => {
        if (active) setSrc(dataUrl);
      })
      .catch(() => {
        if (active) setFailed(true);
      });
    return () => {
      active = false;
    };
  }, [url]);

  if (failed) {
    return (
      <div
        role="alert"
        className={`${sizeClass} flex items-center justify-center rounded-xl bg-rose-50 text-rose-700 text-[11px] p-2 text-center`}
      >
        {t('hotelRoomQr.qrUnavailable')}
      </div>
    );
  }

  if (!src) {
    return (
      <div
        role="status"
        className={`${sizeClass} flex items-center justify-center rounded-xl bg-slate-50 text-slate-400 text-[11px]`}
      >
        {t('hotelRoomQr.generating')}
      </div>
    );
  }

  return <img src={src} alt={alt} className={`${sizeClass} object-contain rounded-lg`} />;
}

export function buildRoomPortalUrl(slug: string, roomNumber: string): string {
  const origin = typeof window !== 'undefined' ? window.location.origin : '';
  return `${origin}/hotel/${encodeURIComponent(slug)}/room/${encodeURIComponent(roomNumber)}`;
}

export function buildRoomQrSvgEndpoint(slug: string, roomNumber: string): string {
  return `/api/public/hotel/${encodeURIComponent(slug)}/room/${encodeURIComponent(
    roomNumber,
  )}/qr-image`;
}

export function HotelRoomQrPanel({
  rooms,
  highlightRoomId,
}: {
  rooms: HotelRoom[];
  highlightRoomId?: string | null;
}) {
  const { t } = useTranslation();
  const { user, hasFeature } = useAuth();
  const { notify } = useToast();
  const slug = user?.restaurantSlug || 'mon-hotel';
  const hotelLabel = user?.restaurantName || t('hotelRoomQr.defaultHotel');
  const hasQrMenuFeature = hasFeature('qr_menu');

  const [search, setSearch] = useState('');
  const [floorFilter, setFloorFilter] = useState<string>('ALL');
  const [printRoomId, setPrintRoomId] = useState<string | null>(null);

  const activeRooms = useMemo(() => rooms.filter((r) => r.active), [rooms]);
  const floors = useMemo(
    () => Array.from(new Set(activeRooms.map((r) => r.floor).filter(Boolean))).sort(),
    [activeRooms],
  );

  const filteredRooms = useMemo(() => {
    const q = search.trim().toLowerCase();
    return activeRooms.filter((r) => {
      if (floorFilter !== 'ALL' && r.floor !== floorFilter) return false;
      if (!q) return true;
      return (
        r.number.toLowerCase().includes(q) ||
        (r.roomTypeName || '').toLowerCase().includes(q) ||
        (r.floor || '').toLowerCase().includes(q)
      );
    });
  }, [activeRooms, floorFilter, search]);

  const roomsToPrint = useMemo(() => {
    if (printRoomId) {
      return activeRooms.filter((r) => r.id === printRoomId);
    }
    return filteredRooms;
  }, [activeRooms, filteredRooms, printRoomId]);

  const copyRoomLink = async (room: HotelRoom) => {
    const url = buildRoomPortalUrl(slug, room.number);
    try {
      await navigator.clipboard.writeText(url);
      notify(t('hotelRoomQr.copied', { number: room.number }), 'success');
    } catch {
      notify(t('hotelRoomQr.copyError'), 'error');
    }
  };

  const handlePrint = (singleRoomId?: string) => {
    setPrintRoomId(singleRoomId || null);
    window.setTimeout(() => {
      triggerScopedPrint('qr-chevalet-a6', { a6PageSize: true });
    }, 120);
  };

  return (
    <div className="space-y-4">
      {/* Screen Toolbar */}
      <div className="qr-chevalet-screen-only rounded-2xl border border-[var(--rm-border)] bg-[var(--rm-surface)] p-4 space-y-3">
        <div className="flex flex-wrap items-center justify-between gap-3">
          <div className="space-y-0.5">
            <h2 className="text-sm font-extrabold text-[var(--rm-ink)] flex items-center gap-2">
              <QrCode className="w-4 h-4 text-[#2E8A73] dark:text-[#56C0A6]" />
              <span>{t('hotelRoomQr.title')}</span>
            </h2>
            <p className="text-xs text-[var(--rm-ink-muted)]">
              {t('hotelRoomQr.subtitlePrefix')}<strong>{t('hotelRoomQr.subtitleMenu')}</strong>
              {t('hotelRoomQr.subtitleAnd')}<strong>{t('hotelRoomQr.subtitleConcierge')}</strong>
              {t('hotelRoomQr.subtitleSuffix')}
            </p>
          </div>
          <div className="flex flex-wrap items-center gap-2">
            <Link
              to="/app/hotel/housekeeping?tab=requests"
              className="inline-flex items-center gap-1.5 rounded-xl border border-[var(--rm-border)] bg-[var(--rm-surface-soft)] px-3 py-2 text-xs font-bold text-[var(--rm-ink)] hover:border-[#2E8A73]"
            >
              <BellRing className="w-3.5 h-3.5 text-[#2E8A73] dark:text-[#56C0A6]" />
              <span>{t('hotelRoomQr.requestsReceived')}</span>
            </Link>
            <button
              type="button"
              onClick={() => handlePrint()}
              disabled={filteredRooms.length === 0}
              className="inline-flex items-center gap-1.5 rounded-xl bg-[#1D2623] hover:bg-[#27332F] dark:bg-[#1F6F5C] text-white px-3.5 py-2 text-xs font-bold disabled:opacity-50 cursor-pointer"
            >
              <Printer className="w-3.5 h-3.5" />
              <span>{t('hotelRoomQr.printA6', { count: filteredRooms.length })}</span>
            </button>
          </div>
        </div>

        <div className="flex flex-wrap items-center gap-2">
          <span className="inline-flex items-center gap-1.5 rounded-lg bg-[#1F6F5C]/12 text-[#185849] dark:text-[#FDBA74] px-2.5 py-1 text-[11px] font-bold">
            <UtensilsCrossed className="w-3 h-3" />
            {hasQrMenuFeature ? t('hotelRoomQr.qrMenuActive') : t('hotelRoomQr.qrMenuInactive')}
          </span>
          <span className="inline-flex items-center gap-1.5 rounded-lg bg-[#2E8A73]/12 text-[#1B5B4B] dark:text-[#5EEAD4] px-2.5 py-1 text-[11px] font-bold">
            <Sparkles className="w-3 h-3" />
            {t('hotelRoomQr.conciergeConnected')}
          </span>
        </div>

        <div className="flex flex-wrap items-center gap-2 pt-1">
          <div className="relative flex-1 min-w-[200px]">
            <Search className="w-3.5 h-3.5 text-[var(--rm-ink-muted)] absolute left-3 top-1/2 -translate-y-1/2" />
            <input
              type="search"
              value={search}
              onChange={(e) => setSearch(e.target.value)}
              placeholder={t('hotelRoomQr.searchPlaceholder')}
              className="w-full rounded-xl border border-[var(--rm-border)] bg-[var(--rm-surface-soft)] pl-9 pr-3 py-2 text-xs outline-none focus:border-[#2E8A73]"
            />
          </div>
          {floors.length > 0 && (
            <div className="flex flex-wrap gap-1.5">
              <button
                type="button"
                onClick={() => setFloorFilter('ALL')}
                className={`rounded-lg border px-2.5 py-1.5 text-xs font-semibold cursor-pointer ${
                  floorFilter === 'ALL'
                    ? 'bg-[#2E8A73] text-white border-[#2E8A73]'
                    : 'border-[var(--rm-border)] text-[var(--rm-ink-muted)]'
                }`}
              >
                {t('hotelRoomQr.allFloors')}
              </button>
              {floors.map((f) => (
                <button
                  key={f}
                  type="button"
                  onClick={() => setFloorFilter(f)}
                  className={`rounded-lg border px-2.5 py-1.5 text-xs font-semibold cursor-pointer ${
                    floorFilter === f
                      ? 'bg-[#2E8A73] text-white border-[#2E8A73]'
                      : 'border-[var(--rm-border)] text-[var(--rm-ink-muted)]'
                  }`}
                >
                  {f}
                </button>
              ))}
            </div>
          )}
        </div>
      </div>

      {/* Room QR Cards Grid */}
      {filteredRooms.length === 0 ? (
        <div className="qr-chevalet-screen-only rounded-2xl border border-[var(--rm-border)] bg-[var(--rm-surface)] p-10 text-center text-xs text-[var(--rm-ink-muted)]">
          {t('hotelRoomQr.empty')}
        </div>
      ) : (
        <div className="qr-chevalet-screen-only grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 xl:grid-cols-4 gap-4">
          {filteredRooms.map((room) => {
            const url = buildRoomPortalUrl(slug, room.number);
            const svgEndpoint = buildRoomQrSvgEndpoint(slug, room.number);
            const isHighlighted = highlightRoomId === room.id;
            return (
              <div
                key={room.id}
                className={`rounded-2xl border bg-[var(--rm-surface)] p-4 flex flex-col items-center text-center gap-3 transition-shadow ${
                  isHighlighted
                    ? 'border-[#2E8A73] ring-2 ring-[#2E8A73]/30 shadow-md'
                    : 'border-[var(--rm-border)]'
                }`}
              >
                <div className="w-full flex items-center justify-between gap-2 text-left">
                  <div className="min-w-0">
                    <div className="text-sm font-extrabold text-[var(--rm-ink)]">
                      {t('hotelRoomQr.roomLabel', { number: room.number })}
                    </div>
                    <div className="text-[11px] text-[var(--rm-ink-muted)] truncate">
                      {room.roomTypeName}
                      {room.floor ? ` · ${room.floor}` : ''}
                    </div>
                  </div>
                  <span
                    className={`shrink-0 rounded-md border px-2 py-0.5 text-[10px] font-bold ${ROOM_STATUS_BADGE[room.status]}`}
                  >
                    {t(`hotelEnums.roomStatus.${room.status}`, { defaultValue: HOTEL_ROOM_STATUS_LABELS[room.status] })}
                  </span>
                </div>

                <div className="rounded-2xl border border-slate-200 bg-white p-2.5 shadow-xs">
                  <RoomQrImage
                    url={url}
                    alt={t('hotelRoomQr.qrAlt', { number: room.number })}
                    sizeClass="w-36 h-36"
                  />
                </div>

                <div className="flex flex-wrap items-center justify-center gap-1.5 text-[10px] font-bold">
                  <span className="inline-flex items-center gap-1 rounded-md bg-[#E6F0ED] text-[#185849] px-2 py-0.5">
                    <UtensilsCrossed className="w-2.5 h-2.5" /> {t('hotelRoomQr.badgeMenu')}
                  </span>
                  <span className="inline-flex items-center gap-1 rounded-md bg-teal-50 text-[#1B5B4B] dark:text-[#56C0A6] px-2 py-0.5">
                    <Sparkles className="w-2.5 h-2.5" /> {t('hotelRoomQr.badgeConcierge')}
                  </span>
                </div>

                <div className="w-full grid grid-cols-2 gap-1.5 pt-1 text-[11px] font-bold">
                  <button
                    type="button"
                    onClick={() => void copyRoomLink(room)}
                    className="inline-flex items-center justify-center gap-1 rounded-lg border border-[var(--rm-border)] px-2 py-1.5 text-[var(--rm-ink)] hover:bg-[var(--rm-surface-soft)] cursor-pointer"
                  >
                    <Copy className="w-3 h-3" />
                    <span>{t('hotelRoomQr.copy')}</span>
                  </button>
                  <button
                    type="button"
                    onClick={() => handlePrint(room.id)}
                    className="inline-flex items-center justify-center gap-1 rounded-lg border border-[var(--rm-border)] px-2 py-1.5 text-[var(--rm-ink)] hover:bg-[var(--rm-surface-soft)] cursor-pointer"
                  >
                    <Printer className="w-3 h-3" />
                    <span>{t('hotelRoomQr.print')}</span>
                  </button>
                  <a
                    href={svgEndpoint}
                    download={`qr-chambre-${room.number}.svg`}
                    className="inline-flex items-center justify-center gap-1 rounded-lg border border-[var(--rm-border)] px-2 py-1.5 text-[var(--rm-ink)] hover:bg-[var(--rm-surface-soft)]"
                  >
                    <Download className="w-3 h-3" />
                    <span>SVG</span>
                  </a>
                  <Link
                    to={`/hotel/${encodeURIComponent(slug)}/room/${encodeURIComponent(
                      room.number,
                    )}`}
                    className="inline-flex items-center justify-center gap-1 rounded-lg bg-[#2E8A73] text-white px-2 py-1.5 hover:bg-[#23725E]"
                  >
                    <ExternalLink className="w-3 h-3" />
                    <span>{t('hotelRoomQr.open')}</span>
                  </Link>
                </div>
              </div>
            );
          })}
        </div>
      )}

      {/* A6 Print Stage (hidden on screen, shown in print mode) */}
      <div className="qr-chevalet-print-stage hidden">
        {roomsToPrint.map((room) => {
          const url = buildRoomPortalUrl(slug, room.number);
          return (
            <div
              key={room.id}
              className="qr-chevalet-a6-sheet flex flex-col items-center justify-between p-6 bg-white text-[#1D2623] text-center"
            >
              <div className="space-y-1">
                <p className="text-[11px] font-bold uppercase tracking-[0.2em] text-[#2E8A73] dark:text-[#56C0A6]">
                  {hotelLabel}
                </p>
                <h2 className="text-3xl font-extrabold">{t('hotelRoomQr.roomLabel', { number: room.number })}</h2>
                <p className="text-xs text-slate-500">
                  {room.roomTypeName}
                  {room.floor ? ` · ${room.floor}` : ''}
                </p>
              </div>

              <div className="p-3 rounded-2xl border-2 border-[#1D2623] bg-white">
                <RoomQrImage
                  url={url}
                  alt={t('hotelRoomQr.qrAlt', { number: room.number })}
                  sizeClass="w-48 h-48"
                />
              </div>

              <div className="space-y-1.5">
                <p className="text-xs font-extrabold uppercase tracking-wide text-[#1D2623]">
                  {t('hotelRoomQr.scanPrompt')}
                </p>
                <p className="text-[11px] text-slate-600 leading-snug">
                  <strong>{t('hotelRoomQr.scanMenuLine')}</strong>{t('hotelRoomQr.scanMenuDesc')}
                  <br />
                  <strong>{t('hotelRoomQr.scanConciergeLine')}</strong>{t('hotelRoomQr.scanConciergeDesc')}
                </p>
              </div>
            </div>
          );
        })}
      </div>
    </div>
  );
}
