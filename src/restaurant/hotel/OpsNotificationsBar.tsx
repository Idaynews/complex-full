import { useState } from 'react';
import { useTranslation } from 'react-i18next';
import { Bell, CheckCheck, X } from 'lucide-react';
import { apiFetch } from '../../services/api';
import { useToast } from '../../components/Toast';
import { formatTimeFr } from '../../utils/format';
import type { HotelOpsNotification } from '../../shared/hotel';

interface OpsNotificationsBarProps {
  notifications: HotelOpsNotification[];
  unreadCount: number;
  onRefresh: () => void;
}

const SEVERITY_TEXT: Record<HotelOpsNotification['severity'], string> = {
  URGENT: 'text-rose-700 dark:text-rose-300',
  WARNING: 'text-amber-700 dark:text-amber-300',
  SUCCESS: 'text-emerald-700 dark:text-emerald-300',
  INFO: 'text-[var(--rm-ink-muted)]',
};

export function OpsNotificationsBar({
  notifications,
  unreadCount,
  onRefresh,
}: OpsNotificationsBarProps) {
  const { t } = useTranslation();
  const { notify } = useToast();
  const [open, setOpen] = useState(false);
  const [busy, setBusy] = useState(false);

  const markRead = async (id: string) => {
    try {
      await apiFetch(`/api/restaurant/hotel/operations/notifications/${id}/read`, {
        method: 'POST',
      });
      onRefresh();
    } catch (err) {
      notify(
        err instanceof Error ? err.message : t('uiMenus.hotelOpsNotifications.errorFallback'),
        'error',
      );
    }
  };

  const markAllRead = async () => {
    try {
      setBusy(true);
      await apiFetch('/api/restaurant/hotel/operations/notifications/read-all', {
        method: 'POST',
      });
      notify(t('uiMenus.hotelOpsNotifications.allMarkedRead'), 'success');
      onRefresh();
    } catch (err) {
      notify(
        err instanceof Error ? err.message : t('uiMenus.hotelOpsNotifications.errorFallback'),
        'error',
      );
    } finally {
      setBusy(false);
    }
  };

  return (
    <div className="relative">
      <button
        type="button"
        onClick={() => setOpen((v) => !v)}
        className="inline-flex min-h-[40px] items-center gap-2 rounded-xl border border-[var(--rm-border)] bg-[var(--rm-surface)] px-3 py-2 text-xs font-semibold text-[var(--rm-ink)] hover:bg-[var(--rm-surface-soft)] cursor-pointer"
        aria-expanded={open}
      >
        <Bell className="h-3.5 w-3.5" />
        <span>{t('uiMenus.hotelOpsNotifications.buttonLabel')}</span>
        {unreadCount > 0 && (
          <span className="font-mono tabular-nums font-bold text-rose-700 dark:text-rose-300">
            ({unreadCount})
          </span>
        )}
      </button>

      {open && (
        <div className="fixed inset-x-3 top-20 z-50 sm:absolute sm:inset-x-auto sm:right-0 sm:top-12 sm:w-96 rounded-2xl border border-[var(--rm-border)] bg-[var(--rm-surface)] shadow-xl overflow-hidden">
          <div className="flex items-center justify-between gap-2 border-b border-[var(--rm-border)] px-4 py-3">
            <div>
              <p className="text-sm font-semibold text-[var(--rm-ink)]">
                {t('uiMenus.hotelOpsNotifications.panelTitle')}
              </p>
              <p className="text-xs text-[var(--rm-ink-muted)] tabular-nums">
                {unreadCount > 1
                  ? t('uiMenus.hotelOpsNotifications.unreadMany', { count: unreadCount })
                  : t('uiMenus.hotelOpsNotifications.unreadOne', { count: unreadCount })}
              </p>
            </div>
            <div className="flex items-center gap-1.5">
              {unreadCount > 0 && (
                <button
                  type="button"
                  disabled={busy}
                  onClick={() => void markAllRead()}
                  className="inline-flex items-center gap-1 rounded-lg px-2.5 py-1.5 text-xs font-semibold text-[var(--rm-accent)] hover:bg-[var(--rm-surface-soft)] cursor-pointer"
                >
                  <CheckCheck className="h-3.5 w-3.5" />
                  <span>{t('uiMenus.hotelOpsNotifications.readAll')}</span>
                </button>
              )}
              <button
                type="button"
                onClick={() => setOpen(false)}
                className="rounded-lg p-1.5 text-[var(--rm-ink-muted)] hover:bg-[var(--rm-surface-soft)] cursor-pointer"
                aria-label={t('uiMenus.hotelOpsNotifications.closeAria')}
              >
                <X className="h-4 w-4" />
              </button>
            </div>
          </div>

          <div className="max-h-80 overflow-y-auto divide-y divide-[var(--rm-border)]">
            {notifications.length === 0 ? (
              <p className="px-4 py-8 text-center text-xs text-[var(--rm-ink-muted)]">
                {t('uiMenus.hotelOpsNotifications.empty')}
              </p>
            ) : (
              notifications.map((n) => (
                <div
                  key={n.id}
                  className={`px-4 py-3 text-xs transition-colors ${
                    n.isRead ? 'opacity-65' : 'bg-[var(--rm-surface-soft)]/70'
                  }`}
                >
                  <div className="flex items-start justify-between gap-2">
                    <p className="font-semibold text-[var(--rm-ink)]">{n.title}</p>
                    {!n.isRead && (
                      <button
                        type="button"
                        onClick={() => void markRead(n.id)}
                        className="shrink-0 text-[11px] font-semibold text-[var(--rm-accent)] hover:underline cursor-pointer"
                      >
                        {t('uiMenus.hotelOpsNotifications.markRead')}
                      </button>
                    )}
                  </div>
                  {n.message && (
                    <p className="mt-0.5 text-[var(--rm-ink-muted)] leading-relaxed">{n.message}</p>
                  )}
                  <div className="mt-1 flex items-center gap-1.5 text-[11px] text-[var(--rm-ink-muted)]">
                    <span className={SEVERITY_TEXT[n.severity]}>{n.severity}</span>
                    <span aria-hidden="true">·</span>
                    <span>{n.targetDepartment}</span>
                    <span aria-hidden="true">·</span>
                    <span className="tabular-nums">{formatTimeFr(n.createdAt)}</span>
                  </div>
                </div>
              ))
            )}
          </div>
        </div>
      )}
    </div>
  );
}
