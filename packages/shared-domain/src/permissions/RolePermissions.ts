import type { AppUser, LegacyUserRole, PermissionOverrides, UserRole, UserStatus } from '../entities/types.js';

/**
 * Central permission catalogue shared by the API (authoritative enforcement) and the PWA (UI gating).
 * Existing permission keys (POS_SELL, CATALOG_EDIT, ...) are preserved so existing checks keep working.
 */
export const ALL_PERMISSIONS = [
  // Sales
  'POS_SELL',
  'POS_RETURN',
  'POS_VOID_INVOICE',
  'SALES_VIEW_OWN',
  'SALES_VIEW_ALL',
  // Reports & accountability
  'VIEW_EMPLOYEE_PERFORMANCE',
  'VIEW_PROFIT_NUMBERS',
  'VIEW_PAYMENT_BREAKDOWN',
  'AUDIT_VIEW_ALL',
  // Medicines & inventory
  'CATALOG_EDIT',
  'CATALOG_DELETE',
  'INVENTORY_ADJUST',
  // Purchasing
  'PURCHASE_CREATE',
  'PURCHASE_EDIT_PRICE',
  'SUPPLIERS_MANAGE',
  // Team
  'STAFF_CREATE',
  'STAFF_EDIT',
  'STAFF_SUSPEND',
  // Data
  'BACKUP_EXPORT',
  // Owner-only (never assignable)
  'ADMIN_MANAGE',
  'BACKUP_RESTORE',
  'SUBSCRIPTION_MANAGE',
  'OWNERSHIP_TRANSFER',
] as const;

export type Permission = (typeof ALL_PERMISSIONS)[number];

const PERMISSION_SET: ReadonlySet<string> = new Set(ALL_PERMISSIONS);

export function isPermission(value: unknown): value is Permission {
  return typeof value === 'string' && PERMISSION_SET.has(value);
}

/** Permissions that only the Owner holds. They cannot be granted to anybody through overrides. */
export const OWNER_ONLY_PERMISSIONS: readonly Permission[] = [
  'ADMIN_MANAGE',
  'BACKUP_RESTORE',
  'SUBSCRIPTION_MANAGE',
  'OWNERSHIP_TRANSFER',
];

const NON_OWNER_PERMISSIONS: Permission[] = ALL_PERMISSIONS.filter(
  (p) => !OWNER_ONLY_PERMISSIONS.includes(p)
);

/** Default permission matrix (product behaviour). */
export const ROLE_DEFAULT_PERMISSIONS: Readonly<Record<UserRole, readonly Permission[]>> = {
  OWNER: [...ALL_PERMISSIONS],
  ADMIN: NON_OWNER_PERMISSIONS,
  STAFF: ['POS_SELL', 'POS_RETURN', 'SALES_VIEW_OWN'],
};

/**
 * Ceiling of what may ever be effective for a role, even with explicit grants.
 * Staff are limited to operational permissions; reports/team management require the Admin role.
 */
export const ROLE_PERMISSION_CEILING: Readonly<Record<UserRole, readonly Permission[]>> = {
  OWNER: [...ALL_PERMISSIONS],
  ADMIN: NON_OWNER_PERMISSIONS,
  STAFF: [
    'POS_SELL',
    'POS_RETURN',
    'POS_VOID_INVOICE',
    'SALES_VIEW_OWN',
    'CATALOG_EDIT',
    'CATALOG_DELETE',
    'INVENTORY_ADJUST',
    'PURCHASE_CREATE',
    'PURCHASE_EDIT_PRICE',
    'SUPPLIERS_MANAGE',
  ],
};

/** Grants that preserve the abilities legacy roles had before the RBAC migration. */
export const LEGACY_ROLE_GRANTS: Readonly<Record<LegacyUserRole, readonly Permission[]>> = {
  PHARMACIST: ['CATALOG_EDIT', 'PURCHASE_CREATE', 'INVENTORY_ADJUST', 'SUPPLIERS_MANAGE'],
  ASSISTANT: [],
};

