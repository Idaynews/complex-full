import React, { useMemo, useState } from 'react';
import { useTranslation } from 'react-i18next';
import { Link } from 'react-router-dom';
import {
  ArrowRight,
  BarChart3,
  BedDouble,
  BookOpen,
  Boxes,
  Building2,
  CalendarRange,
  ClipboardList,
  CreditCard,
  KeyRound,
  LayoutDashboard,
  LayoutGrid,
  Receipt,
  Search,
  Settings,
  Sparkles,
  Users,
  Utensils,
  Wrench,
  X,
} from 'lucide-react';
import { useAuth } from '../../app/providers/AuthProvider';
import {
  filterWorkspaceSpacesByAccess,
  type RestaurantNavIconKey,
  type WorkspaceSpaceDef,
} from '../../restaurant/restaurantMenuConfig';

function getSpaceIcon(icon: RestaurantNavIconKey, id: string) {
  if (id === 'maintenance') return Wrench;
  if (id === 'admin-saas') return Building2;
  switch (icon) {
    case 'complexDirection':
      return Building2;
    case 'hotel':
    case 'hotelRooms':
      return KeyRound;
    case 'hotelStays':
      return BedDouble;
    case 'hotelCalendar':
      return CalendarRange;
    case 'hotelHousekeeping':
      return Sparkles;
    case 'hotelGuests':
    case 'customers':
      return Users;
    case 'finance':
    case 'hotelFinance':
      return BarChart3;
    case 'accounting':
      return BookOpen;
    case 'pos':
      return Utensils;
    case 'orders':
      return ClipboardList;
    case 'stocks':
      return Boxes;
    case 'staff':
    case 'hotelStaff':
      return Users;
    case 'settings':
    case 'hotelSettings':
      return Settings;
    case 'subscription':
      return CreditCard;
    case 'hotelCashier':
      return Receipt;
    default:
      return LayoutDashboard;
  }
}

