import Dexie, { type Table } from 'dexie';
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

export interface LocalMetaRecord {
  key: string;
  value: string;
}

export class PharmaLocalDB extends Dexie {
  pharmacies!: Table<PharmacyProfile, string>;
  users!: Table<AppUser, string>;
  suppliers!: Table<Supplier, string>;
  products!: Table<Product, string>;
  batches!: Table<Batch, string>;
  purchases!: Table<PurchaseInvoice, string>;
  sales!: Table<SaleInvoice, string>;
  adjustments!: Table<StockAdjustment, string>;
  auditLogs!: Table<AuditLogEntry, string>;
  syncQueue!: Table<SyncOperation, string>;
  meta!: Table<LocalMetaRecord, string>;

  constructor() {
    super('PharmaOfflineFirstDB_v1');
    this.version(1).stores({
      pharmacies: 'id, phone',
      users: 'id, pharmacyId, username, role',
      suppliers: 'id, pharmacyId, name',
      products: 'id, pharmacyId, barcode, name, category',
      batches: 'id, pharmacyId, productId, expiryDate, batchNumber',
      purchases: 'id, pharmacyId, supplierId, createdAt',
      sales: 'id, pharmacyId, receiptNumber, status, createdAt',
      adjustments: 'id, pharmacyId, productId, batchId, createdAt',
      auditLogs: 'id, pharmacyId, action, createdAt',
      syncQueue: 'id, pharmacyId, status, clientTimestamp',
      meta: 'key',
    });
  }
}

export const localDb = new PharmaLocalDB();
