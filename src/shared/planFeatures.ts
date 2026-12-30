export type PlanFeatureKey =
  | 'pos'
  | 'orders'
  | 'tables_floor'
  | 'qr_menu'
  | 'kds'
  | 'stocks_recipes'
  | 'reservations'
  | 'click_collect'
  | 'customers_loyalty'
  | 'online_payments'
  | 'finance_accounting'
  | 'b2b_fne'
  | 'staff_hr'
  | 'whatsapp'
  | 'offline_vault'
  | 'multi_site'
  | 'hotel_pms';

export type PlanFeatureFlags = Record<PlanFeatureKey, boolean>;

export interface PlanFeatureDefinition {
  key: PlanFeatureKey;
  label: string;
  shortLabel: string;
  description: string;
  category: 'service' | 'catalog' | 'finance' | 'platform';
  highlight?: boolean;
  defaultPlans: Array<'ESSENTIEL' | 'PROFESSIONNEL' | 'PREMIUM'>;
}

export const PLAN_FEATURE_CATALOG: PlanFeatureDefinition[] = [
  {
    key: 'pos',
    label: 'Caisse POS tactile & reçus',
    shortLabel: 'Caisse POS',
    description: 'Encaissement en salle / à emporter, tickets et caisse journalière.',
    category: 'service',
    defaultPlans: ['ESSENTIEL', 'PROFESSIONNEL', 'PREMIUM'],
  },
  {
    key: 'orders',
    label: 'Suivi des commandes en temps réel',
    shortLabel: 'Commandes',
    description: 'Flux des commandes actives, statuts et notifications équipe.',
    category: 'service',
    defaultPlans: ['ESSENTIEL', 'PROFESSIONNEL', 'PREMIUM'],
  },
  {
    key: 'tables_floor',
    label: 'Gestion de salle & plan de tables',
    shortLabel: 'Salle & tables',
    description: 'Zones, espaces, transferts et fusion de tables.',
    category: 'service',
    defaultPlans: ['ESSENTIEL', 'PROFESSIONNEL', 'PREMIUM'],
  },
  {
    key: 'qr_menu',
    label: 'Menu digital QR Code par table',
    shortLabel: 'QR Code table',
    description: 'Génération et gestion des QR Codes de commande autonome.',
    category: 'service',
    defaultPlans: ['ESSENTIEL', 'PROFESSIONNEL', 'PREMIUM'],
  },
  {
    key: 'kds',
    label: 'Écrans KDS Cuisine & Bar séparés',
    shortLabel: 'KDS Cuisine/Bar',
    description: 'Tableaux de préparation en direct dédiés cuisine et bar.',
    category: 'service',
    defaultPlans: ['PROFESSIONNEL', 'PREMIUM'],
  },
  {
    key: 'click_collect',
    label: 'Vitrine Click & Collect & livraison',
    shortLabel: 'Click & Collect',
    description: 'Commande en ligne client, créneaux de retrait et zones de livraison.',
    category: 'catalog',
    defaultPlans: ['ESSENTIEL', 'PROFESSIONNEL', 'PREMIUM'],
  },
  {
    key: 'stocks_recipes',
    label: 'Stocks avancés, recettes & alertes',
    shortLabel: 'Stocks & recettes',
    description: 'Fiches techniques, bons de commande, inventaires, pertes et alertes e-mail.',
    category: 'catalog',
    defaultPlans: ['PROFESSIONNEL', 'PREMIUM'],
  },
  {
    key: 'reservations',
    label: 'Réservations en ligne & calendrier',
    shortLabel: 'Réservations',
    description: 'Prise de réservation publique, acomptes et affectation de tables.',
    category: 'catalog',
    defaultPlans: ['PROFESSIONNEL', 'PREMIUM'],
  },
  {
    key: 'customers_loyalty',
    label: 'Clients, fidélité & avis',
    shortLabel: 'Clients & fidélité',
    description: 'Base CRM clients, points de fidélité et gestion des avis.',
    category: 'catalog',
    defaultPlans: ['PROFESSIONNEL', 'PREMIUM'],
  },
  {
    key: 'online_payments',
    label: 'Paiements en ligne (Mobile Money / Carte)',
    shortLabel: 'Paiements en ligne',
    description: 'Encaissements Wave, Orange Money, MTN MoMo et carte bancaire.',
    category: 'finance',
    defaultPlans: ['PROFESSIONNEL', 'PREMIUM'],
  },
  {
    key: 'finance_accounting',
    label: 'Rapports financiers, gestion & SYSCOHADA',
    shortLabel: 'Finance & SYSCOHADA',
    description: 'Trésorerie, dépenses, fournisseurs, comptabilité SYSCOHADA et rapport fiscal.',
    category: 'finance',
    defaultPlans: ['PROFESSIONNEL', 'PREMIUM'],
  },
  {
    key: 'b2b_fne',
    label: 'Facturation B2B & FNE certifiée',
    shortLabel: 'B2B & FNE',
    description: 'Proformas/factures entreprises et certification fiscale FNE.',
    category: 'finance',
    defaultPlans: ['PREMIUM'],
  },
  {
    key: 'staff_hr',
    label: 'Équipe avancée, planning & paie',
    shortLabel: 'Planning & paie',
    description: 'Plannings d’équipe, pointage PIN et fiches de paie mensuelles.',
    category: 'platform',
    defaultPlans: ['PROFESSIONNEL', 'PREMIUM'],
  },
  {
    key: 'whatsapp',
    label: 'Notifications WhatsApp Cloud API',
    shortLabel: 'WhatsApp API',
    description: 'Envoi de reçus et confirmations de réservation via WhatsApp.',
    category: 'platform',
    defaultPlans: ['PROFESSIONNEL', 'PREMIUM'],
  },
  {
    key: 'offline_vault',
    label: 'Coffre POS hors-ligne chiffré',
    shortLabel: 'POS hors-ligne',
    description: 'Sauvegarde chiffrée et synchronisation différée des commandes en cas de coupure.',
    category: 'platform',
    defaultPlans: ['PROFESSIONNEL', 'PREMIUM'],
  },
  {
    key: 'multi_site',
    label: 'Multi-sites (plusieurs établissements)',
    shortLabel: 'Multi-sites',
    description: 'Créer des filiales, basculer entre établissements et consulter la vue consolidée.',
    category: 'platform',
    highlight: true,
    defaultPlans: ['PREMIUM'],
  },
  {
    key: 'hotel_pms',
    label: 'Gestion Hôtel (PMS : chambres, séjours, ménage)',
    shortLabel: 'Gestion Hôtel',
    description: 'Module hôtelier séparé du restaurant : types de chambres, séjours, check-in/out, folio et ménage.',
    category: 'platform',
    highlight: true,
    defaultPlans: ['PREMIUM'],
  },
];

