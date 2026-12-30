import type { Permission } from '../types/index.ts';
import type { PlanFeatureKey } from '../shared/planFeatures.ts';

export type RestaurantNavIconKey =
  | 'dashboard'
  | 'pos'
  | 'orders'
  | 'floor'
  | 'kitchen'
  | 'smartphone'
  | 'menu'
  | 'stocks'
  | 'reservations'
  | 'customers'
  | 'reviews'
  | 'finance'
  | 'accounting'
  | 'management'
  | 'staff'
  | 'subscription'
  | 'diagnostic'
  | 'settings'
  | 'qr'
  | 'plus'
  | 'hotel'
  | 'hotelStays'
  | 'hotelCashier'
  | 'hotelCalendar'
  | 'hotelGuests'
  | 'hotelRooms'
  | 'hotelHousekeeping'
  | 'hotelFinance'
  | 'hotelStaff'
  | 'hotelSettings'
  | 'complexDirection'
  | 'groupClearing'
  | 'groupComms'
  | 'groupAccounting';

export interface RestaurantNavItemDef {
  to: string;
  labelKey: string;
  icon: RestaurantNavIconKey;
  end?: boolean;
  permission: Permission;
  anyPermissions?: Permission[];
  feature?: PlanFeatureKey;
  anyFeatures?: PlanFeatureKey[];
  matchPaths?: string[];
}

export interface RestaurantNavSectionDef {
  id:
    | 'service'
    | 'catalogAndGuests'
    | 'management'
    | 'hotel'
    | 'hotelOperations'
    | 'hotelManagement'
    | 'groupPilotage'
    | 'groupShortcuts';
  titleKey: string;
  items: RestaurantNavItemDef[];
}

export interface RestaurantQuickActionDef {
  id: string;
  to: string;
  labelKey: string;
  icon: RestaurantNavIconKey;
  permission: Permission;
  feature?: PlanFeatureKey;
  primary?: boolean;
}

export const RESTAURANT_NAV_SECTIONS: RestaurantNavSectionDef[] = [
  {
    id: 'service',
    titleKey: 'navGroups.service',
    items: [
      {
        to: '/app',
        labelKey: 'nav.dashboard',
        icon: 'dashboard',
        end: true,
        permission: 'dashboard:read',
      },
      {
        to: '/app/pos',
        labelKey: 'nav.pos',
        icon: 'pos',
        permission: 'pos:use',
        feature: 'pos',
      },
      {
        to: '/app/orders',
        labelKey: 'nav.orders',
        icon: 'orders',
        permission: 'orders:read',
        feature: 'orders',
      },
      {
        to: '/app/floor',
        labelKey: 'nav.floor',
        icon: 'floor',
        permission: 'floor:read',
        feature: 'tables_floor',
      },
      {
        to: '/app/kitchen',
        labelKey: 'nav.kitchen',
        icon: 'kitchen',
        permission: 'kitchen:read',
        feature: 'kds',
      },
      {
        to: '/app/mobile',
        labelKey: 'nav.mobileMode',
        icon: 'smartphone',
        permission: 'pos:use',
        anyPermissions: ['pos:use', 'kitchen:read'],
      },
    ],
  },
  {
    id: 'catalogAndGuests',
    titleKey: 'navGroups.catalogAndGuests',
    items: [
      {
        to: '/app/menu',
        labelKey: 'nav.menu',
        icon: 'menu',
        permission: 'menu:read',
      },
      {
        to: '/app/qr',
        labelKey: 'nav.qr',
        icon: 'qr',
        permission: 'qr:read',
        feature: 'qr_menu',
      },
      {
        to: '/app/stocks',
        labelKey: 'nav.stocks',
        icon: 'stocks',
        permission: 'stocks:read',
        feature: 'stocks_recipes',
      },
      {
        to: '/app/reservations',
        labelKey: 'nav.reservations',
        icon: 'reservations',
        permission: 'reservations:read',
        feature: 'reservations',
      },
      {
        to: '/app/customers',
        labelKey: 'nav.customers',
        icon: 'customers',
        permission: 'customers:read',
        feature: 'customers_loyalty',
      },
      {
        to: '/app/reviews',
        labelKey: 'nav.reviews',
        icon: 'reviews',
        permission: 'customers:read',
        feature: 'customers_loyalty',
      },
    ],
  },
  {
    id: 'management',
    titleKey: 'navGroups.management',
    items: [
      {
        to: '/app/gestion',
        labelKey: 'nav.managementWorkspace',
        icon: 'management',
        permission: 'finance:read',
        feature: 'finance_accounting',
      },
      {
        to: '/app/finance',
        labelKey: 'nav.finance',
        icon: 'finance',
        permission: 'finance:read',
        feature: 'finance_accounting',
      },
      {
        to: '/app/gestion/accounting',
        labelKey: 'nav.accountingSyscohada',
        icon: 'accounting',
        permission: 'finance:read',
        feature: 'finance_accounting',
      },
      {
        to: '/app/staff',
        labelKey: 'nav.staff',
        icon: 'staff',
        permission: 'staff:read',
      },
      {
        to: '/app/subscription',
        labelKey: 'nav.subscription',
        icon: 'subscription',
        permission: 'settings:read',
      },
      {
        to: '/app/diagnostic',
        labelKey: 'nav.diagnostic',
        icon: 'diagnostic',
        permission: 'settings:read',
      },
      {
        to: '/app/settings',
        labelKey: 'nav.settings',
        icon: 'settings',
        permission: 'settings:read',
      },
    ],
  },
];

