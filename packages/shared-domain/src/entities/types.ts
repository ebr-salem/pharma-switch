import { z } from 'zod';

export type UnitType = 'BOX' | 'STRIP' | 'PIECE';

export type UserRole = 'OWNER' | 'PHARMACIST' | 'ASSISTANT';

export type PaymentMethod = 'CASH' | 'INSTAPAY' | 'WALLET' | 'CARD';

export type AdjustmentReason = 'STOCKTAKE' | 'DAMAGED' | 'EXPIRED_WRITE_OFF' | 'OPENING_BALANCE' | 'CORRECTION';

export interface PharmacyProfile {
  id: string;
  name: string;
  phone: string;
  address: string;
  isDemo?: boolean;
  createdAt: string;
}

export interface AppUser {
  id: string;
  pharmacyId: string;
  name: string;
  username: string;
  role: UserRole;
  pinCode: string; // Quick 4-digit PIN for fast shift/cashier switching on mobile
  active: boolean;
  createdAt: string;
}

export interface Product {
  id: string;
  pharmacyId: string;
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
  updatedAt: string;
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

export interface AuditLogEntry {
  id: string;
  pharmacyId: string;
  action:
    | 'SALE_CREATED'
    | 'SALE_RETURNED'
    | 'SALE_VOIDED'
    | 'PURCHASE_RECEIVED'
    | 'PURCHASE_RETURNED'
    | 'PRODUCT_UPSERTED'
    | 'PRODUCT_DELETED'
    | 'STOCK_ADJUSTED'
    | 'SUPPLIER_PAYMENT'
    | 'USER_UPDATED'
    | 'BACKUP_RESTORED';
  entityType: string;
  entityId: string;
  summary: string;
  userId: string;
  userName: string;
  createdAt: string;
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
});
