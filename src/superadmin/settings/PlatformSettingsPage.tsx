import React, { useCallback, useEffect, useState } from 'react';
import { useTranslation } from 'react-i18next';
import {
  Check,
  CheckCircle2,
  CircleDashed,
  Copy,
  CreditCard,
  Mail,
  Megaphone,
  Send,
  Server,
} from 'lucide-react';
import { SuperAdminLayout } from '../SuperAdminLayout';
import { apiFetch } from '../../services/api';
import { useToast } from '../../components/Toast';
import { LoadErrorBanner } from '../../components/LoadErrorBanner';
import { PasswordInput } from '../../components/PasswordInput';
import {
  preventDecimalKeyDown,
  sanitizeDigitsOnly,
} from '../../utils/format';

const SMTP_PROVIDER_PRESETS: Array<{
  id: string;
  label: string;
  host: string;
  port: string;
  secure: string;
}> = [
  { id: 'CUSTOM', label: 'Personnalisé', host: '', port: '587', secure: 'false' },
  { id: 'BREVO', label: 'Brevo', host: 'smtp-relay.brevo.com', port: '587', secure: 'false' },
  { id: 'GMAIL', label: 'Gmail / Google Workspace', host: 'smtp.gmail.com', port: '465', secure: 'true' },
  { id: 'MAILGUN', label: 'Mailgun', host: 'smtp.mailgun.org', port: '587', secure: 'false' },
  { id: 'SENDGRID', label: 'SendGrid', host: 'smtp.sendgrid.net', port: '587', secure: 'false' },
  { id: 'M365', label: 'Microsoft 365 / Outlook', host: 'smtp.office365.com', port: '587', secure: 'false' },
  { id: 'OVH', label: 'OVHcloud', host: 'ssl0.ovh.net', port: '465', secure: 'true' },
  { id: 'INFOMANIAK', label: 'Infomaniak', host: 'mail.infomaniak.com', port: '465', secure: 'true' },
];

