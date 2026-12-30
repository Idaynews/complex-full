import React, { useCallback, useEffect, useState } from 'react';
import { useTranslation } from 'react-i18next';
import { Link } from 'react-router-dom';
import {
  BedDouble,
  Clock,
  CreditCard,
  FileText,
  RefreshCw,
  Save,
  Star,
} from 'lucide-react';
import { RestaurantLayout } from '../RestaurantLayout';
import { useAuth } from '../../app/providers/AuthProvider';
import { useToast } from '../../components/Toast';
import { LoadErrorBanner } from '../../components/LoadErrorBanner';
import { apiFetch } from '../../services/api';
import {
  ALL_HOTEL_PAYMENT_METHODS,
  HOTEL_PAYMENT_METHOD_LABELS,
  type HotelPaymentMethod,
  type HotelSettings,
} from '../../shared/hotel';

export function HotelSettingsPage() {
  const { t, i18n } = useTranslation();
  const locale = i18n.language.startsWith('en') ? 'en-US' : 'fr-FR';
  const { can } = useAuth();
  const { notify } = useToast();
  const canWrite = can('settings:write');

  const [settings, setSettings] = useState<HotelSettings | null>(null);
  const [loading, setLoading] = useState(true);
  const [saving, setSaving] = useState(false);
  const [loadError, setLoadError] = useState<string | null>(null);

  const load = useCallback(async () => {
    try {
      setLoading(true);
      setLoadError(null);
      const res = await apiFetch<{ settings: HotelSettings }>(
        '/api/restaurant/hotel/settings',
      );
      setSettings(res.settings);
    } catch (err) {
      setLoadError(
        err instanceof Error
          ? err.message
          : t('hotelSettings.loadError'),
      );
    } finally {
      setLoading(false);
    }
  }, [t]);

  useEffect(() => {
    void load();
  }, [load]);

  const togglePaymentMethod = (method: HotelPaymentMethod) => {
    if (!settings || !canWrite) return;
    const exists = settings.acceptedPaymentMethods.includes(method);
    if (exists && settings.acceptedPaymentMethods.length === 1) {
      notify(t('hotelSettings.minPaymentMethod'), 'info');
      return;
    }
    setSettings({
      ...settings,
      acceptedPaymentMethods: exists
        ? settings.acceptedPaymentMethods.filter((m) => m !== method)
        : [...settings.acceptedPaymentMethods, method],
    });
  };

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!settings || !canWrite) return;
    try {
      setSaving(true);
      const res = await apiFetch<{ settings: HotelSettings }>(
        '/api/restaurant/hotel/settings',
        {
          method: 'PATCH',
          body: JSON.stringify({
            hotelName: settings.hotelName,
            hotelPhone: settings.hotelPhone,
            hotelEmail: settings.hotelEmail,
            hotelAddress: settings.hotelAddress,
            starRating: settings.starRating,
            defaultCheckInTime: settings.defaultCheckInTime,
            defaultCheckOutTime: settings.defaultCheckOutTime,
            lateCheckOutFeePercent: settings.lateCheckOutFeePercent,
            requireGuestIdOnCheckIn: settings.requireGuestIdOnCheckIn,
            allowPendingBalanceCheckOut: settings.allowPendingBalanceCheckOut,
            autoDirtyOnCheckOut: settings.autoDirtyOnCheckOut,
            cityTaxPerNightXof: settings.cityTaxPerNightXof,
            vatRatePercent: settings.vatRatePercent,
            invoicePrefix: settings.invoicePrefix,
            receiptFooter: settings.receiptFooter,
            cancellationPolicy: settings.cancellationPolicy,
            acceptedPaymentMethods: settings.acceptedPaymentMethods,
          }),
        },
      );
      setSettings(res.settings);
      notify(t('hotelSettings.saved'), 'success');
    } catch (err) {
      notify(
        err instanceof Error
          ? err.message
          : t('hotelSettings.saveError'),
        'error',
      );
    } finally {
      setSaving(false);
    }
  };

  return (
    <RestaurantLayout
      title={t('hotelSettings.title')}
      actions={
        <div className="flex items-center gap-2">
          <button
            type="button"
            onClick={() => void load()}
            className="inline-flex items-center gap-1.5 rounded-xl border border-[var(--rm-border)] bg-[var(--rm-surface)] px-3 py-2 text-xs font-bold text-[var(--rm-ink)] hover:bg-[var(--rm-surface-muted)]"
          >
            <RefreshCw className={`w-3.5 h-3.5 ${loading ? 'animate-spin' : ''}`} />
            <span>{t('hotelSettings.refresh')}</span>
          </button>
          {canWrite && settings && (
            <button
              type="submit"
              form="hotel-settings-form"
              disabled={saving}
              className="inline-flex items-center gap-1.5 rounded-xl bg-[#2E8A73] px-4 py-2 text-xs font-bold text-white hover:bg-[#23725E] disabled:opacity-60"
            >
              <Save className="w-3.5 h-3.5" />
              <span>{saving ? t('hotelSettings.saving') : t('hotelSettings.save')}</span>
            </button>
          )}
        </div>
      }
    >
      <div className="space-y-6">
        {loadError && <LoadErrorBanner message={loadError} onRetry={() => void load()} />}

        {!canWrite && (
          <div className="rounded-xl border border-amber-500/30 bg-amber-500/10 px-4 py-3 text-xs font-semibold text-amber-800 dark:text-amber-200">
            {t('hotelSettings.readOnly')}
          </div>
        )}

        {loading || !settings ? (
          <div className="rounded-2xl border border-[var(--rm-border)] bg-[var(--rm-surface)] p-10 text-center text-sm text-[var(--rm-ink-muted)]">
            {t('hotelSettings.loading')}
          </div>
        ) : (
          <form id="hotel-settings-form" onSubmit={handleSubmit} className="space-y-5">
            {/* Identité de l'hôtel */}
            <section className="rounded-2xl border border-[var(--rm-border)] bg-[var(--rm-surface)] p-5 space-y-4">
              <div className="flex items-center gap-2.5">
                <div className="rounded-xl bg-[#2E8A73]/15 p-2 text-[#2E8A73] dark:text-[#56C0A6]">
                  <BedDouble className="w-4 h-4" />
                </div>
                <div>
                  <h2 className="text-sm font-extrabold text-[var(--rm-ink)]">
                    {t('hotelSettings.identityTitle')}
                  </h2>
                  <p className="text-xs text-[var(--rm-ink-muted)]">
                    {t('hotelSettings.identitySubtitle')}
                  </p>
                </div>
              </div>

              <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
                <div>
                  <label className="block text-[11px] font-bold text-[var(--rm-ink-muted)] mb-1">
                    {t('hotelSettings.hotelName')}
                  </label>
                  <input
                    type="text"
                    disabled={!canWrite}
                    value={settings.hotelName}
                    onChange={(e) =>
                      setSettings({ ...settings, hotelName: e.target.value })
                    }
                    className="w-full rounded-xl border border-[var(--rm-border)] bg-[var(--rm-bg)] px-3 py-2 text-sm text-[var(--rm-ink)] disabled:opacity-70"
                  />
                </div>
                <div>
                  <label className="block text-[11px] font-bold text-[var(--rm-ink-muted)] mb-1">
                    {t('hotelSettings.starRating')}
                  </label>
                  <div className="flex items-center gap-1.5 py-1.5">
                    {[1, 2, 3, 4, 5].map((n) => (
                      <button
                        key={n}
                        type="button"
                        disabled={!canWrite}
                        onClick={() => setSettings({ ...settings, starRating: n })}
                        className={`inline-flex items-center gap-1 rounded-lg border px-2.5 py-1 text-xs font-bold transition-colors ${
                          settings.starRating === n
                            ? 'border-amber-500 bg-amber-500/15 text-amber-700 dark:text-amber-300'
                            : 'border-[var(--rm-border)] text-[var(--rm-ink-muted)] hover:text-[var(--rm-ink)]'
                        }`}
                      >
                        <Star className="w-3.5 h-3.5 fill-current" />
                        {n}
                      </button>
                    ))}
                  </div>
                </div>
                <div>
                  <label className="block text-[11px] font-bold text-[var(--rm-ink-muted)] mb-1">
                    {t('hotelSettings.phone')}
                  </label>
                  <input
                    type="tel"
                    disabled={!canWrite}
                    value={settings.hotelPhone}
                    onChange={(e) =>
                      setSettings({ ...settings, hotelPhone: e.target.value })
                    }
                    className="w-full rounded-xl border border-[var(--rm-border)] bg-[var(--rm-bg)] px-3 py-2 text-sm text-[var(--rm-ink)] disabled:opacity-70"
                    placeholder="+225 27 22 ..."
                  />
                </div>
                <div>
                  <label className="block text-[11px] font-bold text-[var(--rm-ink-muted)] mb-1">
                    {t('hotelSettings.email')}
                  </label>
                  <input
                    type="email"
                    disabled={!canWrite}
                    value={settings.hotelEmail}
                    onChange={(e) =>
                      setSettings({ ...settings, hotelEmail: e.target.value })
                    }
                    className="w-full rounded-xl border border-[var(--rm-border)] bg-[var(--rm-bg)] px-3 py-2 text-sm text-[var(--rm-ink)] disabled:opacity-70"
                    placeholder="reservations@hotel.ci"
                  />
                </div>
                <div className="md:col-span-2">
                  <label className="block text-[11px] font-bold text-[var(--rm-ink-muted)] mb-1">
                    {t('hotelSettings.address')}
                  </label>
                  <input
                    type="text"
                    disabled={!canWrite}
                    value={settings.hotelAddress}
                    onChange={(e) =>
                      setSettings({ ...settings, hotelAddress: e.target.value })
                    }
                    className="w-full rounded-xl border border-[var(--rm-border)] bg-[var(--rm-bg)] px-3 py-2 text-sm text-[var(--rm-ink)] disabled:opacity-70"
                    placeholder={t('hotelSettings.addressPlaceholder')}
                  />
                </div>
              </div>
            </section>

            {/* Horaires & politique de séjour */}
            <section className="rounded-2xl border border-[var(--rm-border)] bg-[var(--rm-surface)] p-5 space-y-4">
              <div className="flex items-center gap-2.5">
                <div className="rounded-xl bg-sky-500/15 p-2 text-sky-600 dark:text-sky-400">
                  <Clock className="w-4 h-4" />
                </div>
                <div>
                  <h2 className="text-sm font-extrabold text-[var(--rm-ink)]">
                    {t('hotelSettings.scheduleTitle')}
                  </h2>
                  <p className="text-xs text-[var(--rm-ink-muted)]">
                    {t('hotelSettings.scheduleSubtitle')}
                  </p>
                </div>
              </div>

              <div className="grid grid-cols-1 md:grid-cols-3 gap-4">
                <div>
                  <label className="block text-[11px] font-bold text-[var(--rm-ink-muted)] mb-1">
                    {t('hotelSettings.checkInTime')}
                  </label>
                  <input
                    type="time"
                    disabled={!canWrite}
                    value={settings.defaultCheckInTime}
                    onChange={(e) =>
                      setSettings({ ...settings, defaultCheckInTime: e.target.value })
                    }
                    className="w-full rounded-xl border border-[var(--rm-border)] bg-[var(--rm-bg)] px-3 py-2 text-sm text-[var(--rm-ink)] disabled:opacity-70"
                  />
                </div>
                <div>
                  <label className="block text-[11px] font-bold text-[var(--rm-ink-muted)] mb-1">
                    {t('hotelSettings.checkOutTime')}
                  </label>
                  <input
                    type="time"
                    disabled={!canWrite}
                    value={settings.defaultCheckOutTime}
                    onChange={(e) =>
                      setSettings({ ...settings, defaultCheckOutTime: e.target.value })
                    }
                    className="w-full rounded-xl border border-[var(--rm-border)] bg-[var(--rm-bg)] px-3 py-2 text-sm text-[var(--rm-ink)] disabled:opacity-70"
                  />
                </div>
                <div>
                  <label className="block text-[11px] font-bold text-[var(--rm-ink-muted)] mb-1">
                    {t('hotelSettings.lateCheckOutFee')}
                  </label>
                  <input
                    type="number"
                    min={0}
                    max={200}
                    disabled={!canWrite}
                    value={settings.lateCheckOutFeePercent}
                    onChange={(e) =>
                      setSettings({
                        ...settings,
                        lateCheckOutFeePercent: Math.max(0, Number(e.target.value || 0)),
                      })
                    }
                    className="w-full rounded-xl border border-[var(--rm-border)] bg-[var(--rm-bg)] px-3 py-2 text-sm text-[var(--rm-ink)] disabled:opacity-70"
                  />
                </div>
              </div>

              <div className="grid grid-cols-1 md:grid-cols-3 gap-3 pt-1">
                <label className="flex items-start gap-2.5 rounded-xl border border-[var(--rm-border)] p-3 cursor-pointer">
                  <input
                    type="checkbox"
                    disabled={!canWrite}
                    checked={settings.requireGuestIdOnCheckIn}
                    onChange={(e) =>
                      setSettings({
                        ...settings,
                        requireGuestIdOnCheckIn: e.target.checked,
                      })
                    }
                    className="mt-0.5 h-4 w-4 accent-[#2E8A73]"
                  />
                  <div>
                    <div className="text-xs font-bold text-[var(--rm-ink)]">
                      {t('hotelSettings.requireIdTitle')}
                    </div>
                    <div className="text-[11px] text-[var(--rm-ink-muted)]">
                      {t('hotelSettings.requireIdDesc')}
                    </div>
                  </div>
                </label>

                <label className="flex items-start gap-2.5 rounded-xl border border-[var(--rm-border)] p-3 cursor-pointer">
                  <input
                    type="checkbox"
                    disabled={!canWrite}
                    checked={settings.autoDirtyOnCheckOut}
                    onChange={(e) =>
                      setSettings({
                        ...settings,
                        autoDirtyOnCheckOut: e.target.checked,
                      })
                    }
                    className="mt-0.5 h-4 w-4 accent-[#2E8A73]"
                  />
                  <div>
                    <div className="text-xs font-bold text-[var(--rm-ink)]">
                      {t('hotelSettings.autoDirtyTitle')}
                    </div>
                    <div className="text-[11px] text-[var(--rm-ink-muted)]">
                      {t('hotelSettings.autoDirtyDesc')}
                    </div>
                  </div>
                </label>

                <label className="flex items-start gap-2.5 rounded-xl border border-[var(--rm-border)] p-3 cursor-pointer">
                  <input
                    type="checkbox"
                    disabled={!canWrite}
                    checked={settings.allowPendingBalanceCheckOut}
                    onChange={(e) =>
                      setSettings({
                        ...settings,
                        allowPendingBalanceCheckOut: e.target.checked,
                      })
                    }
                    className="mt-0.5 h-4 w-4 accent-[#2E8A73]"
                  />
                  <div>
                    <div className="text-xs font-bold text-[var(--rm-ink)]">
                      {t('hotelSettings.allowPendingTitle')}
                    </div>
                    <div className="text-[11px] text-[var(--rm-ink-muted)]">
                      {t('hotelSettings.allowPendingDesc')}
                    </div>
                  </div>
                </label>
              </div>
            </section>

            {/* Fiscalité & facturation */}
            <section className="rounded-2xl border border-[var(--rm-border)] bg-[var(--rm-surface)] p-5 space-y-4">
              <div className="flex items-center gap-2.5">
                <div className="rounded-xl bg-amber-500/15 p-2 text-amber-600 dark:text-amber-400">
                  <FileText className="w-4 h-4" />
                </div>
                <div>
                  <h2 className="text-sm font-extrabold text-[var(--rm-ink)]">
                    {t('hotelSettings.taxTitle')}
                  </h2>
                  <p className="text-xs text-[var(--rm-ink-muted)]">
                    {t('hotelSettings.taxSubtitle')}
                  </p>
                </div>
              </div>

              <div className="grid grid-cols-1 md:grid-cols-3 gap-4">
                <div>
                  <label className="block text-[11px] font-bold text-[var(--rm-ink-muted)] mb-1">
                    {t('hotelSettings.cityTax')}
                  </label>
                  <input
                    type="number"
                    min={0}
                    disabled={!canWrite}
                    value={settings.cityTaxPerNightXof}
                    onChange={(e) =>
                      setSettings({
                        ...settings,
                        cityTaxPerNightXof: Math.max(0, Number(e.target.value || 0)),
                      })
                    }
                    className="w-full rounded-xl border border-[var(--rm-border)] bg-[var(--rm-bg)] px-3 py-2 text-sm text-[var(--rm-ink)] disabled:opacity-70"
                  />
                </div>
                <div>
                  <label className="block text-[11px] font-bold text-[var(--rm-ink-muted)] mb-1">
                    {t('hotelSettings.vatRate')}
                  </label>
                  <input
                    type="number"
                    min={0}
                    max={50}
                    step="0.5"
                    disabled={!canWrite}
                    value={settings.vatRatePercent}
                    onChange={(e) =>
                      setSettings({
                        ...settings,
                        vatRatePercent: Math.max(0, Number(e.target.value || 0)),
                      })
                    }
                    className="w-full rounded-xl border border-[var(--rm-border)] bg-[var(--rm-bg)] px-3 py-2 text-sm text-[var(--rm-ink)] disabled:opacity-70"
                  />
                </div>
                <div>
                  <label className="block text-[11px] font-bold text-[var(--rm-ink-muted)] mb-1">
                    {t('hotelSettings.invoicePrefix')}
                  </label>
                  <input
                    type="text"
                    maxLength={16}
                    disabled={!canWrite}
                    value={settings.invoicePrefix}
                    onChange={(e) =>
                      setSettings({
                        ...settings,
                        invoicePrefix: e.target.value.toUpperCase(),
                      })
                    }
                    className="w-full rounded-xl border border-[var(--rm-border)] bg-[var(--rm-bg)] px-3 py-2 text-sm font-mono text-[var(--rm-ink)] disabled:opacity-70"
                    placeholder="HTL"
                  />
                </div>
              </div>

              <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
                <div>
                  <label className="block text-[11px] font-bold text-[var(--rm-ink-muted)] mb-1">
                    {t('hotelSettings.cancellationPolicy')}
                  </label>
                  <textarea
                    rows={3}
                    disabled={!canWrite}
                    value={settings.cancellationPolicy}
                    onChange={(e) =>
                      setSettings({ ...settings, cancellationPolicy: e.target.value })
                    }
                    className="w-full rounded-xl border border-[var(--rm-border)] bg-[var(--rm-bg)] px-3 py-2 text-sm text-[var(--rm-ink)] disabled:opacity-70"
                  />
                </div>
                <div>
                  <label className="block text-[11px] font-bold text-[var(--rm-ink-muted)] mb-1">
                    {t('hotelSettings.receiptFooter')}
                  </label>
                  <textarea
                    rows={3}
                    disabled={!canWrite}
                    value={settings.receiptFooter}
                    onChange={(e) =>
                      setSettings({ ...settings, receiptFooter: e.target.value })
                    }
                    className="w-full rounded-xl border border-[var(--rm-border)] bg-[var(--rm-bg)] px-3 py-2 text-sm text-[var(--rm-ink)] disabled:opacity-70"
                    placeholder={t('hotelSettings.receiptFooterPlaceholder')}
                  />
                </div>
              </div>
            </section>

            {/* Moyens de paiement hôtel */}
            <section className="rounded-2xl border border-[var(--rm-border)] bg-[var(--rm-surface)] p-5 space-y-4">
              <div className="flex items-center gap-2.5">
                <div className="rounded-xl bg-emerald-500/15 p-2 text-emerald-600 dark:text-emerald-400">
                  <CreditCard className="w-4 h-4" />
                </div>
                <div>
                  <h2 className="text-sm font-extrabold text-[var(--rm-ink)]">
                    {t('hotelSettings.paymentsTitle')}
                  </h2>
                  <p className="text-xs text-[var(--rm-ink-muted)]">
                    {t('hotelSettings.paymentsSubtitle')}
                  </p>
                </div>
              </div>

              <div className="flex flex-wrap gap-2">
                {ALL_HOTEL_PAYMENT_METHODS.map((method) => {
                  const active = settings.acceptedPaymentMethods.includes(method);
                  return (
                    <button
                      key={method}
                      type="button"
                      disabled={!canWrite}
                      onClick={() => togglePaymentMethod(method)}
                      className={`rounded-xl border px-3.5 py-2 text-xs font-bold transition-colors ${
                        active
                          ? 'border-[#2E8A73] bg-[#2E8A73]/15 text-[#1B5B4B] dark:text-[#5EEAD4]'
                          : 'border-[var(--rm-border)] text-[var(--rm-ink-muted)] hover:text-[var(--rm-ink)]'
                      }`}
                    >
                      {t(`hotelEnums.paymentMethod.${method}`, { defaultValue: HOTEL_PAYMENT_METHOD_LABELS[method] })}
                    </button>
                  );
                })}
              </div>
            </section>

            <div className="flex flex-wrap items-center justify-between gap-3 rounded-2xl border border-[var(--rm-border)] bg-[var(--rm-surface)] px-5 py-4">
              <div className="text-xs text-[var(--rm-ink-muted)]">
                {settings.updatedAt
                  ? t('hotelSettings.lastUpdated', { date: new Date(settings.updatedAt).toLocaleString(locale) })
                  : t('hotelSettings.defaultActive')}
              </div>
              <div className="flex items-center gap-2">
                <Link
                  to="/app/settings"
                  className="rounded-xl border border-[var(--rm-border)] px-3 py-1.5 text-xs font-bold text-[var(--rm-ink-muted)] hover:text-[var(--rm-ink)]"
                >
                  {t('hotelSettings.generalSettingsLink')}
                </Link>
                {canWrite && (
                  <button
                    type="submit"
                    disabled={saving}
                    className="inline-flex items-center gap-1.5 rounded-xl bg-[#2E8A73] px-4 py-2 text-xs font-bold text-white hover:bg-[#23725E] disabled:opacity-60"
                  >
                    <Save className="w-3.5 h-3.5" />
                    <span>{saving ? t('hotelSettings.saving') : t('hotelSettings.saveSettings')}</span>
                  </button>
                )}
              </div>
            </div>
          </form>
        )}
      </div>
    </RestaurantLayout>
  );
}
