import type { MenuCategory, MenuItem, MenuOptionGroup } from '../../../types';

export interface MenuItemSheetSubmitPayload {
  categoryId: string;
  name: string;
  description: string;
  priceXof: number;
  costPriceXof: number;
  imageUrl: string | null;
  available: boolean;
  stockTrackingEnabled: boolean;
  stockQuantity?: number | null;
  stockMinQuantity: number;
  sortOrder: number;
  portions: Array<{
    id?: string;
    label: string;
    priceXof: number;
    costPriceXof?: number | null;
    stockMultiplier: number;
    isDefault: boolean;
    active: boolean;
  }>;
  options: Array<{ id?: string; label: string; priceDeltaXof: number }>;
  optionGroups: MenuOptionGroup[];
}

export interface DraftPortionRow {
  localId: string;
  id?: string;
  label: string;
  priceXof: number;
  stockMultiplier: number;
  isDefault: boolean;
  active: boolean;
}

export interface DraftOptionRow {
  localId: string;
  id?: string;
  label: string;
  priceDeltaXof: number;
}

export interface DraftOptionGroupRow {
  localId: string;
  id: string;
  name: string;
  required: boolean;
  multiple: boolean;
  choices: DraftOptionRow[];
}

export interface MenuItemSheetModalProps {
  open: boolean;
  editingItem: MenuItem | null;
  categories: MenuCategory[];
  onClose: () => void;
  onSubmit: (
    payload: MenuItemSheetSubmitPayload,
    editingItemId?: string,
  ) => Promise<void>;
}

