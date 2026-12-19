import { z } from 'zod';
import type { Permission } from '../permissions/RolePermissions.js';

export type UnitType = 'BOX' | 'STRIP' | 'PIECE';

/**
 * Pharmacy team roles:
 * - OWNER: pharmacy owner (full control, protected from every other member).
 * - ADMIN: additional administrator created by the Owner (broad defaults, customizable by the Owner).
 * - STAFF: operational employee (limited defaults, customizable by Owner/authorized Admin).
 */
export type UserRole = 'OWNER' | 'ADMIN' | 'STAFF';

/** Pre-RBAC roles kept only for backward-compatible reads & reversible migration. */
export type LegacyUserRole = 'PHARMACIST' | 'ASSISTANT';

export type UserStatus = 'ACTIVE' | 'SUSPENDED' | 'REMOVED';

export const PAYMENT_METHODS = ['CASH', 'INSTAPAY', 'WALLET', 'CARD'] as const;
export type PaymentMethod = (typeof PAYMENT_METHODS)[number];

export type AdjustmentReason = 'STOCKTAKE' | 'DAMAGED' | 'EXPIRED_WRITE_OFF' | 'OPENING_BALANCE' | 'CORRECTION';

export interface PharmacyProfile {
  id: string;
  name: string;
  phone: string;
  address: string;
  isDemo?: boolean;
  ownerUserId?: string;
  createdAt: string;
}

/** Explicit per-member deviations from the role's default permission set. */
export interface PermissionOverrides {
  granted: Permission[];
  revoked: Permission[];
}

/**
 * Offline PIN verifier (PBKDF2-SHA256). Lets a shared terminal unlock a member while offline
 * without ever storing or syncing the plaintext PIN. The server keeps a separate scrypt hash.
 */
export interface PinVerifier {
  algo: 'PBKDF2-SHA256';
  iterations: number;
  salt: string; // hex
  hash: string; // hex
}

export interface AppUser {
  id: string;
  pharmacyId: string;
  name: string;
  username: string;
  /** Optional member phone / WhatsApp number for direct invite sharing. */
  phone?: string;
  role: UserRole;
  /**
   * DEPRECATED plaintext PIN. Only ever present for public demo pharmacies (known demo PINs).
   * Real pharmacies receive `pinVerifier` instead; the server never returns a real PIN.
   */
  pinCode?: string;
  pinVerifier?: PinVerifier;
  /** True when the PIN was set by someone else / is a weak legacy default and must be changed by the member. */
  pinSetupRequired?: boolean;
  /** Kept for backward compatibility; mirrors `status === 'ACTIVE'`. */
  active: boolean;
  status?: UserStatus;
  statusChangedAt?: string;
  permissionOverrides?: PermissionOverrides;
  /** Original pre-RBAC role (set by the roles migration so it can be reversed). */
  legacyRole?: LegacyUserRole;
  createdByUserId?: string;
  createdAt: string;
  updatedAt?: string;
}

export interface Product {
  id: string;
  pharmacyId: string;
  catalogId?: string;       // Optional link to CentralCatalogItem.id (never alters existing MVP fields)
  name: string;             // Commercial name (Arabic / English, e.g. "بنادول إكسترا - Panadol Extra")
  activeIngredient: string; // المادة الفعالة
  manufacturer: string;     // الشركة المنتجة
  category: string;         // التصنيف (مسكنات، مضادات حيوية، أطفال، تجميل...)
  barcode: string;          // International or local barcode
  stripsPerBox: number;     // >= 1 (1 if sold only by box/bottle like syrups)
  piecesPerStrip: number;   // >= 1 (e.g. 10 tablets per strip, or 1 if strip is smallest unit)
  allowStripSale: boolean;
  allowPieceSale: boolean;
  defaultBoxSalePrice: number; // Latest public price per Box (EGP)
  reorderLevelBoxes: number;   // حد إعادة الطلب بالعلبة
  /** True when pinned to the POS quick-access bar for fast-moving sales. */
  isPinned?: boolean;
  updatedAt: string;
}

export type CatalogAliasType =
  | 'OFFICIAL_AR'
  | 'OFFICIAL_EN'
  | 'VERIFIED_BRAND_AR'
  | 'VERIFIED_BRAND_EN'
  | 'ACTIVE_INGREDIENT_AR'
  | 'ACTIVE_INGREDIENT_EN'
  | 'PHONETIC_VERIFIED';

export interface CatalogVerifiedAlias {
  alias: string;
  normalizedAlias: string;
  aliasType: CatalogAliasType;
}

export interface CentralCatalogItem {
  id: string;
  arabicName: string;
  englishName: string;
  displayName: string;
  activeIngredient: string;
  activeIngredientAr?: string;
  barcode: string;
  barcodeValid?: boolean;
  strength: string;
  dosageForm: string;
  packageDescription: string;
  stripsPerBox: number | null;
  piecesPerStrip: number | null;
  packageReliable: boolean;
  manufacturer: string;
  category: string;
  referencePrice: number | null;
  oldReferencePrice?: number | null;
  verifiedAliases: string[];
  normalizedSearchText?: string;
  source: string;
  catalogVersion: number;
  isDiscontinued?: boolean;
  updatedAt: string;
}

