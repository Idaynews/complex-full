import React, { useMemo, useState } from 'react';
import { useTranslation } from 'react-i18next';
import {
  CheckCircle2,
  Clock,
  Coins,
  CreditCard,
  Pencil,
  Plus,
  RefreshCw,
  Truck,
  UserCheck,
  Wallet,
} from 'lucide-react';
import { apiFetch } from '../../../services/api';
import { useToast } from '../../../components/Toast';
import {
  formatDateFr,
  formatFcfa,
  getPaymentMethodLabel,
  getRoleLabel,
  parseIntInput,
  parseSignedIntInput,
  preventDecimalKeyDown,
} from '../../../utils/format';
import type {
  CustomerCreditTransaction,
  CustomerProfile,
  PayrollEntry,
  Role,
  Supplier,
  SupplierPayment,
  TreasuryAccount,
} from '../../../types';
import {
  PAYMENT_METHOD_OPTIONS,
  inferPaymentMethodFromWallet,
  type ManagementSectionKey,
} from '../managementTypes';

export interface UnpaidPoRow {
  id: string;
  poNumber: string;
  supplierId: string | null;
  supplierName: string;
  totalCostXof: number;
  paidAmountXof: number;
  remainingXof: number;
  dueDate: string | null;
  receivedAt: string | null;
}

export interface StaffCompensationRow {
  id: string;
  userId: string;
  fullName: string;
  role: Role;
  status: string;
  employmentType: 'MONTHLY' | 'SALARIED' | 'HOURLY' | 'HYBRID';
  baseSalaryXof: number;
  hourlyRateXof: number;
  defaultBonusXof: number;
}

