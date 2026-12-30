import { useEffect, useState } from 'react';
import type { PosOfflineKeyEnvelopes } from './posOfflineCrypto';
import { createPosOfflineVault, lockPosOfflineVault, recoverPosOfflineVault, unlockPosOfflineVault } from './posOfflineCrypto';
import { getPosOfflineKeyEnvelopes, migrateLegacyPosOfflineData, savePosOfflineKeyEnvelopes } from './posOfflineVaultStorage';
import { deleteRemotePosOfflineVaultBackup, restorePosOfflineVaultRemotely } from './posOfflineVaultBackup';
import { ConfirmDialog } from '../../components/ConfirmDialog';
import { useTranslation } from 'react-i18next';

type Mode = 'loading' | 'enroll' | 'unlock' | 'recover' | 'restore' | 'recovery-code';

export function PosOfflineVaultGate({
  scope,
  restaurantId,
  onUnlocked,
}: {
  scope: string;
  restaurantId: string;
  onUnlocked: () => void;
}) {
  const { t } = useTranslation();
  const [mode, setMode] = useState<Mode>('loading');
  const [passphrase, setPassphrase] = useState('');
  const [confirmation, setConfirmation] = useState('');
  const [recoveryCode, setRecoveryCode] = useState('');
  const [newPassphrase, setNewPassphrase] = useState('');
  const [newPassphraseConfirmation, setNewPassphraseConfirmation] = useState('');
  const [recoveryToSave, setRecoveryToSave] = useState('');
  const [pendingEnvelopes, setPendingEnvelopes] = useState<PosOfflineKeyEnvelopes | null>(null);
  const [confirmedSaved, setConfirmedSaved] = useState(false);
  const [error, setError] = useState('');
  const [notice, setNotice] = useState('');
  const [busy, setBusy] = useState(false);
  const [confirmDeleteCloud, setConfirmDeleteCloud] = useState(false);

  useEffect(() => {
    let alive = true;
    getPosOfflineKeyEnvelopes(scope)
      .then(envelopes => { if (alive) setMode(envelopes ? 'unlock' : 'enroll'); })
      .catch(err => { if (alive) { setError(err instanceof Error ? err.message : t('posVault.unavailable')); setMode('enroll'); } });
    return () => { alive = false; };
  }, [scope, t]);

  const finishUnlock = async () => {
    await migrateLegacyPosOfflineData(scope, restaurantId);
    onUnlocked();
  };

  const enroll = async () => {
    if (passphrase.length < 12) throw new Error(t('posVault.errMinLen'));
    if (passphrase !== confirmation) throw new Error(t('posVault.errMismatch'));
    const setup = await createPosOfflineVault(scope, passphrase);
    setPendingEnvelopes(setup.envelopes);
    setRecoveryToSave(setup.recoveryCode);
    setConfirmedSaved(false);
    setMode('recovery-code');
  };

  const unlock = async () => {
    const envelopes = await getPosOfflineKeyEnvelopes(scope);
    if (!envelopes) throw new Error(t('posVault.errMissingVault'));
    await unlockPosOfflineVault(scope, passphrase, envelopes);
    await finishUnlock();
  };

  const restoreRemote = async () => {
    if (newPassphrase.length < 12) throw new Error(t('posVault.errNewMinLen'));
    if (newPassphrase !== newPassphraseConfirmation) throw new Error(t('posVault.errNewMismatch'));
    await restorePosOfflineVaultRemotely(scope, restaurantId, recoveryCode, newPassphrase);
    await finishUnlock();
  };

  const recover = async () => {
    const envelopes = await getPosOfflineKeyEnvelopes(scope);
    if (!envelopes) throw new Error(t('posVault.errMissingVault'));
    if (newPassphrase.length < 12) throw new Error(t('posVault.errNewMinLen'));
    if (newPassphrase !== newPassphraseConfirmation) throw new Error(t('posVault.errNewMismatch'));
    const rotated = await recoverPosOfflineVault(scope, recoveryCode, envelopes, newPassphrase);
    await savePosOfflineKeyEnvelopes(scope, rotated);
    await finishUnlock();
  };

  const run = async (action: () => Promise<void>) => {
    setBusy(true); setError(''); setNotice('');
    try { await action(); }
    catch (err) { lockPosOfflineVault(); setError(err instanceof Error ? err.message : t('posVault.operationFailed')); }
    finally { setBusy(false); }
  };

  const handleDeleteCloudBackup = async () => {
    setConfirmDeleteCloud(false);
    await run(async () => {
      await deleteRemotePosOfflineVaultBackup();
      setNotice(t('posVault.deleteBackupSuccess'));
    });
  };

  const completeEnrollment = () => {
    if (!confirmedSaved) return;
    void run(async () => {
      if (!pendingEnvelopes) throw new Error(t('posVault.errMissingPending'));
      await savePosOfflineKeyEnvelopes(scope, pendingEnvelopes);
      await finishUnlock();
    });
  };

  if (mode === 'loading') return <div className="min-h-[55vh] grid place-items-center text-sm text-[var(--rm-ink-muted)]">{t('posVault.loading')}</div>;

  return (
    <div className="min-h-[65vh] flex items-center justify-center p-4">
      <section className="w-full max-w-lg rounded-2xl border border-[var(--rm-border)] bg-[var(--rm-surface)] p-6 space-y-4 text-[var(--rm-ink)] shadow-sm" data-testid="pos-offline-vault-gate">
        <div className="flex items-center gap-3">
          <div className="h-10 w-10 rounded-xl bg-[#2E8A73]/15 text-[#2E8A73] dark:text-[#56C0A6] grid place-items-center text-xl">🔐</div>
          <div>
            <h2 className="font-bold text-lg">{t('posVault.title')}</h2>
            <p className="text-xs text-[var(--rm-ink-muted)]">{t('posVault.subtitle')}</p>
          </div>
        </div>

        {mode === 'enroll' && <>
          <p className="text-sm">{t('posVault.enrollIntro')}</p>
          <button type="button" onClick={() => { setMode('restore'); setError(''); }} className="w-full text-sm text-[#23725E] dark:text-[#56C0A6] underline">{t('posVault.restoreFromOther')}</button>
          <p className="rounded-lg bg-amber-500/10 p-3 text-xs text-amber-700">{t('posVault.migrationNote')}</p>
          <label className="block text-xs font-semibold">{t('posVault.passphraseMinLabel')}</label>
          <input data-testid="pos-vault-passphrase" type="password" autoComplete="new-password" value={passphrase} onChange={e => setPassphrase(e.target.value)} className="w-full rounded-lg border border-[var(--rm-border)] bg-[var(--rm-surface-muted)] p-3 text-sm" />
          <label className="block text-xs font-semibold">{t('posVault.confirmPassphraseLabel')}</label>
          <input type="password" autoComplete="new-password" value={confirmation} onChange={e => setConfirmation(e.target.value)} className="w-full rounded-lg border border-[var(--rm-border)] bg-[var(--rm-surface-muted)] p-3 text-sm" />
          <button type="button" disabled={busy} onClick={() => void run(enroll)} className="w-full rounded-lg bg-[#1F6F5C] p-3 text-sm font-bold text-white disabled:opacity-50">{busy ? t('posVault.creating') : t('posVault.createVault')}</button>
        </>}

        {mode === 'unlock' && <>
          <p className="text-sm">{t('posVault.unlockIntro')}</p>
          <label className="block text-xs font-semibold">{t('posVault.passphraseLabel')}</label>
          <input data-testid="pos-vault-passphrase" type="password" autoComplete="current-password" value={passphrase} onChange={e => setPassphrase(e.target.value)} onKeyDown={e => { if (e.key === 'Enter') void run(unlock); }} className="w-full rounded-lg border border-[var(--rm-border)] bg-[var(--rm-surface-muted)] p-3 text-sm" />
          <button type="button" disabled={busy || !passphrase} onClick={() => void run(unlock)} className="w-full rounded-lg bg-[#1F6F5C] p-3 text-sm font-bold text-white disabled:opacity-50">{busy ? t('posVault.unlocking') : t('posVault.unlockBtn')}</button>
          <button type="button" onClick={() => { setMode('recover'); setError(''); }} className="w-full text-sm text-[#23725E] dark:text-[#56C0A6] underline">{t('posVault.recoverLink')}</button>
          <button type="button" onClick={() => { setMode('restore'); setError(''); }} className="w-full text-sm text-[#23725E] dark:text-[#56C0A6] underline">{t('posVault.restoreFromOther')}</button>
        </>}

        {mode === 'recover' && <>
          <p className="text-sm">{t('posVault.recoverIntro')}</p>
          <label className="block text-xs font-semibold">{t('posVault.recoveryCodeLabel')}</label>
          <input value={recoveryCode} onChange={e => setRecoveryCode(e.target.value)} autoComplete="off" className="w-full rounded-lg border border-[var(--rm-border)] bg-[var(--rm-surface-muted)] p-3 font-mono text-sm" />
          <label className="block text-xs font-semibold">{t('posVault.newPassphraseLabel')}</label>
          <input type="password" autoComplete="new-password" value={newPassphrase} onChange={e => setNewPassphrase(e.target.value)} className="w-full rounded-lg border border-[var(--rm-border)] bg-[var(--rm-surface-muted)] p-3 text-sm" />
          <label className="block text-xs font-semibold">{t('posVault.confirmNewPassphraseLabel')}</label>
          <input type="password" autoComplete="new-password" value={newPassphraseConfirmation} onChange={e => setNewPassphraseConfirmation(e.target.value)} className="w-full rounded-lg border border-[var(--rm-border)] bg-[var(--rm-surface-muted)] p-3 text-sm" />
          <button type="button" disabled={busy || !recoveryCode || newPassphrase.length < 12 || newPassphrase !== newPassphraseConfirmation} onClick={() => void run(recover)} className="w-full rounded-lg bg-[#1F6F5C] p-3 text-sm font-bold text-white disabled:opacity-50">{busy ? t('posVault.recovering') : t('posVault.recoverBtn')}</button>
          <button type="button" onClick={() => setMode('unlock')} className="w-full text-sm underline">{t('posVault.backBtn')}</button>
        </>}

        {mode === 'restore' && <>
          <p className="text-sm">{t('posVault.restoreIntro')}</p>
          <label className="block text-xs font-semibold">{t('posVault.restoreCodeLabel')}</label>
          <input value={recoveryCode} onChange={e => setRecoveryCode(e.target.value)} autoComplete="off" className="w-full rounded-lg border border-[var(--rm-border)] bg-[var(--rm-surface-muted)] p-3 font-mono text-sm" />
          <label className="block text-xs font-semibold">{t('posVault.newPassphraseLabel')}</label>
          <input type="password" autoComplete="new-password" value={newPassphrase} onChange={e => setNewPassphrase(e.target.value)} className="w-full rounded-lg border border-[var(--rm-border)] bg-[var(--rm-surface-muted)] p-3 text-sm" />
          <label className="block text-xs font-semibold">{t('posVault.confirmNewPassphraseLabel')}</label>
          <input type="password" autoComplete="new-password" value={newPassphraseConfirmation} onChange={e => setNewPassphraseConfirmation(e.target.value)} className="w-full rounded-lg border border-[var(--rm-border)] bg-[var(--rm-surface-muted)] p-3 text-sm" />
          <button type="button" disabled={busy || !recoveryCode || newPassphrase.length < 12 || newPassphrase !== newPassphraseConfirmation} onClick={() => void run(restoreRemote)} className="w-full rounded-lg bg-[#1F6F5C] p-3 text-sm font-bold text-white disabled:opacity-50">{busy ? t('posVault.restoring') : t('posVault.restoreBtn')}</button>
          <button type="button" disabled={busy} data-testid="pos-vault-delete-cloud-btn" onClick={() => setConfirmDeleteCloud(true)} className="w-full text-xs text-red-600 underline disabled:opacity-50">{t('posVault.deleteBackupLink')}</button>
          <button type="button" onClick={() => setMode('enroll')} className="w-full text-sm underline">{t('posVault.backBtn')}</button>
        </>}

        {mode === 'recovery-code' && <>
          <div className="rounded-lg border border-amber-500/40 bg-amber-500/10 p-3 text-sm">{t('posVault.recoveryWarning')}</div>
          <div className="rounded-lg bg-[var(--rm-surface-muted)] p-4 text-center font-mono text-base font-bold tracking-wider break-all select-all" data-testid="pos-vault-recovery-code">{recoveryToSave}</div>
          <label className="flex items-start gap-2 text-sm"><input type="checkbox" checked={confirmedSaved} onChange={e => setConfirmedSaved(e.target.checked)} className="mt-1" /><span>{t('posVault.recoveryConfirm')}</span></label>
          <button type="button" disabled={!confirmedSaved || busy} onClick={completeEnrollment} className="w-full rounded-lg bg-[#1F6F5C] p-3 text-sm font-bold text-white disabled:opacity-50">{t('posVault.recoveryProceed')}</button>
        </>}

        {notice && <p role="status" className="rounded-lg border border-emerald-500/30 bg-emerald-500/10 p-3 text-sm text-emerald-700 dark:text-emerald-300">{notice}</p>}
        {error && <p role="alert" className="rounded-lg border border-red-500/30 bg-red-500/10 p-3 text-sm text-red-600">{error}</p>}
        <p className="text-[11px] text-[var(--rm-ink-muted)]">{t('posVault.footerNote')}</p>
      </section>
      <ConfirmDialog
        open={confirmDeleteCloud}
        title={t('posVault.deleteBackupTitle')}
        description={t('posVault.deleteBackupDesc')}
        confirmLabel={t('posVault.deleteBackupConfirm')}
        cancelLabel={t('posVault.deleteBackupCancel')}
        busy={busy}
        onCancel={() => setConfirmDeleteCloud(false)}
        onConfirm={() => void handleDeleteCloudBackup()}
      />
    </div>
  );
}
