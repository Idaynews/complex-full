export type InterEntityDirection = 'HOTEL_TO_RESTAURANT' | 'RESTAURANT_TO_HOTEL';

export type IntercompanyCategory =
  | 'ROOM_CHARGE_RETROCESSION'
  | 'CASH_COLLECTION_ON_BEHALF'
  | 'SHARED_EXPENSE_REBILL'
  | 'TREASURY_ADVANCE'
  | 'EVENT_CATERING';

export type IntercompanyPaymentMethod =
  | 'TRANSFER'
  | 'CASH'
  | 'WAVE'
  | 'ORANGE_MONEY'
  | 'MTN_MOMO'
  | 'CARD'
  | 'INTERNAL_CLEARING';

export type InterEntityRequestCategory =
  | 'BREAKFAST_FORECAST'
  | 'ROOM_SERVICE_READY'
  | 'ROOM_CHARGE_VERIFY'
  | 'VIP_ARRIVAL'
  | 'BANQUET_CATERING'
  | 'HOUSEKEEPING_EVENT'
  | 'STOCK_TRANSFER'
  | 'GENERAL';

export type InterEntityRequestPriority = 'NORMAL' | 'HIGH' | 'URGENT';

export type InterEntityRequestStatus = 'OPEN' | 'ACKNOWLEDGED' | 'DONE' | 'CANCELLED';

export interface IntercompanySettlement {
  id: string;
  restaurantId: string;
  reference: string;
  direction: InterEntityDirection;
  category: IntercompanyCategory;
  amountXof: number;
  paymentMethod: IntercompanyPaymentMethod;
  linkedOrderIds: string[];
  notes: string;
  status: 'POSTED' | 'CANCELLED';
  settledByName: string;
  settlementDate: string;
  hotelEntryId: string | null;
  restaurantEntryId: string | null;
  createdAt: string;
}

export interface InterEntityRequest {
  id: string;
  restaurantId: string;
  direction: InterEntityDirection;
  category: InterEntityRequestCategory;
  priority: InterEntityRequestPriority;
  subject: string;
  message: string;
  referenceCode: string;
  targetDate: string | null;
  headcount: number | null;
  status: InterEntityRequestStatus;
  createdByName: string;
  acknowledgedByName: string;
  acknowledgedAt: string | null;
  completedAt: string | null;
  createdAt: string;
  updatedAt: string;
}

export interface BreakfastForecastDay {
  date: string;
  label: string;
  inHouseStays: number;
  adults: number;
  children: number;
  totalGuests: number;
  arrivalsCount: number;
  departuresCount: number;
}

export interface InterEntityTransferItem {
  orderId: string;
  orderNumber: string;
  stayId: string;
  stayReference: string;
  guestName: string;
  roomNumber: string;
  serviceLabel: string;
  totalXof: number;
  hotelChargeStatus: string;
  hotelRetrocededAt: string | null;
  createdAt: string;
}

export interface EntityAccountingSnapshot {
  revenueHtXof: number;
  expensesXof: number;
  netResultXof: number;
  vatCollectedXof: number;
  vatDeductibleXof: number;
  vatPayableXof: number;
  treasuryBalanceXof: number;
  clearing467NetXof: number; // +CREDIT = due to Restaurant, -DEBIT = due to Hotel
  entriesCount: number;
}

