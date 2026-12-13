import type { UserRole } from '../entities/types.js';

export type Permission =
  | 'POS_SELL'
  | 'POS_RETURN'
  | 'POS_VOID_INVOICE'
  | 'CATALOG_EDIT'
  | 'CATALOG_DELETE'
  | 'PURCHASE_CREATE'
  | 'PURCHASE_EDIT_PRICE'
  | 'INVENTORY_ADJUST'
  | 'VIEW_PROFIT_NUMBERS'
  | 'MANAGE_USERS'
  | 'BACKUP_RESTORE';

const ROLE_PERMISSIONS: Record<UserRole, Permission[]> = {
  OWNER: [
    'POS_SELL',
    'POS_RETURN',
    'POS_VOID_INVOICE',
    'CATALOG_EDIT',
    'CATALOG_DELETE',
    'PURCHASE_CREATE',
    'PURCHASE_EDIT_PRICE',
    'INVENTORY_ADJUST',
    'VIEW_PROFIT_NUMBERS',
    'MANAGE_USERS',
    'BACKUP_RESTORE',
  ],
  PHARMACIST: [
    'POS_SELL',
    'POS_RETURN',
    'CATALOG_EDIT',
    'PURCHASE_CREATE',
    'INVENTORY_ADJUST',
  ],
  ASSISTANT: [
    'POS_SELL',
    'POS_RETURN',
  ],
};

export function hasPermission(role: UserRole, permission: Permission): boolean {
  return ROLE_PERMISSIONS[role]?.includes(permission) ?? false;
}

export function getRoleLabelArabic(role: UserRole): string {
  switch (role) {
    case 'OWNER':
      return 'مالك الصيدلية';
    case 'PHARMACIST':
      return 'صيدلي وردية';
    case 'ASSISTANT':
      return 'مساعد صيدلي / كاشير';
  }
}
