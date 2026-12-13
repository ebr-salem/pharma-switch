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
  serverTimestamp: string;
}

export interface SyncBatchResult {
  appliedIds: string[];
  skippedDuplicateIds: string[];
  conflicts: { operationId: string; reason: string }[];
  syncRevision: number;
  serverTimestamp: string;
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
    users: AppUser[];
    suppliers: Supplier[];
    products: Product[];
    batches: Batch[];
    purchases: PurchaseInvoice[];
    sales: SaleInvoice[];
    auditLogs: AuditLogEntry[];
  }): Promise<void>;
  replacePharmacySnapshot(
    pharmacyId: string,
    snapshot: Omit<PharmacySnapshot, 'serverTimestamp' | 'syncRevision'>
  ): Promise<void>;
  getPharmacySnapshot(pharmacyId: string): Promise<PharmacySnapshot>;
  applySyncOperations(pharmacyId: string, operations: SyncOperation[]): Promise<SyncBatchResult>;
}
