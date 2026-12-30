import type { HotelRoomStatus, HotelStayStatus } from '../../shared/hotel';

export function todayIsoDate(): string {
  return new Date().toISOString().slice(0, 10);
}

export function addDaysIsoDate(baseIso: string, days: number): string {
  const dt = new Date(`${baseIso}T00:00:00Z`);
  dt.setUTCDate(dt.getUTCDate() + days);
  return dt.toISOString().slice(0, 10);
}

export function formatShortDateFr(iso: string): string {
  if (!iso) return '—';
  const parts = iso.slice(0, 10).split('-');
  if (parts.length !== 3) return iso;
  return `${parts[2]}/${parts[1]}/${parts[0]}`;
}

export const ROOM_STATUS_BADGE: Record<HotelRoomStatus, string> = {
  AVAILABLE:
    'bg-emerald-50/80 text-emerald-800 border-emerald-200/80 dark:bg-emerald-950/35 dark:text-emerald-300 dark:border-emerald-800/60',
  OCCUPIED:
    'bg-[var(--rm-accent-soft)] text-[var(--rm-accent)] border-[var(--rm-accent-border)]',
  DIRTY:
    'bg-rose-50/80 text-rose-800 border-rose-200/80 dark:bg-rose-950/35 dark:text-rose-300 dark:border-rose-800/60',
  CLEANING:
    'bg-amber-50/80 text-amber-800 border-amber-200/80 dark:bg-amber-950/35 dark:text-amber-300 dark:border-amber-800/60',
  INSPECTION:
    'bg-sky-50/80 text-sky-800 border-sky-200/80 dark:bg-sky-950/35 dark:text-sky-300 dark:border-sky-800/60',
  MAINTENANCE:
    'bg-[var(--rm-surface-muted)] text-[var(--rm-ink-muted)] border-[var(--rm-border)]',
};

export const ROOM_CARD_BORDER: Record<HotelRoomStatus, string> = {
  AVAILABLE: 'border-emerald-200/90 dark:border-emerald-800/50',
  OCCUPIED: 'border-[var(--rm-accent-border)]',
  DIRTY: 'border-rose-200/90 dark:border-rose-800/50',
  CLEANING: 'border-amber-200/90 dark:border-amber-800/50',
  INSPECTION: 'border-sky-200/90 dark:border-sky-800/50',
  MAINTENANCE: 'border-[var(--rm-border)]',
};

export const STAY_STATUS_BADGE: Record<HotelStayStatus, string> = {
  RESERVED:
    'bg-sky-50/80 text-sky-800 border-sky-200/80 dark:bg-sky-950/35 dark:text-sky-300 dark:border-sky-800/60',
  CHECKED_IN:
    'bg-[var(--rm-accent-soft)] text-[var(--rm-accent)] border-[var(--rm-accent-border)]',
  CHECKED_OUT:
    'bg-[var(--rm-surface-muted)] text-[var(--rm-ink-muted)] border-[var(--rm-border)]',
  CANCELLED:
    'bg-rose-50/80 text-rose-800 border-rose-200/80 dark:bg-rose-950/35 dark:text-rose-300 dark:border-rose-800/60',
  NO_SHOW:
    'bg-amber-50/80 text-amber-800 border-amber-200/80 dark:bg-amber-950/35 dark:text-amber-300 dark:border-amber-800/60',
};
