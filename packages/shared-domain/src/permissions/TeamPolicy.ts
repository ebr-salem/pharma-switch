import type {
  AppUser,
  PermissionOverrides,
  SyncOperation,
  UserRole,
  UserStatus,
} from '../entities/types.js';
import {
  OWNER_ONLY_PERMISSIONS,
  ROLE_PERMISSION_CEILING,
  getEffectivePermissions,
  getMemberStatus,
  hasAnyPermission,
  hasPermission,
  isMemberActive,
  isPermission,
  type Permission,
} from './RolePermissions.js';

export type PolicyDecision =
  | { allowed: true }
  | { allowed: false; reasonAr: string; reasonEn: string };

const ALLOW: PolicyDecision = { allowed: true };

function deny(reasonAr: string, reasonEn: string): PolicyDecision {
  return { allowed: false, reasonAr, reasonEn };
}

function containsOwnerOnlyPermission(overrides?: Partial<PermissionOverrides> | null): boolean {
  if (!overrides) return false;
  const all = [...(overrides.granted ?? []), ...(overrides.revoked ?? [])];
  return all.some((p) => OWNER_ONLY_PERMISSIONS.includes(p as Permission));
}

function hasInvalidGrantedForRole(
  role: UserRole,
  overrides?: Partial<PermissionOverrides> | null
): boolean {
  if (!overrides?.granted?.length) return false;
  const ceiling = new Set<Permission>(ROLE_PERMISSION_CEILING[role]);
  return overrides.granted.some((p) => !isPermission(p) || !ceiling.has(p));
}

export function canViewTeamManagement(actor: AppUser): boolean {
  if (!isMemberActive(actor)) return false;
  return hasAnyPermission(actor, ['ADMIN_MANAGE', 'STAFF_CREATE', 'STAFF_EDIT', 'STAFF_SUSPEND']);
}

export function canCreateMember(
  actor: AppUser,
  targetRole: UserRole,
  requestedOverrides?: Partial<PermissionOverrides>
): PolicyDecision {
  if (!isMemberActive(actor)) {
    return deny('حسابك غير نشط.', 'Your account is not active.');
  }
  if (targetRole === 'OWNER') {
    return deny('لا يمكن إنشاء حساب مالك إضافي.', 'Cannot create an additional Owner account.');
  }
  if (containsOwnerOnlyPermission(requestedOverrides)) {
    return deny(
      'لا يمكن منح أو تعديل صلاحيات المالك الحصرية.',
      'Owner-only permissions cannot be assigned or modified.'
    );
  }
  if (hasInvalidGrantedForRole(targetRole, requestedOverrides)) {
    return deny(
      'توجد صلاحيات غير مسموح بها لهذا الدور.',
      'One or more requested permissions exceed this role’s allowed scope.'
    );
  }

  if (targetRole === 'ADMIN') {
    if (actor.role !== 'OWNER' || !hasPermission(actor, 'ADMIN_MANAGE')) {
      return deny(
        'إنشاء حساب مدير (Admin) متاح لمالك الصيدلية فقط.',
        'Only the pharmacy Owner can create an Admin account.'
      );
    }
    return ALLOW;
  }

  // targetRole === 'STAFF'
  if (!hasPermission(actor, 'STAFF_CREATE')) {
    return deny(
      'ليست لديك صلاحية إضافة موظفين جدد.',
      'You do not have permission to add staff members.'
    );
  }

  // Delegation guard: non-owner cannot grant a permission they do not hold themselves
  if (actor.role !== 'OWNER') {
    for (const perm of requestedOverrides?.granted ?? []) {
      if (!isPermission(perm) || !hasPermission(actor, perm)) {
        return deny(
          'لا يمكنك منح موظف صلاحية لا تمتلكها أنت.',
          'You cannot grant a staff member a permission you do not hold.'
        );
      }
    }
  }

  return ALLOW;
}

