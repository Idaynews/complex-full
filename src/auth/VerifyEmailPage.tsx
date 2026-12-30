import React, { useEffect, useRef, useState } from 'react';
import { Link, useNavigate, useSearchParams } from 'react-router-dom';
import {
  ArrowRight,
  CheckCircle2,
  KeyRound,
  Loader2,
  LogOut,
  MailCheck,
  RefreshCw,
  ShieldCheck,
  XCircle,
} from 'lucide-react';
import { BrandLogo } from '../components/BrandLogo';
import { LanguageSwitcher } from '../components/LanguageSwitcher';
import { useAuth } from '../app/providers/AuthProvider';
import { useToast } from '../components/Toast';
import { useTranslation } from 'react-i18next';

export function VerifyEmailPage() {
  const { t } = useTranslation();
  const [params] = useSearchParams();
  const navigate = useNavigate();
  const urlToken = (params.get('token') || '').trim();
  const {
    user,
    loading: authLoading,
    pendingVerifyToken,
    verifyEmail,
    sendVerificationEmail,
    logout,
  } = useAuth();
  const { notify } = useToast();

  const [status, setStatus] = useState<
    'verifying' | 'pending' | 'success' | 'error'
  >(urlToken ? 'verifying' : 'pending');
  const [message, setMessage] = useState<string>('');
  const [manualCode, setManualCode] = useState<string>(urlToken);
  const [submittingCode, setSubmittingCode] = useState(false);
  const [resending, setResending] = useState(false);
  const [cooldownSec, setCooldownSec] = useState(0);

  // Guard against React StrictMode double invocation consuming a single-use token twice
  const attemptedTokenRef = useRef<string | null>(null);

  useEffect(() => {
    if (cooldownSec <= 0) return;
    const timer = window.setInterval(() => {
      setCooldownSec((prev) => (prev > 0 ? prev - 1 : 0));
    }, 1000);
    return () => window.clearInterval(timer);
  }, [cooldownSec]);

  useEffect(() => {
    if (urlToken) {
      if (attemptedTokenRef.current === urlToken) return;
      attemptedTokenRef.current = urlToken;
      setStatus('verifying');
      setMessage('');
      verifyEmail(urlToken)
        .then((res) => {
          setStatus('success');
          setMessage(
            res.email
              ? t('verifyEmail.verifiedWithEmail', { email: res.email })
              : t('verifyEmail.verifiedGeneric'),
          );
        })
        .catch((err) => {
          setStatus('error');
          setMessage(
            err instanceof Error ? err.message : t('verifyEmail.invalidCode'),
          );
        });
      return;
    }

    if (!authLoading && user?.emailVerified) {
      setStatus('success');
      setMessage(t('verifyEmail.alreadyVerifiedWithEmail', { email: user.email || '' }));
      return;
    }

    if (!authLoading) {
      setStatus('pending');
    }
  }, [urlToken, authLoading, user?.emailVerified, user?.email, verifyEmail, t]);

  const handleManualVerify = async (e: React.FormEvent) => {
    e.preventDefault();
    const code = manualCode.trim();
    if (!code) {
      notify(t('verifyEmail.enterCodeErr'), 'error');
      return;
    }
    setSubmittingCode(true);
    try {
      const res = await verifyEmail(code);
      setStatus('success');
      setMessage(
        res.email
          ? t('verifyEmail.verifiedWithEmail', { email: res.email })
          : t('verifyEmail.verifiedGeneric'),
      );
      notify(t('verifyEmail.verifiedToast'), 'success');
    } catch (err) {
      const msg = err instanceof Error ? err.message : t('verifyEmail.invalidCode');
      setStatus('error');
      setMessage(msg);
      notify(msg, 'error');
    } finally {
      setSubmittingCode(false);
    }
  };

  const handleQuickActivatePreview = async () => {
    if (!pendingVerifyToken) return;
    setManualCode(pendingVerifyToken);
    setSubmittingCode(true);
    try {
      const res = await verifyEmail(pendingVerifyToken);
      setStatus('success');
      setMessage(
        res.email
          ? t('verifyEmail.verifiedWithEmail', { email: res.email })
          : t('verifyEmail.verifiedGeneric'),
      );
      notify(t('verifyEmail.activatedToast'), 'success');
    } catch (err) {
      const msg = err instanceof Error ? err.message : t('verifyEmail.invalidCode');
      setStatus('error');
      setMessage(msg);
      notify(msg, 'error');
    } finally {
      setSubmittingCode(false);
    }
  };

  const handleResend = async () => {
    if (!user || resending || cooldownSec > 0) return;
    setResending(true);
    try {
      const res = await sendVerificationEmail();
      if (res.alreadyVerified) {
        setStatus('success');
        setMessage(t('verifyEmail.alreadyVerifiedShort'));
        notify(t('verifyEmail.alreadyVerifiedShort'), 'info');
      } else {
        setCooldownSec(30);
        setStatus('pending');
        setMessage('');
        notify(t('verifyEmail.resendSuccessToast'), 'success');
      }
    } catch (err) {
      notify(
        err instanceof Error ? err.message : t('verifyEmail.resendErrToast'),
        'error',
      );
    } finally {
      setResending(false);
    }
  };

  const handleSwitchAccount = async () => {
    await logout();
    navigate('/connexion');
  };

  const targetAfterActivation = user
    ? user.role === 'SUPER_ADMIN'
      ? '/superadmin'
      : '/app'
    : '/connexion';

  return (
    <div className="min-h-screen bg-[#F5F5F1] flex flex-col justify-center py-12 px-4 sm:px-6 lg:px-8">
      <div
        className="max-w-md w-full mx-auto bg-white rounded-2xl border border-slate-200 p-8 shadow-sm space-y-6"
        data-testid="verify-email-page"
      >
        <div className="flex items-center justify-between gap-3">
          <BrandLogo theme="light" />
          <LanguageSwitcher variant="light" />
        </div>

        {status === 'verifying' && (
          <div className="space-y-3 py-6 text-center">
            <Loader2 className="w-9 h-9 text-[#1F6F5C] dark:text-[#56C0A6] animate-spin mx-auto" />
            <h1 className="text-lg font-extrabold text-[#1D2623]">
              {t('verifyEmail.verifyingTitle')}
            </h1>
            <p className="text-xs text-[#5B6662]">
              {t('verifyEmail.verifyingSubtitle')}
            </p>
          </div>
        )}

        {status === 'success' && (
          <div className="space-y-4 py-2 text-center" data-testid="verify-email-success">
            <CheckCircle2 className="w-11 h-11 text-[#2E8A73] dark:text-[#56C0A6] mx-auto" />
            <h1 className="text-xl font-extrabold text-[#1D2623]">
              {t('verifyEmail.successTitle')}
            </h1>
            <p className="text-xs text-[#5B6662] leading-relaxed">{message}</p>
            <Link
              to={targetAfterActivation}
              data-testid="verify-email-continue-btn"
              className="inline-flex items-center justify-center gap-2 w-full py-2.5 rounded-lg bg-[#1F6F5C] hover:bg-[#185849] text-white text-sm font-semibold transition-colors"
            >
              <span>
                {user ? t('verifyEmail.goToApp') : t('verifyEmail.signIn')}
              </span>
              <ArrowRight className="w-4 h-4" />
            </Link>
          </div>
        )}

        {(status === 'pending' || status === 'error') && (
          <div className="space-y-5">
            <div className="text-center space-y-2">
              {status === 'error' ? (
                <XCircle className="w-10 h-10 text-[#C24B4B] mx-auto" />
              ) : (
                <div className="w-12 h-12 rounded-2xl bg-[#1F6F5C]/12 text-[#1F6F5C] dark:text-[#56C0A6] flex items-center justify-center mx-auto">
                  <MailCheck className="w-6 h-6" />
                </div>
              )}
              <h1 className="text-xl font-extrabold text-[#1D2623]">
                {status === 'error'
                  ? t('verifyEmail.errorTitle')
                  : t('verifyEmail.pendingTitle')}
              </h1>
              {status === 'error' && message ? (
                <p
                  className="text-xs text-[#C24B4B] bg-[#C24B4B]/10 border border-[#C24B4B]/25 rounded-lg px-3 py-2"
                  data-testid="verify-email-error"
                >
                  {message}
                </p>
              ) : (
                <p className="text-xs text-[#5B6662] leading-relaxed">
                  {user
                    ? t('verifyEmail.pendingWithUserPrefix')
                    : t('verifyEmail.pendingNoUser')}
                  {user && (
                    <strong className="text-[#1D2623]">{user.email}</strong>
                  )}
                  {user ? t('verifyEmail.pendingWithUserSuffix') : ''}
                </p>
              )}
            </div>

            {pendingVerifyToken && (
              <div
                className="p-3.5 rounded-xl bg-amber-50 border border-amber-200 space-y-2.5 text-xs"
                data-testid="verify-email-preview-box"
              >
                <div className="flex items-center gap-1.5 font-bold text-amber-900">
                  <ShieldCheck className="w-4 h-4 text-[#1F6F5C] dark:text-[#56C0A6] shrink-0" />
                  <span>{t('verifyEmail.previewTitle')}</span>
                </div>
                <p className="text-amber-800 font-mono break-all text-[11px] bg-white/80 px-2.5 py-1.5 rounded border border-amber-200">
                  {pendingVerifyToken}
                </p>
                <button
                  type="button"
                  disabled={submittingCode}
                  onClick={handleQuickActivatePreview}
                  data-testid="verify-email-quick-activate-btn"
                  className="w-full py-2 rounded-lg bg-[#2E8A73] hover:bg-[#23725E] text-white font-semibold cursor-pointer disabled:opacity-60"
                >
                  {submittingCode
                    ? t('verifyEmail.activating')
                    : t('verifyEmail.quickActivateBtn')}
                </button>
              </div>
            )}

            <form onSubmit={handleManualVerify} className="space-y-3">
              <div>
                <label className="block text-xs font-semibold text-[#1D2623] mb-1">
                  {t('verifyEmail.codeLabel')}
                </label>
                <div className="relative">
                  <KeyRound className="w-4 h-4 text-slate-400 absolute left-3 top-1/2 -translate-y-1/2" />
                  <input
                    type="text"
                    required
                    value={manualCode}
                    onChange={(e) => setManualCode(e.target.value)}
                    placeholder={t('verifyEmail.codePlaceholder')}
                    data-testid="verify-email-code-input"
                    className="w-full pl-9 pr-3.5 py-2.5 rounded-lg border border-slate-300 text-xs font-mono text-[#1D2623] focus:outline-none focus:ring-2 focus:ring-[#1F6F5C]"
                  />
                </div>
              </div>
              <button
                type="submit"
                disabled={submittingCode || !manualCode.trim()}
                data-testid="verify-email-submit-btn"
                className="w-full py-2.5 rounded-lg bg-[#1F6F5C] hover:bg-[#185849] text-white text-sm font-semibold transition-colors cursor-pointer disabled:opacity-50"
              >
                {submittingCode
                  ? t('verifyEmail.checking')
                  : t('verifyEmail.submitBtn')}
              </button>
            </form>

            {user ? (
              <div className="pt-3 border-t border-slate-200 flex flex-col sm:flex-row gap-2">
                <button
                  type="button"
                  disabled={resending || cooldownSec > 0}
                  onClick={handleResend}
                  data-testid="verify-email-resend-btn"
                  className="flex-1 inline-flex items-center justify-center gap-1.5 py-2 px-3 rounded-lg border border-slate-300 text-xs font-semibold text-[#1D2623] hover:bg-slate-50 cursor-pointer disabled:opacity-50"
                >
                  <RefreshCw
                    className={`w-3.5 h-3.5 ${resending ? 'animate-spin' : ''}`}
                  />
                  <span>
                    {resending
                      ? t('verifyEmail.sending')
                      : cooldownSec > 0
                        ? t('verifyEmail.resendCooldown', { sec: cooldownSec })
                        : t('verifyEmail.resendBtn')}
                  </span>
                </button>
                <button
                  type="button"
                  onClick={handleSwitchAccount}
                  className="inline-flex items-center justify-center gap-1.5 py-2 px-3 rounded-lg border border-slate-200 text-xs font-medium text-[#5B6662] hover:text-[#1D2623] hover:bg-slate-50 cursor-pointer"
                >
                  <LogOut className="w-3.5 h-3.5" />
                  <span>{t('verifyEmail.switchAccount')}</span>
                </button>
              </div>
            ) : (
              <div className="pt-3 border-t border-slate-200 text-center space-y-2">
                <Link
                  to="/activer-proprietaire"
                  className="block text-xs font-semibold text-[#1D2623] hover:text-[#1F6F5C]"
                >
                  {t('verifyEmail.activateOwnerLink')}
                </Link>
                <Link
                  to="/connexion"
                  className="block text-xs font-semibold text-[#1F6F5C] dark:text-[#56C0A6] hover:underline"
                >
                  {t('verifyEmail.signInForNewLink')}
                </Link>
              </div>
            )}
          </div>
        )}
      </div>
    </div>
  );
}
