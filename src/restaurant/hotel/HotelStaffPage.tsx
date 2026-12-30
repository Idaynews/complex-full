import React, { useCallback, useEffect, useMemo, useState } from 'react';
import { useTranslation } from 'react-i18next';
import { Link } from 'react-router-dom';
import {
  Briefcase,
  Building2,
  KeyRound,
  Pencil,
  Plus,
  Printer,
  RefreshCw,
  Search,
  Shield,
  Trash2,
  UserCheck,
  Users,
  Wallet,
  X,
} from 'lucide-react';
import { RestaurantLayout } from '../RestaurantLayout';
import { useAuth } from '../../app/providers/AuthProvider';
import { useToast } from '../../components/Toast';
import { LoadErrorBanner } from '../../components/LoadErrorBanner';
import { PasswordInput } from '../../components/PasswordInput';
import { apiFetch } from '../../services/api';
import { formatFcfa, getRoleLabel } from '../../utils/format';
import {
  HOTEL_CONTRACT_TYPE_LABELS,
  HOTEL_EMPLOYMENT_STATUS_LABELS,
  HOTEL_POSITIONS_BY_DEPARTMENT,
  HOTEL_SHIFT_PRESETS,
  HOTEL_STAFF_DEPARTMENTS,
  HOTEL_STAFF_DEPARTMENT_LABELS,
  type HotelContractType,
  type HotelEmployee,
  type HotelEmploymentStatus,
  type HotelStaffDepartment,
  type HotelStaffSummary,
} from '../../shared/hotel';
import type { Permission } from '../../types';

const HOTEL_PERM_META: {
  key: Permission;
  label: string;
  description: string;
}[] = [
  {
    key: 'hotel:read',
    label: 'Accès PMS & consultation',
    description: 'Voir l’aperçu hôtel, les séjours, les chambres et le ménage.',
  },
  {
    key: 'hotel:write',
    label: 'Réception & housekeeping',
    description: 'Réservations, check-in/out, folios, paiements et statuts ménage.',
  },
  {
    key: 'hotel:manage',
    label: 'Direction hôtel & tarifs',
    description: 'Chambres, catégories, tarifs, iCal et clôture de nuit.',
  },
  {
    key: 'finance:read',
    label: 'Lecture Finances Hôtel',
    description: 'Consulter les indicateurs ADR/RevPAR, encaissements et dépenses.',
  },
  {
    key: 'finance:write',
    label: 'Écriture Finances Hôtel',
    description: 'Gérer dépenses, fournisseurs, paie et facturation B2B hôtel.',
  },
  {
    key: 'staff:read',
    label: 'Lecture Équipe Hôtel',
    description: 'Consulter l’annuaire et les postes de l’hôtel.',
  },
  {
    key: 'staff:manage',
    label: 'Gestion Équipe Hôtel',
    description: 'Ajouter, modifier ou suspendre des collaborateurs hôtel.',
  },
  {
    key: 'settings:read',
    label: 'Lecture Paramètres Hôtel',
    description: 'Consulter les horaires, taxes et règles de séjour.',
  },
  {
    key: 'settings:write',
    label: 'Modification Paramètres Hôtel',
    description: 'Mettre à jour la configuration générale de l’hôtel.',
  },
  {
    key: 'audit:read',
    label: 'Journal d’audit',
    description: 'Consulter l’historique des actions hôtel.',
  },
];

const HOTEL_ACCESS_ROLE_OPTIONS: {
  role: 'MANAGER' | 'CASHIER' | 'WAITER';
  label: string;
  hint: string;
  defaultPerms: Permission[];
}[] = [
  {
    role: 'MANAGER',
    label: 'Directeur / Responsable Hôtel',
    hint: 'Accès complet PMS, tarifs, finances hôtel et gestion d’équipe hôtel.',
    defaultPerms: [
      'dashboard:read',
      'hotel:read',
      'hotel:write',
      'hotel:manage',
      'finance:read',
      'finance:write',
      'staff:read',
      'staff:manage',
      'settings:read',
      'audit:read',
    ],
  },
  {
    role: 'CASHIER',
    label: 'Réceptionniste / Caisse / Gouvernante',
    hint: 'Séjours, check-in/out, folios, encaissements et statuts ménage (sans caisse resto).',
    defaultPerms: ['hotel:read', 'hotel:write'],
  },
  {
    role: 'WAITER',
    label: 'Consultation seule (Accueil / Concierge)',
    hint: 'Lecture du planning, des chambres et des disponibilités.',
    defaultPerms: ['hotel:read'],
  },
];

const STATUS_BADGE: Record<HotelEmploymentStatus, string> = {
  ACTIVE:
    'border-emerald-200 bg-emerald-50 text-emerald-700 dark:border-emerald-800/60 dark:bg-emerald-950/40 dark:text-emerald-300',
  ON_LEAVE:
    'border-amber-200 bg-amber-50 text-amber-700 dark:border-amber-800/60 dark:bg-amber-950/40 dark:text-amber-300',
  INACTIVE:
    'border-slate-200 bg-slate-100 text-slate-600 dark:border-slate-700 dark:bg-slate-800 dark:text-slate-300',
};

function suggestUsername(fullName: string): string {
  return fullName
    .trim()
    .toLowerCase()
    .normalize('NFD')
    .replace(/[\u0300-\u036f]/g, '')
    .replace(/[^a-z0-9]+/g, '.')
    .replace(/(^\.|\.$)/g, '')
    .slice(0, 30);
}

function emptyEmployeeForm() {
  return {
    matricule: '',
    fullName: '',
    department: 'RECEPTION' as HotelStaffDepartment,
    jobTitle: HOTEL_POSITIONS_BY_DEPARTMENT.RECEPTION[0],
    customJobTitle: '',
    useCustomJob: false,
    contractType: 'CDI' as HotelContractType,
    employmentStatus: 'ACTIVE' as HotelEmploymentStatus,
    baseSalaryXof: 200000,
    shiftLabel: 'Matin (06h-14h)',
    phone: '',
    email: '',
    hireDate: new Date().toISOString().slice(0, 10),
    emergencyContact: '',
    notes: '',
    createAccess: false,
    accessUsername: '',
    accessRole: 'CASHIER' as 'MANAGER' | 'CASHIER' | 'WAITER',
    accessPassword: '',
    accessPin: '',
  };
}

