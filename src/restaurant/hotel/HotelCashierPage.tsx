import React, { useCallback, useEffect, useMemo, useState } from 'react';
import { Link, useSearchParams } from 'react-router-dom';
import { useTranslation } from 'react-i18next';
import {
  Banknote,
  BedDouble,
  CheckCircle2,
  Coffee,
  CreditCard,
  FileText,
  LogIn,
  LogOut,
  Mail,
  PenLine,
  Plus,
  Printer,
  Receipt,
  RefreshCw,
  Search,
  Shirt,
  Smartphone,
  Trash2,
  UtensilsCrossed,
  Wallet,
  X,
} from 'lucide-react';
import {
  isSafeSignatureDataUrl,
  SignaturePad,
  SignatureViewerModal,
} from '../../components/SignaturePad';
import { RestaurantLayout } from '../RestaurantLayout';
import { useAuth } from '../../app/providers/AuthProvider';
import { useToast } from '../../components/Toast';
import { ConfirmDialog } from '../../components/ConfirmDialog';
import { apiFetch } from '../../services/api';
import {
  formatFcfa,
  parseIntInput,
  preventDecimalKeyDown,
} from '../../utils/format';
import {
  HOTEL_BOARD_PLAN_LABELS,
  HOTEL_FOLIO_CATEGORY_LABELS,
  HOTEL_PAYMENT_METHOD_LABELS,
  HOTEL_STAY_STATUS_LABELS,
  type HotelCashSession,
  type HotelFolioCategory,
  type HotelFolioItem,
  type HotelPaymentMethod,
  type HotelStay,
} from '../../shared/hotel';
import { formatShortDateFr, STAY_STATUS_BADGE, todayIsoDate } from './hotelUi';
import { HotelInvoiceModal, HotelStayMessagesModal } from './HotelStaysTools';
import {
  PAYMENT_METHODS,
  QUICK_CASH_DENOMINATIONS,
  QUICK_EXTRAS,
  type FolioTab,
  type StayFilterTab,
} from './cashier/cashierConstants';
import { useHotelCashierController } from './cashier/useHotelCashierController';

