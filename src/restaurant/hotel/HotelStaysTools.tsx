import React, { useCallback, useEffect, useState } from 'react';
import { useTranslation } from 'react-i18next';
import {
  FileText,
  Mail,
  Moon,
  Printer,
  Send,
  X,
} from 'lucide-react';
import { apiFetch, getStoredToken } from '../../services/api';
import { useToast } from '../../components/Toast';
import { formatFcfa } from '../../utils/format';
import {
  HOTEL_BOARD_PLAN_LABELS,
  HOTEL_FOLIO_CATEGORY_LABELS,
  HOTEL_MESSAGE_EVENT_LABELS,
  HOTEL_PAYMENT_METHOD_LABELS,
  type HotelMessageChannel,
  type HotelMessageEventType,
  type HotelMessageLog,
  type HotelNightAudit,
  type HotelSettings,
  type HotelStay,
} from '../../shared/hotel';
import { formatShortDateFr, todayIsoDate } from './hotelUi';

export async function downloadPoliceRegisterCsv(errorMessage?: string): Promise<void> {
  const token = getStoredToken();
  const res = await fetch('/api/restaurant/hotel/police-register.csv', {
    headers: token ? { Authorization: `Bearer ${token}` } : undefined,
    credentials: 'include',
  });
  if (!res.ok) throw new Error(errorMessage || 'Export registre de police impossible.');
  const blob = await res.blob();
  const url = URL.createObjectURL(blob);
  const a = document.createElement('a');
  a.href = url;
  a.download = `registre-voyageurs-${todayIsoDate()}.csv`;
  document.body.appendChild(a);
  a.click();
  a.remove();
  URL.revokeObjectURL(url);
}

interface InvoicePayload {
  invoiceNumber: string;
  issuedAt: string;
  settings: HotelSettings;
  stay: HotelStay;
  hotelItems?: HotelStay['folioItems'];
  restaurantItems?: HotelStay['folioItems'];
  hotelSubtotalXof?: number;
  restaurantSubtotalXof?: number;
  htAmountXof: number;
  vatRatePercent: number;
  vatAmountXof: number;
  cityTaxTotalXof: number;
  grandTotalXof: number;
  balanceWithTaxXof: number;
}