export function canEditMemberProfile(actor: AppUser, target: AppUser): PolicyDecision {
  if (!isMemberActive(actor)) {
    return deny('حسابك غير نشط.', 'Your account is not active.');
  }
  if (actor.pharmacyId !== target.pharmacyId) {
    return deny('المستخدم خارج نطاق هذه الصيدلية.', 'Member belongs to another pharmacy.');
  }
  if (getMemberStatus(target) === 'REMOVED') {
    return deny('لا يمكن تعديل حساب تمت إزالته.', 'Cannot modify a removed account.');
  }
  if (actor.id === target.id) {
    return ALLOW;
  }
  if (target.role === 'OWNER') {
    return deny(
      'لا يمكن لأي مستخدم آخر تعديل حساب مالك الصيدلية.',
      'No other user can modify the pharmacy Owner.'
    );
  }
  if (target.role === 'ADMIN') {
    if (actor.role !== 'OWNER' || !hasPermission(actor, 'ADMIN_MANAGE')) {
      return deny(
        'تعديل حساب مدير (Admin) متاح لمالك الصيدلية فقط.',
        'Only the pharmacy Owner can edit an Admin account.'
      );
    }
    return ALLOW;
  }
  // target.role === 'STAFF'
  if (actor.role === 'OWNER' || (actor.role === 'ADMIN' && hasPermission(actor, 'STAFF_EDIT'))) {
    return ALLOW;
  }
  return deny(
    'ليست لديك صلاحية تعديل بيانات الموظفين.',
    'You do not have permission to edit staff accounts.'
  );
}

export function canChangeMemberRole(
  actor: AppUser,
  target: AppUser,
  nextRole: UserRole,
  _allPharmacyUsers: AppUser[]
): PolicyDecision {
  if (!isMemberActive(actor)) {
    return deny('حسابك غير نشط.', 'Your account is not active.');
  }
  if (actor.pharmacyId !== target.pharmacyId) {
    return deny('المستخدم خارج نطاق هذه الصيدلية.', 'Member belongs to another pharmacy.');
  }
  if (getMemberStatus(target) === 'REMOVED') {
    return deny('لا يمكن تغيير دور حساب تمت إزالته.', 'Cannot change the role of a removed account.');
  }
  if (actor.id === target.id) {
    return deny('لا يمكنك تغيير دورك بنفسك.', 'You cannot change your own role.');
  }
  if (nextRole === 'OWNER') {
    return deny(
      'لا يمكن ترقية أي مستخدم إلى مالك عبر تعديل الدور.',
      'No user can be promoted to Owner via role update.'
    );
  }
  if (target.role === 'OWNER') {
    return deny(
      'لا يمكن خفض رتبة مالك الصيدلية.',
      'The pharmacy Owner cannot be demoted.'
    );
  }
  if (actor.role !== 'OWNER' || !hasPermission(actor, 'ADMIN_MANAGE')) {
    return deny(
      'تغيير الأدوار بين مدير وموظف متاح لمالك الصيدلية فقط.',
      'Only the pharmacy Owner can change roles between Admin and Staff.'
    );
  }
  return ALLOW;
}

