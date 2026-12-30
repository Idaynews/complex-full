import React, { useCallback, useEffect, useMemo, useState } from 'react';
import { useTranslation } from 'react-i18next';
import QRCode from 'qrcode';
import {
  FileCheck2,
  FileMinus2,
  Plus,
  Printer,
  QrCode,
  RefreshCw,
  Search,
  Settings2,
  ShieldCheck,
  Trash2,
  X,
} from 'lucide-react';
import { apiFetch } from '../../services/api';
import { useToast } from '../../components/Toast';
import { PasswordInput } from '../../components/PasswordInput';
import {
  formatDateTimeFr,
  formatFcfa,
  parseIntInput,
  preventDecimalKeyDown,
} from '../../utils/format';
import type {
  FneClientType,
  FneInvoice,
  FneSettings,
} from '../../types';

interface CertifiableOrder {
  id: string;
  orderNumber: string;
  customerName: string;
  customerPhone: string;
  totalXof: number;
  taxXof: number;
  status: string;
  createdAt: string;
}

interface CertifiableB2b {
  id: string;
  invoiceNumber: string;
  clientName: string;
  clientCompany: string;
  clientTaxId: string;
  totalTtcXof: number;
  status: string;
  createdAt: string;
}

interface FneOverviewResponse {
  settings: FneSettings;
  invoices: FneInvoice[];
  certifiableOrders: CertifiableOrder[];
  certifiableB2bInvoices: CertifiableB2b[];
}

interface FinanceFneTabProps {
  canWriteFinance: boolean;
  preselectedB2bId?: string | null;
  onClearPreselectedB2b?: () => void;
  onChanged?: () => void;
}