export const RESTAURANT_QUICK_ACTIONS: RestaurantQuickActionDef[] = [
  {
    id: 'new-order',
    to: '/app/pos',
    labelKey: 'quickActions.newOrder',
    icon: 'plus',
    permission: 'pos:use',
    feature: 'pos',
    primary: true,
  },
  {
    id: 'kds',
    to: '/app/kitchen',
    labelKey: 'quickActions.kds',
    icon: 'kitchen',
    permission: 'kitchen:read',
    feature: 'kds',
  },
  {
    id: 'qr-tables',
    to: '/app/floor?tab=qr',
    labelKey: 'quickActions.qrTables',
    icon: 'qr',
    permission: 'qr:read',
    feature: 'qr_menu',
  },
  {
    id: 'reservations',
    to: '/app/reservations',
    labelKey: 'quickActions.reservations',
    icon: 'reservations',
    permission: 'reservations:read',
    feature: 'reservations',
  },
  {
    id: 'orders',
    to: '/app/orders',
    labelKey: 'quickActions.orders',
    icon: 'orders',
    permission: 'orders:read',
    feature: 'orders',
  },
];

export const RESTAURANT_SIDEBAR_NAV_SECTIONS: RestaurantNavSectionDef[] = [
  {
    id: 'service',
    titleKey: 'navGroups.sidebarService',
    items: [
      {
        to: '/app',
        labelKey: 'nav.dashboard',
        icon: 'dashboard',
        end: true,
        permission: 'dashboard:read',
      },
      {
        to: '/app/pos',
        labelKey: 'nav.pos',
        icon: 'pos',
        permission: 'pos:use',
        feature: 'pos',
      },
      {
        to: '/app/orders',
        labelKey: 'nav.orders',
        icon: 'orders',
        permission: 'orders:read',
        feature: 'orders',
      },
      {
        to: '/app/floor',
        labelKey: 'nav.floor',
        icon: 'floor',
        permission: 'floor:read',
        anyFeatures: ['tables_floor', 'qr_menu'],
        matchPaths: ['/app/floor', '/app/qr'],
      },
      {
        to: '/app/kitchen',
        labelKey: 'nav.kitchen',
        icon: 'kitchen',
        permission: 'kitchen:read',
        feature: 'kds',
      },
    ],
  },
  {
    id: 'catalogAndGuests',
    titleKey: 'navGroups.sidebarCatalogAndGuests',
    items: [
      {
        to: '/app/menu',
        labelKey: 'nav.menu',
        icon: 'menu',
        permission: 'menu:read',
      },
      {
        to: '/app/stocks',
        labelKey: 'nav.stocks',
        icon: 'stocks',
        permission: 'stocks:read',
        feature: 'stocks_recipes',
      },
      {
        to: '/app/customers',
        labelKey: 'nav.clientsAndReservations',
        icon: 'customers',
        permission: 'customers:read',
        anyPermissions: ['customers:read', 'reservations:read'],
        anyFeatures: ['customers_loyalty', 'reservations'],
        matchPaths: ['/app/customers', '/app/reservations', '/app/reviews'],
      },
    ],
  },
  {
    id: 'management',
    titleKey: 'navGroups.sidebarManagement',
    items: [
      {
        to: '/app/gestion',
        labelKey: 'nav.managementAndFinance',
        icon: 'management',
        permission: 'finance:read',
        feature: 'finance_accounting',
        matchPaths: ['/app/gestion', '/app/finance'],
      },
      {
        to: '/app/staff',
        labelKey: 'nav.staff',
        icon: 'staff',
        permission: 'staff:read',
      },
      {
        to: '/app/settings',
        labelKey: 'nav.settings',
        icon: 'settings',
        permission: 'settings:read',
        matchPaths: ['/app/settings', '/app/subscription', '/app/diagnostic'],
      },
    ],
  },
];

