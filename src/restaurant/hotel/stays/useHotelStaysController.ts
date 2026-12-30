import React, { useCallback, useEffect, useMemo, useState } from 'react';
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

export function useHotelStaysController() {
  const { can } = useAuth();
  const { notify } = useToast();
  const canWrite = can('hotel:write');
  const canManage = can('hotel:manage');
  const [searchParams, setSearchParams] = useSearchParams();

  const initialStatus = (searchParams.get('status') as HotelStayStatus | null) || 'ALL';
  const [statusFilter, setStatusFilter] = useState<'ALL' | HotelStayStatus>(
    initialStatus || 'ALL',
  );
  const [search, setSearch] = useState('');
  const [stays, setStays] = useState<HotelStay[]>([]);
  const [rooms, setRooms] = useState<HotelRoom[]>([]);
  const [companies, setCompanies] = useState<HotelCompany[]>([]);
  const [guests, setGuests] = useState<HotelGuest[]>([]);
  const [guestSearch, setGuestSearch] = useState('');
  const [guestMenuOpen, setGuestMenuOpen] = useState(false);
  const [loading, setLoading] = useState(true);

  // Create stay modal
  const [createOpen, setCreateOpen] = useState(false);
  const [bookingMode, setBookingMode] = useState<'SINGLE' | 'MULTI'>('SINGLE');
  const [selectedRoomIds, setSelectedRoomIds] = useState<string[]>([]);
  const [idempotencyKey, setIdempotencyKey] = useState('');
  const [availableRooms, setAvailableRooms] = useState<HotelRoom[]>([]);
  const [checkingAvail, setCheckingAvail] = useState(false);
  const [conflictInfo, setConflictInfo] = useState<{
    conflict: boolean;
    message?: string;
  } | null>(null);
  const [liveQuote, setLiveQuote] = useState<HotelPriceQuote | null>(null);
  const [quoteLoading, setQuoteLoading] = useState(false);
  const [quoteError, setQuoteError] = useState<string | null>(null);
  const [stayForm, setStayForm] = useState({
    roomId: '',
    guestId: '',
    guestName: '',
    guestPhone: '',
    guestEmail: '',
    guestIdType: 'CNI' as HotelIdType,
    guestIdNumber: '',
    allowBlacklistedOverride: false,
    blacklistOverrideReason: '',
    allowCreditLimitOverride: false,
    creditLimitOverrideReason: '',
    adults: 1,
    children: 0,
    checkInDate: todayIsoDate(),
    checkOutDate: addDaysIsoDate(todayIsoDate(), 1),
    nightlyRateXof: 0,
    overrideNightlyRateXof: '' as string,
    manualDiscountXof: 0,
    manualDiscountReason: '',
    promoCode: '',
    companyId: '',
    source: 'DIRECT',
    boardPlan: 'RO' as HotelBoardPlan,
    notes: '',
    checkInNow: false,
    depositAmountXof: 0,
    depositMethod: 'CASH' as HotelPaymentMethod,
  });
  const [invoiceStayId, setInvoiceStayId] = useState<string | null>(null);
  const [nightAuditOpen, setNightAuditOpen] = useState(false);
  const [messageStay, setMessageStay] = useState<HotelStay | null>(null);
  const [viewingSignatureItem, setViewingSignatureItem] = useState<HotelFolioItem | null>(null);

  // Edit stay, cancel reason & history modals
  const [editStayOpen, setEditStayOpen] = useState(false);
  const [editStayForm, setEditStayForm] = useState({
    roomId: '',
    guestId: '',
    checkInDate: '',
    checkOutDate: '',
    promoCode: '',
    companyId: '',
    notes: '',
    allowBlacklistedOverride: false,
    blacklistOverrideReason: '',
    allowCreditLimitOverride: false,
    creditLimitOverrideReason: '',
  });
  const [cancelModal, setCancelModal] = useState<{
    action: 'cancel' | 'no-show';
    stayId: string;
    reference: string;
  } | null>(null);
  const [cancelReason, setCancelReason] = useState('');
  const [historyModal, setHistoryModal] = useState<{
    reference: string;
    entries: HotelStayHistoryEntry[];
  } | null>(null);

  // Folio / detail modal
  const [selectedStay, setSelectedStay] = useState<HotelStay | null>(null);
  const [folioForm, setFolioForm] = useState({
    category: 'LAUNDRY' as HotelFolioCategory,
    description: '',
    quantity: 1,
    unitPriceXof: 5000,
  });
  const [restoOrderForm, setRestoOrderForm] = useState({
    category: 'ROOM_SERVICE' as 'ROOM_SERVICE' | 'BREAKFAST' | 'MINIBAR' | 'OTHER',
    description: '',
    quantity: 1,
    unitPriceXof: 5000,
    notes: '',
  });
  const [paymentForm, setPaymentForm] = useState({
    amountXof: 0,
    method: 'WAVE' as HotelPaymentMethod,
    reference: '',
    notes: '',
  });
  const [allowPendingBalance, setAllowPendingBalance] = useState(false);
  const [busy, setBusy] = useState(false);
  const [confirmDeleteFolioItem, setConfirmDeleteFolioItem] = useState<{
    id: string;
    description: string;
  } | null>(null);

  const loadData = useCallback(async () => {
    try {
      setLoading(true);
      const qs = new URLSearchParams();
      if (statusFilter !== 'ALL') qs.set('status', statusFilter);
      if (search.trim()) qs.set('search', search.trim());
      const [staysRes, roomsRes, companiesRes, guestsRes] = await Promise.all([
        apiFetch<{ stays: HotelStay[] }>(
          `/api/restaurant/hotel/stays${qs.toString() ? `?${qs.toString()}` : ''}`,
        ),
        apiFetch<{ rooms: HotelRoom[] }>('/api/restaurant/hotel/rooms'),
        apiFetch<{ companies: HotelCompany[] }>('/api/restaurant/hotel/companies').catch(() => ({
          companies: [] as HotelCompany[],
        })),
        apiFetch<{ guests: HotelGuest[] }>('/api/restaurant/hotel/guests').catch(() => ({
          guests: [] as HotelGuest[],
        })),
      ]);
      setStays(staysRes.stays);
      setRooms(roomsRes.rooms.filter((r) => r.active));
      setCompanies((companiesRes.companies || []).filter((c) => c.active));
      setGuests((guestsRes.guests || []).filter((g) => !g.anonymizedAt));
    } catch (err) {
      notify(err instanceof Error ? err.message : 'Erreur de chargement.', 'error');
    } finally {
      setLoading(false);
    }
  }, [notify, statusFilter, search]);

  useEffect(() => {
    void loadData();
  }, [loadData]);

  const openStayDetail = useCallback(
    async (stayId: string) => {
      try {
        const res = await apiFetch<{ stay: HotelStay }>(
          `/api/restaurant/hotel/stays/${stayId}`,
        );
        setSelectedStay(res.stay);
        setPaymentForm((prev) => ({ ...prev, amountXof: res.stay.balanceDueXof || 0 }));
        setAllowPendingBalance(false);
      } catch (err) {
        notify(err instanceof Error ? err.message : 'Impossible d’ouvrir le folio.', 'error');
      }
    },
    [notify],
  );

  const selectCrmGuest = useCallback((g: HotelGuest | null) => {
    if (!g) {
      setStayForm((prev) => ({
        ...prev,
        guestId: '',
        allowBlacklistedOverride: false,
        blacklistOverrideReason: '',
      }));
      setGuestSearch('');
      setGuestMenuOpen(false);
      return;
    }
    setStayForm((prev) => ({
      ...prev,
      guestId: g.id,
      guestName: g.fullName,
      guestPhone: g.phone || '',
      guestEmail: g.email || '',
      guestIdType: g.idType || 'CNI',
      guestIdNumber: '',
      companyId: g.companyId || prev.companyId,
      allowBlacklistedOverride: false,
      blacklistOverrideReason: '',
    }));
    setGuestSearch(g.fullName);
    setGuestMenuOpen(false);
  }, []);

  // Check URL query params (?new=1, ?roomId=..., ?stayId=..., ?guestId=...)
  useEffect(() => {
    const stayIdParam = searchParams.get('stayId');
    const newParam = searchParams.get('new');
    const roomIdParam = searchParams.get('roomId');
    const guestIdParam = searchParams.get('guestId');
    if (stayIdParam) {
      void openStayDetail(stayIdParam);
      const next = new URLSearchParams(searchParams);
      next.delete('stayId');
      setSearchParams(next, { replace: true });
    } else if (guestIdParam && canWrite) {
      const targetGuest = guests.find((g) => g.id === guestIdParam);
      if (targetGuest) {
        selectCrmGuest(targetGuest);
        setIdempotencyKey(`stay_${Date.now()}_${Math.random().toString(36).slice(2, 10)}`);
        setBookingMode('SINGLE');
        setSelectedRoomIds(roomIdParam ? [roomIdParam] : []);
        setCreateOpen(true);
        const next = new URLSearchParams(searchParams);
        next.delete('guestId');
        next.delete('new');
        next.delete('roomId');
        setSearchParams(next, { replace: true });
      }
    } else if (newParam === '1' && canWrite) {
      const targetRoom = roomIdParam ? rooms.find((r) => r.id === roomIdParam) : undefined;
      setStayForm((prev) => ({
        ...prev,
        roomId: roomIdParam || prev.roomId,
        nightlyRateXof: targetRoom?.baseRateXof ?? prev.nightlyRateXof,
      }));
      setIdempotencyKey(`stay_${Date.now()}_${Math.random().toString(36).slice(2, 10)}`);
      setBookingMode('SINGLE');
      setSelectedRoomIds(roomIdParam ? [roomIdParam] : []);
      setCreateOpen(true);
      const next = new URLSearchParams(searchParams);
      next.delete('new');
      next.delete('roomId');
      setSearchParams(next, { replace: true });
    }
  }, [searchParams, setSearchParams, openStayDetail, canWrite, rooms, guests, selectCrmGuest]);

  // Availability check inside creation modal
  useEffect(() => {
    if (!createOpen) return;
    if (!stayForm.checkInDate || !stayForm.checkOutDate) return;
    if (stayForm.checkOutDate <= stayForm.checkInDate) {
      setAvailableRooms([]);
      return;
    }
    let cancelled = false;
    setCheckingAvail(true);
    apiFetch<{ rooms: HotelRoom[] }>(
      `/api/restaurant/hotel/availability?checkIn=${encodeURIComponent(stayForm.checkInDate)}&checkOut=${encodeURIComponent(stayForm.checkOutDate)}`,
    )
      .then((res) => {
        if (cancelled) return;
        setAvailableRooms(res.rooms);
        if (res.rooms.length > 0 && !res.rooms.some((r) => r.id === stayForm.roomId)) {
          setStayForm((prev) => ({
            ...prev,
            roomId: res.rooms[0].id,
            nightlyRateXof: res.rooms[0].baseRateXof || 0,
          }));
        }
      })
      .catch(() => {
        if (!cancelled) setAvailableRooms([]);
      })
      .finally(() => {
        if (!cancelled) setCheckingAvail(false);
      });
    return () => {
      cancelled = true;
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [createOpen, stayForm.checkInDate, stayForm.checkOutDate]);

  // Real-time conflict check on selected room
  useEffect(() => {
    if (!createOpen || bookingMode !== 'SINGLE' || !stayForm.roomId) {
      setConflictInfo(null);
      return;
    }
    if (!stayForm.checkInDate || !stayForm.checkOutDate || stayForm.checkOutDate <= stayForm.checkInDate) {
      setConflictInfo(null);
      return;
    }
    let cancelled = false;
    apiFetch<{ available: boolean; conflictMessage?: string | null }>(
      `/api/restaurant/hotel/availability/conflict?roomId=${encodeURIComponent(stayForm.roomId)}&checkIn=${encodeURIComponent(stayForm.checkInDate)}&checkOut=${encodeURIComponent(stayForm.checkOutDate)}`,
    )
      .then((res) => {
        if (cancelled) return;
        setConflictInfo({
          conflict: res.available === false,
          message: res.conflictMessage || undefined,
        });
      })
      .catch(() => {
        if (!cancelled) setConflictInfo(null);
      });
    return () => {
      cancelled = true;
    };
  }, [createOpen, bookingMode, stayForm.roomId, stayForm.checkInDate, stayForm.checkOutDate]);

  // Debounced live certified price quote
  useEffect(() => {
    if (!createOpen || !stayForm.checkInDate || !stayForm.checkOutDate || stayForm.checkOutDate <= stayForm.checkInDate) {
      setLiveQuote(null);
      setQuoteError(null);
      return;
    }
    const targetRoomId = bookingMode === 'MULTI' ? selectedRoomIds[0] : stayForm.roomId;
    const roomObj = rooms.find((r) => r.id === targetRoomId) || availableRooms.find((r) => r.id === targetRoomId);
    if (!roomObj?.roomTypeId) {
      setLiveQuote(null);
      return;
    }
    const timer = window.setTimeout(() => {
      const qs = new URLSearchParams({
        roomTypeId: roomObj.roomTypeId,
        checkInDate: stayForm.checkInDate,
        checkOutDate: stayForm.checkOutDate,
      });
      if (stayForm.promoCode.trim()) qs.set('promoCode', stayForm.promoCode.trim());
      if (stayForm.companyId) qs.set('companyId', stayForm.companyId);
      if (canManage && stayForm.overrideNightlyRateXof !== '') {
        qs.set('overrideNightlyRateXof', String(Math.max(0, Math.round(Number(stayForm.overrideNightlyRateXof)))));
      }
      if (canManage && Number(stayForm.manualDiscountXof) > 0) {
        qs.set('manualDiscountXof', String(Math.round(Number(stayForm.manualDiscountXof))));
      }
      setQuoteLoading(true);
      setQuoteError(null);
      apiFetch<{ quote: HotelPriceQuote }>(`/api/restaurant/hotel/price-quote?${qs.toString()}`)
        .then((res) => {
          setLiveQuote(res.quote);
        })
        .catch((err) => {
          setLiveQuote(null);
          setQuoteError(err instanceof Error ? err.message : 'Erreur calcul devis.');
        })
        .finally(() => setQuoteLoading(false));
    }, 260);
    return () => window.clearTimeout(timer);
  }, [
    createOpen,
    bookingMode,
    selectedRoomIds,
    stayForm.roomId,
    stayForm.checkInDate,
    stayForm.checkOutDate,
    stayForm.promoCode,
    stayForm.companyId,
    stayForm.overrideNightlyRateXof,
    stayForm.manualDiscountXof,
    canManage,
    rooms,
    availableRooms,
  ]);

  const previewNights = useMemo(
    () => computeHotelNights(stayForm.checkInDate, stayForm.checkOutDate),
    [stayForm.checkInDate, stayForm.checkOutDate],
  );
  const previewTotal = liveQuote
    ? liveQuote.grandTotalXof ?? liveQuote.totalXof + liveQuote.cityTaxTotalXof
    : previewNights * Number(stayForm.nightlyRateXof || 0);

  const selectedCrmGuest = useMemo(
    () => (stayForm.guestId ? guests.find((g) => g.id === stayForm.guestId) || null : null),
    [guests, stayForm.guestId],
  );
  const selectedCompany = useMemo(
    () => (stayForm.companyId ? companies.find((c) => c.id === stayForm.companyId) || null : null),
    [companies, stayForm.companyId],
  );
  const filteredCrmGuests = useMemo(() => {
    const q = guestSearch.trim().toLowerCase();
    if (!q) return guests.slice(0, 8);
    return guests
      .filter(
        (g) =>
          g.fullName.toLowerCase().includes(q) ||
          (g.phone || '').toLowerCase().includes(q) ||
          (g.email || '').toLowerCase().includes(q),
      )
      .slice(0, 8);
  }, [guests, guestSearch]);

  const stayEstimateTotal =
    bookingMode === 'MULTI' ? previewTotal * Math.max(1, selectedRoomIds.length) : previewTotal;
  const companyProjectedBalance = selectedCompany
    ? (selectedCompany.outstandingBalanceXof || 0) + stayEstimateTotal
    : 0;
  const companyWillExceedCredit = Boolean(
    selectedCompany &&
      selectedCompany.creditLimitXof > 0 &&
      selectedCompany.creditBlockEnabled !== false &&
      companyProjectedBalance > selectedCompany.creditLimitXof,
  );
  const blacklistBlockedForUser = Boolean(
    selectedCrmGuest?.blacklisted &&
      (!canManage ||
        !stayForm.allowBlacklistedOverride ||
        stayForm.blacklistOverrideReason.trim().length < 5),
  );
  const creditBlockedForUser = Boolean(
    companyWillExceedCredit &&
      (!canManage ||
        !stayForm.allowCreditLimitOverride ||
        stayForm.creditLimitOverrideReason.trim().length < 5),
  );
  const editSelectedGuest = useMemo(
    () => (editStayForm.guestId ? guests.find((g) => g.id === editStayForm.guestId) || null : null),
    [guests, editStayForm.guestId],
  );

  const openCreateModal = () => {
    setIdempotencyKey(`stay_${Date.now()}_${Math.random().toString(36).slice(2, 10)}`);
    setBookingMode('SINGLE');
    setSelectedRoomIds([]);
    setConflictInfo(null);
    setLiveQuote(null);
    setQuoteError(null);
    setGuestMenuOpen(false);
    setCreateOpen(true);
  };

  const handleCreateStay = async (e: React.FormEvent) => {
    e.preventDefault();
    if (busy) return;
    try {
      setBusy(true);
      const overrideVal =
        canManage && stayForm.overrideNightlyRateXof !== ''
          ? Math.max(0, Math.round(Number(stayForm.overrideNightlyRateXof)))
          : null;
      const manualDiscVal =
        canManage && Number(stayForm.manualDiscountXof) > 0
          ? Math.round(Number(stayForm.manualDiscountXof))
          : 0;

      const commonPayload = {
        guestId: stayForm.guestId || null,
        guestName: stayForm.guestName,
        guestPhone: stayForm.guestPhone,
        guestEmail: stayForm.guestEmail,
        guestIdType: stayForm.guestIdType,
        guestIdNumber: stayForm.guestIdNumber,
        allowBlacklistedOverride: canManage ? stayForm.allowBlacklistedOverride : false,
        blacklistOverrideReason: canManage ? stayForm.blacklistOverrideReason.trim() : '',
        allowCreditLimitOverride: canManage ? stayForm.allowCreditLimitOverride : false,
        creditLimitOverrideReason: canManage ? stayForm.creditLimitOverrideReason.trim() : '',
        adults: Number(stayForm.adults),
        children: Number(stayForm.children),
        checkInDate: stayForm.checkInDate,
        checkOutDate: stayForm.checkOutDate,
        overrideNightlyRateXof: overrideVal,
        manualDiscountXof: manualDiscVal,
        manualDiscountReason: stayForm.manualDiscountReason,
        promoCode: stayForm.promoCode.trim(),
        companyId: stayForm.companyId || null,
        source: stayForm.source,
        boardPlan: stayForm.boardPlan,
        notes: stayForm.notes,
        idempotencyKey,
      };

      if (bookingMode === 'MULTI') {
        if (selectedRoomIds.length < 2) {
          notify('Sélectionnez au moins 2 chambres pour une réservation groupe.', 'error');
          return;
        }
        const res = await apiFetch<{ groupReference: string; stays: HotelStay[] }>(
          '/api/restaurant/hotel/stays/multi',
          {
            method: 'POST',
            headers: { 'Idempotency-Key': idempotencyKey },
            body: JSON.stringify({
              ...commonPayload,
              roomIds: selectedRoomIds,
            }),
          },
        );
        notify(
          `Groupe ${res.groupReference} créé (${res.stays.length} chambres réservées).`,
          'success',
        );
        setCreateOpen(false);
        setSelectedRoomIds([]);
        await loadData();
        if (res.stays[0]) {
          setSelectedStay(res.stays[0]);
          setPaymentForm((prev) => ({ ...prev, amountXof: res.stays[0].balanceDueXof }));
        }
      } else {
        const res = await apiFetch<{ stay: HotelStay }>('/api/restaurant/hotel/stays', {
          method: 'POST',
          headers: { 'Idempotency-Key': idempotencyKey },
          body: JSON.stringify({
            ...commonPayload,
            roomId: stayForm.roomId,
            checkInNow: stayForm.checkInNow,
            depositAmountXof: Number(stayForm.depositAmountXof || 0),
            depositMethod: stayForm.depositMethod,
          }),
        });
        notify(
          stayForm.checkInNow
            ? 'Séjour enregistré et check-in effectué.'
            : 'Réservation créée avec succès.',
          'success',
        );
        setCreateOpen(false);
        setStayForm((prev) => ({
          ...prev,
          guestId: '',
          guestName: '',
          guestPhone: '',
          guestEmail: '',
          guestIdNumber: '',
          allowBlacklistedOverride: false,
          blacklistOverrideReason: '',
          allowCreditLimitOverride: false,
          creditLimitOverrideReason: '',
          promoCode: '',
          companyId: '',
          overrideNightlyRateXof: '',
          manualDiscountXof: 0,
          manualDiscountReason: '',
          notes: '',
          depositAmountXof: 0,
          checkInNow: false,
        }));
        setGuestSearch('');
        await loadData();
        setSelectedStay(res.stay);
        setPaymentForm((prev) => ({ ...prev, amountXof: res.stay.balanceDueXof }));
      }
    } catch (err) {
      notify(err instanceof Error ? err.message : 'Création impossible.', 'error');
    } finally {
      setBusy(false);
    }
  };

  const handleStayAction = async (
    stayId: string,
    action: 'check-in' | 'cancel' | 'no-show',
    reason?: string,
  ) => {
    try {
      setBusy(true);
      const res = await apiFetch<{ stay: HotelStay }>(
        `/api/restaurant/hotel/stays/${stayId}/${action}`,
        {
          method: 'POST',
          body:
            action === 'cancel' || action === 'no-show'
              ? JSON.stringify({ reason: reason || '' })
              : undefined,
        },
      );
      notify(
        action === 'check-in'
          ? 'Check-in validé.'
          : action === 'cancel'
            ? 'Réservation annulée.'
            : 'Séjour marqué en no-show.',
        'success',
      );
      setCancelModal(null);
      setCancelReason('');
      setSelectedStay(res.stay);
      await loadData();
    } catch (err) {
      notify(err instanceof Error ? err.message : 'Action impossible.', 'error');
    } finally {
      setBusy(false);
    }
  };

  const handleOpenEditStay = () => {
    if (!selectedStay) return;
    setEditStayForm({
      roomId: selectedStay.roomId,
      guestId: selectedStay.guestId || '',
      checkInDate: selectedStay.checkInDate,
      checkOutDate: selectedStay.checkOutDate,
      promoCode: selectedStay.promoCode || '',
      companyId: selectedStay.companyId || '',
      notes: selectedStay.notes || '',
      allowBlacklistedOverride: false,
      blacklistOverrideReason: '',
      allowCreditLimitOverride: false,
      creditLimitOverrideReason: '',
    });
    setEditStayOpen(true);
  };

  const handleUpdateStay = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!selectedStay) return;
    try {
      setBusy(true);
      const res = await apiFetch<{ stay: HotelStay }>(
        `/api/restaurant/hotel/stays/${selectedStay.id}`,
        {
          method: 'PATCH',
          body: JSON.stringify({
            roomId: editStayForm.roomId,
            guestId: editStayForm.guestId || null,
            checkInDate: editStayForm.checkInDate,
            checkOutDate: editStayForm.checkOutDate,
            promoCode: editStayForm.promoCode.trim(),
            companyId: editStayForm.companyId || null,
            notes: editStayForm.notes,
            allowBlacklistedOverride: canManage ? editStayForm.allowBlacklistedOverride : false,
            blacklistOverrideReason: canManage ? editStayForm.blacklistOverrideReason.trim() : '',
            allowCreditLimitOverride: canManage ? editStayForm.allowCreditLimitOverride : false,
            creditLimitOverrideReason: canManage ? editStayForm.creditLimitOverrideReason.trim() : '',
          }),
        },
      );
      setSelectedStay(res.stay);
      setEditStayOpen(false);
      setPaymentForm((prev) => ({ ...prev, amountXof: res.stay.balanceDueXof }));
      notify('Séjour modifié et tarification recalculée.', 'success');
      await loadData();
    } catch (err) {
      notify(err instanceof Error ? err.message : 'Modification impossible.', 'error');
    } finally {
      setBusy(false);
    }
  };

  const handleOpenHistory = async (stay: HotelStay) => {
    try {
      const res = await apiFetch<{ history: HotelStayHistoryEntry[] }>(
        `/api/restaurant/hotel/stays/${stay.id}/history`,
      );
      setHistoryModal({ reference: stay.reference, entries: res.history || [] });
    } catch (err) {
      notify(err instanceof Error ? err.message : 'Impossible de charger l’historique.', 'error');
    }
  };

  const handleAddFolio = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!selectedStay) return;
    try {
      setBusy(true);
      const res = await apiFetch<{ stay: HotelStay }>(
        `/api/restaurant/hotel/stays/${selectedStay.id}/folio-items`,
        {
          method: 'POST',
          body: JSON.stringify({
            category: folioForm.category,
            description: folioForm.description,
            quantity: Number(folioForm.quantity),
            unitPriceXof: Number(folioForm.unitPriceXof),
          }),
        },
      );
      setSelectedStay(res.stay);
      setFolioForm({ ...folioForm, description: '', quantity: 1 });
      setPaymentForm((prev) => ({ ...prev, amountXof: res.stay.balanceDueXof }));
      notify('Prestation ajoutée au folio.', 'success');
      await loadData();
    } catch (err) {
      notify(err instanceof Error ? err.message : 'Ajout impossible.', 'error');
    } finally {
      setBusy(false);
    }
  };

  const handleSendRestaurantOrder = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!selectedStay) return;
    try {
      setBusy(true);
      const res = await apiFetch<{ stay: HotelStay; orderNumber: string }>(
        `/api/restaurant/hotel/stays/${selectedStay.id}/restaurant-order`,
        {
          method: 'POST',
          body: JSON.stringify({
            category: restoOrderForm.category,
            description: restoOrderForm.description,
            quantity: Number(restoOrderForm.quantity),
            unitPriceXof: Number(restoOrderForm.unitPriceXof),
            notes: restoOrderForm.notes,
          }),
        },
      );
      setSelectedStay(res.stay);
      setRestoOrderForm({ ...restoOrderForm, description: '', quantity: 1, notes: '' });
      setPaymentForm((prev) => ({ ...prev, amountXof: res.stay.balanceDueXof }));
      notify(
        `Commande ${res.orderNumber} transmise au restaurant (Ch. ${selectedStay.roomNumber || '?'}) et ajoutée au folio.`,
        'success',
      );
      await loadData();
    } catch (err) {
      notify(
        err instanceof Error ? err.message : 'Impossible de transmettre la commande au restaurant.',
        'error',
      );
    } finally {
      setBusy(false);
    }
  };

  const handleDeleteFolio = async () => {
    if (!selectedStay || !confirmDeleteFolioItem) return;
    try {
      setBusy(true);
      const res = await apiFetch<{ stay: HotelStay }>(
        `/api/restaurant/hotel/stays/${selectedStay.id}/folio-items/${confirmDeleteFolioItem.id}`,
        { method: 'DELETE' },
      );
      setSelectedStay(res.stay);
      setPaymentForm((prev) => ({ ...prev, amountXof: res.stay.balanceDueXof }));
      setConfirmDeleteFolioItem(null);
      notify('Ligne retirée du folio.', 'success');
      await loadData();
    } catch (err) {
      notify(err instanceof Error ? err.message : 'Suppression impossible.', 'error');
    } finally {
      setBusy(false);
    }
  };

  const handleAddPayment = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!selectedStay) return;
    try {
      setBusy(true);
      const res = await apiFetch<{ stay: HotelStay }>(
        `/api/restaurant/hotel/stays/${selectedStay.id}/payments`,
        {
          method: 'POST',
          body: JSON.stringify({
            ...paymentForm,
            amountXof: Number(paymentForm.amountXof),
          }),
        },
      );
      setSelectedStay(res.stay);
      setPaymentForm({
        ...paymentForm,
        amountXof: res.stay.balanceDueXof,
        reference: '',
        notes: '',
      });
      notify('Encaissement enregistré.', 'success');
      await loadData();
    } catch (err) {
      notify(err instanceof Error ? err.message : 'Paiement refusé.', 'error');
    } finally {
      setBusy(false);
    }
  };

  const handleCheckOut = async () => {
    if (!selectedStay) return;
    try {
      setBusy(true);
      const res = await apiFetch<{ stay: HotelStay }>(
        `/api/restaurant/hotel/stays/${selectedStay.id}/check-out`,
        {
          method: 'POST',
          body: JSON.stringify({
            paymentAmountXof: 0,
            allowPendingBalance,
          }),
        },
      );
      setSelectedStay(res.stay);
      notify('Check-out effectué : chambre passée en « À nettoyer ».', 'success');
      await loadData();
    } catch (err) {
      notify(err instanceof Error ? err.message : 'Check-out impossible.', 'error');
    } finally {
      setBusy(false);
    }
  };

  return {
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
  };
}

export type HotelStaysController = ReturnType<typeof useHotelStaysController>;
