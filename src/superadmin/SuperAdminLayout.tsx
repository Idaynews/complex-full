import React, { useCallback, useEffect, useState } from 'react';
import {
  Activity,
  AlertTriangle,
  Megaphone,
  CreditCard,
  FileText,
  Gauge,
  LayoutDashboard,
  LifeBuoy,
  Receipt,
  Settings,
  Stethoscope,
  Store,
  Users,
} from 'lucide-react';
import { useTranslation } from 'react-i18next';
import { useRestaurantTheme } from '../app/hooks/useRestaurantTheme';
import { AppShell, type NavItem, type NavSection } from '../components/AppShell';
import { apiFetch } from '../services/api';
import { useWebSocketRoom } from '../hooks/useWebSocket';
import { formatTimeFr } from '../utils/format';

interface SuperAdminNavBadges {
  openTickets: number;
  expiringTrials: number;
  pendingPayments: boolean;
}

const SUPERADMIN_SECTIONS_DEF: Array<{
  id: string;
  titleFr: string;
  titleEn: string;
  items: Array<{
    to: string;
    labelKey: string;
    icon: NavItem['icon'];
    end?: boolean;
    badgeKey?: keyof SuperAdminNavBadges;
  }>;
}> = [
  {
    id: 'sa-pilotage',
    titleFr: 'Pilotage',
    titleEn: 'Overview',
    items: [
      { to: '/superadmin', labelKey: 'nav.saOverview', icon: LayoutDashboard, end: true },
      { to: '/superadmin/subscriptions', labelKey: 'nav.saSubscriptions', icon: CreditCard },
      { to: '/superadmin/billing', labelKey: 'nav.saBilling', icon: Receipt, badgeKey: 'pendingPayments' },
    ],
  },
  {
    id: 'sa-clients',
    titleFr: 'Clients & Support',
    titleEn: 'Clients & Support',
    items: [
      { to: '/superadmin/restaurants', labelKey: 'nav.saRestaurants', icon: Store, badgeKey: 'expiringTrials' },
      { to: '/superadmin/users', labelKey: 'nav.saUsers', icon: Users },
      { to: '/superadmin/support', labelKey: 'nav.saSupport', icon: LifeBuoy, badgeKey: 'openTickets' },
    ],
  },
  {
    id: 'sa-platform',
    titleFr: 'Plateforme',
    titleEn: 'Platform',
    items: [
      { to: '/superadmin/audit', labelKey: 'nav.saAudit', icon: FileText },
      { to: '/superadmin/observability', labelKey: 'nav.saObservability', icon: Gauge },
      { to: '/superadmin/diagnostic', labelKey: 'nav.saDiagnostic', icon: Stethoscope },
      { to: '/superadmin/settings', labelKey: 'nav.saSettings', icon: Settings },
    ],
  },
];

