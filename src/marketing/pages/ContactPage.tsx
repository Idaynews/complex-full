import React, { useEffect, useState } from 'react';
import { useSearchParams } from 'react-router-dom';
import { useTranslation } from 'react-i18next';
import { CheckCircle2, Clock, Mail, MapPin, Phone } from 'lucide-react';
import { MarketingLayout } from '../components/MarketingLayout';
import { SeoMeta } from '../components/SeoMeta';
import { apiFetch } from '../../services/api';
import { useToast } from '../../components/Toast';

const CONTACT_TOPICS = [
  { id: 'demo', labelFr: 'Demande de démo', labelEn: 'Request a demo' },
  { id: 'hotel', labelFr: 'Hôtel / Multi-sites', labelEn: 'Hotel / Multi-site' },
  { id: 'support', labelFr: 'Support & matériel', labelEn: 'Support & hardware' },
  { id: 'partner', labelFr: 'Partenariat', labelEn: 'Partnership' },
];

const UEMOA_CITIES = [
  'Abidjan',
  'Yamoussoukro',
  'Bouaké',
  'San-Pédro',
  'Grand-Bassam',
  'Dakar',
  'Cotonou',
  'Lomé',
  'Ouagadougou',
  'Bamako',
];

export function ContactPage() {
  const { t, i18n } = useTranslation();
  const isEn = i18n.language.startsWith('en');
  const { notify } = useToast();
  const [searchParams] = useSearchParams();
  const topicParam = searchParams.get('topic');
  const initialTopic = CONTACT_TOPICS.some((x) => x.id === topicParam)
    ? topicParam!
    : 'demo';

  const [settings, setSettings] = useState<Record<string, string>>({});
  const [topic, setTopic] = useState(initialTopic);
  const [form, setForm] = useState({
    fullName: '',
    email: '',
    phone: '',
    restaurantName: '',
    city: 'Abidjan',
    message: '',
    website: '',
  });
  const [sending, setSending] = useState(false);
  const [sent, setSent] = useState(false);

  useEffect(() => {
    apiFetch<{ settings: Record<string, string> }>('/api/public/settings')
      .then((res) => setSettings(res.settings))
      .catch((err) => {
        console.warn('[ContactPage] Failed to load public settings:', err);
      });
  }, []);

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    setSending(true);
    const activeTopicLabel =
      CONTACT_TOPICS.find((item) => item.id === topic)?.labelFr || 'Contact';
    try {
      await apiFetch('/api/public/contact', {
        method: 'POST',
        body: JSON.stringify({
          ...form,
          message: `[${activeTopicLabel}] ${form.message}`,
        }),
      });
      setSent(true);
      notify(t('marketingPages.contact.sentToast'), 'success');
    } catch (err) {
      notify(
        err instanceof Error
          ? err.message
          : t('marketingPages.contact.sendErrorToast'),
        'error',
      );
    } finally {
      setSending(false);
    }
  };

  return (
    <MarketingLayout>
      <SeoMeta
        title={
          isEn
            ? 'Contact Sales & Support | Resto’MAX'
            : 'Contacter l’équipe Resto’MAX'
        }
        description={
          isEn
            ? 'Reach our Abidjan team for a restaurant POS demo, hotel PMS quote, thermal printer setup, or multi-site deployment across West Africa.'
            : 'Contactez notre équipe pour une démo caisse POS, un devis Hôtel PMS ou un déploiement multi-sites en Côte d’Ivoire et zone UEMOA.'
        }
      />

      <section className="bg-[#0F172A] text-white border-b border-white/10 py-14 lg:py-16">
        <div className="max-w-7xl mx-auto px-4 sm:px-6 lg:px-8">
          <p className="text-xs font-semibold text-[#2E8A73]">
            {t('marketingPages.contact.eyebrow')}
          </p>
          <h1 className="mt-2 text-3xl sm:text-4xl font-extrabold tracking-tight text-balance">
            {t('marketingPages.contact.title')}
          </h1>
          <p className="mt-3 text-slate-300 max-w-2xl text-sm sm:text-base">
            {t('marketingPages.contact.subtitle')}
          </p>
        </div>
      </section>

      <section className="py-14 bg-[#F5F5F1]">
        <div className="max-w-7xl mx-auto px-4 sm:px-6 lg:px-8 grid grid-cols-1 lg:grid-cols-12 gap-10 items-start">
          <div className="lg:col-span-5 space-y-5">
            <div className="bg-white rounded-2xl border border-slate-200 p-7 space-y-5">
              <h2 className="text-lg font-bold text-[#1D2623]">
                {t('marketingPages.contact.infoTitle')}
              </h2>
              <div className="space-y-4 text-sm">
                <div className="flex items-start gap-3">
                  <Mail className="w-5 h-5 text-[#1F6F5C] shrink-0 mt-0.5" />
                  <div>
                    <p className="font-semibold text-[#1D2623]">
                      {t('marketingPages.contact.emailLabel')}
                    </p>
                    <p className="text-[#5B6662]">
                      {settings.contact_email || 'contact@restomax.ci'}
                    </p>
                  </div>
                </div>
                <div className="flex items-start gap-3">
                  <Phone className="w-5 h-5 text-[#1F6F5C] shrink-0 mt-0.5" />
                  <div>
                    <p className="font-semibold text-[#1D2623]">
                      {t('marketingPages.contact.phoneLabel')}
                    </p>
                    <p className="text-[#5B6662]">
                      {settings.contact_phone ||
                        t('marketingPages.contact.phoneFallback')}
                    </p>
                  </div>
                </div>
                <div className="flex items-start gap-3">
                  <MapPin className="w-5 h-5 text-[#1F6F5C] shrink-0 mt-0.5" />
                  <div>
                    <p className="font-semibold text-[#1D2623]">
                      {t('marketingPages.contact.regionLabel')}
                    </p>
                    <p className="text-[#5B6662]">
                      {settings.commercial_region ||
                        t('marketingPages.contact.regionFallback')}
                    </p>
                  </div>
                </div>
                <div className="flex items-start gap-3">
                  <Clock className="w-5 h-5 text-[#23725E] shrink-0 mt-0.5" />
                  <div>
                    <p className="font-semibold text-[#1D2623]">
                      {isEn ? 'Response time' : 'Délai de réponse'}
                    </p>
                    <p className="text-[#5B6662]">
                      {isEn
                        ? 'Under 24 business hours (Mon–Sat, 08:00–19:00 GMT).'
                        : 'Moins de 24 h ouvrées (Lun–Sam, 08h00–19h00 GMT).'}
                    </p>
                  </div>
                </div>
              </div>
              <p className="text-xs text-[#5B6662] pt-3 border-t border-slate-100">
                {t('marketingPages.contact.infoFootnote')}
              </p>
            </div>
          </div>

          <div className="lg:col-span-7">
            <div className="bg-white rounded-2xl border border-slate-200 p-7">
              {sent ? (
                <div className="py-10 text-center space-y-3">
                  <CheckCircle2 className="w-10 h-10 text-[#2E8A73] mx-auto" />
                  <h2 className="text-xl font-bold text-[#1D2623]">
                    {t('marketingPages.contact.sentTitle')}
                  </h2>
                  <p className="text-sm text-[#5B6662] max-w-md mx-auto">
                    {t('marketingPages.contact.sentDesc')}
                  </p>
                </div>
              ) : (
                <form onSubmit={handleSubmit} className="space-y-5">
                  <div>
                    <p className="text-xs font-semibold text-[#1D2623] mb-2">
                      {isEn ? 'Subject' : 'Objet de votre demande'}
                    </p>
                    <div className="flex flex-wrap gap-2">
                      {CONTACT_TOPICS.map((item) => {
                        const active = topic === item.id;
                        return (
                          <button
                            key={item.id}
                            type="button"
                            onClick={() => setTopic(item.id)}
                            className={`px-3 py-1.5 rounded-lg text-xs font-semibold border transition-colors cursor-pointer ${
                              active
                                ? 'bg-[#1D2623] text-white border-[#1D2623]'
                                : 'bg-[#F5F5F1] text-[#526071] border-slate-200 hover:border-[#1F6F5C]'
                            }`}
                          >
                            {isEn ? item.labelEn : item.labelFr}
                          </button>
                        );
                      })}
                    </div>
                  </div>

                  <input
                    type="text"
                    name="website"
                    value={form.website}
                    onChange={(e) => setForm({ ...form, website: e.target.value })}
                    className="hidden"
                    tabIndex={-1}
                    autoComplete="off"
                  />
                  <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
                    <div>
                      <label className="block text-xs font-semibold text-[#1D2623] mb-1">
                        {t('marketingPages.contact.fullNameLabel')}
                      </label>
                      <input
                        required
                        type="text"
                        value={form.fullName}
                        onChange={(e) =>
                          setForm({ ...form, fullName: e.target.value })
                        }
                        className="w-full px-3 py-2.5 rounded-lg border border-slate-300 text-sm focus:outline-none focus:ring-2 focus:ring-[#1F6F5C]"
                      />
                    </div>
                    <div>
                      <label className="block text-xs font-semibold text-[#1D2623] mb-1">
                        {t('marketingPages.contact.emailInputLabel')}
                      </label>
                      <input
                        required
                        type="email"
                        value={form.email}
                        onChange={(e) =>
                          setForm({ ...form, email: e.target.value })
                        }
                        className="w-full px-3 py-2.5 rounded-lg border border-slate-300 text-sm focus:outline-none focus:ring-2 focus:ring-[#1F6F5C]"
                      />
                    </div>
                  </div>
                  <div className="grid grid-cols-1 sm:grid-cols-3 gap-4">
                    <div>
                      <label className="block text-xs font-semibold text-[#1D2623] mb-1">
                        {t('marketingPages.contact.phoneInputLabel')}
                      </label>
                      <input
                        type="tel"
                        value={form.phone}
                        onChange={(e) =>
                          setForm({ ...form, phone: e.target.value })
                        }
                        className="w-full px-3 py-2.5 rounded-lg border border-slate-300 text-sm focus:outline-none focus:ring-2 focus:ring-[#1F6F5C]"
                      />
                    </div>
                    <div>
                      <label className="block text-xs font-semibold text-[#1D2623] mb-1">
                        {t('marketingPages.contact.venueLabel')}
                      </label>
                      <input
                        type="text"
                        value={form.restaurantName}
                        onChange={(e) =>
                          setForm({ ...form, restaurantName: e.target.value })
                        }
                        className="w-full px-3 py-2.5 rounded-lg border border-slate-300 text-sm focus:outline-none focus:ring-2 focus:ring-[#1F6F5C]"
                      />
                    </div>
                    <div>
                      <label className="block text-xs font-semibold text-[#1D2623] mb-1">
                        {isEn ? 'City' : 'Ville'}
                      </label>
                      <select
                        value={form.city}
                        onChange={(e) => setForm({ ...form, city: e.target.value })}
                        className="w-full px-3 py-2.5 rounded-lg border border-slate-300 bg-white text-sm focus:outline-none focus:ring-2 focus:ring-[#1F6F5C]"
                      >
                        {UEMOA_CITIES.map((city) => (
                          <option key={city} value={city}>
                            {city}
                          </option>
                        ))}
                      </select>
                    </div>
                  </div>
                  <div>
                    <label className="block text-xs font-semibold text-[#1D2623] mb-1">
                      {t('marketingPages.contact.messageLabel')}
                    </label>
                    <textarea
                      required
                      rows={4}
                      value={form.message}
                      onChange={(e) =>
                        setForm({ ...form, message: e.target.value })
                      }
                      className="w-full px-3 py-2.5 rounded-lg border border-slate-300 text-sm focus:outline-none focus:ring-2 focus:ring-[#1F6F5C]"
                    />
                  </div>
                  <button
                    type="submit"
                    disabled={sending}
                    className="px-6 py-3 rounded-lg bg-[#1F6F5C] hover:bg-[#185849] text-white font-semibold text-sm transition-colors cursor-pointer disabled:opacity-60"
                  >
                    {sending
                      ? t('marketingPages.contact.sendingBtn')
                      : t('marketingPages.contact.sendBtn')}
                  </button>
                </form>
              )}
            </div>
          </div>
        </div>
      </section>
    </MarketingLayout>
  );
}
