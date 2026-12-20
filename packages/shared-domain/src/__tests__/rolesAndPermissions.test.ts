import { describe, expect, it } from 'vitest';
import {
  ALL_PERMISSIONS,
  EGYPT_MOBILE_ACCEPTED_REGEX,
  LEGACY_ROLE_GRANTS,
  OWNER_ONLY_PERMISSIONS,
  ROLE_DEFAULT_PERMISSIONS,
  canChangeMemberPermissions,
  canChangeMemberRole,
  canChangeMemberStatus,
  canCreateMember,
  canDeleteMember,
  canEditMemberProfile,
  canViewTeamManagement,
  computeEmployeeAccountabilityReport,
  createPinVerifier,
  extractEgyptianNational10,
  getEffectivePermissions,
  getPaymentMethodLabel,
  hasPermission,
  isSubordinateOwner,
  resolvePrimaryOwnerId,
  sanitizePermissionOverrides,
  signSyncOperationActorProof,
  validateEgyptianMobile,
  validatePinFormat,
  verifyPinAgainstVerifier,
  verifySyncOperationActorProof,
  type AppUser,
  type AuditLogEntry,
  type SaleInvoice,
} from '../index.js';

const NOW = '2026-12-18T12:00:00.000Z';

function makeUser(overrides: Partial<AppUser>): AppUser {
  return {
    id: 'u-1',
    pharmacyId: 'ph-1',
    name: 'Test User',
    username: 'test_user',
    role: 'STAFF',
    status: 'ACTIVE',
    active: true,
    createdAt: NOW,
    ...overrides,
  };
}

