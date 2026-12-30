import { useTranslation } from 'react-i18next';
import { Clock, X } from 'lucide-react';
import { ConfirmDialog } from '../../../components/ConfirmDialog';
import type { HotelFolioItem, HotelStayHistoryEntry } from '../../../shared/hotel';

export interface StayCancelModalState {
  stayId: string;
  reference: string;
  action: 'cancel' | 'no-show';
}

export interface StayHistoryModalState {
  reference: string;
  entries: HotelStayHistoryEntry[];
}

interface StayActionModalsProps {
  cancelModal: StayCancelModalState | null;
  cancelReason: string;
  onCancelReasonChange: (value: string) => void;
  onCloseCancelModal: () => void;
  onConfirmCancelAction: () => void;
  historyModal: StayHistoryModalState | null;
  onCloseHistoryModal: () => void;
  confirmDeleteFolioItem: Pick<HotelFolioItem, 'id' | 'description'> | null;
  onCloseDeleteFolio: () => void;
  onConfirmDeleteFolio: () => void;
  busy: boolean;
}

export function StayActionModals({
  cancelModal,
  cancelReason,
  onCancelReasonChange,
  onCloseCancelModal,
  onConfirmCancelAction,
  historyModal,
  onCloseHistoryModal,
  confirmDeleteFolioItem,
  onCloseDeleteFolio,
  onConfirmDeleteFolio,
  busy,
}: StayActionModalsProps) {
  const { t, i18n } = useTranslation();
  const locale = i18n.language.startsWith('en') ? 'en-US' : 'fr-FR';
  return (
    <>
      {cancelModal && (
        <div className="fixed inset-0 z-[60] flex items-center justify-center bg-black/50 p-4">
          <div className="w-full max-w-md rounded-2xl border border-[var(--rm-border)] bg-[var(--rm-surface)] shadow-2xl p-5 space-y-4 text-xs">
            <div className="flex items-center justify-between">
              <h3 className="text-sm font-extrabold text-[var(--rm-ink)]">
                {cancelModal.action === 'cancel'
                  ? t('hotelStayActionModals.cancelTitle')
                  : t('hotelStayActionModals.noShowTitle')}{' '}
                ({cancelModal.reference})
              </h3>
              <button
                type="button"
                onClick={onCloseCancelModal}
                className="p-1 text-[var(--rm-ink-muted)] hover:text-[var(--rm-ink)] cursor-pointer"
              >
                <X className="w-4 h-4" />
              </button>
            </div>
            <div>
              <label className="block font-semibold text-[var(--rm-ink)] mb-1">
                {t('hotelStayActionModals.reasonLabel')}
              </label>
              <textarea
                rows={3}
                value={cancelReason}
                onChange={(e) => onCancelReasonChange(e.target.value)}
                placeholder={t('hotelStayActionModals.reasonPlaceholder')}
                className="w-full rounded-xl border border-[var(--rm-border)] bg-[var(--rm-surface-soft)] px-3 py-2 text-[var(--rm-ink)]"
              />
            </div>
            <div className="flex justify-end gap-2">
              <button
                type="button"
                onClick={onCloseCancelModal}
                className="rounded-xl border border-[var(--rm-border)] px-4 py-2 font-semibold text-[var(--rm-ink)] cursor-pointer"
              >
                {t('hotelStayActionModals.back')}
              </button>
              <button
                type="button"
                disabled={busy}
                onClick={onConfirmCancelAction}
                className={`rounded-xl px-4 py-2 font-bold text-white cursor-pointer ${
                  cancelModal.action === 'cancel'
                    ? 'bg-rose-600 hover:bg-rose-700'
                    : 'bg-amber-600 hover:bg-amber-700'
                }`}
              >
                {t('hotelStayActionModals.confirm')}
              </button>
            </div>
          </div>
        </div>
      )}

      {historyModal && (
        <div className="fixed inset-0 z-[60] flex items-center justify-center bg-black/50 p-4">
          <div className="w-full max-w-lg rounded-2xl border border-[var(--rm-border)] bg-[var(--rm-surface)] shadow-2xl p-5 space-y-4 text-xs">
            <div className="flex items-center justify-between border-b border-[var(--rm-border)] pb-3">
              <h3 className="text-sm font-extrabold text-[var(--rm-ink)] flex items-center gap-2">
                <Clock className="w-4 h-4 text-[#2E8A73]" />
                <span>{t('hotelStayActionModals.historyTitle', { reference: historyModal.reference })}</span>
              </h3>
              <button
                type="button"
                onClick={onCloseHistoryModal}
                className="p-1 text-[var(--rm-ink-muted)] hover:text-[var(--rm-ink)] cursor-pointer"
              >
                <X className="w-4 h-4" />
              </button>
            </div>
            <div className="max-h-80 overflow-y-auto space-y-2">
              {historyModal.entries.length === 0 ? (
                <p className="text-center text-[var(--rm-ink-muted)] py-6">
                  {t('hotelStayActionModals.noEvents')}
                </p>
              ) : (
                historyModal.entries.map((entry) => (
                  <div
                    key={entry.id}
                    className="rounded-xl border border-[var(--rm-border)] bg-[var(--rm-surface-soft)] px-3 py-2 space-y-0.5"
                  >
                    <div className="flex items-center justify-between gap-2">
                      <span className="font-bold text-[var(--rm-ink)]">{entry.action}</span>
                      <span className="text-[10px] text-[var(--rm-ink-muted)] tabular-nums">
                        {entry.createdAt
                          ? new Date(entry.createdAt).toLocaleString(locale)
                          : ''}
                      </span>
                    </div>
                    {entry.details && (
                      <p className="text-[11px] text-[var(--rm-ink-muted)]">{entry.details}</p>
                    )}
                    <p className="text-[10px] text-[var(--rm-ink-muted)]">
                      {t('hotelStayActionModals.byActor', {
                        actor: entry.actorEmail || t('hotelStayActionModals.system'),
                        role: entry.actorRole || '—',
                      })}
                    </p>
                  </div>
                ))
              )}
            </div>
          </div>
        </div>
      )}

      <ConfirmDialog
        open={Boolean(confirmDeleteFolioItem)}
        title={t('hotelStayActionModals.deleteFolioTitle')}
        description={
          confirmDeleteFolioItem
            ? t('hotelStayActionModals.deleteFolioDesc', { description: confirmDeleteFolioItem.description })
            : ''
        }
        confirmLabel={t('hotelStayActionModals.deleteFolioConfirm')}
        busy={busy}
        onCancel={onCloseDeleteFolio}
        onConfirm={onConfirmDeleteFolio}
      />
    </>
  );
}
