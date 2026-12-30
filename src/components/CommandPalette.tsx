import React, { useEffect, useMemo, useRef, useState } from 'react';
import {
  AlertCircle,
  ArrowRight,
  BedDouble,
  Boxes,
  Building2,
  CalendarClock,
  ClipboardList,
  CornerDownLeft,
  KeyRound,
  Loader2,
  Search,
  User,
  Users,
  Utensils,
  X,
} from 'lucide-react';
import { useTranslation } from 'react-i18next';
import { apiFetch } from '../services/api';

export interface CommandPaletteItem {
  id: string;
  label: string;
  group: string;
  subtitle?: string;
  status?: string;
  keywords?: string;
  icon: React.ComponentType<{ className?: string }>;
  badge?: number;
  shortcut?: string;
  onSelect: () => void;
}

interface RemoteSearchResult {
  id: string;
  category: string;
  categoryLabel: string;
  title: string;
  subtitle: string;
  status?: string;
  to: string;
}

interface RemoteSearchResponse {
  query: string;
  total: number;
  results: RemoteSearchResult[];
}

function normalizeSearch(value: string): string {
  return value
    .normalize('NFD')
    .replace(/[\u0300-\u036f]/g, '')
    .toLowerCase()
    .trim();
}

function getCategoryIcon(category: string): React.ComponentType<{ className?: string }> {
  switch (category) {
    case 'stays':
      return BedDouble;
    case 'guests':
    case 'customers':
      return User;
    case 'rooms':
      return KeyRound;
    case 'companies':
      return Building2;
    case 'orders':
      return ClipboardList;
    case 'reservations':
      return CalendarClock;
    case 'menu':
      return Utensils;
    case 'stocks':
      return Boxes;
    case 'staff':
      return Users;
    default:
      return Search;
  }
}