export function ManagementPayrollSection({
  periodMonth,
  onChangePeriodMonth,
  entries,
  staffCompensation,
  accounts,
  canManageStaff,
  canWriteFinance,
  onReload,
}: {
  periodMonth: string;
  onChangePeriodMonth: (m: string) => void;
  entries: PayrollEntry[];
  staffCompensation: StaffCompensationRow[];
  accounts: TreasuryAccount[];
  canManageStaff: boolean;
  canWriteFinance: boolean;
  onReload: () => void;
}) {
  const { t } = useTranslation();
  const { notify } = useToast();
  const activeAccounts = useMemo(() => accounts.filter((a) => a.active), [accounts]);
  const [generating, setGenerating] = useState(false);
  const [compEdits, setCompEdits] = useState<Record<string, Partial<StaffCompensationRow>>>({});
  const [payingEntry, setPayingEntry] = useState<PayrollEntry | null>(null);
  const [payWalletId, setPayWalletId] = useState(activeAccounts[0]?.id || '');
  const [payMethod, setPayMethod] = useState(inferPaymentMethodFromWallet(activeAccounts[0]));
  const [editingSlip, setEditingSlip] = useState<PayrollEntry | null>(null);
  const [slipForm, setSlipForm] = useState({
    bonusXof: 0,
    advanceDeductionXof: 0,
    otherDeductionXof: 0,
    status: 'DRAFT' as 'DRAFT' | 'APPROVED',
    notes: '',
  });

  const handleGenerate = async () => {
    setGenerating(true);
    try {
      const res = await apiFetch<{ generatedCount: number }>(
        '/api/restaurant/management/payroll/generate',
        {
          method: 'POST',
          body: JSON.stringify({ periodMonth }),
        },
      );
      notify(t('mgmtPayroll.toastGenerated', { count: res.generatedCount }), 'success');
      onReload();
    } catch (err) {
      notify(err instanceof Error ? err.message : t('mgmtPayroll.errGenerate'), 'error');
    } finally {
      setGenerating(false);
    }
  };

  const handleSaveComp = async (m: StaffCompensationRow) => {
    const patch = compEdits[m.id] || {};
    const rawType = patch.employmentType ?? m.employmentType;
    const normalizedType = rawType === 'MONTHLY' ? 'SALARIED' : rawType;
    try {
      await apiFetch(`/api/restaurant/staff/${m.id}`, {
        method: 'PATCH',
        body: JSON.stringify({
          employmentType: normalizedType,
          baseSalaryXof: patch.baseSalaryXof ?? m.baseSalaryXof,
          hourlyRateXof: patch.hourlyRateXof ?? m.hourlyRateXof,
          defaultBonusXof: patch.defaultBonusXof ?? m.defaultBonusXof,
        }),
      });
      notify(t('mgmtPayroll.toastCompSaved', { name: m.fullName }), 'success');
      setCompEdits((prev) => {
        const next = { ...prev };
        delete next[m.id];
        return next;
      });
      onReload();
    } catch (err) {
      notify(err instanceof Error ? err.message : t('mgmtPayroll.errCompSave'), 'error');
    }
  };

  const handleUpdateSlip = async (
    entry: PayrollEntry,
    patch: {
      bonusXof?: number;
      advanceDeductionXof?: number;
      otherDeductionXof?: number;
      status?: 'DRAFT' | 'APPROVED';
      notes?: string;
    },
  ) => {
    try {
      await apiFetch(`/api/restaurant/management/payroll/${entry.id}`, {
        method: 'PATCH',
        body: JSON.stringify(patch),
      });
      notify(t('mgmtPayroll.toastSlipUpdated'), 'success');
      setEditingSlip(null);
      onReload();
    } catch (err) {
      notify(err instanceof Error ? err.message : t('mgmtPayroll.errSlipUpdate'), 'error');
    }
  };

  const handlePayEntry = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!payingEntry) return;
    try {
      await apiFetch(`/api/restaurant/management/payroll/${payingEntry.id}/pay`, {
        method: 'POST',
        body: JSON.stringify({
          treasuryAccountId: payWalletId || activeAccounts[0]?.id || null,
          paymentMethod: payMethod || 'CASH',
        }),
      });
      notify(t('mgmtPayroll.toastPaid', { name: payingEntry.staffName }), 'success');
      setPayingEntry(null);
      onReload();
    } catch (err) {
      notify(err instanceof Error ? err.message : t('mgmtPayroll.errPay'), 'error');
    }
  };

  const totalNet = entries.reduce((s, e) => s + e.netAmountXof, 0);
  const totalPaid = entries.filter((e) => e.status === 'PAID').reduce((s, e) => s + e.netAmountXof, 0);
  const totalHours = entries.reduce((s, e) => s + e.workedHours, 0);
  const canEditSlips = canManageStaff || canWriteFinance;

  return (
    <div className="space-y-5" data-testid="mgmt-section-payroll">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div>
          <h2 className="text-base font-bold text-[var(--rm-ink)]">
            {t('mgmtPayroll.title')}
          </h2>
          <p className="text-xs text-[var(--rm-ink-muted)]">
            {t('mgmtPayroll.subtitle')}
          </p>
        </div>
        <div className="flex flex-wrap items-center gap-2">
          <input
            type="month"
            value={periodMonth}
            onChange={(e) => onChangePeriodMonth(e.target.value)}
            className="px-3 py-2 rounded-lg border border-[var(--rm-border-input)] bg-[var(--rm-surface)] text-xs font-semibold text-[var(--rm-ink)]"
          />
          {canEditSlips && (
            <button
              type="button"
              disabled={generating}
              onClick={() => void handleGenerate()}
              className="inline-flex items-center gap-1.5 px-4 py-2 rounded-lg bg-[#1F6F5C] text-white text-xs font-semibold disabled:opacity-50 cursor-pointer"
            >
              <RefreshCw className={`w-3.5 h-3.5 ${generating ? 'animate-spin' : ''}`} />
              <span>{t('mgmtPayroll.computePayroll')}</span>
            </button>
          )}
        </div>
      </div>

      <div className="grid grid-cols-1 sm:grid-cols-3 gap-4">
        <div className="rounded-xl border border-[var(--rm-border)] bg-[var(--rm-surface)] p-4">
          <p className="text-xs text-[var(--rm-ink-muted)]">{t('mgmtPayroll.kpiHours', { period: periodMonth })}</p>
          <p className="mt-1 text-xl font-bold text-[var(--rm-ink)] tabular-nums">
            {totalHours.toFixed(1)} h
          </p>
        </div>
        <div className="rounded-xl border border-[var(--rm-border)] bg-[var(--rm-surface)] p-4">
          <p className="text-xs text-[var(--rm-ink-muted)]">{t('mgmtPayroll.kpiNetMass')}</p>
          <p className="mt-1 text-xl font-bold text-[var(--rm-ink)] tabular-nums">
            {formatFcfa(totalNet)}
          </p>
        </div>
        <div className="rounded-xl border border-[var(--rm-border)] bg-[var(--rm-surface)] p-4">
          <p className="text-xs text-[var(--rm-ink-muted)]">{t('mgmtPayroll.kpiAlreadyPaid')}</p>
          <p className="mt-1 text-xl font-bold text-[#2E8A73] dark:text-[#56C0A6] tabular-nums">
            {formatFcfa(totalPaid)}
          </p>
        </div>
      </div>

      {editingSlip && canEditSlips && (
        <form
          onSubmit={(e) => {
            e.preventDefault();
            void handleUpdateSlip(editingSlip, slipForm);
          }}
          className="rounded-xl border border-[#1F6F5C]/60 bg-[var(--rm-surface)] p-5 grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-6 gap-3 items-end"
        >
          <div>
            <p className="text-[11px] font-semibold text-[var(--rm-ink-muted)]">{t('mgmtPayroll.adjustSlipTitle')}</p>
            <p className="text-xs font-bold text-[var(--rm-ink)]">{editingSlip.staffName}</p>
            <p className="text-[11px] text-[var(--rm-ink-muted)] tabular-nums">
              {t('mgmtPayroll.basePlusHours', { amount: formatFcfa(editingSlip.baseAmountXof + editingSlip.hoursAmountXof) })}
            </p>
          </div>
          <label className="text-xs font-semibold text-[var(--rm-ink)]">
            {t('mgmtPayroll.bonusXof')}
            <input
              type="number"
              inputMode="numeric"
              step={1}
              min={0}
              value={slipForm.bonusXof}
              onKeyDown={(e) => preventDecimalKeyDown(e)}
              onChange={(e) =>
                setSlipForm({ ...slipForm, bonusXof: parseIntInput(e.target.value, 0, 0) })
              }
              className="mt-1 w-full px-3 py-2 rounded-lg border border-[var(--rm-border-input)] bg-[var(--rm-surface)] text-sm"
            />
          </label>
          <label className="text-xs font-semibold text-[var(--rm-ink)]">
            {t('mgmtPayroll.advanceDeduction')}
            <input
              type="number"
              inputMode="numeric"
              step={1}
              min={0}
              value={slipForm.advanceDeductionXof}
              onKeyDown={(e) => preventDecimalKeyDown(e)}
              onChange={(e) =>
                setSlipForm({
                  ...slipForm,
                  advanceDeductionXof: parseIntInput(e.target.value, 0, 0),
                })
              }
              className="mt-1 w-full px-3 py-2 rounded-lg border border-[var(--rm-border-input)] bg-[var(--rm-surface)] text-sm"
            />
          </label>
          <label className="text-xs font-semibold text-[var(--rm-ink)]">
            {t('mgmtPayroll.otherDeduction')}
            <input
              type="number"
              inputMode="numeric"
              step={1}
              min={0}
              value={slipForm.otherDeductionXof}
              onKeyDown={(e) => preventDecimalKeyDown(e)}
              onChange={(e) =>
                setSlipForm({
                  ...slipForm,
                  otherDeductionXof: parseIntInput(e.target.value, 0, 0),
                })
              }
              className="mt-1 w-full px-3 py-2 rounded-lg border border-[var(--rm-border-input)] bg-[var(--rm-surface)] text-sm"
            />
          </label>
          <label className="text-xs font-semibold text-[var(--rm-ink)]">
            {t('mgmtPayroll.status')}
            <select
              value={slipForm.status}
              onChange={(e) =>
                setSlipForm({ ...slipForm, status: e.target.value as 'DRAFT' | 'APPROVED' })
              }
              className="mt-1 w-full px-3 py-2 rounded-lg border border-[var(--rm-border-input)] bg-[var(--rm-surface)] text-sm"
            >
              <option value="DRAFT">{t('mgmtPayroll.statusDraft')}</option>
              <option value="APPROVED">{t('mgmtPayroll.statusApproved')}</option>
            </select>
          </label>
          <div className="flex gap-2">
            <button
              type="button"
              onClick={() => setEditingSlip(null)}
              className="px-3 py-2 rounded-lg border border-[var(--rm-border)] text-xs font-semibold cursor-pointer"
            >
              {t('mgmtPayroll.cancel')}
            </button>
            <button
              type="submit"
              className="flex-1 px-4 py-2 rounded-lg bg-[#1F6F5C] text-white text-xs font-semibold cursor-pointer"
            >
              {t('mgmtPayroll.save')}
            </button>
          </div>
          <label className="sm:col-span-2 lg:col-span-6 text-xs font-semibold text-[var(--rm-ink)]">
            {t('mgmtPayroll.slipNote')}
            <input
              value={slipForm.notes}
              onChange={(e) => setSlipForm({ ...slipForm, notes: e.target.value })}
              placeholder={t('mgmtPayroll.slipNotePlaceholder')}
              className="mt-1 w-full px-3 py-2 rounded-lg border border-[var(--rm-border-input)] bg-[var(--rm-surface)] text-sm"
            />
          </label>
        </form>
      )}

      {payingEntry && canWriteFinance && (
        <form
          onSubmit={(e) => void handlePayEntry(e)}
          className="rounded-xl border border-[#2E8A73]/60 bg-[var(--rm-surface)] p-5 grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-5 gap-3 items-end"
        >
          <div>
            <p className="text-[11px] font-semibold text-[var(--rm-ink-muted)]">{t('mgmtPayroll.paySalaryTitle')}</p>
            <p className="text-sm font-bold text-[var(--rm-ink)]">{payingEntry.staffName}</p>
            <p className="text-xs font-bold text-[#2E8A73] dark:text-[#56C0A6] tabular-nums">
              {t('mgmtPayroll.netLabel', { amount: formatFcfa(payingEntry.netAmountXof) })}
            </p>
          </div>
          <label className="sm:col-span-2 text-xs font-semibold text-[var(--rm-ink)]">
            {t('mgmtPayroll.debitWallet')}
            <select
              value={payWalletId}
              onChange={(e) => {
                const nextId = e.target.value;
                const wallet = activeAccounts.find((a) => a.id === nextId);
                setPayWalletId(nextId);
                setPayMethod(inferPaymentMethodFromWallet(wallet));
              }}
              className="mt-1 w-full px-3 py-2 rounded-lg border border-[var(--rm-border-input)] bg-[var(--rm-surface)] text-sm"
            >
              {activeAccounts.map((a) => (
                <option key={a.id} value={a.id}>
                  {a.label} ({formatFcfa(a.balanceXof)})
                </option>
              ))}
            </select>
          </label>
          <label className="text-xs font-semibold text-[var(--rm-ink)]">
            {t('mgmtPayroll.paymentMethod')}
            <select
              value={payMethod}
              onChange={(e) => setPayMethod(e.target.value)}
              className="mt-1 w-full px-3 py-2 rounded-lg border border-[var(--rm-border-input)] bg-[var(--rm-surface)] text-sm"
            >
              {PAYMENT_METHOD_OPTIONS.map((m) => (
                <option key={m.value} value={m.value}>
                  {m.label}
                </option>
              ))}
            </select>
          </label>
          <div className="flex gap-2">
            <button
              type="button"
              onClick={() => setPayingEntry(null)}
              className="px-3 py-2 rounded-lg border border-[var(--rm-border)] text-xs font-semibold cursor-pointer"
            >
              {t('mgmtPayroll.cancel')}
            </button>
            <button
              type="submit"
              className="flex-1 px-4 py-2 rounded-lg bg-[#2E8A73] text-white text-xs font-semibold cursor-pointer"
            >
              {t('mgmtPayroll.paySubmit')}
            </button>
          </div>
        </form>
      )}

      {/* Monthly payroll slips */}
      <div className="rounded-xl border border-[var(--rm-border)] bg-[var(--rm-surface)] overflow-hidden">
        <div className="px-5 py-3 border-b border-[var(--rm-border)] text-xs font-bold text-[var(--rm-ink)]">
          {t('mgmtPayroll.slipsCardTitle', { period: periodMonth })}
        </div>
        <div className="overflow-x-auto">
          <table className="w-full text-left text-xs">
            <thead className="bg-[var(--rm-surface-muted)] text-[var(--rm-ink-muted)]">
              <tr>
                <th className="px-4 py-2.5">{t('mgmtPayroll.colStaff')}</th>
                <th className="px-4 py-2.5 text-right">{t('mgmtPayroll.colHours')}</th>
                <th className="px-4 py-2.5 text-right">{t('mgmtPayroll.colBaseHours')}</th>
                <th className="px-4 py-2.5 text-right">{t('mgmtPayroll.colBonus')}</th>
                <th className="px-4 py-2.5 text-right">{t('mgmtPayroll.colDeductions')}</th>
                <th className="px-4 py-2.5 text-right">{t('mgmtPayroll.colNetDue')}</th>
                <th className="px-4 py-2.5">{t('mgmtPayroll.colStatus')}</th>
                <th className="px-4 py-2.5 text-right">{t('mgmtPayroll.colActions')}</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-[var(--rm-border-subtle)] tabular-nums">
              {entries.length === 0 ? (
                <tr>
                  <td colSpan={8} className="px-4 py-8 text-center text-[var(--rm-ink-muted)]">
                    {t('mgmtPayroll.emptySlips', { period: periodMonth })}
                  </td>
                </tr>
              ) : (
                entries.map((entry) => (
                  <tr key={entry.id}>
                    <td className="px-4 py-2.5">
                      <span className="font-semibold text-[var(--rm-ink)]">{entry.staffName}</span>
                      <span className="block text-[11px] text-[var(--rm-ink-muted)]">{getRoleLabel(entry.role)}</span>
                    </td>
                    <td className="px-4 py-2.5 text-right">{entry.workedHours.toFixed(1)} h</td>
                    <td className="px-4 py-2.5 text-right">
                      {formatFcfa(entry.baseAmountXof + entry.hoursAmountXof)}
                    </td>
                    <td className="px-4 py-2.5 text-right text-[#2E8A73] dark:text-[#56C0A6]">
                      +{formatFcfa(entry.bonusXof)}
                    </td>
                    <td className="px-4 py-2.5 text-right text-[#C24B4B]">
                      -{formatFcfa(entry.advanceDeductionXof + entry.otherDeductionXof)}
                    </td>
                    <td className="px-4 py-2.5 text-right font-bold text-[var(--rm-ink)]">
                      {formatFcfa(entry.netAmountXof)}
                    </td>
                    <td className="px-4 py-2.5">
                      {entry.status === 'PAID' ? (
                        <span className="inline-flex items-center gap-1 font-semibold text-[#2E8A73] dark:text-[#56C0A6]">
                          <CheckCircle2 className="w-3.5 h-3.5" />
                          <span>{t('mgmtPayroll.paidWithMethod', { method: getPaymentMethodLabel(entry.paymentMethod) })}</span>
                        </span>
                      ) : entry.status === 'APPROVED' ? (
                        <span className="font-semibold text-[#1F6F5C] dark:text-[#56C0A6]">{t('mgmtPayroll.statusApproved')}</span>
                      ) : (
                        <span className="inline-flex items-center gap-1 text-[var(--rm-ink-muted)]">
                          <Clock className="w-3.5 h-3.5" />
                          <span>{t('mgmtPayroll.statusDraft')}</span>
                        </span>
                      )}
                    </td>
                    <td className="px-4 py-2.5 text-right space-x-2 whitespace-nowrap">
                      {entry.status !== 'PAID' && canEditSlips && (
                        <button
                          type="button"
                          onClick={() => {
                            setEditingSlip(entry);
                            setSlipForm({
                              bonusXof: entry.bonusXof,
                              advanceDeductionXof: entry.advanceDeductionXof,
                              otherDeductionXof: entry.otherDeductionXof,
                              status: entry.status === 'APPROVED' ? 'APPROVED' : 'DRAFT',
                              notes: entry.notes || '',
                            });
                          }}
                          className="inline-flex items-center text-[var(--rm-ink-muted)] hover:text-[#1F6F5C] cursor-pointer"
                          aria-label={t('mgmtPayroll.editSlipAria', { name: entry.staffName })}
                        >
                          <Pencil className="w-3.5 h-3.5" />
                        </button>
                      )}
                      {entry.status === 'DRAFT' && canEditSlips && (
                        <button
                          type="button"
                          onClick={() => void handleUpdateSlip(entry, { status: 'APPROVED' })}
                          className="px-2.5 py-1 rounded-md border border-[var(--rm-border)] text-[11px] font-semibold hover:border-[#1F6F5C] cursor-pointer"
                        >
                          {t('mgmtPayroll.approve')}
                        </button>
                      )}
                      {entry.status !== 'PAID' && canWriteFinance && entry.netAmountXof > 0 && (
                        <button
                          type="button"
                          onClick={() => {
                            const defaultWallet = activeAccounts[0];
                            setPayingEntry(entry);
                            setPayWalletId(defaultWallet?.id || '');
                            setPayMethod(inferPaymentMethodFromWallet(defaultWallet));
                          }}
                          className="px-2.5 py-1 rounded-md bg-[#2E8A73] text-white text-[11px] font-semibold cursor-pointer"
                        >
                          {t('mgmtPayroll.pay')}
                        </button>
                      )}
                    </td>
                  </tr>
                ))
              )}
            </tbody>
          </table>
        </div>
      </div>

      {/* Staff Compensation Matrix */}
      <div className="rounded-xl border border-[var(--rm-border)] bg-[var(--rm-surface)] overflow-hidden">
        <div className="px-5 py-3 border-b border-[var(--rm-border)] text-xs font-bold text-[var(--rm-ink)]">
          {t('mgmtPayroll.matrixTitle', { count: staffCompensation.length })}
        </div>
        <div className="overflow-x-auto">
          <table className="w-full text-left text-xs">
            <thead className="bg-[var(--rm-surface-muted)] text-[var(--rm-ink-muted)]">
              <tr>
                <th className="px-4 py-2.5">{t('mgmtPayroll.colStaff')}</th>
                <th className="px-4 py-2.5">{t('mgmtPayroll.colRegime')}</th>
                <th className="px-4 py-2.5 text-right">{t('mgmtPayroll.colBaseSalary')}</th>
                <th className="px-4 py-2.5 text-right">{t('mgmtPayroll.colHourlyRate')}</th>
                <th className="px-4 py-2.5 text-right">{t('mgmtPayroll.colDefaultBonus')}</th>
                {canManageStaff && <th className="px-4 py-2.5 text-right">{t('mgmtPayroll.colSave')}</th>}
              </tr>
            </thead>
            <tbody className="divide-y divide-[var(--rm-border-subtle)] tabular-nums">
              {staffCompensation.map((m) => {
                const draft = compEdits[m.id] || {};
                const dirty = Boolean(compEdits[m.id]);
                const rawEmpType = draft.employmentType ?? m.employmentType;
                const displayEmpType = rawEmpType === 'MONTHLY' ? 'SALARIED' : rawEmpType;
                return (
                  <tr key={m.id}>
                    <td className="px-4 py-2.5">
                      <span className="font-semibold text-[var(--rm-ink)]">{m.fullName}</span>
                      <span className="block text-[11px] text-[var(--rm-ink-muted)]">{getRoleLabel(m.role)}</span>
                    </td>
                    <td className="px-4 py-2.5">
                      <select
                        disabled={!canManageStaff}
                        value={displayEmpType}
                        onChange={(e) =>
                          setCompEdits((p) => ({
                            ...p,
                            [m.id]: { ...p[m.id], employmentType: e.target.value as StaffCompensationRow['employmentType'] },
                          }))
                        }
                        className="px-2 py-1 rounded border border-[var(--rm-border-input)] bg-[var(--rm-surface)] text-xs"
                      >
                        <option value="SALARIED">{t('mgmtPayroll.regimeSalaried')}</option>
                        <option value="HOURLY">{t('mgmtPayroll.regimeHourly')}</option>
                        <option value="HYBRID">{t('mgmtPayroll.regimeHybrid')}</option>
                      </select>
                    </td>
                    <td className="px-4 py-2.5 text-right">
                      <input
                        disabled={!canManageStaff}
                        type="number"
                        inputMode="numeric"
                        step={1}
                        min={0}
                        value={draft.baseSalaryXof ?? m.baseSalaryXof}
                        onKeyDown={(e) => preventDecimalKeyDown(e)}
                        onChange={(e) =>
                          setCompEdits((p) => ({
                            ...p,
                            [m.id]: {
                              ...p[m.id],
                              baseSalaryXof: parseIntInput(e.target.value, 0, 0),
                            },
                          }))
                        }
                        className="w-28 text-right px-2 py-1 rounded border border-[var(--rm-border-input)] bg-[var(--rm-surface)] text-xs"
                      />
                    </td>
                    <td className="px-4 py-2.5 text-right">
                      <input
                        disabled={!canManageStaff}
                        type="number"
                        inputMode="numeric"
                        step={1}
                        min={0}
                        value={draft.hourlyRateXof ?? m.hourlyRateXof}
                        onKeyDown={(e) => preventDecimalKeyDown(e)}
                        onChange={(e) =>
                          setCompEdits((p) => ({
                            ...p,
                            [m.id]: {
                              ...p[m.id],
                              hourlyRateXof: parseIntInput(e.target.value, 0, 0),
                            },
                          }))
                        }
                        className="w-24 text-right px-2 py-1 rounded border border-[var(--rm-border-input)] bg-[var(--rm-surface)] text-xs"
                      />
                    </td>
                    <td className="px-4 py-2.5 text-right">
                      <input
                        disabled={!canManageStaff}
                        type="number"
                        inputMode="numeric"
                        step={1}
                        min={0}
                        value={draft.defaultBonusXof ?? m.defaultBonusXof}
                        onKeyDown={(e) => preventDecimalKeyDown(e)}
                        onChange={(e) =>
                          setCompEdits((p) => ({
                            ...p,
                            [m.id]: {
                              ...p[m.id],
                              defaultBonusXof: parseIntInput(
                                e.target.value,
                                0,
                                0,
                              ),
                            },
                          }))
                        }
                        className="w-24 text-right px-2 py-1 rounded border border-[var(--rm-border-input)] bg-[var(--rm-surface)] text-xs"
                      />
                    </td>
                    {canManageStaff && (
                      <td className="px-4 py-2.5 text-right">
                        <button
                          type="button"
                          disabled={!dirty}
                          onClick={() => void handleSaveComp(m)}
                          className="px-3 py-1 rounded-md bg-[#1F6F5C] text-white text-[11px] font-semibold disabled:opacity-40 cursor-pointer"
                        >
                          {t('mgmtPayroll.save')}
                        </button>
                      </td>
                    )}
                  </tr>
                );
              })}
            </tbody>
          </table>
        </div>
      </div>
    </div>
  );
}