export type SearchMatchTier =
  | 'EXACT_BARCODE'
  | 'EXACT_OFFICIAL_NAME'
  | 'EXACT_VERIFIED_ALIAS'
  | 'STRONG_PREFIX'
  | 'CROSS_LANGUAGE_ALIAS'
  | 'ACTIVE_INGREDIENT'
  | 'FUZZY_TYPO';

export interface UnifiedMedicineSearchResult {
  key: string;
  source: 'PHARMACY_ONLY' | 'PHARMACY_AND_CATALOG' | 'CENTRAL_CATALOG';
  matchTier: SearchMatchTier;
  score: number;
  displayName: string;
  arabicName: string;
  englishName: string;
  activeIngredient: string;
  barcode: string;
  strength: string;
  dosageForm: string;
  packageDescription: string;
  manufacturer: string;
  category: string;
  stripsPerBox: number | null;
  piecesPerStrip: number | null;
  packageReliable: boolean;
  suggestedPublicPrice: number | null;
  catalogItem?: CentralCatalogItem;
  existingProduct?: Product;
}

export interface Batch {
  id: string;
  pharmacyId: string;
  productId: string;
  batchNumber: string;         // رقم التشغيلة
  expiryDate: string;          // YYYY-MM-DD (last day of expiry month or exact date)
  quantityBaseUnits: number;   // INTEGER in smallest base unit (stripsPerBox * piecesPerStrip per box)
  purchasePricePerBox: number; // Invoice unit price before bonus
  netCostPerBox: number;       // True net cost per box AFTER bonus & discounts!
  salePricePerBox: number;     // Selling price per box for THIS batch (supports التسعيرتين)
  supplierId?: string;
  purchaseInvoiceId?: string;
  createdAt: string;
  updatedAt: string;
}

export interface Supplier {
  id: string;
  pharmacyId: string;
  name: string;          // e.g. ابن سينا فارما، المتحدة للصيادلة، فارما أوفرسيز
  representativeName: string;
  phone: string;
  whatsapp: string;
  paymentTermsDays: number; // 0 = نقدي، 7-30 يوم آجل
  balanceDue: number;       // إجمالي المديونية المستحقة للمورد
  updatedAt: string;
}

export interface PurchaseInvoiceItem {
  id: string;
  productId: string;
  productName: string;
  batchId: string;
  batchNumber: string;
  expiryDate: string;
  orderedBoxes: number;
  receivedBoxes: number;      // Supports partial receipt (استلام جزئي أو كلي)
  bonusBoxes: number;         // البونص المجاني
  publicPricePerBox: number;  // سعر الجمهور للعلبة
  pharmacistDiscountPct: number; // خصم الصيدلي %
  extraDiscountPct: number;      // خصم إضافي %
  unitInvoiceCost: number;       // تكلفة العلبة في الفاتورة قبل البونص
  netCostPerBox: number;         // صافي تكلفة العلبة الفعلي بعد البونص والخصم
  lineTotalCost: number;         // إجمالي السطر المدفوع فعلياً
}

export interface PurchaseInvoice {
  id: string;             // UUID / Idempotency Key
  pharmacyId: string;
  invoiceNumber: string;  // رقم فاتورة المخزن
  supplierId: string;
  supplierName: string;
  status: 'RECEIVED_FULL' | 'RECEIVED_PARTIAL' | 'RETURNED';
  isReturn?: boolean;     // مرتجع مورد
  items: PurchaseInvoiceItem[];
  subtotalCost: number;
  paidAmount: number;
  remainingAmount: number;
  dueDate?: string;
  createdByUserId: string;
  createdByUserName: string;
  createdAt: string;
}

export interface SaleBatchAllocation {
  batchId: string;
  batchNumber: string;
  expiryDate: string;
  deductedBaseUnits: number;
  salePricePerBox: number;
  netCostPerBox: number;
}

export interface SaleInvoiceItem {
  id: string;
  productId: string;
  productName: string;
  unitType: UnitType;
  unitQuantity: number;         // e.g., 1 (Strip) or 2 (Boxes)
  deductedBaseUnits: number;    // exact integer base units deducted
  unitPrice: number;            // selling price per chosen unit
  unitNetCost: number;          // true COGS per chosen unit
  discountAmount: number;
  lineTotal: number;            // (unitPrice * unitQuantity) - discountAmount
  lineProfit: number;           // lineTotal - (unitNetCost * unitQuantity)
  allocations: SaleBatchAllocation[];
}

export interface PaymentSplit {
  method: PaymentMethod;
  amount: number;
}

