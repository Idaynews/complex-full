import React, { useCallback, useEffect, useMemo, useState } from 'react';
import { useTranslation } from 'react-i18next';
import { Link, useSearchParams } from 'react-router-dom';
import {
  AlertTriangle,
  Award,
  Ban,
  CheckCircle2,
  Clock,
  CreditCard,
  Download,
  Edit3,
  FileText,
  History,
  Lock,
  LogIn,
  LogOut,
  Mail,
  Moon,
  PenLine,
  Plus,
  Printer,
  Receipt,
  RefreshCw,
  Search,
  Star,
  Trash2,
  UserCheck,
  Users,
  X,
} from 'lucide-react';
import {
  isSafeSignatureDataUrl,
  SignatureViewerModal,
} from '../../../components/SignaturePad';
import { ConfirmDialog } from '../../../components/ConfirmDialog';
import {
  downloadPoliceRegisterCsv,
  HotelInvoiceModal,
  HotelNightAuditModal,
  HotelStayMessagesModal,
} from '../HotelStaysTools';
import { StayActionModals } from './StayActionModals';
import { RestaurantLayout } from '../../RestaurantLayout';
import { useAuth } from '../../../app/providers/AuthProvider';
import { useToast } from '../../../components/Toast';
import { ExportCsvButton } from '../../../components/ui/FilterBar';
import { apiFetch } from '../../../services/api';
import { formatFcfa } from '../../../utils/format';
import {
  computeHotelNights,
  HOTEL_BOARD_PLAN_LABELS,
  HOTEL_FOLIO_CATEGORY_LABELS,
  HOTEL_ID_TYPE_LABELS,
  HOTEL_LOYALTY_TIER_LABELS,
  HOTEL_PAYMENT_METHOD_LABELS,
  HOTEL_STAY_STATUS_LABELS,
  HOTEL_VIP_TIER_LABELS,
  type HotelBoardPlan,
  type HotelCompany,
  type HotelFolioCategory,
  type HotelFolioItem,
  type HotelGuest,
  type HotelIdType,
  type HotelPaymentMethod,
  type HotelPriceQuote,
  type HotelRoom,
  type HotelStay,
  type HotelStayHistoryEntry,
  type HotelStayStatus,
} from '../../../shared/hotel';
import {
  addDaysIsoDate,
  formatShortDateFr,
  STAY_STATUS_BADGE,
  todayIsoDate,
} from '../hotelUi';
import type { HotelStaysController } from './useHotelStaysController';

