import type { MenuCategory, MenuCombo, MenuOption, MenuOptionGroup, MenuPortion } from '../../types';

export interface GuestMenuItem {
  id: string;
  categoryId: string;
  name: string;
  description: string;
  priceXof: number;
  effectivePriceXof?: number;
  promoLabel?: string | null;
  imageUrl: string | null;
  station?: 'KITCHEN' | 'BAR';
  portions?: MenuPortion[];
  options: MenuOption[];
  optionGroups?: MenuOptionGroup[];
}

export interface QrPayload {
  sessionId: string;
  restaurant: {
    id: string;
    name: string;
    logoUrl?: string | null;
    slug?: string;
    city: string;
    currency: string;
    taxRatePercent?: number;
    openingHours: string;
    loyaltyEnabled?: boolean;
    loyaltyPointsPer1000Xof?: number;
    loyaltyXofPerPoint?: number;
  };
  table: {
    id: string | null;
    label: string;
    zone: string;
  };
  tableAssignmentRequired?: boolean;
  ratingSummary?: {
    total: number;
    avgRating: number;
    avgServiceRating: number;
    avgFoodRating?: number;
    avgSpeedRating?: number;
    breakdown?: Record<number, number>;
  };
  waiters?: string[];
  recentReviews?: Array<{
    id: string;
    customerName: string;
    tableLabel?: string;
    rating: number;
    serviceRating: number;
    foodRating: number;
    speedRating: number;
    waiterName?: string;
    comment: string;
    reply?: string;
    createdAt: string;
  }>;
  categories: MenuCategory[];
  items: GuestMenuItem[];
  combos?: MenuCombo[];
}

export interface CartEntry {
  key: string;
  kind: 'ITEM' | 'COMBO';
  item?: GuestMenuItem;
  combo?: MenuCombo;
  portionId?: string | null;
  portionLabel?: string | null;
  unitPriceXof: number;
  optionIds: string[];
  optionsLabel: string;
  optionsDelta: number;
  quantity: number;
  notes: string;
}

export interface RecentTrackedOrder {
  id: string;
  orderNumber: string;
  status: string;
  totalXof: number;
  trackingToken?: string;
}

export interface StoredQrOrderRef {
  id: string;
  trackingToken?: string;
}

export function getStorageKey(token: string): string {
  return `restomax_qr_orders:${token}`;
}

export function loadStoredOrders(token: string): StoredQrOrderRef[] {
  try {
    const raw = window.localStorage.getItem(getStorageKey(token));
    if (!raw) return [];
    const parsed = JSON.parse(raw);
    if (!Array.isArray(parsed)) return [];
    return parsed
      .map((entry): StoredQrOrderRef | null => {
        if (typeof entry === 'string') return { id: entry };
        if (entry && typeof entry === 'object' && typeof entry.id === 'string') {
          return {
            id: entry.id,
            trackingToken:
              typeof entry.trackingToken === 'string' && entry.trackingToken
                ? entry.trackingToken
                : undefined,
          };
        }
        return null;
      })
      .filter((x): x is StoredQrOrderRef => Boolean(x?.id))
      .slice(0, 5);
  } catch {
    return [];
  }
}

export function saveStoredOrder(
  token: string,
  orderId: string,
  trackingToken?: string,
): void {
  try {
    const current = loadStoredOrders(token).filter((entry) => entry.id !== orderId);
    const nextEntry: StoredQrOrderRef = trackingToken
      ? { id: orderId, trackingToken }
      : { id: orderId };
    window.localStorage.setItem(
      getStorageKey(token),
      JSON.stringify([nextEntry, ...current].slice(0, 5)),
    );
  } catch {
    // Ignore storage errors
  }
}

