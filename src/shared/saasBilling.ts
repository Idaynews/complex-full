export type SaasSubscriptionStatus =
  | 'TRIAL'
  | 'ACTIVE'
  | 'PAST_DUE'
  | 'GRACE_PERIOD'
  | 'SUSPENDED'
  | 'CANCELLED'
  | 'EXPIRED';

export const SAAS_SUBSCRIPTION_STATUSES: SaasSubscriptionStatus[] = [
  'TRIAL',
  'ACTIVE',
  'PAST_DUE',
  'GRACE_PERIOD',
  'SUSPENDED',
  'CANCELLED',
  'EXPIRED',
];

export const SAAS_STATUS_LABELS: Record<SaasSubscriptionStatus, string> = {
  TRIAL: 'Période d’essai',
  ACTIVE: 'Actif',
  PAST_DUE: 'Paiement en retard',
  GRACE_PERIOD: 'Période de grâce',
  SUSPENDED: 'Suspendu',
  CANCELLED: 'Résilié',
  EXPIRED: 'Expiré',
};

export const SAAS_STATUS_DESCRIPTIONS: Record<SaasSubscriptionStatus, string> = {
  TRIAL: 'Accès complet pendant la durée de l’essai gratuit.',
  ACTIVE: 'Abonnement en règle, toutes les fonctionnalités de la formule sont actives.',
  PAST_DUE: 'Échéance dépassée ou paiement échoué. Régularisation attendue.',
  GRACE_PERIOD: 'Délai temporaire maintenu avant coupure des modules métiers.',
  SUSPENDED: 'Accès aux modules suspendu. Facturation et réactivation restent accessibles.',
  CANCELLED: 'Abonnement résilié. Réactivation possible par souscription.',
  EXPIRED: 'Abonnement arrivé à terme sans renouvellement.',
};

/**
 * Explicit server-side state machine for SaaS subscription lifecycle transitions.
 */
export const SAAS_STATUS_TRANSITIONS: Record<
  SaasSubscriptionStatus,
  SaasSubscriptionStatus[]
> = {
  TRIAL: ['TRIAL', 'ACTIVE', 'PAST_DUE', 'GRACE_PERIOD', 'EXPIRED', 'SUSPENDED', 'CANCELLED'],
  ACTIVE: ['ACTIVE', 'PAST_DUE', 'GRACE_PERIOD', 'EXPIRED', 'SUSPENDED', 'CANCELLED'],
  PAST_DUE: ['ACTIVE', 'PAST_DUE', 'GRACE_PERIOD', 'SUSPENDED', 'EXPIRED', 'CANCELLED'],
  GRACE_PERIOD: ['ACTIVE', 'GRACE_PERIOD', 'SUSPENDED', 'EXPIRED', 'CANCELLED'],
  SUSPENDED: ['ACTIVE', 'TRIAL', 'SUSPENDED', 'EXPIRED', 'CANCELLED'],
  CANCELLED: ['ACTIVE', 'TRIAL', 'CANCELLED', 'EXPIRED'],
  EXPIRED: ['ACTIVE', 'TRIAL', 'EXPIRED', 'CANCELLED', 'SUSPENDED'],
};

export function normalizeSubscriptionStatus(raw: unknown): SaasSubscriptionStatus {
  const upper = String(raw || '').trim().toUpperCase() as SaasSubscriptionStatus;
  if (SAAS_SUBSCRIPTION_STATUSES.includes(upper)) {
    return upper;
  }
  return 'EXPIRED';
}

export function canTransitionSubscriptionStatus(
  fromStatus: SaasSubscriptionStatus,
  toStatus: SaasSubscriptionStatus,
): boolean {
  return SAAS_STATUS_TRANSITIONS[fromStatus]?.includes(toStatus) ?? false;
}

/**
 * Determines whether operational modules (POS, Hotel PMS, CRM, etc.) are unlocked.
 * SUSPENDED, CANCELLED, and EXPIRED strictly deny access to paid features.
 * Self-service billing routes remain accessible so owners can pay and reactivate.
 */
export function isStatusAllowingAccess(status: SaasSubscriptionStatus): boolean {
  return (
    status === 'TRIAL' ||
    status === 'ACTIVE' ||
    status === 'PAST_DUE' ||
    status === 'GRACE_PERIOD'
  );
}

export type SaasPaymentProviderId =
  | 'WAVE'
  | 'CINETPAY'
  | 'PAYSTACK'
  | 'FEDAPAY'
  | 'UNIVERSAL_API'
  | 'MANUAL';

export type SaasPaymentMethod =
  | 'WAVE'
  | 'ORANGE_MONEY'
  | 'MTN_MOMO'
  | 'MOOV_MONEY'
  | 'CARD'
  | 'BANK_TRANSFER';

export const SAAS_PAYMENT_METHODS: SaasPaymentMethod[] = [
  'WAVE',
  'ORANGE_MONEY',
  'MTN_MOMO',
  'MOOV_MONEY',
  'CARD',
  'BANK_TRANSFER',
];