export interface SaleInvoice {
  id: string;                   // UUID / Idempotency Key
  pharmacyId: string;
  receiptNumber: string;        // Human-friendly sequential or timestamp code e.g. S-1042
  status: 'COMPLETED' | 'RETURNED' | 'VOIDED';
  parentSaleId?: string;        // Set when this is a customer return record
  items: SaleInvoiceItem[];
  subtotal: number;
  discountTotal: number;
  totalAmount: number;
  totalCogs: number;            // إجمالي تكلفة البضاعة المباعة الفعلية
  netProfit: number;            // صافي الربح الفعلي للفاتورة
  payments: PaymentSplit[];     // Supports split payment (نقدي + إنستاباي/محفظة)
  notes?: string;
  createdByUserId: string;
  createdByUserName: string;
  createdAt: string;
  /** Who returned/voided the invoice (original creator above is never overwritten). */
  statusChangedAt?: string;
  statusChangedByUserId?: string;
  statusChangedByUserName?: string;
}

export interface StockAdjustment {
  id: string;
  pharmacyId: string;
  productId: string;
  productName: string;
  batchId: string;
  batchNumber: string;
  previousBaseUnits: number;
  newBaseUnits: number;
  deltaBaseUnits: number;
  reason: AdjustmentReason;
  notes?: string;
  createdByUserId: string;
  createdByUserName: string;
  createdAt: string;
}

export const AUDIT_ACTIONS = [
  'SALE_CREATED',
  'SALE_RETURNED',
  'SALE_VOIDED',
  'PURCHASE_RECEIVED',
  'PURCHASE_RETURNED',
  'PRODUCT_UPSERTED',
  'PRODUCT_DELETED',
  'PRICE_CHANGED',
  'STOCK_ADJUSTED',
  'SUPPLIER_UPSERTED',
  'SUPPLIER_PAYMENT',
  'USER_UPDATED',
  'USER_CREATED',
  'USER_ROLE_CHANGED',
  'USER_PERMISSIONS_CHANGED',
  'USER_PIN_CHANGED',
  'USER_SUSPENDED',
  'USER_REACTIVATED',
  'USER_REMOVED',
  'USER_DELETED',
  'USER_LOCKED_OUT',
  'ROLES_MIGRATED',
  'OPERATION_REJECTED',
  'BACKUP_RESTORED',
] as const;

export type AuditAction = (typeof AUDIT_ACTIONS)[number];

export interface AuditLogEntry {
  id: string;
  pharmacyId: string;
  action: AuditAction;
  entityType: string;
  entityId: string;
  summary: string;
  /** Acting member (for SYSTEM entries: 'system'). */
  userId: string;
  userName: string;
  createdAt: string;
  /** USER = a pharmacy member; SYSTEM = server process/migration. Missing on legacy entries (= USER). */
  actorType?: 'USER' | 'SYSTEM';
  /** Snapshot of relevant fields before/after a sensitive change (never contains secrets). */
  before?: Record<string, unknown>;
  after?: Record<string, unknown>;
  result?: 'SUCCESS' | 'DENIED';
  /** Where the entry was produced: offline device sync queue or an online server endpoint. */
  source?: 'DEVICE_SYNC' | 'SERVER';
  /** Server receipt time (createdAt keeps the original device time for offline operations). */
  receivedAt?: string;
}

export type SyncOperationType =
  | 'UPSERT_PRODUCT'
  | 'DELETE_PRODUCT'
  | 'UPSERT_SUPPLIER'
  | 'RECORD_SUPPLIER_PAYMENT'
  | 'CREATE_SALE'
  | 'RETURN_SALE'
  | 'VOID_SALE'
  | 'RECEIVE_PURCHASE'
  | 'ADJUST_STOCK'
  | 'UPSERT_USER';

export interface SyncOperation {
  id: string;               // UUID Idempotency Key!
  pharmacyId: string;
  type: SyncOperationType;
  payload: Record<string, unknown>;
  userId: string;
  userName: string;
  clientTimestamp: string;
  /** HMAC proof tying offline operation to the authenticated shift user without storing plaintext PINs. */
  actorProof?: string;
  status: 'PENDING' | 'SYNCING' | 'SYNCED' | 'CONFLICT';
  retryCount: number;
  errorMessage?: string;
}

export const SyncOperationSchema = z.object({
  id: z.string().min(8),
  pharmacyId: z.string().min(1),
  type: z.enum([
    'UPSERT_PRODUCT',
    'DELETE_PRODUCT',
    'UPSERT_SUPPLIER',
    'RECORD_SUPPLIER_PAYMENT',
    'CREATE_SALE',
    'RETURN_SALE',
    'VOID_SALE',
    'RECEIVE_PURCHASE',
    'ADJUST_STOCK',
    'UPSERT_USER',
  ]),
  payload: z.record(z.unknown()),
  userId: z.string(),
  userName: z.string(),
  clientTimestamp: z.string(),
  actorProof: z.string().max(256).optional(),
});
