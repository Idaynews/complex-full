import crypto from 'node:crypto';
import bcrypt from 'bcryptjs';
import { getKnex, withTransaction } from '../../db.ts';
import { type AuthContext, recordAudit } from '../../auth.ts';
import { ROLE_PERMISSION_CEILING } from '../../rbac.ts';
import { broadcastRestaurantEvent } from '../../ws.ts';
import { AppError } from '../errors.ts';
import { assertTenantId } from './shared.ts';
import type { Permission, Role } from '../../../types/index.ts';
import {
  HOTEL_STAFF_DEPARTMENTS,
  HOTEL_STAFF_DEPARTMENT_LABELS,
  type HotelContractType,
  type HotelEmployee,
  type HotelEmployeeAccess,
  type HotelEmploymentStatus,
  type HotelStaffDepartment,
  type HotelStaffSummary,
} from '../../../shared/hotel.ts';

import { newId } from './hotelSharedUtils.ts';

/**
 * Only these permissions may ever be granted to a strictly HOTEL-scoped login account.
 * No restaurant POS, orders, kitchen, dining floor, menu, stocks or table reservations rights.
 */
export const HOTEL_ALLOWED_PERMISSIONS: Permission[] = [
  'dashboard:read',
  'hotel:read',
  'hotel:write',
  'hotel:manage',
  'finance:read',
  'finance:write',
  'staff:read',
  'staff:manage',
  'settings:read',
  'settings:write',
  'audit:read',
];

function defaultHotelPermissionsForRole(role: 'MANAGER' | 'CASHIER' | 'WAITER'): Permission[] {
  if (role === 'MANAGER') {
    return [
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
    ];
  }
  if (role === 'CASHIER') {
    return ['hotel:read', 'hotel:write'];
  }
  return ['hotel:read'];
}

function sanitizeHotelPermissions(
  role: 'MANAGER' | 'CASHIER' | 'WAITER',
  requested?: string[],
): Permission[] {
  const roleCeiling = ROLE_PERMISSION_CEILING[role] || [];
  const allowedSet = new Set<Permission>(
    HOTEL_ALLOWED_PERMISSIONS.filter((p) => roleCeiling.includes(p)),
  );
  if (!requested || requested.length === 0) {
    return defaultHotelPermissionsForRole(role).filter((p) => allowedSet.has(p));
  }
  const filtered = Array.from(
    new Set(requested.filter((p): p is Permission => allowedSet.has(p as Permission))),
  );
  if (filtered.length === 0) {
    throw new AppError(400, 'Sélectionnez au moins une permission hôtel valide pour ce rôle.');
  }
  // Ensure hotel:read accompanies write/manage
  if (
    (filtered.includes('hotel:write') || filtered.includes('hotel:manage')) &&
    !filtered.includes('hotel:read')
  ) {
    filtered.unshift('hotel:read');
  }
  return filtered;
}

function parseJsonPermissions(raw: unknown): string[] {
  try {
    const parsed = JSON.parse(String(raw || '[]'));
    return Array.isArray(parsed) ? parsed.map(String) : [];
  } catch {
    return [];
  }
}

function mapEmployeeRow(row: Record<string, unknown>): HotelEmployee {
  let access: HotelEmployeeAccess | null = null;
  if (row.linked_user_id && row.linked_member_id && row.u_id) {
    access = {
      userId: String(row.u_id),
      memberId: String(row.linked_member_id),
      role: String(row.rm_role || 'CASHIER'),
      username: row.u_username ? String(row.u_username) : null,
      email: row.u_email ? String(row.u_email) : null,
      status: String(row.rm_status || 'ACTIVE'),
      hasPin: Boolean(row.u_has_pin),
      customPermissions: parseJsonPermissions(row.rm_custom_permissions_json),
      entityScope: String(row.rm_entity_scope || 'HOTEL'),
    };
  }
  return {
    id: String(row.id),
    restaurantId: String(row.restaurant_id),
    matricule: String(row.matricule || ''),
    fullName: String(row.full_name || ''),
    department: String(row.department || 'RECEPTION') as HotelStaffDepartment,
    jobTitle: String(row.job_title || ''),
    contractType: String(row.contract_type || 'CDI') as HotelContractType,
    employmentStatus: String(row.employment_status || 'ACTIVE') as HotelEmploymentStatus,
    baseSalaryXof: Math.max(0, Math.round(Number(row.base_salary_xof || 0))),
    shiftLabel: String(row.shift_label || ''),
    phone: String(row.phone || ''),
    email: String(row.email || ''),
    hireDate: String(row.hire_date || ''),
    emergencyContact: String(row.emergency_contact || ''),
    notes: String(row.notes || ''),
    linkedUserId: row.linked_user_id ? String(row.linked_user_id) : null,
    linkedMemberId: row.linked_member_id ? String(row.linked_member_id) : null,
    access,
    createdAt: String(row.created_at || ''),
    updatedAt: String(row.updated_at || ''),
  };
}