describe('Roles, Permissions & Team Policy Engine', () => {
  const owner = makeUser({ id: 'u-owner', name: 'Owner', role: 'OWNER' });
  const admin = makeUser({ id: 'u-admin', name: 'Admin', role: 'ADMIN' });
  const staff = makeUser({ id: 'u-staff', name: 'Staff', role: 'STAFF' });

  it('enforces the exact default permission matrix for Owner, Admin, and Staff', () => {
    const ownerPerms = getEffectivePermissions(owner);
    expect(ownerPerms.size).toBe(ALL_PERMISSIONS.length);
    for (const p of OWNER_ONLY_PERMISSIONS) {
      expect(hasPermission(owner, p)).toBe(true);
      expect(hasPermission(admin, p)).toBe(false);
      expect(hasPermission(staff, p)).toBe(false);
    }

    // Admin broad defaults
    expect(hasPermission(admin, 'SALES_VIEW_ALL')).toBe(true);
    expect(hasPermission(admin, 'VIEW_EMPLOYEE_PERFORMANCE')).toBe(true);
    expect(hasPermission(admin, 'VIEW_PROFIT_NUMBERS')).toBe(true);
    expect(hasPermission(admin, 'VIEW_PAYMENT_BREAKDOWN')).toBe(true);
    expect(hasPermission(admin, 'AUDIT_VIEW_ALL')).toBe(true);
    expect(hasPermission(admin, 'CATALOG_EDIT')).toBe(true);
    expect(hasPermission(admin, 'INVENTORY_ADJUST')).toBe(true);
    expect(hasPermission(admin, 'STAFF_CREATE')).toBe(true);
    expect(hasPermission(admin, 'STAFF_EDIT')).toBe(true);
    expect(hasPermission(admin, 'STAFF_SUSPEND')).toBe(true);

    // Staff limited defaults
    expect(hasPermission(staff, 'POS_SELL')).toBe(true);
    expect(hasPermission(staff, 'POS_RETURN')).toBe(true);
    expect(hasPermission(staff, 'SALES_VIEW_OWN')).toBe(true);
    expect(hasPermission(staff, 'SALES_VIEW_ALL')).toBe(false);
    expect(hasPermission(staff, 'VIEW_PROFIT_NUMBERS')).toBe(false);
    expect(hasPermission(staff, 'AUDIT_VIEW_ALL')).toBe(false);
    expect(hasPermission(staff, 'STAFF_CREATE')).toBe(false);
    expect(hasPermission(staff, 'CATALOG_EDIT')).toBe(false);
  });

  it('supports Owner customization of Admin permissions and restores clean defaults', () => {
    const restrictedAdmin = makeUser({
      id: 'u-admin-2',
      role: 'ADMIN',
      permissionOverrides: {
        granted: [],
        revoked: ['VIEW_PROFIT_NUMBERS', 'AUDIT_VIEW_ALL', 'INVENTORY_ADJUST', 'STAFF_CREATE'],
      },
    });

    expect(hasPermission(restrictedAdmin, 'VIEW_PROFIT_NUMBERS')).toBe(false);
    expect(hasPermission(restrictedAdmin, 'AUDIT_VIEW_ALL')).toBe(false);
    expect(hasPermission(restrictedAdmin, 'INVENTORY_ADJUST')).toBe(false);
    expect(hasPermission(restrictedAdmin, 'STAFF_CREATE')).toBe(false);
    // Unaffected default remains active
    expect(hasPermission(restrictedAdmin, 'SALES_VIEW_ALL')).toBe(true);

    // Restoring defaults returns exact ROLE_DEFAULT_PERMISSIONS.ADMIN
    const restored = makeUser({
      ...restrictedAdmin,
      permissionOverrides: { granted: [], revoked: [] },
    });
    expect([...getEffectivePermissions(restored)].sort()).toEqual(
      [...ROLE_DEFAULT_PERMISSIONS.ADMIN].sort()
    );
  });

  it('never allows owner-only permissions or permissions above role ceiling via overrides', () => {
    const escalatedStaff = makeUser({
      role: 'STAFF',
      permissionOverrides: {
        granted: [
          'CATALOG_EDIT',
          'ADMIN_MANAGE',
          'OWNERSHIP_TRANSFER',
          'SUBSCRIPTION_MANAGE',
          'VIEW_PROFIT_NUMBERS',
          'AUDIT_VIEW_ALL',
        ],
        revoked: [],
      },
    });

    expect(hasPermission(escalatedStaff, 'CATALOG_EDIT')).toBe(true);
    expect(hasPermission(escalatedStaff, 'ADMIN_MANAGE')).toBe(false);
    expect(hasPermission(escalatedStaff, 'OWNERSHIP_TRANSFER')).toBe(false);
    expect(hasPermission(escalatedStaff, 'SUBSCRIPTION_MANAGE')).toBe(false);
    expect(hasPermission(escalatedStaff, 'VIEW_PROFIT_NUMBERS')).toBe(false);
    expect(hasPermission(escalatedStaff, 'AUDIT_VIEW_ALL')).toBe(false);

    const sanitized = sanitizePermissionOverrides('ADMIN', {
      granted: ['ADMIN_MANAGE', 'OWNERSHIP_TRANSFER', 'BACKUP_RESTORE'],
      revoked: ['OWNERSHIP_TRANSFER'],
    });
    expect(sanitized.granted).toEqual([]);
    expect(sanitized.revoked).toEqual([]);
  });

  it('gives suspended and removed users zero effective permissions', () => {
    const suspendedOwner = makeUser({ role: 'OWNER', status: 'SUSPENDED', active: false });
    const removedAdmin = makeUser({ role: 'ADMIN', status: 'REMOVED', active: false });
    expect(getEffectivePermissions(suspendedOwner).size).toBe(0);
    expect(getEffectivePermissions(removedAdmin).size).toBe(0);
    expect(canViewTeamManagement(suspendedOwner)).toBe(false);
  });

  it('prevents all privilege escalation paths in TeamPolicy', () => {
    const allUsers = [owner, admin, staff];

    // Admin cannot create another Admin or Owner
    expect(canCreateMember(admin, 'ADMIN').allowed).toBe(false);
    expect(canCreateMember(admin, 'OWNER').allowed).toBe(false);
    expect(canCreateMember(admin, 'STAFF').allowed).toBe(true);

    // Owner cannot create another Owner, can create Admin & Staff
    expect(canCreateMember(owner, 'OWNER').allowed).toBe(false);
    expect(canCreateMember(owner, 'ADMIN').allowed).toBe(true);
    expect(canCreateMember(owner, 'STAFF').allowed).toBe(true);

    // Staff cannot create or view team management
    expect(canCreateMember(staff, 'STAFF').allowed).toBe(false);
    expect(canViewTeamManagement(staff)).toBe(false);

    // Admin cannot edit, demote, change permissions of, or suspend Owner
    expect(canEditMemberProfile(admin, owner).allowed).toBe(false);
    expect(canChangeMemberRole(admin, owner, 'STAFF', allUsers).allowed).toBe(false);
    expect(
      canChangeMemberPermissions(admin, owner, { granted: [], revoked: ['VIEW_PROFIT_NUMBERS'] })
        .allowed
    ).toBe(false);
    expect(canChangeMemberStatus(admin, owner, 'SUSPENDED', allUsers).allowed).toBe(false);

    // Admin cannot change own role, own permissions, or suspend self
    expect(canChangeMemberRole(admin, admin, 'OWNER', allUsers).allowed).toBe(false);
    expect(
      canChangeMemberPermissions(admin, admin, { granted: ['ADMIN_MANAGE'], revoked: [] }).allowed
    ).toBe(false);
    expect(canChangeMemberStatus(admin, admin, 'SUSPENDED', allUsers).allowed).toBe(false);

    // Admin cannot promote Staff to Admin or Owner
    expect(canChangeMemberRole(admin, staff, 'ADMIN', allUsers).allowed).toBe(false);
    expect(canChangeMemberRole(admin, staff, 'OWNER', allUsers).allowed).toBe(false);

    // Last Owner cannot be suspended/removed/demoted even by themselves
    expect(canChangeMemberStatus(owner, owner, 'SUSPENDED', allUsers).allowed).toBe(false);
    expect(canChangeMemberStatus(owner, owner, 'REMOVED', allUsers).allowed).toBe(false);
    expect(canChangeMemberRole(owner, owner, 'ADMIN', allUsers).allowed).toBe(false);

    // Delegation guard: Admin with revoked INVENTORY_ADJUST cannot grant it to Staff
    const limitedAdmin = makeUser({
      id: 'u-lim-admin',
      role: 'ADMIN',
      permissionOverrides: { granted: [], revoked: ['INVENTORY_ADJUST'] },
    });
    expect(
      canCreateMember(limitedAdmin, 'STAFF', { granted: ['INVENTORY_ADJUST'], revoked: [] }).allowed
    ).toBe(false);
    expect(
      canChangeMemberPermissions(limitedAdmin, staff, {
        granted: ['INVENTORY_ADJUST'],
        revoked: [],
      }).allowed
    ).toBe(false);
    expect(
      canChangeMemberPermissions(limitedAdmin, staff, {
        granted: ['CATALOG_EDIT'],
        revoked: [],
      }).allowed
    ).toBe(true);

    // Legacy PHARMACIST grants preserve operational abilities without profit/admin access
    const migratedPharmacist = makeUser({
      role: 'STAFF',
      legacyRole: 'PHARMACIST',
      permissionOverrides: { granted: [...LEGACY_ROLE_GRANTS.PHARMACIST], revoked: [] },
    });
    expect(hasPermission(migratedPharmacist, 'PURCHASE_CREATE')).toBe(true);
    expect(hasPermission(migratedPharmacist, 'INVENTORY_ADJUST')).toBe(true);
    expect(hasPermission(migratedPharmacist, 'VIEW_PROFIT_NUMBERS')).toBe(false);
    expect(hasPermission(migratedPharmacist, 'STAFF_CREATE')).toBe(false);

    // Cross-tenant rejection
    const otherPharmacyStaff = makeUser({ id: 'u-other', pharmacyId: 'ph-2', role: 'STAFF' });
    expect(canEditMemberProfile(owner, otherPharmacyStaff).allowed).toBe(false);
    expect(canChangeMemberStatus(owner, otherPharmacyStaff, 'SUSPENDED', allUsers).allowed).toBe(
      false
    );
  });

  it('enforces Owner-only deletion and multi-owner hierarchy rules', () => {
    const primaryOwner = makeUser({
      id: 'ph-1-owner',
      name: 'Primary Owner',
      role: 'OWNER',
      createdAt: '2026-12-01T00:00:00.000Z',
    });
    const subOwner = makeUser({
      id: 'u-sub-owner',
      name: 'Sub Owner',
      role: 'OWNER',
      createdByUserId: primaryOwner.id,
      createdAt: '2026-12-05T00:00:00.000Z',
    });
    const nestedOwner = makeUser({
      id: 'u-nested-owner',
      name: 'Nested Owner',
      role: 'OWNER',
      createdByUserId: subOwner.id,
      createdAt: '2026-12-10T00:00:00.000Z',
    });
    const peerSubOwner = makeUser({
      id: 'u-peer-owner',
      name: 'Peer Sub Owner',
      role: 'OWNER',
      createdByUserId: primaryOwner.id,
      createdAt: '2026-12-06T00:00:00.000Z',
    });
    const removedStaff = makeUser({
      id: 'u-removed-staff',
      name: 'Removed Staff',
      role: 'STAFF',
      status: 'REMOVED',
      active: false,
    });
    const allUsers = [primaryOwner, subOwner, nestedOwner, peerSubOwner, admin, staff, removedStaff];

    expect(resolvePrimaryOwnerId(allUsers)).toBe(primaryOwner.id);
    expect(resolvePrimaryOwnerId(allUsers, primaryOwner.id)).toBe(primaryOwner.id);
    expect(isSubordinateOwner(primaryOwner, subOwner, allUsers, primaryOwner.id)).toBe(true);
    expect(isSubordinateOwner(primaryOwner, nestedOwner, allUsers, primaryOwner.id)).toBe(true);
    expect(isSubordinateOwner(subOwner, nestedOwner, allUsers, primaryOwner.id)).toBe(true);
    expect(isSubordinateOwner(subOwner, primaryOwner, allUsers, primaryOwner.id)).toBe(false);
    expect(isSubordinateOwner(subOwner, peerSubOwner, allUsers, primaryOwner.id)).toBe(false);

    // Primary Owner can permanently delete staff, admin, previously removed members, and subordinate owners
    expect(canDeleteMember(primaryOwner, staff, allUsers, primaryOwner.id).allowed).toBe(true);
    expect(canDeleteMember(primaryOwner, admin, allUsers, primaryOwner.id).allowed).toBe(true);
    expect(canDeleteMember(primaryOwner, removedStaff, allUsers, primaryOwner.id).allowed).toBe(true);
    expect(canDeleteMember(primaryOwner, subOwner, allUsers, primaryOwner.id).allowed).toBe(true);
    expect(canDeleteMember(primaryOwner, nestedOwner, allUsers, primaryOwner.id).allowed).toBe(true);
    expect(canDeleteMember(primaryOwner, primaryOwner, allUsers, primaryOwner.id).allowed).toBe(false);

    // Primary Owner can suspend/remove subordinate owners
    expect(canChangeMemberStatus(primaryOwner, subOwner, 'SUSPENDED', allUsers, primaryOwner.id).allowed).toBe(true);
    expect(canChangeMemberStatus(primaryOwner, subOwner, 'REMOVED', allUsers, primaryOwner.id).allowed).toBe(true);

    // Subordinate Owner can delete staff, admin, and nested owner underneath them
    expect(canDeleteMember(subOwner, staff, allUsers, primaryOwner.id).allowed).toBe(true);
    expect(canDeleteMember(subOwner, admin, allUsers, primaryOwner.id).allowed).toBe(true);
    expect(canDeleteMember(subOwner, nestedOwner, allUsers, primaryOwner.id).allowed).toBe(true);
    expect(canChangeMemberStatus(subOwner, nestedOwner, 'SUSPENDED', allUsers, primaryOwner.id).allowed).toBe(true);

    // Subordinate Owner CANNOT delete/suspend/remove Primary Owner, peer Owner, or self
    expect(canDeleteMember(subOwner, primaryOwner, allUsers, primaryOwner.id).allowed).toBe(false);
    expect(canChangeMemberStatus(subOwner, primaryOwner, 'SUSPENDED', allUsers, primaryOwner.id).allowed).toBe(false);
    expect(canChangeMemberStatus(subOwner, primaryOwner, 'REMOVED', allUsers, primaryOwner.id).allowed).toBe(false);
    expect(canDeleteMember(subOwner, peerSubOwner, allUsers, primaryOwner.id).allowed).toBe(false);
    expect(canDeleteMember(subOwner, subOwner, allUsers, primaryOwner.id).allowed).toBe(false);

    // Admin (even with STAFF_SUSPEND) cannot delete or REMOVED anyone, only temporarily SUSPEND/ACTIVE staff
    expect(hasPermission(admin, 'STAFF_SUSPEND')).toBe(true);
    expect(canDeleteMember(admin, staff, allUsers, primaryOwner.id).allowed).toBe(false);
    expect(canDeleteMember(admin, admin, allUsers, primaryOwner.id).allowed).toBe(false);
    expect(canDeleteMember(admin, subOwner, allUsers, primaryOwner.id).allowed).toBe(false);
    expect(canChangeMemberStatus(admin, staff, 'REMOVED', allUsers, primaryOwner.id).allowed).toBe(false);
    expect(canChangeMemberStatus(admin, staff, 'SUSPENDED', allUsers, primaryOwner.id).allowed).toBe(true);
    expect(
      canChangeMemberStatus(
        admin,
        makeUser({ id: 'u-susp-staff', role: 'STAFF', status: 'SUSPENDED', active: false }),
        'ACTIVE',
        allUsers,
        primaryOwner.id
      ).allowed
    ).toBe(true);

    // Staff cannot delete anyone
    expect(canDeleteMember(staff, removedStaff, allUsers, primaryOwner.id).allowed).toBe(false);
    expect(canDeleteMember(staff, admin, allUsers, primaryOwner.id).allowed).toBe(false);

    // Last active Owner invariant & cross-tenant rejection
    const suspendedSubOwner = makeUser({ ...subOwner, status: 'SUSPENDED', active: false });
    const onlyOneActiveOwner = [primaryOwner, suspendedSubOwner];
    expect(canDeleteMember(suspendedSubOwner, primaryOwner, onlyOneActiveOwner, primaryOwner.id).allowed).toBe(false);
    // Even if primaryOwner is inactive and only one active owner exists, deleting that active owner is blocked
    const inactivePrimary = makeUser({ ...primaryOwner, status: 'SUSPENDED', active: false });
    const activeOnlySub = makeUser({ ...subOwner, status: 'ACTIVE', active: true });
    expect(canDeleteMember(inactivePrimary, activeOnlySub, [inactivePrimary, activeOnlySub], inactivePrimary.id).allowed).toBe(false);
    const otherTenantStaff = makeUser({ id: 'u-other-del', pharmacyId: 'ph-2', role: 'STAFF' });
    expect(canDeleteMember(primaryOwner, otherTenantStaff, allUsers, primaryOwner.id).allowed).toBe(false);
  });
});

