import React, { useEffect, useState } from 'react';
import { useTranslation } from 'react-i18next';
import { Link, useNavigate, useSearchParams } from 'react-router-dom';
import {
  AlertTriangle,
  ArrowLeft,
  CheckCircle2,
  Eye,
  EyeOff,
  KeyRound,
  Lock,
  Mail,
  Phone,
  ShieldCheck,
  ShieldOff,
  User,
} from 'lucide-react';
import { BrandLogo } from '../components/BrandLogo';
import { apiFetch } from '../services/api';
import { useAuth } from '../app/providers/AuthProvider';
import { useToast } from '../components/Toast';

interface SuperAdminStatusResponse {
  eligible: boolean;
  locked: boolean;
  mode: 'LOCKED' | 'FIRST_BOOTSTRAP' | 'PENDING_INVITE' | 'DEV_INITIAL_CLAIM';
  bootstrapSecretRequired: boolean;
  lockedAt?: string | null;
  hasDemoAccount?: boolean;
  pendingSuperAdmin?: {
    fullName: string;
    email: string | null;
  } | null;
}

interface SuperAdminTokenValidation {
  valid: boolean;
  reason?: 'MISSING' | 'INVALID' | 'USED' | 'EXPIRED';
  expiresAt?: string;
  fullName?: string;
  email?: string | null;
}

