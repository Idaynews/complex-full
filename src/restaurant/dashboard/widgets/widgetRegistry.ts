import type {
  DashboardWidgetDefinition,
  DashboardWidgetId,
  DashboardWidgetPreference,
} from './types';

export const DASHBOARD_WIDGET_REGISTRY: DashboardWidgetDefinition[] = [
  {
    id: 'quick-actions',
    titleKey: 'dashboard.widgets.quickActionsTitle',
    descriptionKey: 'dashboard.widgets.quickActionsDesc',
    colSpanClass: 'lg:col-span-12',
  },
  {
    id: 'daily-revenue',
    requiresFinance: true,
    titleKey: 'dashboard.widgets.dailyRevenueTitle',
    descriptionKey: 'dashboard.widgets.dailyRevenueDesc',
    colSpanClass: 'lg:col-span-4',
  },
  {
    id: 'active-orders',
    titleKey: 'dashboard.widgets.activeOrdersTitle',
    descriptionKey: 'dashboard.widgets.activeOrdersDesc',
    colSpanClass: 'lg:col-span-4',
  },
  {
    id: 'stock-alerts',
    requiresStocks: true,
    titleKey: 'dashboard.widgets.stockAlertsTitle',
    descriptionKey: 'dashboard.widgets.stockAlertsDesc',
    colSpanClass: 'lg:col-span-4',
  },
  {
    id: 'kpi-overview',
    requiresFinance: true,
    titleKey: 'dashboard.widgets.kpisTitle',
    colSpanClass: 'lg:col-span-12',
  },
  {
    id: 'realtime-finance',
    titleKey: 'dashboard.widgets.realtimeFinanceTitle',
    colSpanClass: 'lg:col-span-12',
    requiresFinance: true,
  },
  {
    id: 'sales-chart',
    requiresFinance: true,
    titleKey: 'dashboard.widgets.salesChartTitle',
    colSpanClass: 'lg:col-span-8',
  },
  {
    id: 'financial-summary',
    requiresFinance: true,
    titleKey: 'dashboard.widgets.financialSummaryTitle',
    colSpanClass: 'lg:col-span-4',
  },
  {
    id: 'top-items',
    requiresFinance: true,
    titleKey: 'dashboard.widgets.topItemsTitle',
    colSpanClass: 'lg:col-span-6',
  },
  {
    id: 'staff-activity',
    requiresAudit: true,
    titleKey: 'dashboard.widgets.staffActivityTitle',
    colSpanClass: 'lg:col-span-6',
  },
  {
    id: 'recent-orders',
    titleKey: 'dashboard.widgets.recentOrdersTitle',
    colSpanClass: 'lg:col-span-12',
  },
  {
    id: 'service-reviews',
    titleKey: 'dashboard.widgets.serviceReviewsTitle',
    descriptionKey: 'dashboard.widgets.serviceReviewsDesc',
    colSpanClass: 'lg:col-span-12',
  },
];

export const WIDGET_DEFINITION_MAP: Record<
  DashboardWidgetId,
  DashboardWidgetDefinition
> = Object.fromEntries(
  DASHBOARD_WIDGET_REGISTRY.map((w) => [w.id, w]),
) as Record<DashboardWidgetId, DashboardWidgetDefinition>;

export function getDefaultWidgetPreferences(): DashboardWidgetPreference[] {
  return DASHBOARD_WIDGET_REGISTRY.map((def, idx) => ({
    id: def.id,
    visible: true,
    order: idx,
  }));
}

export function normalizeWidgetPreferences(
  raw: unknown,
): DashboardWidgetPreference[] {
  const defaults = getDefaultWidgetPreferences();
  if (!Array.isArray(raw)) return defaults;

  const byId = new Map<DashboardWidgetId, DashboardWidgetPreference>();
  for (const item of raw) {
    if (
      item &&
      typeof item === 'object' &&
      'id' in item &&
      typeof item.id === 'string' &&
      item.id in WIDGET_DEFINITION_MAP
    ) {
      const id = item.id as DashboardWidgetId;
      byId.set(id, {
        id,
        visible: typeof item.visible === 'boolean' ? item.visible : true,
        order: typeof item.order === 'number' ? item.order : 999,
      });
    }
  }

  const merged = defaults.map((def) => {
    const saved = byId.get(def.id);
    if (saved) return saved;
    return { ...def, order: defaults.length + def.order };
  });
  merged.sort((a, b) => a.order - b.order);
  return merged.map((item, idx) => ({ ...item, order: idx }));
}

export function toggleWidgetVisibility(
  prefs: DashboardWidgetPreference[],
  id: DashboardWidgetId,
): DashboardWidgetPreference[] {
  return prefs.map((p) => (p.id === id ? { ...p, visible: !p.visible } : p));
}