describe('PinCrypto & Offline Actor Proof', () => {
  it('rejects weak/trivial PINs and accepts strong 4-6 digit PINs', () => {
    expect(validatePinFormat('1111').valid).toBe(false);
    expect(validatePinFormat('1234').valid).toBe(false);
    expect(validatePinFormat('000000').valid).toBe(false);
    expect(validatePinFormat('12ab').valid).toBe(false);
    expect(validatePinFormat('123').valid).toBe(false);
    expect(validatePinFormat('7391').valid).toBe(true);
    expect(validatePinFormat('482915').valid).toBe(true);
  });

  it('creates PBKDF2 verifiers and detects tampering in offline HMAC actor proofs', () => {
    const { pinVerifier, proofKey } = createPinVerifier('7391', 'abcdef0123456789abcdef0123456789');
    expect(pinVerifier.hash).not.toBe(proofKey);

    const ok = verifyPinAgainstVerifier('7391', pinVerifier);
    expect(ok.valid).toBe(true);
    expect(ok.proofKey).toBe(proofKey);
    expect(verifyPinAgainstVerifier('9999', pinVerifier).valid).toBe(false);

    const op = {
      id: 'op-12345678',
      pharmacyId: 'ph-1',
      type: 'CREATE_SALE' as const,
      userId: 'u-staff-1',
      clientTimestamp: NOW,
    };
    const proof = signSyncOperationActorProof(proofKey, op);
    expect(verifySyncOperationActorProof(proofKey, { ...op, actorProof: proof })).toBe(true);
    // Tampering with userId invalidates the proof
    expect(
      verifySyncOperationActorProof(proofKey, { ...op, userId: 'u-owner', actorProof: proof })
    ).toBe(false);
    // Tampering with timestamp invalidates the proof
    expect(
      verifySyncOperationActorProof(proofKey, {
        ...op,
        clientTimestamp: '2026-12-19T00:00:00.000Z',
        actorProof: proof,
      })
    ).toBe(false);
  });
});