export function ActivateFirstSuperAdminPage() {
  const { t } = useTranslation();
  const [params] = useSearchParams();
  const navigate = useNavigate();
  const { notify } = useToast();
  const { bootstrapFirstSuperAdmin, activateSuperAdminByToken } = useAuth();
  const initialToken = (params.get('token') || '').trim();

  const [loading, setLoading] = useState(true);
  const [status, setStatus] = useState<SuperAdminStatusResponse | null>(null);
  const [tokenValidation, setTokenValidation] =
    useState<SuperAdminTokenValidation | null>(null);

  const [fullName, setFullName] = useState('');
  const [email, setEmail] = useState('');
  const [phone, setPhone] = useState('');
  const [password, setPassword] = useState('');
  const [confirmPassword, setConfirmPassword] = useState('');
  const [bootstrapSecret, setBootstrapSecret] = useState('');
  const [disableDemoSuperAdmin, setDisableDemoSuperAdmin] = useState(true);
  const [showPwd, setShowPwd] = useState(false);
  const [showConfirmPwd, setShowConfirmPwd] = useState(false);
  const [submitting, setSubmitting] = useState(false);
  const [done, setDone] = useState(false);

  useEffect(() => {
    let active = true;
    setLoading(true);
    const promises: [
      Promise<SuperAdminStatusResponse>,
      Promise<SuperAdminTokenValidation | null>,
    ] = [
      apiFetch<SuperAdminStatusResponse>(
        '/api/auth/superadmin-activation/status',
      ),
      initialToken
        ? apiFetch<SuperAdminTokenValidation>(
            `/api/auth/superadmin-activation/validate?token=${encodeURIComponent(initialToken)}`,
          )
        : Promise.resolve(null),
    ];

    Promise.all(promises)
      .then(([statusRes, tokenRes]) => {
        if (!active) return;
        setStatus(statusRes);
        setTokenValidation(tokenRes);
        if (tokenRes?.valid) {
          setFullName(tokenRes.fullName || '');
          setEmail(tokenRes.email || '');
        } else if (statusRes.pendingSuperAdmin) {
          setFullName(statusRes.pendingSuperAdmin.fullName || '');
          setEmail(statusRes.pendingSuperAdmin.email || '');
        }
      })
      .catch(() => {
        if (!active) return;
        setStatus(null);
      })
      .finally(() => {
        if (active) setLoading(false);
      });

    return () => {
      active = false;
    };
  }, [initialToken]);

  const isTokenMode = Boolean(initialToken);
  const hasMinLen = password.length >= 10;
  const hasStrongMix =
    /[a-z]/.test(password) && /[A-Z]/.test(password) && /\d/.test(password);
  const passwordsMatch = Boolean(password && password === confirmPassword);

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!hasMinLen) {
      notify(t('authActivation.superAdmin.minLenErr'), 'error');
      return;
    }
    if (!passwordsMatch) {
      notify(t('authActivation.common.passwordMismatch'), 'error');
      return;
    }

    setSubmitting(true);
    try {
      if (isTokenMode) {
        await activateSuperAdminByToken({
          token: initialToken,
          newPassword: password,
          ...(fullName.trim().length >= 2 ? { fullName: fullName.trim() } : {}),
          ...(phone.trim() ? { phone: phone.trim() } : {}),
        });
      } else {
        await bootstrapFirstSuperAdmin({
          fullName: fullName.trim(),
          email: email.trim(),
          phone: phone.trim() || undefined,
          password,
          ...(status?.bootstrapSecretRequired && bootstrapSecret.trim()
            ? { bootstrapSecret: bootstrapSecret.trim() }
            : {}),
          ...(status?.hasDemoAccount ? { disableDemoSuperAdmin } : {}),
        });
      }
      setDone(true);
      notify(t('authActivation.superAdmin.successToast'), 'success');
      setTimeout(() => navigate('/superadmin'), 900);
    } catch (err) {
      notify(
        err instanceof Error
          ? err.message
          : t('authActivation.superAdmin.errorFallback'),
        'error',
      );
    } finally {
      setSubmitting(false);
    }
  };

  const tokenInvalid =
    isTokenMode && tokenValidation && !tokenValidation.valid
      ? tokenValidation.reason
      : null;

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
            to="/activer-proprietaire"
            className="text-xs font-medium text-[#5B6662] hover:text-[#1D2623]"
          >
            {t('authActivation.superAdmin.ownerLink')}
          </Link>
        </div>

        <div
          className="bg-white rounded-2xl border border-slate-200 p-8 shadow-sm space-y-6"
          data-testid="activate-superadmin-page"
        >
          <div>
            <BrandLogo theme="light" />
            <h1 className="mt-4 text-2xl font-extrabold text-[#1D2623]">
              {isTokenMode
                ? t('authActivation.superAdmin.titleToken')
                : t('authActivation.superAdmin.titleBootstrap')}
            </h1>
            <p className="mt-1 text-sm text-[#5B6662]">
              {t('authActivation.superAdmin.subtitle')}
            </p>
          </div>

          {done ? (
            <div
              className="p-4 rounded-xl bg-emerald-50 border border-emerald-200 text-xs text-emerald-900 flex items-center gap-3"
              data-testid="activate-superadmin-success"
            >
              <CheckCircle2 className="w-5 h-5 text-[#2E8A73] dark:text-[#56C0A6] shrink-0" />
              <div>
                <p className="font-bold">{t('authActivation.superAdmin.doneTitle')}</p>
                <p>{t('authActivation.superAdmin.doneDesc')}</p>
              </div>
            </div>
          ) : loading ? (
            <div className="p-4 rounded-xl bg-slate-50 border border-slate-200 text-xs text-[#5B6662]">
              {t('authActivation.superAdmin.checking')}
            </div>
          ) : tokenInvalid ? (
            <div className="space-y-4">
              <div className="p-4 rounded-xl bg-rose-50 border border-rose-200 text-xs text-rose-900 flex items-start gap-3">
                <AlertTriangle className="w-5 h-5 text-rose-600 shrink-0 mt-0.5" />
                <div className="space-y-1">
                  <p className="font-bold">
                    {tokenInvalid === 'EXPIRED'
                      ? t('authActivation.superAdmin.expiredTitle')
                      : tokenInvalid === 'USED'
                        ? t('authActivation.superAdmin.usedTitle')
                        : t('authActivation.superAdmin.invalidTitle')}
                  </p>
                  <p className="text-rose-700">
                    {t('authActivation.superAdmin.invalidHint')}
                  </p>
                </div>
              </div>
              <Link
                to="/connexion"
                className="block w-full text-center py-2.5 rounded-lg bg-[#1D2623] hover:bg-[#27332F] text-white text-xs font-bold"
              >
                {t('authActivation.common.goToLogin')}
              </Link>
            </div>
          ) : !isTokenMode && status?.locked ? (
            <div className="space-y-4" data-testid="activate-superadmin-locked">
              <div className="p-4 rounded-xl bg-slate-50 border border-slate-200 text-xs text-[#1D2623] flex items-start gap-3">
                <ShieldOff className="w-5 h-5 text-[#2E8A73] dark:text-[#56C0A6] shrink-0 mt-0.5" />
                <div className="space-y-1">
                  <p className="font-bold">
                    {t('authActivation.superAdmin.lockedTitle')}
                  </p>
                  <p className="text-[#5B6662]">
                    {t('authActivation.superAdmin.lockedDesc')}
                  </p>
                </div>
              </div>
              <Link
                to="/connexion"
                className="block w-full text-center py-2.5 rounded-lg bg-[#1F6F5C] hover:bg-[#185849] text-white text-xs font-bold"
              >
                {t('authActivation.superAdmin.loginPortalBtn')}
              </Link>
            </div>
          ) : (
            <form onSubmit={handleSubmit} className="space-y-4">
              <div className="p-3.5 rounded-xl bg-[#F5F5F1] border border-slate-200 text-xs text-[#1D2623] flex items-start gap-2.5">
                <ShieldCheck className="w-4 h-4 text-[#1F6F5C] dark:text-[#56C0A6] shrink-0 mt-0.5" />
                <div className="space-y-0.5">
                  <p className="font-bold">
                    {isTokenMode
                      ? t('authActivation.superAdmin.bannerTokenTitle')
                      : status?.mode === 'DEV_INITIAL_CLAIM'
                        ? t('authActivation.superAdmin.bannerDevTitle')
                        : t('authActivation.superAdmin.bannerBootstrapTitle')}
                  </p>
                  <p className="text-[#5B6662]">
                    {isTokenMode
                      ? t('authActivation.superAdmin.bannerTokenDesc', {
                          email: tokenValidation?.email || email,
                        })
                      : t('authActivation.superAdmin.bannerBootstrapDesc')}
                  </p>
                </div>
              </div>

              <div>
                <label className="block text-xs font-semibold text-[#1D2623] mb-1">
                  {t('authActivation.superAdmin.fullNameLabel')}
                </label>
                <div className="relative">
                  <User className="w-4 h-4 text-slate-400 absolute left-3 top-1/2 -translate-y-1/2" />
                  <input
                    required
                    type="text"
                    value={fullName}
                    onChange={(e) => setFullName(e.target.value)}
                    placeholder={t('authActivation.superAdmin.fullNamePlaceholder')}
                    data-testid="superadmin-fullname-input"
                    className="w-full pl-9 pr-3.5 py-2.5 rounded-lg border border-slate-300 text-sm focus:outline-none focus:ring-2 focus:ring-[#1F6F5C]"
                  />
                </div>
              </div>

              {!isTokenMode && (
                <div>
                  <label className="block text-xs font-semibold text-[#1D2623] mb-1">
                    {t('authActivation.superAdmin.emailLabel')}
                  </label>
                  <div className="relative">
                    <Mail className="w-4 h-4 text-slate-400 absolute left-3 top-1/2 -translate-y-1/2" />
                    <input
                      required
                      type="email"
                      autoComplete="email"
                      value={email}
                      onChange={(e) => setEmail(e.target.value)}
                      placeholder={t('authActivation.superAdmin.emailPlaceholder')}
                      data-testid="superadmin-email-input"
                      className="w-full pl-9 pr-3.5 py-2.5 rounded-lg border border-slate-300 text-sm focus:outline-none focus:ring-2 focus:ring-[#1F6F5C]"
                    />
                  </div>
                </div>
              )}

              <div>
                <label className="block text-xs font-semibold text-[#1D2623] mb-1">
                  {t('authActivation.superAdmin.phoneLabel')}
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

              <div>
                <label className="block text-xs font-semibold text-[#1D2623] mb-1">
                  {t('authActivation.superAdmin.passwordLabel')}
                </label>
                <div className="relative">
                  <Lock className="w-4 h-4 text-slate-400 absolute left-3 top-1/2 -translate-y-1/2" />
                  <input
                    required
                    minLength={10}
                    type={showPwd ? 'text' : 'password'}
                    autoComplete="new-password"
                    value={password}
                    onChange={(e) => setPassword(e.target.value)}
                    placeholder={t('authActivation.superAdmin.passwordPlaceholder')}
                    data-testid="superadmin-password-input"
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
                  {t('authActivation.superAdmin.confirmLabel')}
                </label>
                <div className="relative">
                  <Lock className="w-4 h-4 text-slate-400 absolute left-3 top-1/2 -translate-y-1/2" />
                  <input
                    required
                    minLength={10}
                    type={showConfirmPwd ? 'text' : 'password'}
                    autoComplete="new-password"
                    value={confirmPassword}
                    onChange={(e) => setConfirmPassword(e.target.value)}
                    placeholder="••••••••••"
                    data-testid="superadmin-confirm-input"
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

              {!isTokenMode && status?.bootstrapSecretRequired && (
                <div>
                  <label className="block text-xs font-semibold text-[#1D2623] mb-1">
                    {t('authActivation.superAdmin.bootstrapSecretLabel')}
                  </label>
                  <div className="relative">
                    <KeyRound className="w-4 h-4 text-slate-400 absolute left-3 top-1/2 -translate-y-1/2" />
                    <input
                      required
                      type="password"
                      value={bootstrapSecret}
                      onChange={(e) => setBootstrapSecret(e.target.value)}
                      placeholder={t('authActivation.superAdmin.bootstrapSecretPlaceholder')}
                      data-testid="superadmin-bootstrap-secret-input"
                      className="w-full pl-9 pr-3.5 py-2.5 rounded-lg border border-slate-300 text-sm font-mono focus:outline-none focus:ring-2 focus:ring-[#1F6F5C]"
                    />
                  </div>
                </div>
              )}

              {!isTokenMode && status?.hasDemoAccount && (
                <label className="flex items-start gap-2.5 p-3 rounded-xl bg-amber-50 border border-amber-200 text-xs text-amber-950 cursor-pointer">
                  <input
                    type="checkbox"
                    checked={disableDemoSuperAdmin}
                    onChange={(e) => setDisableDemoSuperAdmin(e.target.checked)}
                    className="mt-0.5 rounded border-amber-400 text-[#1F6F5C] dark:text-[#56C0A6] focus:ring-[#1F6F5C]"
                  />
                  <span>
                    {t('authActivation.superAdmin.disableDemoPrefix')}
                    <span className="font-mono">superadmin@restomax.ci</span>
                    {t('authActivation.superAdmin.disableDemoSuffix')}
                  </span>
                </label>
              )}

              <div className="p-3 rounded-xl bg-slate-50 border border-slate-200 text-[11px] space-y-1">
                <p
                  className={
                    hasMinLen
                      ? 'text-emerald-700 font-semibold'
                      : 'text-slate-500'
                  }
                >
                  {hasMinLen ? '✓' : '•'} {t('authActivation.superAdmin.ruleMinLen')}
                </p>
                <p
                  className={
                    hasStrongMix
                      ? 'text-emerald-700 font-semibold'
                      : 'text-slate-500'
                  }
                >
                  {hasStrongMix ? '✓' : '•'} {t('authActivation.superAdmin.ruleMix')}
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
                data-testid="activate-superadmin-submit-btn"
                className="w-full py-2.5 rounded-lg bg-[#1D2623] hover:bg-[#27332F] text-white font-semibold text-sm transition-colors cursor-pointer disabled:opacity-60"
              >
                {submitting
                  ? t('authActivation.superAdmin.submitting')
                  : isTokenMode
                    ? t('authActivation.superAdmin.submitTokenBtn')
                    : t('authActivation.superAdmin.submitBootstrapBtn')}
              </button>
            </form>
          )}
        </div>
      </div>
    </div>
  );
}