function buildSummary(employees: HotelEmployee[]): HotelStaffSummary {
  const activeCount = employees.filter((e) => e.employmentStatus === 'ACTIVE').length;
  const onLeaveCount = employees.filter((e) => e.employmentStatus === 'ON_LEAVE').length;
  const inactiveCount = employees.filter((e) => e.employmentStatus === 'INACTIVE').length;
  const withAccessCount = employees.filter((e) => e.access && e.access.status === 'ACTIVE').length;
  const monthlyPayrollXof = employees
    .filter((e) => e.employmentStatus !== 'INACTIVE')
    .reduce((sum, e) => sum + e.baseSalaryXof, 0);

  const deptMap = new Map<HotelStaffDepartment, { count: number; payrollXof: number }>();
  for (const e of employees) {
    if (e.employmentStatus === 'INACTIVE') continue;
    const prev = deptMap.get(e.department) || { count: 0, payrollXof: 0 };
    prev.count += 1;
    prev.payrollXof += e.baseSalaryXof;
    deptMap.set(e.department, prev);
  }

  const byDepartment = HOTEL_STAFF_DEPARTMENTS.map((department) => {
    const entry = deptMap.get(department) || { count: 0, payrollXof: 0 };
    return {
      department,
      label: HOTEL_STAFF_DEPARTMENT_LABELS[department],
      count: entry.count,
      payrollXof: entry.payrollXof,
    };
  }).filter((d) => d.count > 0);

  return {
    totalCount: employees.length,
    activeCount,
    onLeaveCount,
    inactiveCount,
    withAccessCount,
    monthlyPayrollXof,
    byDepartment,
  };
}

async function fetchEmployeeJoined(
  conn: ReturnType<typeof getKnex>,
  rid: string,
  id: string,
): Promise<HotelEmployee | null> {
  const row = (await conn('hotel_employees as he')
    .leftJoin('restaurant_members as rm', function () {
      this.on('rm.id', '=', 'he.linked_member_id').andOnVal('rm.restaurant_id', '=', rid);
    })
    .leftJoin('users as u', 'u.id', 'he.linked_user_id')
    .where('he.restaurant_id', rid)
    .andWhere('he.id', id)
    .select(
      'he.*',
      'u.id as u_id',
      'u.username as u_username',
      'u.email as u_email',
      conn.raw("CASE WHEN u.pin_hash IS NOT NULL AND u.pin_hash != '' THEN 1 ELSE 0 END as u_has_pin"),
      'rm.role as rm_role',
      'rm.status as rm_status',
      'rm.entity_scope as rm_entity_scope',
      'rm.custom_permissions_json as rm_custom_permissions_json',
    )
    .first()) as Record<string, unknown> | undefined;
  return row ? mapEmployeeRow(row) : null;
}