function isNavItemFeatureAllowed(
  item: Pick<RestaurantNavItemDef, 'feature' | 'anyFeatures'>,
  hasFeature?: (feature: PlanFeatureKey) => boolean,
): boolean {
  if (!hasFeature) return true;
  if (item.feature && !hasFeature(item.feature)) return false;
  if (item.anyFeatures && item.anyFeatures.length > 0) {
    return item.anyFeatures.some((f) => hasFeature(f));
  }
  return true;
}

export function filterNavSectionsByPermission(
  can: (permission: Permission) => boolean,
  hasFeature?: (feature: PlanFeatureKey) => boolean,
): RestaurantNavSectionDef[] {
  return RESTAURANT_NAV_SECTIONS.map((section) => ({
    ...section,
    items: section.items.filter(
      (item) => can(item.permission) && isNavItemFeatureAllowed(item, hasFeature),
    ),
  })).filter((section) => section.items.length > 0);
}

export function filterSidebarNavSectionsByPermission(
  can: (permission: Permission) => boolean,
  hasFeature?: (feature: PlanFeatureKey) => boolean,
): RestaurantNavSectionDef[] {
  return RESTAURANT_SIDEBAR_NAV_SECTIONS.map((section) => ({
    ...section,
    items: section.items.filter((item) => {
      const permOk =
        item.anyPermissions && item.anyPermissions.length > 0
          ? item.anyPermissions.some((p) => can(p))
          : can(item.permission);
      return permOk && isNavItemFeatureAllowed(item, hasFeature);
    }),
  })).filter((section) => section.items.length > 0);
}

export const HOTEL_SIDEBAR_NAV_SECTIONS: RestaurantNavSectionDef[] = [
  {
    id: 'hotel',
    titleKey: 'navGroups.sidebarHotelReception',
    items: [
      {
        to: '/app/hotel',
        labelKey: 'nav.hotelOverview',
        icon: 'hotel',
        end: true,
        permission: 'hotel:read',
        feature: 'hotel_pms',
      },
      {
        to: '/app/hotel/stays',
        labelKey: 'nav.hotelStays',
        icon: 'hotelStays',
        permission: 'hotel:read',
        feature: 'hotel_pms',
        matchPaths: ['/app/hotel/stays', '/app/hotel/calendar'],
      },
      {
        to: '/app/hotel/cashier',
        labelKey: 'nav.hotelCashier',
        icon: 'hotelCashier',
        permission: 'hotel:read',
        feature: 'hotel_pms',
      },
    ],
  },
  {
    id: 'hotelOperations',
    titleKey: 'navGroups.sidebarHotelOperations',
    items: [
      {
        to: '/app/hotel/rooms',
        labelKey: 'nav.hotelRooms',
        icon: 'hotelRooms',
        permission: 'hotel:read',
        feature: 'hotel_pms',
      },
      {
        to: '/app/hotel/housekeeping',
        labelKey: 'nav.hotelHousekeeping',
        icon: 'hotelHousekeeping',
        permission: 'hotel:read',
        feature: 'hotel_pms',
      },
      {
        to: '/app/hotel/guests',
        labelKey: 'nav.hotelGuests',
        icon: 'hotelGuests',
        permission: 'hotel:read',
        feature: 'hotel_pms',
      },
    ],
  },
  {
    id: 'hotelManagement',
    titleKey: 'navGroups.sidebarHotelManagement',
    items: [
      {
        to: '/app/hotel/finance',
        labelKey: 'nav.hotelFinance',
        icon: 'hotelFinance',
        permission: 'finance:read',
        feature: 'hotel_pms',
      },
      {
        to: '/app/hotel/staff',
        labelKey: 'nav.hotelStaff',
        icon: 'hotelStaff',
        permission: 'staff:read',
        feature: 'hotel_pms',
      },
      {
        to: '/app/hotel/settings',
        labelKey: 'nav.hotelSettings',
        icon: 'hotelSettings',
        permission: 'settings:read',
        feature: 'hotel_pms',
      },
    ],
  },
];

