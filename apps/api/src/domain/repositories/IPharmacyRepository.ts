import type {
  AppUser,
  AuditLogEntry,
  Batch,
  PharmacyProfile,
  Product,
  PurchaseInvoice,
  SaleInvoice,
  StockAdjustment,
  Supplier,
  SyncOperation,
} from '@pharma/shared-domain';

export interface PharmacySnapshot {
  pharmacy: PharmacyProfile;
  users: AppUser[];
  suppliers: Supplier[];
  products: Product[];
  batches: Batch[];
  purchases: PurchaseInvoice[];
  sales: SaleInvoice[];
  adjustments: StockAdjustment[];
  auditLogs: AuditLogEntry[];
  syncRevision: number;
  nextSaleSeq?: number;
  serverTimestamp: string;
}

export interface SyncBatchResult {
  appliedIds: string[];
  skippedDuplicateIds: string[];
  conflicts: { operationId: string; reason: string }[];
  syncRevision: number;
  nextSaleSeq?: number;
  reassignedReceipts?: Record<string, string>;
  serverTimestamp: string;
}

export interface StoredUserAuthRecord {
  user: AppUser;
  pinHash: string | null;
  pinProofKey: string | null;
  passwordHash: string | null;
  inviteTokenHash: string | null;
  inviteExpiresAt: string | null;
  sessionVersion: number;
  failedPinAttempts: number;
  lockedUntil: string | null;
}

export interface SyncAuthContext {
  requestingUser: AppUser;
  sessionMode: 'TERMINAL' | 'PERSONAL';
  isDemoPharmacy: boolean;
}

export type AuditLogCategory = 'ALL' | 'SALES' | 'INVENTORY' | 'TEAM';

export interface AuditLogPageResult {
  logs: AuditLogEntry[];
  total: number;
  hasMore: boolean;
  nextOffset: number;
}

export interface UserCredentialSeed {
  userId: string;
  pinHash?: string | null;
  pinProofKey?: string | null;
  passwordHash?: string | null;
}

/**
 * Clean Architecture Repository Port (Domain Layer).
 * Decouples Use Cases completely from PostgreSQL details.
 */
export interface IPharmacyRepository {
  findPharmacyByPhone(phone: string): Promise<{ pharmacy: PharmacyProfile; passwordHash: string } | null>;
  findPharmacyById(pharmacyId: string): Promise<PharmacyProfile | null>;
  getSyncRevision(pharmacyId: string): Promise<number>;
  createPharmacyWithSnapshot(params: {
    pharmacy: PharmacyProfile;
    passwordHash: string;
    ownerUserId?: string;
    markRbacMigrated?: boolean;
    users: AppUser[];
    userCredentials?: UserCredentialSeed[];
    suppliers: Supplier[];
    products: Product[];
    batches: Batch[];
    purchases: PurchaseInvoice[];
    sales: SaleInvoice[];
    auditLogs: AuditLogEntry[];
  }): Promise<void>;
  replacePharmacySnapshot(
    pharmacyId: string,
    snapshot: Omit<PharmacySnapshot, 'serverTimestamp' | 'syncRevision'>,
    actor: AppUser
  ): Promise<void>;
  getPharmacySnapshot(pharmacyId: string): Promise<PharmacySnapshot>;
  applySyncOperations(
    pharmacyId: string,
    operations: SyncOperation[],
    syncAuth: SyncAuthContext
  ): Promise<SyncBatchResult>;

  // Auth & Team Management Ports
  findUserAuthRecordById(pharmacyId: string, userId: string): Promise<StoredUserAuthRecord | null>;
  findUserAuthRecordByUsername(pharmacyId: string, username: string): Promise<StoredUserAuthRecord | null>;
  findUserAuthRecordByPhone(pharmacyId: string, phone: string): Promise<StoredUserAuthRecord | null>;
  findUserByInviteHash(pharmacyId: string, inviteTokenHash: string): Promise<StoredUserAuthRecord | null>;
  listPharmacyUserAuthRecords(pharmacyId: string): Promise<StoredUserAuthRecord[]>;
  findPrimaryOwnerAuthRecord(pharmacyId: string): Promise<StoredUserAuthRecord | null>;
  createTeamMember(params: {
    pharmacyId: string;
    user: AppUser;
    pinHash?: string | null;
    pinProofKey?: string | null;
    passwordHash?: string | null;
    inviteTokenHash?: string | null;
    inviteExpiresAt?: string | null;
    auditLog: AuditLogEntry;
  }): Promise<{ user: AppUser; syncRevision: number }>;
  updateTeamMember(params: {
    pharmacyId: string;
    userId: string;
    user: AppUser;
    pinHash?: string | null;
    pinProofKey?: string | null;
    passwordHash?: string | null;
    inviteTokenHash?: string | null;
    inviteExpiresAt?: string | null;
    bumpSessionVersion: boolean;
    resetFailedAttempts?: boolean;
    auditLogs: AuditLogEntry[];
  }): Promise<{ user: AppUser; sessionVersion: number; syncRevision: number }>;
  deleteTeamMember(params: {
    pharmacyId: string;
    userId: string;
    auditLog: AuditLogEntry;
  }): Promise<{ deletedUserId: string; syncRevision: number }>;
  recordPinAttemptResult(params: {
    pharmacyId: string;
    userId: string;
    success: boolean;
    maxAttempts?: number;
    lockDurationMs?: number;
    lockoutAuditLog?: AuditLogEntry;
  }): Promise<{ failedAttempts: number; lockedUntil: string | null }>;
  appendServerAuditLog(pharmacyId: string, log: AuditLogEntry): Promise<void>;
  queryAuditLogs(params: {
    pharmacyId: string;
    userId?: string;
    action?: string;
    category?: AuditLogCategory;
    from?: string;
    to?: string;
    limit?: number;
    offset?: number;
  }): Promise<AuditLogPageResult>;
}