export async function listHotelEmployees(
  rid: string,
  filters?: { department?: string; status?: string; search?: string },
): Promise<{
  employees: HotelEmployee[];
  summary: HotelStaffSummary;
  allowedPermissions: Permission[];
  roleCeilings: Record<string, Permission[]>;
}> {
  assertTenantId(rid);
  const kx = getKnex();
  let query = kx('hotel_employees as he')
    .leftJoin('restaurant_members as rm', function () {
      this.on('rm.id', '=', 'he.linked_member_id').andOnVal('rm.restaurant_id', '=', rid);
    })
    .leftJoin('users as u', 'u.id', 'he.linked_user_id')
    .where('he.restaurant_id', rid)
    .select(
      'he.*',
      'u.id as u_id',
      'u.username as u_username',
      'u.email as u_email',
      kx.raw("CASE WHEN u.pin_hash IS NOT NULL AND u.pin_hash != '' THEN 1 ELSE 0 END as u_has_pin"),
      'rm.role as rm_role',
      'rm.status as rm_status',
      'rm.entity_scope as rm_entity_scope',
      'rm.custom_permissions_json as rm_custom_permissions_json',
    )
    .orderBy('he.department', 'asc')
    .orderBy('he.full_name', 'asc');

  if (filters?.department && filters.department !== 'ALL') {
    query = query.andWhere('he.department', filters.department);
  }
  if (filters?.status && filters.status !== 'ALL') {
    query = query.andWhere('he.employment_status', filters.status);
  }

  const allRows = (await query) as Array<Record<string, unknown>>;
  let employees = allRows.map(mapEmployeeRow);

  if (filters?.search && filters.search.trim()) {
    const q = filters.search.trim().toLowerCase();
    employees = employees.filter(
      (e) =>
        e.fullName.toLowerCase().includes(q) ||
        e.jobTitle.toLowerCase().includes(q) ||
        e.matricule.toLowerCase().includes(q) ||
        e.phone.toLowerCase().includes(q) ||
        e.email.toLowerCase().includes(q),
    );
  }

  // Always compute summary over the full hotel roster (unfiltered)
  const fullRows =
    filters?.department || filters?.status || filters?.search
      ? ((await kx('hotel_employees as he')
          .leftJoin('restaurant_members as rm', function () {
            this.on('rm.id', '=', 'he.linked_member_id').andOnVal('rm.restaurant_id', '=', rid);
          })
          .leftJoin('users as u', 'u.id', 'he.linked_user_id')
          .where('he.restaurant_id', rid)
          .select(
            'he.*',
            'u.id as u_id',
            'rm.status as rm_status',
            'rm.entity_scope as rm_entity_scope',
          )) as Array<Record<string, unknown>>).map(mapEmployeeRow)
      : employees;

  const filteredCeilings: Record<string, Permission[]> = {
    MANAGER: HOTEL_ALLOWED_PERMISSIONS.filter((p) => ROLE_PERMISSION_CEILING.MANAGER.includes(p)),
    CASHIER: HOTEL_ALLOWED_PERMISSIONS.filter((p) => ROLE_PERMISSION_CEILING.CASHIER.includes(p)),
    WAITER: HOTEL_ALLOWED_PERMISSIONS.filter((p) => ROLE_PERMISSION_CEILING.WAITER.includes(p)),
  };

  return {
    employees,
    summary: buildSummary(fullRows),
    allowedPermissions: HOTEL_ALLOWED_PERMISSIONS,
    roleCeilings: filteredCeilings,
  };
}

