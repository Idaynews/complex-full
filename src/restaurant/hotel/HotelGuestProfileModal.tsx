import React, { useCallback, useEffect, useState } from 'react';
import { useTranslation } from 'react-i18next';
import {
  AlertTriangle,
  Award,
  Ban,
  Building2,
  CalendarPlus,
  CheckCircle2,
  Download,
  Eye,
  FileLock2,
  History,
  MessageSquare,
  Plus,
  RefreshCw,
  Send,
  ShieldCheck,
  Star,
  Trash2,
  Upload,
  UserX,
  X,
} from 'lucide-react';
import { apiFetch } from '../../services/api';
import { useToast } from '../../components/Toast';
import { formatFcfa } from '../../utils/format';
import {
  HOTEL_COMPLAINT_CATEGORY_LABELS,
  HOTEL_COMPLAINT_SEVERITY_LABELS,
  HOTEL_COMPLAINT_STATUS_LABELS,
  HOTEL_GUEST_ACCESS_TYPE_LABELS,
  HOTEL_GUEST_DOC_TYPE_LABELS,
  HOTEL_ID_TYPE_LABELS,
  HOTEL_LOYALTY_THRESHOLDS,
  HOTEL_LOYALTY_TIER_LABELS,
  HOTEL_LOYALTY_TX_LABELS,
  HOTEL_MESSAGE_EVENT_LABELS,
  HOTEL_STAY_STATUS_LABELS,
  HOTEL_VIP_TIER_LABELS,
  type HotelComplaintCategory,
  type HotelComplaintSeverity,
  type HotelComplaintStatus,
  type HotelGuestDocType,
  type HotelGuestProfile360,
  type HotelLoyaltyTier,
  type HotelLoyaltyTxType,
  type HotelMessageChannel,
} from '../../shared/hotel';

type ProfileTab =
  | 'overview'
  | 'stays'
  | 'documents'
  | 'complaints'
  | 'loyalty'
  | 'messages'
  | 'privacy';

interface HotelGuestProfileModalProps {
  guestId: string;
  canWrite: boolean;
  canManage: boolean;
  onClose: () => void;
  onEditGuest: () => void;
  onChanged: () => void;
}

const LOYALTY_ORDER: HotelLoyaltyTier[] = ['BRONZE', 'SILVER', 'GOLD', 'PLATINUM'];