export const GROUP_SIDEBAR_NAV_SECTIONS: RestaurantNavSectionDef[] = [
  {
    id: 'groupPilotage',
    titleKey: 'navGroups.sidebarGroupPilotage',
    items: [
      {
        to: '/app/hotel/direction',
        labelKey: 'nav.groupOverview',
        icon: 'complexDirection',
        end: true,
        permission: 'finance:read',
        feature: 'hotel_pms',
      },
      {
        to: '/app/hotel/direction?tab=clearing',
        labelKey: 'nav.groupClearing',
        icon: 'groupClearing',
        end: true,
        permission: 'finance:read',
        feature: 'hotel_pms',
      },
      {
        to: '/app/hotel/direction?tab=comms',
        labelKey: 'nav.groupComms',
        icon: 'groupComms',
        end: true,
        permission: 'finance:read',
        feature: 'hotel_pms',
      },
      {
        to: '/app/hotel/direction?tab=accounting',
        labelKey: 'nav.groupAccounting',
        icon: 'groupAccounting',
        end: true,
        permission: 'finance:read',
        feature: 'hotel_pms',
      },
    ],
  },
  {
    id: 'groupShortcuts',
    titleKey: 'navGroups.sidebarGroupShortcuts',
    items: [
      {
        to: '/app/hotel/finance',
        labelKey: 'nav.hotelFinance',
        icon: 'hotelFinance',
        permission: 'finance:read',
        feature: 'hotel_pms',
      },
      {
        to: '/app/finance',
        labelKey: 'nav.finance',
        icon: 'finance',
        permission: 'finance:read',
        feature: 'finance_accounting',
      },
    ],
  },
];

export function filterHotelSidebarNavSectionsByPermission(
  can: (permission: Permission) => boolean,
  hasFeature?: (feature: PlanFeatureKey) => boolean,
): RestaurantNavSectionDef[] {
  return HOTEL_SIDEBAR_NAV_SECTIONS.map((section) => ({
    ...section,
    items: section.items.filter(
      (item) => can(item.permission) && isNavItemFeatureAllowed(item, hasFeature),
    ),
  })).filter((section) => section.items.length > 0);
}

export function filterGroupSidebarNavSectionsByPermission(
  can: (permission: Permission) => boolean,
  hasFeature?: (feature: PlanFeatureKey) => boolean,
): RestaurantNavSectionDef[] {
  return GROUP_SIDEBAR_NAV_SECTIONS.map((section) => ({
    ...section,
    items: section.items.filter(
      (item) => can(item.permission) && isNavItemFeatureAllowed(item, hasFeature),
    ),
  })).filter((section) => section.items.length > 0);
}

export function filterQuickActionsByPermission(
  can: (permission: Permission) => boolean,
  maxItems = 4,
  hasFeature?: (feature: PlanFeatureKey) => boolean,
): RestaurantQuickActionDef[] {
  return RESTAURANT_QUICK_ACTIONS.filter(
    (act) =>
      can(act.permission) && (!hasFeature || !act.feature || hasFeature(act.feature)),
  ).slice(0, maxItems);
}

export interface WorkspaceSpaceDef {
  id: string;
  order: number;
  group: 'pilotage' | 'hebergement' | 'crmFinance' | 'restauration' | 'administration';
  groupLabel: string;
  title: string;
  description: string;
  to: string;
  icon: RestaurantNavIconKey;
  permission?: Permission;
  anyPermissions?: Permission[];
  feature?: PlanFeatureKey;
  anyFeatures?: PlanFeatureKey[];
  superAdminOnly?: boolean;
  secondaryLinks?: Array<{
    label: string;
    to: string;
    permission?: Permission;
    feature?: PlanFeatureKey;
  }>;
}