export function HotelStaffPage() {
  const { t } = useTranslation();
  const { can, user } = useAuth();
  const { notify } = useToast();
  const canManage = can('staff:manage');
  const canWriteFinance = can('finance:write');
  const isManager = user?.role === 'MANAGER';

  const [employees, setEmployees] = useState<HotelEmployee[]>([]);
  const [summary, setSummary] = useState<HotelStaffSummary | null>(null);
  const [roleCeilings, setRoleCeilings] = useState<Record<string, Permission[]>>({});
  const [loading, setLoading] = useState(true);
  const [loadError, setLoadError] = useState<string | null>(null);

  const [departmentFilter, setDepartmentFilter] = useState<'ALL' | HotelStaffDepartment>('ALL');
  const [statusFilter, setStatusFilter] = useState<'ALL' | HotelEmploymentStatus>('ALL');
  const [search, setSearch] = useState('');

  // Add / edit employee modal
  const [showEditor, setShowEditor] = useState(false);
  const [editingEmployee, setEditingEmployee] = useState<HotelEmployee | null>(null);
  const [form, setForm] = useState(emptyEmployeeForm);
  const [saving, setSaving] = useState(false);

  // Access / permissions modal
  const [accessTarget, setAccessTarget] = useState<HotelEmployee | null>(null);
  const [accessForm, setAccessForm] = useState({
    username: '',
    email: '',
    role: 'CASHIER' as 'MANAGER' | 'CASHIER' | 'WAITER',
    password: '',
    pin: '',
    status: 'ACTIVE' as 'ACTIVE' | 'SUSPENDED',
    customPermissions: ['hotel:read', 'hotel:write'] as Permission[],
  });

  // Payroll quick modal
  const [payrollTarget, setPayrollTarget] = useState<HotelEmployee | null>(null);
  const [payrollForm, setPayrollForm] = useState({
    periodMonth: new Date().toISOString().slice(0, 7),
    baseSalaryXof: 0,
    bonusXof: 0,
    deductionXof: 0,
    paymentMethod: 'TRANSFER',
    status: 'DRAFT' as 'DRAFT' | 'PAID',
    notes: '',
  });

  // Delete confirm modal
  const [deleteTarget, setDeleteTarget] = useState<HotelEmployee | null>(null);

  const load = useCallback(async () => {
    try {
      setLoading(true);
      setLoadError(null);
      const res = await apiFetch<{
        employees: HotelEmployee[];
        summary: HotelStaffSummary;
        roleCeilings: Record<string, Permission[]>;
      }>('/api/restaurant/hotel/staff');
      setEmployees(res.employees || []);
      setSummary(res.summary || null);
      setRoleCeilings(res.roleCeilings || {});
    } catch (err) {
      setLoadError(
        err instanceof Error ? err.message : t('hotelStaff.loadError'),
      );
    } finally {
      setLoading(false);
    }
  }, [t]);

  useEffect(() => {
    void load();
  }, [load]);

  const filteredEmployees = useMemo(() => {
    const q = search.trim().toLowerCase();
    return employees.filter((emp) => {
      if (departmentFilter !== 'ALL' && emp.department !== departmentFilter) return false;
      if (statusFilter !== 'ALL' && emp.employmentStatus !== statusFilter) return false;
      if (!q) return true;
      return (
        emp.fullName.toLowerCase().includes(q) ||
        emp.jobTitle.toLowerCase().includes(q) ||
        emp.matricule.toLowerCase().includes(q) ||
        emp.phone.toLowerCase().includes(q) ||
        emp.email.toLowerCase().includes(q) ||
        t(`hotelEnums.staffDepartment.${emp.department}`, {
          defaultValue: HOTEL_STAFF_DEPARTMENT_LABELS[emp.department],
        })
          .toLowerCase()
          .includes(q)
      );
    });
  }, [employees, departmentFilter, statusFilter, search, t]);

  const openCreate = () => {
    setEditingEmployee(null);
    setForm(emptyEmployeeForm());
    setShowEditor(true);
  };

  const openEdit = (emp: HotelEmployee) => {
    const presets = HOTEL_POSITIONS_BY_DEPARTMENT[emp.department] || [];
    const isPreset = presets.includes(emp.jobTitle);
    setEditingEmployee(emp);
    setForm({
      matricule: emp.matricule,
      fullName: emp.fullName,
      department: emp.department,
      jobTitle: isPreset ? emp.jobTitle : presets[0] || '',
      customJobTitle: isPreset ? '' : emp.jobTitle,
      useCustomJob: !isPreset,
      contractType: emp.contractType,
      employmentStatus: emp.employmentStatus,
      baseSalaryXof: emp.baseSalaryXof,
      shiftLabel: emp.shiftLabel,
      phone: emp.phone,
      email: emp.email,
      hireDate: emp.hireDate,
      emergencyContact: emp.emergencyContact,
      notes: emp.notes,
      createAccess: false,
      accessUsername: '',
      accessRole: 'CASHIER',
      accessPassword: '',
      accessPin: '',
    });
    setShowEditor(true);
  };

  const openAccessModal = (emp: HotelEmployee) => {
    setAccessTarget(emp);
    if (emp.access) {
      const safeRole =
        emp.access.role === 'MANAGER' || emp.access.role === 'WAITER'
          ? emp.access.role
          : 'CASHIER';
      setAccessForm({
        username: emp.access.username || '',
        email: emp.access.email || emp.email || '',
        role: safeRole,
        password: '',
        pin: '',
        status: emp.access.status === 'SUSPENDED' ? 'SUSPENDED' : 'ACTIVE',
        customPermissions:
          emp.access.customPermissions.length > 0
            ? (emp.access.customPermissions as Permission[])
            : HOTEL_ACCESS_ROLE_OPTIONS.find((r) => r.role === safeRole)?.defaultPerms || [
                'hotel:read',
              ],
      });
    } else {
      const defaultRole: 'MANAGER' | 'CASHIER' | 'WAITER' =
        emp.department === 'DIRECTION' && !isManager
          ? 'MANAGER'
          : emp.department === 'RECEPTION' ||
              emp.department === 'NIGHT_AUDIT' ||
              emp.department === 'HOUSEKEEPING'
            ? 'CASHIER'
            : 'WAITER';
      setAccessForm({
        username: suggestUsername(emp.fullName),
        email: emp.email || '',
        role: defaultRole,
        password: '',
        pin: '',
        status: 'ACTIVE',
        customPermissions:
          HOTEL_ACCESS_ROLE_OPTIONS.find((r) => r.role === defaultRole)?.defaultPerms || [
            'hotel:read',
          ],
      });
    }
  };

  const openPayrollModal = (emp: HotelEmployee) => {
    setPayrollTarget(emp);
    setPayrollForm({
      periodMonth: new Date().toISOString().slice(0, 7),
      baseSalaryXof: emp.baseSalaryXof,
      bonusXof: 0,
      deductionXof: 0,
      paymentMethod: 'TRANSFER',
      status: 'DRAFT',
      notes: '',
    });
  };

  const handleSaveEmployee = async (e: React.FormEvent) => {
    e.preventDefault();
    const resolvedTitle = form.useCustomJob ? form.customJobTitle.trim() : form.jobTitle.trim();
    if (!resolvedTitle) {
      notify(t('hotelStaff.jobTitleRequired'), 'error');
      return;
    }

    try {
      setSaving(true);
      if (editingEmployee) {
        await apiFetch(`/api/restaurant/hotel/staff/${editingEmployee.id}`, {
          method: 'PATCH',
          body: JSON.stringify({
            matricule: form.matricule.trim(),
            fullName: form.fullName.trim(),
            department: form.department,
            jobTitle: resolvedTitle,
            contractType: form.contractType,
            employmentStatus: form.employmentStatus,
            baseSalaryXof: Math.max(0, Number(form.baseSalaryXof) || 0),
            shiftLabel: form.shiftLabel.trim(),
            phone: form.phone.trim(),
            email: form.email.trim(),
            hireDate: form.hireDate.trim(),
            emergencyContact: form.emergencyContact.trim(),
            notes: form.notes.trim(),
          }),
        });
        notify(t('hotelStaff.employeeUpdated'), 'success');
      } else {
        const payload = {
          matricule: form.matricule.trim(),
          fullName: form.fullName.trim(),
          department: form.department,
          jobTitle: resolvedTitle,
          contractType: form.contractType,
          employmentStatus: form.employmentStatus,
          baseSalaryXof: Math.max(0, Number(form.baseSalaryXof) || 0),
          shiftLabel: form.shiftLabel.trim(),
          phone: form.phone.trim(),
          email: form.email.trim(),
          hireDate: form.hireDate.trim(),
          emergencyContact: form.emergencyContact.trim(),
          notes: form.notes.trim(),
          createAccess: form.createAccess,
          ...(form.createAccess
            ? {
                accessUsername: (
                  form.accessUsername.trim() || suggestUsername(form.fullName)
                ).toLowerCase(),
                accessRole: form.accessRole,
                accessPassword: form.accessPassword,
                accessPin: form.accessPin.trim(),
              }
            : {}),
        };
        await apiFetch('/api/restaurant/hotel/staff', {
          method: 'POST',
          body: JSON.stringify(payload),
        });
        notify(
          form.createAccess
            ? t('hotelStaff.employeeCreatedWithAccess')
            : t('hotelStaff.employeeCreated'),
          'success',
        );
      }
      setShowEditor(false);
      await load();
    } catch (err) {
      notify(err instanceof Error ? err.message : t('hotelStaff.saveError'), 'error');
    } finally {
      setSaving(false);
    }
  };

  const handleSaveAccess = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!accessTarget) return;
    try {
      setSaving(true);
      await apiFetch(`/api/restaurant/hotel/staff/${accessTarget.id}/access`, {
        method: 'PUT',
        body: JSON.stringify({
          username: accessForm.username.trim(),
          email: accessForm.email.trim(),
          role: accessForm.role,
          status: accessForm.status,
          customPermissions: accessForm.customPermissions,
          ...(accessForm.password.trim() ? { password: accessForm.password.trim() } : {}),
          ...(accessForm.pin.trim() ? { pin: accessForm.pin.trim() } : {}),
        }),
      });
      notify(t('hotelStaff.accessSaved', { name: accessTarget.fullName }), 'success');
      setAccessTarget(null);
      await load();
    } catch (err) {
      notify(err instanceof Error ? err.message : t('hotelStaff.accessUpdateError'), 'error');
    } finally {
      setSaving(false);
    }
  };

  const handleToggleAccessPerm = (perm: Permission) => {
    setAccessForm((prev) => {
      const has = prev.customPermissions.includes(perm);
      let next = has
        ? prev.customPermissions.filter((p) => p !== perm)
        : [...prev.customPermissions, perm];
      if (!has && (perm === 'hotel:write' || perm === 'hotel:manage')) {
        if (!next.includes('hotel:read')) next.push('hotel:read');
      }
      if (has && perm === 'hotel:read') {
        next = next.filter((p) => p !== 'hotel:write' && p !== 'hotel:manage');
      }
      return { ...prev, customPermissions: next };
    });
  };

  const handleCreatePayroll = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!payrollTarget) return;
    try {
      setSaving(true);
      await apiFetch('/api/restaurant/hotel/finance/payroll', {
        method: 'POST',
        body: JSON.stringify({
          employeeId: payrollTarget.id,
          staffName: payrollTarget.fullName,
          roleLabel: payrollTarget.jobTitle,
          periodMonth: payrollForm.periodMonth,
          baseSalaryXof: Math.max(0, Number(payrollForm.baseSalaryXof) || 0),
          bonusXof: Math.max(0, Number(payrollForm.bonusXof) || 0),
          deductionXof: Math.max(0, Number(payrollForm.deductionXof) || 0),
          paymentMethod: payrollForm.paymentMethod,
          status: payrollForm.status,
          notes: payrollForm.notes.trim(),
        }),
      });
      notify(t('hotelStaff.payrollCreated', { name: payrollTarget.fullName }), 'success');
      setPayrollTarget(null);
    } catch (err) {
      notify(err instanceof Error ? err.message : t('hotelStaff.payrollCreateError'), 'error');
    } finally {
      setSaving(false);
    }
  };

  const handleConfirmDelete = async () => {
    if (!deleteTarget) return;
    try {
      setSaving(true);
      await apiFetch(`/api/restaurant/hotel/staff/${deleteTarget.id}`, {
        method: 'DELETE',
      });
      notify(t('hotelStaff.employeeRemoved', { name: deleteTarget.fullName }), 'info');
      setDeleteTarget(null);
      await load();
    } catch (err) {
      notify(err instanceof Error ? err.message : t('hotelStaff.deleteError'), 'error');
    } finally {
      setSaving(false);
    }
  };

  const deptCountMap = useMemo(() => {
    const map = new Map<HotelStaffDepartment, number>();
    for (const e of employees) {
      map.set(e.department, (map.get(e.department) || 0) + 1);
    }
    return map;
  }, [employees]);

  const currentRoleCeiling = roleCeilings[accessForm.role] || [];
  const availablePositions = HOTEL_POSITIONS_BY_DEPARTMENT[form.department] || [];

  return (
    <RestaurantLayout
      title={t('hotelStaff.pageTitle')}
      actions={
        <div className="flex flex-wrap items-center gap-2 print:hidden">
          <button
            type="button"
            onClick={() => window.print()}
            className="inline-flex items-center gap-1.5 rounded-xl border border-[var(--rm-border)] bg-[var(--rm-surface)] px-3 py-2 text-xs font-bold text-[var(--rm-ink)] hover:bg-[var(--rm-surface-soft)] cursor-pointer"
          >
            <Printer className="w-3.5 h-3.5" />
            <span>{t('hotelStaff.print')}</span>
          </button>
          <button
            type="button"
            onClick={() => void load()}
            className="inline-flex items-center gap-1.5 rounded-xl border border-[var(--rm-border)] bg-[var(--rm-surface)] px-3 py-2 text-xs font-bold text-[var(--rm-ink)] hover:bg-[var(--rm-surface-soft)] cursor-pointer"
          >
            <RefreshCw className={`w-3.5 h-3.5 ${loading ? 'animate-spin' : ''}`} />
            <span>{t('hotelStaff.refresh')}</span>
          </button>
          {canManage && (
            <button
              type="button"
              onClick={openCreate}
              className="inline-flex items-center gap-1.5 rounded-xl bg-[#2E8A73] px-3.5 py-2 text-xs font-bold text-white hover:bg-[#23725E] cursor-pointer"
            >
              <Plus className="w-3.5 h-3.5" />
              <span>{t('hotelStaff.addEmployee')}</span>
            </button>
          )}
        </div>
      }
    >
      <div className="space-y-5">
        {loadError && <LoadErrorBanner message={loadError} onRetry={() => void load()} />}

        {/* Separation banner */}
        <div className="rounded-2xl border border-[var(--rm-border)] bg-[var(--rm-surface)] px-4 py-3 flex flex-wrap items-center justify-between gap-2">
          <div className="flex items-center gap-2.5 text-xs text-[var(--rm-ink)]">
            <Building2 className="w-4 h-4 text-[#2E8A73] dark:text-[#56C0A6] shrink-0" />
            <span>
              <strong>{t('hotelStaff.bannerTitle')}</strong>
              {t('hotelStaff.bannerDesc')}
            </span>
          </div>
          {canWriteFinance && (
            <Link
              to="/app/hotel/finance?view=management&section=payroll"
              className="text-xs font-bold text-[#2E8A73] dark:text-[#56C0A6] hover:underline print:hidden"
            >
              {t('hotelStaff.seePayrollLink')}
            </Link>
          )}
        </div>

        {/* KPIs */}
        <div className="grid grid-cols-2 lg:grid-cols-4 gap-3.5">
          <div className="rounded-2xl border border-[var(--rm-border)] bg-[var(--rm-surface)] p-4">
            <div className="flex items-center justify-between text-xs font-semibold text-[var(--rm-ink-muted)]">
              <span>{t('hotelStaff.kpiActiveHeadcount')}</span>
              <Users className="w-4 h-4 text-[#2E8A73] dark:text-[#56C0A6]" />
            </div>
            <p className="mt-2 text-2xl font-extrabold tabular-nums text-[var(--rm-ink)]">
              {summary?.activeCount ?? 0}
            </p>
            <p className="mt-1 text-[11px] text-[var(--rm-ink-muted)]">
              {t('hotelStaff.kpiLeaveInactive', {
                count: summary?.inactiveCount || 0,
                leave: summary?.onLeaveCount || 0,
                inactive: summary?.inactiveCount || 0,
              })}
            </p>
          </div>
          <div className="rounded-2xl border border-[var(--rm-border)] bg-[var(--rm-surface)] p-4">
            <div className="flex items-center justify-between text-xs font-semibold text-[var(--rm-ink-muted)]">
              <span>{t('hotelStaff.kpiMonthlyPayroll')}</span>
              <Wallet className="w-4 h-4 text-[#2E8A73] dark:text-[#56C0A6]" />
            </div>
            <p className="mt-2 text-2xl font-extrabold tabular-nums text-[var(--rm-ink)]">
              {formatFcfa(summary?.monthlyPayrollXof ?? 0)}
            </p>
            <p className="mt-1 text-[11px] text-[var(--rm-ink-muted)]">
              {t('hotelStaff.kpiBaseSalariesSub')}
            </p>
          </div>
          <div className="rounded-2xl border border-[var(--rm-border)] bg-[var(--rm-surface)] p-4">
            <div className="flex items-center justify-between text-xs font-semibold text-[var(--rm-ink-muted)]">
              <span>{t('hotelStaff.kpiCoveredDepts')}</span>
              <Briefcase className="w-4 h-4 text-[#2E8A73] dark:text-[#56C0A6]" />
            </div>
            <p className="mt-2 text-2xl font-extrabold tabular-nums text-[var(--rm-ink)]">
              {summary?.byDepartment.length ?? 0}
            </p>
            <p className="mt-1 text-[11px] text-[var(--rm-ink-muted)]">
              {t('hotelStaff.kpiOutOfDepts', { count: HOTEL_STAFF_DEPARTMENTS.length })}
            </p>
          </div>
          <div className="rounded-2xl border border-[var(--rm-border)] bg-[var(--rm-surface)] p-4">
            <div className="flex items-center justify-between text-xs font-semibold text-[var(--rm-ink-muted)]">
              <span>{t('hotelStaff.kpiPmsAccess')}</span>
              <KeyRound className="w-4 h-4 text-[#2E8A73] dark:text-[#56C0A6]" />
            </div>
            <p className="mt-2 text-2xl font-extrabold tabular-nums text-[var(--rm-ink)]">
              {summary?.withAccessCount ?? 0}
            </p>
            <p className="mt-1 text-[11px] text-[var(--rm-ink-muted)]">
              {t('hotelStaff.kpiHotelOnlyAccounts')}
            </p>
          </div>
        </div>

        {/* Department breakdown strip */}
        <div className="rounded-2xl border border-[var(--rm-border)] bg-[var(--rm-surface)] p-4 space-y-3">
          <div className="flex flex-wrap items-center gap-1.5 print:hidden">
            <button
              type="button"
              onClick={() => setDepartmentFilter('ALL')}
              className={`rounded-lg px-3 py-1.5 text-xs font-bold border transition-colors cursor-pointer ${
                departmentFilter === 'ALL'
                  ? 'bg-[#1D2623] text-white border-[#1D2623] dark:bg-[#2E8A73] dark:border-[#2E8A73]'
                  : 'border-[var(--rm-border)] bg-[var(--rm-surface-soft)] text-[var(--rm-ink-muted)] hover:text-[var(--rm-ink)]'
              }`}
            >
              {t('hotelStaff.filterAll', { count: employees.length })}
            </button>
            {HOTEL_STAFF_DEPARTMENTS.map((dept) => {
              const count = deptCountMap.get(dept) || 0;
              const active = departmentFilter === dept;
              return (
                <button
                  key={dept}
                  type="button"
                  onClick={() => setDepartmentFilter(dept)}
                  className={`rounded-lg px-2.5 py-1.5 text-xs font-bold border transition-colors cursor-pointer ${
                    active
                      ? 'bg-[#1D2623] text-white border-[#1D2623] dark:bg-[#2E8A73] dark:border-[#2E8A73]'
                      : 'border-[var(--rm-border)] bg-[var(--rm-surface-soft)] text-[var(--rm-ink-muted)] hover:text-[var(--rm-ink)]'
                  } ${count === 0 && !active ? 'opacity-60' : ''}`}
                >
                  {t(`hotelEnums.staffDepartment.${dept}`, {
                    defaultValue: HOTEL_STAFF_DEPARTMENT_LABELS[dept],
                  })}{' '}
                  ({count})
                </button>
              );
            })}
          </div>

          <div className="flex flex-wrap items-center gap-3 print:hidden">
            <div className="relative flex-1 min-w-[220px]">
              <Search className="w-4 h-4 text-[var(--rm-ink-muted)] absolute left-3 top-1/2 -translate-y-1/2" />
              <input
                type="text"
                value={search}
                onChange={(e) => setSearch(e.target.value)}
                placeholder={t('hotelStaff.searchPlaceholder')}
                className="w-full rounded-xl border border-[var(--rm-border)] bg-[var(--rm-surface-soft)] pl-9 pr-3 py-2 text-xs text-[var(--rm-ink)] outline-none focus:border-[#2E8A73]"
              />
            </div>
            <select
              value={statusFilter}
              onChange={(e) => setStatusFilter(e.target.value as 'ALL' | HotelEmploymentStatus)}
              className="rounded-xl border border-[var(--rm-border)] bg-[var(--rm-surface-soft)] px-3 py-2 text-xs font-semibold text-[var(--rm-ink)] outline-none focus:border-[#2E8A73]"
            >
              <option value="ALL">{t('hotelStaff.allStatuses')}</option>
              <option value="ACTIVE">{t('hotelStaff.statusActive')}</option>
              <option value="ON_LEAVE">{t('hotelStaff.statusOnLeave')}</option>
              <option value="INACTIVE">{t('hotelStaff.statusInactive')}</option>
            </select>
          </div>
        </div>

        {/* Roster table */}
        <div className="rounded-2xl border border-[var(--rm-border)] bg-[var(--rm-surface)] overflow-hidden">
          <div className="flex flex-wrap items-center justify-between gap-2 px-5 py-3.5 border-b border-[var(--rm-border)]">
            <h2 className="text-sm font-extrabold text-[var(--rm-ink)]">
              {t('hotelStaff.rosterTitle', { count: filteredEmployees.length })}
            </h2>
            <span className="text-[11px] font-medium text-[var(--rm-ink-muted)]">
              {departmentFilter === 'ALL'
                ? t('hotelStaff.allDepartments')
                : t(`hotelEnums.staffDepartment.${departmentFilter}`, {
                    defaultValue: HOTEL_STAFF_DEPARTMENT_LABELS[departmentFilter],
                  })}
            </span>
          </div>

          <div className="overflow-x-auto">
            <table className="w-full text-left text-xs">
              <thead className="bg-[var(--rm-surface-soft)] text-[11px] font-bold uppercase tracking-wider text-[var(--rm-ink-muted)] border-b border-[var(--rm-border)]">
                <tr>
                  <th className="px-5 py-3">{t('hotelStaff.colEmployee')}</th>
                  <th className="px-4 py-3">{t('hotelStaff.colDeptPosition')}</th>
                  <th className="px-4 py-3">{t('hotelStaff.colContractSchedule')}</th>
                  <th className="px-4 py-3 text-right">{t('hotelStaff.colBaseSalary')}</th>
                  <th className="px-4 py-3">{t('hotelStaff.colPmsAccess')}</th>
                  <th className="px-4 py-3">{t('hotelStaff.colStatus')}</th>
                  <th className="px-5 py-3 text-right print:hidden">{t('hotelStaff.colActions')}</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-[var(--rm-border)]">
                {loading ? (
                  <tr>
                    <td colSpan={7} className="px-5 py-10 text-center text-[var(--rm-ink-muted)]">
                      {t('hotelStaff.loadingRoster')}
                    </td>
                  </tr>
                ) : filteredEmployees.length === 0 ? (
                  <tr>
                    <td colSpan={7} className="px-5 py-10 text-center text-[var(--rm-ink-muted)]">
                      {t('hotelStaff.noEmployeesMatch')}
                    </td>
                  </tr>
                ) : (
                  filteredEmployees.map((emp) => (
                    <tr
                      key={emp.id}
                      className="hover:bg-[var(--rm-surface-soft)]/50 transition-colors"
                    >
                      <td className="px-5 py-3.5">
                        <div className="flex items-center gap-2">
                          <span className="font-extrabold text-[var(--rm-ink)]">
                            {emp.fullName}
                          </span>
                          {emp.matricule && (
                            <span className="rounded border border-[var(--rm-border)] bg-[var(--rm-surface-soft)] px-1.5 py-0.5 text-[10px] font-mono text-[var(--rm-ink-muted)]">
                              {emp.matricule}
                            </span>
                          )}
                        </div>
                        <div className="mt-0.5 text-[11px] text-[var(--rm-ink-muted)]">
                          {emp.phone || emp.email || t('hotelStaff.noContact')}
                          {emp.phone && emp.email ? ` · ${emp.email}` : ''}
                        </div>
                      </td>
                      <td className="px-4 py-3.5">
                        <div className="font-bold text-[var(--rm-ink)]">{emp.jobTitle}</div>
                        <div className="text-[11px] text-[var(--rm-ink-muted)]">
                          {t(`hotelEnums.staffDepartment.${emp.department}`, {
                            defaultValue: HOTEL_STAFF_DEPARTMENT_LABELS[emp.department],
                          })}
                        </div>
                      </td>
                      <td className="px-4 py-3.5">
                        <div className="flex items-center gap-1.5">
                          <span className="rounded border border-[var(--rm-border)] bg-[var(--rm-surface-soft)] px-1.5 py-0.5 text-[10px] font-bold text-[var(--rm-ink)]">
                            {t(`hotelEnums.contractType.${emp.contractType}`, {
                              defaultValue: HOTEL_CONTRACT_TYPE_LABELS[emp.contractType],
                            })}
                          </span>
                          {emp.hireDate && (
                            <span className="text-[10px] text-[var(--rm-ink-muted)]">
                              {t('hotelStaff.sinceDate', { date: emp.hireDate })}
                            </span>
                          )}
                        </div>
                        <div className="mt-0.5 text-[11px] text-[var(--rm-ink-muted)]">
                          {emp.shiftLabel || t('hotelStaff.scheduleUndefined')}
                        </div>
                      </td>
                      <td className="px-4 py-3.5 text-right font-extrabold tabular-nums text-[var(--rm-ink)]">
                        {formatFcfa(emp.baseSalaryXof)}
                      </td>
                      <td className="px-4 py-3.5">
                        {emp.access ? (
                          <div className="space-y-0.5">
                            <span
                              className={`inline-flex items-center gap-1 rounded-md border px-2 py-0.5 text-[10px] font-bold ${
                                emp.access.status === 'ACTIVE'
                                  ? 'border-emerald-200 bg-emerald-50 text-emerald-700 dark:border-emerald-800/60 dark:bg-emerald-950/40 dark:text-emerald-300'
                                  : 'border-rose-200 bg-rose-50 text-rose-700 dark:border-rose-800/60 dark:bg-rose-950/40 dark:text-rose-300'
                              }`}
                            >
                              <UserCheck className="w-3 h-3" />
                              {emp.access.status === 'ACTIVE'
                                ? t('hotelStaff.accessActive')
                                : t('hotelStaff.accessSuspended')}
                            </span>
                            <div className="text-[10px] text-[var(--rm-ink-muted)]">
                              {emp.access.username || emp.access.email}
                              {emp.access.hasPin ? ' · PIN' : ''}
                            </div>
                          </div>
                        ) : (
                          <span className="text-[11px] text-[var(--rm-ink-muted)]">
                            {t('hotelStaff.noAccount')}
                          </span>
                        )}
                      </td>
                      <td className="px-4 py-3.5">
                        <span
                          className={`inline-flex rounded-md border px-2 py-0.5 text-[10px] font-bold ${STATUS_BADGE[emp.employmentStatus]}`}
                        >
                          {t(`hotelEnums.employmentStatus.${emp.employmentStatus}`, {
                            defaultValue: HOTEL_EMPLOYMENT_STATUS_LABELS[emp.employmentStatus],
                          })}
                        </span>
                      </td>
                      <td className="px-5 py-3.5 text-right print:hidden">
                        <div className="inline-flex items-center gap-1">
                          {canManage && (
                            <>
                              <button
                                type="button"
                                onClick={() => openEdit(emp)}
                                title={t('hotelStaff.editTitle')}
                                className="rounded-lg border border-[var(--rm-border)] p-1.5 text-[var(--rm-ink-muted)] hover:text-[var(--rm-ink)] hover:bg-[var(--rm-surface-soft)] cursor-pointer"
                              >
                                <Pencil className="w-3.5 h-3.5" />
                              </button>
                              <button
                                type="button"
                                onClick={() => openAccessModal(emp)}
                                title={
                                  emp.access
                                    ? t('hotelStaff.manageAccessTitle')
                                    : t('hotelStaff.createAccessTitle')
                                }
                                className="rounded-lg border border-[var(--rm-border)] p-1.5 text-[#2E8A73] dark:text-[#56C0A6] hover:bg-[var(--rm-surface-soft)] cursor-pointer"
                              >
                                <Shield className="w-3.5 h-3.5" />
                              </button>
                            </>
                          )}
                          {canWriteFinance && (
                            <button
                              type="button"
                              onClick={() => openPayrollModal(emp)}
                              title={t('hotelStaff.generatePayrollTitle')}
                              className="rounded-lg border border-[var(--rm-border)] p-1.5 text-[var(--rm-ink-muted)] hover:text-[var(--rm-ink)] hover:bg-[var(--rm-surface-soft)] cursor-pointer"
                            >
                              <Wallet className="w-3.5 h-3.5" />
                            </button>
                          )}
                          {canManage && (
                            <button
                              type="button"
                              onClick={() => setDeleteTarget(emp)}
                              title={t('hotelStaff.deleteTitle')}
                              className="rounded-lg border border-[var(--rm-border)] p-1.5 text-rose-500 hover:bg-rose-50 dark:hover:bg-rose-950/30 cursor-pointer"
                            >
                              <Trash2 className="w-3.5 h-3.5" />
                            </button>
                          )}
                        </div>
                      </td>
                    </tr>
                  ))
                )}
              </tbody>
            </table>
          </div>
        </div>
      </div>

      {/* Modal: Create / Edit Hotel Employee */}
      {showEditor && (
        <div className="fixed inset-0 z-50 flex items-center justify-center bg-black/50 p-4">
          <form
            onSubmit={handleSaveEmployee}
            className="w-full max-w-2xl rounded-2xl border border-[var(--rm-border)] bg-[var(--rm-surface)] shadow-xl overflow-hidden flex flex-col max-h-[90vh]"
          >
            <div className="flex items-center justify-between px-5 py-4 border-b border-[var(--rm-border)] shrink-0">
              <div>
                <h3 className="text-sm font-extrabold text-[var(--rm-ink)]">
                  {editingEmployee
                    ? t('hotelStaff.editorEditTitle', { name: editingEmployee.fullName })
                    : t('hotelStaff.editorNewTitle')}
                </h3>
                <p className="text-[11px] text-[var(--rm-ink-muted)]">
                  {t('hotelStaff.editorSubtitle')}
                </p>
              </div>
              <button
                type="button"
                onClick={() => setShowEditor(false)}
                className="p-1.5 rounded-lg text-[var(--rm-ink-muted)] hover:bg-[var(--rm-surface-soft)] cursor-pointer"
              >
                <X className="w-4 h-4" />
              </button>
            </div>

            <div className="p-5 space-y-4 overflow-y-auto text-xs">
              <div className="grid grid-cols-1 sm:grid-cols-3 gap-3">
                <div className="sm:col-span-2">
                  <label className="block text-[11px] font-bold text-[var(--rm-ink-muted)] mb-1">
                    {t('hotelStaff.fullNameLabel')}
                  </label>
                  <input
                    type="text"
                    required
                    value={form.fullName}
                    onChange={(e) => {
                      const val = e.target.value;
                      setForm((p) => ({
                        ...p,
                        fullName: val,
                        accessUsername: p.accessUsername || suggestUsername(val),
                      }));
                    }}
                    placeholder={t('hotelStaff.fullNamePlaceholder')}
                    className="w-full rounded-xl border border-[var(--rm-border)] bg-[var(--rm-surface-soft)] px-3 py-2 text-[var(--rm-ink)]"
                  />
                </div>
                <div>
                  <label className="block text-[11px] font-bold text-[var(--rm-ink-muted)] mb-1">
                    {t('hotelStaff.matriculeLabel')}
                  </label>
                  <input
                    type="text"
                    value={form.matricule}
                    onChange={(e) => setForm((p) => ({ ...p, matricule: e.target.value }))}
                    placeholder={t('hotelStaff.matriculePlaceholder')}
                    className="w-full rounded-xl border border-[var(--rm-border)] bg-[var(--rm-surface-soft)] px-3 py-2 text-[var(--rm-ink)] font-mono"
                  />
                </div>
              </div>

              <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                <div>
                  <label className="block text-[11px] font-bold text-[var(--rm-ink-muted)] mb-1">
                    {t('hotelStaff.deptLabel')}
                  </label>
                  <select
                    value={form.department}
                    onChange={(e) => {
                      const nextDept = e.target.value as HotelStaffDepartment;
                      const firstPos = HOTEL_POSITIONS_BY_DEPARTMENT[nextDept]?.[0] || '';
                      setForm((p) => ({
                        ...p,
                        department: nextDept,
                        jobTitle: firstPos,
                        useCustomJob: false,
                      }));
                    }}
                    className="w-full rounded-xl border border-[var(--rm-border)] bg-[var(--rm-surface-soft)] px-3 py-2 text-[var(--rm-ink)]"
                  >
                    {HOTEL_STAFF_DEPARTMENTS.map((d) => (
                      <option key={d} value={d}>
                        {t(`hotelEnums.staffDepartment.${d}`, {
                          defaultValue: HOTEL_STAFF_DEPARTMENT_LABELS[d],
                        })}
                      </option>
                    ))}
                  </select>
                </div>
                <div>
                  <div className="flex items-center justify-between mb-1">
                    <label className="text-[11px] font-bold text-[var(--rm-ink-muted)]">
                      {t('hotelStaff.jobLabel')}
                    </label>
                    <button
                      type="button"
                      onClick={() => setForm((p) => ({ ...p, useCustomJob: !p.useCustomJob }))}
                      className="text-[10px] font-bold text-[#2E8A73] dark:text-[#56C0A6] hover:underline cursor-pointer"
                    >
                      {form.useCustomJob ? t('hotelStaff.chooseFromList') : t('hotelStaff.customJobTitleBtn')}
                    </button>
                  </div>
                  {form.useCustomJob ? (
                    <input
                      type="text"
                      required
                      value={form.customJobTitle}
                      onChange={(e) => setForm((p) => ({ ...p, customJobTitle: e.target.value }))}
                      placeholder={t('hotelStaff.customJobPlaceholder')}
                      className="w-full rounded-xl border border-[var(--rm-border)] bg-[var(--rm-surface-soft)] px-3 py-2 text-[var(--rm-ink)]"
                    />
                  ) : (
                    <select
                      value={form.jobTitle}
                      onChange={(e) => setForm((p) => ({ ...p, jobTitle: e.target.value }))}
                      className="w-full rounded-xl border border-[var(--rm-border)] bg-[var(--rm-surface-soft)] px-3 py-2 text-[var(--rm-ink)]"
                    >
                      {availablePositions.map((pos) => (
                        <option key={pos} value={pos}>
                          {pos}
                        </option>
                      ))}
                    </select>
                  )}
                </div>
              </div>

              <div className="grid grid-cols-1 sm:grid-cols-3 gap-3">
                <div>
                  <label className="block text-[11px] font-bold text-[var(--rm-ink-muted)] mb-1">
                    {t('hotelStaff.contractLabel')}
                  </label>
                  <select
                    value={form.contractType}
                    onChange={(e) =>
                      setForm((p) => ({ ...p, contractType: e.target.value as HotelContractType }))
                    }
                    className="w-full rounded-xl border border-[var(--rm-border)] bg-[var(--rm-surface-soft)] px-3 py-2 text-[var(--rm-ink)]"
                  >
                    {Object.entries(HOTEL_CONTRACT_TYPE_LABELS).map(([k, label]) => (
                      <option key={k} value={k}>
                        {t(`hotelEnums.contractType.${k}`, { defaultValue: label })}
                      </option>
                    ))}
                  </select>
                </div>
                <div>
                  <label className="block text-[11px] font-bold text-[var(--rm-ink-muted)] mb-1">
                    {t('hotelStaff.statusLabel')}
                  </label>
                  <select
                    value={form.employmentStatus}
                    onChange={(e) =>
                      setForm((p) => ({
                        ...p,
                        employmentStatus: e.target.value as HotelEmploymentStatus,
                      }))
                    }
                    className="w-full rounded-xl border border-[var(--rm-border)] bg-[var(--rm-surface-soft)] px-3 py-2 text-[var(--rm-ink)]"
                  >
                    {Object.entries(HOTEL_EMPLOYMENT_STATUS_LABELS).map(([k, label]) => (
                      <option key={k} value={k}>
                        {t(`hotelEnums.employmentStatus.${k}`, { defaultValue: label })}
                      </option>
                    ))}
                  </select>
                </div>
                <div>
                  <label className="block text-[11px] font-bold text-[var(--rm-ink-muted)] mb-1">
                    {t('hotelStaff.baseSalaryMonthlyLabel')}
                  </label>
                  <input
                    type="number"
                    min={0}
                    step={500}
                    value={form.baseSalaryXof}
                    onChange={(e) =>
                      setForm((p) => ({ ...p, baseSalaryXof: Number(e.target.value) }))
                    }
                    className="w-full rounded-xl border border-[var(--rm-border)] bg-[var(--rm-surface-soft)] px-3 py-2 text-[var(--rm-ink)] tabular-nums"
                  />
                </div>
              </div>

              <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                <div>
                  <label className="block text-[11px] font-bold text-[var(--rm-ink-muted)] mb-1">
                    {t('hotelStaff.shiftLabel')}
                  </label>
                  <input
                    list="hotel-shift-presets"
                    value={form.shiftLabel}
                    onChange={(e) => setForm((p) => ({ ...p, shiftLabel: e.target.value }))}
                    placeholder={t('hotelStaff.shiftPlaceholder')}
                    className="w-full rounded-xl border border-[var(--rm-border)] bg-[var(--rm-surface-soft)] px-3 py-2 text-[var(--rm-ink)]"
                  />
                  <datalist id="hotel-shift-presets">
                    {HOTEL_SHIFT_PRESETS.map((s) => (
                      <option key={s} value={s} />
                    ))}
                  </datalist>
                </div>
                <div>
                  <label className="block text-[11px] font-bold text-[var(--rm-ink-muted)] mb-1">
                    {t('hotelStaff.hireDateLabel')}
                  </label>
                  <input
                    type="date"
                    value={form.hireDate}
                    onChange={(e) => setForm((p) => ({ ...p, hireDate: e.target.value }))}
                    className="w-full rounded-xl border border-[var(--rm-border)] bg-[var(--rm-surface-soft)] px-3 py-2 text-[var(--rm-ink)]"
                  />
                </div>
              </div>

              <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                <div>
                  <label className="block text-[11px] font-bold text-[var(--rm-ink-muted)] mb-1">
                    {t('hotelStaff.phoneLabel')}
                  </label>
                  <input
                    type="tel"
                    value={form.phone}
                    onChange={(e) => setForm((p) => ({ ...p, phone: e.target.value }))}
                    placeholder="+225 07…"
                    className="w-full rounded-xl border border-[var(--rm-border)] bg-[var(--rm-surface-soft)] px-3 py-2 text-[var(--rm-ink)]"
                  />
                </div>
                <div>
                  <label className="block text-[11px] font-bold text-[var(--rm-ink-muted)] mb-1">
                    {t('hotelStaff.emailLabel')}
                  </label>
                  <input
                    type="email"
                    value={form.email}
                    onChange={(e) => setForm((p) => ({ ...p, email: e.target.value }))}
                    placeholder="nom@hotel.ci"
                    className="w-full rounded-xl border border-[var(--rm-border)] bg-[var(--rm-surface-soft)] px-3 py-2 text-[var(--rm-ink)]"
                  />
                </div>
              </div>

              <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                <div>
                  <label className="block text-[11px] font-bold text-[var(--rm-ink-muted)] mb-1">
                    {t('hotelStaff.emergencyContactLabel')}
                  </label>
                  <input
                    type="text"
                    value={form.emergencyContact}
                    onChange={(e) => setForm((p) => ({ ...p, emergencyContact: e.target.value }))}
                    placeholder={t('hotelStaff.emergencyContactPlaceholder')}
                    className="w-full rounded-xl border border-[var(--rm-border)] bg-[var(--rm-surface-soft)] px-3 py-2 text-[var(--rm-ink)]"
                  />
                </div>
                <div>
                  <label className="block text-[11px] font-bold text-[var(--rm-ink-muted)] mb-1">
                    {t('hotelStaff.internalNotesLabel')}
                  </label>
                  <input
                    type="text"
                    value={form.notes}
                    onChange={(e) => setForm((p) => ({ ...p, notes: e.target.value }))}
                    placeholder={t('hotelStaff.internalNotesPlaceholder')}
                    className="w-full rounded-xl border border-[var(--rm-border)] bg-[var(--rm-surface-soft)] px-3 py-2 text-[var(--rm-ink)]"
                  />
                </div>
              </div>

              {/* Optional PMS account provisioning on create */}
              {!editingEmployee && (
                <div className="rounded-xl border border-[var(--rm-border)] bg-[var(--rm-surface-soft)] p-3.5 space-y-3">
                  <label className="flex items-center gap-2.5 cursor-pointer">
                    <input
                      type="checkbox"
                      checked={form.createAccess}
                      onChange={(e) => setForm((p) => ({ ...p, createAccess: e.target.checked }))}
                      className="h-4 w-4 accent-[#2E8A73]"
                    />
                    <div>
                      <p className="font-bold text-[var(--rm-ink)]">
                        {t('hotelStaff.createAccessCheckboxTitle')}
                      </p>
                      <p className="text-[11px] text-[var(--rm-ink-muted)]">
                        {t('hotelStaff.createAccessCheckboxDesc')}
                      </p>
                    </div>
                  </label>

                  {form.createAccess && (
                    <div className="space-y-3 pt-2 border-t border-[var(--rm-border)]">
                      <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                        <div>
                          <label className="block text-[11px] font-bold text-[var(--rm-ink-muted)] mb-1">
                            {t('hotelStaff.usernameLabel')}
                          </label>
                          <input
                            type="text"
                            required
                            value={form.accessUsername}
                            onChange={(e) =>
                              setForm((p) => ({ ...p, accessUsername: e.target.value }))
                            }
                            placeholder={t('hotelStaff.usernamePlaceholder')}
                            className="w-full rounded-xl border border-[var(--rm-border)] bg-[var(--rm-surface)] px-3 py-2 text-[var(--rm-ink)]"
                          />
                        </div>
                        <div>
                          <label className="block text-[11px] font-bold text-[var(--rm-ink-muted)] mb-1">
                            {t('hotelStaff.pmsProfileLabel')}
                          </label>
                          <select
                            value={form.accessRole}
                            onChange={(e) =>
                              setForm((p) => ({
                                ...p,
                                accessRole: e.target.value as 'MANAGER' | 'CASHIER' | 'WAITER',
                              }))
                            }
                            className="w-full rounded-xl border border-[var(--rm-border)] bg-[var(--rm-surface)] px-3 py-2 text-[var(--rm-ink)]"
                          >
                            {HOTEL_ACCESS_ROLE_OPTIONS.filter(
                              (opt) => !(isManager && opt.role === 'MANAGER'),
                            ).map((opt) => (
                              <option key={opt.role} value={opt.role}>
                                {t(`hotelStaff.accessRoles.${opt.role}.label`, { defaultValue: opt.label })}
                              </option>
                            ))}
                          </select>
                        </div>
                      </div>
                      <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                        <div>
                          <label className="block text-[11px] font-bold text-[var(--rm-ink-muted)] mb-1">
                            {t('hotelStaff.passwordMinLabel')}
                          </label>
                          <PasswordInput
                            required
                            minLength={8}
                            value={form.accessPassword}
                            onChange={(e) =>
                              setForm((p) => ({ ...p, accessPassword: e.target.value }))
                            }
                            className="w-full rounded-xl border border-[var(--rm-border)] bg-[var(--rm-surface)] px-3 py-2 text-[var(--rm-ink)]"
                          />
                        </div>
                        <div>
                          <label className="block text-[11px] font-bold text-[var(--rm-ink-muted)] mb-1">
                            {t('hotelStaff.pinOptionalLabel')}
                          </label>
                          <input
                            type="text"
                            inputMode="numeric"
                            maxLength={6}
                            value={form.accessPin}
                            onChange={(e) => setForm((p) => ({ ...p, accessPin: e.target.value }))}
                            placeholder={t('hotelStaff.pinPlaceholder')}
                            className="w-full rounded-xl border border-[var(--rm-border)] bg-[var(--rm-surface)] px-3 py-2 text-[var(--rm-ink)]"
                          />
                        </div>
                      </div>
                    </div>
                  )}
                </div>
              )}
            </div>

            <div className="flex items-center justify-end gap-2 px-5 py-3.5 border-t border-[var(--rm-border)] bg-[var(--rm-surface-soft)]/60 shrink-0">
              <button
                type="button"
                onClick={() => setShowEditor(false)}
                className="rounded-xl border border-[var(--rm-border)] px-3.5 py-2 text-xs font-bold text-[var(--rm-ink)] cursor-pointer"
              >
                {t('hotelStaff.cancel')}
              </button>
              <button
                type="submit"
                disabled={saving}
                className="rounded-xl bg-[#2E8A73] px-4 py-2 text-xs font-bold text-white hover:bg-[#23725E] disabled:opacity-60 cursor-pointer"
              >
                {saving
                  ? t('hotelStaff.saving')
                  : editingEmployee
                    ? t('hotelStaff.updateBtn')
                    : t('hotelStaff.addToHotelTeamBtn')}
              </button>
            </div>
          </form>
        </div>
      )}

      {/* Modal: PMS Access & Hotel-Only Permissions */}
      {accessTarget && (
        <div className="fixed inset-0 z-50 flex items-center justify-center bg-black/50 p-4">
          <form
            onSubmit={handleSaveAccess}
            className="w-full max-w-xl rounded-2xl border border-[var(--rm-border)] bg-[var(--rm-surface)] shadow-xl overflow-hidden flex flex-col max-h-[90vh]"
          >
            <div className="flex items-center justify-between px-5 py-4 border-b border-[var(--rm-border)] shrink-0">
              <div>
                <h3 className="text-sm font-extrabold text-[var(--rm-ink)]">
                  {t('hotelStaff.accessModalTitle', { name: accessTarget.fullName })}
                </h3>
                <p className="text-[11px] text-[var(--rm-ink-muted)]">
                  {t('hotelStaff.accessModalSubtitle', { jobTitle: accessTarget.jobTitle })}
                  {accessTarget.access ? ` (${getRoleLabel(accessTarget.access.role as 'MANAGER')})` : ''}
                </p>
              </div>
              <button
                type="button"
                onClick={() => setAccessTarget(null)}
                className="p-1.5 rounded-lg text-[var(--rm-ink-muted)] hover:bg-[var(--rm-surface-soft)] cursor-pointer"
              >
                <X className="w-4 h-4" />
              </button>
            </div>

            <div className="p-5 space-y-4 overflow-y-auto text-xs">
              <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                <div>
                  <label className="block text-[11px] font-bold text-[var(--rm-ink-muted)] mb-1">
                    {t('hotelStaff.usernameShortLabel')}
                  </label>
                  <input
                    type="text"
                    required={!accessForm.email.trim()}
                    value={accessForm.username}
                    onChange={(e) => setAccessForm((p) => ({ ...p, username: e.target.value }))}
                    className="w-full rounded-xl border border-[var(--rm-border)] bg-[var(--rm-surface-soft)] px-3 py-2 text-[var(--rm-ink)]"
                  />
                </div>
                <div>
                  <label className="block text-[11px] font-bold text-[var(--rm-ink-muted)] mb-1">
                    {t('hotelStaff.pmsProfileLabel')}
                  </label>
                  <select
                    value={accessForm.role}
                    onChange={(e) => {
                      const nextRole = e.target.value as 'MANAGER' | 'CASHIER' | 'WAITER';
                      const preset = HOTEL_ACCESS_ROLE_OPTIONS.find((r) => r.role === nextRole);
                      setAccessForm((p) => ({
                        ...p,
                        role: nextRole,
                        customPermissions: preset ? [...preset.defaultPerms] : ['hotel:read'],
                      }));
                    }}
                    className="w-full rounded-xl border border-[var(--rm-border)] bg-[var(--rm-surface-soft)] px-3 py-2 text-[var(--rm-ink)]"
                  >
                    {HOTEL_ACCESS_ROLE_OPTIONS.filter(
                      (opt) => !(isManager && opt.role === 'MANAGER'),
                    ).map((opt) => (
                      <option key={opt.role} value={opt.role}>
                        {t(`hotelStaff.accessRoles.${opt.role}.label`, { defaultValue: opt.label })}
                      </option>
                    ))}
                  </select>
                </div>
              </div>

              <div className="grid grid-cols-1 sm:grid-cols-3 gap-3">
                <div>
                  <label className="block text-[11px] font-bold text-[var(--rm-ink-muted)] mb-1">
                    {accessTarget.access ? t('hotelStaff.newPasswordLabel') : t('hotelStaff.passwordRequiredLabel')}
                  </label>
                  <PasswordInput
                    required={!accessTarget.access}
                    minLength={8}
                    value={accessForm.password}
                    onChange={(e) => setAccessForm((p) => ({ ...p, password: e.target.value }))}
                    placeholder={accessTarget.access ? t('hotelStaff.leaveBlankPlaceholder') : t('hotelStaff.min8Placeholder')}
                    className="w-full rounded-xl border border-[var(--rm-border)] bg-[var(--rm-surface-soft)] px-3 py-2 text-[var(--rm-ink)]"
                  />
                </div>
                <div>
                  <label className="block text-[11px] font-bold text-[var(--rm-ink-muted)] mb-1">
                    {t('hotelStaff.pinShortLabel')}
                  </label>
                  <input
                    type="text"
                    inputMode="numeric"
                    maxLength={6}
                    value={accessForm.pin}
                    onChange={(e) => setAccessForm((p) => ({ ...p, pin: e.target.value }))}
                    placeholder={t('hotelStaff.optionalPlaceholder')}
                    className="w-full rounded-xl border border-[var(--rm-border)] bg-[var(--rm-surface-soft)] px-3 py-2 text-[var(--rm-ink)]"
                  />
                </div>
                <div>
                  <label className="block text-[11px] font-bold text-[var(--rm-ink-muted)] mb-1">
                    {t('hotelStaff.accountStatusLabel')}
                  </label>
                  <select
                    value={accessForm.status}
                    onChange={(e) =>
                      setAccessForm((p) => ({
                        ...p,
                        status: e.target.value as 'ACTIVE' | 'SUSPENDED',
                      }))
                    }
                    className="w-full rounded-xl border border-[var(--rm-border)] bg-[var(--rm-surface-soft)] px-3 py-2 text-[var(--rm-ink)]"
                  >
                    <option value="ACTIVE">{t('hotelStaff.accountActive')}</option>
                    <option value="SUSPENDED">{t('hotelStaff.accountSuspended')}</option>
                  </select>
                </div>
              </div>

              <div className="space-y-2">
                <p className="text-[11px] font-bold text-[var(--rm-ink-muted)] uppercase tracking-wider">
                  {t('hotelStaff.allowedHotelPerms')}
                </p>
                <div className="grid grid-cols-1 sm:grid-cols-2 gap-2">
                  {HOTEL_PERM_META.map((meta) => {
                    const allowed =
                      currentRoleCeiling.length === 0 || currentRoleCeiling.includes(meta.key);
                    const checked = accessForm.customPermissions.includes(meta.key);
                    return (
                      <label
                        key={meta.key}
                        className={`flex items-start gap-2.5 rounded-xl border p-2.5 ${
                          allowed
                            ? checked
                              ? 'border-[#2E8A73] bg-[#2E8A73]/5 cursor-pointer'
                              : 'border-[var(--rm-border)] cursor-pointer'
                            : 'border-[var(--rm-border)] opacity-45 cursor-not-allowed'
                        }`}
                      >
                        <input
                          type="checkbox"
                          disabled={!allowed}
                          checked={checked}
                          onChange={() => handleToggleAccessPerm(meta.key)}
                          className="mt-0.5 h-3.5 w-3.5 accent-[#2E8A73]"
                        />
                        <div className="min-w-0">
                          <div className="font-bold text-[var(--rm-ink)]">
                            {t(`hotelStaff.perms.${meta.key}.label`, { defaultValue: meta.label })}
                          </div>
                          <div className="text-[10px] text-[var(--rm-ink-muted)]">
                            {t(`hotelStaff.perms.${meta.key}.desc`, { defaultValue: meta.description })}
                          </div>
                        </div>
                      </label>
                    );
                  })}
                </div>
              </div>
            </div>

            <div className="flex items-center justify-end gap-2 px-5 py-3.5 border-t border-[var(--rm-border)] bg-[var(--rm-surface-soft)]/60 shrink-0">
              <button
                type="button"
                onClick={() => setAccessTarget(null)}
                className="rounded-xl border border-[var(--rm-border)] px-3.5 py-2 text-xs font-bold text-[var(--rm-ink)] cursor-pointer"
              >
                {t('hotelStaff.cancel')}
              </button>
              <button
                type="submit"
                disabled={saving}
                className="rounded-xl bg-[#2E8A73] px-4 py-2 text-xs font-bold text-white hover:bg-[#23725E] disabled:opacity-60 cursor-pointer"
              >
                {saving
                  ? t('hotelStaff.saving')
                  : accessTarget.access
                    ? t('hotelStaff.updateAccessBtn')
                    : t('hotelStaff.createAccessBtn')}
              </button>
            </div>
          </form>
        </div>
      )}

      {/* Modal: Quick Hotel Payroll Slip */}
      {payrollTarget && (
        <div className="fixed inset-0 z-50 flex items-center justify-center bg-black/50 p-4">
          <form
            onSubmit={handleCreatePayroll}
            className="w-full max-w-md rounded-2xl border border-[var(--rm-border)] bg-[var(--rm-surface)] shadow-xl overflow-hidden"
          >
            <div className="flex items-center justify-between px-5 py-4 border-b border-[var(--rm-border)]">
              <div>
                <h3 className="text-sm font-extrabold text-[var(--rm-ink)]">
                  {t('hotelStaff.payrollModalTitle')}
                </h3>
                <p className="text-[11px] text-[var(--rm-ink-muted)]">
                  {payrollTarget.fullName} · {payrollTarget.jobTitle}
                </p>
              </div>
              <button
                type="button"
                onClick={() => setPayrollTarget(null)}
                className="p-1.5 rounded-lg text-[var(--rm-ink-muted)] hover:bg-[var(--rm-surface-soft)] cursor-pointer"
              >
                <X className="w-4 h-4" />
              </button>
            </div>
            <div className="p-5 space-y-3 text-xs">
              <div className="grid grid-cols-2 gap-3">
                <div>
                  <label className="block text-[11px] font-bold text-[var(--rm-ink-muted)] mb-1">
                    {t('hotelStaff.periodLabel')}
                  </label>
                  <input
                    type="month"
                    required
                    value={payrollForm.periodMonth}
                    onChange={(e) =>
                      setPayrollForm((p) => ({ ...p, periodMonth: e.target.value }))
                    }
                    className="w-full rounded-xl border border-[var(--rm-border)] bg-[var(--rm-surface-soft)] px-3 py-2 text-[var(--rm-ink)]"
                  />
                </div>
                <div>
                  <label className="block text-[11px] font-bold text-[var(--rm-ink-muted)] mb-1">
                    {t('hotelStaff.statusLabel')}
                  </label>
                  <select
                    value={payrollForm.status}
                    onChange={(e) =>
                      setPayrollForm((p) => ({
                        ...p,
                        status: e.target.value as 'DRAFT' | 'PAID',
                      }))
                    }
                    className="w-full rounded-xl border border-[var(--rm-border)] bg-[var(--rm-surface-soft)] px-3 py-2 text-[var(--rm-ink)]"
                  >
                    <option value="DRAFT">{t('hotelStaff.draftOption')}</option>
                    <option value="PAID">{t('hotelStaff.paidOption')}</option>
                  </select>
                </div>
              </div>
              <div className="grid grid-cols-3 gap-2.5">
                <div>
                  <label className="block text-[11px] font-bold text-[var(--rm-ink-muted)] mb-1">
                    {t('hotelStaff.baseSalaryShort')}
                  </label>
                  <input
                    type="number"
                    min={0}
                    value={payrollForm.baseSalaryXof}
                    onChange={(e) =>
                      setPayrollForm((p) => ({ ...p, baseSalaryXof: Number(e.target.value) }))
                    }
                    className="w-full rounded-xl border border-[var(--rm-border)] bg-[var(--rm-surface-soft)] px-2.5 py-2 text-[var(--rm-ink)] tabular-nums"
                  />
                </div>
                <div>
                  <label className="block text-[11px] font-bold text-[var(--rm-ink-muted)] mb-1">
                    {t('hotelStaff.bonusLabel')}
                  </label>
                  <input
                    type="number"
                    min={0}
                    value={payrollForm.bonusXof}
                    onChange={(e) =>
                      setPayrollForm((p) => ({ ...p, bonusXof: Number(e.target.value) }))
                    }
                    className="w-full rounded-xl border border-[var(--rm-border)] bg-[var(--rm-surface-soft)] px-2.5 py-2 text-[var(--rm-ink)] tabular-nums"
                  />
                </div>
                <div>
                  <label className="block text-[11px] font-bold text-[var(--rm-ink-muted)] mb-1">
                    {t('hotelStaff.deductionLabel')}
                  </label>
                  <input
                    type="number"
                    min={0}
                    value={payrollForm.deductionXof}
                    onChange={(e) =>
                      setPayrollForm((p) => ({ ...p, deductionXof: Number(e.target.value) }))
                    }
                    className="w-full rounded-xl border border-[var(--rm-border)] bg-[var(--rm-surface-soft)] px-2.5 py-2 text-[var(--rm-ink)] tabular-nums"
                  />
                </div>
              </div>
              <div className="rounded-xl border border-[var(--rm-border)] bg-[var(--rm-surface-soft)] px-3 py-2 flex items-center justify-between">
                <span className="font-semibold text-[var(--rm-ink-muted)]">{t('hotelStaff.netPayLabel')}</span>
                <span className="font-extrabold tabular-nums text-[var(--rm-ink)]">
                  {formatFcfa(
                    Math.max(
                      0,
                      (Number(payrollForm.baseSalaryXof) || 0) +
                        (Number(payrollForm.bonusXof) || 0) -
                        (Number(payrollForm.deductionXof) || 0),
                    ),
                  )}
                </span>
              </div>
            </div>
            <div className="flex items-center justify-end gap-2 px-5 py-3.5 border-t border-[var(--rm-border)] bg-[var(--rm-surface-soft)]/60">
              <button
                type="button"
                onClick={() => setPayrollTarget(null)}
                className="rounded-xl border border-[var(--rm-border)] px-3.5 py-2 text-xs font-bold text-[var(--rm-ink)] cursor-pointer"
              >
                {t('hotelStaff.cancel')}
              </button>
              <button
                type="submit"
                disabled={saving}
                className="rounded-xl bg-[#2E8A73] px-4 py-2 text-xs font-bold text-white hover:bg-[#23725E] disabled:opacity-60 cursor-pointer"
              >
                {saving ? t('hotelStaff.creating') : t('hotelStaff.savePayrollBtn')}
              </button>
            </div>
          </form>
        </div>
      )}

      {/* Modal: Confirm Delete */}
      {deleteTarget && (
        <div className="fixed inset-0 z-50 flex items-center justify-center bg-black/50 p-4">
          <div className="w-full max-w-sm rounded-2xl border border-[var(--rm-border)] bg-[var(--rm-surface)] p-5 shadow-xl space-y-4">
            <div>
              <h3 className="text-sm font-extrabold text-[var(--rm-ink)]">
                {t('hotelStaff.deleteConfirmTitle', { name: deleteTarget.fullName })}
              </h3>
              <p className="mt-1 text-xs text-[var(--rm-ink-muted)]">
                {t('hotelStaff.deleteConfirmDesc', { jobTitle: deleteTarget.jobTitle })}
                {deleteTarget.access ? t('hotelStaff.deleteConfirmRevoke') : ''}
              </p>
            </div>
            <div className="flex items-center justify-end gap-2">
              <button
                type="button"
                onClick={() => setDeleteTarget(null)}
                className="rounded-xl border border-[var(--rm-border)] px-3.5 py-2 text-xs font-bold text-[var(--rm-ink)] cursor-pointer"
              >
                {t('hotelStaff.cancel')}
              </button>
              <button
                type="button"
                disabled={saving}
                onClick={() => void handleConfirmDelete()}
                className="rounded-xl bg-rose-600 px-3.5 py-2 text-xs font-bold text-white hover:bg-rose-700 disabled:opacity-60 cursor-pointer"
              >
                {t('hotelStaff.deleteBtn')}
              </button>
            </div>
          </div>
        </div>
      )}
    </RestaurantLayout>
  );
}
