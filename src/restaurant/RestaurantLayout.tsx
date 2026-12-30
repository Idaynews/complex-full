import React, { useCallback, useEffect, useRef, useState } from 'react';
import { Link, useLocation, useNavigate } from 'react-router-dom';
import {
  ArrowLeftRight,
  ArrowRight,
  BarChart3,
  BedDouble,
  BellRing,
  BookOpen,
  Briefcase,
  Brush,
  Building2,
  CalendarCheck,
  CalendarClock,
  CalendarRange,
  Check,
  KeyRound,
  ChefHat,
  ClipboardList,
  CreditCard,
  Eye,
  LayoutDashboard,
  LayoutGrid,
  MapPin,
  MessageSquare,
  Package,
  Plus,
  QrCode,
  Receipt,
  Scale,
  Settings,
  Smartphone,
  Sparkles,
  Star,
  Stethoscope,
  StickyNote,
  User,
  UserCheck,
  Users,
  Utensils,
  Wallet,
  X,
} from 'lucide-react';
import { useTranslation } from 'react-i18next';
import {
  AppShell,
  type NavItem,
  type NavSection,
  type ShellAlert,
} from '../components/AppShell';
import { useAuth } from '../app/providers/AuthProvider';
import { useRestaurantTheme } from '../app/hooks/useRestaurantTheme';
import { useWebSocketRoom } from '../hooks/useWebSocket';
import { apiFetch } from '../services/api';
import { formatFcfa, formatTimeFr, getOrderStatusLabel } from '../utils/format';
import {
  filterGroupSidebarNavSectionsByPermission,
  filterHotelSidebarNavSectionsByPermission,
  filterSidebarNavSectionsByPermission,
  type RestaurantNavIconKey,
} from './restaurantMenuConfig';
import {
  HOTEL_SERVICE_REQUEST_TYPE_LABELS,
  type HotelServiceRequest,
} from '../shared/hotel';
import type {
  NotificationOrderDetails,
  RestaurantNotification,
  TableCall,
} from '../types';

const ICON_MAP: Record<RestaurantNavIconKey, NavItem['icon']> = {
  dashboard: LayoutDashboard,
  pos: CreditCard,
  orders: ClipboardList,
  floor: LayoutGrid,
  kitchen: ChefHat,
  smartphone: Smartphone,
  menu: Utensils,
  stocks: Package,
  reservations: CalendarClock,
  customers: UserCheck,
  reviews: Star,
  finance: BarChart3,
  accounting: BookOpen,
  management: Briefcase,
  staff: Users,
  subscription: Sparkles,
  diagnostic: Stethoscope,
  settings: Settings,
  qr: QrCode,
  plus: Plus,
  hotel: BedDouble,
  hotelStays: CalendarCheck,
  hotelCashier: Receipt,
  hotelCalendar: CalendarRange,
  hotelGuests: UserCheck,
  hotelRooms: KeyRound,
  hotelHousekeeping: Brush,
  hotelFinance: Wallet,
  hotelStaff: Users,
  hotelSettings: Settings,
  complexDirection: Building2,
  groupClearing: ArrowLeftRight,
  groupComms: MessageSquare,
  groupAccounting: Scale,
};

function playTableCallChime() {
  try {
    const AudioCtx =
      window.AudioContext ||
      (window as unknown as { webkitAudioContext?: typeof AudioContext })
        .webkitAudioContext;
    if (!AudioCtx) return;
    const ctx = new AudioCtx();
    const osc = ctx.createOscillator();
    const gain = ctx.createGain();
    osc.type = 'sine';
    osc.frequency.setValueAtTime(784, ctx.currentTime);
    osc.frequency.setValueAtTime(1046.5, ctx.currentTime + 0.12);
    gain.gain.setValueAtTime(0.08, ctx.currentTime);
    gain.gain.exponentialRampToValueAtTime(0.001, ctx.currentTime + 0.35);
    osc.connect(gain);
    gain.connect(ctx.destination);
    osc.start();
    osc.stop(ctx.currentTime + 0.36);
  } catch {
    // Ignore autoplay restriction
  }
}

function playWaiterOrderChime() {
  try {
    const AudioCtx =
      window.AudioContext ||
      (window as unknown as { webkitAudioContext?: typeof AudioContext })
        .webkitAudioContext;
    if (!AudioCtx) return;
    const ctx = new AudioCtx();
    const notes = [659.25, 880, 1174.66];
    notes.forEach((freq, idx) => {
      const osc = ctx.createOscillator();
      const gain = ctx.createGain();
      const start = ctx.currentTime + idx * 0.09;
      osc.type = 'triangle';
      osc.frequency.setValueAtTime(freq, start);
      gain.gain.setValueAtTime(0.09, start);
      gain.gain.exponentialRampToValueAtTime(0.001, start + 0.24);
      osc.connect(gain);
      gain.connect(ctx.destination);
      osc.start(start);
      osc.stop(start + 0.25);
    });
  } catch {
    // Ignore autoplay restriction
  }
}

function playHotelServiceChime() {
  try {
    const AudioCtx =
      window.AudioContext ||
      (window as unknown as { webkitAudioContext?: typeof AudioContext })
        .webkitAudioContext;
    if (!AudioCtx) return;
    const ctx = new AudioCtx();
    const notes = [587.33, 880, 1174.66];
    notes.forEach((freq, idx) => {
      const osc = ctx.createOscillator();
      const gain = ctx.createGain();
      const start = ctx.currentTime + idx * 0.14;
      osc.type = 'sine';
      osc.frequency.setValueAtTime(freq, start);
      gain.gain.setValueAtTime(0.09, start);
      gain.gain.exponentialRampToValueAtTime(0.001, start + 0.42);
      osc.connect(gain);
      gain.connect(ctx.destination);
      osc.start(start);
      osc.stop(start + 0.45);
    });
  } catch {
    // Ignore autoplay restriction
  }
}

