import React, { useState } from 'react';
import { Trash2 } from 'lucide-react';
import { useTranslation } from 'react-i18next';
import { apiFetch } from '../../services/api';
import { ConfirmDialog } from '../../components/ConfirmDialog';
import { useToast } from '../../components/Toast';
import { parseIntInput, preventDecimalKeyDown } from '../../utils/format';
import type { MenuCategory, Promotion } from '../../types';

interface MenuPromotionsTabProps {
  promotions: Promotion[];
  categories: MenuCategory[];
  showPromoForm: boolean;
  onCloseForm: () => void;
  onReload: () => void;
  errorGenericText: string;
  canWrite: boolean;
}

export function MenuPromotionsTab({
  promotions,
  categories,
  showPromoForm,
  onCloseForm,
  onReload,
  errorGenericText,
  canWrite,
}: MenuPromotionsTabProps) {
  const { t } = useTranslation();
  const { notify } = useToast();
  const [pendingDelete, setPendingDelete] = useState<Promotion | null>(null);
  const [deleting, setDeleting] = useState(false);
  const [promoForm, setPromoForm] = useState({
    name: '',
    promoType: 'HAPPY_HOUR' as 'HAPPY_HOUR' | 'PROMO_CODE',
    code: '',
    discountType: 'PERCENT' as 'PERCENT' | 'FIXED_XOF',
    discountValue: 20,
    minOrderXof: 0,
    startTime: '17:00',
    endTime: '20:00',
    categoryId: '',
    maxUses: '',
  });

  const handleCreatePromotion = async (e: React.FormEvent) => {
    e.preventDefault();
    try {
      await apiFetch('/api/restaurant/promotions', {
        method: 'POST',
        body: JSON.stringify({
          name: promoForm.name,
          promoType: promoForm.promoType,
          code: promoForm.promoType === 'PROMO_CODE' ? promoForm.code : undefined,
          discountType: promoForm.discountType,
          discountValue: promoForm.discountValue,
          minOrderXof: promoForm.minOrderXof,
          startTime: promoForm.startTime,
          endTime: promoForm.endTime,
          categoryId: promoForm.categoryId || null,
          maxUses: promoForm.maxUses ? Number(promoForm.maxUses) : null,
        }),
      });
      notify(t('menuPromotions.savedToast'), 'success');
      onCloseForm();
      setPromoForm({
        name: '',
        promoType: 'HAPPY_HOUR',
        code: '',
        discountType: 'PERCENT',
        discountValue: 20,
        minOrderXof: 0,
        startTime: '17:00',
        endTime: '20:00',
        categoryId: '',
        maxUses: '',
      });
      onReload();
    } catch (err) {
      notify(err instanceof Error ? err.message : errorGenericText, 'error');
    }
  };

  const togglePromoActive = async (p: Promotion) => {
    try {
      await apiFetch(`/api/restaurant/promotions/${p.id}`, {
        method: 'PATCH',
        body: JSON.stringify({ active: !p.active }),
      });
      onReload();
    } catch (err) {
      notify(err instanceof Error ? err.message : errorGenericText, 'error');
    }
  };

  const deletePromo = async (id: string) => {
    try {
      setDeleting(true);
      await apiFetch(`/api/restaurant/promotions/${id}`, { method: 'DELETE' });
      setPendingDelete(null);
      notify(t('menuPromotions.deletedToast'), 'info');
      onReload();
    } catch (err) {
      notify(err instanceof Error ? err.message : errorGenericText, 'error');
    } finally {
      setDeleting(false);
    }
  };

  return (
    <div className="space-y-5" data-testid="promotions-panel">
      {canWrite && showPromoForm && (
        <form
          onSubmit={handleCreatePromotion}
          className="bg-[var(--rm-surface)] rounded-xl border border-[var(--rm-border)] p-5 space-y-4"
        >
          <h2 className="text-sm font-bold text-[var(--rm-ink)]">
            {t('menuPromotions.formTitle')}
          </h2>
          <div className="grid grid-cols-1 sm:grid-cols-3 gap-3">
            <div>
              <label className="block text-xs font-semibold mb-1">
                {t('menuPromotions.labelRequired')}
              </label>
              <input
                required
                type="text"
                placeholder={t('menuPromotions.labelPlaceholder')}
                value={promoForm.name}
                onChange={(e) => setPromoForm({ ...promoForm, name: e.target.value })}
                className="w-full px-3 py-2 rounded-lg border border-[var(--rm-border-input)] bg-[var(--rm-surface)] text-sm"
              />
            </div>
            <div>
              <label className="block text-xs font-semibold mb-1">
                {t('menuPromotions.typeLabel')}
              </label>
              <select
                value={promoForm.promoType}
                onChange={(e) =>
                  setPromoForm({
                    ...promoForm,
                    promoType: e.target.value as 'HAPPY_HOUR' | 'PROMO_CODE',
                  })
                }
                className="w-full px-3 py-2 rounded-lg border border-[var(--rm-border-input)] bg-[var(--rm-surface)] text-sm"
              >
                <option value="HAPPY_HOUR">{t('menuPromotions.typeHappyHour')}</option>
                <option value="PROMO_CODE">{t('menuPromotions.typePromoCode')}</option>
              </select>
            </div>
            {promoForm.promoType === 'PROMO_CODE' ? (
              <div>
                <label className="block text-xs font-semibold mb-1">
                  {t('menuPromotions.codeRequired')}
                </label>
                <input
                  required
                  type="text"
                  placeholder={t('menuPromotions.codePlaceholder')}
                  value={promoForm.code}
                  onChange={(e) =>
                    setPromoForm({ ...promoForm, code: e.target.value.toUpperCase() })
                  }
                  className="w-full px-3 py-2 rounded-lg border border-[var(--rm-border-input)] bg-[var(--rm-surface)] text-sm font-mono uppercase"
                />
              </div>
            ) : (
              <div>
                <label className="block text-xs font-semibold mb-1">
                  {t('menuPromotions.targetCategory')}
                </label>
                <select
                  value={promoForm.categoryId}
                  onChange={(e) => setPromoForm({ ...promoForm, categoryId: e.target.value })}
                  className="w-full px-3 py-2 rounded-lg border border-[var(--rm-border-input)] bg-[var(--rm-surface)] text-sm"
                >
                  <option value="">{t('menuPromotions.allMenu')}</option>
                  {categories.map((c) => (
                    <option key={c.id} value={c.id}>
                      {c.name}
                    </option>
                  ))}
                </select>
              </div>
            )}
          </div>

          <div className="grid grid-cols-2 sm:grid-cols-3 lg:grid-cols-6 gap-3">
            <div>
              <label className="block text-xs font-semibold mb-1">
                {t('menuPromotions.discountMode')}
              </label>
              <select
                value={promoForm.discountType}
                onChange={(e) => {
                  const nextType = e.target.value as 'PERCENT' | 'FIXED_XOF';
                  setPromoForm({
                    ...promoForm,
                    discountType: nextType,
                    discountValue:
                      nextType === 'PERCENT'
                        ? Math.min(90, Math.max(1, promoForm.discountValue))
                        : promoForm.discountValue,
                  });
                }}
                className="w-full px-3 py-2 rounded-lg border border-[var(--rm-border-input)] bg-[var(--rm-surface)] text-xs"
              >
                <option value="PERCENT">{t('menuPromotions.modePercent')}</option>
                <option value="FIXED_XOF">{t('menuPromotions.modeFixed')}</option>
              </select>
            </div>
            <div>
              <label className="block text-xs font-semibold mb-1">
                {t('menuPromotions.valueRequired')}
              </label>
              <input
                required
                type="number"
                min={1}
                max={promoForm.discountType === 'PERCENT' ? 90 : undefined}
                step={1}
                inputMode="numeric"
                onKeyDown={(e) => preventDecimalKeyDown(e)}
                value={promoForm.discountValue}
                onChange={(e) =>
                  setPromoForm({
                    ...promoForm,
                    discountValue: parseIntInput(
                      e.target.value,
                      1,
                      1,
                      promoForm.discountType === 'PERCENT' ? 90 : undefined,
                    ),
                  })
                }
                className="w-full px-3 py-2 rounded-lg border border-[var(--rm-border-input)] bg-[var(--rm-surface)] text-xs tabular-nums"
              />
            </div>
            <div>
              <label className="block text-xs font-semibold mb-1">
                {t('menuPromotions.minOrderLabel')}
              </label>
              <input
                type="number"
                min={0}
                step={1}
                inputMode="numeric"
                onKeyDown={(e) => preventDecimalKeyDown(e)}
                value={promoForm.minOrderXof}
                onChange={(e) =>
                  setPromoForm({
                    ...promoForm,
                    minOrderXof: parseIntInput(e.target.value, 0, 0),
                  })
                }
                className="w-full px-3 py-2 rounded-lg border border-[var(--rm-border-input)] bg-[var(--rm-surface)] text-xs tabular-nums"
              />
            </div>
            <div>
              <label className="block text-xs font-semibold mb-1">
                {t('menuPromotions.maxUsesLabel')}
              </label>
              <input
                type="number"
                min={1}
                step={1}
                inputMode="numeric"
                placeholder={t('menuPromotions.unlimitedPlaceholder')}
                onKeyDown={(e) => preventDecimalKeyDown(e)}
                value={promoForm.maxUses}
                onChange={(e) =>
                  setPromoForm({
                    ...promoForm,
                    maxUses: e.target.value
                      ? String(parseIntInput(e.target.value, 1, 1))
                      : '',
                  })
                }
                className="w-full px-3 py-2 rounded-lg border border-[var(--rm-border-input)] bg-[var(--rm-surface)] text-xs tabular-nums"
              />
            </div>
            <div>
              <label className="block text-xs font-semibold mb-1">
                {t('menuPromotions.startLabel')}
              </label>
              <input
                type="time"
                value={promoForm.startTime}
                onChange={(e) => setPromoForm({ ...promoForm, startTime: e.target.value })}
                className="w-full px-3 py-2 rounded-lg border border-[var(--rm-border-input)] bg-[var(--rm-surface)] text-xs"
              />
            </div>
            <div>
              <label className="block text-xs font-semibold mb-1">
                {t('menuPromotions.endLabel')}
              </label>
              <input
                type="time"
                value={promoForm.endTime}
                onChange={(e) => setPromoForm({ ...promoForm, endTime: e.target.value })}
                className="w-full px-3 py-2 rounded-lg border border-[var(--rm-border-input)] bg-[var(--rm-surface)] text-xs"
              />
            </div>
          </div>
          <div className="flex flex-wrap items-center justify-end gap-2">
            <button
              type="button"
              onClick={() => {
                setPromoForm({
                  name: '',
                  promoType: 'HAPPY_HOUR',
                  code: '',
                  discountType: 'PERCENT',
                  discountValue: 20,
                  minOrderXof: 0,
                  startTime: '17:00',
                  endTime: '20:00',
                  categoryId: '',
                  maxUses: '',
                });
                onCloseForm();
              }}
              className="px-3.5 py-2 rounded-lg border border-[var(--rm-border)] bg-[var(--rm-surface)] text-xs font-medium text-[var(--rm-ink-muted)] hover:text-[var(--rm-ink)] hover:bg-[var(--rm-surface-hover)] cursor-pointer transition-colors whitespace-nowrap"
            >
              {t('menuPromotions.cancel')}
            </button>
            <button
              type="submit"
              className="px-4 py-2 rounded-lg bg-[#1F6F5C] text-white text-xs font-bold cursor-pointer"
            >
              {t('menuPromotions.createBtn')}
            </button>
          </div>
        </form>
      )}

      <div className="bg-[var(--rm-surface)] rounded-xl border border-[var(--rm-border)] divide-y divide-[var(--rm-border-subtle)]">
        {promotions.length === 0 ? (
          <p className="p-6 text-center text-xs text-[var(--rm-ink-muted)]">
            {t('menuPromotions.emptyList')}
          </p>
        ) : (
          promotions.map((p) => (
            <div
              key={p.id}
              className="p-4 flex flex-wrap items-center justify-between gap-3 text-xs"
            >
              <div>
                <p className="font-bold text-sm text-[var(--rm-ink)]">
                  {p.name}{' '}
                  {p.code && (
                    <span className="ml-1.5 font-mono px-2 py-0.5 rounded bg-[#1F6F5C]/15 text-[#1F6F5C] dark:text-[#56C0A6] text-xs">
                      {p.code}
                    </span>
                  )}
                </p>
                <p className="text-[var(--rm-ink-muted)] mt-0.5">
                  {p.promoType === 'HAPPY_HOUR'
                    ? t('menuPromotions.happyHourSummary', { start: p.startTime, end: p.endTime })
                    : t('menuPromotions.promoCodeSummary', { count: p.usesCount })}{' '}
                  · {t('menuPromotions.discountLabel')}{' '}
                  <strong>
                    -{p.discountValue}
                    {p.discountType === 'PERCENT' ? '%' : ' FCFA'}
                  </strong>
                </p>
              </div>
              {canWrite && (
              <div className="flex items-center gap-2">
                <button
                  type="button"
                  onClick={() => void togglePromoActive(p)}
                  className={`px-2.5 py-1 rounded-lg text-xs font-semibold cursor-pointer ${
                    p.active
                      ? 'bg-[#2E8A73]/15 text-[#2E8A73] dark:text-[#56C0A6]'
                      : 'border border-[var(--rm-border)] text-[var(--rm-ink-muted)]'
                  }`}
                >
                  {p.active ? t('menuPromotions.active') : t('menuPromotions.paused')}
                </button>
                <button
                  type="button"
                  onClick={() => setPendingDelete(p)}
                  className="p-1.5 text-[#C24B4B] cursor-pointer"
                  aria-label={t('menuPromotions.deleteAria', { name: p.name })}
                >
                  <Trash2 className="w-3.5 h-3.5" />
                </button>
              </div>
              )}
            </div>
          ))
        )}
      </div>
      <ConfirmDialog
        open={pendingDelete !== null}
        busy={deleting}
        title={t('menuPromotions.deleteTitle')}
        description={t('menuPromotions.deleteDesc', { name: pendingDelete?.name || '' })}
        confirmLabel={t('menuPromotions.deleteConfirm')}
        onCancel={() => {
          if (!deleting) setPendingDelete(null);
        }}
        onConfirm={() => {
          if (pendingDelete) void deletePromo(pendingDelete.id);
        }}
      />
    </div>
  );
}
