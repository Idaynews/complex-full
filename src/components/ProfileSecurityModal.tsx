import React, { useState } from 'react';
import { CheckCircle2, KeyRound, Lock, MailCheck, ShieldCheck, X } from 'lucide-react';
import { Link } from 'react-router-dom';
import { apiFetch } from '../services/api';
import { useAuth } from '../app/providers/AuthProvider';
import { useToast } from './Toast';
import { PasswordInput } from './PasswordInput';
import { getRoleLabel } from '../utils/format';
import { useTranslation } from 'react-i18next';

export function ProfileSecurityModal({
  open,
  onClose,
}: {
  open: boolean;
  onClose: () => void;
}) {
  const { t } = useTranslation();
  const { user, refreshUser, sendVerificationEmail } = useAuth();
  const { notify } = useToast();

  const [currentPassword, setCurrentPassword] = useState('');
  const [newPassword, setNewPassword] = useState('');
  const [confirmPassword, setConfirmPassword] = useState('');
  const [savingPwd, setSavingPwd] = useState(false);

  const [pin, setPin] = useState('');
  const [pinPassword, setPinPassword] = useState('');
  const [savingPin, setSavingPin] = useState(false);

  const [sendingVerify, setSendingVerify] = useState(false);
  const [previewVerifyUrl, setPreviewVerifyUrl] = useState<string | null>(null);

  if (!open || !user) return null;

  const handleChangePassword = async (e: React.FormEvent) => {
    e.preventDefault();
    if (newPassword.length < 8) {
      notify(t('profileSecurity.pwdMinLenErr'), 'error');
      return;
    }
    if (newPassword !== confirmPassword) {
      notify(t('profileSecurity.pwdMismatchErr'), 'error');
      return;
    }
    setSavingPwd(true);
    try {
      await apiFetch('/api/auth/change-password', {
        method: 'POST',
        body: JSON.stringify({ currentPassword, newPassword }),
      });
      notify(t('profileSecurity.pwdSuccess'), 'success');
      setCurrentPassword('');
      setNewPassword('');
      setConfirmPassword('');
    } catch (err) {
      notify(err instanceof Error ? err.message : t('profileSecurity.pwdError'), 'error');
    } finally {
      setSavingPwd(false);
    }
  };

  const handleSavePin = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!/^\d{4,6}$/.test(pin.trim())) {
      notify(t('profileSecurity.pinFormatErr'), 'error');
      return;
    }
    setSavingPin(true);
    try {
      await apiFetch('/api/auth/pin', {
        method: 'POST',
        body: JSON.stringify({ pin: pin.trim(), currentPassword: pinPassword }),
      });
      notify(t('profileSecurity.pinSuccess'), 'success');
      setPin('');
      setPinPassword('');
      await refreshUser();
    } catch (err) {
      notify(err instanceof Error ? err.message : t('profileSecurity.pinError'), 'error');
    } finally {
      setSavingPin(false);
    }
  };

  const handleSendVerification = async () => {
    setSendingVerify(true);
    try {
      const res = await sendVerificationEmail();
      if (res.alreadyVerified) {
        notify(t('profileSecurity.alreadyVerified'), 'info');
      } else {
        notify(t('profileSecurity.verifySent'), 'success');
        if (res.previewVerifyToken) {
          setPreviewVerifyUrl(
            `/verifier-email?token=${encodeURIComponent(res.previewVerifyToken)}`,
          );
        }
      }
    } catch (err) {
      notify(err instanceof Error ? err.message : t('profileSecurity.verifyError'), 'error');
    } finally {
      setSendingVerify(false);
    }
  };

  return (
    <div
      className="fixed inset-0 z-50 bg-[#0F1413]/70 flex items-center justify-center p-4"
      onClick={onClose}
    >
      <div
        className="bg-[var(--rm-surface)] border border-[var(--rm-border)] rounded-2xl max-w-lg w-full max-h-[90vh] overflow-y-auto p-6 space-y-6 text-[var(--rm-ink)]"
        onClick={(e) => e.stopPropagation()}
        data-testid="profile-security-modal"
      >
        <div className="flex items-center justify-between gap-3">
          <div className="flex items-center gap-2.5">
            <div className="w-9 h-9 rounded-xl bg-[#1F6F5C]/15 text-[#1F6F5C] dark:text-[#56C0A6] flex items-center justify-center">
              <ShieldCheck className="w-5 h-5" />
            </div>
            <div>
              <h2 className="text-base font-extrabold">{t('profileSecurity.title')}</h2>
              <p className="text-xs text-[var(--rm-ink-muted)]">
                {user.fullName} · {getRoleLabel(user.role)}
              </p>
            </div>
          </div>
          <button
            type="button"
            onClick={onClose}
            aria-label={t('profileSecurity.close')}
            className="p-1.5 rounded-lg text-[var(--rm-ink-muted)] hover:text-[var(--rm-ink)] cursor-pointer"
          >
            <X className="w-4 h-4" />
          </button>
        </div>

        {/* Account & Email Verification Status */}
        <div className="p-4 rounded-xl bg-[var(--rm-surface-muted)] border border-[var(--rm-border)] space-y-2.5 text-xs">
          <div className="flex items-center justify-between gap-2">
            <span className="font-semibold text-[var(--rm-ink)] font-mono">
              {user.email || (user.username ? `@${user.username}` : user.fullName)}
            </span>
            {!user.email ? (
              <span className="inline-flex items-center gap-1 text-[#2E8A73] dark:text-[#56C0A6] font-bold">
                <CheckCircle2 className="w-3.5 h-3.5" />
                {t('profileSecurity.simpleIdActive')}
              </span>
            ) : user.emailVerified ? (
              <span className="inline-flex items-center gap-1 text-[#2E8A73] dark:text-[#56C0A6] font-bold">
                <CheckCircle2 className="w-3.5 h-3.5" />
                {t('profileSecurity.emailVerified')}
              </span>
            ) : (
              <button
                type="button"
                disabled={sendingVerify}
                onClick={handleSendVerification}
                className="inline-flex items-center gap-1 px-2.5 py-1 rounded-lg bg-[#1F6F5C] text-white font-semibold hover:bg-[#185849] cursor-pointer disabled:opacity-60"
              >
                <MailCheck className="w-3.5 h-3.5" />
                <span>{sendingVerify ? t('profileSecurity.sending') : t('profileSecurity.verifyEmailBtn')}</span>
              </button>
            )}
          </div>
          {previewVerifyUrl && (
            <div className="pt-1">
              <Link
                to={previewVerifyUrl}
                onClick={onClose}
                className="text-[#1F6F5C] dark:text-[#56C0A6] font-semibold hover:underline"
              >
                {t('profileSecurity.openVerifyLink')}
              </Link>
            </div>
          )}
        </div>

        {/* Change Password */}
        <form onSubmit={handleChangePassword} className="space-y-3 border-t border-[var(--rm-border)] pt-4">
          <div className="flex items-center gap-2 text-xs font-bold uppercase tracking-wider text-[var(--rm-ink-muted)]">
            <Lock className="w-3.5 h-3.5 text-[#1F6F5C] dark:text-[#56C0A6]" />
            <span>{t('profileSecurity.changePwdSection')}</span>
          </div>
          <PasswordInput
            required
            autoComplete="current-password"
            placeholder={t('profileSecurity.currentPwdPlaceholder')}
            value={currentPassword}
            onChange={(e) => setCurrentPassword(e.target.value)}
            className="w-full px-3 py-2 rounded-lg border border-[var(--rm-border-input)] bg-[var(--rm-surface)] text-xs"
          />
          <div className="grid grid-cols-1 sm:grid-cols-2 gap-2.5">
            <PasswordInput
              required
              minLength={8}
              autoComplete="new-password"
              placeholder={t('profileSecurity.newPwdPlaceholder')}
              value={newPassword}
              onChange={(e) => setNewPassword(e.target.value)}
              className="w-full px-3 py-2 rounded-lg border border-[var(--rm-border-input)] bg-[var(--rm-surface)] text-xs"
            />
            <PasswordInput
              required
              minLength={8}
              autoComplete="new-password"
              placeholder={t('profileSecurity.confirmPlaceholder')}
              value={confirmPassword}
              onChange={(e) => setConfirmPassword(e.target.value)}
              className="w-full px-3 py-2 rounded-lg border border-[var(--rm-border-input)] bg-[var(--rm-surface)] text-xs"
            />
          </div>
          <div className="flex flex-wrap items-center justify-end gap-2">
            <button
              type="button"
              onClick={() => {
                setCurrentPassword('');
                setNewPassword('');
                setConfirmPassword('');
                onClose();
              }}
              className="px-3.5 py-2 rounded-lg border border-[var(--rm-border)] bg-[var(--rm-surface)] text-xs font-medium text-[var(--rm-ink-muted)] hover:text-[var(--rm-ink)] hover:bg-[var(--rm-surface-hover)] cursor-pointer transition-colors whitespace-nowrap"
            >
              {t('profileSecurity.cancel')}
            </button>
            <button
              type="submit"
              disabled={savingPwd}
              className="px-4 py-2 rounded-lg bg-[#1D2623] dark:bg-[#1F6F5C] text-white text-xs font-semibold cursor-pointer disabled:opacity-60"
            >
              {savingPwd ? t('profileSecurity.saving') : t('profileSecurity.updatePwdBtn')}
            </button>
          </div>
        </form>

        {/* POS Quick PIN */}
        {user.role !== 'SUPER_ADMIN' && (
          <form onSubmit={handleSavePin} className="space-y-3 border-t border-[var(--rm-border)] pt-4">
            <div className="flex items-center justify-between gap-2">
              <div className="flex items-center gap-2 text-xs font-bold uppercase tracking-wider text-[var(--rm-ink-muted)]">
                <KeyRound className="w-3.5 h-3.5 text-[#2E8A73] dark:text-[#56C0A6]" />
                <span>{t('profileSecurity.pinSection')}</span>
              </div>
              <span className="text-[11px] font-semibold text-[#2E8A73] dark:text-[#56C0A6]">
                {user.hasPin ? t('profileSecurity.pinConfigured') : t('profileSecurity.pinNotSet')}
              </span>
            </div>
            <div className="grid grid-cols-1 sm:grid-cols-2 gap-2.5">
              <input
                required
                inputMode="numeric"
                pattern="\d{4,6}"
                maxLength={6}
                placeholder={t('profileSecurity.pinPlaceholder')}
                value={pin}
                onChange={(e) => setPin(e.target.value.replace(/[^\d]/g, '').slice(0, 6))}
                className="w-full px-3 py-2 rounded-lg border border-[var(--rm-border-input)] bg-[var(--rm-surface)] text-xs font-mono"
              />
              <PasswordInput
                required
                autoComplete="current-password"
                placeholder={t('profileSecurity.currentPwdPlaceholder')}
                value={pinPassword}
                onChange={(e) => setPinPassword(e.target.value)}
                className="w-full px-3 py-2 rounded-lg border border-[var(--rm-border-input)] bg-[var(--rm-surface)] text-xs"
              />
            </div>
            <div className="flex flex-wrap items-center justify-end gap-2">
              <button
                type="button"
                onClick={() => {
                  setPin('');
                  setPinPassword('');
                  onClose();
                }}
                className="px-3.5 py-2 rounded-lg border border-[var(--rm-border)] bg-[var(--rm-surface)] text-xs font-medium text-[var(--rm-ink-muted)] hover:text-[var(--rm-ink)] hover:bg-[var(--rm-surface-hover)] cursor-pointer transition-colors whitespace-nowrap"
              >
                {t('profileSecurity.cancel')}
              </button>
              <button
                type="submit"
                disabled={savingPin}
                className="px-4 py-2 rounded-lg bg-[#2E8A73] hover:bg-[#23725E] text-white text-xs font-semibold cursor-pointer disabled:opacity-60"
              >
                {savingPin ? t('profileSecurity.validating') : user.hasPin ? t('profileSecurity.editPinBtn') : t('profileSecurity.enablePinBtn')}
              </button>
            </div>
          </form>
        )}
      </div>
    </div>
  );
}