/** Maps any stored role value (including legacy/unknown ones) to a current role, failing closed to STAFF. */
export function normalizeRole(raw: unknown): UserRole {
  if (raw === 'OWNER' || raw === 'ADMIN' || raw === 'STAFF') return raw;
  return 'STAFF';
}

export function isLegacyRole(raw: unknown): raw is LegacyUserRole {
  return raw === 'PHARMACIST' || raw === 'ASSISTANT';
}

export function getMemberStatus(user: Pick<AppUser, 'active' | 'status'>): UserStatus {
  if (user.status) return user.status;
  return user.active ? 'ACTIVE' : 'SUSPENDED';
}

export function isMemberActive(user: Pick<AppUser, 'active' | 'status'>): boolean {
  return getMemberStatus(user) === 'ACTIVE' && user.active !== false;
}

/**
 * Normalizes overrides for a role: removes unknown keys, owner-only keys, keys above the role ceiling,
 * duplicates, grants that are already defaults and revokes that are not defaults.
 */
export function sanitizePermissionOverrides(
  role: UserRole,
  overrides: Partial<PermissionOverrides> | undefined | null
): PermissionOverrides {
  if (role === 'OWNER' || !overrides) return { granted: [], revoked: [] };
  const defaults = new Set<Permission>(ROLE_DEFAULT_PERMISSIONS[role]);
  const ceiling = new Set<Permission>(ROLE_PERMISSION_CEILING[role]);
  const granted = [...new Set((overrides.granted ?? []).filter(isPermission))]
    .filter((p) => ceiling.has(p) && !defaults.has(p) && !OWNER_ONLY_PERMISSIONS.includes(p))
    .sort();
  const revoked = [...new Set((overrides.revoked ?? []).filter(isPermission))]
    .filter((p) => defaults.has(p) && !granted.includes(p))
    .sort();
  return { granted, revoked };
}

type PermissionSubject = Pick<AppUser, 'role' | 'permissionOverrides' | 'active' | 'status'> & {
  legacyRole?: LegacyUserRole;
};

/**
 * Effective permissions = (role defaults ∪ granted) \ revoked, clamped by the role ceiling.
 * Inactive (suspended/removed) members have no permissions at all.
 */
export function getEffectivePermissions(subject: PermissionSubject | UserRole): Set<Permission> {
  if (typeof subject === 'string') {
    return new Set(ROLE_DEFAULT_PERMISSIONS[normalizeRole(subject)]);
  }
  if (!isMemberActive(subject)) return new Set();

  const rawRole = subject.role as unknown;
  const role = normalizeRole(rawRole);
  if (role === 'OWNER') return new Set(ALL_PERMISSIONS);

  const legacy = isLegacyRole(rawRole) ? rawRole : undefined;
  const legacyGrants = legacy ? LEGACY_ROLE_GRANTS[legacy] : [];
  const overrides = sanitizePermissionOverrides(role, {
    granted: [...(subject.permissionOverrides?.granted ?? []), ...legacyGrants],
    revoked: subject.permissionOverrides?.revoked ?? [],
  });

  const ceiling = new Set<Permission>(ROLE_PERMISSION_CEILING[role]);
  const result = new Set<Permission>();
  for (const p of ROLE_DEFAULT_PERMISSIONS[role]) result.add(p);
  for (const p of overrides.granted) result.add(p);
  for (const p of overrides.revoked) result.delete(p);
  for (const p of [...result]) if (!ceiling.has(p)) result.delete(p);
  return result;
}

/**
 * Accepts a member (preferred: honours overrides & status) or a bare role (defaults only).
 */
export function hasPermission(subject: PermissionSubject | UserRole, permission: Permission): boolean {
  return getEffectivePermissions(subject).has(permission);
}

export function hasAnyPermission(
  subject: PermissionSubject | UserRole,
  permissions: readonly Permission[]
): boolean {
  const eff = getEffectivePermissions(subject);
  return permissions.some((p) => eff.has(p));
}

