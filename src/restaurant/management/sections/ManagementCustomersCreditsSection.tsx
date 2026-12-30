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

export function ManagementCustomersCreditsSection({
  customers,
  transactions,
  totalReceivablesXof,
  accounts,
  canWriteFinance,
  onReload,
}: {
  customers: CustomerProfile[];
  transactions: CustomerCreditTransaction[];
  totalReceivablesXof: number;
  accounts: TreasuryAccount[];
  canWriteFinance: boolean;
  onReload: () => void;
}) {
  const { t, i18n } = useTranslation();
  const { notify } = useToast();
  const activeAccounts = useMemo(() => accounts.filter((a) => a.active), [accounts]);
  const [selectedCustomer, setSelectedCustomer] = useState<CustomerProfile | null>(null);
  const [txForm, setTxForm] = useState({
    txType: 'REPAYMENT' as 'CHARGE' | 'REPAYMENT' | 'ADJUSTMENT',
    amountXof: 5000,
    treasuryAccountId: activeAccounts[0]?.id || '',
    paymentMethod: inferPaymentMethodFromWallet(activeAccounts[0]),
    reference: '',
    notes: '',
  });
  const [limitEdits, setLimitEdits] = useState<Record<string, number>>({});

  const handleTx = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!selectedCustomer) return;
    if (txForm.amountXof === 0) {
      notify(t('mgmtCustomersCredits.errZeroAmount'), 'error');
      return;
    }
    try {
      await apiFetch(
        `/api/restaurant/management/customer-credits/${selectedCustomer.id}/transactions`,
        {
          method: 'POST',
          body: JSON.stringify({
            ...txForm,
            treasuryAccountId:
              txForm.txType === 'REPAYMENT'
                ? txForm.treasuryAccountId || activeAccounts[0]?.id || null
                : null,
          }),
        },
      );
      notify(
        txForm.txType === 'REPAYMENT'
          ? t('mgmtCustomersCredits.toastRepayment')
          : t('mgmtCustomersCredits.toastMovement'),
        'success',
      );
      setSelectedCustomer(null);
      onReload();
    } catch (err) {
      notify(err instanceof Error ? err.message : t('mgmtCustomersCredits.errTx'), 'error');
    }
  };

  const handleSaveLimit = async (c: CustomerProfile) => {
    const val = limitEdits[c.id];
    if (val === undefined) return;
    try {
      await apiFetch(`/api/restaurant/management/customer-credits/${c.id}/limit`, {
        method: 'PATCH',
        body: JSON.stringify({ creditLimitXof: val }),
      });
      notify(t('mgmtCustomersCredits.toastLimitUpdated', { name: c.fullName }), 'success');
      setLimitEdits((p) => {
        const n = { ...p };
        delete n[c.id];
        return n;
      });
      onReload();
    } catch (err) {
      notify(err instanceof Error ? err.message : t('mgmtCustomersCredits.errLimit'), 'error');
    }
  };

  return (
    <div className="space-y-5" data-testid="mgmt-section-customers">
      <div>
        <h2 className="text-base font-bold text-[var(--rm-ink)]">
          {t('mgmtCustomersCredits.title')}
        </h2>
        <p className="text-xs text-[var(--rm-ink-muted)]">
          {t('mgmtCustomersCredits.subtitle')}
        </p>
      </div>

      <div className="grid grid-cols-1 sm:grid-cols-3 gap-4">
        <div className="rounded-xl border border-[var(--rm-border)] bg-[var(--rm-surface)] p-4">
          <p className="text-xs text-[var(--rm-ink-muted)]">{t('mgmtCustomersCredits.kpiCustomers')}</p>
          <p className="mt-1 text-xl font-bold text-[var(--rm-ink)] tabular-nums">
            {customers.length}
          </p>
        </div>
        <div className="rounded-xl border border-[var(--rm-border)] bg-[var(--rm-surface)] p-4">
          <p className="text-xs text-[var(--rm-ink-muted)]">{t('mgmtCustomersCredits.kpiReceivables')}</p>
          <p className="mt-1 text-xl font-bold text-[#C24B4B] tabular-nums">
            {formatFcfa(totalReceivablesXof)}
          </p>
        </div>
        <div className="rounded-xl border border-[var(--rm-border)] bg-[var(--rm-surface)] p-4">
          <p className="text-xs text-[var(--rm-ink-muted)]">{t('mgmtCustomersCredits.kpiLoyalty')}</p>
          <p className="mt-1 text-xl font-bold text-[#2E8A73] dark:text-[#56C0A6] tabular-nums">
            {t('mgmtCustomersCredits.ptsUnit', {
              count: customers.reduce((s, c) => s + Number(c.loyaltyPoints || 0), 0).toLocaleString(i18n.language?.startsWith('en') ? 'en-US' : 'fr-FR'),
            })}
          </p>
        </div>
      </div>

      {selectedCustomer && canWriteFinance && (
        <form
          onSubmit={(e) => void handleTx(e)}
          className="rounded-xl border border-[#1F6F5C]/60 bg-[var(--rm-surface)] p-5 grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-6 gap-3 items-end"
        >
          <div>
            <p className="text-[11px] text-[var(--rm-ink-muted)]">{t('mgmtCustomersCredits.customerAccount')}</p>
            <p className="text-xs font-bold text-[var(--rm-ink)]">{selectedCustomer.fullName}</p>
            <p className="text-[11px] text-[#C24B4B] tabular-nums">
              {t('mgmtCustomersCredits.currentBalance', { amount: formatFcfa(selectedCustomer.creditBalanceXof || 0) })}
            </p>
          </div>
          <label className="text-xs font-semibold text-[var(--rm-ink)]">
            {t('mgmtCustomersCredits.operation')}
            <select
              value={txForm.txType}
              onChange={(e) => {
                const nextType = e.target.value as 'CHARGE' | 'REPAYMENT' | 'ADJUSTMENT';
                setTxForm((prev) => ({
                  ...prev,
                  txType: nextType,
                  amountXof:
                    nextType !== 'ADJUSTMENT' && prev.amountXof < 0
                      ? Math.abs(prev.amountXof)
                      : prev.amountXof,
                }));
              }}
              className="mt-1 w-full px-3 py-2 rounded-lg border border-[var(--rm-border-input)] bg-[var(--rm-surface)] text-sm"
            >
              <option value="REPAYMENT">{t('mgmtCustomersCredits.opRepayment')}</option>
              <option value="CHARGE">{t('mgmtCustomersCredits.opCharge')}</option>
              <option value="ADJUSTMENT">{t('mgmtCustomersCredits.opAdjustment')}</option>
            </select>
          </label>
          <label className="text-xs font-semibold text-[var(--rm-ink)]">
            {t('mgmtCustomersCredits.amountXof')}
            <input
              required
              type="number"
              inputMode={txForm.txType === 'ADJUSTMENT' ? 'text' : 'numeric'}
              step={1}
              min={txForm.txType === 'ADJUSTMENT' ? undefined : 1}
              value={txForm.amountXof}
              onKeyDown={(e) => preventDecimalKeyDown(e, txForm.txType === 'ADJUSTMENT')}
              onChange={(e) =>
                setTxForm({
                  ...txForm,
                  amountXof:
                    txForm.txType === 'ADJUSTMENT'
                      ? parseSignedIntInput(e.target.value, 0)
                      : parseIntInput(e.target.value, 0, 0),
                })
              }
              className="mt-1 w-full px-3 py-2 rounded-lg border border-[var(--rm-border-input)] bg-[var(--rm-surface)] text-sm"
            />
            {txForm.txType === 'ADJUSTMENT' && (
              <span className="block mt-1 text-[10px] font-normal text-[var(--rm-ink-muted)]">
                {t('mgmtCustomersCredits.adjustmentHint')}
              </span>
            )}
          </label>
          <label className="text-xs font-semibold text-[var(--rm-ink)]">
            {t('mgmtCustomersCredits.collectionWallet')}
            <select
              disabled={txForm.txType !== 'REPAYMENT'}
              value={txForm.treasuryAccountId}
              onChange={(e) => {
                const nextId = e.target.value;
                const wallet = activeAccounts.find((a) => a.id === nextId);
                setTxForm({
                  ...txForm,
                  treasuryAccountId: nextId,
                  paymentMethod: inferPaymentMethodFromWallet(wallet),
                });
              }}
              className="mt-1 w-full px-3 py-2 rounded-lg border border-[var(--rm-border-input)] bg-[var(--rm-surface)] text-sm disabled:opacity-50"
            >
              {activeAccounts.map((a) => (
                <option key={a.id} value={a.id}>
                  {a.label}
                </option>
              ))}
            </select>
          </label>
          <label className="text-xs font-semibold text-[var(--rm-ink)]">
            {t('mgmtCustomersCredits.paymentMethod')}
            <select
              disabled={txForm.txType !== 'REPAYMENT'}
              value={txForm.paymentMethod}
              onChange={(e) => setTxForm({ ...txForm, paymentMethod: e.target.value })}
              className="mt-1 w-full px-3 py-2 rounded-lg border border-[var(--rm-border-input)] bg-[var(--rm-surface)] text-sm disabled:opacity-50"
            >
              {PAYMENT_METHOD_OPTIONS.map((m) => (
                <option key={m.value} value={m.value}>
                  {m.label}
                </option>
              ))}
            </select>
          </label>
          <label className="text-xs font-semibold text-[var(--rm-ink)]">
            {t('mgmtCustomersCredits.reasonRef')}
            <input
              value={txForm.notes}
              onChange={(e) => setTxForm({ ...txForm, notes: e.target.value })}
              className="mt-1 w-full px-3 py-2 rounded-lg border border-[var(--rm-border-input)] bg-[var(--rm-surface)] text-sm"
            />
          </label>
          <div className="sm:col-span-2 lg:col-span-6 flex justify-end gap-2">
            <button
              type="button"
              onClick={() => setSelectedCustomer(null)}
              className="px-3 py-2 rounded-lg border border-[var(--rm-border)] text-xs font-semibold cursor-pointer"
            >
              {t('mgmtCustomersCredits.cancel')}
            </button>
            <button
              type="submit"
              className="px-5 py-2 rounded-lg bg-[#2E8A73] text-white text-xs font-semibold cursor-pointer"
            >
              {t('mgmtCustomersCredits.validate')}
            </button>
          </div>
        </form>
      )}

      <div className="rounded-xl border border-[var(--rm-border)] bg-[var(--rm-surface)] overflow-hidden">
        <div className="overflow-x-auto">
          <table className="w-full text-left text-xs">
            <thead className="bg-[var(--rm-surface-muted)] text-[var(--rm-ink-muted)]">
              <tr>
                <th className="px-4 py-2.5">{t('mgmtCustomersCredits.colCustomer')}</th>
                <th className="px-4 py-2.5 text-right">{t('mgmtCustomersCredits.colTotalSpent')}</th>
                <th className="px-4 py-2.5 text-right">{t('mgmtCustomersCredits.colLoyalty')}</th>
                <th className="px-4 py-2.5 text-right">{t('mgmtCustomersCredits.colCreditLimit')}</th>
                <th className="px-4 py-2.5 text-right">{t('mgmtCustomersCredits.colBalanceDue')}</th>
                {canWriteFinance && <th className="px-4 py-2.5 text-right">{t('mgmtCustomersCredits.colActions')}</th>}
              </tr>
            </thead>
            <tbody className="divide-y divide-[var(--rm-border-subtle)] tabular-nums">
              {customers.length === 0 ? (
                <tr>
                  <td colSpan={canWriteFinance ? 6 : 5} className="px-4 py-6 text-center text-[var(--rm-ink-muted)]">
                    {t('mgmtCustomersCredits.empty')}
                  </td>
                </tr>
              ) : (
                customers.map((c) => {
                  const bal = Number(c.creditBalanceXof || 0);
                  const lim = limitEdits[c.id] ?? Number(c.creditLimitXof ?? 50000);
                  const dirtyLimit = limitEdits[c.id] !== undefined;
                  return (
                    <tr key={c.id}>
                      <td className="px-4 py-2.5">
                        <span className="font-semibold text-[var(--rm-ink)] flex items-center gap-1.5">
                          <UserCheck className="w-3.5 h-3.5 text-[#1F6F5C] dark:text-[#56C0A6]" />
                          {c.fullName}
                        </span>
                        <span className="text-[11px] text-[var(--rm-ink-muted)]">{c.phone}</span>
                      </td>
                      <td className="px-4 py-2.5 text-right">{formatFcfa(c.totalSpentXof)}</td>
                      <td className="px-4 py-2.5 text-right font-semibold text-[#2E8A73] dark:text-[#56C0A6]">
                        <span className="inline-flex items-center gap-1">
                          <Coins className="w-3 h-3" />
                          {t('mgmtCustomersCredits.ptsUnit', { count: c.loyaltyPoints })}
                        </span>
                      </td>
                      <td className="px-4 py-2.5 text-right">
                        <div className="inline-flex items-center gap-1">
                          <input
                            type="number"
                            inputMode="numeric"
                            step={1}
                            min={0}
                            disabled={!canWriteFinance}
                            value={lim}
                            onKeyDown={(e) => preventDecimalKeyDown(e)}
                            onChange={(e) =>
                              setLimitEdits((p) => ({
                                ...p,
                                [c.id]: parseIntInput(e.target.value, 0, 0),
                              }))
                            }
                            className="w-24 text-right px-2 py-1 rounded border border-[var(--rm-border-input)] bg-[var(--rm-surface)] text-xs"
                          />
                          {dirtyLimit && (
                            <button
                              type="button"
                              onClick={() => void handleSaveLimit(c)}
                              className="px-2 py-1 rounded bg-[#1F6F5C] text-white text-[11px] font-semibold cursor-pointer"
                            >
                              {t('mgmtCustomersCredits.ok')}
                            </button>
                          )}
                        </div>
                      </td>
                      <td
                        className={`px-4 py-2.5 text-right font-bold ${
                          bal > 0 ? 'text-[#C24B4B]' : 'text-[var(--rm-ink)]'
                        }`}
                      >
                        {formatFcfa(bal)}
                      </td>
                      {canWriteFinance && (
                        <td className="px-4 py-2.5 text-right space-x-2 whitespace-nowrap">
                          <button
                            type="button"
                            onClick={() => {
                              const defaultWallet = activeAccounts[0];
                              setSelectedCustomer(c);
                              setTxForm({
                                txType: bal > 0 ? 'REPAYMENT' : 'CHARGE',
                                amountXof: bal > 0 ? bal : 5000,
                                treasuryAccountId: defaultWallet?.id || '',
                                paymentMethod: inferPaymentMethodFromWallet(defaultWallet),
                                reference: '',
                                notes: '',
                              });
                            }}
                            className="inline-flex items-center gap-1 px-2.5 py-1 rounded-md border border-[var(--rm-border)] text-[11px] font-semibold hover:border-[#1F6F5C] cursor-pointer"
                          >
                            <CreditCard className="w-3 h-3" />
                            <span>{bal > 0 ? t('mgmtCustomersCredits.collectOrTab') : t('mgmtCustomersCredits.openTab')}</span>
                          </button>
                        </td>
                      )}
                    </tr>
                  );
                })
              )}
            </tbody>
          </table>
        </div>
      </div>

      {transactions.length > 0 && (
        <div className="rounded-xl border border-[var(--rm-border)] bg-[var(--rm-surface)] overflow-hidden">
          <div className="px-5 py-3 border-b border-[var(--rm-border)] text-xs font-bold text-[var(--rm-ink)]">
            {t('mgmtCustomersCredits.recentMovementsTitle', { count: transactions.length })}
          </div>
          <div className="overflow-x-auto">
            <table className="w-full text-left text-xs">
              <thead className="bg-[var(--rm-surface-muted)] text-[var(--rm-ink-muted)]">
                <tr>
                  <th className="px-4 py-2.5">{t('mgmtCustomersCredits.colDate')}</th>
                  <th className="px-4 py-2.5">{t('mgmtCustomersCredits.colCustomer')}</th>
                  <th className="px-4 py-2.5">{t('mgmtCustomersCredits.colType')}</th>
                  <th className="px-4 py-2.5 text-right">{t('mgmtCustomersCredits.colAmount')}</th>
                  <th className="px-4 py-2.5 text-right">{t('mgmtCustomersCredits.colBalanceAfter')}</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-[var(--rm-border-subtle)] tabular-nums">
                {transactions.slice(0, 20).map((tx) => (
                  <tr key={tx.id}>
                    <td className="px-4 py-2.5 text-[var(--rm-ink-muted)]">{formatDateFr(tx.createdAt)}</td>
                    <td className="px-4 py-2.5 font-semibold text-[var(--rm-ink)]">{tx.customerName || tx.customerId}</td>
                    <td className="px-4 py-2.5">
                      {tx.txType === 'REPAYMENT'
                        ? t('mgmtCustomersCredits.typeRepayment')
                        : tx.txType === 'CHARGE'
                        ? t('mgmtCustomersCredits.typeCharge')
                        : t('mgmtCustomersCredits.typeAdjustment')}
                    </td>
                    <td
                      className={`px-4 py-2.5 text-right font-bold ${
                        tx.txType === 'REPAYMENT'
                          ? 'text-[#2E8A73] dark:text-[#56C0A6]'
                          : tx.txType === 'CHARGE'
                          ? 'text-[#C24B4B]'
                          : 'text-[var(--rm-ink)]'
                      }`}
                    >
                      {tx.txType === 'REPAYMENT' ? '-' : tx.txType === 'CHARGE' ? '+' : '±'}
                      {formatFcfa(tx.amountXof)}
                    </td>
                    <td className="px-4 py-2.5 text-right">{formatFcfa(tx.balanceAfterXof)}</td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        </div>
      )}
    </div>
  );
}
