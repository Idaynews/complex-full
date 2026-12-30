import type React from 'react';
import {
  BarChart3,
  BookOpen,
  Building2,
  Coins,
  LayoutDashboard,
  Package,
  Receipt,
  Settings,
  ShieldCheck,
  ShoppingBag,
  Users,
  Wallet,
} from 'lucide-react';
import type { HotelB2bDocStatus, HotelB2bDocType } from '../../../shared/hotel';

export type HotelFinanceSectionKey =
  | 'dashboard'
  | 'treasury'
  | 'register'
  | 'expenses'
  | 'suppliers'
  | 'stocks'
  | 'payroll'
  | 'customers'
  | 'accounting'
  | 'reports'
  | 'controls'
  | 'settings';

export const HOTEL_MODULES: Array<{
  key: HotelFinanceSectionKey;
  label: string;
  icon: React.ComponentType<{ className?: string }>;
}> = [
  { key: 'dashboard', label: 'Tableau de bord', icon: LayoutDashboard },
  { key: 'treasury', label: 'Finances et trésorerie', icon: Wallet },
  { key: 'register', label: 'Caisses et encaissements', icon: Coins },
  { key: 'expenses', label: 'Dépenses et charges', icon: Receipt },
  { key: 'suppliers', label: 'Achats et fournisseurs', icon: ShoppingBag },
  { key: 'stocks', label: 'Stocks et inventaires', icon: Package },
  { key: 'payroll', label: 'Personnel et rémunérations', icon: Users },
  { key: 'customers', label: 'Clients, crédits et fidélité', icon: Building2 },
  { key: 'accounting', label: 'Comptabilité SYSCOHADA', icon: BookOpen },
  { key: 'reports', label: 'Rapports et statistiques', icon: BarChart3 },
  { key: 'controls', label: 'Contrôles et journal d’audit', icon: ShieldCheck },
  { key: 'settings', label: 'Paramètres financiers', icon: Settings },
];

export const B2B_DOC_TYPE_LABELS: Record<HotelB2bDocType, string> = {
  PROFORMA: 'Proforma',
  INVOICE: 'Facture',
  CREDIT_NOTE: 'Avoir',
};

export const B2B_STATUS_LABELS: Record<HotelB2bDocStatus, string> = {
  DRAFT: 'Brouillon',
  ISSUED: 'Émise',
  PAID: 'Payée',
  CANCELLED: 'Annulée',
};

