import React, { useEffect, useMemo, useRef, useState } from 'react';
import { Link, NavLink, useLocation, useNavigate } from 'react-router-dom';
import {
  Bell,
  Building2,
  KeyRound,
  LayoutGrid,
  LogOut,
  Menu,
  Moon,
  PanelLeftClose,
  PanelLeftOpen,
  Search,
  ShieldAlert,
  ShieldCheck,
  Sun,
  X,
} from 'lucide-react';
import { useTranslation } from 'react-i18next';
import { LanguageSwitcher } from './LanguageSwitcher';
import { ProfileSecurityModal } from './ProfileSecurityModal';
import { PinSwitchModal } from './PinSwitchModal';
import { PWAInstallButton } from './PWAInstallButton';
import { MultiVenueModal } from './MultiVenueModal';
import { RestaurantLogoAvatar } from './RestaurantLogoAvatar';
import { CommandPalette, type CommandPaletteItem } from './CommandPalette';
import { WorkspaceSpacesModal } from './ui/WorkspaceSpacesModal';
import { useAuth } from '../app/providers/AuthProvider';
import { getRoleLabel } from '../utils/format';

export interface NavItem {
  to: string;
  label: string;
  icon: React.ComponentType<{ className?: string }>;
  end?: boolean;
  matchPaths?: string[];
  badge?: number;
}

export interface NavSection {
  id: string;
  title: string;
  items: NavItem[];
}

export interface ShellAlert {
  id: string;
  text: string;
  subtitle?: string;
  time: string;
  read?: boolean;
  persistent?: boolean;
}

export interface ThemeToggleConfig {
  theme: 'light' | 'dark';
  onToggle: () => void;
}

const SIDEBAR_COLLAPSED_KEY = 'restomax_sidebar_collapsed_v1';