export function CommandPalette({
  open,
  onClose,
  items,
  enableRemoteSearch = false,
  onNavigate,
}: {
  open: boolean;
  onClose: () => void;
  items: CommandPaletteItem[];
  enableRemoteSearch?: boolean;
  onNavigate?: (to: string) => void;
}) {
  const { i18n } = useTranslation();
  const isEn = i18n.language?.startsWith('en');
  const [query, setQuery] = useState('');
  const [activeIndex, setActiveIndex] = useState(0);
  const [remoteResults, setRemoteResults] = useState<RemoteSearchResult[]>([]);
  const [remoteLoading, setRemoteLoading] = useState(false);
  const [remoteError, setRemoteError] = useState<string | null>(null);
  const inputRef = useRef<HTMLInputElement | null>(null);

  useEffect(() => {
    if (!open) return;
    setQuery('');
    setActiveIndex(0);
    setRemoteResults([]);
    setRemoteError(null);
    const timer = window.setTimeout(() => inputRef.current?.focus(), 20);
    return () => window.clearTimeout(timer);
  }, [open]);

  useEffect(() => {
    if (!open || !enableRemoteSearch) {
      setRemoteResults([]);
      setRemoteLoading(false);
      setRemoteError(null);
      return;
    }
    const trimmed = query.trim();
    if (trimmed.length < 2) {
      setRemoteResults([]);
      setRemoteLoading(false);
      setRemoteError(null);
      return;
    }

    let cancelled = false;
    setRemoteLoading(true);
    setRemoteError(null);

    const timer = window.setTimeout(() => {
      apiFetch<RemoteSearchResponse>(
        `/api/restaurant/search?q=${encodeURIComponent(trimmed)}&limit=20`,
      )
        .then((res) => {
          if (!cancelled) {
            setRemoteResults(res.results || []);
          }
        })
        .catch((err) => {
          if (!cancelled) {
            setRemoteResults([]);
            setRemoteError(
              err instanceof Error ? err.message : 'Recherche serveur indisponible.',
            );
          }
        })
        .finally(() => {
          if (!cancelled) setRemoteLoading(false);
        });
    }, 220);

    return () => {
      cancelled = true;
      window.clearTimeout(timer);
    };
  }, [enableRemoteSearch, open, query]);

  const combined = useMemo<CommandPaletteItem[]>(() => {
    const q = normalizeSearch(query);
    const localFiltered = !q
      ? items
      : items.filter((item) => {
          const haystack = normalizeSearch(
            `${item.label} ${item.group} ${item.keywords || ''}`,
          );
          return haystack.includes(q);
        });

    if (!enableRemoteSearch || remoteResults.length === 0) {
      return localFiltered;
    }

    const mappedRemote: CommandPaletteItem[] = remoteResults.map((res) => ({
      id: `remote:${res.id}`,
      label: res.title,
      subtitle: res.subtitle,
      status: res.status,
      group: res.categoryLabel,
      icon: getCategoryIcon(res.category),
      onSelect: () => {
        if (onNavigate) onNavigate(res.to);
      },
    }));

    return [...mappedRemote, ...localFiltered];
  }, [enableRemoteSearch, items, onNavigate, query, remoteResults]);

  useEffect(() => {
    setActiveIndex(0);
  }, [query, remoteResults.length]);

  useEffect(() => {
    if (!open) return;
    const onKeyDown = (event: KeyboardEvent) => {
      if (event.key === 'Escape') {
        event.preventDefault();
        onClose();
        return;
      }
      if (combined.length === 0) return;
      if (event.key === 'ArrowDown') {
        event.preventDefault();
        setActiveIndex((prev) => (prev + 1) % combined.length);
      } else if (event.key === 'ArrowUp') {
        event.preventDefault();
        setActiveIndex((prev) => (prev - 1 + combined.length) % combined.length);
      } else if (event.key === 'Enter') {
        event.preventDefault();
        const chosen = combined[activeIndex];
        if (chosen) {
          onClose();
          chosen.onSelect();
        }
      }
    };
    window.addEventListener('keydown', onKeyDown);
    return () => window.removeEventListener('keydown', onKeyDown);
  }, [activeIndex, combined, onClose, open]);

  if (!open) return null;

  const grouped = new Map<string, Array<{ item: CommandPaletteItem; index: number }>>();
  combined.forEach((item, index) => {
    const existing = grouped.get(item.group) || [];
    existing.push({ item, index });
    grouped.set(item.group, existing);
  });

  return (
    <div
      role="dialog"
      aria-modal="true"
      aria-label={isEn ? 'Global search & quick navigation' : 'Recherche globale et navigation rapide'}
      data-testid="command-palette-dialog"
      className="fixed inset-0 z-[70] flex items-start justify-center pt-[10vh] px-4 no-print"
    >
      <div
        className="fixed inset-0 bg-[#0F1413]/60 backdrop-blur-[2px]"
        onClick={onClose}
      />
      <div className="relative z-10 w-full max-w-2xl rounded-2xl border border-[var(--rm-border)] bg-[var(--rm-surface)] text-[var(--rm-ink)] shadow-2xl overflow-hidden">
        <div className="flex items-center gap-3 px-4 py-3 border-b border-[var(--rm-border)]">
          {remoteLoading ? (
            <Loader2 className="w-4 h-4 text-[var(--rm-accent)] animate-spin shrink-0" />
          ) : (
            <Search className="w-4 h-4 text-[var(--rm-ink-muted)] shrink-0" />
          )}
          <input
            ref={inputRef}
            type="text"
            value={query}
            onChange={(e) => setQuery(e.target.value)}
            placeholder={
              enableRemoteSearch
                ? isEn
                  ? 'Search guests, stays, rooms, orders, stocks or jump to a page…'
                  : 'Rechercher un client, séjour, chambre, commande, stock ou une page…'
                : isEn
                  ? 'Jump to a module, page or action…'
                  : 'Aller vers un module, une page ou une action…'
            }
            data-testid="command-palette-input"
            className="flex-1 bg-transparent text-sm text-[var(--rm-ink)] placeholder:text-[var(--rm-ink-muted)] outline-none"
          />
          {query && (
            <button
              type="button"
              onClick={() => setQuery('')}
              className="text-[11px] font-medium text-[var(--rm-ink-muted)] hover:text-[var(--rm-ink)] cursor-pointer whitespace-nowrap"
            >
              {isEn ? 'Clear' : 'Effacer'}
            </button>
          )}
          <button
            type="button"
            onClick={onClose}
            aria-label={isEn ? 'Close' : 'Fermer'}
            className="p-1.5 rounded-lg text-[var(--rm-ink-muted)] hover:text-[var(--rm-ink)] hover:bg-[var(--rm-surface-hover)] cursor-pointer"
          >
            <X className="w-4 h-4" />
          </button>
        </div>

        {remoteError && (
          <div className="px-4 py-2 border-b border-[var(--rm-border-subtle)] bg-rose-500/8 text-rose-700 dark:text-rose-300 flex items-center gap-2 text-xs">
            <AlertCircle className="w-3.5 h-3.5 shrink-0" />
            <span>{remoteError}</span>
          </div>
        )}

        <div className="max-h-[58vh] overflow-y-auto p-2 space-y-3">
          {combined.length === 0 ? (
            <p className="py-10 text-center text-xs text-[var(--rm-ink-muted)]">
              {remoteLoading
                ? isEn
                  ? 'Searching…'
                  : 'Recherche en cours…'
                : isEn
                  ? `No match for “${query}”.`
                  : `Aucun résultat pour « ${query} ».`}
            </p>
          ) : (
            Array.from(grouped.entries()).map(([groupName, entries]) => (
              <div key={groupName} className="space-y-1">
                <p className="px-3 pt-1 text-[11px] font-semibold text-[var(--rm-ink-muted)]">
                  {groupName}
                </p>
                {entries.map(({ item, index }) => {
                  const Icon = item.icon;
                  const active = index === activeIndex;
                  return (
                    <button
                      key={item.id}
                      type="button"
                      onMouseEnter={() => setActiveIndex(index)}
                      onClick={() => {
                        onClose();
                        item.onSelect();
                      }}
                      className={`w-full px-3 py-2.5 rounded-xl flex items-center justify-between gap-3 text-left transition-colors cursor-pointer ${
                        active
                          ? 'bg-[var(--rm-accent-soft)] text-[var(--rm-accent)]'
                          : 'text-[var(--rm-ink)] hover:bg-[var(--rm-surface-hover)]'
                      }`}
                    >
                      <span className="flex items-center gap-2.5 min-w-0">
                        <Icon
                          className={`w-4 h-4 shrink-0 ${
                            active ? 'text-[var(--rm-accent)]' : 'text-[var(--rm-ink-muted)]'
                          }`}
                        />
                        <span className="min-w-0">
                          <span className="block text-xs font-semibold truncate">
                            {item.label}
                          </span>
                          {item.subtitle && (
                            <span className="block text-[11px] text-[var(--rm-ink-muted)] truncate">
                              {item.subtitle}
                            </span>
                          )}
                        </span>
                      </span>
                      <span className="flex items-center gap-2 shrink-0">
                        {item.status && (
                          <span className="text-[10px] font-semibold text-[var(--rm-ink-muted)] whitespace-nowrap">
                            {item.status}
                          </span>
                        )}
                        {typeof item.badge === 'number' && item.badge > 0 && (
                          <span className="font-mono text-[11px] font-bold text-[var(--rm-accent)] tabular-nums">
                            {item.badge}
                          </span>
                        )}
                        {active ? (
                          <CornerDownLeft className="w-3.5 h-3.5 text-[var(--rm-accent)]" />
                        ) : (
                          <ArrowRight className="w-3.5 h-3.5 text-[var(--rm-ink-muted)] opacity-50" />
                        )}
                      </span>
                    </button>
                  );
                })}
              </div>
            ))
          )}
        </div>

        <div className="px-4 py-2.5 border-t border-[var(--rm-border)] bg-[var(--rm-surface-muted)] flex items-center justify-between gap-4 text-[11px] text-[var(--rm-ink-muted)]">
          <div className="flex items-center gap-3">
            <span>
              <kbd className="font-mono font-semibold text-[var(--rm-ink)]">↑↓</kbd>{' '}
              {isEn ? 'navigate' : 'naviguer'}
            </span>
            <span>
              <kbd className="font-mono font-semibold text-[var(--rm-ink)]">↵</kbd>{' '}
              {isEn ? 'open' : 'ouvrir'}
            </span>
            <span>
              <kbd className="font-mono font-semibold text-[var(--rm-ink)]">Esc</kbd>{' '}
              {isEn ? 'close' : 'fermer'}
            </span>
          </div>
          <span className="font-mono tabular-nums">
            {combined.length} {isEn ? 'results' : 'résultats'}
          </span>
        </div>
      </div>
    </div>
  );
}