export const WORKSPACE_SPACES_DIRECTORY: WorkspaceSpaceDef[] = [
  {
    id: 'direction-generale',
    order: 1,
    group: 'pilotage',
    groupLabel: 'Pilotage & Stratégie',
    title: 'Direction générale',
    description: 'Tableau de bord consolidé, indicateurs clés et arbitrages groupe.',
    to: '/app/hotel/direction',
    icon: 'complexDirection',
    anyPermissions: ['finance:read', 'dashboard:read'],
    secondaryLinks: [
      { label: 'Vue restaurant', to: '/app', permission: 'dashboard:read' },
    ],
  },
  {
    id: 'reception',
    order: 2,
    group: 'hebergement',
    groupLabel: 'Hôtel & Hébergement',
    title: 'Réception',
    description: 'Arrivées, départs, check-in rapide et caisse de réception.',
    to: '/app/hotel',
    icon: 'hotel',
    permission: 'hotel:read',
    feature: 'hotel_pms',
    secondaryLinks: [
      { label: 'Caisse hôtel', to: '/app/hotel/cashier', permission: 'hotel:read', feature: 'hotel_pms' },
    ],
  },
  {
    id: 'reservations',
    order: 3,
    group: 'hebergement',
    groupLabel: 'Hôtel & Hébergement',
    title: 'Réservations',
    description: 'Séjours hôteliers et réservations de tables restaurant.',
    to: '/app/hotel/stays',
    icon: 'hotelStays',
    anyPermissions: ['hotel:read', 'reservations:read'],
    anyFeatures: ['hotel_pms', 'reservations'],
    secondaryLinks: [
      { label: 'Tables resto', to: '/app/reservations', permission: 'reservations:read', feature: 'reservations' },
    ],
  },
  {
    id: 'planning-chambres',
    order: 4,
    group: 'hebergement',
    groupLabel: 'Hôtel & Hébergement',
    title: 'Planning des chambres',
    description: 'Calendrier visuel d’occupation, blocages et disponibilités.',
    to: '/app/hotel/calendar',
    icon: 'hotelCalendar',
    permission: 'hotel:read',
    feature: 'hotel_pms',
  },
  {
    id: 'housekeeping',
    order: 5,
    group: 'hebergement',
    groupLabel: 'Hôtel & Hébergement',
    title: 'Housekeeping',
    description: 'Statuts ménage, rondes d’étage et demandes des chambres.',
    to: '/app/hotel/housekeeping',
    icon: 'hotelHousekeeping',
    permission: 'hotel:read',
    feature: 'hotel_pms',
  },
  {
    id: 'maintenance',
    order: 6,
    group: 'hebergement',
    groupLabel: 'Hôtel & Hébergement',
    title: 'Maintenance',
    description: 'Tickets techniques, chambres hors service et suivi interventions.',
    to: '/app/hotel/housekeeping?tab=maintenance',
    icon: 'hotelRooms',
    permission: 'hotel:read',
    feature: 'hotel_pms',
    secondaryLinks: [
      { label: 'Parc chambres', to: '/app/hotel/rooms', permission: 'hotel:read', feature: 'hotel_pms' },
    ],
  },
  {
    id: 'clients-crm',
    order: 7,
    group: 'crmFinance',
    groupLabel: 'CRM & Finance',
    title: 'Clients et CRM',
    description: 'Fiches clients, VIP, entreprises, contrats, fidélité et réclamations.',
    to: '/app/hotel/guests',
    icon: 'hotelGuests',
    anyPermissions: ['hotel:read', 'customers:read'],
    anyFeatures: ['hotel_pms', 'customers_loyalty'],
    secondaryLinks: [
      { label: 'Clients resto', to: '/app/customers', permission: 'customers:read', feature: 'customers_loyalty' },
    ],
  },
  {
    id: 'finance',
    order: 8,
    group: 'crmFinance',
    groupLabel: 'CRM & Finance',
    title: 'Finance',
    description: 'Facturation, trésorerie, folios hôtel et comptabilité SYSCOHADA.',
    to: '/app/finance',
    icon: 'finance',
    permission: 'finance:read',
    feature: 'finance_accounting',
    secondaryLinks: [
      { label: 'Finance hôtel', to: '/app/hotel/finance', permission: 'finance:read', feature: 'hotel_pms' },
      { label: 'SYSCOHADA', to: '/app/gestion/accounting', permission: 'finance:read', feature: 'finance_accounting' },
    ],
  },
  {
    id: 'restauration',
    order: 9,
    group: 'restauration',
    groupLabel: 'Restauration & Stocks',
    title: 'Restauration',
    description: 'Caisse POS, commandes, plan de salle, KDS cuisine, carte et QR.',
    to: '/app/pos',
    icon: 'pos',
    anyPermissions: ['pos:use', 'orders:read', 'floor:read', 'kitchen:read', 'menu:read'],
    secondaryLinks: [
      { label: 'Commandes', to: '/app/orders', permission: 'orders:read', feature: 'orders' },
      { label: 'Salle', to: '/app/floor', permission: 'floor:read', feature: 'tables_floor' },
      { label: 'Cuisine KDS', to: '/app/kitchen', permission: 'kitchen:read', feature: 'kds' },
      { label: 'Carte', to: '/app/menu', permission: 'menu:read' },
    ],
  },
  {
    id: 'stocks',
    order: 10,
    group: 'restauration',
    groupLabel: 'Restauration & Stocks',
    title: 'Stocks',
    description: 'Inventaires, fiches techniques, achats fournisseurs et alertes.',
    to: '/app/stocks',
    icon: 'stocks',
    permission: 'stocks:read',
    feature: 'stocks_recipes',
  },
  {
    id: 'personnel',
    order: 11,
    group: 'administration',
    groupLabel: 'Équipe & Administration',
    title: 'Personnel',
    description: 'Équipes, rôles, permissions, plannings et pointage PIN.',
    to: '/app/staff',
    icon: 'staff',
    permission: 'staff:read',
    secondaryLinks: [
      { label: 'Équipe hôtel', to: '/app/hotel/staff', permission: 'staff:read', feature: 'hotel_pms' },
    ],
  },
  {
    id: 'rapports',
    order: 12,
    group: 'crmFinance',
    groupLabel: 'CRM & Finance',
    title: 'Rapports',
    description: 'Clôtures Z de caisse, exports autorisés et synthèses périodiques.',
    to: '/app/finance?tab=z-reports',
    icon: 'accounting',
    permission: 'finance:read',
    feature: 'finance_accounting',
  },
  {
    id: 'parametres',
    order: 13,
    group: 'administration',
    groupLabel: 'Équipe & Administration',
    title: 'Paramètres',
    description: 'Configuration établissement, hôtel, diagnostic système et sécurité.',
    to: '/app/settings',
    icon: 'settings',
    permission: 'settings:read',
    secondaryLinks: [
      { label: 'Paramètres hôtel', to: '/app/hotel/settings', permission: 'settings:read', feature: 'hotel_pms' },
      { label: 'Diagnostic', to: '/app/diagnostic', permission: 'settings:read' },
    ],
  },
  {
    id: 'admin-organisation',
    order: 14,
    group: 'administration',
    groupLabel: 'Équipe & Administration',
    title: 'Administration organisation',
    description: 'Abonnement SaaS, quotas, factures et établissements du groupe.',
    to: '/app/subscription',
    icon: 'subscription',
    permission: 'settings:read',
  },
  {
    id: 'admin-saas',
    order: 15,
    group: 'administration',
    groupLabel: 'Équipe & Administration',
    title: 'Administration SaaS',
    description: 'Console plateforme : abonnés, paiements, webhooks et support.',
    to: '/superadmin',
    icon: 'management',
    superAdminOnly: true,
  },
];