export function PlatformSettingsPage() {
  const { t } = useTranslation();
  const { notify } = useToast();
  const [settings, setSettings] = useState<Record<string, string>>({});
  const [secrets, setSecrets] = useState({
    smtp_pass: '',
    payment_secret_key: '',
    payment_webhook_secret: '',
  });
  const [smtpTestRecipient, setSmtpTestRecipient] = useState('');
  const [testingTransport, setTestingTransport] = useState<'RESEND_RELAY' | 'SMTP' | null>(null);
  const [smtpPreset, setSmtpPreset] = useState('CUSTOM');
  const [copiedWebhook, setCopiedWebhook] = useState(false);
  const [copiedEnvKey, setCopiedEnvKey] = useState<string | null>(null);
  const [loadError, setLoadError] = useState<string | null>(null);

  const handleCopyEnvKey = (envName: string) => {
    navigator.clipboard?.writeText(envName);
    setCopiedEnvKey(envName);
    window.setTimeout(() => {
      setCopiedEnvKey((prev) => (prev === envName ? null : prev));
    }, 1800);
  };

  const loadSettings = useCallback(() => {
    setLoadError(null);
    apiFetch<{ settings: Record<string, string> }>('/api/superadmin/settings')
      .then((res) => {
        setSettings(res.settings);
        setSmtpTestRecipient(
          (prev) => prev || res.settings.contact_email || '',
        );
      })
      .catch((err) => {
        console.warn('[SuperAdmin Settings] Failed to load platform settings:', err);
        setLoadError(err instanceof Error ? err.message : t('menu.errorGeneric'));
      });
  }, [t]);

  useEffect(() => {
    loadSettings();
  }, [loadSettings]);

  const webhookUrl =
    typeof window !== 'undefined'
      ? `${window.location.origin}/api/public/webhooks/payments`
      : '/api/public/webhooks/payments';

  const handleSave = async (e: React.FormEvent) => {
    e.preventDefault();
    try {
      const payload: Record<string, string> = { ...settings };
      if (secrets.smtp_pass.trim()) {
        payload.smtp_pass = secrets.smtp_pass.trim();
      }
      if (secrets.payment_secret_key.trim()) {
        payload.payment_secret_key = secrets.payment_secret_key.trim();
      }
      if (secrets.payment_webhook_secret.trim()) {
        payload.payment_webhook_secret = secrets.payment_webhook_secret.trim();
      }

      await apiFetch('/api/superadmin/settings', {
        method: 'PATCH',
        body: JSON.stringify(payload),
      });
      setSecrets({
        smtp_pass: '',
        payment_secret_key: '',
        payment_webhook_secret: '',
      });
      notify(t('superadminPages.settings.savedToast'), 'success');
      loadSettings();
    } catch (err) {
      notify(err instanceof Error ? err.message : t('menu.errorGeneric'), 'error');
    }
  };

  const handleTestEmail = async (transport: 'RESEND_RELAY' | 'SMTP') => {
    setTestingTransport(transport);
    const label = transport === 'SMTP' ? 'SMTP universel' : 'Resend';
    try {
      const res = await apiFetch<{
        status: string;
        dispatched: boolean;
        transportUsed?: 'RESEND_RELAY' | 'SMTP';
        errorMessage?: string;
      }>('/api/superadmin/settings/test-smtp', {
        method: 'POST',
        body: JSON.stringify({
          recipient: smtpTestRecipient || settings.contact_email || '',
          transport,
        }),
      });
      if (res.dispatched) {
        notify(`E-mail de test envoyé via ${label}.`, 'success');
      } else if (res.status === 'QUEUED_NO_SMTP') {
        notify(
          transport === 'SMTP'
            ? 'SMTP universel non configuré : renseignez et enregistrez un hôte SMTP valide.'
            : 'Relais Resend non configuré : vérifiez les 3 variables ci-dessous.',
          'info',
        );
      } else {
        notify(
          res.errorMessage ||
            `Échec du test ${label} (statut : ${res.status}).`,
          'error',
        );
      }
    } catch (err) {
      notify(
        err instanceof Error ? err.message : `Erreur lors du test ${label}.`,
        'error',
      );
    } finally {
      setTestingTransport(null);
    }
  };

  return (
    <SuperAdminLayout title={t('superadmin.settingsTitle')}>
      {loadError && <LoadErrorBanner message={loadError} onRetry={loadSettings} className="mb-4 max-w-5xl" />}
      <form
        onSubmit={handleSave}
        className="grid grid-cols-1 lg:grid-cols-2 gap-6 max-w-5xl"
      >
        <div className="space-y-6">
          <div className="bg-[var(--rm-surface)] rounded-xl border border-[var(--rm-border)] p-6 space-y-4">
            <h2 className="text-base font-bold text-[var(--rm-ink)]">
              {t('superadminPages.settings.title')}
            </h2>
            <p className="text-xs text-[var(--rm-ink-muted)]">
              {t('superadminPages.settings.subtitle')}
            </p>

            <div>
              <label className="block text-xs font-semibold text-[var(--rm-ink)] mb-1">
                {t('superadminPages.settings.contactEmailLabel')}
              </label>
              <input
                type="email"
                value={settings.contact_email || ''}
                onChange={(e) =>
                  setSettings({ ...settings, contact_email: e.target.value })
                }
                className="w-full px-3 py-2 rounded-lg border border-[var(--rm-border-input)] bg-[var(--rm-surface)] text-[var(--rm-ink)] text-sm"
              />
            </div>

            <div>
              <label className="block text-xs font-semibold text-[var(--rm-ink)] mb-1">
                {t('superadminPages.settings.contactPhoneLabel')}
              </label>
              <input
                type="text"
                value={settings.contact_phone || ''}
                onChange={(e) =>
                  setSettings({ ...settings, contact_phone: e.target.value })
                }
                className="w-full px-3 py-2 rounded-lg border border-[var(--rm-border-input)] bg-[var(--rm-surface)] text-[var(--rm-ink)] text-sm"
              />
            </div>

            <div>
              <label className="block text-xs font-semibold text-[var(--rm-ink)] mb-1">
                {t('superadminPages.settings.regionLabel')}
              </label>
              <input
                type="text"
                value={settings.commercial_region || ''}
                onChange={(e) =>
                  setSettings({ ...settings, commercial_region: e.target.value })
                }
                className="w-full px-3 py-2 rounded-lg border border-[var(--rm-border-input)] bg-[var(--rm-surface)] text-[var(--rm-ink)] text-sm"
              />
            </div>

            <div>
              <label className="block text-xs font-semibold text-[var(--rm-ink)] mb-1">
                {t('superadminPages.settings.trialDaysLabel')}
              </label>
              <input
                type="number"
                inputMode="numeric"
                step={1}
                min={1}
                max={365}
                value={settings.default_trial_days || '14'}
                onKeyDown={(e) => preventDecimalKeyDown(e)}
                onChange={(e) =>
                  setSettings({
                    ...settings,
                    default_trial_days: sanitizeDigitsOnly(e.target.value),
                  })
                }
                className="w-full px-3 py-2 rounded-lg border border-[var(--rm-border-input)] bg-[var(--rm-surface)] text-[var(--rm-ink)] text-sm tabular-nums"
              />
            </div>
          </div>

          <div className="bg-[var(--rm-surface)] rounded-xl border border-[var(--rm-border)] p-6 space-y-4">
            <h3 className="text-sm font-bold text-[var(--rm-ink)] flex items-center gap-2">
              <Megaphone className="w-4 h-4 text-[#1F6F5C] dark:text-[#56C0A6]" />
              <span>Exploitation, Maintenance &amp; Annonce globale</span>
            </h3>
            <label className="flex items-center gap-2.5 text-xs font-semibold text-[var(--rm-ink)] cursor-pointer">
              <input
                type="checkbox"
                checked={settings.maintenance_mode === 'true'}
                onChange={(e) =>
                  setSettings({
                    ...settings,
                    maintenance_mode: e.target.checked ? 'true' : 'false',
                  })
                }
              />
              <span>Activer le bandeau de maintenance plateforme</span>
            </label>
            <div>
              <label className="block text-xs font-semibold text-[var(--rm-ink)] mb-1">
                Message d’annonce globale
              </label>
              <input
                type="text"
                placeholder="Ex. Mise à jour planifiée dimanche de 02h à 03h GMT."
                value={settings.platform_announcement || ''}
                onChange={(e) =>
                  setSettings({
                    ...settings,
                    platform_announcement: e.target.value,
                  })
                }
                className="w-full px-3 py-2 rounded-lg border border-[var(--rm-border-input)] bg-[var(--rm-surface)] text-[var(--rm-ink)] text-xs"
              />
            </div>
          </div>
        </div>

        <div className="space-y-6">
          {(() => {
            const relayReady =
              settings.smtp_config_source === 'edge-relay' ||
              settings.smtp_config_source === 'both';
            const smtpReady =
              settings.smtp_universal_configured === 'true' ||
              settings.smtp_config_source === 'smtp' ||
              settings.smtp_config_source === 'both';
            const urlReady = settings.email_relay_url_configured === 'true' || relayReady;
            const secretReady = settings.email_relay_secret_configured === 'true' || relayReady;
            const checklist = [
              {
                key: 'EMAIL_RELAY_URL',
                label: 'URL du relais Edge',
                where: 'Serveur backend',
                ready: urlReady,
              },
              {
                key: 'EMAIL_RELAY_SIGNING_SECRET',
                label: 'Secret de signature partagé',
                where: 'Backend & Edge Function',
                ready: secretReady,
              },
              {
                key: 'RESEND_API_KEY',
                label: 'Clé API Resend',
                where: 'Secret Edge Function uniquement',
                ready: null as boolean | null,
              },
            ];

            return (
              <>
                <div className="bg-[var(--rm-surface)] rounded-xl border border-[var(--rm-border)] p-6 space-y-4">
                  <div className="flex items-center justify-between gap-3">
                    <h3 className="text-sm font-bold text-[var(--rm-ink)] flex items-center gap-2">
                      <Mail className="w-4 h-4 text-[#1F6F5C] dark:text-[#56C0A6]" />
                      <span>Envoi d’e-mails (Resend)</span>
                    </h3>
                    <span
                      role="status"
                      className={`inline-flex items-center gap-1.5 text-[11px] font-semibold ${
                        relayReady
                          ? 'text-[#1B5B4B] dark:text-[#56C0A6]'
                          : 'text-[#B45309] dark:text-[#B8862B]'
                      }`}
                    >
                      {relayReady ? (
                        <>
                          <CheckCircle2 className="w-3.5 h-3.5" />
                          <span>Relais prêt</span>
                        </>
                      ) : (
                        <>
                          <CircleDashed className="w-3.5 h-3.5" />
                          <span>À configurer</span>
                        </>
                      )}
                    </span>
                  </div>

                  {!relayReady && (
                    <div className="rounded-lg border border-[var(--rm-border)] bg-[var(--rm-surface-muted)] divide-y divide-[var(--rm-border)]">
                      {checklist.map((item) => (
                        <div
                          key={item.key}
                          className="px-3 py-2 flex items-center justify-between gap-2 text-xs"
                        >
                          <div className="flex items-center gap-2 min-w-0">
                            {item.ready === true ? (
                              <CheckCircle2 className="w-3.5 h-3.5 text-[#2E8A73] dark:text-[#56C0A6] shrink-0" />
                            ) : (
                              <CircleDashed className="w-3.5 h-3.5 text-[#B45309] dark:text-[#B8862B] shrink-0" />
                            )}
                            <div className="min-w-0">
                              <p className="font-semibold text-[var(--rm-ink)] truncate">
                                {item.label}
                              </p>
                              <p className="text-[11px] text-[var(--rm-ink-muted)] truncate">
                                {item.where}
                              </p>
                            </div>
                          </div>
                          <button
                            type="button"
                            onClick={() => handleCopyEnvKey(item.key)}
                            className="inline-flex items-center gap-1 px-2 py-1 rounded border border-[var(--rm-border)] bg-[var(--rm-surface)] font-mono text-[10px] font-semibold text-[var(--rm-ink)] hover:bg-[var(--rm-surface-soft)] cursor-pointer shrink-0"
                            title={`Copier ${item.key}`}
                          >
                            {copiedEnvKey === item.key ? (
                              <Check className="w-3 h-3 text-[#2E8A73] dark:text-[#56C0A6]" />
                            ) : (
                              <Copy className="w-3 h-3" />
                            )}
                            <span>{item.key}</span>
                          </button>
                        </div>
                      ))}
                    </div>
                  )}

                  <div>
                    <label className="block text-xs font-semibold text-[var(--rm-ink)] mb-1">
                      Adresse d’expédition Resend (From)
                    </label>
                    <input
                      type="text"
                      placeholder="Resto’MAX <no-reply@votredomaine.com>"
                      value={settings.smtp_from || ''}
                      onChange={(e) => setSettings({ ...settings, smtp_from: e.target.value })}
                      className="w-full px-3 py-2 rounded-lg border border-[var(--rm-border-input)] bg-[var(--rm-surface)] text-[var(--rm-ink)] text-xs"
                    />
                    <p className="mt-1 text-[11px] text-[var(--rm-ink-muted)]">
                      Utilisez une adresse d’expédition vérifiée sur votre compte Resend.
                    </p>
                  </div>

                  <div className="pt-2 border-t border-[var(--rm-border-subtle)] flex flex-wrap gap-2 items-center">
                    <input
                      type="email"
                      value={smtpTestRecipient}
                      onChange={(e) => setSmtpTestRecipient(e.target.value)}
                      placeholder="Destinataire du test"
                      className="flex-1 min-w-[180px] px-3 py-1.5 rounded-lg border border-[var(--rm-border-input)] bg-[var(--rm-surface)] text-[var(--rm-ink)] text-xs"
                    />
                    <button
                      type="button"
                      disabled={testingTransport !== null}
                      onClick={() => void handleTestEmail('RESEND_RELAY')}
                      className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg border border-[var(--rm-border)] text-xs font-semibold text-[var(--rm-ink)] hover:bg-[var(--rm-surface-muted)] cursor-pointer disabled:opacity-50 whitespace-nowrap"
                    >
                      <Send className="w-3.5 h-3.5" />
                      <span>
                        {testingTransport === 'RESEND_RELAY' ? 'Envoi...' : 'Tester Resend'}
                      </span>
                    </button>
                  </div>

                  {relayReady && (
                    <p className="text-[11px] text-[var(--rm-ink-muted)]">
                      Les clés Resend restent côté serveur. Utilisez « Tester Resend » pour confirmer la réception.
                    </p>
                  )}
                </div>

                <div className="bg-[var(--rm-surface)] rounded-xl border border-[var(--rm-border)] p-6 space-y-4">
                  <div className="flex items-center justify-between gap-3">
                    <h3 className="text-sm font-bold text-[var(--rm-ink)] flex items-center gap-2">
                      <Server className="w-4 h-4 text-[#1F6F5C] dark:text-[#56C0A6]" />
                      <span>Envoi d’e-mails universel (SMTP)</span>
                    </h3>
                    <span
                      role="status"
                      className={`inline-flex items-center gap-1.5 text-[11px] font-semibold ${
                        smtpReady
                          ? 'text-[#1B5B4B] dark:text-[#56C0A6]'
                          : 'text-[var(--rm-ink-muted)]'
                      }`}
                    >
                      {smtpReady ? (
                        <>
                          <CheckCircle2 className="w-3.5 h-3.5" />
                          <span>SMTP prêt</span>
                        </>
                      ) : (
                        <>
                          <CircleDashed className="w-3.5 h-3.5" />
                          <span>Non configuré</span>
                        </>
                      )}
                    </span>
                  </div>

                  <p className="text-[11px] text-[var(--rm-ink-muted)]">
                    Compatible avec tout serveur SMTP (Brevo, Gmail, Mailgun, SendGrid, Microsoft 365, OVH, Infomaniak…). Fonctionne seul ou en repli automatique de Resend.
                  </p>

                  <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                    <div>
                      <label className="block text-xs font-semibold text-[var(--rm-ink)] mb-1">
                        Mode d’envoi actif
                      </label>
                      <select
                        value={settings.email_transport_mode || 'AUTO'}
                        onChange={(e) =>
                          setSettings({
                            ...settings,
                            email_transport_mode: e.target.value,
                          })
                        }
                        className="w-full px-3 py-2 rounded-lg border border-[var(--rm-border-input)] bg-[var(--rm-surface)] text-[var(--rm-ink)] text-xs"
                      >
                        <option value="AUTO">Automatique (Resend puis repli SMTP)</option>
                        <option value="RESEND_RELAY">Relais Resend uniquement</option>
                        <option value="SMTP">SMTP universel uniquement</option>
                      </select>
                    </div>
                    <div>
                      <label className="block text-xs font-semibold text-[var(--rm-ink)] mb-1">
                        Modèle de fournisseur
                      </label>
                      <select
                        value={smtpPreset}
                        onChange={(e) => {
                          const nextId = e.target.value;
                          setSmtpPreset(nextId);
                          const preset = SMTP_PROVIDER_PRESETS.find((p) => p.id === nextId);
                          if (preset && preset.host) {
                            setSettings({
                              ...settings,
                              smtp_host: preset.host,
                              smtp_port: preset.port,
                              smtp_secure: preset.secure,
                            });
                          }
                        }}
                        className="w-full px-3 py-2 rounded-lg border border-[var(--rm-border-input)] bg-[var(--rm-surface)] text-[var(--rm-ink)] text-xs"
                      >
                        {SMTP_PROVIDER_PRESETS.map((preset) => (
                          <option key={preset.id} value={preset.id}>
                            {preset.label}
                          </option>
                        ))}
                      </select>
                    </div>
                    <div>
                      <label className="block text-xs font-semibold text-[var(--rm-ink)] mb-1">
                        Hôte SMTP
                      </label>
                      <input
                        type="text"
                        placeholder="smtp-relay.brevo.com"
                        value={settings.smtp_host || ''}
                        onChange={(e) =>
                          setSettings({ ...settings, smtp_host: e.target.value })
                        }
                        className="w-full px-3 py-2 rounded-lg border border-[var(--rm-border-input)] bg-[var(--rm-surface)] text-[var(--rm-ink)] text-xs font-mono"
                      />
                    </div>
                    <div>
                      <label className="block text-xs font-semibold text-[var(--rm-ink)] mb-1">
                        Port SMTP
                      </label>
                      <input
                        type="number"
                        inputMode="numeric"
                        min={1}
                        max={65535}
                        step={1}
                        placeholder="587"
                        value={settings.smtp_port || '587'}
                        onKeyDown={(e) => preventDecimalKeyDown(e)}
                        onChange={(e) =>
                          setSettings({
                            ...settings,
                            smtp_port: sanitizeDigitsOnly(e.target.value),
                          })
                        }
                        className="w-full px-3 py-2 rounded-lg border border-[var(--rm-border-input)] bg-[var(--rm-surface)] text-[var(--rm-ink)] text-xs font-mono tabular-nums"
                      />
                    </div>
                    <div className="sm:col-span-2">
                      <label className="inline-flex items-center gap-2 text-xs font-semibold text-[var(--rm-ink)] cursor-pointer">
                        <input
                          type="checkbox"
                          checked={
                            settings.smtp_secure === 'true' ||
                            settings.smtp_port === '465'
                          }
                          onChange={(e) =>
                            setSettings({
                              ...settings,
                              smtp_secure: e.target.checked ? 'true' : 'false',
                            })
                          }
                        />
                        <span>Connexion SSL/TLS directe (recommandé sur le port 465)</span>
                      </label>
                    </div>
                    <div>
                      <label className="block text-xs font-semibold text-[var(--rm-ink)] mb-1">
                        Identifiant SMTP
                      </label>
                      <input
                        type="text"
                        autoComplete="off"
                        placeholder="contact@votredomaine.com"
                        value={settings.smtp_user || ''}
                        onChange={(e) =>
                          setSettings({ ...settings, smtp_user: e.target.value })
                        }
                        className="w-full px-3 py-2 rounded-lg border border-[var(--rm-border-input)] bg-[var(--rm-surface)] text-[var(--rm-ink)] text-xs"
                      />
                    </div>
                    <div>
                      <label className="block text-xs font-semibold text-[var(--rm-ink)] mb-1">
                        Mot de passe / Clé SMTP{' '}
                        {settings.smtp_pass_configured === 'true' ? '(Configuré)' : ''}
                      </label>
                      <PasswordInput
                        autoComplete="new-password"
                        placeholder="Laisser vide pour conserver"
                        value={secrets.smtp_pass}
                        onChange={(e) =>
                          setSecrets({ ...secrets, smtp_pass: e.target.value })
                        }
                        className="w-full px-3 py-2 rounded-lg border border-[var(--rm-border-input)] bg-[var(--rm-surface)] text-[var(--rm-ink)] text-xs"
                      />
                    </div>
                    <div className="sm:col-span-2">
                      <label className="block text-xs font-semibold text-[var(--rm-ink)] mb-1">
                        Adresse d’expédition SMTP (From)
                      </label>
                      <input
                        type="text"
                        placeholder="Resto'MAX <contact@votredomaine.com>"
                        value={settings.smtp_universal_from || ''}
                        onChange={(e) =>
                          setSettings({
                            ...settings,
                            smtp_universal_from: e.target.value,
                          })
                        }
                        className="w-full px-3 py-2 rounded-lg border border-[var(--rm-border-input)] bg-[var(--rm-surface)] text-[var(--rm-ink)] text-xs"
                      />
                    </div>
                  </div>

                  <div className="pt-2 border-t border-[var(--rm-border-subtle)] flex flex-wrap gap-2 items-center justify-between">
                    <span className="text-[11px] text-[var(--rm-ink-muted)]">
                      Pensez à enregistrer avant de tester vos modifications.
                    </span>
                    <button
                      type="button"
                      disabled={testingTransport !== null}
                      onClick={() => void handleTestEmail('SMTP')}
                      className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg border border-[var(--rm-border)] text-xs font-semibold text-[var(--rm-ink)] hover:bg-[var(--rm-surface-muted)] cursor-pointer disabled:opacity-50 whitespace-nowrap"
                    >
                      <Send className="w-3.5 h-3.5" />
                      <span>
                        {testingTransport === 'SMTP' ? 'Envoi...' : 'Tester SMTP universel'}
                      </span>
                    </button>
                  </div>
                </div>
              </>
            );
          })()}

          <div className="bg-[var(--rm-surface)] rounded-xl border border-[var(--rm-border)] p-6 space-y-4">
            <h3 className="text-sm font-bold text-[var(--rm-ink)] flex items-center gap-2">
              <CreditCard className="w-4 h-4 text-[#1F6F5C] dark:text-[#56C0A6]" />
              <span>Passerelle de Paiement Universelle (SaaS &amp; Repli)</span>
            </h3>
            <div className="p-3 rounded-lg bg-[var(--rm-surface-muted)] border border-[var(--rm-border)] text-xs space-y-1.5">
              <p className="font-semibold text-[var(--rm-ink)]">
                URL de notification IPN (Webhook Paiements)
              </p>
              <div className="flex items-center justify-between gap-2">
                <code className="font-mono text-[11px] text-[var(--rm-ink-muted)] truncate">
                  {webhookUrl}
                </code>
                <button
                  type="button"
                  onClick={() => {
                    navigator.clipboard?.writeText(webhookUrl);
                    setCopiedWebhook(true);
                    window.setTimeout(() => setCopiedWebhook(false), 2000);
                  }}
                  className="inline-flex items-center gap-1 px-2.5 py-1 rounded border border-[var(--rm-border)] text-[11px] font-semibold cursor-pointer shrink-0"
                >
                  {copiedWebhook ? (
                    <Check className="w-3 h-3 text-[#2E8A73] dark:text-[#56C0A6]" />
                  ) : (
                    <Copy className="w-3 h-3" />
                  )}
                  <span>{copiedWebhook ? 'Copié' : 'Copier'}</span>
                </button>
              </div>
            </div>
            <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
              <div>
                <label className="block text-xs font-semibold text-[var(--rm-ink)] mb-1">
                  Mode Passerelle
                </label>
                <select
                  value={settings.payment_mode || 'TEST'}
                  onChange={(e) =>
                    setSettings({ ...settings, payment_mode: e.target.value })
                  }
                  className="w-full px-3 py-2 rounded-lg border border-[var(--rm-border-input)] bg-[var(--rm-surface)] text-[var(--rm-ink)] text-xs"
                >
                  <option value="TEST">TEST (Sandbox)</option>
                  <option value="LIVE">LIVE (Production)</option>
                </select>
              </div>
              <div>
                <label className="block text-xs font-semibold text-[var(--rm-ink)] mb-1">
                  Fournisseur de paiement
                </label>
                <select
                  value={settings.payment_gateway_provider || 'UNIVERSAL_API'}
                  onChange={(e) =>
                    setSettings({
                      ...settings,
                      payment_gateway_provider: e.target.value,
                    })
                  }
                  className="w-full px-3 py-2 rounded-lg border border-[var(--rm-border-input)] bg-[var(--rm-surface)] text-[var(--rm-ink)] text-xs"
                >
                  <option value="UNIVERSAL_API">API Paiement Universelle</option>
                  <option value="STRIPE">Stripe</option>
                  <option value="CINETPAY">CinetPay</option>
                  <option value="FEDAPAY">FedaPay</option>
                  <option value="CUSTOM_HOSTED">Passerelle HTTPS personnalisée</option>
                </select>
              </div>
              <div className="sm:col-span-2">
                <label className="block text-xs font-semibold text-[var(--rm-ink)] mb-1">
                  URL API Passerelle (HTTPS)
                </label>
                <input
                  type="url"
                  placeholder="https://api.votre-passerelle.com/v1"
                  value={settings.payment_gateway_api_url || ''}
                  onChange={(e) =>
                    setSettings({
                      ...settings,
                      payment_gateway_api_url: e.target.value,
                    })
                  }
                  className="w-full px-3 py-2 rounded-lg border border-[var(--rm-border-input)] bg-[var(--rm-surface)] text-[var(--rm-ink)] text-xs font-mono"
                />
              </div>
              <div className="sm:col-span-2">
                <label className="block text-xs font-semibold text-[var(--rm-ink)] mb-1">
                  Clé publique / Marchand ID
                </label>
                <input
                  type="text"
                  placeholder="pk_live_... ou ID marchand"
                  value={settings.payment_public_key || ''}
                  onChange={(e) =>
                    setSettings({
                      ...settings,
                      payment_public_key: e.target.value,
                    })
                  }
                  className="w-full px-3 py-2 rounded-lg border border-[var(--rm-border-input)] bg-[var(--rm-surface)] text-[var(--rm-ink)] text-xs font-mono"
                />
              </div>
              <div>
                <label className="block text-xs font-semibold text-[var(--rm-ink)] mb-1">
                  Clé secrète API{' '}
                  {settings.payment_secret_key_configured === 'true'
                    ? '(Configurée)'
                    : ''}
                </label>
                <PasswordInput
                  autoComplete="new-password"
                  placeholder="Laisser vide pour conserver"
                  value={secrets.payment_secret_key}
                  onChange={(e) =>
                    setSecrets({ ...secrets, payment_secret_key: e.target.value })
                  }
                  className="w-full px-3 py-2 rounded-lg border border-[var(--rm-border-input)] bg-[var(--rm-surface)] text-[var(--rm-ink)] text-xs"
                />
              </div>
              <div>
                <label className="block text-xs font-semibold text-[var(--rm-ink)] mb-1">
                  Secret Webhook HMAC{' '}
                  {settings.payment_webhook_secret_configured === 'true'
                    ? '(Configuré)'
                    : ''}
                </label>
                <PasswordInput
                  autoComplete="new-password"
                  placeholder="Laisser vide pour conserver"
                  value={secrets.payment_webhook_secret}
                  onChange={(e) =>
                    setSecrets({
                      ...secrets,
                      payment_webhook_secret: e.target.value,
                    })
                  }
                  className="w-full px-3 py-2 rounded-lg border border-[var(--rm-border-input)] bg-[var(--rm-surface)] text-[var(--rm-ink)] text-xs"
                />
              </div>
            </div>

            <div className="flex flex-wrap items-center gap-2">
              <button
                type="submit"
                className="px-5 py-2.5 rounded-lg bg-[#1F6F5C] hover:bg-[#185849] text-white text-xs font-semibold cursor-pointer"
              >
                {t('superadminPages.settings.saveBtn')}
              </button>
              <button
                type="button"
                onClick={() => {
                  setSecrets({
                    smtp_pass: '',
                    payment_secret_key: '',
                    payment_webhook_secret: '',
                  });
                  loadSettings();
                }}
                className="px-4 py-2.5 rounded-lg border border-[var(--rm-border)] bg-[var(--rm-surface)] text-xs font-medium text-[var(--rm-ink-muted)] hover:text-[var(--rm-ink)] hover:bg-[var(--rm-surface-hover)] cursor-pointer transition-colors whitespace-nowrap"
              >
                Annuler les modifications
              </button>
            </div>
          </div>
        </div>
      </form>
    </SuperAdminLayout>
  );
}