export function HotelCashierPage() {
  const { t, i18n } = useTranslation();
  const numLocale = i18n.language.startsWith('en') ? 'en-US' : 'fr-FR';
  const {
    canWrite,
    canManageCash,
    stays,
    workspace,
    loading,
    busy,
    filterTab,
    setFilterTab,
    search,
    setSearch,
    selectedStayId,
    setSelectedStayId,
    selectedStay,
    folioTab,
    setFolioTab,
    pendingChargeOrder,
    setPendingChargeOrder,
    confirmDeleteFolioItem,
    setConfirmDeleteFolioItem,
    chargeSignatureUrl,
    setChargeSignatureUrl,
    chargeSignerName,
    setChargeSignerName,
    viewingSignatureItem,
    setViewingSignatureItem,
    extraForm,
    setExtraForm,
    restoForm,
    setRestoForm,
    payAmountXof,
    setPayAmountXof,
    payMethod,
    setPayMethod,
    cashTenderedXof,
    setCashTenderedXof,
    payRef,
    setPayRef,
    allowPendingBalance,
    setAllowPendingBalance,
    invoiceStayId,
    setInvoiceStayId,
    messageStay,
    setMessageStay,
    cashDrawerOpen,
    setCashDrawerOpen,
    openingFloatXof,
    setOpeningFloatXof,
    countedCashXof,
    setCountedCashXof,
    shiftNotes,
    setShiftNotes,
    loadAll,
    handleRealtime,
    filteredStays,
    stats,
    cashChangeXof,
    isWritableStay,
    handleAddQuickExtra,
    handleAddCustomExtra,
    handleDeleteFolioItem,
    openChargeSignatureModal,
    handleChargeRestaurantOrder,
    handleSendRoomService,
    handleRecordPayment,
    handlePayAndCheckOut,
    handleQuickCheckIn,
    handleOpenCashSession,
    handleCloseCashSession,
    openSession,
    shiftVariancePreview,
  } = useHotelCashierController();

  return (
    <RestaurantLayout
      title={t('hotelCashier.pageTitle')}
      onRealtimeEvent={handleRealtime}
      actions={
        <div className="flex flex-wrap items-center gap-2">
          <button
            type="button"
            onClick={() => {
              if (openSession) setCountedCashXof(openSession.expectedCashXof);
              setCashDrawerOpen(true);
            }}
            data-testid="hotel-cash-drawer-btn"
            className={`inline-flex items-center gap-2 rounded-xl border px-3 py-2 text-xs font-bold cursor-pointer transition-colors ${
              openSession
                ? 'border-emerald-300 bg-emerald-50 text-emerald-800 dark:border-emerald-500/40 dark:bg-emerald-950/30 dark:text-emerald-300'
                : 'border-amber-300 bg-amber-50 text-amber-800 dark:border-amber-500/40 dark:bg-amber-950/30 dark:text-amber-300'
            }`}
          >
            <Wallet className="w-3.5 h-3.5" />
            <span className="tabular-nums">
              {openSession
                ? t('hotelCashier.cashOpenBtn', { amount: formatFcfa(openSession.expectedCashXof) })
                : t('hotelCashier.cashClosedBtn')}
            </span>
          </button>
          <button
            type="button"
            onClick={() => window.print()}
            data-testid="hotel-cashier-print-btn"
            className="inline-flex items-center gap-1.5 h-8 rounded-lg border border-[var(--rm-border)] bg-[var(--rm-canvas)] px-3 text-xs font-medium text-[var(--rm-ink)] hover:bg-[var(--rm-surface-hover)] cursor-pointer whitespace-nowrap no-print"
          >
            <Printer className="w-3.5 h-3.5" />
            <span className="hidden sm:inline">{t('hotelCashier.print')}</span>
          </button>
          <button
            type="button"
            onClick={() => void loadAll()}
            className="inline-flex items-center gap-1.5 h-8 rounded-lg border border-[var(--rm-border)] bg-[var(--rm-canvas)] px-3 text-xs font-medium text-[var(--rm-ink)] hover:bg-[var(--rm-surface-hover)] cursor-pointer whitespace-nowrap no-print"
          >
            <RefreshCw className={`w-3.5 h-3.5 ${loading ? 'animate-spin' : ''}`} />
            <span className="hidden sm:inline">{t('hotelCashier.refresh')}</span>
          </button>
          {canWrite && (
            <Link
              to="/app/hotel/stays?new=1"
              className="inline-flex items-center gap-1.5 rounded-xl bg-[#1F6F5C] px-3.5 py-2 text-xs font-bold text-white hover:bg-[#185849]"
            >
              <Plus className="w-3.5 h-3.5" />
              <span>{t('hotelCashier.newStay')}</span>
            </Link>
          )}
        </div>
      }
    >
      <div className="space-y-4">
        {/* Compact operational KPI bar */}
        <div className="grid grid-cols-2 lg:grid-cols-4 gap-3">
          <div className="rounded-xl border border-[var(--rm-border)] bg-[var(--rm-surface)] px-4 py-3">
            <p className="text-[11px] font-semibold text-[var(--rm-ink-muted)]">
              {t('hotelCashier.kpiOccupied')}
            </p>
            <p className="mt-0.5 text-xl font-extrabold text-[var(--rm-ink)] tabular-nums">
              {stats.occupiedCount}
            </p>
          </div>
          <div className="rounded-xl border border-[var(--rm-border)] bg-[var(--rm-surface)] px-4 py-3">
            <p className="text-[11px] font-semibold text-[var(--rm-ink-muted)]">
              {t('hotelCashier.kpiDepartures')}
            </p>
            <p className="mt-0.5 text-xl font-extrabold text-[#1F6F5C] dark:text-[#56C0A6] tabular-nums">
              {stats.departuresCount}
            </p>
          </div>
          <div className="rounded-xl border border-[var(--rm-border)] bg-[var(--rm-surface)] px-4 py-3">
            <p className="text-[11px] font-semibold text-[var(--rm-ink-muted)]">
              {t('hotelCashier.kpiUnpaid', { count: stats.unpaidCount })}
            </p>
            <p className="mt-0.5 text-xl font-extrabold text-[#1D2623] dark:text-white tabular-nums">
              {formatFcfa(stats.unpaidTotalXof)}
            </p>
          </div>
          <div className="rounded-xl border border-[var(--rm-border)] bg-[var(--rm-surface)] px-4 py-3">
            <p className="text-[11px] font-semibold text-[var(--rm-ink-muted)]">
              {t('hotelCashier.kpiRestoPending')}
            </p>
            <p className="mt-0.5 text-xl font-extrabold text-[#2E8A73] dark:text-[#56C0A6] tabular-nums">
              {workspace?.openRestaurantOrders.length ?? 0}
            </p>
          </div>
        </div>

        {/* Unified 3-column POS / PMS Cashier Workspace */}
        <div className="grid grid-cols-1 xl:grid-cols-12 gap-4 items-start">
          {/* Column 1: Stay / Room Selector */}
          <aside className="xl:col-span-3 rounded-2xl border border-[var(--rm-border)] bg-[var(--rm-surface)] p-3.5 space-y-3">
            <div className="relative">
              <Search className="w-3.5 h-3.5 text-[var(--rm-ink-muted)] absolute left-3 top-1/2 -translate-y-1/2" />
              <input
                type="text"
                value={search}
                onChange={(e) => setSearch(e.target.value)}
                placeholder={t('hotelCashier.searchPlaceholder')}
                className="w-full rounded-xl border border-[var(--rm-border)] bg-[var(--rm-surface-soft)] pl-8 pr-3 py-2 text-xs text-[var(--rm-ink)] outline-none focus:border-[#2E8A73]"
              />
            </div>

            <div className="flex flex-wrap gap-1">
              {(
                ['CHECKED_IN', 'DEPARTURES', 'UNPAID', 'RESERVED', 'ALL'] as const
              ).map((tabId) => (
                <button
                  key={tabId}
                  type="button"
                  onClick={() => setFilterTab(tabId)}
                  className={`rounded-lg px-2.5 py-1 text-[11px] font-bold cursor-pointer transition-colors ${
                    filterTab === tabId
                      ? 'bg-[#1D2623] text-white dark:bg-[#1F6F5C]'
                      : 'bg-[var(--rm-surface-soft)] text-[var(--rm-ink-muted)] hover:text-[var(--rm-ink)]'
                  }`}
                >
                  {t(`hotelCashier.filters.${tabId}`)}
                </button>
              ))}
            </div>

            <div className="space-y-2 max-h-[62vh] overflow-y-auto pr-0.5">
              {filteredStays.length > 0 ? (
                filteredStays.map((stay) => {
                  const active = stay.id === selectedStayId;
                  return (
                    <button
                      key={stay.id}
                      type="button"
                      onClick={() => setSelectedStayId(stay.id)}
                      data-testid={`cashier-stay-${stay.reference}`}
                      className={`w-full text-left rounded-xl border p-3 transition-colors cursor-pointer ${
                        active
                          ? 'border-[#2E8A73] bg-[#2E8A73]/8 ring-1 ring-[#2E8A73]/30'
                          : 'border-[var(--rm-border)] bg-[var(--rm-surface-soft)] hover:border-[#2E8A73]/50'
                      }`}
                    >
                      <div className="flex items-start justify-between gap-2">
                        <div className="min-w-0">
                          <p className="text-sm font-extrabold text-[var(--rm-ink)]">
                            {t('hotelCashier.roomShort', { number: stay.roomNumber || '—' })}
                          </p>
                          <p className="text-xs font-semibold text-[var(--rm-ink)] truncate">
                            {stay.guestName}
                          </p>
                        </div>
                        <span
                          className={`rounded border px-1.5 py-0.5 text-[10px] font-bold shrink-0 ${STAY_STATUS_BADGE[stay.status]}`}
                        >
                          {t(`hotelEnums.stayStatus.${stay.status}`, { defaultValue: HOTEL_STAY_STATUS_LABELS[stay.status] })}
                        </span>
                      </div>
                      <div className="mt-2 pt-2 border-t border-[var(--rm-border)] flex items-center justify-between gap-2 text-[11px] tabular-nums">
                        <span className="text-[var(--rm-ink-muted)] truncate">
                          {formatShortDateFr(stay.checkInDate)} → {formatShortDateFr(stay.checkOutDate)}
                        </span>
                        <span
                          className={`font-extrabold shrink-0 ${
                            stay.balanceDueXof > 0
                              ? 'text-[#1F6F5C] dark:text-[#56C0A6]'
                              : 'text-emerald-600 dark:text-emerald-400'
                          }`}
                        >
                          {stay.balanceDueXof > 0
                            ? formatFcfa(stay.balanceDueXof)
                            : t('hotelCashier.settled')}
                        </span>
                      </div>
                    </button>
                  );
                })
              ) : (
                <div className="rounded-xl border border-dashed border-[var(--rm-border)] p-6 text-center text-xs text-[var(--rm-ink-muted)]">
                  {t('hotelCashier.noStayInView')}
                </div>
              )}
            </div>
          </aside>

          {/* Column 2: Folio Details, Quick Extras & Restaurant Room Charge */}
          <section className="xl:col-span-5 rounded-2xl border border-[var(--rm-border)] bg-[var(--rm-surface)] overflow-hidden">
            {!selectedStay ? (
              <div className="p-12 text-center space-y-2">
                <BedDouble className="w-8 h-8 mx-auto text-[var(--rm-ink-muted)]" />
                <p className="text-sm font-bold text-[var(--rm-ink)]">
                  {t('hotelCashier.selectStayTitle')}
                </p>
                <p className="text-xs text-[var(--rm-ink-muted)]">
                  {t('hotelCashier.selectStayDesc')}
                </p>
              </div>
            ) : (
              <div>
                {/* Room header */}
                <div className="px-5 py-4 border-b border-[var(--rm-border)] bg-[var(--rm-surface-soft)] flex flex-wrap items-start justify-between gap-3">
                  <div className="min-w-0">
                    <div className="flex flex-wrap items-center gap-2">
                      <h2 className="text-base font-extrabold text-[var(--rm-ink)]">
                        {t('hotelCashier.roomHeaderTitle', { number: selectedStay.roomNumber || '—', guest: selectedStay.guestName })}
                      </h2>
                      <span
                        className={`rounded border px-2 py-0.5 text-[10px] font-bold ${STAY_STATUS_BADGE[selectedStay.status]}`}
                      >
                        {t(`hotelEnums.stayStatus.${selectedStay.status}`, { defaultValue: HOTEL_STAY_STATUS_LABELS[selectedStay.status] })}
                      </span>
                    </div>
                    <p className="mt-1 text-xs text-[var(--rm-ink-muted)] tabular-nums">
                      {selectedStay.reference} · {selectedStay.roomTypeName} ·{' '}
                      {formatShortDateFr(selectedStay.checkInDate)} →{' '}
                      {formatShortDateFr(selectedStay.checkOutDate)} ({t('hotelCashier.nightCount', { count: selectedStay.nightsCount })}) ·{' '}
                      {selectedStay.boardPlan
                        ? t(`hotelEnums.boardPlan.${selectedStay.boardPlan}`, {
                            defaultValue: HOTEL_BOARD_PLAN_LABELS[selectedStay.boardPlan],
                          })
                        : '—'}
                    </p>
                  </div>
                  <div className="flex flex-wrap items-center gap-1.5">
                    {canWrite && selectedStay.status === 'RESERVED' && (
                      <button
                        type="button"
                        disabled={busy}
                        onClick={() => void handleQuickCheckIn()}
                        className="inline-flex items-center gap-1 rounded-lg bg-[#2E8A73] px-2.5 py-1.5 text-xs font-bold text-white hover:bg-[#23725E] cursor-pointer"
                      >
                        <LogIn className="w-3.5 h-3.5" />
                        <span>{t('hotelCashier.checkIn')}</span>
                      </button>
                    )}
                    <button
                      type="button"
                      onClick={() => setMessageStay(selectedStay)}
                      className="inline-flex items-center gap-1 rounded-lg border border-[var(--rm-border)] bg-[var(--rm-surface)] px-2.5 py-1.5 text-xs font-semibold text-[var(--rm-ink)] cursor-pointer"
                    >
                      <Mail className="w-3.5 h-3.5" />
                      <span>{t('hotelCashier.receipt')}</span>
                    </button>
                    <button
                      type="button"
                      onClick={() => setInvoiceStayId(selectedStay.id)}
                      className="inline-flex items-center gap-1 rounded-lg bg-[#1D2623] px-2.5 py-1.5 text-xs font-bold text-white dark:bg-[#2E8A73] cursor-pointer"
                    >
                      <FileText className="w-3.5 h-3.5" />
                      <span>{t('hotelCashier.invoicePdf')}</span>
                    </button>
                  </div>
                </div>

                {/* Sub-tabs */}
                <div className="flex border-b border-[var(--rm-border)] px-4 gap-2 bg-[var(--rm-surface)]">
                  {(
                    [
                      { id: 'folio', label: t('hotelCashier.subTabFolio', { count: selectedStay.folioItems?.length || 0 }), icon: Receipt },
                      { id: 'extras', label: t('hotelCashier.subTabExtras'), icon: Plus },
                      {
                        id: 'restaurant',
                        label: t('hotelCashier.subTabRestaurant', { count: workspace?.openRestaurantOrders.length || 0 }),
                        icon: UtensilsCrossed,
                      },
                    ] as const
                  ).map((subTab) => {
                    const Icon = subTab.icon;
                    const active = folioTab === subTab.id;
                    return (
                      <button
                        key={subTab.id}
                        type="button"
                        onClick={() => setFolioTab(subTab.id)}
                        className={`inline-flex items-center gap-1.5 py-3 px-2 text-xs font-bold border-b-2 transition-colors cursor-pointer whitespace-nowrap ${
                          active
                            ? 'border-[#1F6F5C] text-[#1F6F5C] dark:text-[#56C0A6]'
                            : 'border-transparent text-[var(--rm-ink-muted)] hover:text-[var(--rm-ink)]'
                        }`}
                      >
                        <Icon className="w-3.5 h-3.5" />
                        <span>{subTab.label}</span>
                      </button>
                    );
                  })}
                </div>

                <div className="p-4 text-xs">
                  {folioTab === 'folio' && (
                    <div className="space-y-3">
                      <div className="rounded-xl border border-[var(--rm-border)] overflow-x-auto">
                        <table className="w-full text-left">
                          <thead className="bg-[var(--rm-surface-soft)] text-[var(--rm-ink-muted)] border-b border-[var(--rm-border)]">
                            <tr>
                              <th className="px-3 py-2 font-bold">{t('hotelCashier.colService')}</th>
                              <th className="px-3 py-2 font-bold text-right">{t('hotelCashier.colQty')}</th>
                              <th className="px-3 py-2 font-bold text-right">{t('hotelCashier.colTotal')}</th>
                              {isWritableStay && <th className="px-2 py-2 w-8" />}
                            </tr>
                          </thead>
                          <tbody className="divide-y divide-[var(--rm-border)]">
                            {(selectedStay.folioItems || []).length > 0 ? (
                              selectedStay.folioItems!.map((item) => (
                                <tr key={item.id}>
                                  <td className="px-3 py-2.5">
                                    <p className="font-semibold text-[var(--rm-ink)]">
                                      {item.description}
                                    </p>
                                    <p className="text-[10px] text-[var(--rm-ink-muted)] mt-0.5 tabular-nums flex flex-wrap items-center gap-1.5">
                                      <span>
                                        {t(`hotelEnums.folioCategory.${item.category}`, { defaultValue: HOTEL_FOLIO_CATEGORY_LABELS[item.category] })} ·{' '}
                                        {formatFcfa(item.unitPriceXof)}
                                        {item.linkedOrderId ? t('hotelCashier.linkedRestoPos') : ''}
                                      </span>
                                      {isSafeSignatureDataUrl(item.signatureDataUrl) && (
                                        <button
                                          type="button"
                                          onClick={() => setViewingSignatureItem(item)}
                                          className="inline-flex items-center gap-1 rounded bg-[#2E8A73]/12 px-1.5 py-0.5 text-[10px] font-bold text-[#1B5B4B] dark:text-[#5EEAD4] hover:bg-[#2E8A73]/20 cursor-pointer"
                                        >
                                          <PenLine className="w-2.5 h-2.5" />
                                          <span>{t('hotelCashier.signedView')}</span>
                                        </button>
                                      )}
                                    </p>
                                  </td>
                                  <td className="px-3 py-2.5 text-right tabular-nums text-[var(--rm-ink)]">
                                    {item.quantity}
                                  </td>
                                  <td className="px-3 py-2.5 text-right font-bold tabular-nums text-[var(--rm-ink)]">
                                    {formatFcfa(item.totalXof)}
                                  </td>
                                  {isWritableStay && (
                                    <td className="px-2 py-2.5 text-right">
                                      <button
                                        type="button"
                                        disabled={busy}
                                        onClick={() =>
                                          setConfirmDeleteFolioItem({
                                            id: item.id,
                                            description: item.description,
                                          })
                                        }
                                        aria-label={t('hotelCashier.removeLineAria')}
                                        className="p-1 text-[var(--rm-ink-muted)] hover:text-rose-600 cursor-pointer"
                                      >
                                        <Trash2 className="w-3.5 h-3.5" />
                                      </button>
                                    </td>
                                  )}
                                </tr>
                              ))
                            ) : (
                              <tr>
                                <td
                                  colSpan={isWritableStay ? 4 : 3}
                                  className="px-4 py-8 text-center text-[var(--rm-ink-muted)]"
                                >
                                  {t('hotelCashier.emptyFolio')}
                                </td>
                              </tr>
                            )}
                          </tbody>
                        </table>
                      </div>

                      {isWritableStay && (
                        <div className="flex flex-wrap gap-2">
                          <button
                            type="button"
                            onClick={() => setFolioTab('extras')}
                            className="inline-flex items-center gap-1.5 rounded-lg border border-[var(--rm-border)] bg-[var(--rm-surface-soft)] px-3 py-1.5 text-xs font-bold text-[var(--rm-ink)] hover:border-[#1F6F5C] cursor-pointer"
                          >
                            <Plus className="w-3.5 h-3.5 text-[#1F6F5C] dark:text-[#56C0A6]" />
                            <span>{t('hotelCashier.addExtraBtn')}</span>
                          </button>
                          <button
                            type="button"
                            onClick={() => setFolioTab('restaurant')}
                            className="inline-flex items-center gap-1.5 rounded-lg border border-[var(--rm-border)] bg-[var(--rm-surface-soft)] px-3 py-1.5 text-xs font-bold text-[var(--rm-ink)] hover:border-[#2E8A73] cursor-pointer"
                          >
                            <UtensilsCrossed className="w-3.5 h-3.5 text-[#2E8A73] dark:text-[#56C0A6]" />
                            <span>{t('hotelCashier.chargeRestoBtn')}</span>
                          </button>
                        </div>
                      )}
                    </div>
                  )}

                  {folioTab === 'extras' && (
                    <div className="space-y-4">
                      {!isWritableStay ? (
                        <p className="rounded-xl border border-dashed border-[var(--rm-border)] p-6 text-center text-[var(--rm-ink-muted)]">
                          {t('hotelCashier.stayClosedExtrasDisabled')}
                        </p>
                      ) : (
                        <>
                          <div>
                            <p className="font-bold text-[var(--rm-ink)] mb-2">
                              {t('hotelCashier.quickExtrasTitle', { number: selectedStay.roomNumber })}
                            </p>
                            <div className="grid grid-cols-1 sm:grid-cols-2 gap-2">
                              {QUICK_EXTRAS.map((preset) => {
                                const Icon = preset.icon;
                                const price = preset.useNightlyRate
                                  ? selectedStay.nightlyRateXof || preset.defaultPriceXof
                                  : preset.defaultPriceXof;
                                return (
                                  <button
                                    key={preset.id}
                                    type="button"
                                    disabled={busy}
                                    onClick={() => void handleAddQuickExtra(preset)}
                                    className="flex items-center justify-between gap-2 rounded-xl border border-[var(--rm-border)] bg-[var(--rm-surface-soft)] p-2.5 text-left hover:border-[#1F6F5C] cursor-pointer disabled:opacity-50"
                                  >
                                    <span className="inline-flex items-center gap-2 min-w-0">
                                      <Icon className="w-4 h-4 text-[#1F6F5C] dark:text-[#56C0A6] shrink-0" />
                                      <span className="font-semibold text-[var(--rm-ink)] truncate">
                                        {t(`hotelCashier.quickExtras.${preset.id}`, { defaultValue: preset.label })}
                                      </span>
                                    </span>
                                    <span className="font-extrabold text-[var(--rm-ink)] tabular-nums shrink-0">
                                      {formatFcfa(price)}
                                    </span>
                                  </button>
                                );
                              })}
                            </div>
                          </div>

                          <form
                            onSubmit={handleAddCustomExtra}
                            className="rounded-xl border border-[var(--rm-border)] bg-[var(--rm-surface-soft)] p-3.5 space-y-3"
                          >
                            <p className="font-bold text-[var(--rm-ink)]">
                              {t('hotelCashier.customExtraTitle')}
                            </p>
                            <div className="grid grid-cols-1 sm:grid-cols-2 gap-2.5">
                              <select
                                value={extraForm.category}
                                onChange={(e) =>
                                  setExtraForm({
                                    ...extraForm,
                                    category: e.target.value as HotelFolioCategory,
                                  })
                                }
                                className="rounded-lg border border-[var(--rm-border)] bg-[var(--rm-surface)] px-2.5 py-2 text-[var(--rm-ink)]"
                              >
                                {(Object.keys(HOTEL_FOLIO_CATEGORY_LABELS) as HotelFolioCategory[]).map(
                                  (c) => (
                                    <option key={c} value={c}>
                                      {t(`hotelEnums.folioCategory.${c}`, { defaultValue: HOTEL_FOLIO_CATEGORY_LABELS[c] })}
                                    </option>
                                  ),
                                )}
                              </select>
                              <input
                                type="text"
                                required
                                value={extraForm.description}
                                onChange={(e) =>
                                  setExtraForm({ ...extraForm, description: e.target.value })
                                }
                                placeholder={t('hotelCashier.extraDescPlaceholder')}
                                className="rounded-lg border border-[var(--rm-border)] bg-[var(--rm-surface)] px-2.5 py-2 text-[var(--rm-ink)]"
                              />
                              <input
                                type="number"
                                min={1}
                                step={1}
                                onKeyDown={preventDecimalKeyDown}
                                value={extraForm.quantity}
                                onChange={(e) =>
                                  setExtraForm({
                                    ...extraForm,
                                    quantity: parseIntInput(e.target.value, 1, 1, 500),
                                  })
                                }
                                placeholder={t('hotelCashier.extraQtyPlaceholder')}
                                className="rounded-lg border border-[var(--rm-border)] bg-[var(--rm-surface)] px-2.5 py-2 text-[var(--rm-ink)] tabular-nums"
                              />
                              <input
                                type="number"
                                min={0}
                                step={1}
                                onKeyDown={preventDecimalKeyDown}
                                value={extraForm.unitPriceXof}
                                onChange={(e) =>
                                  setExtraForm({
                                    ...extraForm,
                                    unitPriceXof: parseIntInput(e.target.value, 0, 0, 50_000_000),
                                  })
                                }
                                placeholder={t('hotelCashier.extraPricePlaceholder')}
                                className="rounded-lg border border-[var(--rm-border)] bg-[var(--rm-surface)] px-2.5 py-2 text-[var(--rm-ink)] tabular-nums"
                              />
                            </div>
                            <div className="flex items-center justify-between gap-2">
                              <span className="text-[11px] font-semibold text-[var(--rm-ink-muted)] tabular-nums">
                                {t('hotelCashier.totalLabel', { amount: formatFcfa(extraForm.quantity * extraForm.unitPriceXof) })}
                              </span>
                              <div className="flex items-center gap-2">
                                <button
                                  type="button"
                                  onClick={() =>
                                    setExtraForm({
                                      category: 'OTHER',
                                      description: '',
                                      quantity: 1,
                                      unitPriceXof: 5000,
                                    })
                                  }
                                  className="rounded-lg border border-[var(--rm-border)] bg-[var(--rm-surface)] px-3 py-2 text-xs font-medium text-[var(--rm-ink-muted)] hover:text-[var(--rm-ink)] hover:bg-[var(--rm-surface-hover)] cursor-pointer transition-colors whitespace-nowrap"
                                >
                                  {t('hotelCashier.cancel')}
                                </button>
                                <button
                                  type="submit"
                                  disabled={busy}
                                  className="rounded-lg bg-[#1F6F5C] px-4 py-2 font-bold text-white hover:bg-[#185849] disabled:opacity-50 cursor-pointer"
                                >
                                  {t('hotelCashier.addToFolioBtn')}
                                </button>
                              </div>
                            </div>
                          </form>
                        </>
                      )}
                    </div>
                  )}

                  {folioTab === 'restaurant' && (
                    <div className="space-y-4">
                      <div>
                        <p className="font-bold text-[var(--rm-ink)] mb-2">
                          {t('hotelCashier.openRestoOrdersTitle')}
                        </p>
                        {(workspace?.openRestaurantOrders || []).length > 0 ? (
                          <div className="space-y-2 max-h-56 overflow-y-auto pr-0.5">
                            {workspace!.openRestaurantOrders.map((ord) => (
                              <div
                                key={ord.id}
                                className="flex flex-wrap items-center justify-between gap-2 rounded-xl border border-[var(--rm-border)] bg-[var(--rm-surface-soft)] p-3"
                              >
                                <div className="min-w-0">
                                  <p className="font-bold text-[var(--rm-ink)] font-mono">
                                    {ord.orderNumber} · {ord.customerName}
                                  </p>
                                  <p className="text-[11px] text-[var(--rm-ink-muted)] tabular-nums">
                                    {t('hotelCashier.remainingToCharge', { amount: formatFcfa(ord.remainingXof) })}
                                  </p>
                                </div>
                                {isWritableStay && (
                                  <button
                                    type="button"
                                    disabled={busy}
                                    onClick={() => openChargeSignatureModal(ord)}
                                    className="inline-flex items-center gap-1.5 rounded-lg bg-[#2E8A73] px-3 py-1.5 text-[11px] font-bold text-white hover:bg-[#23725E] disabled:opacity-50 cursor-pointer whitespace-nowrap"
                                  >
                                    <PenLine className="w-3 h-3" />
                                    <span>{t('hotelCashier.signAndChargeRoom', { number: selectedStay.roomNumber })}</span>
                                  </button>
                                )}
                              </div>
                            ))}
                          </div>
                        ) : (
                          <p className="rounded-xl border border-dashed border-[var(--rm-border)] p-4 text-center text-[var(--rm-ink-muted)]">
                            {t('hotelCashier.noOpenRestoOrders')}
                          </p>
                        )}
                      </div>

                      {isWritableStay && (
                        <form
                          onSubmit={handleSendRoomService}
                          className="rounded-xl border border-[var(--rm-border)] bg-[var(--rm-surface-soft)] p-3.5 space-y-3"
                        >
                          <p className="font-bold text-[var(--rm-ink)]">
                            {t('hotelCashier.newRoomServiceTitle')}
                          </p>
                          <div className="grid grid-cols-1 sm:grid-cols-2 gap-2.5">
                            <select
                              value={restoForm.category}
                              onChange={(e) =>
                                setRestoForm({
                                  ...restoForm,
                                  category: e.target.value as
                                    | 'ROOM_SERVICE'
                                    | 'BREAKFAST'
                                    | 'MINIBAR'
                                    | 'OTHER',
                                })
                              }
                              className="rounded-lg border border-[var(--rm-border)] bg-[var(--rm-surface)] px-2.5 py-2 text-[var(--rm-ink)]"
                            >
                              <option value="ROOM_SERVICE">{t('hotelCashier.rsCategoryRoomService')}</option>
                              <option value="BREAKFAST">{t('hotelCashier.rsCategoryBreakfast')}</option>
                              <option value="MINIBAR">{t('hotelCashier.rsCategoryMinibar')}</option>
                              <option value="OTHER">{t('hotelCashier.rsCategoryOther')}</option>
                            </select>
                            <input
                              type="text"
                              required
                              value={restoForm.description}
                              onChange={(e) =>
                                setRestoForm({ ...restoForm, description: e.target.value })
                              }
                              placeholder={t('hotelCashier.rsDescPlaceholder')}
                              className="rounded-lg border border-[var(--rm-border)] bg-[var(--rm-surface)] px-2.5 py-2 text-[var(--rm-ink)]"
                            />
                            <input
                              type="number"
                              min={1}
                              step={1}
                              onKeyDown={preventDecimalKeyDown}
                              value={restoForm.quantity}
                              onChange={(e) =>
                                setRestoForm({
                                  ...restoForm,
                                  quantity: parseIntInput(e.target.value, 1, 1, 200),
                                })
                              }
                              className="rounded-lg border border-[var(--rm-border)] bg-[var(--rm-surface)] px-2.5 py-2 text-[var(--rm-ink)] tabular-nums"
                            />
                            <input
                              type="number"
                              min={1}
                              step={1}
                              onKeyDown={preventDecimalKeyDown}
                              value={restoForm.unitPriceXof}
                              onChange={(e) =>
                                setRestoForm({
                                  ...restoForm,
                                  unitPriceXof: parseIntInput(e.target.value, 1, 1, 50_000_000),
                                })
                              }
                              className="rounded-lg border border-[var(--rm-border)] bg-[var(--rm-surface)] px-2.5 py-2 text-[var(--rm-ink)] tabular-nums"
                            />
                          </div>
                          <input
                            type="text"
                            value={restoForm.notes}
                            onChange={(e) =>
                              setRestoForm({ ...restoForm, notes: e.target.value })
                            }
                            placeholder={t('hotelCashier.rsNotesPlaceholder')}
                            className="w-full rounded-lg border border-[var(--rm-border)] bg-[var(--rm-surface)] px-2.5 py-2 text-[var(--rm-ink)]"
                          />
                          <div className="flex items-center justify-between gap-2">
                            <span className="text-[11px] font-semibold text-[var(--rm-ink-muted)] tabular-nums">
                              {t('hotelCashier.totalLabel', { amount: formatFcfa(restoForm.quantity * restoForm.unitPriceXof) })}
                            </span>
                            <div className="flex items-center gap-2">
                              <button
                                type="button"
                                onClick={() =>
                                  setRestoForm({
                                    category: 'ROOM_SERVICE',
                                    description: '',
                                    quantity: 1,
                                    unitPriceXof: 8000,
                                    notes: '',
                                  })
                                }
                                className="rounded-lg border border-[var(--rm-border)] bg-[var(--rm-surface)] px-3 py-2 text-xs font-medium text-[var(--rm-ink-muted)] hover:text-[var(--rm-ink)] hover:bg-[var(--rm-surface-hover)] cursor-pointer transition-colors whitespace-nowrap"
                              >
                                {t('hotelCashier.cancel')}
                              </button>
                              <button
                                type="submit"
                                disabled={busy}
                                className="rounded-lg bg-[#2E8A73] px-4 py-2 font-bold text-white hover:bg-[#23725E] disabled:opacity-50 cursor-pointer"
                              >
                                {t('hotelCashier.sendAndBillBtn')}
                              </button>
                            </div>
                          </div>
                        </form>
                      )}
                    </div>
                  )}
                </div>
              </div>
            )}
          </section>

          {/* Column 3: Cashier Terminal (Encaissement & Check-out) */}
          <aside className="xl:col-span-4 rounded-2xl border border-[var(--rm-border)] bg-[var(--rm-surface)] p-4 sm:p-5 space-y-4">
            <div className="flex items-center justify-between gap-2 pb-3 border-b border-[var(--rm-border)]">
              <h3 className="text-sm font-extrabold text-[var(--rm-ink)] flex items-center gap-2">
                <CreditCard className="w-4 h-4 text-[#1F6F5C] dark:text-[#56C0A6]" />
                <span>{t('hotelCashier.terminalTitle')}</span>
              </h3>
              {selectedStay && (
                <span className="text-xs font-mono font-bold text-[var(--rm-ink-muted)]">
                  {t('hotelCashier.roomShort', { number: selectedStay.roomNumber || '—' })}
                </span>
              )}
            </div>

            {!selectedStay ? (
              <p className="text-xs text-[var(--rm-ink-muted)] py-8 text-center">
                {t('hotelCashier.selectStayToPay')}
              </p>
            ) : (
              <div className="space-y-4 text-xs">
                {/* Summary numbers */}
                <div className="grid grid-cols-3 gap-2">
                  <div className="rounded-xl bg-[var(--rm-surface-soft)] border border-[var(--rm-border)] p-2.5">
                    <p className="text-[10px] font-semibold text-[var(--rm-ink-muted)]">
                      {t('hotelCashier.billed')}
                    </p>
                    <p className="mt-0.5 text-sm font-extrabold text-[var(--rm-ink)] tabular-nums">
                      {formatFcfa(selectedStay.totalChargesXof)}
                    </p>
                  </div>
                  <div className="rounded-xl bg-[var(--rm-surface-soft)] border border-[var(--rm-border)] p-2.5">
                    <p className="text-[10px] font-semibold text-[var(--rm-ink-muted)]">
                      {t('hotelCashier.collected')}
                    </p>
                    <p className="mt-0.5 text-sm font-extrabold text-emerald-600 dark:text-emerald-400 tabular-nums">
                      {formatFcfa(selectedStay.totalPaidXof)}
                    </p>
                  </div>
                  <div className="rounded-xl bg-[var(--rm-surface-soft)] border border-[var(--rm-border)] p-2.5">
                    <p className="text-[10px] font-semibold text-[var(--rm-ink-muted)]">
                      {t('hotelCashier.balanceDue')}
                    </p>
                    <p
                      className={`mt-0.5 text-sm font-extrabold tabular-nums ${
                        selectedStay.balanceDueXof > 0
                          ? 'text-[#1F6F5C] dark:text-[#56C0A6]'
                          : 'text-emerald-600 dark:text-emerald-400'
                      }`}
                    >
                      {formatFcfa(selectedStay.balanceDueXof)}
                    </p>
                  </div>
                </div>

                {selectedStay.balanceDueXof === 0 && selectedStay.status === 'CHECKED_IN' && (
                  <div className="rounded-xl border border-emerald-200 bg-emerald-50 dark:border-emerald-500/30 dark:bg-emerald-950/30 p-3.5 space-y-2.5">
                    <p className="font-bold text-emerald-800 dark:text-emerald-300 flex items-center gap-1.5">
                      <CheckCircle2 className="w-4 h-4 shrink-0" />
                      <span>{t('hotelCashier.fullySettled')}</span>
                    </p>
                    {canWrite && (
                      <button
                        type="button"
                        disabled={busy}
                        onClick={() => void handlePayAndCheckOut()}
                        className="w-full inline-flex items-center justify-center gap-2 rounded-xl bg-[#1F6F5C] px-4 py-2.5 font-bold text-white hover:bg-[#185849] disabled:opacity-50 cursor-pointer"
                      >
                        <LogOut className="w-4 h-4" />
                        <span>{t('hotelCashier.validateCheckOut')}</span>
                      </button>
                    )}
                  </div>
                )}

                {selectedStay.balanceDueXof > 0 && canWrite && selectedStay.status !== 'CHECKED_OUT' && (
                  <div className="space-y-3">
                    {/* Quick split amount buttons */}
                    <div className="flex flex-wrap gap-1.5">
                      <button
                        type="button"
                        onClick={() => {
                          setPayAmountXof(selectedStay.balanceDueXof);
                          setCashTenderedXof(selectedStay.balanceDueXof);
                        }}
                        className="rounded-lg border border-[var(--rm-border)] bg-[var(--rm-surface-soft)] px-2.5 py-1 text-[11px] font-bold text-[var(--rm-ink)] hover:border-[#2E8A73] cursor-pointer"
                      >
                        100% ({formatFcfa(selectedStay.balanceDueXof)})
                      </button>
                      <button
                        type="button"
                        onClick={() => {
                          const half = Math.round(selectedStay.balanceDueXof / 2);
                          setPayAmountXof(half);
                          setCashTenderedXof(half);
                        }}
                        className="rounded-lg border border-[var(--rm-border)] bg-[var(--rm-surface-soft)] px-2.5 py-1 text-[11px] font-bold text-[var(--rm-ink)] hover:border-[#2E8A73] cursor-pointer"
                      >
                        50%
                      </button>
                      {selectedStay.nightlyRateXof > 0 &&
                        selectedStay.nightlyRateXof < selectedStay.balanceDueXof && (
                          <button
                            type="button"
                            onClick={() => {
                              setPayAmountXof(selectedStay.nightlyRateXof);
                              setCashTenderedXof(selectedStay.nightlyRateXof);
                            }}
                            className="rounded-lg border border-[var(--rm-border)] bg-[var(--rm-surface-soft)] px-2.5 py-1 text-[11px] font-bold text-[var(--rm-ink)] hover:border-[#2E8A73] cursor-pointer"
                          >
                            {t('hotelCashier.oneNight')}
                          </button>
                        )}
                    </div>

                    <div>
                      <label className="block font-semibold text-[var(--rm-ink)] mb-1">
                        {t('hotelCashier.amountToCollectLabel')}
                      </label>
                      <input
                        type="number"
                        min={0}
                        step={1}
                        onKeyDown={preventDecimalKeyDown}
                        value={payAmountXof}
                        onChange={(e) => {
                          const v = parseIntInput(e.target.value, 0, 0, 50_000_000);
                          setPayAmountXof(v);
                          if (payMethod === 'CASH') setCashTenderedXof(v);
                        }}
                        className="w-full rounded-xl border border-[var(--rm-border)] bg-[var(--rm-surface-soft)] px-3 py-2.5 text-base font-extrabold text-[var(--rm-ink)] tabular-nums focus:border-[#2E8A73] outline-none"
                      />
                    </div>

                    {/* Payment methods */}
                    <div className="grid grid-cols-2 gap-1.5">
                      {PAYMENT_METHODS.map((m) => {
                        const Icon = m.icon;
                        const active = payMethod === m.id;
                        return (
                          <button
                            key={m.id}
                            type="button"
                            onClick={() => {
                              setPayMethod(m.id);
                              if (m.id === 'CASH') setCashTenderedXof(payAmountXof);
                            }}
                            className={`flex items-center justify-center gap-1.5 rounded-xl border px-2.5 py-2 text-[11px] font-bold cursor-pointer transition-colors ${
                              active
                                ? 'bg-[#1D2623] text-white border-[#1D2623] dark:bg-[#2E8A73] dark:border-[#3BA38A]'
                                : 'bg-[var(--rm-surface-soft)] text-[var(--rm-ink)] border-[var(--rm-border)] hover:border-[#2E8A73]'
                            }`}
                          >
                            <Icon className="w-3.5 h-3.5 shrink-0" />
                            <span className="truncate">{t(`hotelCashier.paymentMethods.${m.id}`, { defaultValue: m.label })}</span>
                          </button>
                        );
                      })}
                    </div>

                    {/* Cash quick denominations & change calculator */}
                    {payMethod === 'CASH' && (
                      <div className="rounded-xl border border-[var(--rm-border)] bg-[var(--rm-surface-soft)] p-3 space-y-2">
                        <div className="flex items-center justify-between gap-2">
                          <span className="font-semibold text-[var(--rm-ink-muted)]">
                            {t('hotelCashier.cashReceived')}
                          </span>
                          <span className="font-extrabold text-[#2E8A73] dark:text-[#56C0A6] tabular-nums">
                            {t('hotelCashier.changeDue', { amount: formatFcfa(cashChangeXof) })}
                          </span>
                        </div>
                        <div className="flex flex-wrap gap-1">
                          <button
                            type="button"
                            onClick={() => setCashTenderedXof(payAmountXof)}
                            className="rounded-md bg-white dark:bg-slate-800 border border-[var(--rm-border)] px-2 py-1 text-[10px] font-bold text-[var(--rm-ink)] cursor-pointer"
                          >
                            {t('hotelCashier.exact')}
                          </button>
                          {QUICK_CASH_DENOMINATIONS.map((val) => (
                            <button
                              key={val}
                              type="button"
                              onClick={() => setCashTenderedXof(val)}
                              className="rounded-md bg-white dark:bg-slate-800 border border-[var(--rm-border)] px-2 py-1 text-[10px] font-bold text-[var(--rm-ink)] tabular-nums cursor-pointer"
                            >
                              {val.toLocaleString(numLocale)}
                            </button>
                          ))}
                        </div>
                        <input
                          type="number"
                          min={0}
                          step={1}
                          onKeyDown={preventDecimalKeyDown}
                          value={cashTenderedXof}
                          onChange={(e) =>
                            setCashTenderedXof(parseIntInput(e.target.value, 0, 0, 100_000_000))
                          }
                          className="w-full rounded-lg border border-[var(--rm-border)] bg-[var(--rm-surface)] px-2.5 py-1.5 text-xs font-bold text-[var(--rm-ink)] tabular-nums"
                        />
                      </div>
                    )}

                    <input
                      type="text"
                      value={payRef}
                      onChange={(e) => setPayRef(e.target.value)}
                      placeholder={t('hotelCashier.payRefPlaceholder')}
                      className="w-full rounded-xl border border-[var(--rm-border)] bg-[var(--rm-surface-soft)] px-3 py-2 text-[var(--rm-ink)]"
                    />

                    <button
                      type="button"
                      disabled={busy || payAmountXof <= 0}
                      onClick={() => void handleRecordPayment()}
                      data-testid="hotel-cashier-pay-btn"
                      className="w-full rounded-xl bg-[#2E8A73] px-4 py-2.5 text-sm font-bold text-white hover:bg-[#23725E] disabled:opacity-50 cursor-pointer tabular-nums"
                    >
                      {busy ? t('hotelCashier.processing') : t('hotelCashier.collectAmount', { amount: formatFcfa(payAmountXof) })}
                    </button>

                    {selectedStay.status === 'CHECKED_IN' && (
                      <div className="space-y-2 pt-2 border-t border-[var(--rm-border)]">
                        {payAmountXof < selectedStay.balanceDueXof && (
                          <label className="flex items-start gap-2 text-[11px] text-[var(--rm-ink-muted)] cursor-pointer">
                            <input
                              type="checkbox"
                              checked={allowPendingBalance}
                              onChange={(e) => setAllowPendingBalance(e.target.checked)}
                              className="mt-0.5"
                            />
                            <span>{t('hotelCashier.allowPendingBalance')}</span>
                          </label>
                        )}
                        <button
                          type="button"
                          disabled={busy}
                          onClick={() => void handlePayAndCheckOut()}
                          data-testid="hotel-cashier-checkout-btn"
                          className="w-full inline-flex items-center justify-center gap-2 rounded-xl bg-[#1F6F5C] px-4 py-2.5 text-xs font-bold text-white hover:bg-[#185849] disabled:opacity-50 cursor-pointer"
                        >
                          <LogOut className="w-4 h-4" />
                          <span>
                            {payAmountXof > 0
                              ? t('hotelCashier.collectAndCheckOut', { amount: formatFcfa(payAmountXof) })
                              : t('hotelCashier.closeStayCheckOut')}
                          </span>
                        </button>
                      </div>
                    )}
                  </div>
                )}

                {/* Payments recorded on this stay */}
                <div className="pt-3 border-t border-[var(--rm-border)] space-y-2">
                  <p className="font-bold text-[var(--rm-ink)]">
                    {t('hotelCashier.stayPaymentsTitle', { count: selectedStay.payments?.length || 0 })}
                  </p>
                  {(selectedStay.payments || []).length > 0 ? (
                    <div className="space-y-1.5 max-h-40 overflow-y-auto pr-0.5">
                      {selectedStay.payments!.map((p) => (
                        <div
                          key={p.id}
                          className="flex items-center justify-between gap-2 rounded-lg bg-[var(--rm-surface-soft)] px-2.5 py-2"
                        >
                          <div className="min-w-0">
                            <p className="font-semibold text-[var(--rm-ink)]">
                              {t(`hotelEnums.paymentMethod.${p.method}`, { defaultValue: HOTEL_PAYMENT_METHOD_LABELS[p.method] || p.method })}
                            </p>
                            <p className="text-[10px] text-[var(--rm-ink-muted)] truncate">
                              {p.reference || formatShortDateFr(p.createdAt)}
                            </p>
                          </div>
                          <span className="font-extrabold text-emerald-600 dark:text-emerald-400 tabular-nums shrink-0">
                            +{formatFcfa(p.amountXof)}
                          </span>
                        </div>
                      ))}
                    </div>
                  ) : (
                    <p className="text-[11px] text-[var(--rm-ink-muted)]">
                      {t('hotelCashier.noPaymentsForStay')}
                    </p>
                  )}
                </div>
              </div>
            )}
          </aside>
        </div>

        {/* Recent Shift Payments Ledger */}
        <div className="rounded-2xl border border-[var(--rm-border)] bg-[var(--rm-surface)] overflow-hidden">
          <div className="px-5 py-3.5 border-b border-[var(--rm-border)] flex items-center justify-between gap-2">
            <h3 className="text-sm font-extrabold text-[var(--rm-ink)]">
              {t('hotelCashier.recentPaymentsTitle')}
            </h3>
            <Link
              to="/app/hotel/finance"
              className="text-xs font-semibold text-[#2E8A73] dark:text-[#56C0A6] hover:underline"
            >
              {t('hotelCashier.financeLink')}
            </Link>
          </div>
          <div className="overflow-x-auto">
            <table className="w-full text-left text-xs">
              <thead className="bg-[var(--rm-surface-soft)] text-[var(--rm-ink-muted)] border-b border-[var(--rm-border)]">
                <tr>
                  <th className="px-4 py-2.5 font-bold">{t('hotelCashier.colRoom')}</th>
                  <th className="px-4 py-2.5 font-bold">{t('hotelCashier.colGuestRef')}</th>
                  <th className="px-4 py-2.5 font-bold">{t('hotelCashier.colMethod')}</th>
                  <th className="px-4 py-2.5 font-bold">{t('hotelCashier.colRef')}</th>
                  <th className="px-4 py-2.5 font-bold text-right">{t('hotelCashier.colAmount')}</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-[var(--rm-border)]">
                {(workspace?.recentPayments || []).length > 0 ? (
                  workspace!.recentPayments.slice(0, 10).map((p) => (
                    <tr
                      key={p.id}
                      onClick={() => setSelectedStayId(p.stayId)}
                      className="hover:bg-[var(--rm-surface-soft)]/60 cursor-pointer"
                    >
                      <td className="px-4 py-2.5 font-bold text-[var(--rm-ink)]">
                        {t('hotelCashier.roomShort', { number: p.roomNumber || '—' })}
                      </td>
                      <td className="px-4 py-2.5">
                        <span className="font-semibold text-[var(--rm-ink)]">{p.guestName}</span>
                        <span className="ml-1.5 text-[11px] font-mono text-[var(--rm-ink-muted)]">
                          {p.stayReference}
                        </span>
                      </td>
                      <td className="px-4 py-2.5 text-[var(--rm-ink)]">
                        {t(`hotelEnums.paymentMethod.${p.method}`, { defaultValue: HOTEL_PAYMENT_METHOD_LABELS[p.method as HotelPaymentMethod] || p.method })}
                      </td>
                      <td className="px-4 py-2.5 text-[var(--rm-ink-muted)] font-mono">
                        {p.reference || '—'}
                      </td>
                      <td className="px-4 py-2.5 text-right font-extrabold text-emerald-600 dark:text-emerald-400 tabular-nums">
                        {formatFcfa(p.amountXof)}
                      </td>
                    </tr>
                  ))
                ) : (
                  <tr>
                    <td
                      colSpan={5}
                      className="px-4 py-8 text-center text-[var(--rm-ink-muted)]"
                    >
                      {t('hotelCashier.noRecentPayments')}
                    </td>
                  </tr>
                )}
              </tbody>
            </table>
          </div>
        </div>
      </div>


      {/* Reception Cash Drawer Modal */}
      {cashDrawerOpen && (
        <div
          className="fixed inset-0 z-50 flex items-center justify-center bg-black/50 p-4 overflow-y-auto"
          role="dialog"
          aria-modal="true"
        >
          <div className="w-full max-w-lg rounded-2xl border border-[var(--rm-border)] bg-[var(--rm-surface)] shadow-2xl overflow-hidden">
            <div className="px-5 py-4 border-b border-[var(--rm-border)] bg-[#1D2623] text-white flex items-center justify-between gap-3">
              <div className="flex items-center gap-2">
                <Wallet className="w-4 h-4 text-[#2E8A73] dark:text-[#56C0A6]" />
                <h3 className="text-sm font-extrabold">{t('hotelCashier.cashDrawerTitle')}</h3>
              </div>
              <button
                type="button"
                onClick={() => setCashDrawerOpen(false)}
                className="p-1 text-slate-300 hover:text-white cursor-pointer"
              >
                <X className="w-4 h-4" />
              </button>
            </div>
            <div className="p-5 space-y-4 text-xs">
              {openSession ? (
                <form onSubmit={handleCloseCashSession} className="space-y-4">
                  <div className="grid grid-cols-2 gap-3">
                    <div className="rounded-xl bg-[var(--rm-surface-soft)] border border-[var(--rm-border)] p-3">
                      <p className="text-[11px] text-[var(--rm-ink-muted)]">{t('hotelCashier.openingFloat')}</p>
                      <p className="mt-0.5 text-base font-extrabold text-[var(--rm-ink)] tabular-nums">
                        {formatFcfa(openSession.openingFloatXof)}
                      </p>
                    </div>
                    <div className="rounded-xl bg-[var(--rm-surface-soft)] border border-[var(--rm-border)] p-3">
                      <p className="text-[11px] text-[var(--rm-ink-muted)]">{t('hotelCashier.expectedCash')}</p>
                      <p className="mt-0.5 text-base font-extrabold text-[#2E8A73] dark:text-[#56C0A6] tabular-nums">
                        {formatFcfa(openSession.expectedCashXof)}
                      </p>
                    </div>
                  </div>

                  <div className="rounded-xl border border-[var(--rm-border)] p-3 space-y-1.5">
                    <p className="font-bold text-[var(--rm-ink)] mb-1">
                      {t('hotelCashier.shiftPaymentsTitle', { count: openSession.paymentsCount })}
                    </p>
                    {PAYMENT_METHODS.map((m) => (
                      <div key={m.id} className="flex justify-between tabular-nums">
                        <span className="text-[var(--rm-ink-muted)]">{t(`hotelCashier.paymentMethods.${m.id}`, { defaultValue: m.label })}</span>
                        <span className="font-bold text-[var(--rm-ink)]">
                          {formatFcfa(openSession.paymentsByMethod[m.id] || 0)}
                        </span>
                      </div>
                    ))}
                    <div className="flex justify-between pt-1.5 border-t border-[var(--rm-border)] font-extrabold tabular-nums">
                      <span>{t('hotelCashier.totalAllMethods')}</span>
                      <span className="text-[#1F6F5C] dark:text-[#56C0A6]">
                        {formatFcfa(openSession.totalCollectedXof)}
                      </span>
                    </div>
                  </div>

                  {canManageCash ? (
                    <>
                      <div>
                        <label className="block font-semibold text-[var(--rm-ink)] mb-1">
                          {t('hotelCashier.countedCashLabel')}
                        </label>
                        <input
                          type="number"
                          min={0}
                          step={1}
                          onKeyDown={preventDecimalKeyDown}
                          value={countedCashXof}
                          onChange={(e) =>
                            setCountedCashXof(parseIntInput(e.target.value, 0, 0, 500_000_000))
                          }
                          className="w-full rounded-xl border border-[var(--rm-border)] bg-[var(--rm-surface-soft)] px-3 py-2 text-sm font-extrabold text-[var(--rm-ink)] tabular-nums"
                        />
                        <p
                          className={`mt-1 text-[11px] font-bold tabular-nums ${
                            shiftVariancePreview === 0
                              ? 'text-emerald-600'
                              : 'text-[#1F6F5C] dark:text-[#56C0A6]'
                          }`}
                        >
                          {t('hotelCashier.varianceLabel', { amount: formatFcfa(shiftVariancePreview) })}
                        </p>
                      </div>
                      <input
                        type="text"
                        value={shiftNotes}
                        onChange={(e) => setShiftNotes(e.target.value)}
                        placeholder={t('hotelCashier.closingNotePlaceholder')}
                        className="w-full rounded-xl border border-[var(--rm-border)] bg-[var(--rm-surface-soft)] px-3 py-2 text-[var(--rm-ink)]"
                      />
                      <div className="flex items-center gap-2">
                        <button
                          type="button"
                          onClick={() => {
                            setCountedCashXof(0);
                            setShiftNotes('');
                          }}
                          className="rounded-xl border border-[var(--rm-border)] bg-[var(--rm-surface)] px-3.5 py-2.5 text-xs font-medium text-[var(--rm-ink-muted)] hover:text-[var(--rm-ink)] hover:bg-[var(--rm-surface-hover)] cursor-pointer transition-colors whitespace-nowrap"
                        >
                          {t('hotelCashier.cancel')}
                        </button>
                        <button
                          type="submit"
                          disabled={busy}
                          className="flex-1 rounded-xl bg-[#1F6F5C] py-2.5 font-bold text-white hover:bg-[#185849] disabled:opacity-50 cursor-pointer"
                        >
                          {busy ? t('hotelCashier.closing') : t('hotelCashier.closeDrawerBtn')}
                        </button>
                      </div>
                    </>
                  ) : (
                    <p className="text-[11px] text-[var(--rm-ink-muted)]">
                      {t('hotelCashier.closeRequiresFinancePerm')}
                    </p>
                  )}
                </form>
              ) : canManageCash ? (
                <form onSubmit={handleOpenCashSession} className="space-y-4">
                  <p className="text-[var(--rm-ink-muted)]">
                    {t('hotelCashier.openDrawerIntro')}
                  </p>
                  <div>
                    <label className="block font-semibold text-[var(--rm-ink)] mb-1">
                      {t('hotelCashier.openingFloatLabel')}
                    </label>
                    <input
                      type="number"
                      min={0}
                      step={1}
                      onKeyDown={preventDecimalKeyDown}
                      value={openingFloatXof}
                      onChange={(e) =>
                        setOpeningFloatXof(parseIntInput(e.target.value, 0, 0, 500_000_000))
                      }
                      className="w-full rounded-xl border border-[var(--rm-border)] bg-[var(--rm-surface-soft)] px-3 py-2 text-sm font-extrabold text-[var(--rm-ink)] tabular-nums"
                    />
                  </div>
                  <input
                    type="text"
                    value={shiftNotes}
                    onChange={(e) => setShiftNotes(e.target.value)}
                    placeholder={t('hotelCashier.openingNotePlaceholder')}
                    className="w-full rounded-xl border border-[var(--rm-border)] bg-[var(--rm-surface-soft)] px-3 py-2 text-[var(--rm-ink)]"
                  />
                  <div className="flex items-center gap-2">
                    <button
                      type="button"
                      onClick={() => {
                        setOpeningFloatXof(0);
                        setShiftNotes('');
                      }}
                      className="rounded-xl border border-[var(--rm-border)] bg-[var(--rm-surface)] px-3.5 py-2.5 text-xs font-medium text-[var(--rm-ink-muted)] hover:text-[var(--rm-ink)] hover:bg-[var(--rm-surface-hover)] cursor-pointer transition-colors whitespace-nowrap"
                    >
                      {t('hotelCashier.cancel')}
                    </button>
                    <button
                      type="submit"
                      disabled={busy}
                      className="flex-1 rounded-xl bg-[#2E8A73] py-2.5 font-bold text-white hover:bg-[#23725E] disabled:opacity-50 cursor-pointer"
                    >
                      {busy ? t('hotelCashier.opening') : t('hotelCashier.openDrawerBtn')}
                    </button>
                  </div>
                </form>
              ) : (
                <p className="text-[var(--rm-ink-muted)] py-4 text-center">
                  {t('hotelCashier.noOpenDrawerPrompt')}
                </p>
              )}

              {(workspace?.recentClosedSessions || []).length > 0 && (
                <div className="pt-3 border-t border-[var(--rm-border)] space-y-1.5">
                  <p className="font-bold text-[var(--rm-ink)]">{t('hotelCashier.recentClosuresTitle')}</p>
                  {workspace!.recentClosedSessions.map((s) => (
                    <div
                      key={s.id}
                      className="flex items-center justify-between text-[11px] bg-[var(--rm-surface-soft)] rounded-lg px-2.5 py-1.5 tabular-nums"
                    >
                      <span className="text-[var(--rm-ink-muted)]">
                        {t('hotelCashier.closureCounted', {
                          date: formatShortDateFr(s.closedAt || s.openedAt),
                          amount: formatFcfa(s.countedCashXof || 0),
                        })}
                      </span>
                      <span
                        className={`font-bold ${
                          s.varianceXof === 0 ? 'text-emerald-600' : 'text-[#1F6F5C] dark:text-[#56C0A6]'
                        }`}
                      >
                        {t('hotelCashier.closureVariance', { amount: formatFcfa(s.varianceXof) })}
                      </span>
                    </div>
                  ))}
                </div>
              )}
            </div>
          </div>
        </div>
      )}

      {invoiceStayId && (
        <HotelInvoiceModal
          stayId={invoiceStayId}
          onClose={() => setInvoiceStayId(null)}
        />
      )}

      {messageStay && (
        <HotelStayMessagesModal
          stay={messageStay}
          onClose={() => setMessageStay(null)}
        />
      )}

      {pendingChargeOrder && selectedStay && (
        <div
          className="fixed inset-0 z-50 bg-[#0F1413]/70 flex items-center justify-center p-4 no-print"
          role="dialog"
          aria-modal="true"
          aria-label={t('hotelCashier.sigModalAria')}
        >
          <div className="w-full max-w-md rounded-2xl border border-[var(--rm-border)] bg-[var(--rm-surface)] p-5 space-y-4 shadow-xl">
            <div className="flex items-start justify-between gap-3">
              <div>
                <p className="text-[11px] font-bold uppercase tracking-wider text-[#2E8A73] dark:text-[#56C0A6]">
                  {t('hotelCashier.sigModalEyebrow', { number: selectedStay.roomNumber })}
                </p>
                <h3 className="text-base font-bold text-[var(--rm-ink)] mt-0.5">
                  {t('hotelCashier.sigModalTitle', { orderNumber: pendingChargeOrder.orderNumber })}
                </h3>
                <p className="text-xs text-[var(--rm-ink-muted)] mt-0.5 tabular-nums">
                  {t('hotelCashier.sigModalAmount')} <strong className="text-[var(--rm-ink)]">{formatFcfa(pendingChargeOrder.remainingXof)}</strong>
                </p>
              </div>
              <button
                type="button"
                onClick={() => {
                  setPendingChargeOrder(null);
                  setChargeSignatureUrl(null);
                }}
                aria-label={t('hotelCashier.closeAria')}
                className="p-1.5 rounded-lg text-[var(--rm-ink-muted)] hover:bg-[var(--rm-surface-soft)] cursor-pointer"
              >
                <X className="w-4 h-4" />
              </button>
            </div>

            <label className="block space-y-1 text-xs">
              <span className="font-semibold text-[var(--rm-ink)]">{t('hotelCashier.signerNameLabel')}</span>
              <input
                type="text"
                value={chargeSignerName}
                onChange={(e) => setChargeSignerName(e.target.value)}
                className="w-full rounded-lg border border-[var(--rm-border)] bg-[var(--rm-surface-soft)] px-3 py-2 text-sm text-[var(--rm-ink)]"
              />
            </label>

            <SignaturePad
              onChange={setChargeSignatureUrl}
              disabled={busy}
              label={t('hotelCashier.sigPadLabel', { amount: formatFcfa(pendingChargeOrder.remainingXof) })}
            />

            <div className="flex gap-2 pt-1">
              <button
                type="button"
                onClick={() => {
                  setPendingChargeOrder(null);
                  setChargeSignatureUrl(null);
                }}
                className="flex-1 rounded-xl border border-[var(--rm-border)] px-3 py-2.5 text-xs font-bold text-[var(--rm-ink)] cursor-pointer"
              >
                {t('hotelCashier.cancel')}
              </button>
              <button
                type="button"
                disabled={busy || !chargeSignatureUrl || chargeSignerName.trim().length < 2}
                onClick={() => void handleChargeRestaurantOrder()}
                className="flex-1 inline-flex items-center justify-center gap-1.5 rounded-xl bg-[#2E8A73] hover:bg-[#23725E] px-3 py-2.5 text-xs font-bold text-white disabled:opacity-50 cursor-pointer"
              >
                <PenLine className="w-3.5 h-3.5" />
                <span>{busy ? t('hotelCashier.charging') : t('hotelCashier.validateAndCharge')}</span>
              </button>
            </div>
          </div>
        </div>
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

      <ConfirmDialog
        open={Boolean(confirmDeleteFolioItem)}
        title={t('hotelCashier.removeFolioConfirmTitle')}
        description={
          confirmDeleteFolioItem
            ? t('hotelCashier.removeFolioConfirmDesc', { desc: confirmDeleteFolioItem.description })
            : ''
        }
        confirmLabel={t('hotelCashier.removeBtn')}
        busy={busy}
        onCancel={() => setConfirmDeleteFolioItem(null)}
        onConfirm={() => void handleDeleteFolioItem()}
      />
    </RestaurantLayout>
  );
}

