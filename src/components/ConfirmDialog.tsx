import React, { useEffect } from 'react';
import { useTranslation } from 'react-i18next';
import { AlertTriangle, X } from 'lucide-react';

interface ConfirmDialogProps {
  open: boolean;
  title: string;
  description: string;
  confirmLabel?: string;
  cancelLabel?: string;
  tone?: 'danger' | 'warning';
  busy?: boolean;
  onConfirm: () => void;
  onCancel: () => void;
}

export function ConfirmDialog({
  open,
  title,
  description,
  confirmLabel,
  cancelLabel,
  tone = 'danger',
  busy = false,
  onConfirm,
  onCancel,
}: ConfirmDialogProps) {
  const { t } = useTranslation();
  const resolvedConfirm = confirmLabel ?? t('commonActions.confirm');
  const resolvedCancel = cancelLabel ?? t('commonActions.cancel');
  useEffect(() => {
    if (!open) return;
    const onKeyDown = (e: KeyboardEvent) => {
      if (e.key === 'Escape' && !busy) {
        onCancel();
      }
    };
    window.addEventListener('keydown', onKeyDown);
    return () => window.removeEventListener('keydown', onKeyDown);
  }, [open, busy, onCancel]);

  if (!open) return null;

  const confirmClasses =
    tone === 'danger'
      ? 'bg-rose-600 hover:bg-rose-700 text-white'
      : 'bg-amber-600 hover:bg-amber-700 text-white';

  const iconBg =
    tone === 'danger'
      ? 'bg-rose-500/15 text-rose-600 dark:text-rose-400'
      : 'bg-amber-500/15 text-amber-600 dark:text-amber-400';

  return (
    <div
      className="fixed inset-0 z-[100] flex items-center justify-center bg-black/45 p-4 backdrop-blur-[1px]"
      role="dialog"
      aria-modal="true"
      aria-labelledby="rm-confirm-title"
      onClick={() => {
        if (!busy) onCancel();
      }}
    >
      <div
        className="w-full max-w-md rounded-2xl border border-[var(--rm-border)] bg-[var(--rm-surface)] shadow-xl overflow-hidden"
        onClick={(e) => e.stopPropagation()}
      >
        <div className="flex items-start justify-between gap-3 px-5 pt-5 pb-3">
          <div className="flex items-start gap-3">
            <div className={`mt-0.5 flex h-9 w-9 shrink-0 items-center justify-center rounded-xl ${iconBg}`}>
              <AlertTriangle className="h-4.5 w-4.5" />
            </div>
            <div>
              <h3 id="rm-confirm-title" className="text-sm font-extrabold text-[var(--rm-ink)]">
                {title}
              </h3>
              <p className="mt-1 text-xs leading-relaxed text-[var(--rm-ink-muted)]">
                {description}
              </p>
            </div>
          </div>
          <button
            type="button"
            disabled={busy}
            onClick={onCancel}
            aria-label={t('commonActions.close')}
            className="rounded-lg p-1 text-[var(--rm-ink-muted)] hover:bg-[var(--rm-surface-muted)] cursor-pointer disabled:opacity-50"
          >
            <X className="h-4 w-4" />
          </button>
        </div>
        <div className="flex items-center justify-end gap-2 border-t border-[var(--rm-border)] bg-[var(--rm-surface-muted)]/35 px-5 py-3">
          <button
            type="button"
            disabled={busy}
            onClick={onCancel}
            className="rounded-xl border border-[var(--rm-border)] bg-[var(--rm-surface)] px-3.5 py-2 text-xs font-bold text-[var(--rm-ink)] hover:bg-[var(--rm-surface-muted)] cursor-pointer disabled:opacity-50"
          >
            {resolvedCancel}
          </button>
          <button
            type="button"
            disabled={busy}
            onClick={onConfirm}
            className={`rounded-xl px-4 py-2 text-xs font-bold cursor-pointer disabled:opacity-50 ${confirmClasses}`}
          >
            {busy ? t('commonActions.processing') : resolvedConfirm}
          </button>
        </div>
      </div>
    </div>
  );
}