export function AppShell({
  title,
  breadcrumb,
  navItems = [],
  navSections,
  topBanner,
  alerts = [],
  unreadCount,
  onMarkAllRead,
  onMarkRead,
  actions,
  themeToggle,
  sidebarTopSlot,
  extraCommandItems = [],
  children,
}: {
  title: string;
  breadcrumb: string;
  navItems?: NavItem[];
  navSections?: NavSection[];
  topBanner?: React.ReactNode;
  alerts?: ShellAlert[];
  unreadCount?: number;
  onMarkAllRead?: () => void;
  onMarkRead?: (id: string) => void;
  actions?: React.ReactNode;
  themeToggle?: ThemeToggleConfig;
  sidebarTopSlot?: React.ReactNode;
  extraCommandItems?: CommandPaletteItem[];
  children: React.ReactNode;
}) {
  const { t, i18n } = useTranslation();
  const isEn = i18n.language?.startsWith('en');
  const { user, logout, switchVenue, hasFeature } = useAuth();
  const canUseMultiSite = hasFeature('multi_site');
  const navigate = useNavigate();
  const location = useLocation();
  const [drawerOpen, setDrawerOpen] = useState(false);
  const [notifOpen, setNotifOpen] = useState(false);
  const notifContainerRef = useRef<HTMLDivElement | null>(null);
  const [profileOpen, setProfileOpen] = useState(false);
  const [pinSwitchOpen, setPinSwitchOpen] = useState(false);
  const [multiVenueOpen, setMultiVenueOpen] = useState(false);
  const [paletteOpen, setPaletteOpen] = useState(false);
  const [spacesOpen, setSpacesOpen] = useState(false);
  const isSuperAdmin = user?.role === 'SUPER_ADMIN';
  const [sidebarCollapsed, setSidebarCollapsed] = useState<boolean>(() => {
    try {
      return localStorage.getItem(SIDEBAR_COLLAPSED_KEY) === 'true';
    } catch {
      return false;
    }
  });

  const toggleSidebarCollapsed = () => {
    setSidebarCollapsed((prev) => {
      const next = !prev;
      try {
        localStorage.setItem(SIDEBAR_COLLAPSED_KEY, String(next));
      } catch {
        // ignore storage errors
      }
      return next;
    });
  };

  useEffect(() => {
    const handleGlobalKey = (event: KeyboardEvent) => {
      if ((event.metaKey || event.ctrlKey) && event.key.toLowerCase() === 'k') {
        event.preventDefault();
        setPaletteOpen((prev) => !prev);
      }
    };
    window.addEventListener('keydown', handleGlobalKey);
    return () => window.removeEventListener('keydown', handleGlobalKey);
  }, []);

  useEffect(() => {
    if (!notifOpen) return;
    const handlePointerDown = (event: MouseEvent) => {
      if (
        notifContainerRef.current &&
        !notifContainerRef.current.contains(event.target as Node)
      ) {
        setNotifOpen(false);
      }
    };
    const handleKeyDown = (event: KeyboardEvent) => {
      if (event.key === 'Escape') {
        setNotifOpen(false);
      }
    };
    document.addEventListener('mousedown', handlePointerDown);
    document.addEventListener('keydown', handleKeyDown);
    return () => {
      document.removeEventListener('mousedown', handlePointerDown);
      document.removeEventListener('keydown', handleKeyDown);
    };
  }, [notifOpen]);

  const badgeCount =
    typeof unreadCount === 'number'
      ? unreadCount
      : alerts.filter((a) => !a.read).length;

  const handleLogout = async () => {
    await logout();
    navigate('/connexion');
  };

  const commandItems = useMemo<CommandPaletteItem[]>(() => {
    const navGroupLabel = 'Navigation';
    const actionsGroupLabel = isEn ? 'Quick actions' : 'Actions rapides';
    const out: CommandPaletteItem[] = [];

    if (navSections && navSections.length > 0) {
      for (const section of navSections) {
        for (const item of section.items) {
          out.push({
            id: `nav:${item.to}`,
            label: item.label,
            group: section.title,
            icon: item.icon,
            badge: item.badge,
            onSelect: () => navigate(item.to),
          });
        }
      }
    } else {
      for (const item of navItems) {
        out.push({
          id: `nav:${item.to}`,
          label: item.label,
          group: navGroupLabel,
          icon: item.icon,
          badge: item.badge,
          onSelect: () => navigate(item.to),
        });
      }
    }

    for (const extra of extraCommandItems) {
      out.push(extra);
    }

    if (themeToggle) {
      out.push({
        id: 'action:theme',
        label:
          themeToggle.theme === 'dark'
            ? t('header.enableLightMode')
            : t('header.enableDarkMode'),
        group: actionsGroupLabel,
        keywords: 'theme dark light mode sombre clair',
        icon: themeToggle.theme === 'dark' ? Sun : Moon,
        onSelect: themeToggle.onToggle,
      });
    }

    if (user?.restaurantId) {
      out.push({
        id: 'action:pin-switch',
        label: t('uiMenus.shell.pinSwitch'),
        group: actionsGroupLabel,
        keywords: 'pin switch changer utilisateur operateur',
        icon: KeyRound,
        onSelect: () => setPinSwitchOpen(true),
      });
    }

    if (
      canUseMultiSite &&
      (user?.role === 'OWNER' || (user?.venues && user.venues.length > 1))
    ) {
      out.push({
        id: 'action:multi-venue',
        label: t('uiMenus.shell.multiVenue'),
        group: actionsGroupLabel,
        keywords: 'site filiale etablissement multi venue',
        icon: Building2,
        onSelect: () => setMultiVenueOpen(true),
      });
    }

    out.push({
      id: 'action:all-spaces',
      label: isEn ? 'All workspace spaces (15)' : 'Tous les espaces métier',
      group: actionsGroupLabel,
      keywords: 'espaces modules direction reception planning maintenance crm finance stocks',
      icon: LayoutGrid,
      onSelect: () => setSpacesOpen(true),
    });

    if (isSuperAdmin && !location.pathname.startsWith('/superadmin')) {
      out.push({
        id: 'action:superadmin',
        label: isEn ? 'SaaS Platform Console' : 'Administration SaaS',
        group: actionsGroupLabel,
        keywords: 'superadmin saas plateforme abonnes billing',
        icon: ShieldAlert,
        onSelect: () => navigate('/superadmin'),
      });
    }

    out.push({
      id: 'action:logout',
      label: t('header.logout'),
      group: actionsGroupLabel,
      keywords: 'logout deconnexion quitter',
      icon: LogOut,
      onSelect: () => {
        void handleLogout();
      },
    });

    return out;
  }, [
    canUseMultiSite,
    extraCommandItems,
    isEn,
    navItems,
    navSections,
    navigate,
    t,
    themeToggle,
    user?.restaurantId,
    user?.role,
    user?.venues,
  ]);

  const allRenderedNavItems =
    navSections && navSections.length > 0
      ? navSections.flatMap((section) => section.items)
      : navItems;
  const activeNavTo = (() => {
    const currentPath = location.pathname;
    const currentParams = new URLSearchParams(location.search);
    let bestTo: string | null = null;
    let bestScore = -1;

    const considerTarget = (itemTo: string, target: string, exact: boolean) => {
      const [targetPath, targetQuery] = target.split('?');
      const pathExact = currentPath === targetPath;
      const pathPrefix =
        !exact && targetPath !== '/' && currentPath.startsWith(`${targetPath}/`);
      if (!pathExact && !pathPrefix) return;

      if (targetQuery) {
        if (!pathExact) return;
        const targetParams = new URLSearchParams(targetQuery);
        for (const [key, value] of targetParams.entries()) {
          if (currentParams.get(key) !== value) return;
        }
        const score = targetPath.length * 100 + targetQuery.length + 50;
        if (score > bestScore) {
          bestScore = score;
          bestTo = itemTo;
        }
        return;
      }

      const score = targetPath.length * 100 + (pathExact ? 10 : 0);
      if (score > bestScore) {
        bestScore = score;
        bestTo = itemTo;
      }
    };

    for (const navItem of allRenderedNavItems) {
      considerTarget(navItem.to, navItem.to, Boolean(navItem.end));
      if (navItem.matchPaths) {
        for (const prefix of navItem.matchPaths) {
          considerTarget(navItem.to, prefix, false);
        }
      }
    }
    return bestTo;
  })();

  const renderNavItem = (item: NavItem, collapsed: boolean) => {
    const Icon = item.icon;
    const active = activeNavTo === item.to;
    return (
      <NavLink
        key={item.to}
        to={item.to}
        end={item.end}
        title={collapsed ? item.label : undefined}
        aria-label={item.label}
        onClick={() => setDrawerOpen(false)}
        className={`relative flex items-center ${
          collapsed ? 'justify-center px-2 py-2' : 'gap-2.5 px-2.5 py-2'
        } rounded-lg text-[13px] transition-colors duration-150 whitespace-nowrap ${
          active
            ? 'bg-[var(--rm-sidebar-active)] text-[var(--rm-accent)] font-semibold shadow-[0_1px_2px_rgba(0,0,0,0.04)] ring-1 ring-[var(--rm-sidebar-border)]'
            : 'text-[var(--rm-sidebar-muted)] hover:bg-[var(--rm-sidebar-hover)] hover:text-[var(--rm-sidebar-ink)] font-medium'
        }`}
      >
        {() => {
          const hasBadge = typeof item.badge === 'number' && item.badge > 0;
          return (
            <>
              <Icon
                className={`w-4 h-4 shrink-0 ${
                  active
                    ? 'text-[var(--rm-accent)]'
                    : 'text-[var(--rm-sidebar-muted)]'
                }`}
              />
              {!collapsed && (
                <>
                  <span className="truncate flex-1">{item.label}</span>
                  {hasBadge && (
                    <span className="font-mono text-[11px] font-medium tabular-nums text-[var(--rm-accent)]">
                      {item.badge}
                    </span>
                  )}
                </>
              )}
              {collapsed && hasBadge && (
                <span className="absolute top-1 right-1 min-w-[16px] h-[16px] px-1 rounded-full bg-[var(--rm-accent)] text-[var(--rm-accent-ink)] text-[10px] font-semibold flex items-center justify-center tabular-nums">
                  {item.badge! > 9 ? '9+' : item.badge}
                </span>
              )}
            </>
          );
        }}
      </NavLink>
    );
  };

  const renderSidebarContent = (collapsed: boolean) => (
    <div className="flex flex-col h-full bg-[var(--rm-sidebar)] text-[var(--rm-sidebar-ink)] transition-colors duration-200">
      <div
        className={`h-15 ${
          collapsed ? 'px-3 justify-center' : 'px-4 justify-between'
        } flex items-center border-b border-[var(--rm-sidebar-border)] shrink-0`}
      >
        <Link to="/" className="flex items-center gap-2 min-w-0">
          {collapsed ? (
            <span className="w-8 h-8 rounded-lg bg-[var(--rm-accent)] text-[var(--rm-accent-ink)] font-display font-bold text-sm flex items-center justify-center">
              R
            </span>
          ) : (
            <span className="font-display text-lg font-bold tracking-tight text-[var(--rm-sidebar-ink)] whitespace-nowrap shrink-0 select-none">
              Resto<span className="text-orange-500">’</span>MAX
            </span>
          )}
        </Link>
        {!collapsed && (
          <button
            type="button"
            onClick={() => setDrawerOpen(false)}
            className="lg:hidden p-1.5 rounded-lg text-[var(--rm-sidebar-muted)] hover:text-[var(--rm-sidebar-ink)] hover:bg-[var(--rm-sidebar-hover)] cursor-pointer"
            aria-label={t('header.closeMenu')}
          >
            <X className="w-4 h-4" />
          </button>
        )}
      </div>

      {user?.restaurantName && (
        <div
          className={`${
            collapsed ? 'px-2 py-3 flex justify-center' : 'px-4 py-3 space-y-2'
          } border-b border-[var(--rm-sidebar-border)] shrink-0`}
        >
          {!collapsed && (
            <div className="flex items-center justify-between gap-2">
              <p className="text-[11px] font-medium text-[var(--rm-sidebar-muted)]">
                {t('header.activeVenue')}
              </p>
              {canUseMultiSite &&
                (user.role === 'OWNER' || (user.venues && user.venues.length > 1)) && (
                  <button
                    type="button"
                    onClick={() => {
                      setDrawerOpen(false);
                      setMultiVenueOpen(true);
                    }}
                    data-testid="open-multi-venue-btn"
                    className="inline-flex items-center gap-1 text-[11px] font-medium text-[var(--rm-accent)] hover:underline cursor-pointer"
                  >
                    <Building2 className="w-3 h-3" />
                    <span>{t('uiMenus.shell.multiVenue')}</span>
                  </button>
                )}
            </div>
          )}
          <div className="flex items-center gap-2.5">
            <RestaurantLogoAvatar
              logoUrl={user.restaurantLogoUrl}
              name={user.restaurantName}
              sizeClass="w-8 h-8"
              roundedClass="rounded-lg"
              textClass="text-xs"
              fallbackClassName="bg-[var(--rm-surface)] text-[var(--rm-accent)] border border-[var(--rm-sidebar-border)]"
              testId="shell-restaurant-logo"
            />
            {!collapsed &&
              (canUseMultiSite && user.venues && user.venues.length > 1 ? (
                <select
                  aria-label={t('header.activeVenue')}
                  data-testid="venue-switcher-select"
                  value={user.restaurantId || ''}
                  onChange={async (e) => {
                    const nextId = e.target.value;
                    if (nextId && nextId !== user.restaurantId) {
                      await switchVenue(nextId);
                      navigate(
                        location.pathname.startsWith('/app/hotel')
                          ? '/app/hotel'
                          : location.pathname,
                        { replace: true },
                      );
                    }
                  }}
                  className="flex-1 min-w-0 rounded-lg bg-[var(--rm-surface)] border border-[var(--rm-sidebar-border)] px-2.5 py-1.5 text-xs font-medium text-[var(--rm-sidebar-ink)] outline-none focus:border-[var(--rm-accent)]"
                >
                  {user.venues.map((v) => (
                    <option key={v.restaurantId} value={v.restaurantId}>
                      {v.name} ({v.city})
                    </option>
                  ))}
                </select>
              ) : (
                <p className="text-[13px] font-semibold text-[var(--rm-sidebar-ink)] truncate min-w-0">
                  {user.restaurantName}
                </p>
              ))}
          </div>
        </div>
      )}

      <nav className={`flex-1 overflow-y-auto ${collapsed ? 'px-2' : 'px-3'} py-4`}>
        {!collapsed && sidebarTopSlot && <div className="mb-4">{sidebarTopSlot}</div>}
        {navSections && navSections.length > 0 ? (
          <div className="space-y-5" data-testid="grouped-sidebar-nav">
            {navSections.map((section) => (
              <div
                key={section.id}
                data-testid={`nav-section-${section.id}`}
                className="space-y-1"
              >
                {!collapsed && (
                  <p className="px-2.5 pb-0.5 text-[11px] font-medium text-[var(--rm-sidebar-muted)]">
                    {section.title}
                  </p>
                )}
                <div className="space-y-0.5">
                  {section.items.map((item) => renderNavItem(item, collapsed))}
                </div>
              </div>
            ))}
          </div>
        ) : (
          <div className="space-y-0.5">
            {navItems.map((item) => renderNavItem(item, collapsed))}
          </div>
        )}
      </nav>

      <div
        className={`${
          collapsed ? 'p-2.5' : 'p-3.5'
        } border-t border-[var(--rm-sidebar-border)] space-y-2 shrink-0`}
      >
        {isSuperAdmin && !location.pathname.startsWith('/superadmin') && (
          <Link
            to="/superadmin"
            onClick={() => setDrawerOpen(false)}
            data-testid="shell-superadmin-link"
            title={collapsed ? 'Administration SaaS' : undefined}
            className={`w-full flex items-center ${
              collapsed ? 'justify-center p-2' : 'gap-2 px-2.5 py-1.5'
            } rounded-lg border border-[var(--rm-accent-border)] bg-[var(--rm-accent-soft)] text-[var(--rm-accent)] text-xs font-semibold hover:brightness-95 transition-all whitespace-nowrap`}
          >
            <ShieldAlert className="w-3.5 h-3.5 shrink-0" />
            {!collapsed && <span>Administration SaaS</span>}
          </Link>
        )}
        <button
          type="button"
          onClick={() => {
            setDrawerOpen(false);
            setProfileOpen(true);
          }}
          data-testid="open-profile-security-btn"
          className={`w-full flex items-center ${
            collapsed ? 'justify-center' : 'gap-2.5 px-2 py-1.5'
          } rounded-lg hover:bg-[var(--rm-sidebar-hover)] transition-colors text-left cursor-pointer`}
          title={t('uiMenus.shell.profileSecurityTitle')}
        >
          <div className="w-8 h-8 rounded-lg bg-[var(--rm-accent-soft)] border border-[var(--rm-accent-border)] flex items-center justify-center text-[11px] font-semibold text-[var(--rm-accent)] shrink-0">
            {user?.fullName?.slice(0, 2).toUpperCase() || 'RM'}
          </div>
          {!collapsed && (
            <div className="min-w-0 flex-1">
              <p className="text-[13px] font-medium text-[var(--rm-sidebar-ink)] truncate">
                {user?.fullName}
              </p>
              <p className="text-[11px] text-[var(--rm-sidebar-muted)] truncate flex items-center gap-1">
                <span>{user ? getRoleLabel(user.role) : ''}</span>
                <ShieldCheck className="w-3 h-3 text-[var(--rm-accent)] shrink-0" />
              </p>
            </div>
          )}
        </button>

        {!collapsed ? (
          <div className="flex items-center gap-1.5">
            {user?.restaurantId && (
              <button
                type="button"
                onClick={() => {
                  setDrawerOpen(false);
                  setPinSwitchOpen(true);
                }}
                data-testid="open-pin-switch-btn"
                className="flex-1 flex items-center justify-center gap-1.5 px-2.5 py-1.5 rounded-lg text-xs font-medium text-[var(--rm-accent)] bg-[var(--rm-accent-soft)] hover:brightness-95 transition-all cursor-pointer whitespace-nowrap"
              >
                <KeyRound className="w-3.5 h-3.5 shrink-0" />
                <span>{t('uiMenus.shell.pinSwitch')}</span>
              </button>
            )}
            <button
              type="button"
              onClick={handleLogout}
              className="flex-1 flex items-center justify-center gap-1.5 px-2.5 py-1.5 rounded-lg text-xs font-medium text-[var(--rm-sidebar-muted)] hover:text-[var(--rm-sidebar-ink)] hover:bg-[var(--rm-sidebar-hover)] border border-[var(--rm-sidebar-border)] transition-colors cursor-pointer whitespace-nowrap"
            >
              <LogOut className="w-3.5 h-3.5 shrink-0" />
              <span>{t('header.logout')}</span>
            </button>
          </div>
        ) : (
          <button
            type="button"
            onClick={handleLogout}
            title={t('header.logout')}
            aria-label={t('header.logout')}
            className="w-full flex items-center justify-center p-2 rounded-lg text-[var(--rm-sidebar-muted)] hover:text-[var(--rm-sidebar-ink)] hover:bg-[var(--rm-sidebar-hover)] transition-colors cursor-pointer"
          >
            <LogOut className="w-4 h-4" />
          </button>
        )}
      </div>
    </div>
  );

  return (
    <div className="min-h-screen bg-[var(--rm-canvas)] text-[var(--rm-ink)] flex transition-colors duration-200">
      {/* Desktop Sidebar */}
      <aside
        className={`hidden lg:block ${
          sidebarCollapsed ? 'w-[68px]' : 'w-60'
        } shrink-0 border-r border-[var(--rm-sidebar-border)] transition-all duration-200 no-print`}
      >
        <div className="sticky top-0 h-screen">{renderSidebarContent(sidebarCollapsed)}</div>
      </aside>

      {/* Mobile / Tablet Drawer */}
      {drawerOpen && (
        <div className="fixed inset-0 z-50 lg:hidden flex no-print">
          <div
            className="fixed inset-0 bg-[#0F1413]/50 backdrop-blur-[2px]"
            onClick={() => setDrawerOpen(false)}
          />
          <aside className="relative w-64 max-w-[85vw] h-full z-10 border-r border-[var(--rm-sidebar-border)] shadow-xl">
            {renderSidebarContent(false)}
          </aside>
        </div>
      )}

      {/* Main Content */}
      <div className="flex-1 min-w-0 flex flex-col">
        <header className="sticky top-0 z-30 h-15 bg-[var(--rm-surface)]/95 backdrop-blur-xs border-b border-[var(--rm-border)] px-4 sm:px-6 flex items-center justify-between gap-4 transition-colors duration-200 no-print">
          <div className="flex items-center gap-3 min-w-0">
            <button
              type="button"
              onClick={() => setDrawerOpen(true)}
              className="lg:hidden p-2 -ml-2 rounded-lg text-[var(--rm-ink)] hover:bg-[var(--rm-surface-hover)] cursor-pointer"
              aria-label={t('header.openNav')}
            >
              <Menu className="w-5 h-5" />
            </button>
            <button
              type="button"
              onClick={toggleSidebarCollapsed}
              data-testid="sidebar-collapse-toggle"
              className="hidden lg:inline-flex p-1.5 -ml-1.5 rounded-lg text-[var(--rm-ink-muted)] hover:text-[var(--rm-ink)] hover:bg-[var(--rm-surface-hover)] cursor-pointer transition-colors"
              aria-label={
                sidebarCollapsed
                  ? isEn
                    ? 'Expand sidebar'
                    : 'Déplier la barre latérale'
                  : isEn
                    ? 'Collapse sidebar'
                    : 'Réduire la barre latérale'
              }
              title={
                sidebarCollapsed
                  ? isEn
                    ? 'Expand sidebar'
                    : 'Déplier le menu'
                  : isEn
                    ? 'Collapse sidebar'
                    : 'Réduire le menu'
              }
            >
              {sidebarCollapsed ? (
                <PanelLeftOpen className="w-4 h-4" />
              ) : (
                <PanelLeftClose className="w-4 h-4" />
              )}
            </button>
            <div className="min-w-0 flex items-baseline gap-2">
              <h1 className="text-[15px] sm:text-base font-semibold tracking-tight text-[var(--rm-ink)] truncate">
                {title}
              </h1>
              <span className="hidden xl:inline text-xs text-[var(--rm-ink-muted)] truncate">
                {breadcrumb}
              </span>
            </div>
          </div>

          <div className="flex items-center gap-2 shrink-0">
            {actions}
            <button
              type="button"
              onClick={() => setSpacesOpen(true)}
              data-testid="open-workspace-spaces-btn"
              className="inline-flex items-center gap-1.5 h-8 px-2.5 rounded-lg border border-[var(--rm-border)] bg-[var(--rm-canvas)] text-xs font-medium text-[var(--rm-ink-muted)] hover:text-[var(--rm-ink)] hover:border-[var(--rm-border-input)] transition-colors cursor-pointer whitespace-nowrap shrink-0"
              aria-label={isEn ? 'All workspace spaces' : 'Tous les espaces'}
              title={isEn ? 'All workspace spaces' : 'Tous les espaces'}
            >
              <LayoutGrid className="w-3.5 h-3.5 shrink-0" />
              <span className="hidden lg:inline">
                {isEn ? 'Spaces' : 'Espaces'}
              </span>
            </button>
            <button
              type="button"
              onClick={() => setPaletteOpen(true)}
              data-testid="open-command-palette-btn"
              className="inline-flex items-center gap-2 h-8 px-2.5 rounded-lg border border-[var(--rm-border)] bg-[var(--rm-canvas)] text-xs font-medium text-[var(--rm-ink-muted)] hover:text-[var(--rm-ink)] hover:border-[var(--rm-border-input)] transition-colors cursor-pointer whitespace-nowrap shrink-0"
              aria-label={isEn ? 'Quick search (Ctrl+K)' : 'Recherche globale (Ctrl+K)'}
            >
              <Search className="w-3.5 h-3.5 shrink-0" />
              <span className="hidden md:inline">
                {isEn ? 'Search…' : 'Rechercher…'}
              </span>
              <kbd className="hidden md:inline font-mono text-[10px] px-1 py-0.5 rounded bg-[var(--rm-surface)] border border-[var(--rm-border)] text-[var(--rm-ink-muted)]">
                ⌘K
              </kbd>
            </button>
            <PWAInstallButton compact />
            <LanguageSwitcher variant="app" />
            {themeToggle && (
              <button
                type="button"
                onClick={themeToggle.onToggle}
                aria-label={
                  themeToggle.theme === 'dark'
                    ? t('header.enableLightMode')
                    : t('header.enableDarkMode')
                }
                aria-pressed={themeToggle.theme === 'dark'}
                data-testid="restaurant-theme-toggle"
                className="inline-flex items-center gap-1.5 h-8 px-2.5 rounded-lg border border-[var(--rm-border)] bg-[var(--rm-canvas)] text-xs font-medium text-[var(--rm-ink)] hover:bg-[var(--rm-surface-hover)] transition-colors cursor-pointer whitespace-nowrap"
              >
                {themeToggle.theme === 'dark' ? (
                  <>
                    <Sun className="w-3.5 h-3.5 text-[var(--rm-accent)] shrink-0" />
                    <span className="hidden sm:inline">
                      {t('header.lightMode')}
                    </span>
                  </>
                ) : (
                  <>
                    <Moon className="w-3.5 h-3.5 text-[var(--rm-ink-muted)] shrink-0" />
                    <span className="hidden sm:inline">
                      {t('header.darkMode')}
                    </span>
                  </>
                )}
              </button>
            )}
            <div ref={notifContainerRef} className="relative">
              <button
                type="button"
                onClick={() => setNotifOpen((o) => !o)}
                className="relative h-8 w-8 inline-flex items-center justify-center rounded-lg border border-[var(--rm-border)] bg-[var(--rm-canvas)] text-[var(--rm-ink)] hover:bg-[var(--rm-surface-hover)] cursor-pointer transition-colors"
                aria-label={t('header.notifications')}
              >
                <Bell className="w-3.5 h-3.5" />
                {badgeCount > 0 && (
                  <span className="absolute -top-1 -right-1 min-w-[16px] h-[16px] px-1 rounded-full bg-[var(--rm-accent)] text-[var(--rm-accent-ink)] text-[10px] font-semibold flex items-center justify-center tabular-nums">
                    {badgeCount}
                  </span>
                )}
              </button>
              {notifOpen && (
                <div className="absolute right-0 mt-2 w-80 sm:w-96 bg-[var(--rm-surface)] border border-[var(--rm-border)] rounded-xl shadow-lg p-3 z-40">
                  <div className="flex items-center justify-between pb-2.5 border-b border-[var(--rm-border-subtle)]">
                    <span className="text-xs font-semibold text-[var(--rm-ink)]">
                      {t('header.alertsTitle')}
                    </span>
                    <div className="flex items-center gap-3">
                      {onMarkAllRead && badgeCount > 0 && (
                        <button
                          type="button"
                          onClick={onMarkAllRead}
                          className="text-xs font-medium text-[var(--rm-accent)] hover:underline cursor-pointer"
                        >
                          {t('header.markAllRead')}
                        </button>
                      )}
                      <button
                        type="button"
                        onClick={() => setNotifOpen(false)}
                        className="text-xs text-[var(--rm-ink-muted)] hover:text-[var(--rm-ink)] cursor-pointer"
                      >
                        {t('common.close')}
                      </button>
                    </div>
                  </div>
                  <div className="mt-2 space-y-1.5 max-h-72 overflow-y-auto">
                    {alerts.length === 0 ? (
                      <p className="text-xs text-[var(--rm-ink-muted)] py-4 text-center">
                        {t('header.noAlerts')}
                      </p>
                    ) : (
                      alerts.map((a) => (
                        <div
                          key={a.id}
                          onClick={() => {
                            if (a.persistent && !a.read && onMarkRead) {
                              onMarkRead(a.id);
                            }
                          }}
                          className={`text-xs p-2.5 rounded-lg border transition-colors ${
                            a.read
                              ? 'bg-transparent border-transparent text-[var(--rm-ink-muted)]'
                              : 'bg-[var(--rm-accent-soft)] border-[var(--rm-accent-border)] text-[var(--rm-ink)]'
                          } ${a.persistent && !a.read ? 'cursor-pointer' : ''}`}
                        >
                          <div className="flex items-start justify-between gap-2">
                            <p className="font-medium">{a.text}</p>
                            {!a.read && (
                              <span className="text-[10px] font-medium text-[var(--rm-accent)] shrink-0">
                                Nouveau
                              </span>
                            )}
                          </div>
                          {a.subtitle && (
                            <p className="text-[11px] text-[var(--rm-ink-muted)] mt-0.5">
                              {a.subtitle}
                            </p>
                          )}
                          <p className="text-[11px] text-[var(--rm-ink-muted)] mt-1 tabular-nums">
                            {a.time}
                          </p>
                        </div>
                      ))
                    )}
                  </div>
                </div>
              )}
            </div>
          </div>
        </header>

        <main
          key={user?.restaurantId || 'platform'}
          className="flex-1 p-4 sm:p-6 lg:p-8 max-w-[1440px] w-full mx-auto"
        >
          {topBanner && <div className="mb-6 no-print">{topBanner}</div>}
          {children}
        </main>
      </div>

      <CommandPalette
        open={paletteOpen}
        onClose={() => setPaletteOpen(false)}
        items={commandItems}
        enableRemoteSearch={Boolean(user?.restaurantId && !location.pathname.startsWith('/superadmin'))}
        onNavigate={(to) => navigate(to)}
      />
      <WorkspaceSpacesModal
        open={spacesOpen}
        onClose={() => setSpacesOpen(false)}
      />
      <ProfileSecurityModal
        open={profileOpen}
        onClose={() => setProfileOpen(false)}
      />
      <PinSwitchModal
        open={pinSwitchOpen}
        onClose={() => setPinSwitchOpen(false)}
      />
      <MultiVenueModal
        open={multiVenueOpen}
        onClose={() => setMultiVenueOpen(false)}
      />
    </div>
  );
}