export async function createHotelEmployee(
  rid: string,
  auth: AuthContext,
  input: {
    matricule?: string;
    fullName: string;
    department: HotelStaffDepartment;
    jobTitle: string;
    contractType?: HotelContractType;
    employmentStatus?: HotelEmploymentStatus;
    baseSalaryXof?: number;
    shiftLabel?: string;
    phone?: string;
    email?: string;
    hireDate?: string;
    emergencyContact?: string;
    notes?: string;
    createAccess?: boolean;
    accessUsername?: string;
    accessRole?: 'MANAGER' | 'CASHIER' | 'WAITER';
    accessPassword?: string;
    accessPin?: string;
    accessPermissions?: string[];
  },
): Promise<HotelEmployee> {
  assertTenantId(rid);
  const now = new Date().toISOString();
  const employeeId = newId('hemp');

  const created = await withTransaction(async (trx) => {
    let linkedUserId: string | null = null;
    let linkedMemberId: string | null = null;

    if (input.createAccess) {
      const role = input.accessRole || 'CASHIER';
      if (role === 'MANAGER' && auth.role === 'MANAGER') {
        throw new AppError(403, 'Un gérant ne peut pas créer un compte Directeur Hôtel.');
      }

      const rawUsername = (input.accessUsername || '').trim().toLowerCase();
      const rawEmail = (input.email || '').trim().toLowerCase();
      if (!rawUsername && !rawEmail) {
        throw new AppError(
          400,
          'Renseignez un identifiant de connexion ou une adresse e-mail pour activer l’accès PMS.',
        );
      }
      if (rawUsername && !/^[a-z0-9._-]{3,40}$/.test(rawUsername)) {
        throw new AppError(
          400,
          'Identifiant invalide (3 à 40 caractères : lettres, chiffres, . _ -).',
        );
      }
      const rawPassword = (input.accessPassword || '').trim();
      if (rawPassword === 'RestoMax2026!') {
        throw new AppError(400, 'Ce mot de passe générique est interdit par sécurité.');
      }
      if (rawPassword.length < 8) {
        throw new AppError(400, 'Le mot de passe PMS doit contenir au moins 8 caractères.');
      }
      const rawPin = (input.accessPin || '').trim();
      if (rawPin && !/^\d{4,6}$/.test(rawPin)) {
        throw new AppError(400, 'Le code PIN rapide doit contenir 4 à 6 chiffres.');
      }

      if (rawEmail) {
        const dupEmail = await trx('users').select('id').whereRaw('lower(email) = lower(?)', [rawEmail]).first();
        if (dupEmail) throw new AppError(409, 'Un compte existe déjà avec cette adresse e-mail.');
      }
      if (rawUsername) {
        const dupUser = await trx('users').select('id').whereRaw('lower(username) = lower(?)', [rawUsername]).first();
        if (dupUser) throw new AppError(409, 'Cet identifiant de connexion est déjà utilisé.');
      }

      const permissions = sanitizeHotelPermissions(role, input.accessPermissions);
      const passwordHash = await bcrypt.hash(rawPassword, 10);
      const pinHash = rawPin ? await bcrypt.hash(rawPin, 10) : null;
      linkedUserId = newId('usr');
      linkedMemberId = newId('mem');

      await trx('users').insert({
        id: linkedUserId,
        tenant_id: rid,
        email: rawEmail || null,
        username: rawUsername || null,
        password_hash: passwordHash,
        full_name: input.fullName.trim(),
        phone: (input.phone || '').trim() || null,
        role,
        global_role: 'USER',
        permissions_json: JSON.stringify(permissions),
        status: input.employmentStatus === 'INACTIVE' ? 'SUSPENDED' : 'ACTIVE',
        activation_pending: 0,
        invited_at: null,
        activated_at: now,
        email_verified: 1,
        pin_hash: pinHash,
        created_at: now,
      });

      await trx('restaurant_members').insert({
        id: linkedMemberId,
        restaurant_id: rid,
        user_id: linkedUserId,
        role,
        entity_scope: 'HOTEL',
        custom_permissions_json: JSON.stringify(permissions),
        status: input.employmentStatus === 'INACTIVE' ? 'SUSPENDED' : 'ACTIVE',
        employment_type: 'SALARIED',
        base_salary_xof: Math.max(0, Math.round(input.baseSalaryXof || 0)),
        hourly_rate_xof: 0,
        default_bonus_xof: 0,
        created_at: now,
      });
    }

    let matricule = (input.matricule || '').trim().toUpperCase();
    if (!matricule) {
      const countRow = await trx('hotel_employees')
        .where({ restaurant_id: rid })
        .count<{ cnt: string | number }[]>('id as cnt')
        .first();
      const nextNum = Number(countRow?.cnt || 0) + 1;
      matricule = `HTL-${String(nextNum).padStart(3, '0')}`;
    }

    await trx('hotel_employees').insert({
      id: employeeId,
      restaurant_id: rid,
      matricule,
      full_name: input.fullName.trim(),
      department: input.department,
      job_title: input.jobTitle.trim(),
      contract_type: input.contractType || 'CDI',
      employment_status: input.employmentStatus || 'ACTIVE',
      base_salary_xof: Math.max(0, Math.round(input.baseSalaryXof || 0)),
      shift_label: (input.shiftLabel || '').trim(),
      phone: (input.phone || '').trim(),
      email: (input.email || '').trim().toLowerCase(),
      hire_date: (input.hireDate || '').trim(),
      emergency_contact: (input.emergencyContact || '').trim(),
      notes: (input.notes || '').trim(),
      linked_user_id: linkedUserId,
      linked_member_id: linkedMemberId,
      created_at: now,
      updated_at: now,
    });

    await recordAudit(trx, {
      actorUserId: auth.userId,
      actorEmail: auth.email,
      actorRole: auth.role,
      restaurantId: rid,
      action: 'HOTEL_STAFF_CREATED',
      targetType: 'HOTEL_EMPLOYEE',
      targetId: employeeId,
      details: `${input.fullName.trim()} — ${input.jobTitle.trim()} (${HOTEL_STAFF_DEPARTMENT_LABELS[input.department]})${linkedUserId ? ' + accès PMS hôtel' : ''}`,
    });

    const emp = await fetchEmployeeJoined(trx as unknown as ReturnType<typeof getKnex>, rid, employeeId);
    if (!emp) throw new AppError(500, 'Erreur lors de la création du collaborateur hôtel.');
    return emp;
  });

  broadcastRestaurantEvent(rid, 'hotel:updated', { scope: 'staff', id: employeeId });
  return created;
}