describe('EmployeeAccountabilityService', () => {
  it('attributes sales, split payment methods, returns/voids, and deactivated staff history accurately', () => {
    const activeStaff = makeUser({ id: 'u-s1', name: 'Sara', role: 'STAFF' });
    const removedStaff = makeUser({
      id: 'u-s2',
      name: 'Karim',
      role: 'STAFF',
      status: 'REMOVED',
      active: false,
    });

    const sales: SaleInvoice[] = [
      {
        id: 's-1',
        pharmacyId: 'ph-1',
        receiptNumber: 'S-1001',
        status: 'COMPLETED',
        items: [],
        subtotal: 200,
        discountTotal: 0,
        totalAmount: 200,
        totalCogs: 140,
        netProfit: 60,
        payments: [
          { method: 'CASH', amount: 80 },
          { method: 'INSTAPAY', amount: 120 },
        ],
        createdByUserId: activeStaff.id,
        createdByUserName: activeStaff.name,
        createdAt: '2026-12-18T10:00:00.000Z',
      },
      {
        id: 's-2',
        pharmacyId: 'ph-1',
        receiptNumber: 'S-1002',
        status: 'COMPLETED',
        items: [],
        subtotal: 150,
        discountTotal: 0,
        totalAmount: 150,
        totalCogs: 100,
        netProfit: 50,
        payments: [
          { method: 'WALLET', amount: 100 },
          { method: 'CARD', amount: 50 },
        ],
        createdByUserId: removedStaff.id,
        createdByUserName: removedStaff.name,
        createdAt: '2026-12-18T11:00:00.000Z',
      },
      {
        id: 's-3',
        pharmacyId: 'ph-1',
        receiptNumber: 'S-1003',
        status: 'VOIDED',
        items: [],
        subtotal: 90,
        discountTotal: 0,
        totalAmount: 90,
        totalCogs: 60,
        netProfit: 30,
        payments: [{ method: 'CASH', amount: 90 }],
        createdByUserId: activeStaff.id,
        createdByUserName: activeStaff.name,
        createdAt: '2026-12-18T11:30:00.000Z',
      },
    ];

    const auditLogs: AuditLogEntry[] = [
      {
        id: 'a-1',
        pharmacyId: 'ph-1',
        action: 'ROLES_MIGRATED',
        entityType: 'Pharmacy',
        entityId: 'ph-1',
        summary: 'System',
        userId: 'system',
        userName: 'System',
        actorType: 'SYSTEM',
        createdAt: NOW,
      },
    ];

    const report = computeEmployeeAccountabilityReport({
      users: [activeStaff, removedStaff],
      sales,
      purchases: [],
      adjustments: [],
      auditLogs,
    });

    const saraRow = report.employees.find((e) => e.userId === activeStaff.id)!;
    expect(saraRow.completedSalesTotal).toBe(200);
    expect(saraRow.paymentBreakdown.CASH).toBe(80);
    expect(saraRow.paymentBreakdown.INSTAPAY).toBe(120);
    expect(saraRow.voidedSalesCount).toBe(1);
    expect(saraRow.voidedSalesTotal).toBe(90);

    const karimRow = report.employees.find((e) => e.userId === removedStaff.id)!;
    expect(karimRow.status).toBe('REMOVED');
    expect(karimRow.completedSalesTotal).toBe(150);
    expect(karimRow.paymentBreakdown.WALLET).toBe(100);
    expect(karimRow.paymentBreakdown.CARD).toBe(50);

    expect(report.totals.completedSalesTotal).toBe(350);
    expect(report.totals.completedNetProfit).toBe(110);
    expect(report.totals.paymentBreakdown).toEqual({
      CASH: 80,
      INSTAPAY: 120,
      WALLET: 100,
      CARD: 50,
    });
    // System audit entries are excluded from employee rows
    expect(report.employees.find((e) => e.userId === 'system')).toBeUndefined();
    expect(getPaymentMethodLabel('WALLET', 'ar')).toContain('فودافون كاش');
  });
});