export function StayDetailModal({ ctrl }: { ctrl: HotelStaysController }) {
  const { t } = useTranslation();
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
    <>
      {/* Modal Détail Séjour / Folio / Paiements / Check-out */}
      {selectedStay && (
        <div className="fixed inset-0 z-50 flex items-center justify-center bg-black/50 p-4 overflow-y-auto">
          <div className="w-full max-w-3xl rounded-2xl border border-[var(--rm-border)] bg-[var(--rm-surface)] shadow-2xl my-6">
            <div className="flex flex-wrap items-center justify-between gap-2 px-5 py-4 border-b border-[var(--rm-border)]">
              <div>
                <div className="flex items-center gap-2">
                  <h3 className="text-sm font-extrabold text-[var(--rm-ink)]">
                    {t('stayDetailModal.folioTitle', { ref: selectedStay.reference })}
                  </h3>
                  <span
                    className={`rounded-md border px-2 py-0.5 text-[10px] font-bold ${STAY_STATUS_BADGE[selectedStay.status]}`}
                  >
                    {t(`hotelEnums.stayStatus.${selectedStay.status}`, {
                      defaultValue: HOTEL_STAY_STATUS_LABELS[selectedStay.status],
                    })}
                  </span>
                  {selectedStay.blacklistOverrideAt && (
                    <span
                      className="inline-flex items-center gap-1 rounded-md border border-rose-300 bg-rose-50 px-2 py-0.5 text-[10px] font-bold text-rose-700"
                      title={
                        selectedStay.blacklistOverrideReason ||
                        t('stayDetailModal.blacklistOverride')
                      }
                    >
                      <Ban className="w-2.5 h-2.5" /> {t('stayDetailModal.blacklistOverride')}
                    </span>
                  )}
                </div>
                <p className="text-xs text-[var(--rm-ink-muted)] mt-0.5">
                  {t('stayDetailModal.subtitle', {
                    guest: selectedStay.guestName,
                    room: selectedStay.roomNumber,
                    roomType: selectedStay.roomTypeName,
                    checkIn: formatShortDateFr(selectedStay.checkInDate),
                    checkOut: formatShortDateFr(selectedStay.checkOutDate),
                  })}
                </p>
              </div>
              <div className="flex flex-wrap items-center gap-2 no-print">
                <button
                  type="button"
                  onClick={() => void handleOpenHistory(selectedStay)}
                  className="inline-flex items-center gap-1 rounded-lg border border-[var(--rm-border)] px-2.5 py-1.5 text-xs font-semibold text-[var(--rm-ink)] hover:bg-[var(--rm-surface-soft)] cursor-pointer"
                >
                  <History className="w-3.5 h-3.5" />
                  <span>{t('stayDetailModal.history')}</span>
                </button>
                <button
                  type="button"
                  onClick={() => setMessageStay(selectedStay)}
                  className="inline-flex items-center gap-1 rounded-lg border border-[var(--rm-border)] px-2.5 py-1.5 text-xs font-semibold text-[var(--rm-ink)] hover:bg-[var(--rm-surface-soft)] cursor-pointer"
                >
                  <Mail className="w-3.5 h-3.5" />
                  <span>{t('stayDetailModal.message')}</span>
                </button>
                <button
                  type="button"
                  onClick={() => setInvoiceStayId(selectedStay.id)}
                  className="inline-flex items-center gap-1 rounded-lg bg-[#2E8A73] px-2.5 py-1.5 text-xs font-bold text-white hover:bg-[#23725E] cursor-pointer"
                >
                  <FileText className="w-3.5 h-3.5" />
                  <span>{t('stayDetailModal.invoicePdf')}</span>
                </button>
                <button
                  type="button"
                  onClick={() => window.print()}
                  className="inline-flex items-center gap-1 rounded-lg border border-[var(--rm-border)] px-2.5 py-1.5 text-xs font-semibold text-[var(--rm-ink)] hover:bg-[var(--rm-surface-soft)] cursor-pointer"
                >
                  <Printer className="w-3.5 h-3.5" />
                  <span>{t('stayDetailModal.print')}</span>
                </button>
                <button
                  type="button"
                  onClick={() => setSelectedStay(null)}
                  className="p-1 text-[var(--rm-ink-muted)] hover:text-[var(--rm-ink)] cursor-pointer"
                >
                  <X className="w-4 h-4" />
                </button>
              </div>
            </div>

            <div className="p-5 space-y-5 text-xs max-h-[80vh] overflow-y-auto">
              {/* Synthèse financière */}
              <div className="grid grid-cols-3 gap-3">
                <div className="rounded-xl border border-[var(--rm-border)] bg-[var(--rm-surface-soft)] p-3">
                  <p className="text-[11px] font-semibold text-[var(--rm-ink-muted)]">
                    {t('stayDetailModal.totalCharged')}
                  </p>
                  <p className="mt-1 text-base font-extrabold text-[var(--rm-ink)]">
                    {formatFcfa(selectedStay.totalChargesXof)}
                  </p>
                </div>
                <div className="rounded-xl border border-[var(--rm-border)] bg-[var(--rm-surface-soft)] p-3">
                  <p className="text-[11px] font-semibold text-[var(--rm-ink-muted)]">
                    {t('stayDetailModal.totalPaid')}
                  </p>
                  <p className="mt-1 text-base font-extrabold text-emerald-600 dark:text-emerald-400">
                    {formatFcfa(selectedStay.totalPaidXof)}
                  </p>
                </div>
                <div className="rounded-xl border border-[var(--rm-border)] bg-[var(--rm-surface-soft)] p-3">
                  <p className="text-[11px] font-semibold text-[var(--rm-ink-muted)]">
                    {t('stayDetailModal.balanceDue')}
                  </p>
                  <p
                    className={`mt-1 text-base font-extrabold ${
                      selectedStay.balanceDueXof > 0
                        ? 'text-[#1F6F5C] dark:text-[#56C0A6]'
                        : 'text-emerald-600 dark:text-emerald-400'
                    }`}
                  >
                    {formatFcfa(selectedStay.balanceDueXof)}
                  </p>
                </div>
              </div>

              {/* Décomposition tarifaire certifiée */}
              <div className="rounded-xl border border-[var(--rm-border)] bg-[var(--rm-surface-soft)]/70 p-3 space-y-1.5">
                <div className="text-[11px] font-extrabold text-[var(--rm-ink)]">
                  {t('stayDetailModal.certifiedPricing')}
                </div>
                <div className="grid grid-cols-2 sm:grid-cols-3 lg:grid-cols-6 gap-2 text-[11px] tabular-nums">
                  <div>
                    <span className="text-[var(--rm-ink-muted)] block">
                      {t('stayDetailModal.baseSubtotal')}
                    </span>
                    <strong>{formatFcfa(selectedStay.baseSubtotalXof ?? 0)}</strong>
                  </div>
                  <div>
                    <span className="text-[var(--rm-ink-muted)] block">
                      {t('stayDetailModal.surcharges')}
                    </span>
                    <strong>{formatFcfa(selectedStay.surchargeXof ?? 0)}</strong>
                  </div>
                  <div>
                    <span className="text-[var(--rm-ink-muted)] block">
                      {t('stayDetailModal.discounts')}
                    </span>
                    <strong className="text-emerald-600 dark:text-emerald-400">
                      -{formatFcfa(selectedStay.discountXof ?? 0)}
                    </strong>
                  </div>
                  <div>
                    <span className="text-[var(--rm-ink-muted)] block">
                      {t('stayDetailModal.roomTotal')}
                    </span>
                    <strong>{formatFcfa(selectedStay.roomTotalXof ?? 0)}</strong>
                  </div>
                  <div>
                    <span className="text-[var(--rm-ink-muted)] block">
                      {t('stayDetailModal.vatLabel', { rate: selectedStay.vatRatePercent ?? 18 })}
                    </span>
                    <strong>{formatFcfa(selectedStay.vatAmountXof ?? 0)}</strong>
                  </div>
                  <div>
                    <span className="text-[var(--rm-ink-muted)] block">
                      {t('stayDetailModal.cityTax')}
                    </span>
                    <strong>{formatFcfa(selectedStay.cityTaxTotalXof ?? 0)}</strong>
                  </div>
                </div>
                {selectedStay.cancellationReason && (
                  <p className="text-[11px] text-rose-700 dark:text-rose-300 pt-1 border-t border-[var(--rm-border)]">
                    {t('stayDetailModal.reasonLine', {
                      status: t(`hotelEnums.stayStatus.${selectedStay.status}`, {
                        defaultValue: HOTEL_STAY_STATUS_LABELS[selectedStay.status],
                      }),
                      reason: selectedStay.cancellationReason,
                    })}
                  </p>
                )}
              </div>

              {/* Actions rapides cycle de vie */}
              {canWrite && (selectedStay.status === 'RESERVED' || selectedStay.status === 'CHECKED_IN') && (
                <div className="flex flex-wrap items-center gap-2 no-print">
                  <button
                    type="button"
                    disabled={busy}
                    onClick={handleOpenEditStay}
                    className="inline-flex items-center gap-1.5 rounded-xl border border-[var(--rm-border)] bg-[var(--rm-surface)] px-3 py-2 font-bold text-[var(--rm-ink)] hover:bg-[var(--rm-surface-soft)] cursor-pointer"
                  >
                    <Edit3 className="w-3.5 h-3.5" />
                    <span>{t('stayDetailModal.editDatesRoom')}</span>
                  </button>
                  {selectedStay.status === 'RESERVED' && (
                    <>
                      <button
                        type="button"
                        disabled={busy}
                        onClick={() => void handleStayAction(selectedStay.id, 'check-in')}
                        className="inline-flex items-center gap-1.5 rounded-xl bg-[#2E8A73] px-4 py-2 font-bold text-white hover:bg-[#23725E] disabled:opacity-50 cursor-pointer"
                      >
                        <LogIn className="w-3.5 h-3.5" />
                        <span>{t('stayDetailModal.checkInBtn')}</span>
                      </button>
                      <button
                        type="button"
                        disabled={busy}
                        onClick={() => {
                          setCancelReason('');
                          setCancelModal({
                            action: 'no-show',
                            stayId: selectedStay.id,
                            reference: selectedStay.reference,
                          });
                        }}
                        className="inline-flex items-center gap-1.5 rounded-xl border border-amber-300 bg-amber-50 dark:bg-amber-950/30 px-3 py-2 font-bold text-amber-800 dark:text-amber-300 cursor-pointer"
                      >
                        <span>{t('stayDetailModal.noShowBtn')}</span>
                      </button>
                      <button
                        type="button"
                        disabled={busy}
                        onClick={() => {
                          setCancelReason('');
                          setCancelModal({
                            action: 'cancel',
                            stayId: selectedStay.id,
                            reference: selectedStay.reference,
                          });
                        }}
                        className="inline-flex items-center gap-1.5 rounded-xl border border-rose-300 bg-rose-50 dark:bg-rose-950/30 px-3 py-2 font-bold text-rose-700 dark:text-rose-300 cursor-pointer"
                      >
                        <Ban className="w-3.5 h-3.5" />
                        <span>{t('stayDetailModal.cancelBtn')}</span>
                      </button>
                    </>
                  )}
                  {selectedStay.status === 'CHECKED_IN' && (
                    <div className="flex flex-wrap items-center gap-3 w-full rounded-xl border border-[var(--rm-accent-border)] bg-[var(--rm-accent-soft)] p-3">
                      <button
                        type="button"
                        disabled={busy}
                        onClick={() => void handleCheckOut()}
                        className="inline-flex items-center gap-1.5 rounded-xl bg-[#1F6F5C] px-4 py-2 font-bold text-white hover:bg-[#185849] disabled:opacity-50 cursor-pointer"
                      >
                        <LogOut className="w-3.5 h-3.5" />
                        <span>{t('stayDetailModal.checkOutBtn')}</span>
                      </button>
                      {selectedStay.balanceDueXof > 0 && (
                        <label className="inline-flex items-center gap-2 font-semibold text-[var(--rm-ink)]">
                          <input
                            type="checkbox"
                            checked={allowPendingBalance}
                            onChange={(e) => setAllowPendingBalance(e.target.checked)}
                          />
                          <span>{t('stayDetailModal.allowPendingBalance')}</span>
                        </label>
                      )}
                    </div>
                  )}
                </div>
              )}

              {/* Séjour clôturé : lecture seule */}
              {(selectedStay.status === 'CHECKED_OUT' ||
                selectedStay.status === 'CANCELLED' ||
                selectedStay.status === 'NO_SHOW') && (
                <div className="flex items-center gap-2 rounded-xl border border-[var(--rm-border)] bg-[var(--rm-surface-soft)] px-3 py-2 text-[11px] font-semibold text-[var(--rm-ink-muted)] no-print">
                  <Lock className="w-3.5 h-3.5 shrink-0" />
                  <span>
                    {t('stayDetailModal.closedBanner', {
                      status: t(`hotelEnums.stayStatus.${selectedStay.status}`, {
                        defaultValue: HOTEL_STAY_STATUS_LABELS[selectedStay.status],
                      }),
                    })}
                  </span>
                </div>
              )}

              {/* Panneau inline d'édition dates / chambre */}
              {editStayOpen && (
                <form
                  onSubmit={handleUpdateStay}
                  className="rounded-xl border border-[#2E8A73]/40 bg-[#2E8A73]/5 p-3 space-y-3 no-print"
                >
                  <div className="flex items-center justify-between">
                    <span className="font-extrabold text-[var(--rm-ink)]">
                      {t('stayDetailModal.editStayTitle')}
                    </span>
                    <button
                      type="button"
                      onClick={() => setEditStayOpen(false)}
                      className="text-[var(--rm-ink-muted)] hover:text-[var(--rm-ink)] cursor-pointer"
                    >
                      <X className="w-4 h-4" />
                    </button>
                  </div>
                  <div className="grid grid-cols-1 sm:grid-cols-3 gap-2">
                    <select
                      required
                      value={editStayForm.roomId}
                      onChange={(e) => setEditStayForm({ ...editStayForm, roomId: e.target.value })}
                      className="rounded-xl border border-[var(--rm-border)] bg-[var(--rm-surface)] px-2.5 py-2 text-[var(--rm-ink)]"
                    >
                      {rooms.map((r) => (
                        <option key={r.id} value={r.id}>
                          {t('stayDetailModal.roomOption', {
                            number: r.number,
                            roomType: r.roomTypeName,
                          })}
                        </option>
                      ))}
                    </select>
                    <input
                      required
                      type="date"
                      value={editStayForm.checkInDate}
                      onChange={(e) =>
                        setEditStayForm({ ...editStayForm, checkInDate: e.target.value })
                      }
                      className="rounded-xl border border-[var(--rm-border)] bg-[var(--rm-surface)] px-2.5 py-2 text-[var(--rm-ink)]"
                    />
                    <input
                      required
                      type="date"
                      value={editStayForm.checkOutDate}
                      onChange={(e) =>
                        setEditStayForm({ ...editStayForm, checkOutDate: e.target.value })
                      }
                      className="rounded-xl border border-[var(--rm-border)] bg-[var(--rm-surface)] px-2.5 py-2 text-[var(--rm-ink)]"
                    />
                  </div>
                  <div className="grid grid-cols-1 sm:grid-cols-2 gap-2">
                    <select
                      value={editStayForm.guestId}
                      onChange={(e) =>
                        setEditStayForm({
                          ...editStayForm,
                          guestId: e.target.value,
                          allowBlacklistedOverride: false,
                          blacklistOverrideReason: '',
                        })
                      }
                      className="rounded-xl border border-[var(--rm-border)] bg-[var(--rm-surface)] px-2.5 py-2 text-[var(--rm-ink)]"
                    >
                      <option value="">{t('stayDetailModal.noCrmGuest')}</option>
                      {guests.map((g) => (
                        <option key={g.id} value={g.id}>
                          {g.fullName}{' '}
                          {g.blacklisted ? t('stayDetailModal.blacklistedTag') : ''}
                        </option>
                      ))}
                    </select>
                    <select
                      value={editStayForm.companyId}
                      onChange={(e) =>
                        setEditStayForm({
                          ...editStayForm,
                          companyId: e.target.value,
                          allowCreditLimitOverride: false,
                          creditLimitOverrideReason: '',
                        })
                      }
                      className="rounded-xl border border-[var(--rm-border)] bg-[var(--rm-surface)] px-2.5 py-2 text-[var(--rm-ink)]"
                    >
                      <option value="">{t('stayDetailModal.individualRate')}</option>
                      {companies.map((c) => (
                        <option key={c.id} value={c.id}>
                          {c.name}
                        </option>
                      ))}
                    </select>
                  </div>
                  {editSelectedGuest?.blacklisted && canManage && (
                    <div className="rounded-lg border border-rose-300 bg-rose-50 dark:bg-rose-950/30 p-2 space-y-1.5 text-rose-800 dark:text-rose-200">
                      <label className="inline-flex items-center gap-1.5 font-bold">
                        <input
                          type="checkbox"
                          checked={editStayForm.allowBlacklistedOverride}
                          onChange={(e) =>
                            setEditStayForm({
                              ...editStayForm,
                              allowBlacklistedOverride: e.target.checked,
                            })
                          }
                          className="accent-rose-600"
                        />
                        {t('stayDetailModal.blacklistOverrideFor', {
                          name: editSelectedGuest.fullName,
                        })}
                      </label>
                      {editStayForm.allowBlacklistedOverride && (
                        <input
                          required
                          type="text"
                          placeholder={t('stayDetailModal.overrideReasonPlaceholder')}
                          value={editStayForm.blacklistOverrideReason}
                          onChange={(e) =>
                            setEditStayForm({
                              ...editStayForm,
                              blacklistOverrideReason: e.target.value,
                            })
                          }
                          className="w-full rounded-lg border border-rose-300 bg-[var(--rm-surface)] px-2 py-1 text-[var(--rm-ink)]"
                        />
                      )}
                    </div>
                  )}
                  <div className="flex justify-end gap-2">
                    <button
                      type="button"
                      onClick={() => setEditStayOpen(false)}
                      className="rounded-xl border border-[var(--rm-border)] px-3 py-1.5 font-semibold text-[var(--rm-ink)] cursor-pointer"
                    >
                      {t('stayDetailModal.cancelBtn')}
                    </button>
                    <button
                      type="submit"
                      disabled={busy}
                      className="rounded-xl bg-[#1F6F5C] px-4 py-1.5 font-bold text-white cursor-pointer"
                    >
                      {t('stayDetailModal.save')}
                    </button>
                  </div>
                </form>
              )}

              {/* Prestations du folio */}
              <div className="space-y-2.5">
                <h4 className="font-extrabold text-[var(--rm-ink)]">
                  {t('stayDetailModal.servicesTitle')}
                </h4>
                <div className="rounded-xl border border-[var(--rm-border)] overflow-hidden">
                  <table className="w-full text-left">
                    <thead className="bg-[var(--rm-surface-soft)] text-[var(--rm-ink-muted)] border-b border-[var(--rm-border)]">
                      <tr>
                        <th className="px-3 py-2 font-bold">{t('stayDetailModal.colCategory')}</th>
                        <th className="px-3 py-2 font-bold">{t('stayDetailModal.colDescription')}</th>
                        <th className="px-3 py-2 font-bold text-right">{t('stayDetailModal.colQty')}</th>
                        <th className="px-3 py-2 font-bold text-right">{t('stayDetailModal.colUnitPrice')}</th>
                        <th className="px-3 py-2 font-bold text-right">{t('stayDetailModal.colTotal')}</th>
                        {canWrite && selectedStay.status !== 'CHECKED_OUT' && (
                          <th className="px-3 py-2 w-10 no-print" />
                        )}
                      </tr>
                    </thead>
                    <tbody className="divide-y divide-[var(--rm-border)]">
                      {(selectedStay.folioItems || []).map((item) => (
                        <tr key={item.id}>
                          <td className="px-3 py-2 font-semibold text-[var(--rm-ink-muted)]">
                            {t(`hotelEnums.folioCategory.${item.category}`, {
                              defaultValue: HOTEL_FOLIO_CATEGORY_LABELS[item.category],
                            })}
                          </td>
                          <td className="px-3 py-2 text-[var(--rm-ink)]">
                            <div className="flex flex-wrap items-center gap-1.5">
                              <span>{item.description}</span>
                              {isSafeSignatureDataUrl(item.signatureDataUrl) && (
                                <button
                                  type="button"
                                  onClick={() => setViewingSignatureItem(item)}
                                  className="inline-flex items-center gap-1 rounded bg-[#2E8A73]/12 px-1.5 py-0.5 text-[10px] font-bold text-[#1B5B4B] dark:text-[#5EEAD4] hover:bg-[#2E8A73]/20 cursor-pointer no-print"
                                >
                                  <PenLine className="w-2.5 h-2.5" />
                                  <span>{t('stayDetailModal.signed')}</span>
                                </button>
                              )}
                            </div>
                          </td>
                          <td className="px-3 py-2 text-right">{item.quantity}</td>
                          <td className="px-3 py-2 text-right">{formatFcfa(item.unitPriceXof)}</td>
                          <td className="px-3 py-2 text-right font-bold text-[var(--rm-ink)]">
                            {formatFcfa(item.totalXof)}
                          </td>
                          {canWrite && selectedStay.status !== 'CHECKED_OUT' && (
                            <td className="px-3 py-2 text-right no-print">
                              {item.category !== 'ROOM_NIGHT' && (
                                <button
                                  type="button"
                                  onClick={() =>
                                    setConfirmDeleteFolioItem({
                                      id: item.id,
                                      description: item.description,
                                    })
                                  }
                                  className="text-rose-500 hover:text-rose-700 cursor-pointer"
                                  aria-label={t('stayDetailModal.deleteLineAria')}
                                >
                                  <Trash2 className="w-3.5 h-3.5" />
                                </button>
                              )}
                            </td>
                          )}
                        </tr>
                      ))}
                    </tbody>
                  </table>
                </div>

                {canWrite &&
                  (selectedStay.status === 'RESERVED' ||
                    selectedStay.status === 'CHECKED_IN') && (
                    <form
                      onSubmit={handleAddFolio}
                      className="grid grid-cols-1 sm:grid-cols-12 gap-2 pt-1 no-print"
                    >
                      <select
                        value={folioForm.category}
                        onChange={(e) =>
                          setFolioForm({
                            ...folioForm,
                            category: e.target.value as HotelFolioCategory,
                          })
                        }
                        className="sm:col-span-3 rounded-xl border border-[var(--rm-border)] bg-[var(--rm-surface-soft)] px-2.5 py-2 text-[var(--rm-ink)]"
                      >
                        {(
                          [
                            'ROOM_SERVICE',
                            'BREAKFAST',
                            'MINIBAR',
                            'LAUNDRY',
                            'PARKING',
                            'OTHER',
                          ] as HotelFolioCategory[]
                        ).map((cat) => (
                          <option key={cat} value={cat}>
                            {t(`hotelEnums.folioCategory.${cat}`, {
                              defaultValue: HOTEL_FOLIO_CATEGORY_LABELS[cat],
                            })}
                          </option>
                        ))}
                      </select>
                      <input
                        required
                        type="text"
                        placeholder={t('stayDetailModal.extraPlaceholder')}
                        value={folioForm.description}
                        onChange={(e) =>
                          setFolioForm({ ...folioForm, description: e.target.value })
                        }
                        className="sm:col-span-4 rounded-xl border border-[var(--rm-border)] bg-[var(--rm-surface-soft)] px-2.5 py-2 text-[var(--rm-ink)]"
                      />
                      <input
                        min={1}
                        type="number"
                        value={folioForm.quantity}
                        onChange={(e) =>
                          setFolioForm({
                            ...folioForm,
                            quantity: Number(e.target.value),
                          })
                        }
                        className="sm:col-span-1 rounded-xl border border-[var(--rm-border)] bg-[var(--rm-surface-soft)] px-2 py-2 text-[var(--rm-ink)]"
                      />
                      <input
                        min={0}
                        type="number"
                        value={folioForm.unitPriceXof}
                        onChange={(e) =>
                          setFolioForm({
                            ...folioForm,
                            unitPriceXof: Number(e.target.value),
                          })
                        }
                        className="sm:col-span-2 rounded-xl border border-[var(--rm-border)] bg-[var(--rm-surface-soft)] px-2.5 py-2 text-[var(--rm-ink)]"
                      />
                      <button
                        type="submit"
                        disabled={busy}
                        className="sm:col-span-2 rounded-xl bg-[#1D2623] dark:bg-[#1F6F5C] px-3 py-2 font-bold text-white cursor-pointer"
                      >
                        {t('stayDetailModal.addExtraBtn')}
                      </button>
                    </form>
                  )}

                {canWrite &&
                  (selectedStay.status === 'RESERVED' ||
                    selectedStay.status === 'CHECKED_IN') && (
                    <form
                      onSubmit={handleSendRestaurantOrder}
                      className="rounded-xl border border-[var(--rm-accent-border)] bg-[var(--rm-accent-soft)] p-3 space-y-2 no-print"
                    >
                      <div className="text-[11px] font-extrabold text-orange-700 dark:text-orange-400">
                        {t('stayDetailModal.restoOrderTitle', {
                          room: selectedStay.roomNumber || '?',
                        })}
                      </div>
                      <div className="grid grid-cols-1 sm:grid-cols-12 gap-2">
                        <select
                          value={restoOrderForm.category}
                          onChange={(e) =>
                            setRestoOrderForm({
                              ...restoOrderForm,
                              category: e.target.value as 'ROOM_SERVICE' | 'BREAKFAST' | 'MINIBAR' | 'OTHER',
                            })
                          }
                          className="sm:col-span-3 rounded-xl border border-[var(--rm-border)] bg-[var(--rm-surface)] px-2.5 py-2 text-[var(--rm-ink)]"
                        >
                          <option value="ROOM_SERVICE">{t('stayDetailModal.restoRoomService')}</option>
                          <option value="BREAKFAST">{t('stayDetailModal.restoBreakfast')}</option>
                          <option value="MINIBAR">{t('stayDetailModal.restoMinibar')}</option>
                          <option value="OTHER">{t('stayDetailModal.restoOther')}</option>
                        </select>
                        <input
                          required
                          type="text"
                          placeholder={t('stayDetailModal.restoItemPlaceholder')}
                          value={restoOrderForm.description}
                          onChange={(e) =>
                            setRestoOrderForm({ ...restoOrderForm, description: e.target.value })
                          }
                          className="sm:col-span-4 rounded-xl border border-[var(--rm-border)] bg-[var(--rm-surface)] px-2.5 py-2 text-[var(--rm-ink)]"
                        />
                        <input
                          min={1}
                          type="number"
                          value={restoOrderForm.quantity}
                          onChange={(e) =>
                            setRestoOrderForm({
                              ...restoOrderForm,
                              quantity: Number(e.target.value),
                            })
                          }
                          className="sm:col-span-1 rounded-xl border border-[var(--rm-border)] bg-[var(--rm-surface)] px-2 py-2 text-[var(--rm-ink)]"
                        />
                        <input
                          min={1}
                          type="number"
                          value={restoOrderForm.unitPriceXof}
                          onChange={(e) =>
                            setRestoOrderForm({
                              ...restoOrderForm,
                              unitPriceXof: Number(e.target.value),
                            })
                          }
                          className="sm:col-span-2 rounded-xl border border-[var(--rm-border)] bg-[var(--rm-surface)] px-2.5 py-2 text-[var(--rm-ink)]"
                        />
                        <button
                          type="submit"
                          disabled={busy}
                          className="sm:col-span-2 rounded-xl bg-[#1F6F5C] px-3 py-2 font-bold text-white cursor-pointer"
                        >
                          {t('stayDetailModal.sendBtn')}
                        </button>
                      </div>
                    </form>
                  )}
              </div>

              {/* Paiements */}
              <div className="space-y-2.5">
                <h4 className="font-extrabold text-[var(--rm-ink)]">
                  {t('stayDetailModal.paymentsHistoryTitle')}
                </h4>
                {(selectedStay.payments || []).length > 0 ? (
                  <div className="space-y-1.5">
                    {(selectedStay.payments || []).map((pay) => (
                      <div
                        key={pay.id}
                        className="flex items-center justify-between rounded-xl border border-[var(--rm-border)] bg-[var(--rm-surface-soft)] px-3 py-2"
                      >
                        <div className="flex items-center gap-2">
                          <CheckCircle2 className="w-3.5 h-3.5 text-emerald-500" />
                          <span className="font-bold text-[var(--rm-ink)]">
                            {t(`hotelEnums.paymentMethod.${pay.method}`, {
                              defaultValue: HOTEL_PAYMENT_METHOD_LABELS[pay.method],
                            })}
                          </span>
                          {pay.reference && (
                            <span className="font-mono text-[11px] text-[var(--rm-ink-muted)]">
                              ({pay.reference})
                            </span>
                          )}
                        </div>
                        <span className="font-extrabold text-emerald-600 dark:text-emerald-400">
                          {formatFcfa(pay.amountXof)}
                        </span>
                      </div>
                    ))}
                  </div>
                ) : (
                  <p className="text-[var(--rm-ink-muted)]">
                    {t('stayDetailModal.noPayments')}
                  </p>
                )}

                {canWrite && selectedStay.balanceDueXof > 0 && (
                  <form
                    onSubmit={handleAddPayment}
                    className="grid grid-cols-1 sm:grid-cols-12 gap-2 pt-1 no-print"
                  >
                    <input
                      required
                      min={1}
                      type="number"
                      value={paymentForm.amountXof}
                      onChange={(e) =>
                        setPaymentForm({
                          ...paymentForm,
                          amountXof: Number(e.target.value),
                        })
                      }
                      placeholder={t('stayDetailModal.amountPlaceholder')}
                      className="sm:col-span-3 rounded-xl border border-[var(--rm-border)] bg-[var(--rm-surface-soft)] px-2.5 py-2 text-[var(--rm-ink)]"
                    />
                    <select
                      value={paymentForm.method}
                      onChange={(e) =>
                        setPaymentForm({
                          ...paymentForm,
                          method: e.target.value as HotelPaymentMethod,
                        })
                      }
                      className="sm:col-span-3 rounded-xl border border-[var(--rm-border)] bg-[var(--rm-surface-soft)] px-2.5 py-2 text-[var(--rm-ink)]"
                    >
                      {(Object.keys(HOTEL_PAYMENT_METHOD_LABELS) as HotelPaymentMethod[]).map(
                        (m) => (
                          <option key={m} value={m}>
                            {t(`hotelEnums.paymentMethod.${m}`, {
                              defaultValue: HOTEL_PAYMENT_METHOD_LABELS[m],
                            })}
                          </option>
                        ),
                      )}
                    </select>
                    <input
                      type="text"
                      placeholder={t('stayDetailModal.paymentRefPlaceholder')}
                      value={paymentForm.reference}
                      onChange={(e) =>
                        setPaymentForm({ ...paymentForm, reference: e.target.value })
                      }
                      className="sm:col-span-3 rounded-xl border border-[var(--rm-border)] bg-[var(--rm-surface-soft)] px-2.5 py-2 text-[var(--rm-ink)]"
                    />
                    <button
                      type="submit"
                      disabled={busy}
                      className="sm:col-span-3 inline-flex items-center justify-center gap-1 rounded-xl bg-emerald-600 px-3 py-2 font-bold text-white hover:bg-emerald-700 cursor-pointer"
                    >
                      <CreditCard className="w-3.5 h-3.5" />
                      <span>{t('stayDetailModal.collectBtn')}</span>
                    </button>
                  </form>
                )}
              </div>
            </div>
          </div>
        </div>
      )}
    </>
  );
}