export async function updateHotelEmployee(
  rid: string,
  auth: AuthContext,
  id: string,
  input: Partial<{
    matricule: string;
    fullName: string;
    department: HotelStaffDepartment;
    jobTitle: string;
    contractType: HotelContractType;
    employmentStatus: HotelEmploymentStatus;
    baseSalaryXof: number;
    shiftLabel: string;
    phone: string;
    email: string;
    hireDate: string;
    emergencyContact: string;
    notes: string;
  }>,
): Promise<HotelEmployee> {
  assertTenantId(rid);
  const now = new Date().toISOString();

  const updated = await withTransaction(async (trx) => {
    const existing = (await trx('hotel_employees')
      .where({ id, restaurant_id: rid })
      .first()) as Record<string, unknown> | undefined;
    if (!existing) throw new AppError(404, 'Collaborateur hôtel introuvable.');

    const patch: Record<string, unknown> = { updated_at: now };
    if (input.matricule !== undefined) patch.matricule = input.matricule.trim().toUpperCase();
    if (input.fullName !== undefined) patch.full_name = input.fullName.trim();
    if (input.department !== undefined) patch.department = input.department;
    if (input.jobTitle !== undefined) patch.job_title = input.jobTitle.trim();
    if (input.contractType !== undefined) patch.contract_type = input.contractType;
    if (input.employmentStatus !== undefined) patch.employment_status = input.employmentStatus;
    if (input.baseSalaryXof !== undefined) {
      patch.base_salary_xof = Math.max(0, Math.round(input.baseSalaryXof));
    }
    if (input.shiftLabel !== undefined) patch.shift_label = input.shiftLabel.trim();
    if (input.phone !== undefined) patch.phone = input.phone.trim();
    if (input.email !== undefined) patch.email = input.email.trim().toLowerCase();
    if (input.hireDate !== undefined) patch.hire_date = input.hireDate.trim();
    if (input.emergencyContact !== undefined) patch.emergency_contact = input.emergencyContact.trim();
    if (input.notes !== undefined) patch.notes = input.notes.trim();

    await trx('hotel_employees').where({ id, restaurant_id: rid }).update(patch);

    // Sync linked HOTEL-only account identity / salary / active state safely
    if (existing.linked_member_id && existing.linked_user_id) {
      const member = (await trx('restaurant_members')
        .where({ id: String(existing.linked_member_id), restaurant_id: rid })
        .first()) as Record<string, unknown> | undefined;
      if (member && String(member.entity_scope) === 'HOTEL' && String(member.role) !== 'OWNER') {
        const userPatch: Record<string, unknown> = {};
        const memPatch: Record<string, unknown> = {};
        if (input.fullName !== undefined) userPatch.full_name = input.fullName.trim();
        if (input.phone !== undefined) userPatch.phone = input.phone.trim() || null;
        if (input.baseSalaryXof !== undefined) {
          memPatch.base_salary_xof = Math.max(0, Math.round(input.baseSalaryXof));
        }
        if (input.employmentStatus === 'INACTIVE') {
          memPatch.status = 'SUSPENDED';
          userPatch.status = 'SUSPENDED';
        } else if (input.employmentStatus === 'ACTIVE') {
          memPatch.status = 'ACTIVE';
          userPatch.status = 'ACTIVE';
        }
        if (Object.keys(userPatch).length > 0) {
          await trx('users').where({ id: String(existing.linked_user_id) }).update(userPatch);
        }
        if (Object.keys(memPatch).length > 0) {
          await trx('restaurant_members')
            .where({ id: String(existing.linked_member_id), restaurant_id: rid })
            .update(memPatch);
        }
      }
    }

    await recordAudit(trx, {
      actorUserId: auth.userId,
      actorEmail: auth.email,
      actorRole: auth.role,
      restaurantId: rid,
      action: 'HOTEL_STAFF_UPDATED',
      targetType: 'HOTEL_EMPLOYEE',
      targetId: id,
      details: `${String(patch.full_name || existing.full_name)} — ${String(patch.job_title || existing.job_title)}`,
    });

    const emp = await fetchEmployeeJoined(trx as unknown as ReturnType<typeof getKnex>, rid, id);
    if (!emp) throw new AppError(404, 'Collaborateur hôtel introuvable.');
    return emp;
  });

  broadcastRestaurantEvent(rid, 'hotel:updated', { scope: 'staff', id });
  return updated;
}