describe('EgyptianPhone validation & normalization', () => {
  it('accepts valid 010/011/012/015 numbers in local, +20, and national formats and caps >10 digits', () => {
    for (const num of ['01012345678', '+201112345678', '201212345678', '1512345678', '00201099887766']) {
      const res = validateEgyptianMobile(num);
      expect(res.valid).toBe(true);
      expect(res.national10).toHaveLength(10);
      expect(res.e164).toMatch(/^\+201[0125]\d{8}$/);
      expect(res.local11).toMatch(/^01[0125]\d{8}$/);
      expect(res.whatsapp).toMatch(/^201[0125]\d{8}$/);
    }
    expect(extractEgyptianNational10('+201012345678999')).toBe('1012345678');
    expect(extractEgyptianNational10('010-1234-5678')).toBe('1012345678');
  });

  it('flags non-Egyptian prefixes immediately and rejects short numbers', () => {
    for (const bad of ['1312345678', '1412345678', '1912345678', '5512345678', '99']) {
      const res = validateEgyptianMobile(bad);
      expect(res.valid).toBe(false);
      expect(res.isPrefixInvalid).toBe(true);
    }
    const shortValidPrefix = validateEgyptianMobile('10123');
    expect(shortValidPrefix.valid).toBe(false);
    expect(shortValidPrefix.isPrefixInvalid).toBe(false);
    expect(validateEgyptianMobile('').valid).toBe(false);
  });

  it('round-trips partial +20 E.164 values without duplicating 20 and normalizes spaced/Arabic digits', () => {
    expect(extractEgyptianNational10('+20')).toBe('');
    expect(extractEgyptianNational10('+201')).toBe('1');
    expect(extractEgyptianNational10('+2010')).toBe('10');
    expect(extractEgyptianNational10('+2011')).toBe('11');
    expect(extractEgyptianNational10('+2012')).toBe('12');
    expect(extractEgyptianNational10('+2015')).toBe('15');
    expect(extractEgyptianNational10('+2020')).toBe('20');

    for (const full of ['1012345678', '1122334455', '1234567890', '1598765432']) {
      let controlledValue = '';
      for (let i = 0; i < full.length; i += 1) {
        const displayed = extractEgyptianNational10(controlledValue);
        const typedRaw = `${displayed}${full[i]}`;
        const nextNational = extractEgyptianNational10(typedRaw);
        expect(nextNational).toBe(full.slice(0, i + 1));
        controlledValue = `+20${nextNational}`;
        expect(extractEgyptianNational10(controlledValue)).toBe(full.slice(0, i + 1));
      }
      expect(controlledValue).toBe(`+20${full}`);
    }

    expect(extractEgyptianNational10('+20 11 1234 5678')).toBe('1112345678');
    expect(extractEgyptianNational10('+20 015 1234 5678')).toBe('1512345678');
    const arabicDigits = validateEgyptianMobile('٠١٠١٢٣٤٥٦٧٨');
    expect(arabicDigits.valid).toBe(true);
    expect(arabicDigits.e164).toBe('+201012345678');
  });

  it('accepts national (10/11/12/15), local (010/011/012/015), and 020/0020/+20/20 patterns', () => {
    const validNumbers = [
      '1012345678',
      '1112345678',
      '1212345678',
      '1512345678',
      '01012345678',
      '01112345678',
      '01212345678',
      '01512345678',
      '0201012345678',
      '0201112345678',
      '0201212345678',
      '0201512345678',
      '02001112345678',
      '00201112345678',
      '+201112345678',
      '201112345678',
    ];
    for (const num of validNumbers) {
      expect(EGYPT_MOBILE_ACCEPTED_REGEX.test(num)).toBe(true);
      const res = validateEgyptianMobile(num);
      expect(res.valid).toBe(true);
      expect(res.national10).toHaveLength(10);
    }

    // Spaced 020 copy-paste format
    const spaced020 = validateEgyptianMobile('020 11 1234 5678');
    expect(spaced020.valid).toBe(true);
    expect(spaced020.e164).toBe('+201112345678');

    const invalidNumbers = ['0201912345678', '0205512345678', '01912345678', '0212345678'];
    for (const bad of invalidNumbers) {
      expect(EGYPT_MOBILE_ACCEPTED_REGEX.test(bad)).toBe(false);
    }
    const invalid020 = validateEgyptianMobile('0201912345678');
    expect(invalid020.valid).toBe(false);
    expect(invalid020.isPrefixInvalid).toBe(true);
  });
});