export function HotelInvoiceModal({
  stayId,
  onClose,
}: {
  stayId: string;
  onClose: () => void;
}) {
  const { t } = useTranslation();
  const { notify } = useToast();
  const [data, setData] = useState<InvoicePayload | null>(null);
  const [loading, setLoading] = useState(true);

  useEffect(() => {
    setLoading(true);
    apiFetch<{ invoice: InvoicePayload }>(`/api/restaurant/hotel/stays/${stayId}/invoice`)
      .then((res) => setData(res.invoice))
      .catch((err) => {
        notify(
          err instanceof Error ? err.message : t('hotelStaysTools.invoiceLoadError'),
          'error',
        );
        onClose();
      })
      .finally(() => setLoading(false));
  }, [stayId, notify, onClose, t]);

  return (
    <div className="fixed inset-0 z-[60] flex items-center justify-center bg-black/60 p-4 overflow-y-auto">
      <div className="w-full max-w-2xl rounded-2xl border border-[var(--rm-border)] bg-white text-slate-900 shadow-2xl overflow-hidden my-6">
        <div className="flex items-center justify-between px-5 py-3.5 border-b border-slate-200 bg-slate-50 print:hidden">
          <div className="flex items-center gap-2 font-extrabold text-sm">
            <FileText className="w-4 h-4 text-[#2E8A73] dark:text-[#56C0A6]" />
            <span>{t('hotelStaysTools.invoiceTitle')}</span>
          </div>
          <div className="flex items-center gap-2">
            <button
              type="button"
              onClick={() => window.print()}
              className="inline-flex items-center gap-1.5 rounded-lg bg-[#2E8A73] px-3 py-1.5 text-xs font-bold text-white hover:bg-[#23725E]"
            >
              <Printer className="w-3.5 h-3.5" />
              {t('hotelStaysTools.printPdf')}
            </button>
            <button type="button" onClick={onClose} className="p-1 text-slate-500">
              <X className="w-4 h-4" />
            </button>
          </div>
        </div>

        {loading || !data ? (
          <div className="p-10 text-center text-sm text-slate-500">
            {t('hotelStaysTools.preparingInvoice')}
          </div>
        ) : (
          <div className="p-6 space-y-5 text-xs">
            <div className="flex items-start justify-between gap-4 border-b border-slate-200 pb-4">
              <div>
                <h2 className="text-lg font-extrabold text-slate-900">
                  {data.settings.hotelName}
                </h2>
                <p className="text-slate-600">{data.settings.hotelAddress}</p>
                <p className="text-slate-600">
                  {data.settings.hotelPhone}
                  {data.settings.hotelEmail ? ` • ${data.settings.hotelEmail}` : ''}
                </p>
              </div>
              <div className="text-right">
                <div className="text-sm font-extrabold text-slate-900">
                  {t('hotelStaysTools.invoiceLabel', { number: data.invoiceNumber })}
                </div>
                <div className="text-slate-500">
                  {t('hotelStaysTools.issuedOn', { date: formatShortDateFr(data.issuedAt) })}
                </div>
                <div className="text-slate-500">
                  {t('hotelStaysTools.stayRef', { ref: data.stay.reference })}
                </div>
              </div>
            </div>

            <div className="grid grid-cols-2 gap-4 bg-slate-50 rounded-xl p-3.5">
              <div>
                <div className="text-[10px] font-bold uppercase text-slate-500">
                  {t('hotelStaysTools.clientSection')}
                </div>
                <div className="font-extrabold text-sm">{data.stay.guestName}</div>
                <div className="text-slate-600">
                  {data.stay.guestPhone} {data.stay.guestEmail ? `• ${data.stay.guestEmail}` : ''}
                </div>
                {data.stay.guestIdNumber && (
                  <div className="text-slate-600">
                    {t('hotelStaysTools.idPiece', {
                      type: data.stay.guestIdType,
                      number: data.stay.guestIdNumber,
                    })}
                  </div>
                )}
              </div>
              <div className="text-right">
                <div className="text-[10px] font-bold uppercase text-slate-500">
                  {t('hotelStaysTools.staySection')}
                </div>
                <div className="font-extrabold">
                  {t('hotelStaysTools.roomLine', {
                    number: data.stay.roomNumber,
                    type: data.stay.roomTypeName,
                  })}
                </div>
                <div className="text-slate-600">
                  {formatShortDateFr(data.stay.checkInDate)} →{' '}
                  {formatShortDateFr(data.stay.checkOutDate)} (
                  {t('hotelStaysTools.night', { count: data.stay.nightsCount })})
                </div>
                <div className="text-slate-600">
                  {t('hotelStaysTools.boardPlan', {
                    plan: t(`hotelEnums.boardPlan.${data.stay.boardPlan || 'RO'}`, {
                      defaultValue: HOTEL_BOARD_PLAN_LABELS[data.stay.boardPlan || 'RO'],
                    }),
                  })}
                </div>
              </div>
            </div>

            {(() => {
              const allItems = data.stay.folioItems || [];
              const restoItems =
                data.restaurantItems ||
                allItems.filter(
                  (i) =>
                    Boolean(i.linkedOrderId) ||
                    i.category === 'ROOM_SERVICE' ||
                    i.category === 'BREAKFAST' ||
                    i.category === 'MINIBAR',
                );
              const hotelItems =
                data.hotelItems ||
                allItems.filter(
                  (i) =>
                    !i.linkedOrderId &&
                    i.category !== 'ROOM_SERVICE' &&
                    i.category !== 'BREAKFAST' &&
                    i.category !== 'MINIBAR',
                );
              const hotelSub =
                data.hotelSubtotalXof ?? hotelItems.reduce((s, i) => s + Number(i.totalXof || 0), 0);
              const restoSub =
                data.restaurantSubtotalXof ?? restoItems.reduce((s, i) => s + Number(i.totalXof || 0), 0);

              return (
                <div className="space-y-4">
                  <div>
                    <div className="flex items-center justify-between border-b border-teal-200 pb-1 mb-1">
                      <span className="text-[11px] font-extrabold uppercase text-teal-700">
                        {t('hotelStaysTools.hotelSection')}
                      </span>
                      <span className="font-extrabold text-teal-800">{formatFcfa(hotelSub)}</span>
                    </div>
                    <table className="w-full text-left border-collapse">
                      <thead>
                        <tr className="border-b border-slate-200 text-[10px] font-bold uppercase text-slate-500">
                          <th className="py-1.5">{t('hotelStaysTools.serviceCol')}</th>
                          <th className="py-1.5 text-center">{t('hotelStaysTools.qtyCol')}</th>
                          <th className="py-1.5 text-right">{t('hotelStaysTools.unitPriceCol')}</th>
                          <th className="py-1.5 text-right">{t('hotelStaysTools.totalCol')}</th>
                        </tr>
                      </thead>
                      <tbody className="divide-y divide-slate-100">
                        {hotelItems.map((item) => (
                          <tr key={item.id}>
                            <td className="py-1.5">
                              <div className="font-semibold">{item.description}</div>
                              <div className="text-[10px] text-slate-500">
                                {t(`hotelEnums.folioCategory.${item.category}`, {
                                  defaultValue: HOTEL_FOLIO_CATEGORY_LABELS[item.category],
                                })}
                              </div>
                            </td>
                            <td className="py-1.5 text-center">{item.quantity}</td>
                            <td className="py-1.5 text-right">{formatFcfa(item.unitPriceXof)}</td>
                            <td className="py-1.5 text-right font-bold">{formatFcfa(item.totalXof)}</td>
                          </tr>
                        ))}
                      </tbody>
                    </table>
                  </div>

                  {restoItems.length > 0 && (
                    <div>
                      <div className="flex items-center justify-between border-b border-orange-200 pb-1 mb-1">
                        <span className="text-[11px] font-extrabold uppercase text-orange-700">
                          {t('hotelStaysTools.restoSection')}
                        </span>
                        <span className="font-extrabold text-orange-800">{formatFcfa(restoSub)}</span>
                      </div>
                      <table className="w-full text-left border-collapse">
                        <thead>
                          <tr className="border-b border-slate-200 text-[10px] font-bold uppercase text-slate-500">
                            <th className="py-1.5">{t('hotelStaysTools.serviceOrderCol')}</th>
                            <th className="py-1.5 text-center">{t('hotelStaysTools.qtyCol')}</th>
                            <th className="py-1.5 text-right">{t('hotelStaysTools.unitPriceCol')}</th>
                            <th className="py-1.5 text-right">{t('hotelStaysTools.totalCol')}</th>
                          </tr>
                        </thead>
                        <tbody className="divide-y divide-slate-100">
                          {restoItems.map((item) => (
                            <tr key={item.id}>
                              <td className="py-1.5">
                                <div className="font-semibold">{item.description}</div>
                                <div className="text-[10px] text-slate-500">
                                  {t(`hotelEnums.folioCategory.${item.category}`, {
                                    defaultValue: HOTEL_FOLIO_CATEGORY_LABELS[item.category],
                                  })}
                                  {item.linkedOrderId
                                    ? ` • ${t('hotelStaysTools.restoRef', { id: item.linkedOrderId })}`
                                    : ''}
                                </div>
                              </td>
                              <td className="py-1.5 text-center">{item.quantity}</td>
                              <td className="py-1.5 text-right">{formatFcfa(item.unitPriceXof)}</td>
                              <td className="py-1.5 text-right font-bold">{formatFcfa(item.totalXof)}</td>
                            </tr>
                          ))}
                        </tbody>
                      </table>
                    </div>
                  )}

                  <div className="flex justify-end">
                    <div className="w-full max-w-xs space-y-1.5 border-t border-slate-200 pt-3">
                      <div className="flex justify-between text-slate-700 font-semibold">
                        <span>{t('hotelStaysTools.subtotalHotel')}</span>
                        <span>{formatFcfa(hotelSub)}</span>
                      </div>
                      {restoSub > 0 && (
                        <div className="flex justify-between text-orange-700 font-semibold">
                          <span>{t('hotelStaysTools.subtotalResto')}</span>
                          <span>{formatFcfa(restoSub)}</span>
                        </div>
                      )}
                      <div className="flex justify-between text-slate-600">
                        <span>{t('hotelStaysTools.totalHt')}</span>
                        <span>{formatFcfa(data.htAmountXof)}</span>
                      </div>
                      <div className="flex justify-between text-slate-600">
                        <span>{t('hotelStaysTools.vatLabel', { rate: data.vatRatePercent })}</span>
                        <span>{formatFcfa(data.vatAmountXof)}</span>
                      </div>
                      {data.cityTaxTotalXof > 0 && (
                        <div className="flex justify-between text-slate-600">
                          <span>{t('hotelStaysTools.cityTax')}</span>
                          <span>{formatFcfa(data.cityTaxTotalXof)}</span>
                        </div>
                      )}
                      <div className="flex justify-between font-extrabold text-sm border-t border-slate-300 pt-1.5">
                        <span>{t('hotelStaysTools.grandTotal')}</span>
                        <span>{formatFcfa(data.grandTotalXof)}</span>
                      </div>
                      <div className="flex justify-between text-emerald-700 font-bold">
                        <span>{t('hotelStaysTools.totalPaid')}</span>
                        <span>{formatFcfa(data.stay.totalPaidXof)}</span>
                      </div>
                      <div className="flex justify-between font-extrabold text-rose-600">
                        <span>{t('hotelStaysTools.balanceRemaining')}</span>
                        <span>{formatFcfa(data.balanceWithTaxXof)}</span>
                      </div>
                    </div>
                  </div>
                </div>
              );
            })()}

            {(data.stay.payments || []).length > 0 && (
              <div className="border-t border-slate-200 pt-3">
                <div className="text-[10px] font-bold uppercase text-slate-500 mb-1.5">
                  {t('hotelStaysTools.paymentsReceived')}
                </div>
                <div className="space-y-1">
                  {(data.stay.payments || []).map((p) => (
                    <div key={p.id} className="flex justify-between text-slate-600">
                      <span>
                        {formatShortDateFr(p.createdAt)} —{' '}
                        {t(`hotelEnums.paymentMethod.${p.method}`, {
                          defaultValue: HOTEL_PAYMENT_METHOD_LABELS[p.method],
                        })}
                        {p.reference ? ` (${p.reference})` : ''}
                      </span>
                      <span className="font-bold text-slate-900">{formatFcfa(p.amountXof)}</span>
                    </div>
                  ))}
                </div>
              </div>
            )}

            {data.settings.receiptFooter && (
              <div className="border-t border-slate-200 pt-3 text-center text-[10px] text-slate-500">
                {data.settings.receiptFooter}
              </div>
            )}
          </div>
        )}
      </div>
    </div>
  );
}