export function moveWidgetOrder(
  prefs: DashboardWidgetPreference[],
  id: DashboardWidgetId,
  direction: 'UP' | 'DOWN',
): DashboardWidgetPreference[] {
  const sorted = [...prefs].sort((a, b) => a.order - b.order);
  const idx = sorted.findIndex((p) => p.id === id);
  if (idx === -1) return sorted;

  const swapIdx = direction === 'UP' ? idx - 1 : idx + 1;
  if (swapIdx < 0 || swapIdx >= sorted.length) return sorted;

  const next = [...sorted];
  const current = next[idx];
  next[idx] = next[swapIdx];
  next[swapIdx] = current;
  return next.map((item, position) => ({ ...item, order: position }));
}

export function reorderWidgetOrder(
  prefs: DashboardWidgetPreference[],
  sourceId: DashboardWidgetId,
  targetId: DashboardWidgetId,
): DashboardWidgetPreference[] {
  if (sourceId === targetId) return prefs;
  const sorted = [...prefs].sort((a, b) => a.order - b.order);
  const fromIdx = sorted.findIndex((p) => p.id === sourceId);
  const toIdx = sorted.findIndex((p) => p.id === targetId);
  if (fromIdx === -1 || toIdx === -1) return sorted;

  const next = [...sorted];
  const [moved] = next.splice(fromIdx, 1);
  next.splice(toIdx, 0, moved);
  return next.map((item, position) => ({ ...item, order: position }));
}

export type DashboardTabId = 'LIVE' | 'ANALYTICS' | 'OPERATIONS' | 'ALL';

export const DASHBOARD_TAB_WIDGETS: Record<
  Exclude<DashboardTabId, 'ALL'>,
  DashboardWidgetId[]
> = {
  LIVE: [
    'quick-actions',
    'daily-revenue',
    'active-orders',
    'stock-alerts',
    'recent-orders',
  ],
  ANALYTICS: [
    'kpi-overview',
    'realtime-finance',
    'sales-chart',
    'financial-summary',
    'top-items',
  ],
  OPERATIONS: [
    'active-orders',
    'stock-alerts',
    'staff-activity',
    'service-reviews',
    'recent-orders',
  ],
};

export type DashboardPresetId = 'OWNER' | 'FLOOR_MANAGER' | 'FINANCE';

export interface DashboardWidgetPreset {
  id: DashboardPresetId;
  label: string;
  description: string;
  orderedVisible: DashboardWidgetId[];
}

export const WIDGET_PRESETS: DashboardWidgetPreset[] = [
  {
    id: 'OWNER',
    label: 'Propriétaire',
    description: 'Vue complète équilibrée',
    orderedVisible: [
      'quick-actions',
      'daily-revenue',
      'active-orders',
      'stock-alerts',
      'sales-chart',
      'financial-summary',
      'top-items',
      'service-reviews',
      'recent-orders',
    ],
  },
  {
    id: 'FLOOR_MANAGER',
    label: 'Chef de salle',
    description: 'Service, stocks & équipe',
    orderedVisible: [
      'quick-actions',
      'active-orders',
      'stock-alerts',
      'recent-orders',
      'service-reviews',
      'staff-activity',
    ],
  },
  {
    id: 'FINANCE',
    label: 'Finance & Marges',
    description: 'Trésorerie, CA & top ventes',
    orderedVisible: [
      'kpi-overview',
      'realtime-finance',
      'sales-chart',
      'financial-summary',
      'top-items',
      'daily-revenue',
    ],
  },
];

export function getPresetWidgetPreferences(
  presetId: DashboardPresetId,
): DashboardWidgetPreference[] {
  const preset = WIDGET_PRESETS.find((p) => p.id === presetId);
  if (!preset) return getDefaultWidgetPreferences();
  const visibleSet = new Set<DashboardWidgetId>(preset.orderedVisible);
  const remaining = DASHBOARD_WIDGET_REGISTRY.map((w) => w.id).filter(
    (id) => !visibleSet.has(id),
  );
  const orderedIds = [...preset.orderedVisible, ...remaining];
  return orderedIds.map((id, idx) => ({
    id,
    visible: visibleSet.has(id),
    order: idx,
  }));
}

export function getWidgetStorageKey(
  restaurantId?: string | null,
  userId?: string | null,
): string {
  return `restomax_dashboard_widgets_${restaurantId || 'default'}_${userId || 'anon'}`;
}

export function loadWidgetPreferences(
  storageKey: string,
): DashboardWidgetPreference[] {
  try {
    if (typeof window === 'undefined' || !window.localStorage) {
      return getDefaultWidgetPreferences();
    }
    const raw = window.localStorage.getItem(storageKey);
    if (!raw) return getDefaultWidgetPreferences();
    return normalizeWidgetPreferences(JSON.parse(raw));
  } catch {
    return getDefaultWidgetPreferences();
  }
}

export function saveWidgetPreferences(
  storageKey: string,
  prefs: DashboardWidgetPreference[],
): void {
  try {
    if (typeof window !== 'undefined' && window.localStorage) {
      window.localStorage.setItem(storageKey, JSON.stringify(prefs));
    }
  } catch {
    // ignore storage errors
  }
}
