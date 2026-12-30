import React, { useCallback, useEffect, useMemo, useState } from 'react';
import { Link, useSearchParams } from 'react-router-dom';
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
} from '../../../components/SignaturePad';
import { RestaurantLayout } from '../../RestaurantLayout';
import { useAuth } from '../../../app/providers/AuthProvider';
import { useToast } from '../../../components/Toast';
import { ConfirmDialog } from '../../../components/ConfirmDialog';
import { apiFetch } from '../../../services/api';
import {
  formatFcfa,
  parseIntInput,
  preventDecimalKeyDown,
} from '../../../utils/format';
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
} from '../../../shared/hotel';
import { formatShortDateFr, STAY_STATUS_BADGE, todayIsoDate } from '../hotelUi';
import { HotelInvoiceModal, HotelStayMessagesModal } from '../HotelStaysTools';
import {
  type CashierWorkspace,
  type FolioTab,
  type OpenRestaurantOrder,
  type QuickExtraPreset,
  type StayFilterTab,
} from './cashierConstants';

export function useHotelCashierController() {
  const { can } = useAuth();
  const { notify } = useToast();
  const [searchParams, setSearchParams] = useSearchParams();
  const canWrite = can('hotel:write');
  const canManageCash = can('finance:write');
  const todayIso = useMemo(() => todayIsoDate(), []);

  const [stays, setStays] = useState<HotelStay[]>([]);
  const [workspace, setWorkspace] = useState<CashierWorkspace | null>(null);
  const [loading, setLoading] = useState(true);
  const [busy, setBusy] = useState(false);

  const [filterTab, setFilterTab] = useState<StayFilterTab>('CHECKED_IN');
  const [search, setSearch] = useState('');
  const [selectedStayId, setSelectedStayId] = useState<string>('');
  const [selectedStay, setSelectedStay] = useState<HotelStay | null>(null);
  const [folioTab, setFolioTab] = useState<FolioTab>('folio');
  const [pendingChargeOrder, setPendingChargeOrder] = useState<OpenRestaurantOrder | null>(null);
  const [confirmDeleteFolioItem, setConfirmDeleteFolioItem] = useState<{
    id: string;
    description: string;
  } | null>(null);
  const [chargeSignatureUrl, setChargeSignatureUrl] = useState<string | null>(null);
  const [chargeSignerName, setChargeSignerName] = useState('');
  const [viewingSignatureItem, setViewingSignatureItem] = useState<HotelFolioItem | null>(null);

  // Extra custom form
  const [extraForm, setExtraForm] = useState({
    category: 'OTHER' as HotelFolioCategory,
    description: '',
    quantity: 1,
    unitPriceXof: 5000,
  });

  // Quick room-service restaurant order form
  const [restoForm, setRestoForm] = useState({
    category: 'ROOM_SERVICE' as 'ROOM_SERVICE' | 'BREAKFAST' | 'MINIBAR' | 'OTHER',
    description: '',
    quantity: 1,
    unitPriceXof: 8000,
    notes: '',
  });

  // Cashier payment form
  const [payAmountXof, setPayAmountXof] = useState<number>(0);
  const [payMethod, setPayMethod] = useState<HotelPaymentMethod>('CASH');
  const [cashTenderedXof, setCashTenderedXof] = useState<number>(0);
  const [payRef, setPayRef] = useState('');
  const [payNotes, setPayNotes] = useState('');
  const [allowPendingBalance, setAllowPendingBalance] = useState(false);

  // Modals
  const [invoiceStayId, setInvoiceStayId] = useState<string | null>(null);
  const [messageStay, setMessageStay] = useState<HotelStay | null>(null);
  const [cashDrawerOpen, setCashDrawerOpen] = useState(false);
  const [openingFloatXof, setOpeningFloatXof] = useState(50000);
  const [countedCashXof, setCountedCashXof] = useState(0);
  const [shiftNotes, setShiftNotes] = useState('');

  const loadAll = useCallback(async () => {
    try {
      setLoading(true);
      const [staysRes, wsRes] = await Promise.all([
        apiFetch<{ stays: HotelStay[] }>('/api/restaurant/hotel/stays'),
        apiFetch<CashierWorkspace>('/api/restaurant/hotel/cashier/workspace'),
      ]);
      const activeStays = (staysRes.stays || []).filter(
        (s) => s.status !== 'CANCELLED' && s.status !== 'NO_SHOW',
      );
      setStays(activeStays);
      setWorkspace(wsRes);
      if (wsRes.openSession) {
        setCountedCashXof(wsRes.openSession.expectedCashXof);
      }
      setSelectedStayId((prev) => {
        if (prev && activeStays.some((s) => s.id === prev)) return prev;
        const checkedIn = activeStays.find((s) => s.status === 'CHECKED_IN');
        return checkedIn?.id || activeStays[0]?.id || '';
      });
    } catch (err) {
      notify(err instanceof Error ? err.message : 'Erreur chargement caisse hôtel.', 'error');
    } finally {
      setLoading(false);
    }
  }, [notify]);

  const loadStayDetail = useCallback(
    async (stayId: string) => {
      if (!stayId) {
        setSelectedStay(null);
        return;
      }
      try {
        const res = await apiFetch<{ stay: HotelStay }>(
          `/api/restaurant/hotel/stays/${encodeURIComponent(stayId)}`,
        );
        setSelectedStay(res.stay);
        const due = res.stay.balanceDueXof || 0;
        setPayAmountXof(due);
        setCashTenderedXof(due);
        setAllowPendingBalance(false);
      } catch (err) {
        notify(err instanceof Error ? err.message : 'Impossible d’ouvrir le folio.', 'error');
      }
    },
    [notify],
  );

  useEffect(() => {
    void loadAll();
  }, [loadAll]);

  useEffect(() => {
    const stayIdParam = searchParams.get('stayId');
    if (stayIdParam) {
      setSelectedStayId(stayIdParam);
      const next = new URLSearchParams(searchParams);
      next.delete('stayId');
      setSearchParams(next, { replace: true });
    }
  }, [searchParams, setSearchParams]);

  useEffect(() => {
    if (selectedStayId) {
      void loadStayDetail(selectedStayId);
    } else {
      setSelectedStay(null);
    }
  }, [selectedStayId, loadStayDetail]);

  const handleRealtime = useCallback(
    (eventType: string) => {
      if (eventType === 'hotel:updated' || eventType === 'order:updated') {
        void loadAll();
        if (selectedStayId) void loadStayDetail(selectedStayId);
      }
    },
    [loadAll, loadStayDetail, selectedStayId],
  );

  const filteredStays = useMemo(() => {
    const q = search.trim().toLowerCase();
    return stays.filter((s) => {
      if (filterTab === 'CHECKED_IN' && s.status !== 'CHECKED_IN') return false;
      if (filterTab === 'DEPARTURES' && !(s.status === 'CHECKED_IN' && s.checkOutDate <= todayIso))
        return false;
      if (filterTab === 'UNPAID' && s.balanceDueXof <= 0) return false;
      if (filterTab === 'RESERVED' && s.status !== 'RESERVED') return false;
      if (!q) return true;
      return (
        (s.roomNumber || '').toLowerCase().includes(q) ||
        s.guestName.toLowerCase().includes(q) ||
        s.reference.toLowerCase().includes(q) ||
        s.guestPhone.toLowerCase().includes(q)
      );
    });
  }, [stays, filterTab, search, todayIso]);

  const stats = useMemo(() => {
    const checkedIn = stays.filter((s) => s.status === 'CHECKED_IN');
    const unpaid = stays.filter((s) => s.balanceDueXof > 0);
    return {
      occupiedCount: checkedIn.length,
      departuresCount: checkedIn.filter((s) => s.checkOutDate <= todayIso).length,
      unpaidTotalXof: unpaid.reduce((sum, s) => sum + s.balanceDueXof, 0),
      unpaidCount: unpaid.length,
    };
  }, [stays, todayIso]);

  const cashChangeXof =
    payMethod === 'CASH' && cashTenderedXof > payAmountXof
      ? cashTenderedXof - payAmountXof
      : 0;

  const isWritableStay =
    canWrite &&
    selectedStay != null &&
    (selectedStay.status === 'RESERVED' || selectedStay.status === 'CHECKED_IN');

  const syncStayState = (updated: HotelStay) => {
    setSelectedStay(updated);
    const due = updated.balanceDueXof || 0;
    setPayAmountXof(due);
    setCashTenderedXof(due);
    void loadAll();
  };

  const handleAddQuickExtra = async (preset: QuickExtraPreset) => {
    if (!selectedStay || !isWritableStay) return;
    const price = preset.useNightlyRate
      ? selectedStay.nightlyRateXof || preset.defaultPriceXof
      : preset.defaultPriceXof;
    try {
      setBusy(true);
      const res = await apiFetch<{ stay: HotelStay }>(
        `/api/restaurant/hotel/stays/${selectedStay.id}/folio-items`,
        {
          method: 'POST',
          body: JSON.stringify({
            category: preset.category,
            description: preset.label,
            quantity: 1,
            unitPriceXof: price,
          }),
        },
      );
      syncStayState(res.stay);
      notify(`Ajouté : ${preset.label} (${formatFcfa(price)})`, 'success');
    } catch (err) {
      notify(err instanceof Error ? err.message : 'Ajout impossible.', 'error');
    } finally {
      setBusy(false);
    }
  };

  const handleAddCustomExtra = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!selectedStay || !isWritableStay) return;
    if (extraForm.description.trim().length < 2) {
      notify('Saisissez un libellé de prestation.', 'error');
      return;
    }
    try {
      setBusy(true);
      const res = await apiFetch<{ stay: HotelStay }>(
        `/api/restaurant/hotel/stays/${selectedStay.id}/folio-items`,
        {
          method: 'POST',
          body: JSON.stringify({
            category: extraForm.category,
            description: extraForm.description.trim(),
            quantity: Math.max(1, Number(extraForm.quantity)),
            unitPriceXof: Math.max(0, Number(extraForm.unitPriceXof)),
          }),
        },
      );
      syncStayState(res.stay);
      setExtraForm({ ...extraForm, description: '', quantity: 1 });
      notify('Extra ajouté au compte de la chambre.', 'success');
    } catch (err) {
      notify(err instanceof Error ? err.message : 'Ajout impossible.', 'error');
    } finally {
      setBusy(false);
    }
  };

  const handleDeleteFolioItem = async () => {
    if (!selectedStay || !isWritableStay || !confirmDeleteFolioItem) return;
    try {
      setBusy(true);
      const res = await apiFetch<{ stay: HotelStay }>(
        `/api/restaurant/hotel/stays/${selectedStay.id}/folio-items/${confirmDeleteFolioItem.id}`,
        { method: 'DELETE' },
      );
      syncStayState(res.stay);
      setConfirmDeleteFolioItem(null);
      notify('Ligne retirée du folio.', 'success');
    } catch (err) {
      notify(err instanceof Error ? err.message : 'Suppression impossible.', 'error');
    } finally {
      setBusy(false);
    }
  };

  const openChargeSignatureModal = (ord: OpenRestaurantOrder) => {
    if (!selectedStay || !isWritableStay) return;
    setPendingChargeOrder(ord);
    setChargeSignatureUrl(null);
    setChargeSignerName(selectedStay.guestName || '');
  };

  const handleChargeRestaurantOrder = async () => {
    if (!selectedStay || !isWritableStay || !pendingChargeOrder) return;
    if (!chargeSignatureUrl) {
      notify('La signature numérique du client est requise.', 'error');
      return;
    }
    const signer = (chargeSignerName || selectedStay.guestName || 'Client').trim();
    if (signer.length < 2) {
      notify('Veuillez saisir le nom du signataire.', 'error');
      return;
    }
    const ord = pendingChargeOrder;
    try {
      setBusy(true);
      const res = await apiFetch<{ stay: HotelStay }>('/api/restaurant/hotel/pos/charge-room', {
        method: 'POST',
        body: JSON.stringify({
          stayId: selectedStay.id,
          orderId: ord.id,
          description: `Addition restaurant ${ord.orderNumber} (${ord.customerName})`,
          amountXof: ord.remainingXof,
          category: 'ROOM_SERVICE',
          signatureDataUrl: chargeSignatureUrl,
          signedByName: signer,
        }),
      });
      syncStayState(res.stay);
      setPendingChargeOrder(null);
      setChargeSignatureUrl(null);
      notify(
        `Commande ${ord.orderNumber} signée par ${signer} et imputée sur la chambre ${selectedStay.roomNumber || ''}.`,
        'success',
      );
    } catch (err) {
      notify(err instanceof Error ? err.message : 'Imputation impossible.', 'error');
    } finally {
      setBusy(false);
    }
  };

  const handleSendRoomService = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!selectedStay || !isWritableStay) return;
    if (restoForm.description.trim().length < 2) {
      notify('Saisissez la description de la commande.', 'error');
      return;
    }
    try {
      setBusy(true);
      const res = await apiFetch<{ stay: HotelStay; orderNumber: string }>(
        `/api/restaurant/hotel/stays/${selectedStay.id}/restaurant-order`,
        {
          method: 'POST',
          body: JSON.stringify({
            category: restoForm.category,
            description: restoForm.description.trim(),
            quantity: Math.max(1, Number(restoForm.quantity)),
            unitPriceXof: Math.max(1, Number(restoForm.unitPriceXof)),
            notes: restoForm.notes.trim(),
          }),
        },
      );
      syncStayState(res.stay);
      setRestoForm({ ...restoForm, description: '', quantity: 1, notes: '' });
      notify(`Ticket ${res.orderNumber} transmis et ajouté au folio.`, 'success');
    } catch (err) {
      notify(err instanceof Error ? err.message : 'Impossible d’envoyer la commande.', 'error');
    } finally {
      setBusy(false);
    }
  };

  const handleRecordPayment = async () => {
    if (!selectedStay || !canWrite) return;
    if (payAmountXof <= 0) {
      notify('Saisissez un montant supérieur à 0 FCFA.', 'error');
      return;
    }
    try {
      setBusy(true);
      const res = await apiFetch<{ stay: HotelStay }>(
        `/api/restaurant/hotel/stays/${selectedStay.id}/payments`,
        {
          method: 'POST',
          body: JSON.stringify({
            amountXof: Math.round(payAmountXof),
            method: payMethod,
            reference: payRef.trim(),
            notes: payNotes.trim(),
          }),
        },
      );
      syncStayState(res.stay);
      setPayRef('');
      setPayNotes('');
      notify(`Encaissement ${formatFcfa(payAmountXof)} enregistré.`, 'success');
    } catch (err) {
      notify(err instanceof Error ? err.message : 'Encaissement refusé.', 'error');
    } finally {
      setBusy(false);
    }
  };

  const handlePayAndCheckOut = async () => {
    if (!selectedStay || !canWrite) return;
    const due = selectedStay.balanceDueXof || 0;
    const payNow = due > 0 ? Math.max(0, Math.round(payAmountXof)) : 0;
    try {
      setBusy(true);
      const res = await apiFetch<{ stay: HotelStay }>(
        `/api/restaurant/hotel/stays/${selectedStay.id}/check-out`,
        {
          method: 'POST',
          body: JSON.stringify({
            paymentAmountXof: payNow,
            paymentMethod: payMethod,
            paymentReference: payRef.trim(),
            allowPendingBalance,
            notes: payNotes.trim(),
          }),
        },
      );
      syncStayState(res.stay);
      setPayRef('');
      setPayNotes('');
      notify(
        'Check-out validé : chambre passée en « À nettoyer » et folio clôturé.',
        'success',
      );
    } catch (err) {
      notify(err instanceof Error ? err.message : 'Check-out impossible.', 'error');
    } finally {
      setBusy(false);
    }
  };

  const handleQuickCheckIn = async () => {
    if (!selectedStay || !canWrite) return;
    try {
      setBusy(true);
      const res = await apiFetch<{ stay: HotelStay }>(
        `/api/restaurant/hotel/stays/${selectedStay.id}/check-in`,
        { method: 'POST' },
      );
      syncStayState(res.stay);
      notify('Check-in effectué : chambre passée en occupée.', 'success');
    } catch (err) {
      notify(err instanceof Error ? err.message : 'Check-in impossible.', 'error');
    } finally {
      setBusy(false);
    }
  };

  const handleOpenCashSession = async (e: React.FormEvent) => {
    e.preventDefault();
    try {
      setBusy(true);
      await apiFetch('/api/restaurant/hotel/finance/cash-sessions/open', {
        method: 'POST',
        body: JSON.stringify({
          openingFloatXof: Math.max(0, Math.round(openingFloatXof)),
          notes: shiftNotes.trim(),
        }),
      });
      setShiftNotes('');
      notify('Caisse réception ouverte.', 'success');
      await loadAll();
    } catch (err) {
      notify(err instanceof Error ? err.message : 'Ouverture impossible.', 'error');
    } finally {
      setBusy(false);
    }
  };

  const handleCloseCashSession = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!workspace?.openSession) return;
    try {
      setBusy(true);
      const res = await apiFetch<{ session: HotelCashSession }>(
        `/api/restaurant/hotel/finance/cash-sessions/${workspace.openSession.id}/close`,
        {
          method: 'POST',
          body: JSON.stringify({
            countedCashXof: Math.max(0, Math.round(countedCashXof)),
            notes: shiftNotes.trim(),
          }),
        },
      );
      setShiftNotes('');
      setCashDrawerOpen(false);
      notify(
        `Caisse clôturée (écart : ${formatFcfa(res.session.varianceXof)}).`,
        'success',
      );
      await loadAll();
    } catch (err) {
      notify(err instanceof Error ? err.message : 'Clôture impossible.', 'error');
    } finally {
      setBusy(false);
    }
  };

  const openSession = workspace?.openSession || null;
  const shiftVariancePreview = openSession ? countedCashXof - openSession.expectedCashXof : 0;


  return {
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
  };
}
