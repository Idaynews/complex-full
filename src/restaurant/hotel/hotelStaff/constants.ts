import {
  HOTEL_POSITIONS_BY_DEPARTMENT,
  type HotelContractType,
  type HotelEmploymentStatus,
  type HotelStaffDepartment,
} from '../../../shared/hotel';
import type { Permission, Role } from '../../../types';

export const HOTEL_PERM_META: {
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

export const HOTEL_ACCESS_ROLE_OPTIONS: {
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

export const STATUS_BADGE: Record<HotelEmploymentStatus, string> = {
  ACTIVE:
    'border-emerald-200 bg-emerald-50 text-emerald-700 dark:border-emerald-800/60 dark:bg-emerald-950/40 dark:text-emerald-300',
  ON_LEAVE:
    'border-amber-200 bg-amber-50 text-amber-700 dark:border-amber-800/60 dark:bg-amber-950/40 dark:text-amber-300',
  INACTIVE:
    'border-slate-200 bg-slate-100 text-slate-600 dark:border-slate-700 dark:bg-slate-800 dark:text-slate-300',
};

export function suggestUsername(fullName: string): string {
  return fullName
    .trim()
    .toLowerCase()
    .normalize('NFD')
    .replace(/[\u0300-\u036f]/g, '')
    .replace(/[^a-z0-9]+/g, '.')
    .replace(/(^\.|\.$)/g, '')
    .slice(0, 30);
}

export function emptyEmployeeForm() {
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