export const PLAN_FEATURE_KEYS: PlanFeatureKey[] = PLAN_FEATURE_CATALOG.map(
  (item) => item.key,
);

const FEATURE_DEFINITION_MAP = new Map<PlanFeatureKey, PlanFeatureDefinition>(
  PLAN_FEATURE_CATALOG.map((item) => [item.key, item]),
);

export const PLAN_FEATURE_CATEGORY_LABELS: Record<
  PlanFeatureDefinition['category'],
  string
> = {
  service: 'Service & salle',
  catalog: 'Catalogue, stocks & clients',
  finance: 'Paiements & finance',
  platform: 'Équipe, outils & multi-sites',
};

export function createEmptyPlanFeatureFlags(): PlanFeatureFlags {
  return {
    pos: false,
    orders: false,
    tables_floor: false,
    qr_menu: false,
    kds: false,
    stocks_recipes: false,
    reservations: false,
    click_collect: false,
    customers_loyalty: false,
    online_payments: false,
    finance_accounting: false,
    b2b_fne: false,
    staff_hr: false,
    whatsapp: false,
    offline_vault: false,
    multi_site: false,
    hotel_pms: false,
  };
}

export function getDefaultPlanFeatureFlags(planCode?: string | null): PlanFeatureFlags {
  const normalized = String(planCode || '').trim().toUpperCase();
  const flags = createEmptyPlanFeatureFlags();
  if (normalized === 'PRO' || normalized === 'PROFESSIONNEL') {
    for (const def of PLAN_FEATURE_CATALOG) {
      flags[def.key] = def.defaultPlans.includes('PROFESSIONNEL');
    }
    return flags;
  }
  if (normalized === 'PREMIUM' || normalized === 'ENTERPRISE') {
    for (const def of PLAN_FEATURE_CATALOG) {
      flags[def.key] = def.defaultPlans.includes('PREMIUM');
    }
    return flags;
  }
  for (const def of PLAN_FEATURE_CATALOG) {
    flags[def.key] = def.defaultPlans.includes('ESSENTIEL');
  }
  return flags;
}

export function parseRawFeatureFlags(raw: unknown): Record<string, unknown> | null {
  if (!raw) return null;
  if (typeof raw === 'object' && !Array.isArray(raw)) {
    return raw as Record<string, unknown>;
  }
  if (typeof raw === 'string') {
    const trimmed = raw.trim();
    if (!trimmed) return null;
    try {
      const parsed = JSON.parse(trimmed);
      if (parsed && typeof parsed === 'object' && !Array.isArray(parsed)) {
        return parsed as Record<string, unknown>;
      }
    } catch {
      return null;
    }
  }
  return null;
}

export function normalizePlanFeatureFlags(
  raw: unknown,
  planCode?: string | null,
): PlanFeatureFlags {
  const parsed = parseRawFeatureFlags(raw);
  const hasExplicitEntries =
    parsed !== null &&
    PLAN_FEATURE_KEYS.some((key) => Object.prototype.hasOwnProperty.call(parsed, key));

  if (!hasExplicitEntries) {
    return getDefaultPlanFeatureFlags(planCode);
  }

  const out = createEmptyPlanFeatureFlags();
  for (const key of PLAN_FEATURE_KEYS) {
    out[key] = parsed[key] === true;
  }
  return out;
}

export function hasPlanFeature(
  flags: Partial<PlanFeatureFlags> | null | undefined,
  key: PlanFeatureKey,
): boolean {
  if (!flags) return false;
  return flags[key] === true;
}

export function getPlanFeatureDefinition(key: PlanFeatureKey): PlanFeatureDefinition {
  return FEATURE_DEFINITION_MAP.get(key) || PLAN_FEATURE_CATALOG[0];
}

export function deriveFeatureLabelsFromFlags(flags: PlanFeatureFlags): string[] {
  return PLAN_FEATURE_CATALOG.filter((def) => flags[def.key] === true).map(
    (def) => def.label,
  );
}

export function countEnabledPlanFeatures(flags: Partial<PlanFeatureFlags> | null | undefined): number {
  if (!flags) return 0;
  return PLAN_FEATURE_KEYS.filter((key) => flags[key] === true).length;
}
