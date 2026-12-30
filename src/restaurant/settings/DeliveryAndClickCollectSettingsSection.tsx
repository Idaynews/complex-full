import { useState } from 'react';
import { Link } from 'react-router-dom';
import {
  Copy,
  ExternalLink,
  Gift,
  MapPin,
  Plus,
  Store,
  Trash2,
  Truck,
} from 'lucide-react';
import { useTranslation } from 'react-i18next';
import { useToast } from '../../components/Toast';
import { parseIntInput, preventDecimalKeyDown } from '../../utils/format';
import type { DeliveryZone, Restaurant } from '../../types';

interface DeliveryAndClickCollectSettingsSectionProps {
  resto: Restaurant;
  onChangeResto: (next: Restaurant) => void;
}

export function DeliveryAndClickCollectSettingsSection({
  resto,
  onChangeResto,
}: DeliveryAndClickCollectSettingsSectionProps) {
  const { t } = useTranslation();
  const { notify } = useToast();
  const [newPickupSlot, setNewPickupSlot] = useState('');

  return (
    <>
      {/* Click & Collect & Delivery Storefront Section */}
      <div className="pt-4 border-t border-[var(--rm-border)] space-y-4">
        <div className="flex flex-wrap items-center justify-between gap-2">
          <div className="flex items-center gap-2">
            <Store className="w-4 h-4 text-[#1F6F5C] dark:text-[#56C0A6]" />
            <div>
              <h3 className="text-sm font-bold text-[var(--rm-ink)]">
                {t('deliverySettings.title')}
              </h3>
              <p className="text-xs text-[var(--rm-ink-muted)]">
                {t('deliverySettings.subtitle')}
              </p>
            </div>
          </div>
          <div className="flex items-center gap-2">
            <button
              type="button"
              onClick={() => {
                const url = `${window.location.origin}/c/${resto.slug}`;
                void navigator.clipboard?.writeText(url);
                notify(t('deliverySettings.linkCopied'), 'success');
              }}
              className="inline-flex items-center gap-1 px-2.5 py-1.5 rounded-lg border border-[var(--rm-border)] text-xs font-semibold text-[var(--rm-ink)] cursor-pointer"
            >
              <Copy className="w-3 h-3" />
              <span>{t('deliverySettings.copyLink')}</span>
            </button>
            <Link
              to={`/c/${resto.slug}`}
              className="inline-flex items-center gap-1 px-2.5 py-1.5 rounded-lg bg-[#1F6F5C]/10 text-[#1F6F5C] dark:text-[#56C0A6] text-xs font-semibold"
            >
              <span>{t('deliverySettings.openSlug', { slug: resto.slug })}</span>
              <ExternalLink className="w-3 h-3" />
            </Link>
          </div>
        </div>

        <div className="flex flex-wrap gap-4">
          <label className="inline-flex items-center gap-2 text-xs font-semibold text-[var(--rm-ink)] cursor-pointer">
            <input
              type="checkbox"
              checked={resto.storefrontEnabled ?? true}
              onChange={(e) =>
                onChangeResto({ ...resto, storefrontEnabled: e.target.checked })
              }
            />
            <span>{t('deliverySettings.storefrontActiveLabel')}</span>
          </label>
          <label className="inline-flex items-center gap-2 text-xs font-semibold text-[var(--rm-ink)] cursor-pointer">
            <input
              type="checkbox"
              checked={resto.deliveryEnabled ?? true}
              onChange={(e) =>
                onChangeResto({ ...resto, deliveryEnabled: e.target.checked })
              }
            />
            <span>{t('deliverySettings.deliveryEnabledLabel')}</span>
          </label>
        </div>

        <div className="rounded-xl border border-[var(--rm-border)] bg-[var(--rm-surface-muted)] p-3.5 space-y-3">
          <div className="flex items-center gap-2">
            <Truck className="w-4 h-4 text-[#23725E] dark:text-[#56C0A6]" />
            <div>
              <h4 className="text-xs font-bold text-[var(--rm-ink)]">
                {t('deliverySettings.mapsTitle')}
              </h4>
              <p className="text-[11px] text-[var(--rm-ink-muted)]">
                {t('deliverySettings.mapsSubtitle')}
              </p>
            </div>
          </div>

          <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
            <div>
              <label className="flex items-center gap-1 text-[11px] font-semibold text-[var(--rm-ink)] mb-1">
                <MapPin className="w-3 h-3 text-[#1F6F5C] dark:text-[#56C0A6]" />
                <span>{t('deliverySettings.latitudeLabel')}</span>
              </label>
              <input
                type="number"
                step="0.000001"
                placeholder={t('deliverySettings.latitudePlaceholder')}
                data-testid="settings-latitude-input"
                value={resto.latitude ?? ''}
                onChange={(e) =>
                  onChangeResto({
                    ...resto,
                    latitude:
                      e.target.value === '' ? null : Number(e.target.value),
                  })
                }
                className="w-full px-3 py-1.5 rounded-lg border border-[var(--rm-border-input)] bg-[var(--rm-surface)] text-[var(--rm-ink)] text-xs tabular-nums"
              />
            </div>
            <div>
              <label className="flex items-center gap-1 text-[11px] font-semibold text-[var(--rm-ink)] mb-1">
                <MapPin className="w-3 h-3 text-[#1F6F5C] dark:text-[#56C0A6]" />
                <span>{t('deliverySettings.longitudeLabel')}</span>
              </label>
              <input
                type="number"
                step="0.000001"
                placeholder={t('deliverySettings.longitudePlaceholder')}
                data-testid="settings-longitude-input"
                value={resto.longitude ?? ''}
                onChange={(e) =>
                  onChangeResto({
                    ...resto,
                    longitude:
                      e.target.value === '' ? null : Number(e.target.value),
                  })
                }
                className="w-full px-3 py-1.5 rounded-lg border border-[var(--rm-border-input)] bg-[var(--rm-surface)] text-[var(--rm-ink)] text-xs tabular-nums"
              />
            </div>
          </div>

          <div className="grid grid-cols-1 sm:grid-cols-3 gap-3">
            <div>
              <label className="block text-[11px] font-semibold text-[var(--rm-ink)] mb-1">
                {t('deliverySettings.baseFeeLabel')}
              </label>
              <input
                type="number"
                inputMode="numeric"
                min={0}
                step={1}
                data-testid="settings-delivery-base-fee-input"
                value={resto.deliveryBaseFeeXof ?? 1000}
                onKeyDown={(e) => preventDecimalKeyDown(e)}
                onChange={(e) =>
                  onChangeResto({
                    ...resto,
                    deliveryBaseFeeXof: parseIntInput(e.target.value, 0, 0),
                  })
                }
                className="w-full px-3 py-1.5 rounded-lg border border-[var(--rm-border-input)] bg-[var(--rm-surface)] text-[var(--rm-ink)] text-xs tabular-nums"
              />
            </div>
            <div>
              <label className="block text-[11px] font-semibold text-[var(--rm-ink)] mb-1">
                {t('deliverySettings.perKmLabel')}
              </label>
              <input
                type="number"
                inputMode="numeric"
                min={0}
                step={1}
                data-testid="settings-delivery-per-km-input"
                value={resto.deliveryPerKmXof ?? 300}
                onKeyDown={(e) => preventDecimalKeyDown(e)}
                onChange={(e) =>
                  onChangeResto({
                    ...resto,
                    deliveryPerKmXof: parseIntInput(e.target.value, 0, 0),
                  })
                }
                className="w-full px-3 py-1.5 rounded-lg border border-[var(--rm-border-input)] bg-[var(--rm-surface)] text-[var(--rm-ink)] text-xs tabular-nums"
              />
            </div>
            <div>
              <label className="block text-[11px] font-semibold text-[var(--rm-ink)] mb-1">
                {t('deliverySettings.maxKmLabel')}
              </label>
              <input
                type="number"
                min={1}
                max={200}
                step={0.5}
                data-testid="settings-delivery-max-km-input"
                value={resto.deliveryMaxKm ?? 25}
                onChange={(e) =>
                  onChangeResto({
                    ...resto,
                    deliveryMaxKm: Math.max(1, Number(e.target.value) || 1),
                  })
                }
                className="w-full px-3 py-1.5 rounded-lg border border-[var(--rm-border-input)] bg-[var(--rm-surface)] text-[var(--rm-ink)] text-xs tabular-nums"
              />
            </div>
          </div>
        </div>

        <div className="space-y-2">
          <div className="flex items-center justify-between">
            <span className="text-xs font-semibold text-[var(--rm-ink)]">
              {t('deliverySettings.fallbackZonesTitle')}
            </span>
            <button
              type="button"
              onClick={() => {
                const nextZone: DeliveryZone = {
                  id: `zone_${Date.now()}`,
                  name: t('deliverySettings.defaultZoneName'),
                  feeXof: 1500,
                  minOrderXof: 5000,
                };
                onChangeResto({
                  ...resto,
                  deliveryZones: [...(resto.deliveryZones || []), nextZone],
                });
              }}
              className="inline-flex items-center gap-1 text-xs font-semibold text-[#1F6F5C] dark:text-[#56C0A6] hover:underline cursor-pointer"
            >
              <Plus className="w-3 h-3" />
              <span>{t('deliverySettings.addZoneBtn')}</span>
            </button>
          </div>
          {(resto.deliveryZones || []).map((z, idx) => (
            <div key={z.id} className="grid grid-cols-12 gap-2 items-center">
              <input
                type="text"
                value={z.name}
                onChange={(e) =>
                  onChangeResto({
                    ...resto,
                    deliveryZones: (resto.deliveryZones || []).map((row, i) =>
                      i === idx ? { ...row, name: e.target.value } : row,
                    ),
                  })
                }
                placeholder={t('deliverySettings.zoneNamePlaceholder')}
                className="col-span-5 px-2.5 py-1.5 rounded-lg border border-[var(--rm-border-input)] bg-[var(--rm-surface)] text-[var(--rm-ink)] text-xs"
              />
              <input
                type="number"
                inputMode="numeric"
                step={1}
                min={0}
                value={z.feeXof}
                onKeyDown={(e) => preventDecimalKeyDown(e)}
                onChange={(e) =>
                  onChangeResto({
                    ...resto,
                    deliveryZones: (resto.deliveryZones || []).map((row, i) =>
                      i === idx
                        ? { ...row, feeXof: parseIntInput(e.target.value, 0, 0) }
                        : row,
                    ),
                  })
                }
                placeholder={t('deliverySettings.zoneFeePlaceholder')}
                className="col-span-3 px-2.5 py-1.5 rounded-lg border border-[var(--rm-border-input)] bg-[var(--rm-surface)] text-[var(--rm-ink)] text-xs tabular-nums"
              />
              <input
                type="number"
                inputMode="numeric"
                step={1}
                min={0}
                value={z.minOrderXof}
                onKeyDown={(e) => preventDecimalKeyDown(e)}
                onChange={(e) =>
                  onChangeResto({
                    ...resto,
                    deliveryZones: (resto.deliveryZones || []).map((row, i) =>
                      i === idx
                        ? {
                            ...row,
                            minOrderXof: parseIntInput(e.target.value, 0, 0),
                          }
                        : row,
                    ),
                  })
                }
                placeholder={t('deliverySettings.zoneMinPlaceholder')}
                className="col-span-3 px-2.5 py-1.5 rounded-lg border border-[var(--rm-border-input)] bg-[var(--rm-surface)] text-[var(--rm-ink)] text-xs tabular-nums"
              />
              <button
                type="button"
                onClick={() =>
                  onChangeResto({
                    ...resto,
                    deliveryZones: (resto.deliveryZones || []).filter(
                      (_, i) => i !== idx,
                    ),
                  })
                }
                className="col-span-1 p-1.5 text-[#C24B4B] cursor-pointer"
                aria-label={t('deliverySettings.deleteZoneAria')}
              >
                <Trash2 className="w-3.5 h-3.5" />
              </button>
            </div>
          ))}
        </div>

        <div className="space-y-2">
          <span className="block text-xs font-semibold text-[var(--rm-ink)]">
            {t('deliverySettings.pickupSlotsTitle')}
          </span>
          <div className="flex flex-wrap gap-1.5">
            {(resto.pickupSlots || []).map((slot, idx) => (
              <span
                key={`${slot}-${idx}`}
                className="inline-flex items-center gap-1.5 px-2.5 py-1 rounded-lg bg-[var(--rm-surface-muted)] border border-[var(--rm-border)] text-xs text-[var(--rm-ink)]"
              >
                <span>{slot}</span>
                <button
                  type="button"
                  onClick={() =>
                    onChangeResto({
                      ...resto,
                      pickupSlots: (resto.pickupSlots || []).filter(
                        (_, i) => i !== idx,
                      ),
                    })
                  }
                  className="text-[#C24B4B] cursor-pointer"
                  aria-label={t('deliverySettings.removeSlotAria')}
                >
                  ×
                </button>
              </span>
            ))}
          </div>
          <div className="flex gap-2">
            <input
              type="text"
              placeholder={t('deliverySettings.slotPlaceholder')}
              value={newPickupSlot}
              onChange={(e) => setNewPickupSlot(e.target.value)}
              className="flex-1 px-3 py-1.5 rounded-lg border border-[var(--rm-border-input)] bg-[var(--rm-surface)] text-[var(--rm-ink)] text-xs"
            />
            <button
              type="button"
              onClick={() => {
                const trimmed = newPickupSlot.trim();
                if (!trimmed) return;
                onChangeResto({
                  ...resto,
                  pickupSlots: [...(resto.pickupSlots || []), trimmed],
                });
                setNewPickupSlot('');
              }}
              className="px-3 py-1.5 rounded-lg border border-[var(--rm-border)] text-xs font-semibold text-[var(--rm-ink)] cursor-pointer"
            >
              {t('deliverySettings.addSlotBtn')}
            </button>
          </div>
        </div>
      </div>

      {/* Loyalty Program Section */}
      <div className="pt-4 border-t border-[var(--rm-border)] space-y-3">
        <div className="flex items-center justify-between gap-2">
          <div className="flex items-center gap-2">
            <Gift className="w-4 h-4 text-[#2E8A73] dark:text-[#56C0A6]" />
            <div>
              <h3 className="text-sm font-bold text-[var(--rm-ink)]">
                {t('deliverySettings.loyaltyTitle')}
              </h3>
              <p className="text-xs text-[var(--rm-ink-muted)]">
                {t('deliverySettings.loyaltySubtitle')}
              </p>
            </div>
          </div>
          <label className="inline-flex items-center gap-2 text-xs font-semibold text-[var(--rm-ink)] cursor-pointer">
            <input
              type="checkbox"
              checked={resto.loyaltyEnabled ?? true}
              onChange={(e) =>
                onChangeResto({ ...resto, loyaltyEnabled: e.target.checked })
              }
            />
            <span>{t('deliverySettings.loyaltyActive')}</span>
          </label>
        </div>
        <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
          <div>
            <label className="block text-[11px] font-semibold text-[var(--rm-ink)] mb-1">
              {t('deliverySettings.loyaltyPointsLabel')}
            </label>
            <input
              type="number"
              inputMode="numeric"
              step={1}
              min={0}
              max={200}
              value={resto.loyaltyPointsPer1000Xof ?? 10}
              onKeyDown={(e) => preventDecimalKeyDown(e)}
              onChange={(e) =>
                onChangeResto({
                  ...resto,
                  loyaltyPointsPer1000Xof: parseIntInput(
                    e.target.value,
                    0,
                    0,
                    200,
                  ),
                })
              }
              className="w-full px-3 py-2 rounded-lg border border-[var(--rm-border-input)] bg-[var(--rm-surface)] text-[var(--rm-ink)] text-xs tabular-nums"
            />
          </div>
          <div>
            <label className="block text-[11px] font-semibold text-[var(--rm-ink)] mb-1">
              {t('deliverySettings.loyaltyValueLabel')}
            </label>
            <input
              type="number"
              inputMode="numeric"
              step={1}
              min={1}
              max={1000}
              value={resto.loyaltyXofPerPoint ?? 25}
              onKeyDown={(e) => preventDecimalKeyDown(e)}
              onChange={(e) =>
                onChangeResto({
                  ...resto,
                  loyaltyXofPerPoint: parseIntInput(e.target.value, 1, 1, 1000),
                })
              }
              className="w-full px-3 py-2 rounded-lg border border-[var(--rm-border-input)] bg-[var(--rm-surface)] text-[var(--rm-ink)] text-xs tabular-nums"
            />
          </div>
        </div>
      </div>
    </>
  );
}