export function WorkspaceSpacesModal({
  open,
  onClose,
}: {
  open: boolean;
  onClose: () => void;
}) {
  const { t } = useTranslation();
  const { user, can, hasFeature } = useAuth();
  const [query, setQuery] = useState('');
  const isSuperAdmin = user?.role === 'SUPER_ADMIN';

  const spaces = useMemo(
    () => filterWorkspaceSpacesByAccess(can, hasFeature, isSuperAdmin),
    [can, hasFeature, isSuperAdmin],
  );

  const filtered = useMemo(() => {
    const q = query.trim().toLowerCase();
    if (!q) return spaces;
    return spaces.filter(
      (s) =>
        s.title.toLowerCase().includes(q) ||
        s.description.toLowerCase().includes(q) ||
        s.groupLabel.toLowerCase().includes(q),
    );
  }, [query, spaces]);

  const grouped = useMemo(() => {
    const map = new Map<string, WorkspaceSpaceDef[]>();
    for (const s of filtered) {
      const list = map.get(s.groupLabel) || [];
      list.push(s);
      map.set(s.groupLabel, list);
    }
    return Array.from(map.entries());
  }, [filtered]);

  if (!open) return null;

  return (
    <div
      role="dialog"
      aria-modal="true"
      aria-label={t('uiShared.workspaceSpaces.dialogAria')}
      data-testid="workspace-spaces-modal"
      className="fixed inset-0 z-[65] flex items-center justify-center p-4 no-print"
    >
      <div
        className="fixed inset-0 bg-[#0F1413]/55 backdrop-blur-[2px]"
        onClick={onClose}
      />
      <div className="relative z-10 w-full max-w-4xl max-h-[88vh] flex flex-col rounded-2xl border border-[var(--rm-border)] bg-[var(--rm-surface)] text-[var(--rm-ink)] shadow-2xl overflow-hidden">
        <div className="px-5 py-4 border-b border-[var(--rm-border)] flex flex-wrap items-center justify-between gap-3">
          <div className="flex items-center gap-2.5 min-w-0">
            <span className="w-9 h-9 rounded-xl bg-[var(--rm-accent-soft)] border border-[var(--rm-accent-border)] text-[var(--rm-accent)] flex items-center justify-center shrink-0">
              <LayoutGrid className="w-4 h-4" />
            </span>
            <div className="min-w-0">
              <h2 className="text-base font-semibold tracking-tight text-[var(--rm-ink)]">
                {t('uiShared.workspaceSpaces.title')}
              </h2>
              <p className="text-xs text-[var(--rm-ink-muted)] truncate">
                {t('uiShared.workspaceSpaces.subtitle')}
              </p>
            </div>
          </div>
          <button
            type="button"
            onClick={onClose}
            aria-label={t('uiShared.workspaceSpaces.closeAria')}
            className="p-2 rounded-lg text-[var(--rm-ink-muted)] hover:text-[var(--rm-ink)] hover:bg-[var(--rm-surface-hover)] cursor-pointer"
          >
            <X className="w-4 h-4" />
          </button>
        </div>

        <div className="px-5 py-3 border-b border-[var(--rm-border-subtle)] bg-[var(--rm-surface-muted)]">
          <label className="relative flex items-center">
            <Search className="w-4 h-4 text-[var(--rm-ink-muted)] absolute left-3 pointer-events-none" />
            <input
              type="text"
              value={query}
              onChange={(e) => setQuery(e.target.value)}
              placeholder={t('uiShared.workspaceSpaces.searchPlaceholder')}
              data-testid="workspace-spaces-search"
              className="w-full pl-9 pr-3 py-2 rounded-lg border border-[var(--rm-border)] bg-[var(--rm-surface)] text-sm text-[var(--rm-ink)] placeholder:text-[var(--rm-ink-muted)] outline-none focus:border-[var(--rm-accent)]"
            />
          </label>
        </div>

        <div className="flex-1 overflow-y-auto p-5 space-y-6">
          {grouped.length === 0 ? (
            <div className="py-12 text-center space-y-2">
              <p className="text-sm font-medium text-[var(--rm-ink)]">
                {t('uiShared.workspaceSpaces.empty', { query })}
              </p>
              <button
                type="button"
                onClick={() => setQuery('')}
                className="text-xs font-medium text-[var(--rm-accent)] hover:underline cursor-pointer"
              >
                {t('uiShared.workspaceSpaces.resetFilter')}
              </button>
            </div>
          ) : (
            grouped.map(([groupLabel, items]) => (
              <section key={groupLabel} className="space-y-2.5">
                <h3 className="text-xs font-semibold text-[var(--rm-ink-muted)]">
                  {groupLabel}
                </h3>
                <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 gap-3">
                  {items.map((space) => {
                    const Icon = getSpaceIcon(space.icon, space.id);
                    return (
                      <div
                        key={space.id}
                        data-testid={`workspace-space-${space.id}`}
                        className="rounded-xl border border-[var(--rm-border)] bg-[var(--rm-surface)] p-4 flex flex-col justify-between gap-3 hover:border-[var(--rm-accent)] transition-colors"
                      >
                        <Link
                          to={space.to}
                          onClick={onClose}
                          className="group space-y-2 focus:outline-none"
                        >
                          <div className="flex items-start justify-between gap-2">
                            <span className="w-8 h-8 rounded-lg bg-[var(--rm-accent-soft)] text-[var(--rm-accent)] flex items-center justify-center shrink-0">
                              <Icon className="w-4 h-4" />
                            </span>
                            <ArrowRight className="w-3.5 h-3.5 text-[var(--rm-ink-muted)] group-hover:text-[var(--rm-accent)] transition-colors mt-1" />
                          </div>
                          <div>
                            <p className="text-sm font-semibold text-[var(--rm-ink)] group-hover:text-[var(--rm-accent)] transition-colors">
                              {space.title}
                            </p>
                            <p className="text-xs text-[var(--rm-ink-muted)] leading-relaxed mt-0.5">
                              {space.description}
                            </p>
                          </div>
                        </Link>
                        {space.secondaryLinks && space.secondaryLinks.length > 0 && (
                          <div className="pt-2 border-t border-[var(--rm-border-subtle)] flex flex-wrap gap-x-3 gap-y-1">
                            {space.secondaryLinks.map((sub) => (
                              <Link
                                key={sub.to}
                                to={sub.to}
                                onClick={onClose}
                                className="text-[11px] font-medium text-[var(--rm-accent)] hover:underline whitespace-nowrap"
                              >
                                {sub.label}
                              </Link>
                            ))}
                          </div>
                        )}
                      </div>
                    );
                  })}
                </div>
              </section>
            ))
          )}
        </div>
      </div>
    </div>
  );
}
