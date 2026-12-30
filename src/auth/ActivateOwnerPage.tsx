import React, { useEffect, useState } from 'react';
import { useTranslation } from 'react-i18next';
import { Link, useNavigate, useSearchParams } from 'react-router-dom';
import {
  AlertTriangle,
  ArrowLeft,
  Building2,
  CheckCircle2,
  Clock,
  Eye,
  EyeOff,
  KeyRound,
  Lock,
  MapPin,
  Phone,
  Search,
  User,
} from 'lucide-react';
import { BrandLogo } from '../components/BrandLogo';
import { apiFetch } from '../services/api';
import { useAuth } from '../app/providers/AuthProvider';
import { useToast } from '../components/Toast';

interface OwnerValidationResult {
  valid: boolean;
  reason?: 'MISSING' | 'INVALID' | 'USED' | 'EXPIRED';
  expiresAt?: string;
  tokenType?: 'OWNER_INVITE' | 'EMAIL_VERIFY';
  ownerName?: string;
  email?: string | null;
  phone?: string;
  restaurantName?: string;
  restaurantSlug?: string;
  city?: string;
  planName?: string | null;
  restaurantStatus?: string;
  activationPending?: boolean;
}

export function ActivateOwnerPage() {
  const { t } = useTranslation();
  const [params] = useSearchParams();
  const navigate = useNavigate();
  const { notify } = useToast();
  const { activateOwnerAccount } = useAuth();
  const initialToken = (params.get('token') || '').trim();

  const [token, setToken] = useState(initialToken);
  const [ownerName, setOwnerName] = useState('');
  const [restaurantName, setRestaurantName] = useState('');
  const [city, setCity] = useState('');
  const [phone, setPhone] = useState('');
  const [newPassword, setNewPassword] = useState('');
  const [confirmPassword, setConfirmPassword] = useState('');
  const [pin, setPin] = useState('');
  const [showPwd, setShowPwd] = useState(false);
  const [showConfirmPwd, setShowConfirmPwd] = useState(false);
  const [submitting, setSubmitting] = useState(false);
  const [done, setDone] = useState(false);

  const [checkState, setCheckState] = useState<{
    checking: boolean;
    data: OwnerValidationResult | null;
  }>({
    checking: Boolean(initialToken),
    data: null,
  });

  const validateTokenValue = async (raw: string) => {
    const clean = raw.trim();
    if (!clean) {
      setCheckState({ checking: false, data: null });
      return;
    }
    setCheckState({ checking: true, data: null });
    try {
      const res = await apiFetch<OwnerValidationResult>(
        `/api/auth/owner-activation/validate?token=${encodeURIComponent(clean)}`,
      );
      setCheckState({ checking: false, data: res });
      if (res.valid) {
        setOwnerName(res.ownerName || '');
        setRestaurantName(res.restaurantName || '');
        setCity(res.city || '');
        setPhone(res.phone || '');
      }
    } catch {
      setCheckState({ checking: false, data: null });
    }
  };

  useEffect(() => {
    if (!initialToken) {
      setCheckState({ checking: false, data: null });
      return;
    }
    let active = true;
    setCheckState({ checking: true, data: null });
    apiFetch<OwnerValidationResult>(
      `/api/auth/owner-activation/validate?token=${encodeURIComponent(initialToken)}`,
    )
      .then((res) => {
        if (!active) return;
        setCheckState({ checking: false, data: res });
        if (res.valid) {
          setOwnerName(res.ownerName || '');
          setRestaurantName(res.restaurantName || '');
          setCity(res.city || '');
          setPhone(res.phone || '');
        }
      })
      .catch(() => {
        if (!active) return;
        setCheckState({ checking: false, data: null });
      });

    return () => {
      active = false;
    };
  }, [initialToken]);

  const hasMinLen = newPassword.length >= 8;
  const hasLetterAndDigit =
    /[a-zA-Z]/.test(newPassword) && /\d/.test(newPassword);
  const passwordsMatch = Boolean(
    newPassword && newPassword === confirmPassword,
  );
  const pinValid = pin.length === 0 || /^\d{4,6}$/.test(pin);

  const remainingHours =
    checkState.data?.valid && checkState.data.expiresAt
      ? Math.max(
          1,
          Math.ceil(
            (new Date(checkState.data.expiresAt).getTime() - Date.now()) /
              3600000,
          ),
        )
      : null;

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!token.trim()) {
      notify(t('authActivation.owner.tokenRequired'), 'error');
      return;
    }
    if (!hasMinLen) {
      notify(t('authActivation.owner.minLenErr'), 'error');
      return;
    }
    if (!passwordsMatch) {
      notify(t('authActivation.common.passwordMismatch'), 'error');
      return;
    }
    if (!pinValid) {
      notify(t('authActivation.owner.pinErr'), 'error');
      return;
    }

    setSubmitting(true);
    try {
      await activateOwnerAccount({
        token: token.trim(),
        newPassword,
        pin: pin.trim() || undefined,
        ...(ownerName.trim().length >= 2 ? { ownerName: ownerName.trim() } : {}),
        ...(restaurantName.trim().length >= 2
          ? { restaurantName: restaurantName.trim() }
          : {}),
        ...(city.trim().length >= 2 ? { city: city.trim() } : {}),
        ...(phone.trim() ? { phone: phone.trim() } : {}),
      });
      setDone(true);
      notify(t('authActivation.owner.successToast'), 'success');
      setTimeout(() => navigate('/app'), 900);
    } catch (err) {
      notify(
        err instanceof Error
          ? err.message
          : t('authActivation.owner.invalidFallback'),
        'error',
      );
    } finally {
      setSubmitting(false);
    }
  };

  const invalidReason =
    checkState.data && !checkState.data.valid ? checkState.data.reason : null;

  return (
    <div className="min-h-screen bg-[#F5F5F1] flex flex-col justify-center py-10 px-4 sm:px-6 lg:px-8">
      <div className="max-w-lg w-full mx-auto">
        <div className="flex items-center justify-between gap-4 mb-6">
          <Link
            to="/connexion"
            className="inline-flex items-center gap-2 text-xs font-medium text-[#5B6662] hover:text-[#1D2623]"
          >
            <ArrowLeft className="w-4 h-4" />
            <span>{t('authActivation.common.backToLogin')}</span>
          </Link>
          <Link
            to="/activer-premier-super-admin"
            className="text-xs font-medium text-[#5B6662] hover:text-[#1D2623]"
          >
            {t('authActivation.owner.platformLink')}
          </Link>
        </div>

        <div
          className="bg-white rounded-2xl border border-slate-200 p-8 shadow-sm space-y-6"
          data-testid="activate-owner-page"
        >
          <div>
            <BrandLogo theme="light" />
            <h1 className="mt-4 text-2xl font-extrabold text-[#1D2623]">
              {t('authActivation.owner.title')}
            </h1>
            <p className="mt-1 text-sm text-[#5B6662]">
              {t('authActivation.owner.subtitle')}
            </p>
          </div>

          {done ? (
            <div
              className="p-4 rounded-xl bg-emerald-50 border border-emerald-200 text-xs text-emerald-900 flex items-center gap-3"
              data-testid="activate-owner-success"
            >
              <CheckCircle2 className="w-5 h-5 text-[#2E8A73] dark:text-[#56C0A6] shrink-0" />
              <div>
                <p className="font-bold">{t('authActivation.owner.doneTitle')}</p>
                <p>{t('authActivation.owner.doneDesc')}</p>
              </div>
            </div>
          ) : checkState.checking ? (
            <div className="p-4 rounded-xl bg-slate-50 border border-slate-200 text-xs text-[#5B6662]">
              {t('authActivation.owner.checking')}
            </div>
          ) : invalidReason ? (
            <div className="space-y-4">
              <div
                className="p-4 rounded-xl bg-rose-50 border border-rose-200 text-xs text-rose-900 flex items-start gap-3"
                data-testid="activate-owner-invalid"
              >
                <AlertTriangle className="w-5 h-5 text-rose-600 shrink-0 mt-0.5" />
                <div className="space-y-1">
                  <p className="font-bold">
                    {invalidReason === 'EXPIRED'
                      ? t('authActivation.owner.expiredTitle')
                      : invalidReason === 'USED'
                        ? t('authActivation.owner.usedTitle')
                        : t('authActivation.owner.invalidTitle')}
                  </p>
                  <p className="text-rose-700">
                    {t('authActivation.owner.invalidHint')}
                  </p>
                </div>
              </div>
              <div className="grid grid-cols-1 sm:grid-cols-2 gap-2.5">
                <button
                  type="button"
                  onClick={() => {
                    setToken('');
                    setCheckState({ checking: false, data: null });
                  }}
                  className="py-2.5 px-3 rounded-lg border border-slate-300 text-xs font-semibold text-[#1D2623] hover:bg-slate-50 cursor-pointer"
                >
                  {t('authActivation.owner.tryAnotherCode')}
                </button>
                <Link
                  to="/connexion"
                  className="text-center py-2.5 px-3 rounded-lg bg-[#1D2623] hover:bg-[#27332F] text-white text-xs font-bold"
                >
                  {t('authActivation.common.goToLoginShort')}
                </Link>
              </div>
            </div>
          ) : (
            <form onSubmit={handleSubmit} className="space-y-4">
              {checkState.data?.valid && (
                <div
                  className="p-4 rounded-xl bg-[#F5F5F1] border border-slate-200 text-xs text-[#1D2623] space-y-1.5"
                  data-testid="activate-owner-context"
                >
                  <div className="flex items-center justify-between gap-2">
                    <span className="font-bold text-sm text-[#1D2623] flex items-center gap-2">
                      <Building2 className="w-4 h-4 text-[#1F6F5C] dark:text-[#56C0A6] shrink-0" />
                      <span>{checkState.data.restaurantName}</span>
                    </span>
                    <span className="text-[11px] font-semibold text-[#2E8A73] dark:text-[#56C0A6]">
                      {checkState.data.planName || 'Resto’MAX'}
                    </span>
                  </div>
                  <p className="text-[#5B6662]">
                    {checkState.data.email} · {checkState.data.city || 'Abidjan'}
                  </p>
                  {remainingHours && (
                    <p className="text-[11px] text-[#5B6662] flex items-center gap-1.5 pt-0.5">
                      <Clock className="w-3.5 h-3.5 text-[#2E8A73] dark:text-[#56C0A6] shrink-0" />
                      <span>
                        {t('authActivation.owner.singleUseHours', { hours: remainingHours })}
                      </span>
                    </p>
                  )}
                </div>
              )}

              {!initialToken && (
                <div>
                  <label className="block text-xs font-semibold text-[#1D2623] mb-1">
                    {t('authActivation.owner.tokenLabel')}
                  </label>
                  <div className="flex gap-2">
                    <input
                      required
                      type="text"
                      value={token}
                      onChange={(e) => setToken(e.target.value)}
                      placeholder={t('authActivation.owner.tokenPlaceholder')}
                      data-testid="activate-owner-token-input"
                      className="flex-1 px-3.5 py-2.5 rounded-lg border border-slate-300 text-sm font-mono focus:outline-none focus:ring-2 focus:ring-[#1F6F5C]"
                    />
                    <button
                      type="button"
                      onClick={() => void validateTokenValue(token)}
                      disabled={!token.trim()}
                      className="px-3.5 py-2.5 rounded-lg border border-slate-300 bg-slate-50 hover:bg-slate-100 text-xs font-semibold text-[#1D2623] inline-flex items-center gap-1.5 cursor-pointer disabled:opacity-50 whitespace-nowrap"
                    >
                      <Search className="w-3.5 h-3.5" />
                      <span>{t('authActivation.owner.verifyBtn')}</span>
                    </button>
                  </div>
                </div>
              )}

              <div className="grid grid-cols-1 sm:grid-cols-2 gap-3.5">
                <div>
                  <label className="block text-xs font-semibold text-[#1D2623] mb-1">
                    {t('authActivation.owner.ownerNameLabel')}
                  </label>
                  <div className="relative">
                    <User className="w-4 h-4 text-slate-400 absolute left-3 top-1/2 -translate-y-1/2" />
                    <input
                      type="text"
                      value={ownerName}
                      onChange={(e) => setOwnerName(e.target.value)}
                      placeholder={t('authActivation.owner.ownerNamePlaceholder')}
                      data-testid="activate-owner-name-input"
                      className="w-full pl-9 pr-3.5 py-2.5 rounded-lg border border-slate-300 text-sm focus:outline-none focus:ring-2 focus:ring-[#1F6F5C]"
                    />
                  </div>
                </div>

                <div>
                  <label className="block text-xs font-semibold text-[#1D2623] mb-1">
                    {t('authActivation.owner.restaurantNameLabel')}
                  </label>
                  <div className="relative">
                    <Building2 className="w-4 h-4 text-slate-400 absolute left-3 top-1/2 -translate-y-1/2" />
                    <input
                      type="text"
                      value={restaurantName}
                      onChange={(e) => setRestaurantName(e.target.value)}
                      placeholder={t('authActivation.owner.restaurantNamePlaceholder')}
                      data-testid="activate-owner-restaurant-input"
                      className="w-full pl-9 pr-3.5 py-2.5 rounded-lg border border-slate-300 text-sm focus:outline-none focus:ring-2 focus:ring-[#1F6F5C]"
                    />
                  </div>
                </div>

                <div>
                  <label className="block text-xs font-semibold text-[#1D2623] mb-1">
                    {t('authActivation.owner.cityLabel')}
                  </label>
                  <div className="relative">
                    <MapPin className="w-4 h-4 text-slate-400 absolute left-3 top-1/2 -translate-y-1/2" />
                    <input
                      type="text"
                      value={city}
                      onChange={(e) => setCity(e.target.value)}
                      placeholder={t('authActivation.owner.cityPlaceholder')}
                      className="w-full pl-9 pr-3.5 py-2.5 rounded-lg border border-slate-300 text-sm focus:outline-none focus:ring-2 focus:ring-[#1F6F5C]"
                    />
                  </div>
                </div>

                <div>
                  <label className="block text-xs font-semibold text-[#1D2623] mb-1">
                    {t('authActivation.owner.phoneLabel')}
                  </label>
                  <div className="relative">
                    <Phone className="w-4 h-4 text-slate-400 absolute left-3 top-1/2 -translate-y-1/2" />
                    <input
                      type="tel"
                      value={phone}
                      onChange={(e) => setPhone(e.target.value)}
                      placeholder="+225 07 00 00 00 00"
                      className="w-full pl-9 pr-3.5 py-2.5 rounded-lg border border-slate-300 text-sm focus:outline-none focus:ring-2 focus:ring-[#1F6F5C]"
                    />
                  </div>
                </div>
              </div>

              <div>
                <label className="block text-xs font-semibold text-[#1D2623] mb-1">
                  {t('authActivation.owner.passwordLabel')}
                </label>
                <div className="relative">
                  <Lock className="w-4 h-4 text-slate-400 absolute left-3 top-1/2 -translate-y-1/2" />
                  <input
                    required
                    minLength={8}
                    type={showPwd ? 'text' : 'password'}
                    autoComplete="new-password"
                    value={newPassword}
                    onChange={(e) => setNewPassword(e.target.value)}
                    placeholder={t('authActivation.owner.passwordPlaceholder')}
                    data-testid="activate-owner-password-input"
                    className="w-full pl-9 pr-10 py-2.5 rounded-lg border border-slate-300 text-sm focus:outline-none focus:ring-2 focus:ring-[#1F6F5C]"
                  />
                  <button
                    type="button"
                    onClick={() => setShowPwd((v) => !v)}
                    aria-label={t('authActivation.common.showPassword')}
                    className="absolute right-3 top-1/2 -translate-y-1/2 text-slate-400 hover:text-[#1D2623] cursor-pointer"
                  >
                    {showPwd ? (
                      <EyeOff className="w-4 h-4" />
                    ) : (
                      <Eye className="w-4 h-4" />
                    )}
                  </button>
                </div>
              </div>

              <div>
                <label className="block text-xs font-semibold text-[#1D2623] mb-1">
                  {t('authActivation.common.confirmLabel')}
                </label>
                <div className="relative">
                  <Lock className="w-4 h-4 text-slate-400 absolute left-3 top-1/2 -translate-y-1/2" />
                  <input
                    required
                    minLength={8}
                    type={showConfirmPwd ? 'text' : 'password'}
                    autoComplete="new-password"
                    value={confirmPassword}
                    onChange={(e) => setConfirmPassword(e.target.value)}
                    placeholder="••••••••"
                    data-testid="activate-owner-confirm-input"
                    className="w-full pl-9 pr-10 py-2.5 rounded-lg border border-slate-300 text-sm focus:outline-none focus:ring-2 focus:ring-[#1F6F5C]"
                  />
                  <button
                    type="button"
                    onClick={() => setShowConfirmPwd((v) => !v)}
                    aria-label={t('authActivation.common.showConfirm')}
                    className="absolute right-3 top-1/2 -translate-y-1/2 text-slate-400 hover:text-[#1D2623] cursor-pointer"
                  >
                    {showConfirmPwd ? (
                      <EyeOff className="w-4 h-4" />
                    ) : (
                      <Eye className="w-4 h-4" />
                    )}
                  </button>
                </div>
              </div>

              <div>
                <label className="block text-xs font-semibold text-[#1D2623] mb-1">
                  {t('authActivation.owner.pinLabel')}
                </label>
                <div className="relative">
                  <KeyRound className="w-4 h-4 text-slate-400 absolute left-3 top-1/2 -translate-y-1/2" />
                  <input
                    type="text"
                    inputMode="numeric"
                    maxLength={6}
                    value={pin}
                    onChange={(e) => setPin(e.target.value.replace(/[^\d]/g, ''))}
                    placeholder={t('authActivation.owner.pinPlaceholder')}
                    data-testid="activate-owner-pin-input"
                    className="w-full pl-9 pr-3.5 py-2.5 rounded-lg border border-slate-300 text-sm font-mono tracking-widest focus:outline-none focus:ring-2 focus:ring-[#1F6F5C]"
                  />
                </div>
              </div>

              <div className="p-3 rounded-xl bg-slate-50 border border-slate-200 text-[11px] space-y-1">
                <p
                  className={
                    hasMinLen
                      ? 'text-emerald-700 font-semibold'
                      : 'text-slate-500'
                  }
                >
                  {hasMinLen ? '✓' : '•'} {t('authActivation.owner.ruleMinLen')}
                </p>
                <p
                  className={
                    hasLetterAndDigit
                      ? 'text-emerald-700 font-semibold'
                      : 'text-slate-500'
                  }
                >
                  {hasLetterAndDigit ? '✓' : '•'} {t('authActivation.owner.ruleMix')}
                </p>
                <p
                  className={
                    passwordsMatch
                      ? 'text-emerald-700 font-semibold'
                      : 'text-slate-500'
                  }
                >
                  {passwordsMatch ? '✓' : '•'} {t('authActivation.common.confirmMatch')}
                </p>
              </div>

              <button
                type="submit"
                disabled={submitting}
                data-testid="activate-owner-submit-btn"
                className="w-full py-2.5 rounded-lg bg-[#1F6F5C] hover:bg-[#185849] text-white font-semibold text-sm transition-colors cursor-pointer disabled:opacity-60"
              >
                {submitting
                  ? t('authActivation.owner.submitting')
                  : t('authActivation.owner.submitBtn')}
              </button>
            </form>
          )}
        </div>
      </div>
    </div>
  );
}