export interface ComplexDirectionOverview {
  from: string;
  to: string;
  group: {
    revenueHtXof: number;
    expensesXof: number;
    netResultXof: number;
    vatPayableXof: number;
    treasuryBalanceXof: number;
    clearing467BalanceXof: number; // >0 = Hotel owes Restaurant, <0 = Restaurant owes Hotel
    restaurantSharePercent: number;
    hotelSharePercent: number;
    unretrocededTransfersCount: number;
    unretrocededTransfersXof: number;
    readyToRetrocedeXof: number;
    openRequestsCount: number;
    urgentRequestsCount: number;
  };
  restaurant: {
    ordersCount: number;
    avgTicketXof: number;
    directRevenueXof: number;
    roomChargedRevenueXof: number;
    accounting: EntityAccountingSnapshot;
  };
  hotel: {
    staysCount: number;
    nightsSold: number;
    sellableRooms: number;
    occupancyRateToday: number;
    adrXof: number;
    revParXof: number;
    billedTotalXof: number;
    collectedTotalXof: number;
    pendingBalanceXof: number;
    pendingServiceRequestsCount: number;
    accounting: EntityAccountingSnapshot;
  };
  consolidatedAccounting: EntityAccountingSnapshot;
  breakfastForecast: BreakfastForecastDay[];
  transfers: InterEntityTransferItem[];
  settlements: IntercompanySettlement[];
  requests: InterEntityRequest[];
}

export interface ComplexLivePulse {
  updatedAt: string;
  hotel: {
    occupancyRatePercent: number;
    occupiedRooms: number;
    sellableRooms: number;
    totalRooms: number;
    availableRooms: number;
    dirtyRooms: number;
    maintenanceRooms: number;
    activeStaysCount: number;
    arrivalsToday: number;
    departuresToday: number;
    todayCollectedXof: number;
    pendingBalanceXof: number;
  };
  restaurant: {
    todayRevenueXof: number;
    todayCollectedXof: number;
    todayOrdersCount: number;
    todayAvgBasketXof: number;
    todayRoomChargedXof: number;
    pendingOrdersCount: number;
  };
}

export const INTER_ENTITY_DIRECTION_LABELS: Record<InterEntityDirection, string> = {
  HOTEL_TO_RESTAURANT: 'Hôtel → Restaurant',
  RESTAURANT_TO_HOTEL: 'Restaurant → Hôtel',
};

export const INTERCOMPANY_CATEGORY_LABELS: Record<IntercompanyCategory, string> = {
  ROOM_CHARGE_RETROCESSION: 'Rétrocession notes de chambre',
  CASH_COLLECTION_ON_BEHALF: 'Encaissement pour compte tiers',
  SHARED_EXPENSE_REBILL: 'Refacturation charges communes',
  TREASURY_ADVANCE: 'Avance de trésorerie groupe',
  EVENT_CATERING: 'Restauration événement / séminaire',
};

export const INTERCOMPANY_PAYMENT_LABELS: Record<IntercompanyPaymentMethod, string> = {
  TRANSFER: 'Virement bancaire',
  CASH: 'Espèces caisse à caisse',
  WAVE: 'Wave Business',
  ORANGE_MONEY: 'Orange Money',
  MTN_MOMO: 'MTN MoMo',
  CARD: 'Carte bancaire',
  INTERNAL_CLEARING: 'Compensation compte 467',
};

export const INTER_ENTITY_REQUEST_CATEGORY_LABELS: Record<InterEntityRequestCategory, string> = {
  BREAKFAST_FORECAST: 'Prévision petits-déjeuners',
  ROOM_SERVICE_READY: 'Plateau Room Service prêt',
  ROOM_CHARGE_VERIFY: 'Vérification imputation chambre',
  VIP_ARRIVAL: 'Arrivée VIP / Accueil chambre',
  BANQUET_CATERING: 'Banquet / Séminaire / Traiteur',
  HOUSEKEEPING_EVENT: 'Ménage / Remise en état salle',
  STOCK_TRANSFER: 'Transfert de stock inter-entités',
  GENERAL: 'Coordination générale',
};

export const INTER_ENTITY_REQUEST_PRIORITY_LABELS: Record<InterEntityRequestPriority, string> = {
  NORMAL: 'Normale',
  HIGH: 'Prioritaire',
  URGENT: 'Urgente',
};

export const INTER_ENTITY_REQUEST_STATUS_LABELS: Record<InterEntityRequestStatus, string> = {
  OPEN: 'Ouverte',
  ACKNOWLEDGED: 'Prise en charge',
  DONE: 'Terminée',
  CANCELLED: 'Annulée',
};