export function canChangeMemberPermissions(
  actor: AppUser,
  target: AppUser,
  nextOverrides: PermissionOverrides
): PolicyDecision {
  if (!isMemberActive(actor)) {
    return deny('حسابك غير نشط.', 'Your account is not active.');
  }
  if (actor.pharmacyId !== target.pharmacyId) {
    return deny('المستخدم خارج نطاق هذه الصيدلية.', 'Member belongs to another pharmacy.');
  }
  if (getMemberStatus(target) === 'REMOVED') {
    return deny('لا يمكن تعديل صلاحيات حساب تمت إزالته.', 'Cannot modify permissions of a removed account.');
  }
  if (actor.id === target.id) {
    return deny('لا يمكنك تعديل صلاحياتك بنفسك.', 'You cannot modify your own permissions.');
  }
  if (target.role === 'OWNER') {
    return deny(
      'صلاحيات مالك الصيدلية كاملة وغير قابلة للتعديل.',
      'The pharmacy Owner permissions are immutable.'
    );
  }
  if (containsOwnerOnlyPermission(nextOverrides)) {
    return deny(
      'لا يمكن تعديل أو منح الصلاحيات الحصرية للمالك.',
      'Owner-only permissions cannot be granted or revoked.'
    );
  }
  if (hasInvalidGrantedForRole(target.role, nextOverrides)) {
    return deny(
      'توجد صلاحيات تتجاوز الحد المسموح به لهذا الدور.',
      'One or more permissions exceed the allowed ceiling for this role.'
    );
  }

  if (target.role === 'ADMIN') {
    if (actor.role !== 'OWNER' || !hasPermission(actor, 'ADMIN_MANAGE')) {
      return deny(
        'تعديل صلاحيات المديرين (Admin) متاح لمالك الصيدلية فقط.',
        'Only the pharmacy Owner can customize Admin permissions.'
      );
    }
    return ALLOW;
  }

  // target.role === 'STAFF'
  if (actor.role !== 'OWNER' && !(actor.role === 'ADMIN' && hasPermission(actor, 'STAFF_EDIT'))) {
    return deny(
      'ليست لديك صلاحية تعديل صلاحيات الموظفين.',
      'You do not have permission to modify staff permissions.'
    );
  }

  // Delegation guard for Admins modifying Staff permissions
  if (actor.role !== 'OWNER') {
    const prevEff = getEffectivePermissions(target);
    const nextEff = getEffectivePermissions({ ...target, permissionOverrides: nextOverrides });
    for (const p of nextEff) {
      if (!prevEff.has(p) && !hasPermission(actor, p)) {
        return deny(
          'لا يمكنك منح صلاحية لا تمتلكها أنت.',
          'You cannot grant a permission that you do not hold.'
        );
      }
    }
    for (const p of prevEff) {
      if (!nextEff.has(p) && !hasPermission(actor, p)) {
        return deny(
          'لا يمكنك سحب صلاحية لا تمتلكها أنت.',
          'You cannot revoke a permission that you do not hold.'
        );
      }
    }
  }

  return ALLOW;
}

export function resolvePrimaryOwnerId(
  allPharmacyUsers: AppUser[],
  explicitPrimaryOwnerId?: string | null
): string | null {
  if (explicitPrimaryOwnerId && explicitPrimaryOwnerId.trim().length > 0) {
    const matched = allPharmacyUsers.find(
      (u) => u.id === explicitPrimaryOwnerId && u.role === 'OWNER'
    );
    if (matched) return matched.id;
  }

  const owners = allPharmacyUsers.filter((u) => u.role === 'OWNER');
  if (owners.length === 0) return null;

  const activeOwners = owners.filter((u) => isMemberActive(u));
  const pool = activeOwners.length > 0 ? activeOwners : owners;
  if (pool.length === 1) return pool[0].id;

  const deterministicOwner = pool.find(
    (u) => u.id === `${u.pharmacyId}-owner` || u.id === `${u.pharmacyId}-user-owner`
  );
  if (deterministicOwner) return deterministicOwner.id;

  const ownerIds = new Set(owners.map((u) => u.id));
  const rootOwners = pool.filter(
    (u) => !u.createdByUserId || !ownerIds.has(u.createdByUserId)
  );
  const sortByCreatedThenId = (a: AppUser, b: AppUser) =>
    (a.createdAt || '').localeCompare(b.createdAt || '') || a.id.localeCompare(b.id);

  if (rootOwners.length > 0) {
    return [...rootOwners].sort(sortByCreatedThenId)[0].id;
  }
  return [...pool].sort(sortByCreatedThenId)[0].id;
}