export function filterWorkspaceSpacesByAccess(
  can: (permission: Permission) => boolean,
  hasFeature?: (feature: PlanFeatureKey) => boolean,
  isSuperAdmin = false,
): WorkspaceSpaceDef[] {
  return WORKSPACE_SPACES_DIRECTORY.filter((space) => {
    if (space.superAdminOnly) return isSuperAdmin;
    const permOk =
      space.anyPermissions && space.anyPermissions.length > 0
        ? space.anyPermissions.some((p) => can(p))
        : space.permission
          ? can(space.permission)
          : true;
    if (!permOk) return false;
    return isNavItemFeatureAllowed(space, hasFeature);
  }).map((space) => {
    let resolvedTo = space.to;
    if (space.id === 'direction-generale' && (!hasFeature || !hasFeature('hotel_pms'))) {
      resolvedTo = '/app';
    }
    if (space.id === 'reservations' && (!can('hotel:read') || (hasFeature && !hasFeature('hotel_pms')))) {
      resolvedTo = '/app/reservations';
    }
    if (space.id === 'clients-crm' && (!can('hotel:read') || (hasFeature && !hasFeature('hotel_pms')))) {
      resolvedTo = '/app/customers';
    }
    return {
      ...space,
      to: resolvedTo,
      secondaryLinks: space.secondaryLinks?.filter((link) => {
        const lPerm = link.permission ? can(link.permission) : true;
        const lFeat = !hasFeature || !link.feature || hasFeature(link.feature);
        return lPerm && lFeat;
      }),
    };
  });
}