export function SuperAdminLayout({
  title,
  actions,
  onRealtimeEvent,
  children,
}: {
  title: string;
  actions?: React.ReactNode;
  onRealtimeEvent?: (eventType: string) => void;
  children: React.ReactNode;
}) {
  const { t, i18n } = useTranslation();
  const isEn = i18n.language?.startsWith('en');
  const { theme, toggleTheme } = useRestaurantTheme();
  const [alerts, setAlerts] = useState<
    Array<{ id: string; text: string; time: string }>
  >([]);
  const [badges, setBadges] = useState<SuperAdminNavBadges>({
    openTickets: 0,
    expiringTrials: 0,
    pendingPayments: false,
  });
  const [platformNotice, setPlatformNotice] = useState<{
    maintenance: boolean;
    announcement: string;
  }>({ maintenance: false, announcement: '' });

  const loadBadges = useCallback(() => {
    apiFetch<{
      kpis?: {
        openTicketsCount?: number;
        trialExpiringSoonCount?: number;
        pendingPaymentsXof?: number;
      };
    }>('/api/superadmin/dashboard')
      .then((res) => {
        setBadges({
          openTickets: Number(res.kpis?.openTicketsCount || 0),
          expiringTrials: Number(res.kpis?.trialExpiringSoonCount || 0),
          pendingPayments: Number(res.kpis?.pendingPaymentsXof || 0) > 0,
        });
      })
      .catch(() => {
        // Non-blocking badge refresh
      });
  }, []);

  useEffect(() => {
    apiFetch<{ settings: Record<string, string> }>('/api/public/settings')
      .then((res) => {
        setPlatformNotice({
          maintenance: res.settings?.maintenance_mode === 'true',
          announcement: (res.settings?.platform_announcement || '').trim(),
        });
      })
      .catch((err) => {
        console.warn('[SuperAdminLayout] Failed to load public settings:', err);
      });
    loadBadges();
  }, [loadBadges]);

  const handleWs = useCallback(
    (msg: { type: string; timestamp?: string }) => {
      if (msg.type === 'connection:ready') return;
      setAlerts((prev) => [
        {
          id: `${Date.now()}`,
          text: t('alerts.platformEvent', { type: msg.type }),
          time: msg.timestamp ? formatTimeFr(msg.timestamp) : t('alerts.justNow'),
        },
        ...prev.slice(0, 10),
      ]);
      loadBadges();
      if (onRealtimeEvent) onRealtimeEvent(msg.type);
    },
    [loadBadges, onRealtimeEvent, t],
  );

  useWebSocketRoom('superadmin', handleWs);

  const navSections: NavSection[] = SUPERADMIN_SECTIONS_DEF.map((section) => ({
    id: section.id,
    title: isEn ? section.titleEn : section.titleFr,
    items: section.items.map((item) => {
      let badge: number | undefined;
      if (item.badgeKey === 'openTickets' && badges.openTickets > 0) {
        badge = badges.openTickets;
      } else if (item.badgeKey === 'expiringTrials' && badges.expiringTrials > 0) {
        badge = badges.expiringTrials;
      } else if (item.badgeKey === 'pendingPayments' && badges.pendingPayments) {
        badge = 1;
      }
      return {
        to: item.to,
        label: t(item.labelKey),
        icon: item.icon,
        end: item.end,
        badge,
      };
    }),
  }));

  return (
    <AppShell
      title={title}
      breadcrumb={t('superadmin.breadcrumb')}
      navSections={navSections}
      alerts={alerts}
      themeToggle={{ theme, onToggle: toggleTheme }}
      actions={
        actions || (
          <span className="hidden sm:inline-flex items-center gap-1.5 text-xs font-semibold text-[#2E8A73] dark:text-[#56C0A6] whitespace-nowrap shrink-0">
            <Activity className="w-3.5 h-3.5" />
            <span>{t('superadmin.platformOperational')}</span>
          </span>
        )
      }
    >
      <div className="space-y-4">
        {(platformNotice.maintenance || platformNotice.announcement) && (
          <div className="rounded-xl border border-[var(--rm-border)] bg-[var(--rm-surface)] px-4 py-2.5 flex flex-wrap items-center justify-between gap-2 text-xs">
            <div className="flex items-center gap-2 min-w-0">
              {platformNotice.maintenance ? (
                <AlertTriangle className="w-4 h-4 text-[#B8862B] shrink-0" />
              ) : (
                <Megaphone className="w-4 h-4 text-[#1F6F5C] dark:text-[#56C0A6] shrink-0" />
              )}
              <span className="font-semibold text-[var(--rm-ink)] truncate">
                {platformNotice.maintenance
                  ? t('uiMenus.superadmin.maintenanceActive')
                  : t('uiMenus.superadmin.platformAnnouncement')}
              </span>
              {platformNotice.announcement && (
                <>
                  <span className="text-[var(--rm-ink-muted)]">·</span>
                  <span className="text-[var(--rm-ink-muted)] truncate">
                    {platformNotice.announcement}
                  </span>
                </>
              )}
            </div>
          </div>
        )}
        {children}
      </div>
    </AppShell>
  );
}
