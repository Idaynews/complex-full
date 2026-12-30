import React, { useCallback, useEffect, useMemo, useState } from 'react';
import { Link, useSearchParams } from 'react-router-dom';
import {
  Banknote,
  BedDouble,
  CheckCircle2,
  Coffee,
  CreditCard,
  FileText,
  LogIn,
  LogOut,
  Mail,
  PenLine,
  Plus,
  Printer,
  Receipt,
  RefreshCw,
  Search,
  Shirt,
  Smartphone,
  Trash2,
  UtensilsCrossed,
  Wallet,
  X,
} from 'lucide-react';
import {
  isSafeSignatureDataUrl,
  SignaturePad,
  SignatureViewerModal,
} from '../../../components/SignaturePad';
import { RestaurantLayout } from '../../RestaurantLayout';
import { useAuth } from '../../../app/providers/AuthProvider';
import { useToast } from '../../../components/Toast';
import { ConfirmDialog } from '../../../components/ConfirmDialog';
import { apiFetch } from '../../../services/api';
import {
  formatFcfa,
  parseIntInput,
  preventDecimalKeyDown,
} from '../../../utils/format';
import {
  HOTEL_BOARD_PLAN_LABELS,
  HOTEL_FOLIO_CATEGORY_LABELS,
  HOTEL_PAYMENT_METHOD_LABELS,
  HOTEL_STAY_STATUS_LABELS,
  type HotelCashSession,
  type HotelFolioCategory,
  type HotelFolioItem,
  type HotelPaymentMethod,
  type HotelStay,
} from '../../../shared/hotel';
import { formatShortDateFr, STAY_STATUS_BADGE, todayIsoDate } from '../hotelUi';
import { HotelInvoiceModal, HotelStayMessagesModal } from '../HotelStaysTools';

export type StayFilterTab = 'CHECKED_IN' | 'DEPARTURES' | 'UNPAID' | 'RESERVED' | 'ALL';
export type FolioTab = 'folio' | 'extras' | 'restaurant';

export interface CashierOpenSession extends HotelCashSession {
  cashCollectedXof: number;
  totalCollectedXof: number;
  paymentsCount: number;
  paymentsByMethod: Record<string, number>;
}

export interface OpenRestaurantOrder {
  id: string;
  orderNumber: string;
  customerName: string;
  type: string;
  status: string;
  totalXof: number;
  paidXof: number;
  remainingXof: number;
  notes: string;
  createdAt: string;
}

export interface RecentHotelPayment {
  id: string;
  stayId: string;
  stayReference: string;
  guestName: string;
  roomNumber: string;
  amountXof: number;
  method: string;
  reference: string;
  notes: string;
  createdAt: string;
}

export interface CashierWorkspace {
  openSession: CashierOpenSession | null;
  recentClosedSessions: HotelCashSession[];
  openRestaurantOrders: OpenRestaurantOrder[];
  recentPayments: RecentHotelPayment[];
}

export interface QuickExtraPreset {
  id: string;
  category: HotelFolioCategory;
  label: string;
  defaultPriceXof: number;
  icon: typeof Coffee;
  useNightlyRate?: boolean;
}

export const QUICK_EXTRAS: QuickExtraPreset[] = [
  { id: 'breakfast', category: 'BREAKFAST', label: 'Petit-déjeuner continental', defaultPriceXof: 6500, icon: Coffee },
  { id: 'room_service', category: 'ROOM_SERVICE', label: 'Room service repas', defaultPriceXof: 8500, icon: UtensilsCrossed },
  { id: 'water_minibar', category: 'MINIBAR', label: 'Pack eau & minibar', defaultPriceXof: 3000, icon: Wallet },
  { id: 'laundry', category: 'LAUNDRY', label: 'Blanchisserie express', defaultPriceXof: 5000, icon: Shirt },
  { id: 'parking', category: 'PARKING', label: 'Parking sécurisé (24h)', defaultPriceXof: 3000, icon: CreditCard },
  { id: 'late_checkout', category: 'OTHER', label: 'Late check-out (16h)', defaultPriceXof: 15000, icon: LogOut },
  { id: 'airport_transfer', category: 'OTHER', label: 'Navette / Transfert aéroport', defaultPriceXof: 25000, icon: Banknote },
  { id: 'extra_night', category: 'ROOM_NIGHT', label: 'Nuitée supplémentaire', defaultPriceXof: 35000, icon: BedDouble, useNightlyRate: true },
];

export const PAYMENT_METHODS: Array<{ id: HotelPaymentMethod; label: string; icon: typeof Banknote }> = [
  { id: 'CASH', label: 'Espèces', icon: Banknote },
  { id: 'WAVE', label: 'Wave', icon: Smartphone },
  { id: 'ORANGE_MONEY', label: 'Orange Money', icon: Smartphone },
  { id: 'MTN_MOMO', label: 'MTN MoMo', icon: Smartphone },
  { id: 'CARD', label: 'Carte', icon: CreditCard },
];

export const QUICK_CASH_DENOMINATIONS = [5000, 10000, 20000, 50000, 100000];