export function getRoleLabelArabic(role: UserRole | LegacyUserRole | string): string {
  switch (role) {
    case 'OWNER':
      return 'مالك الصيدلية';
    case 'ADMIN':
      return 'مدير (Admin)';
    case 'PHARMACIST':
    case 'ASSISTANT':
    case 'STAFF':
    default:
      return 'موظف';
  }
}

export function getRoleLabelEnglish(role: UserRole | LegacyUserRole | string): string {
  switch (role) {
    case 'OWNER':
      return 'Owner';
    case 'ADMIN':
      return 'Admin';
    default:
      return 'Staff';
  }
}

export interface PermissionDescriptor {
  key: Permission;
  labelAr: string;
  labelEn: string;
  hintAr: string;
  hintEn: string;
}

export interface PermissionGroup {
  id: string;
  labelAr: string;
  labelEn: string;
  permissions: PermissionDescriptor[];
}

/** Human-friendly grouping used by the permission editor UI (no technical identifiers shown). */
export const PERMISSION_GROUPS: readonly PermissionGroup[] = [
  {
    id: 'sales',
    labelAr: 'المبيعات والكاشير',
    labelEn: 'Sales & checkout',
    permissions: [
      { key: 'POS_SELL', labelAr: 'إنشاء فواتير البيع', labelEn: 'Create sales', hintAr: 'استخدام شاشة البيع وإتمام الفواتير', hintEn: 'Use the POS and complete invoices' },
      { key: 'POS_RETURN', labelAr: 'تسجيل مرتجع عميل', labelEn: 'Customer returns', hintAr: 'إرجاع فاتورة وإعادة الأصناف للمخزن', hintEn: 'Return an invoice and restock items' },
      { key: 'POS_VOID_INVOICE', labelAr: 'إلغاء الفواتير نهائياً', labelEn: 'Void invoices', hintAr: 'إلغاء فاتورة بالكامل', hintEn: 'Cancel an invoice entirely' },
      { key: 'SALES_VIEW_OWN', labelAr: 'عرض مبيعاته الشخصية', labelEn: 'View own sales', hintAr: 'سجل الفواتير التي أنشأها الموظف بنفسه', hintEn: 'Invoices the member created' },
      { key: 'SALES_VIEW_ALL', labelAr: 'عرض كل مبيعات الصيدلية', labelEn: 'View all sales', hintAr: 'فواتير جميع الموظفين', hintEn: 'Invoices of every employee' },
    ],
  },
  {
    id: 'reports',
    labelAr: 'التقارير والمتابعة',
    labelEn: 'Reports & accountability',
    permissions: [
      { key: 'VIEW_EMPLOYEE_PERFORMANCE', labelAr: 'أداء ومبيعات الموظفين', labelEn: 'Employee performance', hintAr: 'مبيعات كل موظف ونشاطه', hintEn: 'Sales and activity per employee' },
      { key: 'VIEW_PROFIT_NUMBERS', labelAr: 'التقارير المالية والأرباح', labelEn: 'Financial reports & profit', hintAr: 'صافي الربح والتكلفة', hintEn: 'Net profit and costs' },
      { key: 'VIEW_PAYMENT_BREAKDOWN', labelAr: 'تفاصيل طرق الدفع', labelEn: 'Payment breakdown', hintAr: 'نقدي / إنستاباي / محافظ / كارت', hintEn: 'Cash / InstaPay / wallets / card' },
      { key: 'AUDIT_VIEW_ALL', labelAr: 'سجل النشاط الكامل', labelEn: 'Full activity log', hintAr: 'كل العمليات لكل الموظفين', hintEn: 'Every action by every member' },
    ],
  },
  {
    id: 'inventory',
    labelAr: 'الأدوية والمخزون',
    labelEn: 'Medicines & inventory',
    permissions: [
      { key: 'CATALOG_EDIT', labelAr: 'إضافة وتعديل الأدوية والأسعار', labelEn: 'Add & edit medicines/prices', hintAr: 'بيانات الصنف وسعر البيع', hintEn: 'Item details and selling price' },
      { key: 'CATALOG_DELETE', labelAr: 'حذف الأصناف', labelEn: 'Delete medicines', hintAr: 'حذف صنف من الصيدلية', hintEn: 'Remove an item from the pharmacy' },
      { key: 'INVENTORY_ADJUST', labelAr: 'الجرد وتسويات المخزون', labelEn: 'Stocktake & adjustments', hintAr: 'تالف / منتهي / تسوية جرد', hintEn: 'Damaged / expired / stocktake' },
    ],
  },
  {
    id: 'purchasing',
    labelAr: 'المشتريات والموردين',
    labelEn: 'Purchasing & suppliers',
    permissions: [
      { key: 'PURCHASE_CREATE', labelAr: 'تسجيل فواتير المشتريات', labelEn: 'Record purchase invoices', hintAr: 'استلام ومرتجع المورد', hintEn: 'Receive and return supplier goods' },
      { key: 'PURCHASE_EDIT_PRICE', labelAr: 'تعديل أسعار الشراء', labelEn: 'Edit purchase prices', hintAr: 'تكلفة الشراء في الفواتير', hintEn: 'Purchase cost on invoices' },
      { key: 'SUPPLIERS_MANAGE', labelAr: 'الموردين وسداد المديونيات', labelEn: 'Suppliers & payments', hintAr: 'بيانات الموردين وتسجيل الدفعات', hintEn: 'Supplier records and payments' },
    ],
  },
  {
    id: 'team',
    labelAr: 'إدارة الموظفين',
    labelEn: 'Staff management',
    permissions: [
      { key: 'STAFF_CREATE', labelAr: 'إضافة موظفين', labelEn: 'Add staff', hintAr: 'إنشاء حساب موظف جديد', hintEn: 'Create a staff account' },
      { key: 'STAFF_EDIT', labelAr: 'تعديل حسابات الموظفين', labelEn: 'Edit staff', hintAr: 'الاسم والرمز والصلاحيات التشغيلية', hintEn: 'Name, PIN and operational permissions' },
      { key: 'STAFF_SUSPEND', labelAr: 'إيقاف وتفعيل الموظفين', labelEn: 'Suspend staff', hintAr: 'إيقاف أو إعادة تفعيل موظف مؤقتاً (حذف الأعضاء للمالك فقط)', hintEn: 'Temporarily suspend or reactivate staff (member deletion is Owner-only)' },
    ],
  },
  {
    id: 'data',
    labelAr: 'البيانات',
    labelEn: 'Data',
    permissions: [
      { key: 'BACKUP_EXPORT', labelAr: 'تحميل نسخة احتياطية', labelEn: 'Export backup', hintAr: 'تحتوي على كل المبيعات والتكاليف', hintEn: 'Contains all sales and costs' },
    ],
  },
  {
    id: 'owner',
    labelAr: 'صلاحيات المالك فقط',
    labelEn: 'Owner only',
    permissions: [
      { key: 'ADMIN_MANAGE', labelAr: 'إضافة المديرين وصلاحياتهم', labelEn: 'Add admins & their permissions', hintAr: 'متاحة للمالك فقط', hintEn: 'Owner only' },
      { key: 'BACKUP_RESTORE', labelAr: 'استعادة نسخة احتياطية', labelEn: 'Restore backup', hintAr: 'متاحة للمالك فقط', hintEn: 'Owner only' },
      { key: 'SUBSCRIPTION_MANAGE', labelAr: 'الاشتراك والفواتير', labelEn: 'Subscription & billing', hintAr: 'متاحة للمالك فقط', hintEn: 'Owner only' },
      { key: 'OWNERSHIP_TRANSFER', labelAr: 'نقل الملكية', labelEn: 'Transfer ownership', hintAr: 'متاحة للمالك فقط', hintEn: 'Owner only' },
    ],
  },
];