export function isSubordinateOwner(
  actor: AppUser,
  target: AppUser,
  allPharmacyUsers: AppUser[],
  primaryOwnerId?: string | null
): boolean {
  if (actor.role !== 'OWNER' || target.role !== 'OWNER' || actor.id === target.id) {
    return false;
  }

  const resolvedPrimary = resolvePrimaryOwnerId(allPharmacyUsers, primaryOwnerId);
  if (resolvedPrimary && target.id === resolvedPrimary) {
    return false;
  }
  if (resolvedPrimary && actor.id === resolvedPrimary) {
    return true;
  }

  const byId = new Map<string, AppUser>(allPharmacyUsers.map((u) => [u.id, u]));
  const visited = new Set<string>([target.id]);
  let creatorId = target.createdByUserId;

  while (creatorId && !visited.has(creatorId)) {
    if (creatorId === actor.id) {
      return true;
    }
    visited.add(creatorId);
    creatorId = byId.get(creatorId)?.createdByUserId;
  }

  return false;
}

export function canChangeMemberStatus(
  actor: AppUser,
  target: AppUser,
  nextStatus: UserStatus,
  allPharmacyUsers: AppUser[],
  primaryOwnerId?: string | null
): PolicyDecision {
  if (!isMemberActive(actor)) {
    return deny('حسابك غير نشط.', 'Your account is not active.');
  }
  if (actor.pharmacyId !== target.pharmacyId) {
    return deny('المستخدم خارج نطاق هذه الصيدلية.', 'Member belongs to another pharmacy.');
  }
  if (actor.id === target.id) {
    return deny('لا يمكنك إيقاف أو إزالة حسابك بنفسك.', 'You cannot suspend or remove your own account.');
  }
  if (nextStatus === 'REMOVED' && actor.role !== 'OWNER') {
    return deny(
      'إزالة أو حذف الأعضاء متاحة لمالك الصيدلية فقط.',
      'Removing or deleting members is restricted to the pharmacy Owner.'
    );
  }
  if (target.role === 'OWNER') {
    if (actor.role !== 'OWNER') {
      return deny(
        'لا يمكن إيقاف أو إزالة مالك الصيدلية.',
        'The pharmacy Owner cannot be suspended or removed.'
      );
    }
    if (!isSubordinateOwner(actor, target, allPharmacyUsers, primaryOwnerId)) {
      return deny(
        'لا يمكن إيقاف أو إزالة مالك الصيدلية الرئيسي أو مالك في نفس مستواك.',
        'Cannot suspend or remove the primary Owner or a non-subordinate Owner.'
      );
    }
  }
  if (getMemberStatus(target) === 'REMOVED' && nextStatus !== 'REMOVED') {
    return deny(
      'لا يمكن إعادة تفعيل حساب تمت إزالته نهائياً. استخدم الإيقاف المؤقت للحالات المؤقتة.',
      'Removed accounts are preserved for audit history and cannot be reactivated.'
    );
  }

  // Invariant: pharmacy must always retain at least one active Owner
  const remainingActiveOwners = allPharmacyUsers.filter((u) => {
    const effStatus = u.id === target.id ? nextStatus : getMemberStatus(u);
    return u.role === 'OWNER' && effStatus === 'ACTIVE' && (u.id === target.id || u.active !== false);
  });
  if (remainingActiveOwners.length === 0) {
    return deny(
      'يجب أن تحتفظ الصيدلية بمالك نشط واحد على الأقل.',
      'The pharmacy must always retain at least one active Owner.'
    );
  }

  if (target.role === 'OWNER') {
    return ALLOW;
  }

  if (target.role === 'ADMIN') {
    if (actor.role !== 'OWNER' || !hasPermission(actor, 'ADMIN_MANAGE')) {
      return deny(
        'إدارة حالة حساب المدير (Admin) متاحة لمالك الصيدلية فقط.',
        'Only the pharmacy Owner can suspend or remove an Admin.'
      );
    }
    return ALLOW;
  }

  // target.role === 'STAFF'
  if (nextStatus === 'REMOVED') {
    return actor.role === 'OWNER'
      ? ALLOW
      : deny(
          'إزالة أو حذف الأعضاء متاحة لمالك الصيدلية فقط.',
          'Removing or deleting members is restricted to the pharmacy Owner.'
        );
  }
  if (actor.role === 'OWNER' || (actor.role === 'ADMIN' && hasPermission(actor, 'STAFF_SUSPEND'))) {
    return ALLOW;
  }
  return deny(
    'ليست لديك صلاحية إيقاف أو تفعيل حسابات الموظفين.',
    'You do not have permission to suspend or reactivate staff accounts.'
  );
}