export type SaasTransactionStatus =
  | 'PENDING'
  | 'VERIFIED'
  | 'FAILED'
  | 'CANCELLED'
  | 'REFUNDED';

export type SaasNotificationType =
  | 'TRIAL_EXPIRING_7D'
  | 'TRIAL_EXPIRING_3D'
  | 'TRIAL_EXPIRING_1D'
  | 'RENEWAL_DUE_7D'
  | 'RENEWAL_DUE_3D'
  | 'RENEWAL_DUE_1D'
  | 'DUE_TODAY'
  | 'PAYMENT_FAILED'
  | 'GRACE_PERIOD_STARTED'
  | 'PAST_DUE_ALERT'
  | 'SUBSCRIPTION_EXPIRED'
  | 'SUBSCRIPTION_SUSPENDED'
  | 'SUBSCRIPTION_REACTIVATED'
  | 'SUBSCRIPTION_CANCELLED'
  | 'PAYMENT_CONFIRMED'
  | 'PLAN_CHANGED';

export interface SaasProviderMetadata {
  id: SaasPaymentProviderId;
  name: string;
  region: string;
  currencies: string[];
  methods: SaasPaymentMethod[];
  webhookHeader: string;
  signatureAlgorithm: 'HMAC-SHA256' | 'HMAC-SHA512' | 'MANUAL';
  typicalFees: string;
  strengths: string;
  recommendedFor: string;
  supportsServerVerification: boolean;
}

/**
 * Comparative catalog of West African / Ivorian payment providers.
 * All monetary amounts are handled as integer XOF (no decimals).
 */
export const SAAS_PAYMENT_PROVIDERS: SaasProviderMetadata[] = [
  {
    id: 'CINETPAY',
    name: 'CinetPay',
    region: "Côte d'Ivoire & Afrique de l'Ouest",
    currencies: ['XOF', 'XAF', 'GNF', 'CDF'],
    methods: ['WAVE', 'ORANGE_MONEY', 'MTN_MOMO', 'MOOV_MONEY', 'CARD'],
    webhookHeader: 'X-CinetPay-Signature',
    signatureAlgorithm: 'HMAC-SHA256',
    typicalFees: '~2,0 % – 3,5 % selon le canal',
    strengths: 'Agrégateur leader en CI couvrant tous les opérateurs Mobile Money et cartes bancaires avec une seule API.',
    recommendedFor: 'Encaissement principal multi-opérateurs pour hôtels et groupes en Côte d’Ivoire',
    supportsServerVerification: true,
  },
  {
    id: 'WAVE',
    name: 'Wave Business CI',
    region: "Côte d'Ivoire, Sénégal, Mali, Burkina",
    currencies: ['XOF'],
    methods: ['WAVE'],
    webhookHeader: 'x-wave-signature',
    signatureAlgorithm: 'HMAC-SHA256',
    typicalFees: '~1,0 % (frais très compétitifs)',
    strengths: 'Meilleur taux de conversion mobile en Côte d’Ivoire, règlement rapide et webhooks signés horodatés (t=...,v1=...).',
    recommendedFor: 'Canal privilégié pour maximiser le taux de renouvellement local',
    supportsServerVerification: true,
  },
  {
    id: 'PAYSTACK',
    name: 'Paystack',
    region: "Côte d'Ivoire, Ghana, Nigeria, Kenya",
    currencies: ['XOF', 'NGN', 'GHS', 'USD'],
    methods: ['CARD', 'WAVE', 'ORANGE_MONEY', 'MTN_MOMO'],
    webhookHeader: 'x-paystack-signature',
    signatureAlgorithm: 'HMAC-SHA512',
    typicalFees: '~1,95 % – 3,8 % (cartes locales/internationales)',
    strengths: 'API développeur robuste, vérification HMAC-SHA512, excellent support des cartes internationales et récurrence.',
    recommendedFor: 'Groupes hôteliers payant par carte Visa/Mastercard internationale',
    supportsServerVerification: true,
  },
  {
    id: 'FEDAPAY',
    name: 'FedaPay',
    region: 'Zone UEMOA (CI, BJ, TG, SN, BF, ML, NE)',
    currencies: ['XOF'],
    methods: ['MTN_MOMO', 'MOOV_MONEY', 'ORANGE_MONEY', 'WAVE', 'CARD'],
    webhookHeader: 'X-FEDAPAY-SIGNATURE',
    signatureAlgorithm: 'HMAC-SHA256',
    typicalFees: '~1,8 % – 3,0 %',
    strengths: 'Pensé pour l’écosystème francophone UEMOA avec un tableau de bord simple et vérification serveur native.',
    recommendedFor: 'Alternative régionale fiable ou secours multi-UEMOA',
    supportsServerVerification: true,
  },
  {
    id: 'MANUAL',
    name: 'Virement / Chèque B2B',
    region: 'International & Entreprises CI',
    currencies: ['XOF'],
    methods: ['BANK_TRANSFER'],
    webhookHeader: 'N/A',
    signatureAlgorithm: 'MANUAL',
    typicalFees: '0 % plateforme',
    strengths: 'Idéal pour les contrats annuels de groupes hôteliers nécessitant un bon de commande et un rapprochement comptable.',
    recommendedFor: 'Grands comptes et contrats annuels multi-établissements',
    supportsServerVerification: true,
  },
  {
    id: 'UNIVERSAL_API',
    name: 'Passerelle Universelle HTTPS',
    region: 'Configurable',
    currencies: ['XOF'],
    methods: ['WAVE', 'ORANGE_MONEY', 'MTN_MOMO', 'CARD'],
    webhookHeader: 'x-payment-signature',
    signatureAlgorithm: 'HMAC-SHA256',
    typicalFees: 'Selon contrat prestataire',
    strengths: 'Connecteur standardisé compatible avec toute passerelle HTTPS signée HMAC-SHA256.',
    recommendedFor: 'Intégration personnalisée ou environnement de test',
    supportsServerVerification: true,
  },
];

