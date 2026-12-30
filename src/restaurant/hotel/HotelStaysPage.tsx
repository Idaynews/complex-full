import { Link } from 'react-router-dom';
import { useTranslation } from 'react-i18next';
import { Ban, CheckCircle2, CreditCard, Download, Eye, FileText, History, LogIn, LogOut, Mail, Moon, Plus, Receipt, RefreshCw, Search, UserCheck } from 'lucide-react';
import { RestaurantLayout } from '../RestaurantLayout';
import { ExportCsvButton } from '../../components/ui/FilterBar';
import { SignatureViewerModal } from '../../components/SignaturePad';
import { formatFcfa } from '../../utils/format';
import { HOTEL_STAY_STATUS_LABELS, type HotelStayStatus } from '../../shared/hotel';
import { formatShortDateFr, STAY_STATUS_BADGE } from './hotelUi';
import { downloadPoliceRegisterCsv, HotelInvoiceModal, HotelNightAuditModal, HotelStayMessagesModal } from './HotelStaysTools';
import { useHotelStaysController } from './stays/useHotelStaysController';
import { CreateStayModal } from './stays/CreateStayModal';
import { StayDetailModal } from './stays/StayDetailModal';
import { StayActionModals } from './stays/StayActionModals';

export function HotelStaysPage() {
  const { t } = useTranslation();
  const ctrl = useHotelStaysController();
  const {
    can,
    notify,
    canWrite,
    canManage,
    initialStatus,
    statusFilter,
    setStatusFilter,
    search,
    setSearch,
    stays,
    setStays,
    rooms,
    setRooms,
    companies,
    setCompanies,
    guests,
    setGuests,
    guestSearch,
    setGuestSearch,
    guestMenuOpen,
    setGuestMenuOpen,
    loading,
    setLoading,
    createOpen,
    setCreateOpen,
    bookingMode,
    setBookingMode,
    selectedRoomIds,
    setSelectedRoomIds,
    idempotencyKey,
    setIdempotencyKey,
    availableRooms,
    setAvailableRooms,
    checkingAvail,
    setCheckingAvail,
    conflictInfo,
    setConflictInfo,
    liveQuote,
    setLiveQuote,
    quoteLoading,
    setQuoteLoading,
    quoteError,
    setQuoteError,
    stayForm,
    setStayForm,
    invoiceStayId,
    setInvoiceStayId,
    nightAuditOpen,
    setNightAuditOpen,
    messageStay,
    setMessageStay,
    viewingSignatureItem,
    setViewingSignatureItem,
    editStayOpen,
    setEditStayOpen,
    editStayForm,
    setEditStayForm,
    cancelModal,
    setCancelModal,
    cancelReason,
    setCancelReason,
    historyModal,
    setHistoryModal,
    selectedStay,
    setSelectedStay,
    folioForm,
    setFolioForm,
    restoOrderForm,
    setRestoOrderForm,
    paymentForm,
    setPaymentForm,
    allowPendingBalance,
    setAllowPendingBalance,
    busy,
    setBusy,
    confirmDeleteFolioItem,
    setConfirmDeleteFolioItem,
    loadData,
    openStayDetail,
    selectCrmGuest,
    previewNights,
    previewTotal,
    selectedCrmGuest,
    selectedCompany,
    filteredCrmGuests,
    stayEstimateTotal,
    companyProjectedBalance,
    companyWillExceedCredit,
    blacklistBlockedForUser,
    creditBlockedForUser,
    editSelectedGuest,
    openCreateModal,
    handleCreateStay,
    handleStayAction,
    handleOpenEditStay,
    handleUpdateStay,
    handleOpenHistory,
    handleAddFolio,
    handleSendRestaurantOrder,
    handleDeleteFolio,
    handleAddPayment,
    handleCheckOut,
  } = ctrl;

  return (
    <RestaurantLayout
      title={t('hotel.staysTitle')}
      actions={
        <div className="flex flex-wrap items-center gap-2">
          <div className="inline-flex items-center p-0.5 rounded-lg border border-[var(--rm-border)] bg-[var(--rm-canvas)] no-print">
            <span className="px-2.5 py-1 rounded-md text-xs font-semibold bg-[var(--rm-surface)] text-[var(--rm-accent)] shadow-[0_1px_2px_rgba(0,0,0,0.04)]">
              {t('hotel.tabStays')}
            </span>
            <Link
              to="/app/hotel/calendar"
              className="px-2.5 py-1 rounded-md text-xs font-medium text-[var(--rm-ink-muted)] hover:text-[var(--rm-ink)] transition-colors"
            >
              Planning
            </Link>
          </div>
          <ExportCsvButton
            entity="stays"
            params={{
              search,
              status: statusFilter !== 'ALL' ? statusFilter : undefined,
            }}
            label="Export CSV"
            className="h-8 rounded-xl px-3"
          />
          <button
            type="button"
            onClick={() =>
              void downloadPoliceRegisterCsv().catch((err) =>
                notify(err instanceof Error ? err.message : 'Export impossible.', 'error'),
              )
            }
            className="inline-flex items-center gap-1.5 rounded-xl border border-[var(--rm-border)] bg-[var(--rm-surface)] px-3 py-2 text-xs font-semibold text-[var(--rm-ink)] hover:bg-[var(--rm-surface-soft)] cursor-pointer"
          >
            <Download className="w-3.5 h-3.5" />
            <span className="hidden sm:inline">{t('hotel.policeRegister')}</span>
          </button>
          {can('hotel:manage') && (
            <button
              type="button"
              onClick={() => setNightAuditOpen(true)}
              className="inline-flex items-center gap-1.5 rounded-xl border border-[var(--rm-border)] bg-[var(--rm-surface)] px-3 py-2 text-xs font-semibold text-[var(--rm-ink)] hover:bg-[var(--rm-surface-soft)] cursor-pointer"
            >
              <Moon className="w-3.5 h-3.5" />
              <span className="hidden sm:inline">{t('hotel.nightAudit')}</span>
            </button>
          )}
          <button
            type="button"
            onClick={() => void loadData()}
            className="inline-flex items-center gap-1.5 rounded-xl border border-[var(--rm-border)] bg-[var(--rm-surface)] px-3 py-2 text-xs font-semibold text-[var(--rm-ink)] hover:bg-[var(--rm-surface-soft)] cursor-pointer"
          >
            <RefreshCw className={`w-3.5 h-3.5 ${loading ? 'animate-spin' : ''}`} />
            <span>{t('commonActions.refresh')}</span>
          </button>
          {canWrite && (
            <button
              type="button"
              onClick={openCreateModal}
              className="inline-flex items-center gap-1.5 rounded-xl bg-[#1F6F5C] px-3.5 py-2 text-xs font-bold text-white hover:bg-[#185849] cursor-pointer"
            >
              <Plus className="w-3.5 h-3.5" />
              <span>{t('hotel.newStay')}</span>
            </button>
          )}
        </div>
      }
    >
      <div className="space-y-4">
        {/* Filtres & recherche */}
        <div className="flex flex-col md:flex-row md:items-center justify-between gap-3">
          <div className="flex flex-wrap gap-1.5">
            {(['ALL', 'RESERVED', 'CHECKED_IN', 'CHECKED_OUT', 'CANCELLED', 'NO_SHOW'] as const).map(
              (st) => (
                <button
                  key={st}
                  type="button"
                  onClick={() => setStatusFilter(st)}
                  className={`rounded-xl border px-3 py-1.5 text-xs font-bold cursor-pointer ${
                    statusFilter === st
                      ? 'bg-[#1D2623] text-white border-[#1D2623] dark:bg-[#1F6F5C] dark:border-[#3BA38A]'
                      : 'bg-[var(--rm-surface)] text-[var(--rm-ink)] border-[var(--rm-border)] hover:bg-[var(--rm-surface-soft)]'
                  }`}
                >
                  {st === 'ALL' ? 'Tous' : HOTEL_STAY_STATUS_LABELS[st]}
                </button>
              ),
            )}
          </div>
          <div className="relative w-full md:w-72">
            <Search className="w-3.5 h-3.5 text-[var(--rm-ink-muted)] absolute left-3 top-1/2 -translate-y-1/2" />
            <input
              type="text"
              value={search}
              onChange={(e) => setSearch(e.target.value)}
              placeholder="Client, réf., tél. ou chambre…"
              className="w-full rounded-xl border border-[var(--rm-border)] bg-[var(--rm-surface)] pl-9 pr-3 py-2 text-xs text-[var(--rm-ink)] outline-none focus:border-[#2E8A73]"
            />
          </div>
        </div>

        {/* Table des séjours */}
        <div className="rounded-2xl border border-[var(--rm-border)] bg-[var(--rm-surface)] overflow-hidden">
          <div className="overflow-x-auto">
            <table className="w-full text-left text-xs">
              <thead className="bg-[var(--rm-surface-soft)] text-[var(--rm-ink-muted)] border-b border-[var(--rm-border)]">
                <tr>
                  <th className="px-4 py-3 font-bold">Référence</th>
                  <th className="px-4 py-3 font-bold">Client</th>
                  <th className="px-4 py-3 font-bold">Chambre</th>
                  <th className="px-4 py-3 font-bold">Dates</th>
                  <th className="px-4 py-3 font-bold">Statut</th>
                  <th className="px-4 py-3 font-bold text-right">Total</th>
                  <th className="px-4 py-3 font-bold text-right">Solde dû</th>
                  <th className="px-4 py-3 font-bold text-right">Action</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-[var(--rm-border)]">
                {stays.length > 0 ? (
                  stays.map((stay) => (
                    <tr key={stay.id} className="hover:bg-[var(--rm-surface-soft)]/50">
                      <td className="px-4 py-3 font-mono font-bold text-[var(--rm-ink)]">
                        {stay.reference}
                      </td>
                      <td className="px-4 py-3">
                        <p className="font-bold text-[var(--rm-ink)]">{stay.guestName}</p>
                        <p className="text-[11px] text-[var(--rm-ink-muted)]">
                          {stay.guestPhone || stay.guestEmail || '—'}
                        </p>
                      </td>
                      <td className="px-4 py-3">
                        <span className="font-extrabold text-[var(--rm-ink)]">
                          Ch. {stay.roomNumber}
                        </span>
                        <p className="text-[11px] text-[var(--rm-ink-muted)]">
                          {stay.roomTypeName}
                        </p>
                      </td>
                      <td className="px-4 py-3 whitespace-nowrap text-[var(--rm-ink)]">
                        {formatShortDateFr(stay.checkInDate)} →{' '}
                        {formatShortDateFr(stay.checkOutDate)}
                        <p className="text-[11px] text-[var(--rm-ink-muted)]">
                          {stay.nightsCount} nuit{stay.nightsCount > 1 ? 's' : ''}
                        </p>
                      </td>
                      <td className="px-4 py-3">
                        <span
                          className={`inline-block rounded-md border px-2 py-0.5 text-[11px] font-bold ${STAY_STATUS_BADGE[stay.status]}`}
                        >
                          {HOTEL_STAY_STATUS_LABELS[stay.status]}
                        </span>
                      </td>
                      <td className="px-4 py-3 text-right font-bold text-[var(--rm-ink)]">
                        {formatFcfa(stay.totalChargesXof)}
                      </td>
                      <td className="px-4 py-3 text-right">
                        <span
                          className={`font-extrabold ${
                            stay.balanceDueXof > 0
                              ? 'text-[#1F6F5C] dark:text-[#56C0A6]'
                              : 'text-emerald-600 dark:text-emerald-400'
                          }`}
                        >
                          {formatFcfa(stay.balanceDueXof)}
                        </span>
                      </td>
                      <td className="px-4 py-3 text-right">
                        <button
                          type="button"
                          onClick={() => void openStayDetail(stay.id)}
                          className="inline-flex items-center gap-1 rounded-lg bg-[#2E8A73] px-3 py-1.5 text-[11px] font-bold text-white hover:bg-[#23725E] cursor-pointer"
                        >
                          <Receipt className="w-3.5 h-3.5" />
                          <span>Gérer folio</span>
                        </button>
                      </td>
                    </tr>
                  ))
                ) : (
                  <tr>
                    <td
                      colSpan={8}
                      className="px-4 py-10 text-center text-[var(--rm-ink-muted)]"
                    >
                      Aucun séjour trouvé pour ces critères.
                    </td>
                  </tr>
                )}
              </tbody>
            </table>
          </div>
        </div>
      </div>


      <CreateStayModal ctrl={ctrl} />
      <StayDetailModal ctrl={ctrl} />

      {invoiceStayId && (
        <HotelInvoiceModal stayId={invoiceStayId} onClose={() => setInvoiceStayId(null)} />
      )}
      {nightAuditOpen && (
        <HotelNightAuditModal
          onClose={() => setNightAuditOpen(false)}
          onRun={() => void loadData()}
        />
      )}
      {messageStay && (
        <HotelStayMessagesModal
          stay={messageStay}
          onClose={() => setMessageStay(null)}
        />
      )}
      <SignatureViewerModal
        open={Boolean(viewingSignatureItem)}
        onClose={() => setViewingSignatureItem(null)}
        title={viewingSignatureItem?.description || ''}
        amountXof={viewingSignatureItem?.totalXof || 0}
        signatureDataUrl={viewingSignatureItem?.signatureDataUrl}
        signedByName={viewingSignatureItem?.signedByName}
        signedAt={viewingSignatureItem?.signedAt}
      />

      <StayActionModals
        cancelModal={cancelModal}
        cancelReason={cancelReason}
        onCancelReasonChange={setCancelReason}
        onCloseCancelModal={() => setCancelModal(null)}
        onConfirmCancelAction={() => {
          if (cancelModal) {
            void handleStayAction(cancelModal.stayId, cancelModal.action, cancelReason);
          }
        }}
        historyModal={historyModal}
        onCloseHistoryModal={() => setHistoryModal(null)}
        confirmDeleteFolioItem={confirmDeleteFolioItem}
        onCloseDeleteFolio={() => setConfirmDeleteFolioItem(null)}
        onConfirmDeleteFolio={() => void handleDeleteFolio()}
        busy={busy}
      />
    </RestaurantLayout>
  );
}