export function HotelNightAuditModal({
  onClose,
  onRun,
}: {
  onClose: () => void;
  onRun: () => void;
}) {
  const { t } = useTranslation();
  const { notify } = useToast();
  const [audits, setAudits] = useState<HotelNightAudit[]>([]);
  const [auditDate, setAuditDate] = useState(todayIsoDate());
  const [markNoShows, setMarkNoShows] = useState(true);
  const [notes, setNotes] = useState('');
  const [running, setRunning] = useState(false);

  const load = useCallback(async () => {
    try {
      const res = await apiFetch<{ audits: HotelNightAudit[] }>(
        '/api/restaurant/hotel/night-audits',
      );
      setAudits(res.audits || []);
    } catch (err) {
      notify(
        err instanceof Error ? err.message : t('hotelStaysTools.nightAuditLoadError'),
        'error',
      );
    }
  }, [notify, t]);

  useEffect(() => {
    void load();
  }, [load]);

  const handleRun = async (e: React.FormEvent) => {
    e.preventDefault();
    try {
      setRunning(true);
      await apiFetch('/api/restaurant/hotel/night-audits', {
        method: 'POST',
        body: JSON.stringify({ auditDate, markNoShows, notes }),
      });
      notify(t('hotelStaysTools.nightAuditSuccess'), 'success');
      setNotes('');
      await load();
      onRun();
    } catch (err) {
      notify(err instanceof Error ? err.message : t('hotelStaysTools.nightAuditError'), 'error');
    } finally {
      setRunning(false);
    }
  };

  return (
    <div className="fixed inset-0 z-50 flex items-center justify-center bg-black/50 p-4">
      <div className="w-full max-w-2xl rounded-2xl border border-[var(--rm-border)] bg-[var(--rm-surface)] overflow-hidden shadow-2xl">
        <div className="flex items-center justify-between px-5 py-4 border-b border-[var(--rm-border)]">
          <div className="flex items-center gap-2">
            <Moon className="w-4 h-4 text-[#2E8A73] dark:text-[#56C0A6]" />
            <h3 className="text-sm font-extrabold text-[var(--rm-ink)]">
              {t('hotelStaysTools.nightAuditTitle')}
            </h3>
          </div>
          <button type="button" onClick={onClose}>
            <X className="w-4 h-4" />
          </button>
        </div>

        <div className="p-5 space-y-5 max-h-[78vh] overflow-y-auto text-xs">
          <form
            onSubmit={handleRun}
            className="rounded-xl border border-[var(--rm-border)] bg-[var(--rm-surface-muted)]/40 p-4 space-y-3"
          >
            <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
              <div>
                <label className="block text-[11px] font-bold mb-1">
                  {t('hotelStaysTools.auditDate')}
                </label>
                <input
                  type="date"
                  value={auditDate}
                  onChange={(e) => setAuditDate(e.target.value)}
                  className="w-full rounded-xl border border-[var(--rm-border)] bg-[var(--rm-bg)] px-3 py-2"
                />
              </div>
              <div className="flex items-end pb-1">
                <label className="inline-flex items-center gap-2 font-bold">
                  <input
                    type="checkbox"
                    checked={markNoShows}
                    onChange={(e) => setMarkNoShows(e.target.checked)}
                    className="accent-[#2E8A73]"
                  />
                  {t('hotelStaysTools.markNoShows')}
                </label>
              </div>
            </div>
            <input
              type="text"
              value={notes}
              onChange={(e) => setNotes(e.target.value)}
              placeholder={t('hotelStaysTools.notesPlaceholder')}
              className="w-full rounded-xl border border-[var(--rm-border)] bg-[var(--rm-bg)] px-3 py-2"
            />
            <div className="flex flex-wrap items-center justify-end gap-2">
              <button
                type="button"
                onClick={onClose}
                className="px-3.5 py-2 rounded-xl border border-[var(--rm-border)] bg-[var(--rm-surface)] text-xs font-medium text-[var(--rm-ink-muted)] hover:text-[var(--rm-ink)] hover:bg-[var(--rm-surface-hover)] cursor-pointer transition-colors whitespace-nowrap"
              >
                {t('hotelStaysTools.cancel')}
              </button>
              <button
                type="submit"
                disabled={running}
                className="inline-flex items-center gap-1.5 rounded-xl bg-[#2E8A73] px-4 py-2 font-bold text-white hover:bg-[#23725E] disabled:opacity-60 cursor-pointer"
              >
                <Moon className="w-3.5 h-3.5" />
                {running ? t('hotelStaysTools.running') : t('hotelStaysTools.runAudit')}
              </button>
            </div>
          </form>

          <div className="space-y-2">
            <h4 className="font-extrabold text-[var(--rm-ink)]">
              {t('hotelStaysTools.auditHistory')}
            </h4>
            {audits.length === 0 ? (
              <p className="text-[var(--rm-ink-muted)] py-3">{t('hotelStaysTools.noAudits')}</p>
            ) : (
              <div className="divide-y divide-[var(--rm-border)] rounded-xl border border-[var(--rm-border)]">
                {audits.map((a) => (
                  <div key={a.id} className="flex flex-wrap items-center justify-between gap-2 p-3">
                    <div>
                      <div className="font-extrabold">{formatShortDateFr(a.auditDate)}</div>
                      <div className="text-[11px] text-[var(--rm-ink-muted)]">
                        {t('hotelStaysTools.auditRoomsSummary', {
                          occupied: a.occupiedRoomsCount,
                          total: a.totalRoomsCount,
                          rate: a.occupancyRatePercent,
                          noShows: a.noShowsMarked,
                        })}
                      </div>
                    </div>
                    <div className="text-right">
                      <div className="font-bold text-[#1B5B4B] dark:text-[#56C0A6]">
                        {t('hotelStaysTools.nightRevenue', {
                          amount: formatFcfa(a.nightRevenueXof),
                        })}
                      </div>
                      <div className="text-[11px] text-rose-600">
                        {t('hotelStaysTools.receivables', {
                          count: a.pendingBalancesCount,
                          amount: formatFcfa(a.pendingBalancesTotalXof),
                        })}
                      </div>
                    </div>
                  </div>
                ))}
              </div>
            )}
          </div>
        </div>
      </div>
    </div>
  );
}