export function FinanceFneTab({
  canWriteFinance,
  preselectedB2bId,
  onClearPreselectedB2b,
  onChanged,
}: FinanceFneTabProps) {
  const { t } = useTranslation();
  const { notify } = useToast();
  const [loading, setLoading] = useState(true);
  const [overview, setOverview] = useState<FneOverviewResponse | null>(null);
  const [showConfig, setShowConfig] = useState(false);
  const [showCertify, setShowCertify] = useState(false);
  const [savingConfig, setSavingConfig] = useState(false);
  const [certifying, setCertifying] = useState(false);

  const [configForm, setConfigForm] = useState({
    fneEnabled: true,
    fneMode: 'SANDBOX' as 'SANDBOX' | 'PRODUCTION',
    fneNcc: '',
    fneTaxRegime: 'RNI',
    fneEstablishment: '',
    fnePointOfSale: 'POS-01',
    fneApiUrl: '',
    fneApiKey: '',
  });

  const [sourceType, setSourceType] = useState<'ORDER' | 'B2B_INVOICE' | 'MANUAL'>('ORDER');
  const [selectedOrderId, setSelectedOrderId] = useState('');
  const [selectedB2bId, setSelectedB2bId] = useState('');
  const [clientType, setClientType] = useState<FneClientType>('B2C');
  const [clientName, setClientName] = useState('');
  const [clientCompany, setClientCompany] = useState('');
  const [clientNcc, setClientNcc] = useState('');
  const [clientPhone, setClientPhone] = useState('');
  const [clientEmail, setClientEmail] = useState('');
  const [paymentMethod, setPaymentMethod] = useState('CASH');
  const [taxRatePercent, setTaxRatePercent] = useState(18);
  const [manualItems, setManualItems] = useState<
    Array<{ description: string; quantity: number; unitPriceHtXof: number }>
  >(() => [{ description: t('financeFne.defaultManualDesc'), quantity: 1, unitPriceHtXof: 25000 }]);

  const [search, setSearch] = useState('');
  const [typeFilter, setTypeFilter] = useState<'ALL' | 'SALE' | 'CREDIT_NOTE'>('ALL');
  const [previewFne, setPreviewFne] = useState<FneInvoice | null>(null);
  const [previewQrUrl, setPreviewQrUrl] = useState<string>('');
  const [creditTarget, setCreditTarget] = useState<FneInvoice | null>(null);
  const [creditAmount, setCreditAmount] = useState<number>(0);
  const [creditReason, setCreditReason] = useState('');
  const [issuingCredit, setIssuingCredit] = useState(false);
  const [retryingId, setRetryingId] = useState<string | null>(null);

  const load = useCallback(async () => {
    try {
      const res = await apiFetch<FneOverviewResponse>('/api/restaurant/fne');
      setOverview(res);
      setConfigForm({
        fneEnabled: res.settings.fneEnabled,
        fneMode: res.settings.fneMode,
        fneNcc: res.settings.fneNcc,
        fneTaxRegime: res.settings.fneTaxRegime || 'RNI',
        fneEstablishment: res.settings.fneEstablishment,
        fnePointOfSale: res.settings.fnePointOfSale || 'POS-01',
        fneApiUrl: res.settings.fneApiUrl,
        fneApiKey: '',
      });
      if (!selectedOrderId && res.certifiableOrders.length > 0) {
        setSelectedOrderId(res.certifiableOrders[0].id);
      }
      if (!selectedB2bId && res.certifiableB2bInvoices.length > 0) {
        setSelectedB2bId(res.certifiableB2bInvoices[0].id);
      }
    } catch (err) {
      notify(err instanceof Error ? err.message : t('financeFne.errLoad'), 'error');
    } finally {
      setLoading(false);
    }
  }, [notify, selectedB2bId, selectedOrderId, t]);

  useEffect(() => {
    void load();
  }, [load]);

  useEffect(() => {
    if (preselectedB2bId) {
      setShowCertify(true);
      setSourceType('B2B_INVOICE');
      setSelectedB2bId(preselectedB2bId);
      setClientType('B2B');
      onClearPreselectedB2b?.();
    }
  }, [onClearPreselectedB2b, preselectedB2bId]);

  useEffect(() => {
    let active = true;
    if (!previewFne) {
      setPreviewQrUrl('');
      return;
    }
    QRCode.toDataURL(previewFne.qrPayload || previewFne.verificationUrl, {
      width: 180,
      margin: 1,
    })
      .then((url) => {
        if (active) setPreviewQrUrl(url);
      })
      .catch(() => {
        if (active) setPreviewQrUrl('');
      });
    return () => {
      active = false;
    };
  }, [previewFne]);

  const handleSaveConfig = async (e: React.FormEvent) => {
    e.preventDefault();
    setSavingConfig(true);
    try {
      await apiFetch('/api/restaurant/fne/settings', {
        method: 'PATCH',
        body: JSON.stringify({
          fneEnabled: configForm.fneEnabled,
          fneMode: configForm.fneMode,
          fneNcc: configForm.fneNcc,
          fneTaxRegime: configForm.fneTaxRegime,
          fneEstablishment: configForm.fneEstablishment,
          fnePointOfSale: configForm.fnePointOfSale,
          fneApiUrl: configForm.fneApiUrl,
          ...(configForm.fneApiKey.trim()
            ? { fneApiKey: configForm.fneApiKey.trim() }
            : {}),
        }),
      });
      notify(t('financeFne.toastConfigSaved'), 'success');
      setShowConfig(false);
      await load();
    } catch (err) {
      notify(err instanceof Error ? err.message : t('financeFne.errConfig'), 'error');
    } finally {
      setSavingConfig(false);
    }
  };

  const handleCertify = async (e: React.FormEvent) => {
    e.preventDefault();
    setCertifying(true);
    try {
      const payload: Record<string, unknown> = {
        sourceType,
        clientType,
        paymentMethod,
        taxRatePercent,
      };
      if (sourceType === 'ORDER') {
        if (!selectedOrderId) {
          notify(t('financeFne.errSelectOrder'), 'error');
          setCertifying(false);
          return;
        }
        payload.sourceId = selectedOrderId;
        if (clientName.trim()) payload.clientName = clientName.trim();
        if (clientCompany.trim()) payload.clientCompany = clientCompany.trim();
        if (clientNcc.trim()) payload.clientNcc = clientNcc.trim();
      } else if (sourceType === 'B2B_INVOICE') {
        if (!selectedB2bId) {
          notify(t('financeFne.errSelectB2b'), 'error');
          setCertifying(false);
          return;
        }
        payload.sourceId = selectedB2bId;
        if (clientNcc.trim()) payload.clientNcc = clientNcc.trim();
      } else {
        payload.clientName = clientName.trim() || t('financeFne.defaultWalkin');
        payload.clientCompany = clientCompany.trim();
        payload.clientNcc = clientNcc.trim();
        payload.clientPhone = clientPhone.trim();
        payload.clientEmail = clientEmail.trim();
        payload.items = manualItems.map((it) => ({
          description: it.description.trim(),
          quantity: Number(it.quantity) || 1,
          unitPriceHtXof: Number(it.unitPriceHtXof) || 0,
          taxRatePercent,
        }));
      }

      const res = await apiFetch<{ invoice: FneInvoice }>('/api/restaurant/fne/certify', {
        method: 'POST',
        body: JSON.stringify(payload),
      });
      notify(t('financeFne.toastCertified', { ref: res.invoice.fneReference }), 'success');
      setShowCertify(false);
      setPreviewFne(res.invoice);
      setClientName('');
      setClientCompany('');
      setClientNcc('');
      setClientPhone('');
      setClientEmail('');
      await load();
      onChanged?.();
    } catch (err) {
      notify(err instanceof Error ? err.message : t('financeFne.errCertify'), 'error');
    } finally {
      setCertifying(false);
    }
  };

  const openCreditModal = (inv: FneInvoice) => {
    setCreditTarget(inv);
    setCreditAmount(inv.totalTtcXof);
    setCreditReason(t('financeFne.defaultCreditReason', { ref: inv.fneReference }));
  };

  const handleIssueCreditNote = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!creditTarget) return;
    setIssuingCredit(true);
    try {
      const res = await apiFetch<{ invoice: FneInvoice }>(
        `/api/restaurant/fne/${creditTarget.id}/credit-note`,
        {
          method: 'POST',
          body: JSON.stringify({
            amountTtcXof: creditAmount,
            reason: creditReason,
          }),
        },
      );
      notify(t('financeFne.toastCreditIssued', { ref: res.invoice.fneReference }), 'success');
      setCreditTarget(null);
      setPreviewFne(res.invoice);
      await load();
      onChanged?.();
    } catch (err) {
      notify(err instanceof Error ? err.message : t('financeFne.errCredit'), 'error');
    } finally {
      setIssuingCredit(false);
    }
  };

  const handleRetryFne = async (inv: FneInvoice) => {
    setRetryingId(inv.id);
    try {
      const res = await apiFetch<{ invoice: FneInvoice }>(
        `/api/restaurant/fne/${inv.id}/retry`,
        { method: 'POST' },
      );
      if (res.invoice.status === 'CERTIFIED') {
        notify(t('financeFne.toastRetryCertified', { ref: res.invoice.fneReference }), 'success');
      } else {
        notify(
          res.invoice.lastError ||
            t('financeFne.toastRetryInfo', { status: res.invoice.status }),
          'info',
        );
      }
      await load();
      onChanged?.();
    } catch (err) {
      notify(err instanceof Error ? err.message : t('financeFne.errRetry'), 'error');
    } finally {
      setRetryingId(null);
    }
  };

  const invoices = overview?.invoices || [];
  const filteredInvoices = useMemo(() => {
    const q = search.trim().toLowerCase();
    return invoices.filter((inv) => {
      if (typeFilter !== 'ALL' && inv.invoiceType !== typeFilter) return false;
      if (!q) return true;
      return (
        inv.fneReference.toLowerCase().includes(q) ||
        inv.fneToken.toLowerCase().includes(q) ||
        inv.clientName.toLowerCase().includes(q) ||
        inv.clientCompany.toLowerCase().includes(q) ||
        inv.clientNcc.toLowerCase().includes(q)
      );
    });
  }, [invoices, search, typeFilter]);

  const metrics = useMemo(() => {
    const sales = invoices.filter((i) => i.invoiceType === 'SALE');
    const credits = invoices.filter((i) => i.invoiceType === 'CREDIT_NOTE');
    const grossTtc = sales.reduce((s, i) => s + i.totalTtcXof, 0);
    const creditTtc = credits.reduce((s, i) => s + i.totalTtcXof, 0);
    const totalVat =
      sales.reduce((s, i) => s + i.taxXof, 0) -
      credits.reduce((s, i) => s + i.taxXof, 0);
    return {
      salesCount: sales.length,
      creditsCount: credits.length,
      netTtc: grossTtc - creditTtc,
      totalVat,
    };
  }, [invoices]);

  if (loading && !overview) {
    return (
      <div className="bg-[var(--rm-surface)] rounded-xl border border-[var(--rm-border)] p-8 text-center text-xs text-[var(--rm-ink-muted)]">
        {t('financeFne.loading')}
      </div>
    );
  }

  return (
    <div className="space-y-5" data-testid="finance-fne-panel">
      {/* Top KPI + Actions Strip */}
      <div className="grid grid-cols-1 md:grid-cols-4 gap-4">
        <div className="bg-[var(--rm-surface)] rounded-xl border border-[var(--rm-border)] p-4">
          <p className="text-[11px] font-semibold text-[var(--rm-ink-muted)]">
            {t('financeFne.kpiStatusLabel')}
          </p>
          <p className="text-sm font-extrabold text-[var(--rm-ink)] mt-1 flex items-center gap-1.5">
            <ShieldCheck className="w-4 h-4 text-[#2E8A73] dark:text-[#56C0A6]" />
            <span>
              {overview?.settings.fneMode === 'PRODUCTION' ? t('financeFne.modeProd') : t('financeFne.modeSandbox')}
            </span>
          </p>
          <p className="text-xs text-[var(--rm-ink-muted)] mt-1 tabular-nums">
            {t('financeFne.nccLine', {
              ncc: overview?.settings.fneNcc || t('financeFne.notProvided'),
              regime: overview?.settings.fneTaxRegime || 'RNI',
            })}
          </p>
        </div>
        <div className="bg-[var(--rm-surface)] rounded-xl border border-[var(--rm-border)] p-4">
          <p className="text-[11px] font-semibold text-[var(--rm-ink-muted)]">
            {t('financeFne.kpiCertified')}
          </p>
          <p className="text-xl font-extrabold text-[var(--rm-ink)] mt-1 tabular-nums">
            {metrics.salesCount}
          </p>
          <p className="text-xs text-[var(--rm-ink-muted)] mt-1 tabular-nums">
            {t('financeFne.kpiCreditsCount', { count: metrics.creditsCount })}
          </p>
        </div>
        <div className="bg-[var(--rm-surface)] rounded-xl border border-[var(--rm-border)] p-4">
          <p className="text-[11px] font-semibold text-[var(--rm-ink-muted)]">
            {t('financeFne.kpiNetTtc')}
          </p>
          <p className="text-xl font-extrabold text-[var(--rm-ink)] mt-1 tabular-nums">
            {formatFcfa(metrics.netTtc)}
          </p>
          <p className="text-xs text-[var(--rm-ink-muted)] mt-1 tabular-nums">
            {t('financeFne.kpiNetTtcSub')}
          </p>
        </div>
        <div className="bg-[var(--rm-surface)] rounded-xl border border-[var(--rm-border)] p-4">
          <p className="text-[11px] font-semibold text-[var(--rm-ink-muted)]">
            {t('financeFne.kpiNetVat')}
          </p>
          <p className="text-xl font-extrabold text-[#2E8A73] dark:text-[#56C0A6] mt-1 tabular-nums">
            {formatFcfa(metrics.totalVat)}
          </p>
          <p className="text-xs text-[var(--rm-ink-muted)] mt-1">
            {t('financeFne.kpiNetVatSub')}
          </p>
        </div>
      </div>

      {/* Action bar */}
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div className="flex flex-wrap items-center gap-2">
          <div className="relative">
            <Search className="w-3.5 h-3.5 text-[var(--rm-ink-muted)] absolute left-3 top-1/2 -translate-y-1/2" />
            <input
              type="text"
              value={search}
              onChange={(e) => setSearch(e.target.value)}
              placeholder={t('financeFne.searchPlaceholder')}
              className="pl-8 pr-3 py-2 rounded-lg border border-[var(--rm-border-input)] bg-[var(--rm-surface)] text-[var(--rm-ink)] text-xs w-64"
            />
          </div>
          <select
            value={typeFilter}
            onChange={(e) =>
              setTypeFilter(e.target.value as 'ALL' | 'SALE' | 'CREDIT_NOTE')
            }
            className="px-3 py-2 rounded-lg border border-[var(--rm-border-input)] bg-[var(--rm-surface)] text-[var(--rm-ink)] text-xs font-semibold"
          >
            <option value="ALL">{t('financeFne.filterAll')}</option>
            <option value="SALE">{t('financeFne.filterSale')}</option>
            <option value="CREDIT_NOTE">{t('financeFne.filterCredit')}</option>
          </select>
        </div>

        {canWriteFinance && (
          <div className="flex flex-wrap items-center gap-2">
            <button
              type="button"
              data-testid="fne-config-toggle"
              onClick={() => setShowConfig((v) => !v)}
              className="inline-flex items-center gap-1.5 px-3 py-2 rounded-lg border border-[var(--rm-border)] bg-[var(--rm-surface)] text-[var(--rm-ink)] text-xs font-semibold cursor-pointer hover:border-[#1F6F5C]"
            >
              <Settings2 className="w-3.5 h-3.5" />
              <span>{t('financeFne.settingsBtn')}</span>
            </button>
            <button
              type="button"
              data-testid="fne-new-btn"
              onClick={() => setShowCertify((v) => !v)}
              className="inline-flex items-center gap-1.5 px-4 py-2 rounded-lg bg-[#1F6F5C] text-white text-xs font-semibold cursor-pointer"
            >
              <Plus className="w-3.5 h-3.5" />
              <span>{t('financeFne.newBtn')}</span>
            </button>
          </div>
        )}
      </div>

      {/* Configuration Drawer */}
      {showConfig && canWriteFinance && (
        <form
          onSubmit={handleSaveConfig}
          data-testid="fne-config-form"
          className="bg-[var(--rm-surface)] rounded-xl border border-[var(--rm-border)] p-5 space-y-4"
        >
          <div className="flex items-center justify-between">
            <div>
              <h3 className="text-sm font-bold text-[var(--rm-ink)]">
                {t('financeFne.configTitle')}
              </h3>
              <p className="text-xs text-[var(--rm-ink-muted)]">
                {t('financeFne.configSubtitle')}
              </p>
            </div>
            <button
              type="button"
              onClick={() => setShowConfig(false)}
              className="p-1 text-[var(--rm-ink-muted)] hover:text-[var(--rm-ink)] cursor-pointer"
            >
              <X className="w-4 h-4" />
            </button>
          </div>

          <div className="grid grid-cols-1 sm:grid-cols-3 gap-3 text-xs">
            <div>
              <label className="block font-semibold text-[var(--rm-ink)] mb-1">
                {t('financeFne.envLabel')}
              </label>
              <select
                value={configForm.fneMode}
                onChange={(e) =>
                  setConfigForm({
                    ...configForm,
                    fneMode: e.target.value as 'SANDBOX' | 'PRODUCTION',
                  })
                }
                className="w-full px-3 py-2 rounded-lg border border-[var(--rm-border-input)] bg-[var(--rm-surface)] text-[var(--rm-ink)]"
              >
                <option value="SANDBOX">{t('financeFne.envSandbox')}</option>
                <option value="PRODUCTION">{t('financeFne.envProd')}</option>
              </select>
            </div>
            <div>
              <label className="block font-semibold text-[var(--rm-ink)] mb-1">
                {t('financeFne.nccLabel')}
              </label>
              <input
                type="text"
                placeholder={t('financeFne.nccPlaceholder')}
                value={configForm.fneNcc}
                onChange={(e) =>
                  setConfigForm({ ...configForm, fneNcc: e.target.value })
                }
                className="w-full px-3 py-2 rounded-lg border border-[var(--rm-border-input)] bg-[var(--rm-surface)] text-[var(--rm-ink)] font-mono"
              />
            </div>
            <div>
              <label className="block font-semibold text-[var(--rm-ink)] mb-1">
                {t('financeFne.taxRegimeLabel')}
              </label>
              <select
                value={configForm.fneTaxRegime}
                onChange={(e) =>
                  setConfigForm({ ...configForm, fneTaxRegime: e.target.value })
                }
                className="w-full px-3 py-2 rounded-lg border border-[var(--rm-border-input)] bg-[var(--rm-surface)] text-[var(--rm-ink)]"
              >
                <option value="RNI">{t('financeFne.regimeRni')}</option>
                <option value="RSI">{t('financeFne.regimeRsi')}</option>
                <option value="TEE">{t('financeFne.regimeTee')}</option>
                <option value="RME">{t('financeFne.regimeRme')}</option>
              </select>
            </div>
            <div>
              <label className="block font-semibold text-[var(--rm-ink)] mb-1">
                {t('financeFne.estNameLabel')}
              </label>
              <input
                type="text"
                placeholder={t('financeFne.estNamePlaceholder')}
                value={configForm.fneEstablishment}
                onChange={(e) =>
                  setConfigForm({ ...configForm, fneEstablishment: e.target.value })
                }
                className="w-full px-3 py-2 rounded-lg border border-[var(--rm-border-input)] bg-[var(--rm-surface)] text-[var(--rm-ink)]"
              />
            </div>
            <div>
              <label className="block font-semibold text-[var(--rm-ink)] mb-1">
                {t('financeFne.posCodeLabel')}
              </label>
              <input
                type="text"
                placeholder="POS-01"
                value={configForm.fnePointOfSale}
                onChange={(e) =>
                  setConfigForm({ ...configForm, fnePointOfSale: e.target.value })
                }
                className="w-full px-3 py-2 rounded-lg border border-[var(--rm-border-input)] bg-[var(--rm-surface)] text-[var(--rm-ink)] font-mono"
              />
            </div>
            <div>
              <label className="block font-semibold text-[var(--rm-ink)] mb-1">
                {t('financeFne.apiUrlLabel')}
              </label>
              <input
                type="url"
                placeholder="https://api.fne.dgi.gouv.ci/ws/invoices/sign"
                value={configForm.fneApiUrl}
                onChange={(e) =>
                  setConfigForm({ ...configForm, fneApiUrl: e.target.value })
                }
                className="w-full px-3 py-2 rounded-lg border border-[var(--rm-border-input)] bg-[var(--rm-surface)] text-[var(--rm-ink)]"
              />
            </div>
            <div className="sm:col-span-2">
              <label className="block font-semibold text-[var(--rm-ink)] mb-1">
                {t('financeFne.apiKeyLabel')}{' '}
                {overview?.settings.hasFneApiKey && (
                  <span className="text-[#2E8A73] dark:text-[#56C0A6] font-normal">
                    {t('financeFne.apiKeyActiveHint')}
                  </span>
                )}
              </label>
              <PasswordInput
                autoComplete="new-password"
                placeholder="••••••••••••"
                value={configForm.fneApiKey}
                onChange={(e) =>
                  setConfigForm({ ...configForm, fneApiKey: e.target.value })
                }
                className="w-full px-3 py-2 rounded-lg border border-[var(--rm-border-input)] bg-[var(--rm-surface)] text-[var(--rm-ink)]"
              />
            </div>
            <div className="flex items-end">
              <label className="inline-flex items-center gap-2 text-xs font-semibold text-[var(--rm-ink)] cursor-pointer py-2">
                <input
                  type="checkbox"
                  checked={configForm.fneEnabled}
                  onChange={(e) =>
                    setConfigForm({ ...configForm, fneEnabled: e.target.checked })
                  }
                />
                <span>{t('financeFne.enableFneLabel')}</span>
              </label>
            </div>
          </div>

          <div className="flex justify-end gap-2 pt-2">
            <button
              type="button"
              onClick={() => setShowConfig(false)}
              className="px-4 py-2 rounded-lg border border-[var(--rm-border)] text-xs font-semibold text-[var(--rm-ink)] cursor-pointer"
            >
              {t('financeFne.close')}
            </button>
            <button
              type="submit"
              disabled={savingConfig}
              className="px-4 py-2 rounded-lg bg-[#1D2623] dark:bg-[#1F6F5C] text-white text-xs font-semibold cursor-pointer disabled:opacity-50"
            >
              {savingConfig ? t('financeFne.saving') : t('financeFne.saveConfig')}
            </button>
          </div>
        </form>
      )}

      {/* Certification Form */}
      {showCertify && canWriteFinance && (
        <form
          onSubmit={handleCertify}
          data-testid="fne-certify-form"
          className="bg-[var(--rm-surface)] rounded-xl border border-[var(--rm-border)] p-5 space-y-4"
        >
          <div className="flex items-center justify-between">
            <h3 className="text-sm font-bold text-[var(--rm-ink)]">
              {t('financeFne.certifyTitle')}
            </h3>
            <button
              type="button"
              onClick={() => setShowCertify(false)}
              className="p-1 text-[var(--rm-ink-muted)] hover:text-[var(--rm-ink)] cursor-pointer"
            >
              <X className="w-4 h-4" />
            </button>
          </div>

          <div className="grid grid-cols-3 gap-2 text-xs">
            {(
              [
                { id: 'ORDER', label: t('financeFne.srcOrder') },
                { id: 'B2B_INVOICE', label: t('financeFne.srcB2b') },
                { id: 'MANUAL', label: t('financeFne.srcManual') },
              ] as const
            ).map((src) => (
              <button
                key={src.id}
                type="button"
                onClick={() => {
                  setSourceType(src.id);
                  if (src.id === 'B2B_INVOICE') setClientType('B2B');
                }}
                className={`py-2 px-3 rounded-lg font-semibold border cursor-pointer transition-colors ${
                  sourceType === src.id
                    ? 'bg-[#1D2623] dark:bg-[#1F6F5C] text-white border-transparent'
                    : 'border-[var(--rm-border)] text-[var(--rm-ink-muted)] hover:text-[var(--rm-ink)]'
                }`}
              >
                {src.label}
              </button>
            ))}
          </div>

          <div className="grid grid-cols-1 sm:grid-cols-3 gap-3 text-xs">
            {sourceType === 'ORDER' && (
              <div className="sm:col-span-2">
                <label className="block font-semibold text-[var(--rm-ink)] mb-1">
                  {t('financeFne.orderToCertify')}
                </label>
                <select
                  value={selectedOrderId}
                  onChange={(e) => setSelectedOrderId(e.target.value)}
                  className="w-full px-3 py-2 rounded-lg border border-[var(--rm-border-input)] bg-[var(--rm-surface)] text-[var(--rm-ink)]"
                >
                  <option value="">{t('financeFne.selectOrderPlaceholder')}</option>
                  {(overview?.certifiableOrders || []).map((ord) => (
                    <option key={ord.id} value={ord.id}>
                      {ord.orderNumber} · {ord.customerName} · {formatFcfa(ord.totalXof)}
                    </option>
                  ))}
                </select>
              </div>
            )}

            {sourceType === 'B2B_INVOICE' && (
              <div className="sm:col-span-2">
                <label className="block font-semibold text-[var(--rm-ink)] mb-1">
                  {t('financeFne.b2bToCertify')}
                </label>
                <select
                  value={selectedB2bId}
                  onChange={(e) => setSelectedB2bId(e.target.value)}
                  className="w-full px-3 py-2 rounded-lg border border-[var(--rm-border-input)] bg-[var(--rm-surface)] text-[var(--rm-ink)]"
                >
                  <option value="">{t('financeFne.selectB2bPlaceholder')}</option>
                  {(overview?.certifiableB2bInvoices || []).map((b2b) => (
                    <option key={b2b.id} value={b2b.id}>
                      {b2b.invoiceNumber} · {b2b.clientCompany || b2b.clientName} ·{' '}
                      {formatFcfa(b2b.totalTtcXof)}
                    </option>
                  ))}
                </select>
              </div>
            )}

            <div>
              <label className="block font-semibold text-[var(--rm-ink)] mb-1">
                {t('financeFne.clientSegment')}
              </label>
              <select
                value={clientType}
                onChange={(e) => setClientType(e.target.value as FneClientType)}
                className="w-full px-3 py-2 rounded-lg border border-[var(--rm-border-input)] bg-[var(--rm-surface)] text-[var(--rm-ink)]"
              >
                <option value="B2C">{t('financeFne.segB2c')}</option>
                <option value="B2B">{t('financeFne.segB2b')}</option>
                <option value="B2G">{t('financeFne.segB2g')}</option>
                <option value="B2F">{t('financeFne.segB2f')}</option>
              </select>
            </div>

            <div>
              <label className="block font-semibold text-[var(--rm-ink)] mb-1">
                {t('financeFne.paymentMethod')}
              </label>
              <select
                value={paymentMethod}
                onChange={(e) => setPaymentMethod(e.target.value)}
                className="w-full px-3 py-2 rounded-lg border border-[var(--rm-border-input)] bg-[var(--rm-surface)] text-[var(--rm-ink)]"
              >
                <option value="CASH">{t('financeFne.payCash')}</option>
                <option value="MOBILE_MONEY">{t('financeFne.payMomo')}</option>
                <option value="CARD">{t('financeFne.payCard')}</option>
                <option value="TRANSFER">{t('financeFne.payTransfer')}</option>
                <option value="DEFERRED">{t('financeFne.payDeferred')}</option>
              </select>
            </div>

            <div>
              <label className="block font-semibold text-[var(--rm-ink)] mb-1">
                {t('financeFne.vatRateLabel')}
              </label>
              <input
                type="number"
                min={0}
                max={30}
                value={taxRatePercent}
                onChange={(e) => setTaxRatePercent(Number(e.target.value) || 0)}
                className="w-full px-3 py-2 rounded-lg border border-[var(--rm-border-input)] bg-[var(--rm-surface)] text-[var(--rm-ink)] tabular-nums"
              />
            </div>

            <div>
              <label className="block font-semibold text-[var(--rm-ink)] mb-1">
                {t('financeFne.clientNccLabel')} {clientType === 'B2B' ? '*' : t('financeFne.optionalTag')}
              </label>
              <input
                type="text"
                required={clientType === 'B2B' && sourceType !== 'B2B_INVOICE'}
                placeholder="ex: 1904821A"
                value={clientNcc}
                onChange={(e) => setClientNcc(e.target.value)}
                className="w-full px-3 py-2 rounded-lg border border-[var(--rm-border-input)] bg-[var(--rm-surface)] text-[var(--rm-ink)] font-mono"
              />
            </div>

            {sourceType === 'MANUAL' && (
              <>
                <div>
                  <label className="block font-semibold text-[var(--rm-ink)] mb-1">
                    {t('financeFne.clientNameLabel')}
                  </label>
                  <input
                    required
                    type="text"
                    placeholder={t('financeFne.clientNamePlaceholder')}
                    value={clientName}
                    onChange={(e) => setClientName(e.target.value)}
                    className="w-full px-3 py-2 rounded-lg border border-[var(--rm-border-input)] bg-[var(--rm-surface)] text-[var(--rm-ink)]"
                  />
                </div>
                <div>
                  <label className="block font-semibold text-[var(--rm-ink)] mb-1">
                    {t('financeFne.clientCompanyLabel')}
                  </label>
                  <input
                    type="text"
                    value={clientCompany}
                    onChange={(e) => setClientCompany(e.target.value)}
                    className="w-full px-3 py-2 rounded-lg border border-[var(--rm-border-input)] bg-[var(--rm-surface)] text-[var(--rm-ink)]"
                  />
                </div>
                <div>
                  <label className="block font-semibold text-[var(--rm-ink)] mb-1">
                    {t('financeFne.clientPhoneLabel')}
                  </label>
                  <input
                    type="tel"
                    value={clientPhone}
                    onChange={(e) => setClientPhone(e.target.value)}
                    className="w-full px-3 py-2 rounded-lg border border-[var(--rm-border-input)] bg-[var(--rm-surface)] text-[var(--rm-ink)]"
                  />
                </div>
              </>
            )}
          </div>

          {sourceType === 'MANUAL' && (
            <div className="space-y-2 text-xs">
              <div className="flex items-center justify-between">
                <span className="font-semibold text-[var(--rm-ink)]">
                  {t('financeFne.manualItemsTitle')}
                </span>
                <button
                  type="button"
                  onClick={() =>
                    setManualItems((prev) => [
                      ...prev,
                      { description: '', quantity: 1, unitPriceHtXof: 10000 },
                    ])
                  }
                  className="font-semibold text-[#1F6F5C] dark:text-[#56C0A6] hover:underline cursor-pointer"
                >
                  {t('financeFne.addLine')}
                </button>
              </div>
              {manualItems.map((ln, idx) => (
                <div key={idx} className="grid grid-cols-12 gap-2 items-center">
                  <input
                    required
                    type="text"
                    placeholder={t('financeFne.descPlaceholder')}
                    value={ln.description}
                    onChange={(e) =>
                      setManualItems((prev) =>
                        prev.map((r, i) =>
                          i === idx ? { ...r, description: e.target.value } : r,
                        ),
                      )
                    }
                    className="col-span-6 px-3 py-2 rounded-lg border border-[var(--rm-border-input)] bg-[var(--rm-surface)] text-[var(--rm-ink)]"
                  />
                  <input
                    type="number"
                    inputMode="numeric"
                    step={1}
                    min={1}
                    value={ln.quantity}
                    onKeyDown={(e) => preventDecimalKeyDown(e)}
                    onChange={(e) =>
                      setManualItems((prev) =>
                        prev.map((r, i) =>
                          i === idx
                            ? {
                                ...r,
                                quantity: parseIntInput(e.target.value, 1, 1),
                              }
                            : r,
                        ),
                      )
                    }
                    className="col-span-2 px-3 py-2 rounded-lg border border-[var(--rm-border-input)] bg-[var(--rm-surface)] text-[var(--rm-ink)] tabular-nums"
                  />
                  <input
                    type="number"
                    inputMode="numeric"
                    step={1}
                    min={0}
                    value={ln.unitPriceHtXof}
                    onKeyDown={(e) => preventDecimalKeyDown(e)}
                    onChange={(e) =>
                      setManualItems((prev) =>
                        prev.map((r, i) =>
                          i === idx
                            ? {
                                ...r,
                                unitPriceHtXof: parseIntInput(
                                  e.target.value,
                                  0,
                                  0,
                                ),
                              }
                            : r,
                        ),
                      )
                    }
                    className="col-span-3 px-3 py-2 rounded-lg border border-[var(--rm-border-input)] bg-[var(--rm-surface)] text-[var(--rm-ink)] tabular-nums"
                  />
                  {manualItems.length > 1 && (
                    <button
                      type="button"
                      onClick={() =>
                        setManualItems((prev) => prev.filter((_, i) => i !== idx))
                      }
                      className="col-span-1 p-2 text-[#C24B4B] cursor-pointer"
                    >
                      <Trash2 className="w-3.5 h-3.5" />
                    </button>
                  )}
                </div>
              ))}
            </div>
          )}

          <div className="flex justify-end gap-2 pt-2">
            <button
              type="button"
              onClick={() => setShowCertify(false)}
              className="px-4 py-2 rounded-lg border border-[var(--rm-border)] text-xs font-semibold text-[var(--rm-ink)] cursor-pointer"
            >
              {t('financeFne.cancel')}
            </button>
            <button
              type="submit"
              disabled={certifying}
              className="inline-flex items-center gap-1.5 px-4 py-2 rounded-lg bg-[#1F6F5C] text-white text-xs font-semibold cursor-pointer disabled:opacity-50"
            >
              <FileCheck2 className="w-3.5 h-3.5" />
              <span>{certifying ? t('financeFne.certifying') : t('financeFne.certifySubmit')}</span>
            </button>
          </div>
        </form>
      )}

      {/* Register Table */}
      <div className="bg-[var(--rm-surface)] rounded-xl border border-[var(--rm-border)] overflow-x-auto">
        {filteredInvoices.length === 0 ? (
          <p className="p-8 text-center text-xs text-[var(--rm-ink-muted)]">
            {t('financeFne.empty')}
          </p>
        ) : (
          <table className="w-full text-left text-xs">
            <thead className="border-b border-[var(--rm-border)] text-[var(--rm-ink-muted)]">
              <tr>
                <th className="py-3 px-4 font-semibold">{t('financeFne.colRef')}</th>
                <th className="py-3 px-4 font-semibold">{t('financeFne.colTypeClient')}</th>
                <th className="py-3 px-4 font-semibold">{t('financeFne.colToken')}</th>
                <th className="py-3 px-4 font-semibold text-right">{t('financeFne.colHt')}</th>
                <th className="py-3 px-4 font-semibold text-right">{t('financeFne.colVat')}</th>
                <th className="py-3 px-4 font-semibold text-right">{t('financeFne.colTtc')}</th>
                <th className="py-3 px-4 font-semibold">{t('financeFne.colStatus')}</th>
                <th className="py-3 px-4 font-semibold text-right">{t('financeFne.colActions')}</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-[var(--rm-border-subtle)]">
              {filteredInvoices.map((inv) => (
                <tr key={inv.id} className="hover:bg-[var(--rm-surface-hover)]/60">
                  <td className="py-3 px-4 font-mono font-bold text-[var(--rm-ink)] tabular-nums">
                    <div>{inv.fneReference}</div>
                    <div className="text-[11px] font-sans font-normal text-[var(--rm-ink-muted)]">
                      {formatDateTimeFr(inv.certifiedAt)}
                    </div>
                  </td>
                  <td className="py-3 px-4">
                    <div className="font-semibold text-[var(--rm-ink)]">
                      {inv.invoiceType === 'CREDIT_NOTE' ? (
                        <span className="text-[#C24B4B]">{t('financeFne.typeCreditShort')}</span>
                      ) : (
                        <span className="text-[#2E8A73] dark:text-[#56C0A6]">{t('financeFne.typeSaleShort')}</span>
                      )}{' '}
                      · {inv.clientType} · {inv.clientCompany || inv.clientName}
                    </div>
                    {inv.clientNcc && (
                      <div className="text-[11px] text-[var(--rm-ink-muted)] font-mono">
                        {t('financeFne.clientNccPrefix', { ncc: inv.clientNcc })}
                      </div>
                    )}
                  </td>
                  <td className="py-3 px-4 font-mono text-[11px] text-[var(--rm-ink-muted)]">
                    {inv.fneToken}
                  </td>
                  <td className="py-3 px-4 text-right tabular-nums text-[var(--rm-ink)]">
                    {formatFcfa(inv.subtotalHtXof)}
                  </td>
                  <td className="py-3 px-4 text-right tabular-nums text-[var(--rm-ink-muted)]">
                    {formatFcfa(inv.taxXof)}
                  </td>
                  <td className="py-3 px-4 text-right tabular-nums font-extrabold text-[var(--rm-ink)]">
                    {inv.invoiceType === 'CREDIT_NOTE' ? '-' : ''}
                    {formatFcfa(inv.totalTtcXof)}
                  </td>
                  <td className="py-3 px-4">
                    <span
                      className={`font-semibold ${
                        inv.status === 'CERTIFIED'
                          ? 'text-emerald-600 dark:text-emerald-400'
                          : inv.status === 'PENDING_SYNC'
                            ? 'text-amber-600 dark:text-amber-400'
                            : 'text-[#C24B4B]'
                      }`}
                    >
                      {inv.status === 'CERTIFIED'
                        ? t('financeFne.statusCertified')
                        : inv.status === 'PENDING_SYNC'
                          ? t('financeFne.statusPendingSync')
                          : t('financeFne.statusFailed')}
                    </span>
                    <div className="text-[10px] text-[var(--rm-ink-muted)] tabular-nums">
                      {inv.mode}
                      {inv.status !== 'CERTIFIED'
                        ? ` · ${t('financeFne.retriesMeta', {
                            count: inv.retryCount ?? 0,
                            max: inv.maxRetries ?? 5,
                          })}`
                        : ''}
                    </div>
                    {inv.status !== 'CERTIFIED' && inv.lastError && (
                      <div
                        className="text-[10px] text-[#C24B4B] max-w-[180px] truncate"
                        title={inv.lastError}
                      >
                        {inv.lastError}
                      </div>
                    )}
                  </td>
                  <td className="py-3 px-4 text-right">
                    <div className="inline-flex flex-wrap items-center justify-end gap-1.5">
                      {canWriteFinance &&
                        (inv.status === 'PENDING_SYNC' || inv.status === 'FAILED') && (
                          <button
                            type="button"
                            disabled={retryingId === inv.id}
                            onClick={() => void handleRetryFne(inv)}
                            data-testid={`fne-retry-btn-${inv.id}`}
                            className="inline-flex items-center gap-1 px-2.5 py-1.5 rounded-lg border border-amber-500/40 text-amber-700 dark:text-amber-300 font-semibold hover:border-[#1F6F5C] cursor-pointer disabled:opacity-50 whitespace-nowrap"
                          >
                            <RefreshCw
                              className={`w-3.5 h-3.5 ${
                                retryingId === inv.id ? 'animate-spin' : ''
                              }`}
                            />
                            <span>
                              {retryingId === inv.id ? t('financeFne.retrying') : t('financeFne.retryDgi')}
                            </span>
                          </button>
                        )}
                      <button
                        type="button"
                        onClick={() => setPreviewFne(inv)}
                        className="inline-flex items-center gap-1 px-2.5 py-1.5 rounded-lg border border-[var(--rm-border)] text-[var(--rm-ink)] font-semibold hover:border-[#1F6F5C] cursor-pointer"
                      >
                        <QrCode className="w-3.5 h-3.5 text-[#1F6F5C] dark:text-[#56C0A6]" />
                        <span>{t('financeFne.stickerFne')}</span>
                      </button>
                      {canWriteFinance && inv.invoiceType === 'SALE' && (
                        <button
                          type="button"
                          onClick={() => openCreditModal(inv)}
                          className="inline-flex items-center gap-1 px-2.5 py-1.5 rounded-lg border border-[var(--rm-border)] text-[#C24B4B] font-semibold hover:border-[#C24B4B] cursor-pointer"
                        >
                          <FileMinus2 className="w-3.5 h-3.5" />
                          <span>{t('financeFne.creditNoteBtn')}</span>
                        </button>
                      )}
                    </div>
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        )}
      </div>

      {/* Printable Official FNE Sticker Modal */}
      {previewFne && (
        <div className="fixed inset-0 z-50 bg-[#0F1413]/70 flex items-center justify-center p-4">
          <div className="bg-[var(--rm-surface)] rounded-2xl border border-[var(--rm-border)] max-w-xl w-full max-h-[92vh] overflow-y-auto p-6 space-y-4">
            <div className="flex items-start justify-between gap-3">
              <div>
                <p className="text-[11px] font-bold text-[#1F6F5C] dark:text-[#56C0A6] uppercase tracking-wide">
                  {t('financeFne.previewEyebrow', { mode: previewFne.mode })}
                </p>
                <h3 className="text-lg font-extrabold text-[var(--rm-ink)] font-mono mt-0.5">
                  {previewFne.invoiceType === 'CREDIT_NOTE'
                    ? t('financeFne.previewTitleCredit')
                    : t('financeFne.previewTitleSale')}{' '}
                  · {previewFne.fneReference}
                </h3>
              </div>
              <button
                type="button"
                onClick={() => setPreviewFne(null)}
                className="p-1 text-[var(--rm-ink-muted)] hover:text-[var(--rm-ink)] cursor-pointer"
              >
                <X className="w-4 h-4" />
              </button>
            </div>

            <div className="grid grid-cols-1 sm:grid-cols-2 gap-3 text-xs bg-[var(--rm-surface-muted)] p-4 rounded-xl">
              <div className="space-y-0.5">
                <p className="text-[11px] font-semibold text-[var(--rm-ink-muted)]">
                  {t('financeFne.issuer')}
                </p>
                <p className="font-bold text-[var(--rm-ink)]">
                  {overview?.settings.fneEstablishment || 'Resto’MAX'}
                </p>
                <p className="text-[var(--rm-ink)] font-mono">
                  {t('financeFne.nccLine', {
                    ncc: overview?.settings.fneNcc || t('financeFne.notProvided'),
                    regime: overview?.settings.fneTaxRegime || 'RNI',
                  })}
                </p>
                <p className="text-[var(--rm-ink-muted)]">
                  {t('financeFne.posLine', { pos: overview?.settings.fnePointOfSale || 'POS-01' })}
                </p>
              </div>
              <div className="space-y-0.5">
                <p className="text-[11px] font-semibold text-[var(--rm-ink-muted)]">
                  {t('financeFne.clientHeader', { type: previewFne.clientType })}
                </p>
                <p className="font-bold text-[var(--rm-ink)]">
                  {previewFne.clientCompany || previewFne.clientName}
                </p>
                {previewFne.clientNcc && (
                  <p className="font-mono text-[var(--rm-ink)]">
                    NCC : {previewFne.clientNcc}
                  </p>
                )}
                <p className="text-[var(--rm-ink-muted)]">
                  {t('financeFne.settlementLine', { method: previewFne.paymentMethod })}
                </p>
              </div>
            </div>

            <table className="w-full text-left text-xs border-t border-b border-[var(--rm-border)]">
              <thead className="text-[var(--rm-ink-muted)]">
                <tr>
                  <th className="py-2">{t('financeFne.colDesc')}</th>
                  <th className="py-2 text-right">{t('financeFne.colQty')}</th>
                  <th className="py-2 text-right">{t('financeFne.colUnitHt')}</th>
                  <th className="py-2 text-right">{t('financeFne.colTotalTtc')}</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-[var(--rm-border-subtle)] tabular-nums">
                {previewFne.items.map((ln, idx) => (
                  <tr key={idx}>
                    <td className="py-2 text-[var(--rm-ink)]">{ln.description}</td>
                    <td className="py-2 text-right">{ln.quantity}</td>
                    <td className="py-2 text-right">
                      {formatFcfa(ln.unitPriceHtXof)}
                    </td>
                    <td className="py-2 text-right font-semibold">
                      {formatFcfa(ln.lineTtcXof)}
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>

            <div className="flex flex-col sm:flex-row items-center justify-between gap-4 pt-1">
              <div className="flex items-center gap-3">
                {previewQrUrl ? (
                  <img
                    src={previewQrUrl}
                    alt={t('financeFne.qrAlt', { ref: previewFne.fneReference })}
                    className="w-28 h-28 rounded-lg border border-[var(--rm-border)] bg-white p-1"
                  />
                ) : (
                  <div className="w-28 h-28 rounded-lg border border-[var(--rm-border)] flex items-center justify-center text-[10px] text-[var(--rm-ink-muted)]">
                    {t('financeFne.qrPlaceholder')}
                  </div>
                )}
                <div className="text-[11px] space-y-1">
                  <p className="font-bold text-[var(--rm-ink)]">{t('financeFne.stickerHeading')}</p>
                  <p className="font-mono text-[var(--rm-ink)]">{previewFne.fneToken}</p>
                  <p className="text-[var(--rm-ink-muted)]">
                    {t('financeFne.certifiedOn', { date: formatDateTimeFr(previewFne.certifiedAt) })}
                  </p>
                </div>
              </div>

              <div className="text-xs text-right space-y-1 tabular-nums">
                <p className="text-[var(--rm-ink-muted)]">
                  {t('financeFne.totalHtLabel')} <strong>{formatFcfa(previewFne.subtotalHtXof)}</strong>
                </p>
                <p className="text-[var(--rm-ink-muted)]">
                  {t('financeFne.vatLabel', { rate: previewFne.taxRatePercent })}{' '}
                  <strong>{formatFcfa(previewFne.taxXof)}</strong>
                </p>
                <p className="text-base font-extrabold text-[var(--rm-ink)]">
                  {previewFne.invoiceType === 'CREDIT_NOTE' ? t('financeFne.netCreditTtc') : t('financeFne.netSaleTtc')}
                  {formatFcfa(previewFne.totalTtcXof)}
                </p>
              </div>
            </div>

            <div className="flex justify-end gap-2 pt-2">
              <button
                type="button"
                onClick={() => setPreviewFne(null)}
                className="px-4 py-2 rounded-lg border border-[var(--rm-border)] text-xs font-semibold text-[var(--rm-ink)] cursor-pointer"
              >
                {t('financeFne.close')}
              </button>
              <button
                type="button"
                onClick={() => window.print()}
                className="inline-flex items-center gap-1.5 px-4 py-2 rounded-lg bg-[#1D2623] dark:bg-[#1F6F5C] text-white text-xs font-semibold cursor-pointer"
              >
                <Printer className="w-3.5 h-3.5" />
                <span>{t('financeFne.printNormalized')}</span>
              </button>
            </div>
          </div>
        </div>
      )}

      {/* Issue Credit Note Modal */}
      {creditTarget && (
        <div className="fixed inset-0 z-50 bg-[#0F1413]/70 flex items-center justify-center p-4">
          <form
            onSubmit={handleIssueCreditNote}
            className="bg-[var(--rm-surface)] rounded-2xl border border-[var(--rm-border)] max-w-md w-full p-6 space-y-4"
          >
            <div className="flex items-center justify-between">
              <h3 className="text-base font-bold text-[var(--rm-ink)]">
                {t('financeFne.creditModalTitle', { ref: creditTarget.fneReference })}
              </h3>
              <button
                type="button"
                onClick={() => setCreditTarget(null)}
                className="p-1 text-[var(--rm-ink-muted)] hover:text-[var(--rm-ink)] cursor-pointer"
              >
                <X className="w-4 h-4" />
              </button>
            </div>
            <p className="text-xs text-[var(--rm-ink-muted)]">
              {t('financeFne.creditInitialAmount')}{' '}
              <strong className="text-[var(--rm-ink)] tabular-nums">
                {formatFcfa(creditTarget.totalTtcXof)}
              </strong>
            </p>
            <div>
              <label className="block text-xs font-semibold text-[var(--rm-ink)] mb-1">
                {t('financeFne.creditAmountLabel')}
              </label>
              <input
                required
                type="number"
                inputMode="numeric"
                step={1}
                min={1}
                max={creditTarget.totalTtcXof}
                value={creditAmount}
                onKeyDown={(e) => preventDecimalKeyDown(e)}
                onChange={(e) =>
                  setCreditAmount(
                    parseIntInput(
                      e.target.value,
                      0,
                      0,
                      creditTarget.totalTtcXof,
                    ),
                  )
                }
                className="w-full px-3 py-2 rounded-lg border border-[var(--rm-border-input)] bg-[var(--rm-surface)] text-[var(--rm-ink)] text-sm tabular-nums"
              />
            </div>
            <div>
              <label className="block text-xs font-semibold text-[var(--rm-ink)] mb-1">
                {t('financeFne.creditReasonLabel')}
              </label>
              <input
                required
                type="text"
                value={creditReason}
                onChange={(e) => setCreditReason(e.target.value)}
                className="w-full px-3 py-2 rounded-lg border border-[var(--rm-border-input)] bg-[var(--rm-surface)] text-[var(--rm-ink)] text-sm"
              />
            </div>
            <div className="flex gap-3 pt-2">
              <button
                type="button"
                onClick={() => setCreditTarget(null)}
                className="flex-1 py-2 rounded-lg border border-[var(--rm-border)] text-xs font-semibold text-[var(--rm-ink)] cursor-pointer"
              >
                {t('financeFne.cancel')}
              </button>
              <button
                type="submit"
                disabled={issuingCredit}
                className="flex-1 py-2 rounded-lg bg-[#C24B4B] text-white text-xs font-semibold cursor-pointer disabled:opacity-50"
              >
                {issuingCredit ? t('financeFne.issuingCredit') : t('financeFne.submitCredit')}
              </button>
            </div>
          </form>
        </div>
      )}
    </div>
  );
}