export function canDeleteMember(
  actor: AppUser,
  target: AppUser,
  allPharmacyUsers: AppUser[],
  primaryOwnerId?: string | null
): PolicyDecision {
  if (!isMemberActive(actor)) {
    return deny('حسابك غير نشط.', 'Your account is not active.');
  }
  if (actor.pharmacyId !== target.pharmacyId) {
    return deny('المستخدم خارج نطاق هذه الصيدلية.', 'Member belongs to another pharmacy.');
  }
  if (actor.role !== 'OWNER') {
    return deny(
      'حذف الأعضاء متاح لمالك الصيدلية فقط.',
      'Only the pharmacy Owner can delete team members.'
    );
  }
  if (actor.id === target.id) {
    return deny('لا يمكنك حذف حسابك بنفسك.', 'You cannot delete your own account.');
  }
  if (
    target.role === 'OWNER' &&
    !isSubordinateOwner(actor, target, allPharmacyUsers, primaryOwnerId)
  ) {
    return deny(
      'لا يمكن حذف مالك الصيدلية الرئيسي أو مالك غير تابع لك.',
      'Cannot delete the primary Owner or an Owner who is not subordinate to you.'
    );
  }

  const remainingActiveOwners = allPharmacyUsers.filter(
    (u) => u.id !== target.id && u.role === 'OWNER' && isMemberActive(u)
  );
  if (remainingActiveOwners.length === 0) {
    return deny(
      'يجب أن تحتفظ الصيدلية بمالك نشط واحد على الأقل.',
      'The pharmacy must always retain at least one active Owner.'
    );
  }

  return ALLOW;
}

export function getRequiredPermissionsForSyncOp(
  op: Pick<SyncOperation, 'type' | 'payload'>
): { anyOf: Permission[] } | 'FORBIDDEN' {
  switch (op.type) {
    case 'UPSERT_USER':
      return 'FORBIDDEN';
    case 'CREATE_SALE':
      return { anyOf: ['POS_SELL'] };
    case 'RETURN_SALE':
      return { anyOf: ['POS_RETURN'] };
    case 'VOID_SALE':
      return { anyOf: ['POS_VOID_INVOICE'] };
    case 'UPSERT_PRODUCT':
      return { anyOf: ['CATALOG_EDIT'] };
    case 'DELETE_PRODUCT':
      return { anyOf: ['CATALOG_DELETE'] };
    case 'ADJUST_STOCK': {
      const adj = (op.payload as { adjustment?: { reason?: string } } | undefined)?.adjustment;
      if (adj?.reason === 'OPENING_BALANCE') {
        return { anyOf: ['INVENTORY_ADJUST', 'CATALOG_EDIT'] };
      }
      return { anyOf: ['INVENTORY_ADJUST'] };
    }
    case 'RECEIVE_PURCHASE':
      return { anyOf: ['PURCHASE_CREATE'] };
    case 'UPSERT_SUPPLIER':
    case 'RECORD_SUPPLIER_PAYMENT':
      return { anyOf: ['SUPPLIERS_MANAGE'] };
    default:
      return 'FORBIDDEN';
  }
}