export async function upsertHotelEmployeeAccess(
  rid: string,
  auth: AuthContext,
  id: string,
  input: {
    username?: string;
    email?: string;
    role?: 'MANAGER' | 'CASHIER' | 'WAITER';
    password?: string;
    pin?: string;
    status?: 'ACTIVE' | 'SUSPENDED';
    customPermissions?: string[];
  },
): Promise<HotelEmployee> {
  assertTenantId(rid);
  const now = new Date().toISOString();

  const updated = await withTransaction(async (trx) => {
    const existing = (await trx('hotel_employees')
      .where({ id, restaurant_id: rid })
      .first()) as Record<string, unknown> | undefined;
    if (!existing) throw new AppError(404, 'Collaborateur hôtel introuvable.');

    // Case A: Employee already has a linked HOTEL-only account
    if (existing.linked_member_id && existing.linked_user_id) {
      const member = (await trx('restaurant_members')
        .where({ id: String(existing.linked_member_id), restaurant_id: rid })
        .first()) as Record<string, unknown> | undefined;
      if (!member || String(member.entity_scope) !== 'HOTEL' || String(member.role) === 'OWNER') {
        throw new AppError(403, 'Ce compte n’est pas un accès hôtel exclusif modifiable ici.');
      }

      const currentRole = String(member.role) as Role;
      const targetRole = (input.role || currentRole) as 'MANAGER' | 'CASHIER' | 'WAITER';
      if (auth.role === 'MANAGER' && (currentRole === 'MANAGER' || targetRole === 'MANAGER')) {
        throw new AppError(403, 'Un gérant ne peut pas modifier un compte Directeur Hôtel.');
      }

      const userPatch: Record<string, unknown> = {};
      const memPatch: Record<string, unknown> = {};

      if (input.role !== undefined) memPatch.role = targetRole;
      if (input.status !== undefined) {
        memPatch.status = input.status;
        userPatch.status = input.status;
      }
      if (input.username !== undefined) {
        const cleanU = input.username.trim().toLowerCase();
        if (cleanU && !/^[a-z0-9._-]{3,40}$/.test(cleanU)) {
          throw new AppError(400, 'Identifiant invalide (3 à 40 caractères : lettres, chiffres, . _ -).');
        }
        if (cleanU) {
          const dup = await trx('users').select('id').whereRaw('lower(username) = lower(?)', [cleanU]).first();
          if (dup && String(dup.id) !== String(existing.linked_user_id)) {
            throw new AppError(409, 'Cet identifiant est déjà utilisé.');
          }
        }
        userPatch.username = cleanU || null;
      }
      if (input.email !== undefined) {
        const cleanE = input.email.trim().toLowerCase();
        if (cleanE) {
          const dup = await trx('users').select('id').whereRaw('lower(email) = lower(?)', [cleanE]).first();
          if (dup && String(dup.id) !== String(existing.linked_user_id)) {
            throw new AppError(409, 'Cet e-mail est déjà utilisé.');
          }
        }
        userPatch.email = cleanE || null;
      }
      if (input.password && input.password.trim().length > 0) {
        const pw = input.password.trim();
        if (pw === 'RestoMax2026!') {
          throw new AppError(400, 'Ce mot de passe générique est interdit par sécurité.');
        }
        if (pw.length < 8) {
          throw new AppError(400, 'Le mot de passe doit contenir au moins 8 caractères.');
        }
        userPatch.password_hash = await bcrypt.hash(pw, 10);
      }
      if (input.pin !== undefined) {
        const cleanPin = input.pin.trim();
        if (cleanPin === '') {
          userPatch.pin_hash = null;
        } else if (!/^\d{4,6}$/.test(cleanPin)) {
          throw new AppError(400, 'Le code PIN rapide doit contenir 4 à 6 chiffres.');
        } else {
          userPatch.pin_hash = await bcrypt.hash(cleanPin, 10);
        }
      }
      if (input.customPermissions !== undefined || input.role !== undefined) {
        const nextPerms = sanitizeHotelPermissions(targetRole, input.customPermissions);
        memPatch.custom_permissions_json = JSON.stringify(nextPerms);
        userPatch.permissions_json = JSON.stringify(nextPerms);
      }

      if (Object.keys(userPatch).length > 0) {
        await trx('users').where({ id: String(existing.linked_user_id) }).update(userPatch);
      }
      if (Object.keys(memPatch).length > 0) {
        await trx('restaurant_members')
          .where({ id: String(existing.linked_member_id), restaurant_id: rid })
          .update(memPatch);
      }

      await recordAudit(trx, {
        actorUserId: auth.userId,
        actorEmail: auth.email,
        actorRole: auth.role,
        restaurantId: rid,
        action: 'HOTEL_STAFF_ACCESS_UPDATED',
        targetType: 'HOTEL_EMPLOYEE',
        targetId: id,
        details: `${String(existing.full_name)} · rôle=${targetRole} statut=${input.status || 'inchangé'}`,
      });
    } else {
      // Case B: Provision a new strictly HOTEL-only login account for this employee
      const role = input.role || 'CASHIER';
      if (role === 'MANAGER' && auth.role === 'MANAGER') {
        throw new AppError(403, 'Un gérant ne peut pas créer un compte Directeur Hôtel.');
      }
      const rawUsername = (input.username || '').trim().toLowerCase();
      const rawEmail = (input.email ?? String(existing.email || '')).trim().toLowerCase();
      if (!rawUsername && !rawEmail) {
        throw new AppError(400, 'Fournissez un identifiant de connexion ou une adresse e-mail.');
      }
      if (rawUsername && !/^[a-z0-9._-]{3,40}$/.test(rawUsername)) {
        throw new AppError(400, 'Identifiant invalide (3 à 40 caractères : lettres, chiffres, . _ -).');
      }
      const pw = (input.password || '').trim();
      if (pw === 'RestoMax2026!') {
        throw new AppError(400, 'Ce mot de passe générique est interdit par sécurité.');
      }
      if (pw.length < 8) {
        throw new AppError(400, 'Un mot de passe d’au moins 8 caractères est requis pour créer l’accès.');
      }
      const rawPin = (input.pin || '').trim();
      if (rawPin && !/^\d{4,6}$/.test(rawPin)) {
        throw new AppError(400, 'Le code PIN rapide doit contenir 4 à 6 chiffres.');
      }

      if (rawEmail) {
        const dup = await trx('users').select('id').whereRaw('lower(email) = lower(?)', [rawEmail]).first();
        if (dup) throw new AppError(409, 'Cet e-mail est déjà utilisé.');
      }
      if (rawUsername) {
        const dup = await trx('users').select('id').whereRaw('lower(username) = lower(?)', [rawUsername]).first();
        if (dup) throw new AppError(409, 'Cet identifiant est déjà utilisé.');
      }

      const permissions = sanitizeHotelPermissions(role, input.customPermissions);
      const userId = newId('usr');
      const memberId = newId('mem');

      await trx('users').insert({
        id: userId,
        tenant_id: rid,
        email: rawEmail || null,
        username: rawUsername || null,
        password_hash: await bcrypt.hash(pw, 10),
        full_name: String(existing.full_name),
        phone: String(existing.phone || '').trim() || null,
        role,
        global_role: 'USER',
        permissions_json: JSON.stringify(permissions),
        status: input.status || 'ACTIVE',
        activation_pending: 0,
        invited_at: null,
        activated_at: now,
        email_verified: 1,
        pin_hash: rawPin ? await bcrypt.hash(rawPin, 10) : null,
        created_at: now,
      });

      await trx('restaurant_members').insert({
        id: memberId,
        restaurant_id: rid,
        user_id: userId,
        role,
        entity_scope: 'HOTEL',
        custom_permissions_json: JSON.stringify(permissions),
        status: input.status || 'ACTIVE',
        employment_type: 'SALARIED',
        base_salary_xof: Math.max(0, Math.round(Number(existing.base_salary_xof || 0))),
        hourly_rate_xof: 0,
        default_bonus_xof: 0,
        created_at: now,
      });

      await trx('hotel_employees')
        .where({ id, restaurant_id: rid })
        .update({ linked_user_id: userId, linked_member_id: memberId, updated_at: now });

      await recordAudit(trx, {
        actorUserId: auth.userId,
        actorEmail: auth.email,
        actorRole: auth.role,
        restaurantId: rid,
        action: 'HOTEL_STAFF_ACCESS_CREATED',
        targetType: 'HOTEL_EMPLOYEE',
        targetId: id,
        details: `${String(existing.full_name)} · accès PMS hôtel créé (${role})`,
      });
    }

    const emp = await fetchEmployeeJoined(trx as unknown as ReturnType<typeof getKnex>, rid, id);
    if (!emp) throw new AppError(404, 'Collaborateur hôtel introuvable.');
    return emp;
  });

  broadcastRestaurantEvent(rid, 'hotel:updated', { scope: 'staff', id });
  return updated;
}