export function HotelGuestProfileModal({
  guestId,
  canWrite,
  canManage,
  onClose,
  onEditGuest,
  onChanged,
}: HotelGuestProfileModalProps) {
  const { t } = useTranslation();
  const { notify } = useToast();
  const [tab, setTab] = useState<ProfileTab>('overview');
  const [profile, setProfile] = useState<HotelGuestProfile360 | null>(null);
  const [loading, setLoading] = useState(true);

  // Sensitive ID reveal
  const [revealReason, setRevealReason] = useState('');
  const [revealedId, setRevealedId] = useState<string | null>(null);
  const [showRevealForm, setShowRevealForm] = useState(false);

  // Add protected document
  const [docFormOpen, setDocFormOpen] = useState(false);
  const [docForm, setDocForm] = useState({
    docType: 'CNI' as HotelGuestDocType,
    docNumber: '',
    issuingCountry: '',
    expiryDate: '',
    fileName: '',
    mimeType: '',
    fileDataUrl: '',
    verified: false,
    notes: '',
  });
  const [docAccessReason, setDocAccessReason] = useState('');
  const [activeDocPreview, setActiveDocPreview] = useState<{
    id: string;
    fileName: string;
    docNumber: string;
    fileDataUrl: string;
    mimeType: string;
  } | null>(null);

  // Complaint form
  const [complaintOpen, setComplaintOpen] = useState(false);
  const [complaintForm, setComplaintForm] = useState({
    category: 'SERVICE' as HotelComplaintCategory,
    severity: 'MEDIUM' as HotelComplaintSeverity,
    subject: '',
    description: '',
    assignedTo: '',
    compensationXof: 0,
  });

  // Loyalty adjust form
  const [loyaltyForm, setLoyaltyForm] = useState({
    txType: 'BONUS' as HotelLoyaltyTxType,
    pointsDelta: 50,
    reason: '',
  });

  // Quick message form
  const [msgForm, setMsgForm] = useState({
    channel: 'WHATSAPP' as HotelMessageChannel,
    subject: '',
    body: '',
  });

  // Privacy / Consent / Anonymize
  const [consentDraft, setConsentDraft] = useState({
    consentMarketing: false,
    consentDataProcessing: true,
    retentionUntil: '',
  });
  const [anonReason, setAnonReason] = useState('');
  const [showAnonConfirm, setShowAnonConfirm] = useState(false);

  const loadProfile = useCallback(async () => {
    try {
      setLoading(true);
      const res = await apiFetch<{ profile: HotelGuestProfile360 }>(
        `/api/restaurant/hotel/guests/${guestId}/profile`,
      );
      setProfile(res.profile);
      setConsentDraft({
        consentMarketing: Boolean(res.profile.guest.consentMarketing),
        consentDataProcessing: res.profile.guest.consentDataProcessing !== false,
        retentionUntil: res.profile.guest.retentionUntil || '',
      });
    } catch (err) {
      notify(err instanceof Error ? err.message : t('hotelGuestProfile.loadError'), 'error');
    } finally {
      setLoading(false);
    }
  }, [guestId, notify, t]);

  useEffect(() => {
    void loadProfile();
  }, [loadProfile]);

  const handleRevealId = async (e: React.FormEvent) => {
    e.preventDefault();
    try {
      const res = await apiFetch<{ idNumber: string }>(
        `/api/restaurant/hotel/guests/${guestId}/sensitive/reveal`,
        {
          method: 'POST',
          body: JSON.stringify({ reason: revealReason }),
        },
      );
      setRevealedId(res.idNumber || t('hotelGuestProfile.emptyValue'));
      setShowRevealForm(false);
      setRevealReason('');
      notify(t('hotelGuestProfile.idRevealedToast'), 'success');
      await loadProfile();
    } catch (err) {
      notify(err instanceof Error ? err.message : t('hotelGuestProfile.accessDenied'), 'error');
    }
  };

  const handleDocFileChange = (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    if (!file) return;
    if (file.size > 4 * 1024 * 1024) {
      notify(t('hotelGuestProfile.fileTooLarge'), 'error');
      return;
    }
    const reader = new FileReader();
    reader.onload = () => {
      setDocForm((prev) => ({
        ...prev,
        fileName: file.name,
        mimeType: file.type,
        fileDataUrl: typeof reader.result === 'string' ? reader.result : '',
      }));
    };
    reader.readAsDataURL(file);
  };

  const handleCreateDoc = async (e: React.FormEvent) => {
    e.preventDefault();
    try {
      await apiFetch(`/api/restaurant/hotel/guests/${guestId}/documents`, {
        method: 'POST',
        body: JSON.stringify({
          ...docForm,
          expiryDate: docForm.expiryDate || null,
        }),
      });
      notify(t('hotelGuestProfile.docSaved'), 'success');
      setDocFormOpen(false);
      setDocForm({
        docType: 'CNI',
        docNumber: '',
        issuingCountry: '',
        expiryDate: '',
        fileName: '',
        mimeType: '',
        fileDataUrl: '',
        verified: false,
        notes: '',
      });
      await loadProfile();
      onChanged();
    } catch (err) {
      notify(err instanceof Error ? err.message : t('hotelGuestProfile.docAddError'), 'error');
    }
  };

  const handleAccessDoc = async (docId: string, mode: 'VIEW' | 'DOWNLOAD') => {
    const reason = docAccessReason.trim();
    if (reason.length < 3) {
      notify(t('hotelGuestProfile.docAccessReasonRequired'), 'error');
      return;
    }
    try {
      const res = await apiFetch<{
        document: { id: string; fileName: string; mimeType: string };
        docNumber: string;
        fileDataUrl: string;
      }>(`/api/restaurant/hotel/guests/${guestId}/documents/${docId}/access`, {
        method: 'POST',
        body: JSON.stringify({ mode, reason }),
      });
      setActiveDocPreview({
        id: res.document.id,
        fileName: res.document.fileName || t('hotelGuestProfile.docFallbackName'),
        docNumber: res.docNumber,
        fileDataUrl: res.fileDataUrl,
        mimeType: res.document.mimeType,
      });
      if (mode === 'DOWNLOAD' && res.fileDataUrl) {
        const a = document.createElement('a');
        a.href = res.fileDataUrl;
        a.download = res.document.fileName || `document-${docId}`;
        a.click();
      }
      notify(t('hotelGuestProfile.docAccessLogged'), 'success');
      await loadProfile();
    } catch (err) {
      notify(err instanceof Error ? err.message : t('hotelGuestProfile.accessDenied'), 'error');
    }
  };

  const handleDeleteDoc = async (docId: string) => {
    try {
      await apiFetch(`/api/restaurant/hotel/guests/${guestId}/documents/${docId}`, {
        method: 'DELETE',
      });
      notify(t('hotelGuestProfile.docDeleted'), 'success');
      setActiveDocPreview(null);
      await loadProfile();
      onChanged();
    } catch (err) {
      notify(err instanceof Error ? err.message : t('hotelGuestProfile.docDeleteError'), 'error');
    }
  };

  const handleCreateComplaint = async (e: React.FormEvent) => {
    e.preventDefault();
    try {
      await apiFetch('/api/restaurant/hotel/crm/complaints', {
        method: 'POST',
        body: JSON.stringify({
          guestId,
          ...complaintForm,
        }),
      });
      notify(t('hotelGuestProfile.complaintSaved'), 'success');
      setComplaintOpen(false);
      setComplaintForm({
        category: 'SERVICE',
        severity: 'MEDIUM',
        subject: '',
        description: '',
        assignedTo: '',
        compensationXof: 0,
      });
      await loadProfile();
      onChanged();
    } catch (err) {
      notify(err instanceof Error ? err.message : t('hotelGuestProfile.complaintCreateError'), 'error');
    }
  };

  const handleComplaintStatus = async (id: string, status: HotelComplaintStatus) => {
    try {
      await apiFetch(`/api/restaurant/hotel/crm/complaints/${id}`, {
        method: 'PATCH',
        body: JSON.stringify({ status }),
      });
      notify(t('hotelGuestProfile.complaintStatusUpdated'), 'success');
      await loadProfile();
      onChanged();
    } catch (err) {
      notify(err instanceof Error ? err.message : t('hotelGuestProfile.updateError'), 'error');
    }
  };

  const handleAdjustLoyalty = async (e: React.FormEvent) => {
    e.preventDefault();
    try {
      await apiFetch(`/api/restaurant/hotel/guests/${guestId}/loyalty/adjust`, {
        method: 'POST',
        body: JSON.stringify(loyaltyForm),
      });
      notify(t('hotelGuestProfile.loyaltyUpdated'), 'success');
      setLoyaltyForm({ txType: 'BONUS', pointsDelta: 50, reason: '' });
      await loadProfile();
      onChanged();
    } catch (err) {
      notify(err instanceof Error ? err.message : t('hotelGuestProfile.loyaltyAdjustError'), 'error');
    }
  };

  const handleSendMessage = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!profile) return;
    const recipient =
      msgForm.channel === 'EMAIL' ? profile.guest.email : profile.guest.phone;
    if (!recipient) {
      notify(
        msgForm.channel === 'EMAIL'
          ? t('hotelGuestProfile.noEmailForGuest')
          : t('hotelGuestProfile.noPhoneForGuest'),
        'error',
      );
      return;
    }
    try {
      await apiFetch('/api/restaurant/hotel/messages', {
        method: 'POST',
        body: JSON.stringify({
          guestId,
          companyId: profile.guest.companyId || null,
          channel: msgForm.channel,
          eventType: 'CUSTOM',
          recipient,
          subject: msgForm.subject,
          body: msgForm.body,
        }),
      });
      notify(t('hotelGuestProfile.messageLogged'), 'success');
      setMsgForm({ channel: 'WHATSAPP', subject: '', body: '' });
      await loadProfile();
    } catch (err) {
      notify(err instanceof Error ? err.message : t('hotelGuestProfile.messageSendError'), 'error');
    }
  };

  const handleSaveConsent = async () => {
    try {
      await apiFetch(`/api/restaurant/hotel/guests/${guestId}/consent`, {
        method: 'PATCH',
        body: JSON.stringify({
          consentMarketing: consentDraft.consentMarketing,
          consentDataProcessing: consentDraft.consentDataProcessing,
          retentionUntil: consentDraft.retentionUntil || null,
        }),
      });
      notify(t('hotelGuestProfile.consentSaved'), 'success');
      await loadProfile();
      onChanged();
    } catch (err) {
      notify(err instanceof Error ? err.message : t('hotelGuestProfile.consentSaveError'), 'error');
    }
  };

  const handleAnonymize = async () => {
    try {
      await apiFetch(`/api/restaurant/hotel/guests/${guestId}/anonymize`, {
        method: 'POST',
        body: JSON.stringify({ reason: anonReason }),
      });
      notify(t('hotelGuestProfile.anonymizedToast'), 'success');
      setShowAnonConfirm(false);
      setAnonReason('');
      await loadProfile();
      onChanged();
    } catch (err) {
      notify(err instanceof Error ? err.message : t('hotelGuestProfile.anonymizeError'), 'error');
    }
  };

  const guest = profile?.guest;
  const stats = profile?.stats;
  const loyaltyTier = (guest?.loyaltyTier || 'BRONZE') as HotelLoyaltyTier;
  const currentIdx = LOYALTY_ORDER.indexOf(loyaltyTier);
  const nextTier = currentIdx < LOYALTY_ORDER.length - 1 ? LOYALTY_ORDER[currentIdx + 1] : null;
  const currentPts = guest?.loyaltyPoints || 0;
  const progressPct = nextTier
    ? Math.min(
        100,
        Math.round(
          ((currentPts - HOTEL_LOYALTY_THRESHOLDS[loyaltyTier]) /
            Math.max(1, HOTEL_LOYALTY_THRESHOLDS[nextTier] - HOTEL_LOYALTY_THRESHOLDS[loyaltyTier])) *
            100,
        ),
      )
    : 100;

  return (
    <div className="fixed inset-0 z-50 flex items-center justify-center bg-black/50 p-3 sm:p-5">
      <div className="flex max-h-[92vh] w-full max-w-5xl flex-col overflow-hidden rounded-2xl border border-[var(--rm-border)] bg-[var(--rm-surface)] shadow-2xl">
        {/* Header */}
        <div className="flex flex-wrap items-start justify-between gap-3 border-b border-[var(--rm-border)] px-5 py-4">
          <div className="min-w-0">
            <div className="flex flex-wrap items-center gap-2">
              <h2 className="truncate text-xl font-bold text-[var(--rm-ink)]">
                {guest?.fullName || t('hotelGuestProfile.loading')}
              </h2>
              {guest?.vipStatus && (
                <span className="inline-flex items-center gap-1 rounded-full bg-amber-100 px-2.5 py-0.5 text-xs font-semibold text-amber-800">
                  <Star className="h-3 w-3 fill-amber-500 text-amber-500" />
                  {t(`hotelEnums.vipTier.${guest.vipTier || 'GOLD'}`, { defaultValue: HOTEL_VIP_TIER_LABELS[guest.vipTier || 'GOLD'] })}
                </span>
              )}
              {guest?.blacklisted && (
                <span className="inline-flex items-center gap-1 rounded-full bg-rose-100 px-2.5 py-0.5 text-xs font-semibold text-rose-800">
                  <Ban className="h-3 w-3" />
                  {t('hotelGuestProfile.blacklisted')}
                </span>
              )}
              {guest?.anonymizedAt && (
                <span className="inline-flex items-center gap-1 rounded-full bg-slate-200 px-2.5 py-0.5 text-xs font-semibold text-slate-700">
                  <UserX className="h-3 w-3" />
                  {t('hotelGuestProfile.anonymized')}
                </span>
              )}
              {guest && !guest.anonymizedAt && (
                <span className="inline-flex items-center gap-1 rounded-full bg-[#E8F5F1] px-2.5 py-0.5 text-xs font-semibold text-[#1E6655]">
                  <Award className="h-3 w-3" />
                  {t(`hotelEnums.loyaltyTier.${loyaltyTier}`, { defaultValue: HOTEL_LOYALTY_TIER_LABELS[loyaltyTier] })} · {t('hotelGuestProfile.pointsShort', { count: currentPts })}
                </span>
              )}
            </div>
            <p className="mt-1 text-xs text-[var(--rm-ink-muted)]">
              {guest?.phone || t('hotelGuestProfile.phoneMissing')} · {guest?.email || t('hotelGuestProfile.emailMissing')}
              {profile?.company ? t('hotelGuestProfile.companySuffix', { name: profile.company.name }) : ''}
            </p>
          </div>
          <div className="flex items-center gap-2">
            {guest && !guest.anonymizedAt && canWrite && (
              <a
                href={`/app/hotel/stays?guestId=${encodeURIComponent(guest.id)}`}
                className="inline-flex items-center gap-1.5 rounded-xl bg-[#2E8A73] px-3 py-2 text-xs font-semibold text-white hover:bg-[#23725E]"
              >
                <CalendarPlus className="h-3.5 w-3.5" />
                {t('hotelGuestProfile.newBooking')}
              </a>
            )}
            {guest && !guest.anonymizedAt && canWrite && (
              <button
                type="button"
                onClick={onEditGuest}
                className="rounded-xl border border-[var(--rm-border)] px-3 py-2 text-xs font-semibold text-[var(--rm-ink)] hover:bg-[var(--rm-surface-soft)]"
              >
                {t('hotelGuestProfile.edit')}
              </button>
            )}
            <button
              type="button"
              onClick={onClose}
              aria-label={t('hotelGuestProfile.closeAria')}
              className="rounded-xl border border-[var(--rm-border)] p-2 text-[var(--rm-ink-muted)] hover:bg-[var(--rm-surface-soft)]"
            >
              <X className="h-4 w-4" />
            </button>
          </div>
        </div>

        {/* Sub-tabs */}
        <div className="flex gap-1 overflow-x-auto border-b border-[var(--rm-border)] bg-[var(--rm-surface-muted)] px-4 pt-2">
          {(
            [
              { id: 'overview', label: t('hotelGuestProfile.tabs.overview') },
              { id: 'stays', label: t('hotelGuestProfile.tabs.stays', { count: stats?.staysCount || 0 }) },
              { id: 'documents', label: t('hotelGuestProfile.tabs.documents', { count: profile?.documents.length || 0 }) },
              { id: 'complaints', label: t('hotelGuestProfile.tabs.complaints', { count: profile?.complaints.length || 0 }) },
              { id: 'loyalty', label: t('hotelGuestProfile.tabs.loyalty') },
              { id: 'messages', label: t('hotelGuestProfile.tabs.messages', { count: profile?.messages.length || 0 }) },
              { id: 'privacy', label: t('hotelGuestProfile.tabs.privacy') },
            ] as const
          ).map((tabItem) => (
            <button
              key={tabItem.id}
              type="button"
              onClick={() => setTab(tabItem.id)}
              className={`whitespace-nowrap rounded-t-xl px-3 py-2 text-xs font-semibold transition ${
                tab === tabItem.id
                  ? 'border border-b-0 border-[var(--rm-border)] bg-[var(--rm-surface)] text-[#2E8A73]'
                  : 'text-[var(--rm-ink-muted)] hover:text-[var(--rm-ink)]'
              }`}
            >
              {tabItem.label}
            </button>
          ))}
        </div>

        {/* Content */}
        <div className="flex-1 overflow-y-auto p-5">
          {loading || !profile || !guest || !stats ? (
            <div className="flex items-center justify-center py-14 text-sm text-[var(--rm-ink-muted)]">
              <RefreshCw className="mr-2 h-4 w-4 animate-spin" />
              {t('hotelGuestProfile.loadingProfile')}
            </div>
          ) : (
            <>
              {tab === 'overview' && (
                <div className="space-y-4">
                  {guest.blacklisted && (
                    <div className="rounded-xl border border-rose-200 bg-rose-50 p-3.5 text-sm text-rose-900">
                      <div className="flex items-center gap-2 font-semibold">
                        <AlertTriangle className="h-4 w-4 text-rose-600" />
                        {t('hotelGuestProfile.blacklistBannerTitle')}
                      </div>
                      <p className="mt-1 text-xs">
                        {t('hotelGuestProfile.blacklistReasonPrefix', { reason: guest.blacklistReason || t('hotelGuestProfile.notSpecified') })}
                        {guest.blacklistedAt ? t('hotelGuestProfile.blacklistDateSuffix', { date: guest.blacklistedAt.slice(0, 10) }) : ''}
                      </p>
                      <p className="mt-1 text-xs text-rose-700">
                        {t('hotelGuestProfile.blacklistBannerHint')}
                      </p>
                    </div>
                  )}

                  {/* KPI row */}
                  <div className="grid grid-cols-2 gap-3 sm:grid-cols-4">
                    <div className="rounded-xl border border-[var(--rm-border)] bg-[var(--rm-surface-muted)] p-3">
                      <p className="text-[11px] font-medium text-[var(--rm-ink-muted)]">{t('hotelGuestProfile.kpiTotalSpent')}</p>
                      <p className="mt-1 text-lg font-bold text-[var(--rm-ink)]">
                        {formatFcfa(stats.totalSpentXof)}
                      </p>
                    </div>
                    <div className="rounded-xl border border-[var(--rm-border)] bg-[var(--rm-surface-muted)] p-3">
                      <p className="text-[11px] font-medium text-[var(--rm-ink-muted)]">{t('hotelGuestProfile.kpiStaysNights')}</p>
                      <p className="mt-1 text-lg font-bold text-[var(--rm-ink)]">
                        {stats.staysCount} / {stats.totalNights}
                      </p>
                    </div>
                    <div className="rounded-xl border border-[var(--rm-border)] bg-[var(--rm-surface-muted)] p-3">
                      <p className="text-[11px] font-medium text-[var(--rm-ink-muted)]">{t('hotelGuestProfile.kpiBalanceDue')}</p>
                      <p
                        className={`mt-1 text-lg font-bold ${
                          stats.outstandingBalanceXof > 0 ? 'text-amber-600' : 'text-emerald-700'
                        }`}
                      >
                        {formatFcfa(stats.outstandingBalanceXof)}
                      </p>
                    </div>
                    <div className="rounded-xl border border-[var(--rm-border)] bg-[var(--rm-surface-muted)] p-3">
                      <p className="text-[11px] font-medium text-[var(--rm-ink-muted)]">{t('hotelGuestProfile.kpiAvgSpend')}</p>
                      <p className="mt-1 text-lg font-bold text-[var(--rm-ink)]">
                        {formatFcfa(stats.avgSpendPerStayXof)}
                      </p>
                    </div>
                  </div>

                  {/* Identity & Protected ID */}
                  <div className="grid gap-4 md:grid-cols-2">
                    <div className="rounded-xl border border-[var(--rm-border)] p-4">
                      <h3 className="text-sm font-semibold text-[var(--rm-ink)]">{t('hotelGuestProfile.identityTitle')}</h3>
                      <dl className="mt-3 space-y-2 text-xs">
                        <div className="flex justify-between gap-2">
                          <dt className="text-[var(--rm-ink-muted)]">{t('hotelGuestProfile.nationality')}</dt>
                          <dd className="font-medium text-[var(--rm-ink)]">{guest.nationality || '—'}</dd>
                        </div>
                        <div className="flex justify-between gap-2">
                          <dt className="text-[var(--rm-ink-muted)]">{t('hotelGuestProfile.dateOfBirth')}</dt>
                          <dd className="font-medium text-[var(--rm-ink)]">{guest.dateOfBirth || '—'}</dd>
                        </div>
                        <div className="flex justify-between gap-2">
                          <dt className="text-[var(--rm-ink-muted)]">{t('hotelGuestProfile.address')}</dt>
                          <dd className="text-right font-medium text-[var(--rm-ink)]">
                            {[guest.address, guest.city, guest.country].filter(Boolean).join(', ') || '—'}
                          </dd>
                        </div>
                        <div className="flex justify-between gap-2">
                          <dt className="text-[var(--rm-ink-muted)]">{t('hotelGuestProfile.favoriteRoom')}</dt>
                          <dd className="font-medium text-[var(--rm-ink)]">
                            {stats.favoriteRoomTypeName || '—'}
                          </dd>
                        </div>
                        <div className="flex items-center justify-between gap-2 border-t border-[var(--rm-border)] pt-2">
                          <dt className="text-[var(--rm-ink-muted)]">
                            {t('hotelGuestProfile.idDocLabel', { type: t(`hotelEnums.idType.${guest.idType}`, { defaultValue: HOTEL_ID_TYPE_LABELS[guest.idType] || guest.idType }) })}
                          </dt>
                          <dd className="flex items-center gap-2 font-mono text-xs font-semibold text-[var(--rm-ink)]">
                            <span>{revealedId || guest.idNumberMasked || t('hotelGuestProfile.idNotProvided')}</span>
                            {canManage && guest.hasProtectedId && !revealedId && (
                              <button
                                type="button"
                                onClick={() => setShowRevealForm((v) => !v)}
                                className="inline-flex items-center gap-1 rounded-lg border border-[var(--rm-border)] px-2 py-0.5 font-sans text-[11px] font-medium text-[#2E8A73] hover:bg-[var(--rm-surface-soft)]"
                              >
                                <Eye className="h-3 w-3" />
                                {t('hotelGuestProfile.reveal')}
                              </button>
                            )}
                          </dd>
                        </div>
                      </dl>
                      {showRevealForm && (
                        <form onSubmit={handleRevealId} className="mt-3 space-y-2 rounded-lg bg-[var(--rm-surface-muted)] p-3">
                          <p className="text-[11px] font-medium text-[var(--rm-ink)]">
                            {t('hotelGuestProfile.revealPrompt')}
                          </p>
                          <div className="flex gap-2">
                            <input
                              required
                              minLength={3}
                              value={revealReason}
                              onChange={(e) => setRevealReason(e.target.value)}
                              placeholder={t('hotelGuestProfile.revealPlaceholder')}
                              className="flex-1 rounded-lg border border-[var(--rm-border)] bg-[var(--rm-surface)] px-2.5 py-1.5 text-xs"
                            />
                            <button
                              type="submit"
                              className="rounded-lg bg-[#2E8A73] px-3 py-1.5 text-xs font-semibold text-white"
                            >
                              {t('hotelGuestProfile.show')}
                            </button>
                          </div>
                        </form>
                      )}
                      {guest.companyName && (
                        <div className="mt-3 flex items-center gap-2 rounded-lg bg-slate-50 px-3 py-2 text-xs text-slate-700">
                          <Building2 className="h-3.5 w-3.5 text-[#2E8A73]" />
                          {t('hotelGuestProfile.linkedTo')} <span className="font-semibold">{guest.companyName}</span>
                          {profile.company && profile.company.discountPercent > 0
                            ? ` (−${profile.company.discountPercent}%)`
                            : ''}
                        </div>
                      )}
                    </div>

                    <div className="rounded-xl border border-[var(--rm-border)] p-4">
                      <h3 className="text-sm font-semibold text-[var(--rm-ink)]">{t('hotelGuestProfile.prefsTitle')}</h3>
                      <div className="mt-3 flex flex-wrap gap-1.5 text-xs">
                        {guest.preferencesStructured?.smoking && (
                          <span className="rounded-lg bg-[var(--rm-surface-muted)] px-2 py-1">
                            {guest.preferencesStructured.smoking === 'NON_SMOKING'
                              ? t('hotelGuestProfile.nonSmoking')
                              : t('hotelGuestProfile.smoking')}
                          </span>
                        )}
                        {guest.preferencesStructured?.quietRoom && (
                          <span className="rounded-lg bg-[var(--rm-surface-muted)] px-2 py-1">
                            {t('hotelGuestProfile.quietRoom')}
                          </span>
                        )}
                        {guest.preferencesStructured?.bedType && (
                          <span className="rounded-lg bg-[var(--rm-surface-muted)] px-2 py-1">
                            {t('hotelGuestProfile.bedLabel', { value: guest.preferencesStructured.bedType })}
                          </span>
                        )}
                        {guest.preferencesStructured?.roomFloor && (
                          <span className="rounded-lg bg-[var(--rm-surface-muted)] px-2 py-1">
                            {t('hotelGuestProfile.floorLabel', { value: guest.preferencesStructured.roomFloor })}
                          </span>
                        )}
                        {guest.preferencesStructured?.pillowType && (
                          <span className="rounded-lg bg-[var(--rm-surface-muted)] px-2 py-1">
                            {t('hotelGuestProfile.pillowLabel', { value: guest.preferencesStructured.pillowType })}
                          </span>
                        )}
                        {guest.preferencesStructured?.language && (
                          <span className="rounded-lg bg-[var(--rm-surface-muted)] px-2 py-1">
                            {t('hotelGuestProfile.languageLabel', { value: guest.preferencesStructured.language })}
                          </span>
                        )}
                        {guest.preferencesStructured?.allergies && (
                          <span className="rounded-lg bg-amber-50 px-2 py-1 text-amber-800">
                            {t('hotelGuestProfile.allergiesLabel', { value: guest.preferencesStructured.allergies })}
                          </span>
                        )}
                        {guest.preferencesStructured?.dietary && (
                          <span className="rounded-lg bg-emerald-50 px-2 py-1 text-emerald-800">
                            {t('hotelGuestProfile.dietaryLabel', { value: guest.preferencesStructured.dietary })}
                          </span>
                        )}
                      </div>
                      {guest.preferences && (
                        <p className="mt-3 text-xs text-[var(--rm-ink)]">{guest.preferences}</p>
                      )}
                      {guest.vipNotes && (
                        <div className="mt-3 rounded-lg bg-amber-50 p-2.5 text-xs text-amber-900">
                          <span className="font-semibold">{t('hotelGuestProfile.vipNotesLabel')}</span> {guest.vipNotes}
                        </div>
                      )}
                      {guest.notes && (
                        <p className="mt-2 text-xs text-[var(--rm-ink-muted)]">{t('hotelGuestProfile.notesLabel', { value: guest.notes })}</p>
                      )}
                      {guest.tags && guest.tags.length > 0 && (
                        <div className="mt-3 flex flex-wrap gap-1">
                          {guest.tags.map((tag) => (
                            <span
                              key={tag}
                              className="rounded-full bg-[#E8F5F1] px-2 py-0.5 text-[11px] font-medium text-[#1E6655]"
                            >
                              #{tag}
                            </span>
                          ))}
                        </div>
                      )}
                    </div>
                  </div>
                </div>
              )}

              {tab === 'stays' && (
                <div className="space-y-5">
                  <div className="grid gap-4 md:grid-cols-2">
                    <div className="rounded-xl border border-[var(--rm-border)] p-4">
                      <h3 className="text-sm font-semibold text-[var(--rm-ink)]">
                        {t('hotelGuestProfile.spendingBreakdownTitle')}
                      </h3>
                      {profile.expensesByCategory.length === 0 ? (
                        <p className="mt-3 text-xs text-[var(--rm-ink-muted)]">{t('hotelGuestProfile.noExpenses')}</p>
                      ) : (
                        <div className="mt-3 space-y-2">
                          {profile.expensesByCategory.map((e) => {
                            const pct =
                              stats.totalSpentXof > 0
                                ? Math.round((e.amountXof / stats.totalSpentXof) * 100)
                                : 0;
                            return (
                              <div key={e.category} className="text-xs">
                                <div className="flex justify-between">
                                  <span className="text-[var(--rm-ink)]">
                                    {t(`hotelEnums.folioCategory.${e.category}`, { defaultValue: e.label })} ({e.count})
                                  </span>
                                  <span className="font-semibold">{formatFcfa(e.amountXof)}</span>
                                </div>
                                <div className="mt-1 h-1.5 w-full overflow-hidden rounded-full bg-[var(--rm-surface-muted)]">
                                  <div
                                    className="h-full rounded-full bg-[#2E8A73]"
                                    style={{ width: `${Math.min(100, pct)}%` }}
                                  />
                                </div>
                              </div>
                            );
                          })}
                        </div>
                      )}
                    </div>
                    <div className="rounded-xl border border-[var(--rm-border)] p-4">
                      <h3 className="text-sm font-semibold text-[var(--rm-ink)]">
                        {t('hotelGuestProfile.paymentsHistoryTitle', { count: profile.payments.length })}
                      </h3>
                      {profile.payments.length === 0 ? (
                        <p className="mt-3 text-xs text-[var(--rm-ink-muted)]">{t('hotelGuestProfile.noPayments')}</p>
                      ) : (
                        <div className="mt-3 max-h-48 space-y-2 overflow-y-auto text-xs">
                          {profile.payments.map((p) => (
                            <div
                              key={p.id}
                              className="flex items-center justify-between rounded-lg bg-[var(--rm-surface-muted)] px-3 py-2"
                            >
                              <div>
                                <p className="font-medium text-[var(--rm-ink)]">
                                  {p.stayReference || p.stayId} · {t(`hotelEnums.paymentMethod.${p.method}`, { defaultValue: p.method })}
                                </p>
                                <p className="text-[11px] text-[var(--rm-ink-muted)]">
                                  {p.createdAt.slice(0, 10)} {p.reference ? `· ${p.reference}` : ''}
                                </p>
                              </div>
                              <span className="font-semibold text-emerald-700">
                                {formatFcfa(p.amountXof)}
                              </span>
                            </div>
                          ))}
                        </div>
                      )}
                    </div>
                  </div>

                  <div>
                    <h3 className="mb-2 text-sm font-semibold text-[var(--rm-ink)]">
                      {t('hotelGuestProfile.staysTitle', { count: profile.stays.length })}
                    </h3>
                    {profile.stays.length === 0 ? (
                      <p className="rounded-xl border border-[var(--rm-border)] p-6 text-center text-xs text-[var(--rm-ink-muted)]">
                        {t('hotelGuestProfile.noStays')}
                      </p>
                    ) : (
                      <div className="overflow-x-auto rounded-xl border border-[var(--rm-border)]">
                        <table className="w-full text-left text-xs">
                          <thead className="bg-[var(--rm-surface-muted)] text-[11px] uppercase text-[var(--rm-ink-muted)]">
                            <tr>
                              <th className="px-3 py-2.5">{t('hotelGuestProfile.colReference')}</th>
                              <th className="px-3 py-2.5">{t('hotelGuestProfile.colRoom')}</th>
                              <th className="px-3 py-2.5">{t('hotelGuestProfile.colDates')}</th>
                              <th className="px-3 py-2.5">{t('hotelGuestProfile.colStatus')}</th>
                              <th className="px-3 py-2.5 text-right">{t('hotelGuestProfile.colTotal')}</th>
                              <th className="px-3 py-2.5 text-right">{t('hotelGuestProfile.colBalance')}</th>
                            </tr>
                          </thead>
                          <tbody className="divide-y divide-[var(--rm-border)]">
                            {profile.stays.map((s) => (
                              <tr key={s.id}>
                                <td className="px-3 py-2.5 font-mono font-semibold">{s.reference}</td>
                                <td className="px-3 py-2.5">
                                  {t('hotelGuestProfile.roomShort', { number: s.roomNumber || '—' })} · {s.roomTypeName || ''}
                                </td>
                                <td className="px-3 py-2.5">
                                  {s.checkInDate} → {s.checkOutDate} ({s.nightsCount}n)
                                </td>
                                <td className="px-3 py-2.5">
                                  <span className="rounded-full bg-[var(--rm-surface-muted)] px-2 py-0.5 text-[11px] font-medium">
                                    {t(`hotelEnums.stayStatus.${s.status}`, { defaultValue: HOTEL_STAY_STATUS_LABELS[s.status] })}
                                  </span>
                                  {s.blacklistOverrideAt && (
                                    <span className="ml-1 rounded-full bg-amber-100 px-2 py-0.5 text-[10px] font-semibold text-amber-800">
                                      {t('hotelGuestProfile.overrideBadge')}
                                    </span>
                                  )}
                                </td>
                                <td className="px-3 py-2.5 text-right font-semibold">
                                  {formatFcfa(s.totalChargesXof)}
                                </td>
                                <td
                                  className={`px-3 py-2.5 text-right font-semibold ${
                                    s.balanceDueXof > 0 ? 'text-amber-600' : 'text-emerald-700'
                                  }`}
                                >
                                  {formatFcfa(s.balanceDueXof)}
                                </td>
                              </tr>
                            ))}
                          </tbody>
                        </table>
                      </div>
                    )}
                  </div>
                </div>
              )}

              {tab === 'documents' && (
                <div className="space-y-4">
                  <div className="flex flex-wrap items-center justify-between gap-2 rounded-xl border border-amber-200 bg-amber-50 p-3 text-xs text-amber-900">
                    <div className="flex items-center gap-2">
                      <FileLock2 className="h-4 w-4 text-amber-700" />
                      {t('hotelGuestProfile.docsSecurityBanner')}
                    </div>
                    {canWrite && !guest.anonymizedAt && (
                      <button
                        type="button"
                        onClick={() => setDocFormOpen((v) => !v)}
                        className="inline-flex items-center gap-1 rounded-lg bg-[#2E8A73] px-3 py-1.5 font-semibold text-white"
                      >
                        <Plus className="h-3.5 w-3.5" />
                        {t('hotelGuestProfile.addDocument')}
                      </button>
                    )}
                  </div>

                  {canManage && profile.documents.length > 0 && (
                    <div className="flex flex-wrap items-center gap-2">
                      <label className="text-xs font-medium text-[var(--rm-ink-muted)]">
                        {t('hotelGuestProfile.docReasonLabel')}
                      </label>
                      <input
                        value={docAccessReason}
                        onChange={(e) => setDocAccessReason(e.target.value)}
                        placeholder={t('hotelGuestProfile.docReasonPlaceholder')}
                        className="flex-1 rounded-xl border border-[var(--rm-border)] bg-[var(--rm-surface)] px-3 py-1.5 text-xs"
                      />
                    </div>
                  )}

                  {docFormOpen && (
                    <form
                      onSubmit={handleCreateDoc}
                      className="grid gap-3 rounded-xl border border-[var(--rm-border)] bg-[var(--rm-surface-muted)] p-4 sm:grid-cols-2"
                    >
                      <div>
                        <label className="text-xs font-medium">{t('hotelGuestProfile.docTypeLabel')}</label>
                        <select
                          value={docForm.docType}
                          onChange={(e) =>
                            setDocForm((p) => ({ ...p, docType: e.target.value as HotelGuestDocType }))
                          }
                          className="mt-1 w-full rounded-xl border border-[var(--rm-border)] bg-[var(--rm-surface)] px-3 py-2 text-xs"
                        >
                          {Object.entries(HOTEL_GUEST_DOC_TYPE_LABELS).map(([k, v]) => (
                            <option key={k} value={k}>
                              {t(`hotelEnums.guestDocType.${k}`, { defaultValue: v })}
                            </option>
                          ))}
                        </select>
                      </div>
                      <div>
                        <label className="text-xs font-medium">{t('hotelGuestProfile.docNumberLabel')}</label>
                        <input
                          value={docForm.docNumber}
                          onChange={(e) => setDocForm((p) => ({ ...p, docNumber: e.target.value }))}
                          className="mt-1 w-full rounded-xl border border-[var(--rm-border)] bg-[var(--rm-surface)] px-3 py-2 text-xs"
                        />
                      </div>
                      <div>
                        <label className="text-xs font-medium">{t('hotelGuestProfile.issuingCountryLabel')}</label>
                        <input
                          value={docForm.issuingCountry}
                          onChange={(e) => setDocForm((p) => ({ ...p, issuingCountry: e.target.value }))}
                          className="mt-1 w-full rounded-xl border border-[var(--rm-border)] bg-[var(--rm-surface)] px-3 py-2 text-xs"
                        />
                      </div>
                      <div>
                        <label className="text-xs font-medium">{t('hotelGuestProfile.expiryDateLabel')}</label>
                        <input
                          type="date"
                          value={docForm.expiryDate}
                          onChange={(e) => setDocForm((p) => ({ ...p, expiryDate: e.target.value }))}
                          className="mt-1 w-full rounded-xl border border-[var(--rm-border)] bg-[var(--rm-surface)] px-3 py-2 text-xs"
                        />
                      </div>
                      <div className="sm:col-span-2">
                        <label className="inline-flex cursor-pointer items-center gap-2 rounded-xl border border-dashed border-[var(--rm-border)] bg-[var(--rm-surface)] px-3 py-2 text-xs font-medium text-[var(--rm-ink)]">
                          <Upload className="h-3.5 w-3.5 text-[#2E8A73]" />
                          {docForm.fileName ? t('hotelGuestProfile.fileSelected', { name: docForm.fileName }) : t('hotelGuestProfile.attachScan')}
                          <input
                            type="file"
                            accept="image/png,image/jpeg,image/webp,application/pdf"
                            onChange={handleDocFileChange}
                            className="hidden"
                          />
                        </label>
                      </div>
                      <div className="flex items-center gap-2">
                        <input
                          id="docVerified"
                          type="checkbox"
                          checked={docForm.verified}
                          onChange={(e) => setDocForm((p) => ({ ...p, verified: e.target.checked }))}
                        />
                        <label htmlFor="docVerified" className="text-xs">
                          {t('hotelGuestProfile.docVerifiedPhysically')}
                        </label>
                      </div>
                      <div className="flex justify-end gap-2">
                        <button
                          type="button"
                          onClick={() => setDocFormOpen(false)}
                          className="rounded-xl border border-[var(--rm-border)] px-3 py-1.5 text-xs"
                        >
                          {t('hotelGuestProfile.cancel')}
                        </button>
                        <button
                          type="submit"
                          className="rounded-xl bg-[#2E8A73] px-3 py-1.5 text-xs font-semibold text-white"
                        >
                          {t('hotelGuestProfile.save')}
                        </button>
                      </div>
                    </form>
                  )}

                  {activeDocPreview && (
                    <div className="rounded-xl border border-[#2E8A73]/40 bg-[#E8F5F1]/40 p-4">
                      <div className="flex items-center justify-between">
                        <p className="text-xs font-semibold text-[var(--rm-ink)]">
                          {t('hotelGuestProfile.securePreviewPrefix', { fileName: activeDocPreview.fileName })}{' '}
                          <span className="font-mono">{activeDocPreview.docNumber || '—'}</span>
                        </p>
                        <button
                          type="button"
                          onClick={() => setActiveDocPreview(null)}
                          className="text-xs text-[var(--rm-ink-muted)] hover:underline"
                        >
                          {t('hotelGuestProfile.hide')}
                        </button>
                      </div>
                      {activeDocPreview.fileDataUrl && activeDocPreview.mimeType.startsWith('image/') && (
                        <img
                          src={activeDocPreview.fileDataUrl}
                          alt={t('hotelGuestProfile.docImageAlt')}
                          className="mt-3 max-h-64 rounded-lg border border-[var(--rm-border)] object-contain"
                        />
                      )}
                    </div>
                  )}

                  {profile.documents.length === 0 ? (
                    <p className="rounded-xl border border-[var(--rm-border)] p-6 text-center text-xs text-[var(--rm-ink-muted)]">
                      {t('hotelGuestProfile.noDocuments')}
                    </p>
                  ) : (
                    <div className="space-y-2">
                      {profile.documents.map((doc) => (
                        <div
                          key={doc.id}
                          className="flex flex-wrap items-center justify-between gap-3 rounded-xl border border-[var(--rm-border)] p-3 text-xs"
                        >
                          <div>
                            <p className="font-semibold text-[var(--rm-ink)]">
                              {t(`hotelEnums.guestDocType.${doc.docType}`, { defaultValue: HOTEL_GUEST_DOC_TYPE_LABELS[doc.docType] || doc.docType })}{' '}
                              <span className="ml-1 font-mono text-[var(--rm-ink-muted)]">
                                {doc.docNumberMasked || '••••'}
                              </span>
                              {doc.verified && (
                                <span className="ml-2 inline-flex items-center gap-0.5 text-emerald-700">
                                  <CheckCircle2 className="h-3 w-3" /> {t('hotelGuestProfile.verifiedBadge')}
                                </span>
                              )}
                            </p>
                            <p className="mt-0.5 text-[11px] text-[var(--rm-ink-muted)]">
                              {doc.issuingCountry || t('hotelGuestProfile.countryNa')}
                              {doc.expiryDate ? t('hotelGuestProfile.expiresOn', { date: doc.expiryDate }) : ''}
                              {doc.fileName ? ` · ${doc.fileName}` : ''}
                            </p>
                          </div>
                          <div className="flex items-center gap-2">
                            {canManage ? (
                              <>
                                <button
                                  type="button"
                                  onClick={() => handleAccessDoc(doc.id, 'VIEW')}
                                  className="inline-flex items-center gap-1 rounded-lg border border-[var(--rm-border)] px-2.5 py-1 font-medium text-[#2E8A73] hover:bg-[var(--rm-surface-soft)]"
                                >
                                  <Eye className="h-3 w-3" />
                                  {t('hotelGuestProfile.view')}
                                </button>
                                {doc.hasFile && (
                                  <button
                                    type="button"
                                    onClick={() => handleAccessDoc(doc.id, 'DOWNLOAD')}
                                    className="inline-flex items-center gap-1 rounded-lg border border-[var(--rm-border)] px-2.5 py-1 font-medium hover:bg-[var(--rm-surface-soft)]"
                                  >
                                    <Download className="h-3 w-3" />
                                    {t('hotelGuestProfile.download')}
                                  </button>
                                )}
                                <button
                                  type="button"
                                  onClick={() => handleDeleteDoc(doc.id)}
                                  className="rounded-lg p-1.5 text-rose-600 hover:bg-rose-50"
                                >
                                  <Trash2 className="h-3.5 w-3.5" />
                                </button>
                              </>
                            ) : (
                              <span className="text-[11px] text-[var(--rm-ink-muted)]">
                                {t('hotelGuestProfile.managerRequired')}
                              </span>
                            )}
                          </div>
                        </div>
                      ))}
                    </div>
                  )}
                </div>
              )}

              {tab === 'complaints' && (
                <div className="space-y-4">
                  <div className="flex items-center justify-between">
                    <h3 className="text-sm font-semibold text-[var(--rm-ink)]">
                      {t('hotelGuestProfile.complaintsTitle')}
                    </h3>
                    {canWrite && (
                      <button
                        type="button"
                        onClick={() => setComplaintOpen((v) => !v)}
                        className="inline-flex items-center gap-1 rounded-lg bg-[#2E8A73] px-3 py-1.5 text-xs font-semibold text-white"
                      >
                        <Plus className="h-3.5 w-3.5" />
                        {t('hotelGuestProfile.newComplaint')}
                      </button>
                    )}
                  </div>

                  {complaintOpen && (
                    <form
                      onSubmit={handleCreateComplaint}
                      className="grid gap-3 rounded-xl border border-[var(--rm-border)] bg-[var(--rm-surface-muted)] p-4 sm:grid-cols-2"
                    >
                      <select
                        value={complaintForm.category}
                        onChange={(e) =>
                          setComplaintForm((p) => ({
                            ...p,
                            category: e.target.value as HotelComplaintCategory,
                          }))
                        }
                        className="rounded-xl border border-[var(--rm-border)] bg-[var(--rm-surface)] px-3 py-2 text-xs"
                      >
                        {Object.entries(HOTEL_COMPLAINT_CATEGORY_LABELS).map(([k, v]) => (
                          <option key={k} value={k}>
                            {t(`hotelEnums.complaintCategory.${k}`, { defaultValue: v })}
                          </option>
                        ))}
                      </select>
                      <select
                        value={complaintForm.severity}
                        onChange={(e) =>
                          setComplaintForm((p) => ({
                            ...p,
                            severity: e.target.value as HotelComplaintSeverity,
                          }))
                        }
                        className="rounded-xl border border-[var(--rm-border)] bg-[var(--rm-surface)] px-3 py-2 text-xs"
                      >
                        {Object.entries(HOTEL_COMPLAINT_SEVERITY_LABELS).map(([k, v]) => (
                          <option key={k} value={k}>
                            {t(`hotelEnums.complaintSeverity.${k}`, { defaultValue: v })}
                          </option>
                        ))}
                      </select>
                      <input
                        required
                        value={complaintForm.subject}
                        onChange={(e) => setComplaintForm((p) => ({ ...p, subject: e.target.value }))}
                        placeholder={t('hotelGuestProfile.complaintSubjectPlaceholder')}
                        className="rounded-xl border border-[var(--rm-border)] bg-[var(--rm-surface)] px-3 py-2 text-xs sm:col-span-2"
                      />
                      <textarea
                        value={complaintForm.description}
                        onChange={(e) =>
                          setComplaintForm((p) => ({ ...p, description: e.target.value }))
                        }
                        rows={2}
                        placeholder={t('hotelGuestProfile.complaintDescPlaceholder')}
                        className="rounded-xl border border-[var(--rm-border)] bg-[var(--rm-surface)] px-3 py-2 text-xs sm:col-span-2"
                      />
                      <input
                        type="number"
                        min={0}
                        value={complaintForm.compensationXof}
                        onChange={(e) =>
                          setComplaintForm((p) => ({
                            ...p,
                            compensationXof: Number(e.target.value || 0),
                          }))
                        }
                        placeholder={t('hotelGuestProfile.compensationPlaceholder')}
                        className="rounded-xl border border-[var(--rm-border)] bg-[var(--rm-surface)] px-3 py-2 text-xs"
                      />
                      <div className="flex justify-end gap-2">
                        <button
                          type="button"
                          onClick={() => setComplaintOpen(false)}
                          className="rounded-xl border border-[var(--rm-border)] px-3 py-1.5 text-xs"
                        >
                          {t('hotelGuestProfile.cancel')}
                        </button>
                        <button
                          type="submit"
                          className="rounded-xl bg-[#2E8A73] px-3 py-1.5 text-xs font-semibold text-white"
                        >
                          {t('hotelGuestProfile.save')}
                        </button>
                      </div>
                    </form>
                  )}

                  {profile.complaints.length === 0 ? (
                    <p className="rounded-xl border border-[var(--rm-border)] p-6 text-center text-xs text-[var(--rm-ink-muted)]">
                      {t('hotelGuestProfile.noComplaints')}
                    </p>
                  ) : (
                    <div className="space-y-2">
                      {profile.complaints.map((c) => (
                        <div key={c.id} className="rounded-xl border border-[var(--rm-border)] p-3 text-xs">
                          <div className="flex flex-wrap items-center justify-between gap-2">
                            <p className="font-semibold text-[var(--rm-ink)]">
                              {c.subject}{' '}
                              <span className="ml-1 rounded-full bg-[var(--rm-surface-muted)] px-2 py-0.5 text-[10px]">
                                {t(`hotelEnums.complaintCategory.${c.category}`, { defaultValue: HOTEL_COMPLAINT_CATEGORY_LABELS[c.category] })} ·{' '}
                                {t(`hotelEnums.complaintSeverity.${c.severity}`, { defaultValue: HOTEL_COMPLAINT_SEVERITY_LABELS[c.severity] })}
                              </span>
                            </p>
                            {canWrite && (
                              <select
                                value={c.status}
                                onChange={(e) =>
                                  handleComplaintStatus(c.id, e.target.value as HotelComplaintStatus)
                                }
                                className="rounded-lg border border-[var(--rm-border)] bg-[var(--rm-surface)] px-2 py-1 text-[11px] font-medium"
                              >
                                {Object.entries(HOTEL_COMPLAINT_STATUS_LABELS).map(([k, v]) => (
                                  <option key={k} value={k}>
                                    {t(`hotelEnums.complaintStatus.${k}`, { defaultValue: v })}
                                  </option>
                                ))}
                              </select>
                            )}
                          </div>
                          {c.description && (
                            <p className="mt-1 text-[var(--rm-ink-muted)]">{c.description}</p>
                          )}
                          <p className="mt-1 text-[11px] text-[var(--rm-ink-muted)]">
                            {c.reportedAt.slice(0, 10)}
                            {c.compensationXof > 0
                              ? t('hotelGuestProfile.commercialGestureSuffix', { amount: formatFcfa(c.compensationXof) })
                              : ''}
                          </p>
                        </div>
                      ))}
                    </div>
                  )}
                </div>
              )}

              {tab === 'loyalty' && (
                <div className="space-y-4">
                  <div className="rounded-xl border border-[var(--rm-border)] bg-[var(--rm-surface-muted)] p-4">
                    <div className="flex flex-wrap items-center justify-between gap-2">
                      <div>
                        <p className="text-xs text-[var(--rm-ink-muted)]">{t('hotelGuestProfile.currentTier')}</p>
                        <p className="text-lg font-bold text-[#1E6655]">
                          {t('hotelGuestProfile.tierPoints', {
                            tier: t(`hotelEnums.loyaltyTier.${loyaltyTier}`, { defaultValue: HOTEL_LOYALTY_TIER_LABELS[loyaltyTier] }),
                            count: currentPts,
                          })}
                        </p>
                      </div>
                      <p className="text-xs text-[var(--rm-ink-muted)]">
                        {nextTier
                          ? t('hotelGuestProfile.ptsToNextTier', {
                              pts: Math.max(0, HOTEL_LOYALTY_THRESHOLDS[nextTier] - currentPts),
                              tier: t(`hotelEnums.loyaltyTier.${nextTier}`, { defaultValue: HOTEL_LOYALTY_TIER_LABELS[nextTier] }),
                            })
                          : t('hotelGuestProfile.maxTierReached')}
                      </p>
                    </div>
                    <div className="mt-3 h-2 w-full overflow-hidden rounded-full bg-white">
                      <div
                        className="h-full rounded-full bg-[#2E8A73]"
                        style={{ width: `${progressPct}%` }}
                      />
                    </div>
                  </div>

                  {canManage && !guest.anonymizedAt && (
                    <form
                      onSubmit={handleAdjustLoyalty}
                      className="grid gap-2 rounded-xl border border-[var(--rm-border)] p-3 sm:grid-cols-4"
                    >
                      <select
                        value={loyaltyForm.txType}
                        onChange={(e) =>
                          setLoyaltyForm((p) => ({
                            ...p,
                            txType: e.target.value as HotelLoyaltyTxType,
                          }))
                        }
                        className="rounded-lg border border-[var(--rm-border)] bg-[var(--rm-surface)] px-2.5 py-1.5 text-xs"
                      >
                        {Object.entries(HOTEL_LOYALTY_TX_LABELS).map(([k, v]) => (
                          <option key={k} value={k}>
                            {t(`hotelEnums.loyaltyTxType.${k}`, { defaultValue: v })}
                          </option>
                        ))}
                      </select>
                      <input
                        type="number"
                        required
                        value={loyaltyForm.pointsDelta}
                        onChange={(e) =>
                          setLoyaltyForm((p) => ({ ...p, pointsDelta: Number(e.target.value || 0) }))
                        }
                        className="rounded-lg border border-[var(--rm-border)] bg-[var(--rm-surface)] px-2.5 py-1.5 text-xs"
                        placeholder={t('hotelGuestProfile.pointsPlaceholder')}
                      />
                      <input
                        required
                        minLength={3}
                        value={loyaltyForm.reason}
                        onChange={(e) => setLoyaltyForm((p) => ({ ...p, reason: e.target.value }))}
                        className="rounded-lg border border-[var(--rm-border)] bg-[var(--rm-surface)] px-2.5 py-1.5 text-xs"
                        placeholder={t('hotelGuestProfile.reasonPlaceholder')}
                      />
                      <div className="flex items-center gap-1.5">
                        <button
                          type="button"
                          onClick={() =>
                            setLoyaltyForm({ txType: 'BONUS', pointsDelta: 50, reason: '' })
                          }
                          className="rounded-lg border border-[var(--rm-border)] bg-[var(--rm-surface)] px-2.5 py-1.5 text-xs font-medium text-[var(--rm-ink-muted)] hover:text-[var(--rm-ink)] hover:bg-[var(--rm-surface-hover)] cursor-pointer transition-colors whitespace-nowrap"
                        >
                          {t('hotelGuestProfile.cancel')}
                        </button>
                        <button
                          type="submit"
                          className="flex-1 rounded-lg bg-[#2E8A73] px-3 py-1.5 text-xs font-semibold text-white cursor-pointer"
                        >
                          {t('hotelGuestProfile.apply')}
                        </button>
                      </div>
                    </form>
                  )}

                  <div className="space-y-1.5">
                    {profile.loyaltyTransactions.length === 0 ? (
                      <p className="rounded-xl border border-[var(--rm-border)] p-5 text-center text-xs text-[var(--rm-ink-muted)]">
                        {t('hotelGuestProfile.noLoyaltyTx')}
                      </p>
                    ) : (
                      profile.loyaltyTransactions.map((tx) => (
                        <div
                          key={tx.id}
                          className="flex items-center justify-between rounded-xl border border-[var(--rm-border)] px-3 py-2 text-xs"
                        >
                          <div>
                            <p className="font-medium text-[var(--rm-ink)]">{tx.reason}</p>
                            <p className="text-[11px] text-[var(--rm-ink-muted)]">
                              {t(`hotelEnums.loyaltyTxType.${tx.txType}`, { defaultValue: HOTEL_LOYALTY_TX_LABELS[tx.txType] })} · {tx.createdAt.slice(0, 10)}
                            </p>
                          </div>
                          <div className="text-right">
                            <p
                              className={`font-bold ${
                                tx.pointsDelta >= 0 ? 'text-emerald-700' : 'text-rose-600'
                              }`}
                            >
                              {tx.pointsDelta >= 0 ? `+${tx.pointsDelta}` : tx.pointsDelta} pts
                            </p>
                            <p className="text-[11px] text-[var(--rm-ink-muted)]">
                              {t('hotelGuestProfile.balanceAfter', { balance: tx.balanceAfter })}
                            </p>
                          </div>
                        </div>
                      ))
                    )}
                  </div>
                </div>
              )}

              {tab === 'messages' && (
                <div className="space-y-4">
                  {canWrite && !guest.anonymizedAt && (
                    <form
                      onSubmit={handleSendMessage}
                      className="space-y-2 rounded-xl border border-[var(--rm-border)] bg-[var(--rm-surface-muted)] p-3"
                    >
                      <div className="flex flex-wrap gap-2">
                        <select
                          value={msgForm.channel}
                          onChange={(e) =>
                            setMsgForm((p) => ({
                              ...p,
                              channel: e.target.value as HotelMessageChannel,
                            }))
                          }
                          className="rounded-lg border border-[var(--rm-border)] bg-[var(--rm-surface)] px-2.5 py-1.5 text-xs"
                        >
                          <option value="WHATSAPP">{t('hotelGuestProfile.channelWhatsApp')}</option>
                          <option value="SMS">{t('hotelGuestProfile.channelSms')}</option>
                          <option value="EMAIL">{t('hotelGuestProfile.channelEmail')}</option>
                        </select>
                        <input
                          value={msgForm.subject}
                          onChange={(e) => setMsgForm((p) => ({ ...p, subject: e.target.value }))}
                          placeholder={t('hotelGuestProfile.msgSubjectPlaceholder')}
                          className="flex-1 rounded-lg border border-[var(--rm-border)] bg-[var(--rm-surface)] px-2.5 py-1.5 text-xs"
                        />
                      </div>
                      <div className="flex gap-2">
                        <input
                          required
                          value={msgForm.body}
                          onChange={(e) => setMsgForm((p) => ({ ...p, body: e.target.value }))}
                          placeholder={t('hotelGuestProfile.msgBodyPlaceholder')}
                          className="flex-1 rounded-lg border border-[var(--rm-border)] bg-[var(--rm-surface)] px-2.5 py-1.5 text-xs"
                        />
                        <button
                          type="button"
                          onClick={() =>
                            setMsgForm({ channel: 'WHATSAPP', subject: '', body: '' })
                          }
                          className="rounded-lg border border-[var(--rm-border)] bg-[var(--rm-surface)] px-3 py-1.5 text-xs font-medium text-[var(--rm-ink-muted)] hover:text-[var(--rm-ink)] hover:bg-[var(--rm-surface-hover)] cursor-pointer transition-colors whitespace-nowrap"
                        >
                          {t('hotelGuestProfile.cancel')}
                        </button>
                        <button
                          type="submit"
                          className="inline-flex items-center gap-1 rounded-lg bg-[#2E8A73] px-3 py-1.5 text-xs font-semibold text-white cursor-pointer"
                        >
                          <Send className="h-3.5 w-3.5" />
                          {t('hotelGuestProfile.send')}
                        </button>
                      </div>
                    </form>
                  )}

                  {profile.messages.length === 0 ? (
                    <p className="rounded-xl border border-[var(--rm-border)] p-6 text-center text-xs text-[var(--rm-ink-muted)]">
                      <MessageSquare className="mx-auto mb-1 h-5 w-5 opacity-40" />
                      {t('hotelGuestProfile.noMessages')}
                    </p>
                  ) : (
                    <div className="space-y-2">
                      {profile.messages.map((m) => (
                        <div key={m.id} className="rounded-xl border border-[var(--rm-border)] p-3 text-xs">
                          <div className="flex justify-between text-[11px] text-[var(--rm-ink-muted)]">
                            <span className="font-semibold text-[var(--rm-ink)]">
                              {m.channel} · {t(`hotelEnums.messageEvent.${m.eventType}`, { defaultValue: HOTEL_MESSAGE_EVENT_LABELS[m.eventType] || m.eventType })}
                            </span>
                            <span>{m.createdAt.slice(0, 16).replace('T', ' ')}</span>
                          </div>
                          {m.subject && <p className="mt-1 font-medium">{m.subject}</p>}
                          <p className="mt-1 text-[var(--rm-ink-muted)]">{m.body}</p>
                        </div>
                      ))}
                    </div>
                  )}
                </div>
              )}

              {tab === 'privacy' && (
                <div className="space-y-4">
                  <div className="rounded-xl border border-[var(--rm-border)] p-4">
                    <h3 className="flex items-center gap-2 text-sm font-semibold text-[var(--rm-ink)]">
                      <ShieldCheck className="h-4 w-4 text-[#2E8A73]" />
                      {t('hotelGuestProfile.consentTitle')}
                    </h3>
                    <div className="mt-3 space-y-2 text-xs">
                      <label className="flex items-center gap-2">
                        <input
                          type="checkbox"
                          disabled={Boolean(guest.anonymizedAt) || !canWrite}
                          checked={consentDraft.consentMarketing}
                          onChange={(e) =>
                            setConsentDraft((p) => ({ ...p, consentMarketing: e.target.checked }))
                          }
                        />
                        {t('hotelGuestProfile.consentMarketingLabel')}
                      </label>
                      <label className="flex items-center gap-2">
                        <input
                          type="checkbox"
                          disabled={Boolean(guest.anonymizedAt) || !canWrite}
                          checked={consentDraft.consentDataProcessing}
                          onChange={(e) =>
                            setConsentDraft((p) => ({
                              ...p,
                              consentDataProcessing: e.target.checked,
                            }))
                          }
                        />
                        {t('hotelGuestProfile.consentDataLabel')}
                      </label>
                      <div className="flex flex-wrap items-center gap-2 pt-1">
                        <label className="text-[var(--rm-ink-muted)]">{t('hotelGuestProfile.retentionUntilLabel')}</label>
                        <input
                          type="date"
                          disabled={Boolean(guest.anonymizedAt) || !canWrite}
                          value={consentDraft.retentionUntil}
                          onChange={(e) =>
                            setConsentDraft((p) => ({ ...p, retentionUntil: e.target.value }))
                          }
                          className="rounded-lg border border-[var(--rm-border)] bg-[var(--rm-surface)] px-2.5 py-1 text-xs"
                        />
                        {canWrite && !guest.anonymizedAt && (
                          <button
                            type="button"
                            onClick={handleSaveConsent}
                            className="rounded-lg bg-[#2E8A73] px-3 py-1.5 text-xs font-semibold text-white"
                          >
                            {t('hotelGuestProfile.save')}
                          </button>
                        )}
                      </div>
                    </div>
                  </div>

                  {canManage && !guest.anonymizedAt && (
                    <div className="rounded-xl border border-rose-200 bg-rose-50/70 p-4 text-xs">
                      <h4 className="font-semibold text-rose-900">
                        {t('hotelGuestProfile.rightToBeForgottenTitle')}
                      </h4>
                      <p className="mt-1 text-rose-800">
                        {t('hotelGuestProfile.rightToBeForgottenDesc')}
                      </p>
                      {!showAnonConfirm ? (
                        <button
                          type="button"
                          onClick={() => setShowAnonConfirm(true)}
                          className="mt-3 rounded-lg border border-rose-300 bg-white px-3 py-1.5 font-semibold text-rose-700 hover:bg-rose-100"
                        >
                          {t('hotelGuestProfile.anonymizeBtn')}
                        </button>
                      ) : (
                        <div className="mt-3 flex flex-wrap gap-2">
                          <input
                            value={anonReason}
                            onChange={(e) => setAnonReason(e.target.value)}
                            placeholder={t('hotelGuestProfile.anonymizeReasonPlaceholder')}
                            className="flex-1 rounded-lg border border-rose-300 bg-white px-2.5 py-1.5"
                          />
                          <button
                            type="button"
                            onClick={handleAnonymize}
                            className="rounded-lg bg-rose-600 px-3 py-1.5 font-semibold text-white"
                          >
                            {t('hotelGuestProfile.confirmAnonymizeBtn')}
                          </button>
                        </div>
                      )}
                    </div>
                  )}

                  {canManage && (
                    <div className="rounded-xl border border-[var(--rm-border)] p-4">
                      <h3 className="mb-2 flex items-center gap-2 text-sm font-semibold text-[var(--rm-ink)]">
                        <History className="h-4 w-4 text-[#2E8A73]" />
                        {t('hotelGuestProfile.accessLogsTitle', { count: profile.accessLogs?.length || 0 })}
                      </h3>
                      {!profile.accessLogs || profile.accessLogs.length === 0 ? (
                        <p className="text-xs text-[var(--rm-ink-muted)]">
                          {t('hotelGuestProfile.noAccessLogs')}
                        </p>
                      ) : (
                        <div className="max-h-52 space-y-1.5 overflow-y-auto text-xs">
                          {profile.accessLogs.map((log) => (
                            <div
                              key={log.id}
                              className="flex flex-wrap items-center justify-between gap-2 rounded-lg bg-[var(--rm-surface-muted)] px-3 py-2"
                            >
                              <div>
                                <p className="font-semibold text-[var(--rm-ink)]">
                                  {t(`hotelEnums.accessType.${log.accessType}`, { defaultValue: HOTEL_GUEST_ACCESS_TYPE_LABELS[log.accessType] || log.accessType })}
                                </p>
                                <p className="text-[11px] text-[var(--rm-ink-muted)]">
                                  {log.actorEmail} ({log.actorRole})
                                  {log.reason ? ` — ${log.reason}` : ''}
                                </p>
                              </div>
                              <span className="text-[11px] text-[var(--rm-ink-muted)]">
                                {log.createdAt.slice(0, 16).replace('T', ' ')}
                              </span>
                            </div>
                          ))}
                        </div>
                      )}
                    </div>
                  )}
                </div>
              )}
            </>
          )}
        </div>
      </div>
    </div>
  );
}