export function RestaurantLayout({
  title,
  actions,
  onRealtimeEvent,
  onRealtimeStatusChange,
  children,
}: {
  title: string;
  actions?: React.ReactNode;
  onRealtimeEvent?: (eventType: string) => void;
  onRealtimeStatusChange?: (connected: boolean) => void;
  children: React.ReactNode;
}) {
  const { t } = useTranslation();
  const { user, can, hasFeature } = useAuth();
  const { theme, toggleTheme } = useRestaurantTheme();
  const location = useLocation();
  const navigate = useNavigate();
  const isDirectionArea = location.pathname.startsWith('/app/hotel/direction');
  const isHotelArea = location.pathname.startsWith('/app/hotel');
  const hasHotelAccess = hasFeature('hotel_pms') && can('hotel:read');
  const hasGroupAccess = hasHotelAccess && can('finance:read');
  const [liveAlerts, setLiveAlerts] = useState<ShellAlert[]>([]);
  const [dbNotifications, setDbNotifications] = useState<
    RestaurantNotification[]
  >([]);
  const [pendingCalls, setPendingCalls] = useState<TableCall[]>([]);
  const [pendingHotelRequests, setPendingHotelRequests] = useState<
    HotelServiceRequest[]
  >([]);
  const [minimizedPopupIds, setMinimizedPopupIds] = useState<string[]>([]);
  const seenChimeIdsRef = useRef<Set<string>>(new Set());
  const initialNotificationsLoadedRef = useRef(false);

  const isServiceRole =
    user?.role === 'WAITER' ||
    user?.role === 'CASHIER' ||
    user?.role === 'OWNER' ||
    user?.role === 'MANAGER';
  const isSupervisor = user?.role === 'OWNER' || user?.role === 'MANAGER';

  const isWaiterOrderRelevant = useCallback(
    (n: Pick<RestaurantNotification, 'type' | 'isRead' | 'targetUserId'>) => {
      if (n.type !== 'WAITER_ORDER' || n.isRead) return false;
      if (n.targetUserId) {
        return n.targetUserId === user?.id || isSupervisor;
      }
      return isServiceRole;
    },
    [isServiceRole, isSupervisor, user?.id],
  );

  const isHotelServiceRelevant = useCallback(
    (n: Pick<RestaurantNotification, 'type' | 'isRead'>) =>
      hasHotelAccess && n.type === 'HOTEL_SERVICE_REQUEST' && !n.isRead,
    [hasHotelAccess],
  );

  useEffect(() => {
    initialNotificationsLoadedRef.current = false;
    seenChimeIdsRef.current.clear();
    setMinimizedPopupIds([]);
  }, [user?.id, user?.restaurantId]);

  const loadNotifications = useCallback(() => {
    if (!user?.restaurantId) return;
    apiFetch<{ notifications: RestaurantNotification[] }>(
      '/api/restaurant/notifications',
    )
      .then((res) => {
        const list = res.notifications || [];
        if (initialNotificationsLoadedRef.current) {
          const newWaiterIds: string[] = [];
          const newHotelIds: string[] = [];
          for (const n of list) {
            if (isWaiterOrderRelevant(n) && !seenChimeIdsRef.current.has(n.id)) {
              seenChimeIdsRef.current.add(n.id);
              newWaiterIds.push(n.id);
            } else if (
              isHotelServiceRelevant(n) &&
              !seenChimeIdsRef.current.has(n.id)
            ) {
              seenChimeIdsRef.current.add(n.id);
              newHotelIds.push(n.id);
            }
          }
          if (newWaiterIds.length > 0) {
            playWaiterOrderChime();
          }
          if (newHotelIds.length > 0) {
            playHotelServiceChime();
          }
          const newRelevantIds = [...newWaiterIds, ...newHotelIds];
          if (newRelevantIds.length > 0) {
            setMinimizedPopupIds((prev) =>
              prev.filter((id) => !newRelevantIds.includes(id)),
            );
          }
        } else {
          const initialIds = list.map((n) => n.id);
          for (const id of initialIds) {
            seenChimeIdsRef.current.add(id);
          }
          setMinimizedPopupIds((prev) =>
            Array.from(new Set([...prev, ...initialIds])),
          );
          initialNotificationsLoadedRef.current = true;
        }
        setDbNotifications(list);
      })
      .catch((notifErr) => {
        console.warn('[RestaurantLayout] Notifications indisponibles:', notifErr);
      });
  }, [isHotelServiceRelevant, isWaiterOrderRelevant, user?.restaurantId]);

  const loadTableCalls = useCallback(() => {
    if (!user?.restaurantId || !can('orders:read') || !hasFeature('orders')) return;
    apiFetch<{ calls: TableCall[] }>('/api/restaurant/table-calls')
      .then((res) =>
        setPendingCalls(res.calls.filter((c) => c.status === 'PENDING')),
      )
      .catch((callsErr) => {
        console.warn('[RestaurantLayout] Appels table indisponibles:', callsErr);
      });
  }, [user?.restaurantId, can, hasFeature]);

  const loadPendingHotelRequests = useCallback(() => {
    if (!user?.restaurantId || !hasHotelAccess) {
      setPendingHotelRequests([]);
      return;
    }
    apiFetch<{ requests: HotelServiceRequest[] }>(
      '/api/restaurant/hotel/service-requests?status=PENDING',
    )
      .then((res) => setPendingHotelRequests(res.requests || []))
      .catch((hotelErr) => {
        console.warn(
          '[RestaurantLayout] Demandes hôtel indisponibles:',
          hotelErr,
        );
      });
  }, [user?.restaurantId, hasHotelAccess]);

  useEffect(() => {
    loadNotifications();
    loadTableCalls();
    loadPendingHotelRequests();
  }, [
    loadNotifications,
    loadTableCalls,
    loadPendingHotelRequests,
    user?.id,
    user?.restaurantId,
  ]);

  const handleWs = useCallback(
    (msg: { type: string; payload?: unknown; timestamp?: string }) => {
      if (msg.type === 'connection:ready') return;
      const time = msg.timestamp
        ? formatTimeFr(msg.timestamp)
        : t('alerts.justNow');
      let text = '';
      if (msg.type === 'order:created') {
        const p = msg.payload as
          | { orderNumber?: string; orderType?: string }
          | undefined;
        text = t('alerts.newOrder', {
          orderNumber: p?.orderNumber || '',
          channel:
            p?.orderType === 'QR_TABLE'
              ? t('common.qrTable')
              : p?.orderType === 'DELIVERY'
                ? t('uiMenus.restaurantLayout.delivery')
                : p?.orderType === 'CLICK_COLLECT'
                  ? 'Click & Collect'
                  : t('common.dineIn'),
        });
      } else if (msg.type === 'order:updated') {
        const p = msg.payload as { status?: string } | undefined;
        text = t('alerts.orderUpdated', {
          status: p?.status ? getOrderStatusLabel(p.status) : '',
        });
      } else if (msg.type === 'payment:created') {
        text = t('alerts.paymentCreated');
      } else if (msg.type === 'payment:requested') {
        const p = msg.payload as { orderNumber?: string; amountXof?: number } | undefined;
        text = t('alerts.cashPaymentRequested', {
          orderNumber: p?.orderNumber || '',
          amount: Number(p?.amountXof || 0).toLocaleString('fr-FR'),
        });
      } else if (msg.type === 'table:call') {
        const p = msg.payload as { call?: TableCall } | undefined;
        if (p?.call) {
          playTableCallChime();
          text =
            p.call.callType === 'BILL'
              ? t('uiMenus.restaurantLayout.billRequested', { table: p.call.tableLabel })
              : t('uiMenus.restaurantLayout.waiterCall', { table: p.call.tableLabel });
          loadTableCalls();
        }
      } else if (msg.type === 'table:call_ack') {
        loadTableCalls();
      } else if (msg.type === 'review:created') {
        const p = msg.payload as
          | { review?: { rating?: number; serviceRating?: number; customerName?: string } }
          | undefined;
        if (p?.review) {
          text = t('uiMenus.restaurantLayout.newReview', {
            rating: p.review.rating ?? p.review.serviceRating ?? 5,
            name: p.review.customerName || t('uiMenus.restaurantLayout.guestFallback'),
          });
        }
      } else if (msg.type === 'waiter:order_notification') {
        const p = msg.payload as
          | {
              targetUserId?: string | null;
              waiterName?: string;
              tableLabel?: string;
              orderNumber?: string;
              orderDetails?: NotificationOrderDetails | null;
              notification?: RestaurantNotification;
            }
          | undefined;
        const incomingNotif = p?.notification
          ? {
              ...p.notification,
              orderDetails:
                p.orderDetails ?? p.notification.orderDetails ?? null,
            }
          : null;

        if (incomingNotif) {
          const relevant = isWaiterOrderRelevant(incomingNotif);
          if (relevant && !seenChimeIdsRef.current.has(incomingNotif.id)) {
            seenChimeIdsRef.current.add(incomingNotif.id);
            playWaiterOrderChime();
          }
          setMinimizedPopupIds((prev) =>
            prev.filter((id) => id !== incomingNotif.id),
          );
          setDbNotifications((prev) => [
            incomingNotif,
            ...prev.filter((item) => item.id !== incomingNotif.id),
          ]);
        }
        loadNotifications();

        const isTargetedToMe = Boolean(
          p?.targetUserId && user?.id && p.targetUserId === user.id,
        );
        const isUnassignedForService = !p?.targetUserId && isServiceRole;
        if (isTargetedToMe || isUnassignedForService || isSupervisor) {
          const baseTitle =
            p?.notification?.title ||
            t('uiMenus.restaurantLayout.orderPrefix', {
              table: p?.tableLabel || t('uiMenus.restaurantLayout.tableFallback'),
            });
          text =
            p?.waiterName && !isTargetedToMe
              ? `${baseTitle} (${p.waiterName})`
              : baseTitle;
        }
      } else if (msg.type === 'hotel:service_request') {
        const p = msg.payload as
          | {
              request?: HotelServiceRequest;
              notification?: RestaurantNotification;
            }
          | undefined;
        if (hasHotelAccess) {
          const incomingNotif = p?.notification ?? null;
          if (incomingNotif) {
            if (!seenChimeIdsRef.current.has(incomingNotif.id)) {
              seenChimeIdsRef.current.add(incomingNotif.id);
              playHotelServiceChime();
            }
            setMinimizedPopupIds((prev) =>
              prev.filter((id) => id !== incomingNotif.id),
            );
            setDbNotifications((prev) => [
              incomingNotif,
              ...prev.filter((item) => item.id !== incomingNotif.id),
            ]);
          } else {
            playHotelServiceChime();
          }
          if (p?.request) {
            setPendingHotelRequests((prev) => [
              p.request!,
              ...prev.filter((item) => item.id !== p.request!.id),
            ]);
            const typeLabel =
              HOTEL_SERVICE_REQUEST_TYPE_LABELS[p.request.requestType] ||
              p.request.requestType;
            text = `Chambre ${p.request.roomNumber} · ${typeLabel}${
              p.request.wakeUpTime ? ` (${p.request.wakeUpTime})` : ''
            }`;
          } else if (incomingNotif) {
            text = incomingNotif.title;
          }
          loadPendingHotelRequests();
          loadNotifications();
        }
      } else if (msg.type === 'hotel:updated') {
        const p = msg.payload as { scope?: string } | undefined;
        if (hasHotelAccess && p?.scope === 'service_request') {
          loadPendingHotelRequests();
          loadNotifications();
        }
      } else if (
        msg.type === 'stock:alert' ||
        msg.type === 'notifications:updated' ||
        msg.type === 'intercompany:updated'
      ) {
        loadNotifications();
      }
      if (text) {
        setLiveAlerts((prev) => [
          { id: `${Date.now()}-${Math.random()}`, text, time, read: false },
          ...prev.slice(0, 10),
        ]);
      }
      if (onRealtimeEvent) {
        onRealtimeEvent(msg.type);
      }
    },
    [
      hasHotelAccess,
      isServiceRole,
      isSupervisor,
      isWaiterOrderRelevant,
      loadNotifications,
      loadPendingHotelRequests,
      loadTableCalls,
      onRealtimeEvent,
      t,
      user?.id,
    ],
  );

  const { connected: wsConnected } = useWebSocketRoom(
    user?.restaurantId ? `restaurant:${user.restaurantId}` : null,
    handleWs,
    user?.id ?? null,
  );

  useEffect(() => {
    onRealtimeStatusChange?.(wsConnected);
  }, [onRealtimeStatusChange, wsConnected]);

  useEffect(() => {
    if (!user?.restaurantId) return;
    const intervalMs = wsConnected ? 60000 : 10000;
    const timer = window.setInterval(() => {
      loadNotifications();
      loadTableCalls();
      loadPendingHotelRequests();
    }, intervalMs);
    return () => window.clearInterval(timer);
  }, [
    loadNotifications,
    loadPendingHotelRequests,
    loadTableCalls,
    user?.restaurantId,
    wsConnected,
  ]);

  const handleAckTableCall = async (callId: string) => {
    try {
      await apiFetch(`/api/restaurant/table-calls/${callId}/ack`, {
        method: 'POST',
      });
      setPendingCalls((prev) => prev.filter((c) => c.id !== callId));
    } catch {
      // ignore
    }
  };

  const handleUpdateHotelRequestStatus = async (
    requestId: string,
    status: 'IN_PROGRESS' | 'DONE',
  ) => {
    try {
      await apiFetch(`/api/restaurant/hotel/service-requests/${requestId}`, {
        method: 'PATCH',
        body: JSON.stringify({ status }),
      });
      setPendingHotelRequests((prev) => prev.filter((r) => r.id !== requestId));
      loadPendingHotelRequests();
    } catch {
      // ignore
    }
  };

  const handleMarkAllRead = async () => {
    setLiveAlerts((prev) => prev.map((a) => ({ ...a, read: true })));
    try {
      await apiFetch('/api/restaurant/notifications/read', {
        method: 'PATCH',
        body: JSON.stringify({ all: true }),
      });
      loadNotifications();
    } catch {
      // ignore
    }
  };

  const handleMarkOneRead = async (id: string) => {
    const notification = dbNotifications.find((item) => item.id === id);
    const isUnassignedAllowed =
      notification &&
      !notification.targetUserId &&
      (notification.type === 'WAITER_ORDER' ||
        ((notification.type === 'HOTEL_SERVICE_REQUEST' ||
          notification.type === 'INTER_ENTITY_REQUEST') &&
          hasHotelAccess));
    if (
      !isSupervisor &&
      notification &&
      ((notification.targetUserId && notification.targetUserId !== user?.id) ||
        (!notification.targetUserId && !isUnassignedAllowed))
    ) {
      return;
    }
    setDbNotifications((prev) =>
      prev.map((n) => (n.id === id ? { ...n, isRead: true } : n)),
    );
    try {
      await apiFetch('/api/restaurant/notifications/read', {
        method: 'PATCH',
        body: JSON.stringify({ id }),
      });
      loadNotifications();
    } catch {
      // ignore
    }
  };

  const persistentAlerts: ShellAlert[] = dbNotifications.map((n) => ({
    id: n.id,
    text: n.title,
    subtitle: n.message,
    time: formatTimeFr(n.createdAt),
    read: n.isRead,
    persistent: true,
  }));

  const mergedAlerts = [...persistentAlerts, ...liveAlerts].slice(0, 20);
  const unreadCount = mergedAlerts.filter((a) => !a.read).length;

  const restaurantSections = filterSidebarNavSectionsByPermission(can, hasFeature);
  const hotelSections = hasHotelAccess
    ? filterHotelSidebarNavSectionsByPermission(can, hasFeature)
    : [];
  const groupSections = hasGroupAccess
    ? filterGroupSidebarNavSectionsByPermission(can, hasFeature)
    : [];
  const activeRawSections =
    isDirectionArea && groupSections.length > 0
      ? groupSections
      : isHotelArea && hotelSections.length > 0
        ? hotelSections
        : restaurantSections;

  const navSections: NavSection[] = activeRawSections.map((section) => ({
    id: section.id,
    title: t(section.titleKey),
    items: section.items.map((item) => ({
      to: item.to,
      label: t(item.labelKey),
      icon: ICON_MAP[item.icon],
      end: item.end,
      matchPaths: item.matchPaths,
      badge:
        item.to === '/app/hotel/housekeeping' && pendingHotelRequests.length > 0
          ? pendingHotelRequests.length
          : undefined,
    })),
  }));

  const spaceSwitcher = hasHotelAccess ? (
    <div
      data-testid="hospitality-space-switcher"
      className={`grid ${hasGroupAccess ? 'grid-cols-3' : 'grid-cols-2'} gap-0.5 rounded-lg bg-[var(--rm-sidebar-hover)] border border-[var(--rm-sidebar-border)] p-0.5`}
    >
      <Link
        to="/app"
        className={`flex items-center justify-center gap-1 rounded-md px-1.5 py-1.5 text-[11px] font-medium transition-colors whitespace-nowrap ${
          !isHotelArea
            ? 'bg-[var(--rm-surface)] text-[var(--rm-accent)] shadow-[0_1px_2px_rgba(0,0,0,0.05)] font-semibold'
            : 'text-[var(--rm-sidebar-muted)] hover:text-[var(--rm-sidebar-ink)]'
        }`}
      >
        <Utensils className="w-3 h-3 shrink-0" />
        <span className="truncate">{t('nav.spaceRestaurant')}</span>
      </Link>
      <Link
        to="/app/hotel"
        className={`flex items-center justify-center gap-1 rounded-md px-1.5 py-1.5 text-[11px] font-medium transition-colors whitespace-nowrap ${
          isHotelArea && !isDirectionArea
            ? 'bg-[var(--rm-surface)] text-[var(--rm-accent)] shadow-[0_1px_2px_rgba(0,0,0,0.05)] font-semibold'
            : 'text-[var(--rm-sidebar-muted)] hover:text-[var(--rm-sidebar-ink)]'
        }`}
      >
        <BedDouble className="w-3 h-3 shrink-0" />
        <span className="truncate">{t('nav.spaceHotel')}</span>
      </Link>
      {hasGroupAccess && (
        <Link
          to="/app/hotel/direction"
          className={`flex items-center justify-center gap-1 rounded-md px-1.5 py-1.5 text-[11px] font-medium transition-colors whitespace-nowrap ${
            isDirectionArea
              ? 'bg-[var(--rm-surface)] text-[var(--rm-accent)] shadow-[0_1px_2px_rgba(0,0,0,0.05)] font-semibold'
              : 'text-[var(--rm-sidebar-muted)] hover:text-[var(--rm-sidebar-ink)]'
          }`}
        >
          <Building2 className="w-3 h-3 shrink-0" />
          <span className="truncate">{t('nav.spaceGroup')}</span>
        </Link>
      )}
    </div>
  ) : undefined;

  const unreadWaiterOrders = dbNotifications.filter((n) =>
    isWaiterOrderRelevant(n),
  );
  const unreadHotelAlerts = dbNotifications.filter((n) =>
    isHotelServiceRelevant(n),
  );
  const combinedPopupCandidates = [...unreadHotelAlerts, ...unreadWaiterOrders];
  const visiblePopupAlerts = combinedPopupCandidates
    .filter((n) => !minimizedPopupIds.includes(n.id))
    .slice(0, 3);
  const hiddenPopupCount = Math.max(
    0,
    combinedPopupCandidates.filter((n) => !minimizedPopupIds.includes(n.id))
      .length - visiblePopupAlerts.length,
  );

  const getOrderChannelLabel = (orderType?: string) => {
    if (orderType === 'QR_TABLE') return t('common.qrTable');
    if (orderType === 'DINE_IN') return t('common.dineIn');
    if (orderType === 'TAKEAWAY') return t('common.takeaway');
    if (orderType === 'DELIVERY') return t('uiMenus.restaurantLayout.delivery');
    if (orderType === 'CLICK_COLLECT') return 'Click & Collect';
    return orderType || t('uiMenus.restaurantLayout.serviceFallback');
  };

  const combinedBanner =
    (hasHotelAccess && pendingHotelRequests.length > 0) ||
    unreadWaiterOrders.length > 0 ||
    pendingCalls.length > 0 ? (
      <div className="space-y-3">
        {hasHotelAccess && pendingHotelRequests.length > 0 && (
          <div
            data-testid="live-hotel-requests-banner"
            className="rounded-xl border border-[var(--rm-accent-border)] bg-[var(--rm-accent-soft)] p-3 flex flex-col gap-2"
          >
            <div className="flex items-center justify-between gap-2 text-xs font-semibold text-[var(--rm-ink)]">
              <div className="flex items-center gap-2">
                <BedDouble className="w-4 h-4 text-[var(--rm-accent)] shrink-0" />
                <span>
                  {pendingHotelRequests.length > 1
                    ? `${pendingHotelRequests.length} demandes chambres en attente`
                    : '1 demande chambre en attente'}
                </span>
              </div>
              <Link
                to="/app/hotel/housekeeping?tab=requests"
                className="inline-flex items-center gap-1 text-xs font-medium text-[var(--rm-accent)] hover:underline"
              >
                <span>Voir tout</span>
                <ArrowRight className="w-3 h-3" />
              </Link>
            </div>
            <div className="flex flex-wrap gap-2">
              {pendingHotelRequests.slice(0, 6).map((req) => (
                <div
                  key={req.id}
                  data-testid={`pending-hotel-request-${req.id}`}
                  className="flex flex-wrap items-center gap-2 rounded-lg bg-[var(--rm-surface)] border border-[var(--rm-border)] px-3 py-1.5 text-xs"
                >
                  <span className="font-semibold text-[var(--rm-ink)]">
                    Ch. {req.roomNumber}
                  </span>
                  <span className="text-[var(--rm-accent)] font-medium">
                    {HOTEL_SERVICE_REQUEST_TYPE_LABELS[req.requestType] ||
                      req.requestType}
                    {req.wakeUpTime ? ` (${req.wakeUpTime})` : ''}
                  </span>
                  {req.message && (
                    <span className="text-[var(--rm-ink-muted)] max-w-[260px] truncate">
                      {req.message}
                    </span>
                  )}
                  {can('hotel:write') && (
                    <div className="flex items-center gap-1.5">
                      <button
                        type="button"
                        onClick={() =>
                          void handleUpdateHotelRequestStatus(
                            req.id,
                            'IN_PROGRESS',
                          )
                        }
                        className="inline-flex items-center gap-1 rounded-md border border-[var(--rm-border)] bg-[var(--rm-surface-muted)] text-[var(--rm-ink)] px-2 py-1 text-[11px] font-medium hover:bg-[var(--rm-surface-hover)] cursor-pointer"
                      >
                        <span>En cours</span>
                      </button>
                      <button
                        type="button"
                        onClick={() =>
                          void handleUpdateHotelRequestStatus(req.id, 'DONE')
                        }
                        className="inline-flex items-center gap-1 rounded-md bg-[var(--rm-accent)] text-[var(--rm-accent-ink)] px-2 py-1 text-[11px] font-medium hover:bg-[var(--rm-accent-hover)] cursor-pointer"
                      >
                        <Check className="w-3 h-3" />
                        <span>Traitée</span>
                      </button>
                    </div>
                  )}
                </div>
              ))}
            </div>
          </div>
        )}

        {unreadWaiterOrders.length > 0 && (
          <div
            data-testid="waiter-order-notifications-banner"
            className="rounded-xl border border-[var(--rm-accent-border)] bg-[var(--rm-accent-soft)] p-3 flex flex-col gap-2"
          >
            <div className="flex items-center justify-between gap-2 text-xs font-semibold text-[var(--rm-ink)]">
              <div className="flex items-center gap-2">
                <Utensils className="w-4 h-4 text-[var(--rm-accent)] shrink-0" />
                <span>
                  {unreadWaiterOrders.length > 1
                    ? t('uiMenus.restaurantLayout.tableNotifPlural', { count: unreadWaiterOrders.length })
                    : t('uiMenus.restaurantLayout.tableNotifSingular', { count: unreadWaiterOrders.length })}
                </span>
              </div>
              {unreadWaiterOrders.length > 1 && (
                <button
                  type="button"
                  onClick={handleMarkAllRead}
                  className="text-[11px] font-semibold text-[var(--rm-accent)] hover:underline cursor-pointer"
                >
                  {t('uiMenus.restaurantLayout.ackAll')}
                </button>
              )}
            </div>
            <div className="flex flex-wrap gap-2">
              {unreadWaiterOrders.slice(0, 6).map((n) => {
                const isMinimized = minimizedPopupIds.includes(n.id);
                return (
                  <div
                    key={n.id}
                    data-testid={`waiter-order-alert-${n.id}`}
                    className="flex flex-wrap items-center gap-2 rounded-lg bg-[var(--rm-surface)] border border-teal-200 dark:border-teal-500/30 px-3 py-1.5 text-xs"
                  >
                    <span className="font-bold text-[var(--rm-ink)]">
                      {n.title}
                    </span>
                    <span className="text-[var(--rm-ink-muted)]">
                      {n.message}
                    </span>
                    {isMinimized && (
                      <button
                        type="button"
                        onClick={() =>
                          setMinimizedPopupIds((prev) =>
                            prev.filter((id) => id !== n.id),
                          )
                        }
                        className="inline-flex items-center gap-1 rounded-md border border-[var(--rm-border)] px-2 py-1 text-[11px] font-semibold text-[var(--rm-ink)] hover:bg-[var(--rm-surface-soft)] cursor-pointer"
                      >
                        <Eye className="w-3 h-3" />
                        <span>{t('uiMenus.restaurantLayout.details')}</span>
                      </button>
                    )}
                    {n.orderId && can('pos:use') && (
                      <Link
                        to={`/app/pos?orderId=${encodeURIComponent(n.orderId)}`}
                        className="inline-flex items-center rounded-md bg-[#1F6F5C] text-white px-2 py-1 text-[11px] font-semibold hover:bg-[#185849]"
                      >
                        POS
                      </Link>
                    )}
                    <button
                      type="button"
                      onClick={() => handleMarkOneRead(n.id)}
                      className="inline-flex items-center gap-1 rounded-md bg-[#2E8A73] text-white px-2 py-1 text-[11px] font-semibold hover:bg-[#23725E] cursor-pointer"
                    >
                      <Check className="w-3 h-3" />
                      <span>{t('uiMenus.restaurantLayout.ack')}</span>
                    </button>
                  </div>
                );
              })}
            </div>
          </div>
        )}

        {pendingCalls.length > 0 && (
          <div
            data-testid="live-table-calls-banner"
            className="rounded-xl border border-amber-300 dark:border-amber-500/40 bg-amber-50 dark:bg-amber-950/30 p-3 flex flex-col gap-2"
          >
            <div className="flex items-center gap-2 text-xs font-bold text-amber-900 dark:text-amber-200">
              <BellRing className="w-4 h-4 text-[var(--rm-accent)] shrink-0" />
              <span>
                {pendingCalls.length > 1
                  ? t('uiMenus.restaurantLayout.pendingCallPlural', { count: pendingCalls.length })
                  : t('uiMenus.restaurantLayout.pendingCallSingular', { count: pendingCalls.length })}
              </span>
            </div>
            <div className="flex flex-wrap gap-2">
              {pendingCalls.map((call) => (
                <div
                  key={call.id}
                  data-testid={`pending-table-call-${call.id}`}
                  className="flex items-center gap-2.5 rounded-lg bg-[var(--rm-surface)] border border-amber-200 dark:border-amber-500/30 px-3 py-1.5 text-xs"
                >
                  {call.callType === 'BILL' ? (
                    <Receipt className="w-3.5 h-3.5 text-[#2E8A73] dark:text-[#56C0A6] shrink-0" />
                  ) : (
                    <BellRing className="w-3.5 h-3.5 text-[#1F6F5C] dark:text-[#56C0A6] shrink-0" />
                  )}
                  <span className="font-bold text-[var(--rm-ink)]">
                    {call.tableLabel}
                  </span>
                  <span className="text-[var(--rm-ink-muted)]">
                    {call.callType === 'BILL'
                      ? t('uiMenus.restaurantLayout.billRequestLabel')
                      : t('uiMenus.restaurantLayout.waiterCallLabel')}
                    {call.note ? ` · ${call.note}` : ''}
                  </span>
                  <button
                    type="button"
                    onClick={() => handleAckTableCall(call.id)}
                    data-testid={`ack-table-call-${call.id}`}
                    className="inline-flex items-center gap-1 rounded-md bg-[#2E8A73] text-white px-2 py-1 text-[11px] font-semibold hover:bg-[#23725E] cursor-pointer"
                  >
                    <Check className="w-3 h-3" />
                    <span>{t('uiMenus.restaurantLayout.ack')}</span>
                  </button>
                </div>
              ))}
            </div>
          </div>
        )}
      </div>
    ) : undefined;

  return (
    <>
      <AppShell
        title={title}
        breadcrumb={`${t('common.brand')} / ${user?.restaurantName || t('header.venueFallback')}${isDirectionArea ? ` / ${t('nav.spaceGroup')}` : isHotelArea ? ` / ${t('nav.spaceHotel')}` : hasHotelAccess ? ` / ${t('nav.spaceRestaurant')}` : ''}`}
        navSections={navSections}
        sidebarTopSlot={spaceSwitcher}
        topBanner={combinedBanner}
        alerts={mergedAlerts}
        unreadCount={unreadCount}
        onMarkAllRead={handleMarkAllRead}
        onMarkRead={handleMarkOneRead}
        actions={actions}
        themeToggle={{ theme, onToggle: toggleTheme }}
        extraCommandItems={[
          ...(can('qr:read') && hasFeature('qr_menu')
            ? [
                {
                  id: 'task:qr-tables',
                  label: 'Imprimer les QR codes tables',
                  group: 'Tâches rapides',
                  keywords: 'qr code table imprimer chevalet menu',
                  icon: QrCode,
                  onSelect: () => navigate('/app/floor?tab=qr'),
                },
              ]
            : []),
          ...(can('reservations:read') && hasFeature('reservations')
            ? [
                {
                  id: 'task:reservations',
                  label: 'Réservations de tables',
                  group: 'Tâches rapides',
                  keywords: 'reservation table client reserver',
                  icon: CalendarClock,
                  onSelect: () => navigate('/app/reservations'),
                },
              ]
            : []),
          ...(can('finance:read') && hasFeature('finance_accounting')
            ? [
                {
                  id: 'task:syscohada-resto',
                  label: 'Comptabilité SYSCOHADA Restaurant',
                  group: 'Tâches rapides',
                  keywords: 'syscohada bilan balance grand livre comptabilite',
                  icon: BookOpen,
                  onSelect: () => navigate('/app/gestion/accounting'),
                },
                {
                  id: 'task:z-reports',
                  label: 'Archives & clôture Z de caisse',
                  group: 'Tâches rapides',
                  keywords: 'cloture z rapport caisse finance archive',
                  icon: BarChart3,
                  onSelect: () => navigate('/app/finance?tab=z-reports'),
                },
              ]
            : []),
          ...(hasHotelAccess
            ? [
                {
                  id: 'task:hotel-calendar',
                  label: 'Planning visuel des chambres',
                  group: 'Tâches rapides',
                  keywords: 'planning calendrier hotel chambre occupation',
                  icon: CalendarRange,
                  onSelect: () => navigate('/app/hotel/calendar'),
                },
                {
                  id: 'task:hotel-qr',
                  label: 'Chambres & QR conciergerie',
                  group: 'Tâches rapides',
                  keywords: 'chambre qr code conciergerie room service hotel',
                  icon: KeyRound,
                  onSelect: () => navigate('/app/hotel/rooms'),
                },
              ]
            : []),
          ...(can('settings:read')
            ? [
                {
                  id: 'task:subscription',
                  label: 'Mon abonnement & facturation',
                  group: 'Tâches rapides',
                  keywords: 'abonnement plan forfait facture',
                  icon: Sparkles,
                  onSelect: () => navigate('/app/subscription'),
                },
                {
                  id: 'task:diagnostic',
                  label: 'État du système',
                  group: 'Tâches rapides',
                  keywords: 'diagnostic sante imprimante systeme',
                  icon: Stethoscope,
                  onSelect: () => navigate('/app/diagnostic'),
                },
              ]
            : []),
        ]}
      >
        {children}
      </AppShell>

      {visiblePopupAlerts.length > 0 && (
        <aside
          aria-live="assertive"
          data-testid="waiter-visual-order-alert"
          className="fixed bottom-4 right-4 z-40 w-[calc(100vw-2rem)] max-w-md space-y-3 pointer-events-none"
        >
          {visiblePopupAlerts.map((n) => {
            const details = n.orderDetails;
            const isHotelAlert = n.type === 'HOTEL_SERVICE_REQUEST';
            const isReadyAlert =
              n.title.toLowerCase().includes('prêt') ||
              details?.status === 'READY';
            const assignmentTag = isHotelAlert
              ? 'Conciergerie / Chambre'
              : n.targetUserId && n.targetUserId === user?.id
                ? t('uiMenus.restaurantLayout.forYou')
                : details?.waiterName
                  ? t('uiMenus.restaurantLayout.waiterPrefix', { name: details.waiterName })
                  : t('uiMenus.restaurantLayout.unassignedTable');

            return (
              <div
                key={n.id}
                data-testid={
                  isHotelAlert
                    ? `hotel-visual-card-${n.id}`
                    : `waiter-visual-card-${n.id}`
                }
                className="pointer-events-auto rounded-2xl border border-[var(--rm-accent-border)] bg-[var(--rm-surface)] shadow-xl overflow-hidden transition-all duration-200"
              >
                <div
                  className="px-4 py-2.5 bg-[var(--rm-accent)] text-[var(--rm-accent-ink)] flex items-center justify-between gap-2"
                >
                  <div className="flex items-center gap-2 min-w-0">
                    <BellRing className="w-3.5 h-3.5 shrink-0" />
                    <span className="text-xs font-semibold tracking-tight truncate">
                      {n.title}
                    </span>
                  </div>
                  <div className="flex items-center gap-2 shrink-0">
                    <span className="text-[11px] font-semibold bg-black/20 rounded-md px-2 py-0.5">
                      {formatTimeFr(n.createdAt)}
                    </span>
                    <button
                      type="button"
                      aria-label={t('uiMenus.restaurantLayout.minimizeAlert')}
                      onClick={() =>
                        setMinimizedPopupIds((prev) =>
                          prev.includes(n.id) ? prev : [...prev, n.id],
                        )
                      }
                      className="rounded-md p-1 hover:bg-white/20 transition-colors cursor-pointer"
                    >
                      <X className="w-4 h-4" />
                    </button>
                  </div>
                </div>

                <div className="p-4 space-y-3">
                  <div className="flex flex-wrap items-center justify-between gap-2 text-xs">
                    <div className="flex flex-wrap items-center gap-1.5">
                      {details?.orderNumber && (
                        <span className="font-mono font-bold px-2 py-0.5 rounded-md bg-[var(--rm-surface-soft)] border border-[var(--rm-border)] text-[var(--rm-ink)]">
                          {details.orderNumber}
                        </span>
                      )}
                      {details?.tableLabel && (
                        <span className="inline-flex items-center gap-1 font-semibold px-2 py-0.5 rounded-md bg-[var(--rm-accent-soft)] text-[var(--rm-accent)] border border-[var(--rm-accent-border)]">
                          <MapPin className="w-3 h-3" />
                          <span>
                            {details.tableLabel}
                            {details.tableZone ? ` · ${details.tableZone}` : ''}
                          </span>
                        </span>
                      )}
                      <span className="font-medium text-[var(--rm-ink-muted)]">
                        {assignmentTag}
                      </span>
                    </div>
                    {details?.status && (
                      <span className="text-[11px] font-semibold text-[var(--rm-ink-muted)]">
                        {getOrderStatusLabel(details.status)}
                      </span>
                    )}
                  </div>

                  {details ? (
                    <>
                      <div className="flex items-center justify-between text-xs text-[var(--rm-ink-muted)] border-b border-[var(--rm-border)] pb-2">
                        <span className="inline-flex items-center gap-1.5 font-medium text-[var(--rm-ink)]">
                          <User className="w-3.5 h-3.5 text-[var(--rm-ink-muted)]" />
                          <span>{details.customerName}</span>
                        </span>
                        <span>{getOrderChannelLabel(details.orderType)}</span>
                      </div>

                      {details.items.length > 0 ? (
                        <ul className="max-h-44 overflow-y-auto space-y-1.5 pr-1">
                          {details.items.map((item, idx) => (
                            <li
                              key={`${n.id}-item-${idx}`}
                              className="rounded-lg bg-[var(--rm-surface-soft)] px-2.5 py-1.5 text-xs"
                            >
                              <div className="flex items-start justify-between gap-2">
                                <span className="font-semibold text-[var(--rm-ink)]">
                                  <span className="text-[#1F6F5C] dark:text-[#56C0A6] font-extrabold mr-1.5">
                                    {item.quantity}×
                                  </span>
                                  {item.name}
                                </span>
                                {item.lineTotalXof !== undefined && (
                                  <span className="font-mono text-[11px] font-semibold text-[var(--rm-ink-muted)] shrink-0">
                                    {formatFcfa(item.lineTotalXof)}
                                  </span>
                                )}
                              </div>
                              {item.optionsSummary && (
                                <p className="text-[11px] text-[var(--rm-ink-muted)] mt-0.5">
                                  {item.optionsSummary}
                                </p>
                              )}
                              {item.notes && (
                                <p className="text-[11px] font-medium text-amber-700 dark:text-amber-300 mt-0.5">
                                  Note : {item.notes}
                                </p>
                              )}
                            </li>
                          ))}
                        </ul>
                      ) : (
                        <p className="text-xs text-[var(--rm-ink-muted)]">
                          {n.message}
                        </p>
                      )}

                      {details.notes && (
                        <div className="flex items-start gap-2 rounded-lg border border-amber-300/60 dark:border-amber-500/30 bg-amber-50 dark:bg-amber-950/30 px-2.5 py-2 text-xs text-amber-900 dark:text-amber-200">
                          <StickyNote className="w-3.5 h-3.5 mt-0.5 shrink-0" />
                          <span>{details.notes}</span>
                        </div>
                      )}

                      <div className="flex items-center justify-between pt-2 border-t border-[var(--rm-border)]">
                        <span className="text-xs font-semibold text-[var(--rm-ink-muted)]">
                          {t('uiMenus.restaurantLayout.orderTotal')}
                        </span>
                        <span className="text-base font-extrabold text-[var(--rm-ink)]">
                          {formatFcfa(details.totalXof)}
                        </span>
                      </div>
                    </>
                  ) : (
                    <p className="text-xs text-[var(--rm-ink)] leading-relaxed">
                      {n.message}
                    </p>
                  )}

                  <div className="flex flex-wrap items-center gap-2 pt-1">
                    {n.orderId && can('pos:use') && (
                      <Link
                        to={`/app/pos?orderId=${encodeURIComponent(n.orderId)}`}
                        onClick={() =>
                          setMinimizedPopupIds((prev) =>
                            prev.includes(n.id) ? prev : [...prev, n.id],
                          )
                        }
                        className="flex-1 inline-flex items-center justify-center gap-1.5 rounded-xl bg-[#1F6F5C] text-white px-3 py-2 text-xs font-bold hover:bg-[#185849] transition-colors"
                      >
                        <CreditCard className="w-3.5 h-3.5" />
                        <span>{t('uiMenus.restaurantLayout.payPos')}</span>
                        <ArrowRight className="w-3.5 h-3.5" />
                      </Link>
                    )}
                    {isHotelAlert && hasHotelAccess && (
                      <Link
                        to="/app/hotel/housekeeping?tab=requests"
                        onClick={() =>
                          setMinimizedPopupIds((prev) =>
                            prev.includes(n.id) ? prev : [...prev, n.id],
                          )
                        }
                        className="flex-1 inline-flex items-center justify-center gap-1.5 rounded-xl bg-[var(--rm-accent)] text-[var(--rm-accent-ink)] px-3 py-2 text-xs font-semibold hover:brightness-95 transition-all"
                      >
                        <BedDouble className="w-3.5 h-3.5" />
                        <span>Demandes hôtel</span>
                        <ArrowRight className="w-3.5 h-3.5" />
                      </Link>
                    )}
                    {!isHotelAlert && can('orders:read') && (
                      <Link
                        to="/app/orders"
                        onClick={() =>
                          setMinimizedPopupIds((prev) =>
                            prev.includes(n.id) ? prev : [...prev, n.id],
                          )
                        }
                        className="inline-flex items-center justify-center gap-1.5 rounded-xl border border-[var(--rm-border)] bg-[var(--rm-surface-soft)] text-[var(--rm-ink)] px-3 py-2 text-xs font-semibold hover:bg-[var(--rm-border)]/40 transition-colors"
                      >
                        <ClipboardList className="w-3.5 h-3.5" />
                        <span>{t('uiMenus.restaurantLayout.ordersBtn')}</span>
                      </Link>
                    )}
                    <button
                      type="button"
                      onClick={() => handleMarkOneRead(n.id)}
                      className="inline-flex items-center justify-center gap-1.5 rounded-xl bg-[#2E8A73] text-white px-3 py-2 text-xs font-bold hover:bg-[#23725E] transition-colors cursor-pointer"
                    >
                      <Check className="w-3.5 h-3.5" />
                      <span>{t('uiMenus.restaurantLayout.ack')}</span>
                    </button>
                  </div>
                </div>
              </div>
            );
          })}

          {hiddenPopupCount > 0 && (
            <div className="pointer-events-auto rounded-xl bg-slate-900/90 text-white text-xs font-semibold px-3 py-2 text-center shadow-lg">
              {hiddenPopupCount > 1
                ? t('uiMenus.restaurantLayout.moreAlertsPlural', { count: hiddenPopupCount })
                : t('uiMenus.restaurantLayout.moreAlertsSingular', { count: hiddenPopupCount })}
            </div>
          )}
        </aside>
      )}
    </>
  );
}