export function HotelStayMessagesModal({
  stay,
  onClose,
}: {
  stay: HotelStay;
  onClose: () => void;
}) {
  const { t } = useTranslation();
  const { notify } = useToast();
  const [messages, setMessages] = useState<HotelMessageLog[]>([]);
  const [channel, setChannel] = useState<HotelMessageChannel>('WHATSAPP');
  const [eventType, setEventType] = useState<HotelMessageEventType>('BOOKING_CONFIRM');
  const [recipient, setRecipient] = useState(stay.guestPhone || stay.guestEmail || '');
  const [body, setBody] = useState(() =>
    t('hotelStaysTools.msgDefaultConfirm', {
      name: stay.guestName,
      ref: stay.reference,
      room: stay.roomNumber,
      checkIn: formatShortDateFr(stay.checkInDate),
      checkOut: formatShortDateFr(stay.checkOutDate),
    }),
  );
  const [sending, setSending] = useState(false);

  const load = useCallback(async () => {
    try {
      const res = await apiFetch<{ messages: HotelMessageLog[] }>(
        `/api/restaurant/hotel/messages?stayId=${stay.id}`,
      );
      setMessages(res.messages || []);
    } catch {
      // ignore
    }
  }, [stay.id]);

  useEffect(() => {
    void load();
  }, [load]);

  const applyTemplate = (ev: HotelMessageEventType) => {
    setEventType(ev);
    if (ev === 'BOOKING_CONFIRM') {
      setBody(
        t('hotelStaysTools.msgTemplateConfirm', {
          name: stay.guestName,
          ref: stay.reference,
          room: stay.roomNumber,
          checkIn: formatShortDateFr(stay.checkInDate),
          checkOut: formatShortDateFr(stay.checkOutDate),
        }),
      );
    } else if (ev === 'PRE_ARRIVAL') {
      setBody(
        t('hotelStaysTools.msgTemplatePreArrival', {
          name: stay.guestName,
          checkIn: formatShortDateFr(stay.checkInDate),
          ref: stay.reference,
        }),
      );
    } else if (ev === 'CHECK_OUT_RECEIPT') {
      setBody(
        t('hotelStaysTools.msgTemplateCheckout', {
          name: stay.guestName,
          charges: formatFcfa(stay.totalChargesXof),
          paid: formatFcfa(stay.totalPaidXof),
          balance: formatFcfa(stay.balanceDueXof),
        }),
      );
    }
  };

  const handleSend = async (e: React.FormEvent) => {
    e.preventDefault();
    try {
      setSending(true);
      await apiFetch('/api/restaurant/hotel/messages', {
        method: 'POST',
        body: JSON.stringify({
          stayId: stay.id,
          channel,
          eventType,
          recipient,
          subject: t(`hotelEnums.messageEvent.${eventType}`, {
            defaultValue: HOTEL_MESSAGE_EVENT_LABELS[eventType],
          }),
          body,
        }),
      });
      notify(t('hotelStaysTools.msgSaved'), 'success');
      await load();
    } catch (err) {
      notify(err instanceof Error ? err.message : t('hotelStaysTools.msgError'), 'error');
    } finally {
      setSending(false);
    }
  };

  return (
    <div className="fixed inset-0 z-[60] flex items-center justify-center bg-black/50 p-4">
      <div className="w-full max-w-lg rounded-2xl border border-[var(--rm-border)] bg-[var(--rm-surface)] overflow-hidden shadow-2xl">
        <div className="flex items-center justify-between px-5 py-3.5 border-b border-[var(--rm-border)]">
          <div className="flex items-center gap-2 text-sm font-extrabold">
            <Mail className="w-4 h-4 text-[#2E8A73] dark:text-[#56C0A6]" />
            <span>{t('hotelStaysTools.msgTitle', { ref: stay.reference })}</span>
          </div>
          <button type="button" onClick={onClose}>
            <X className="w-4 h-4" />
          </button>
        </div>
        <div className="p-5 space-y-4 text-xs max-h-[75vh] overflow-y-auto">
          <form onSubmit={handleSend} className="space-y-3">
            <div className="grid grid-cols-2 gap-2.5">
              <select
                value={channel}
                onChange={(e) => {
                  const ch = e.target.value as HotelMessageChannel;
                  setChannel(ch);
                  setRecipient(ch === 'EMAIL' ? stay.guestEmail : stay.guestPhone);
                }}
                className="rounded-xl border border-[var(--rm-border)] bg-[var(--rm-bg)] px-3 py-2"
              >
                <option value="WHATSAPP">{t('hotelStaysTools.channelWhatsapp')}</option>
                <option value="SMS">{t('hotelStaysTools.channelSms')}</option>
                <option value="EMAIL">{t('hotelStaysTools.channelEmail')}</option>
              </select>
              <select
                value={eventType}
                onChange={(e) => applyTemplate(e.target.value as HotelMessageEventType)}
                className="rounded-xl border border-[var(--rm-border)] bg-[var(--rm-bg)] px-3 py-2"
              >
                {Object.entries(HOTEL_MESSAGE_EVENT_LABELS).map(([k, v]) => (
                  <option key={k} value={k}>
                    {t(`hotelEnums.messageEvent.${k}`, { defaultValue: v })}
                  </option>
                ))}
              </select>
            </div>
            <input
              required
              value={recipient}
              onChange={(e) => setRecipient(e.target.value)}
              placeholder={t('hotelStaysTools.recipientPlaceholder')}
              className="w-full rounded-xl border border-[var(--rm-border)] bg-[var(--rm-bg)] px-3 py-2"
            />
            <textarea
              required
              rows={3}
              value={body}
              onChange={(e) => setBody(e.target.value)}
              className="w-full rounded-xl border border-[var(--rm-border)] bg-[var(--rm-bg)] px-3 py-2"
            />
            <button
              type="submit"
              disabled={sending}
              className="inline-flex items-center gap-1.5 rounded-xl bg-[#2E8A73] px-4 py-2 font-bold text-white"
            >
              <Send className="w-3.5 h-3.5" />
              {sending ? t('hotelStaysTools.sending') : t('hotelStaysTools.saveAndSend')}
            </button>
          </form>

          <div className="space-y-1.5 border-t border-[var(--rm-border)] pt-3">
            <div className="font-bold text-[var(--rm-ink-muted)]">
              {t('hotelStaysTools.historyCount', { count: messages.length })}
            </div>
            {messages.map((m) => (
              <div
                key={m.id}
                className="rounded-xl border border-[var(--rm-border)] p-2.5 space-y-1"
              >
                <div className="flex justify-between font-bold">
                  <span>
                    {m.channel} •{' '}
                    {t(`hotelEnums.messageEvent.${m.eventType}`, {
                      defaultValue: HOTEL_MESSAGE_EVENT_LABELS[m.eventType],
                    })}
                  </span>
                  <span className="text-[10px] text-[var(--rm-ink-muted)]">
                    {formatShortDateFr(m.createdAt)}
                  </span>
                </div>
                <div className="text-[var(--rm-ink-muted)]">{m.body}</div>
              </div>
            ))}
          </div>
        </div>
      </div>
    </div>
  );
}