export function getProviderMetadata(id: string | null | undefined): SaasProviderMetadata {
  const upper = String(id || '').trim().toUpperCase();
  return (
    SAAS_PAYMENT_PROVIDERS.find((p) => p.id === upper) ||
    SAAS_PAYMENT_PROVIDERS[SAAS_PAYMENT_PROVIDERS.length - 1]
  );
}

export interface SaasQuotas {
  maxEstablishments: number;
  maxRooms: number;
  maxUsers: number;
  maxTables: number;
  maxMenuItems: number;
  maxStorageMb: number;
  gracePeriodDays: number;
  premiumFeatures: string[];
}

export interface SaasQuotaUsage {
  establishmentsCount: number;
  roomsCount: number;
  usersCount: number;
  tablesCount: number;
  menuItemsCount: number;
  storageUsedMb: number;
}

export type SaasQuotaMetric =
  | 'establishments'
  | 'rooms'
  | 'users'
  | 'tables'
  | 'menuItems'
  | 'storageMb';

export interface SaasQuotaCheckResult {
  allowed: boolean;
  metric: SaasQuotaMetric;
  current: number;
  limit: number;
  remaining: number;
  percentUsed: number;
}

export interface EffectiveSubscriptionSummary {
  subscriptionId: string | null;
  organizationId: string | null;
  organizationName: string | null;
  ownerRestaurantId: string | null;
  planId: string | null;
  planCode: string | null;
  planName: string | null;
  billingCycle: 'MONTHLY' | 'YEARLY' | null;
  rawStatus: SaasSubscriptionStatus | null;
  effectiveStatus: SaasSubscriptionStatus;
  accessAllowed: boolean;
  isTrial: boolean;
  isInGracePeriod: boolean;
  isPastDue: boolean;
  trialEndsAt: string | null;
  currentPeriodStart: string | null;
  currentPeriodEnd: string | null;
  gracePeriodEndsAt: string | null;
  cancelledAt: string | null;
  suspendedAt: string | null;
  cancelAtPeriodEnd: boolean;
  daysRemaining: number | null;
  quotas: SaasQuotas;
}

export const DEFAULT_PLAN_QUOTAS: Record<string, Partial<SaasQuotas>> = {
  ESSENTIEL: {
    maxEstablishments: 1,
    maxRooms: 10,
    maxUsers: 5,
    maxTables: 12,
    maxMenuItems: 100,
    maxStorageMb: 500,
    gracePeriodDays: 5,
    premiumFeatures: [],
  },
  PROFESSIONNEL: {
    maxEstablishments: 3,
    maxRooms: 40,
    maxUsers: 20,
    maxTables: 40,
    maxMenuItems: 500,
    maxStorageMb: 2048,
    gracePeriodDays: 5,
    premiumFeatures: ['analytics_pro', 'api_webhooks'],
  },
  PREMIUM: {
    maxEstablishments: 15,
    maxRooms: 250,
    maxUsers: 100,
    maxTables: 150,
    maxMenuItems: 2500,
    maxStorageMb: 10240,
    gracePeriodDays: 7,
    premiumFeatures: ['analytics_pro', 'api_webhooks', 'multi_site', 'priority_support', 'white_label'],
  },
};

export function resolveDefaultQuotasForPlanCode(planCode: string | null | undefined): SaasQuotas {
  const upper = String(planCode || '').trim().toUpperCase();
  const base = DEFAULT_PLAN_QUOTAS[upper] || DEFAULT_PLAN_QUOTAS.ESSENTIEL;
  return {
    maxEstablishments: base.maxEstablishments ?? 1,
    maxRooms: base.maxRooms ?? 10,
    maxUsers: base.maxUsers ?? 5,
    maxTables: base.maxTables ?? 12,
    maxMenuItems: base.maxMenuItems ?? 100,
    maxStorageMb: base.maxStorageMb ?? 500,
    gracePeriodDays: base.gracePeriodDays ?? 5,
    premiumFeatures: base.premiumFeatures ? [...base.premiumFeatures] : [],
  };
}