export async function deleteHotelEmployee(
  rid: string,
  auth: AuthContext,
  id: string,
): Promise<void> {
  assertTenantId(rid);
  await withTransaction(async (trx) => {
    const existing = (await trx('hotel_employees')
      .where({ id, restaurant_id: rid })
      .first()) as Record<string, unknown> | undefined;
    if (!existing) throw new AppError(404, 'Collaborateur hôtel introuvable.');

    if (existing.linked_user_id && String(existing.linked_user_id) === auth.userId) {
      throw new AppError(400, 'Vous ne pouvez pas supprimer votre propre fiche active.');
    }

    // Safely revoke only HOTEL-scoped linked accounts (never touch OWNER / RESTAURANT / GROUP accounts)
    if (existing.linked_member_id && existing.linked_user_id) {
      const member = (await trx('restaurant_members')
        .where({ id: String(existing.linked_member_id), restaurant_id: rid })
        .first()) as Record<string, unknown> | undefined;
      if (member && String(member.entity_scope) === 'HOTEL' && String(member.role) !== 'OWNER') {
        await trx('restaurant_members')
          .where({ id: String(existing.linked_member_id), restaurant_id: rid })
          .update({ status: 'REVOKED' });
        await trx('users')
          .where({ id: String(existing.linked_user_id) })
          .update({ status: 'SUSPENDED' });
      }
    }

    await trx('hotel_employees').where({ id, restaurant_id: rid }).delete();
    await recordAudit(trx, {
      actorUserId: auth.userId,
      actorEmail: auth.email,
      actorRole: auth.role,
      restaurantId: rid,
      action: 'HOTEL_STAFF_DELETED',
      targetType: 'HOTEL_EMPLOYEE',
      targetId: id,
      details: `${String(existing.full_name)} (${String(existing.job_title)})`,
    });
  });

  broadcastRestaurantEvent(rid, 'hotel:updated', { scope: 'staff', id });
}
