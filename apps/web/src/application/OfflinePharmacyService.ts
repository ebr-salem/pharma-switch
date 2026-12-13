import {
  allocateFefoForSale,
  buildDemoPharmacyDataset,
  calculatePurchaseLineCost,
  getBaseUnitsPerBox,
  hasPermission,
  roundMoney,
  type AdjustmentReason,
  type AppUser,
  type AuditLogEntry,
  type Batch,
  type PaymentSplit,
  type Product,
  type PurchaseInvoice,
  type PurchaseInvoiceItem,
  type SaleInvoice,
  type SaleInvoiceItem,
  type StockAdjustment,
  type Supplier,
  type SyncOperation,
  type SyncOperationType,
  type UnitType,
} from '@pharma/shared-domain';
import { localDb } from '../infrastructure/db/DexieDatabase';
import { ApiClient, type CloudSnapshot } from '../infrastructure/api/ApiClient';

function uuid(): string {
  if (typeof crypto !== 'undefined' && crypto.randomUUID) {
    return crypto.randomUUID();
  }
  return `id-${Date.now()}-${Math.random().toString(36).slice(2, 10)}`;
}

export interface CartDraftItem {
  product: Product;
  unitType: UnitType;
  unitQuantity: number;
  discountAmount: number;
  preferredBatchId?: string;
}

export interface PurchaseDraftItem {
  productId: string;
  batchNumber: string;
  expiryDate: string; // YYYY-MM-DD
  orderedBoxes: number;
  receivedBoxes: number;
  bonusBoxes: number;
  publicPricePerBox: number;
  pharmacistDiscountPct: number;
  extraDiscountPct: number;
}

/**
 * Clean Architecture Client Application Layer:
 * Executes every pharmacy operation Offline-First in IndexedDB (Dexie ACID transactions),
 * records an immutable AuditLogEntry, enqueues an idempotent UUID SyncOperation,
 * and triggers non-blocking cloud synchronization when online.
 */
export class OfflinePharmacyService {
  private static activeSyncPromise: Promise<{
    syncedCount: number;
    pulled: boolean;
    remainingCount: number;
    online: boolean;
  }> | null = null;
  private static rerunRequested = false;
  private static rerunForcePull = false;
  private static rerunExpectedRevision = 0;

  private static revisionKey(pharmacyId: string): string {
    return `syncRevision:${pharmacyId}`;
  }

  static async hydrateSnapshotToLocal(
    snapshot: CloudSnapshot,
    options?: { skipIfPendingQueue?: boolean; preserveActiveUser?: boolean }
  ): Promise<boolean> {
    const pid = snapshot.pharmacy.id;
    return localDb.transaction(
      'rw',
      [
        localDb.pharmacies,
        localDb.users,
        localDb.suppliers,
        localDb.products,
        localDb.batches,
        localDb.purchases,
        localDb.sales,
        localDb.adjustments,
        localDb.auditLogs,
        localDb.syncQueue,
        localDb.meta,
      ],
      async () => {
        if (options?.skipIfPendingQueue) {
          const actionablePending = await localDb.syncQueue
            .where('pharmacyId')
            .equals(pid)
            .filter((op) => op.status === 'PENDING' || (op.retryCount ?? 0) < 3)
            .count();
          if (actionablePending > 0) {
            return false;
          }
        }

        const existingActiveUser = await localDb.meta.get('activeUserId');

        await localDb.pharmacies.put(snapshot.pharmacy);
        await localDb.users.where('pharmacyId').equals(pid).delete();
        await localDb.suppliers.where('pharmacyId').equals(pid).delete();
        await localDb.products.where('pharmacyId').equals(pid).delete();
        await localDb.batches.where('pharmacyId').equals(pid).delete();
        await localDb.purchases.where('pharmacyId').equals(pid).delete();
        await localDb.sales.where('pharmacyId').equals(pid).delete();
        await localDb.adjustments.where('pharmacyId').equals(pid).delete();
        await localDb.auditLogs.where('pharmacyId').equals(pid).delete();

        if (snapshot.users?.length) await localDb.users.bulkPut(snapshot.users);
        if (snapshot.suppliers?.length) await localDb.suppliers.bulkPut(snapshot.suppliers);
        if (snapshot.products?.length) await localDb.products.bulkPut(snapshot.products);
        if (snapshot.batches?.length) await localDb.batches.bulkPut(snapshot.batches);
        if (snapshot.purchases?.length) await localDb.purchases.bulkPut(snapshot.purchases);
        if (snapshot.sales?.length) await localDb.sales.bulkPut(snapshot.sales);
        if (snapshot.adjustments?.length) await localDb.adjustments.bulkPut(snapshot.adjustments);
        if (snapshot.auditLogs?.length) await localDb.auditLogs.bulkPut(snapshot.auditLogs);

        await localDb.meta.put({ key: 'activePharmacyId', value: pid });

        const shouldPreserve = options?.preserveActiveUser !== false;
        const preservedStillValid =
          shouldPreserve &&
          existingActiveUser?.value &&
          snapshot.users?.some((u) => u.id === existingActiveUser.value && u.active);

        if (preservedStillValid && existingActiveUser) {
          await localDb.meta.put({ key: 'activeUserId', value: existingActiveUser.value });
        } else if (snapshot.users?.[0]) {
          await localDb.meta.put({ key: 'activeUserId', value: snapshot.users[0].id });
        }

        if (typeof snapshot.syncRevision === 'number' && snapshot.syncRevision > 0) {
          await localDb.meta.put({
            key: this.revisionKey(pid),
            value: String(snapshot.syncRevision),
          });
        }
        if (snapshot.serverTimestamp) {
          await localDb.meta.put({ key: 'lastSyncedAt', value: snapshot.serverTimestamp });
        }

        return true;
      }
    );
  }

  /**
   * Instant 1-Click Demo Mode: tries cloud-backed demo session first so cloud sync works live,
   * and falls back instantaneously to 100% local IndexedDB seeding if user opened the app completely offline!
   */
  static async launchInstantDemo(): Promise<string> {
    try {
      const existingDemoId = localStorage.getItem('pharma_demo_id') ?? undefined;
      const { token, snapshot } = await ApiClient.startDemoSession(existingDemoId);
      ApiClient.setToken(token);
      localStorage.setItem('pharma_demo_id', snapshot.pharmacy.id);
      await this.hydrateSnapshotToLocal(snapshot);
      return snapshot.pharmacy.id;
    } catch {
      // Pure offline fallback!
      const offlineDemoId = localStorage.getItem('pharma_demo_id') ?? 'demo-offline-local';
      localStorage.setItem('pharma_demo_id', offlineDemoId);
      const existing = await localDb.pharmacies.get(offlineDemoId);
      if (!existing) {
        const ds = buildDemoPharmacyDataset(offlineDemoId, new Date());
        await this.hydrateSnapshotToLocal({
          ...ds,
          adjustments: [],
        });
      } else {
        await localDb.meta.put({ key: 'activePharmacyId', value: offlineDemoId });
      }
      return offlineDemoId;
    }
  }

  private static createSyncOp(
    pharmacyId: string,
    user: AppUser,
    type: SyncOperationType,
    payload: Record<string, unknown>,
    nowIso: string
  ): SyncOperation {
    return {
      id: uuid(), // UUID Idempotency Key!
      pharmacyId,
      type,
      payload,
      userId: user.id,
      userName: user.name,
      clientTimestamp: nowIso,
      status: 'PENDING',
      retryCount: 0,
    };
  }

  /**
   * Executes a complete POS Sale locally in < 10ms using FEFO batch deduction + Split Payments.
   */
  static async completeSale(params: {
    pharmacyId: string;
    user: AppUser;
    cartItems: CartDraftItem[];
    invoiceDiscountAmount: number;
    payments: PaymentSplit[];
    notes?: string;
  }): Promise<SaleInvoice> {
    const { pharmacyId, user, cartItems, invoiceDiscountAmount, payments, notes } = params;
    if (!hasPermission(user.role, 'POS_SELL')) {
      throw new Error('ليست لديك صلاحية إتمام البيع.');
    }
    if (cartItems.length === 0) {
      throw new Error('الفاتورة فارغة! أضف صنفاً واحداً على الأقل.');
    }

    const nowIso = new Date().toISOString();
    const saleId = uuid();
    const count = await localDb.sales.where('pharmacyId').equals(pharmacyId).count();
    const receiptNumber = `S-${1001 + count}`;

    const saleInvoice = await localDb.transaction(
      'rw',
      [localDb.batches, localDb.sales, localDb.auditLogs, localDb.syncQueue],
      async () => {
        const saleItems: SaleInvoiceItem[] = [];
        let subtotal = 0;
        let itemDiscountsTotal = 0;
        let totalCogs = 0;

        for (const draft of cartItems) {
          const prodBatches = await localDb.batches
            .where('productId')
            .equals(draft.product.id)
            .toArray();

          const fefo = allocateFefoForSale({
            product: draft.product,
            batches: prodBatches,
            unitType: draft.unitType,
            unitQuantity: draft.unitQuantity,
            preferredBatchId: draft.preferredBatchId,
            referenceDateIso: nowIso.slice(0, 10),
          });

          // Deduct from local IndexedDB batches immediately
          for (const alloc of fefo.allocations) {
            const b = prodBatches.find((x) => x.id === alloc.batchId)!;
            b.quantityBaseUnits = Math.max(0, b.quantityBaseUnits - alloc.deductedBaseUnits);
            b.updatedAt = nowIso;
            await localDb.batches.put(b);
          }

          const lineDisc = Math.max(0, draft.discountAmount || 0);
          const lineTotal = roundMoney(Math.max(0, fefo.totalLinePrice - lineDisc));
          const lineProfit = roundMoney(lineTotal - fefo.totalLineCogs);

          subtotal += fefo.totalLinePrice;
          itemDiscountsTotal += lineDisc;
          totalCogs += fefo.totalLineCogs;

          saleItems.push({
            id: uuid(),
            productId: draft.product.id,
            productName: draft.product.name,
            unitType: draft.unitType,
            unitQuantity: draft.unitQuantity,
            deductedBaseUnits: fefo.deductedBaseUnits,
            unitPrice: fefo.effectiveUnitPrice,
            unitNetCost: fefo.effectiveUnitNetCost,
            discountAmount: lineDisc,
            lineTotal,
            lineProfit,
            allocations: fefo.allocations,
          });
        }

        subtotal = roundMoney(subtotal);
        totalCogs = roundMoney(totalCogs);
        const discountTotal = roundMoney(itemDiscountsTotal + Math.max(0, invoiceDiscountAmount));
        const totalAmount = roundMoney(Math.max(0, subtotal - discountTotal));
        const netProfit = roundMoney(totalAmount - totalCogs);

        const paidSum = roundMoney(payments.reduce((s, p) => s + p.amount, 0));
        if (Math.abs(paidSum - totalAmount) > 0.05) {
          throw new Error(`إجمالي طرق الدفع (${paidSum} ج.م) لا يساوي صافي الفاتورة (${totalAmount} ج.م).`);
        }

        const sale: SaleInvoice = {
          id: saleId,
          pharmacyId,
          receiptNumber,
          status: 'COMPLETED',
          items: saleItems,
          subtotal,
          discountTotal,
          totalAmount,
          totalCogs,
          netProfit,
          payments,
          notes,
          createdByUserId: user.id,
          createdByUserName: user.name,
          createdAt: nowIso,
        };

        const auditLog: AuditLogEntry = {
          id: uuid(),
          pharmacyId,
          action: 'SALE_CREATED',
          entityType: 'SaleInvoice',
          entityId: sale.id,
          summary: `بيع فاتورة ${sale.receiptNumber} بقيمة ${sale.totalAmount} ج.م (${sale.items.length} أصناف)`,
          userId: user.id,
          userName: user.name,
          createdAt: nowIso,
        };

        await localDb.sales.put(sale);
        await localDb.auditLogs.put(auditLog);
        await localDb.syncQueue.put(
          this.createSyncOp(pharmacyId, user, 'CREATE_SALE', { sale, auditLog }, nowIso)
        );

        return sale;
      }
    );

    void this.syncPendingOperations(pharmacyId);
    return saleInvoice;
  }

  /**
   * Customer Return or Owner Void Invoice — restores exact FEFO batches back to inventory!
   */
  static async returnOrVoidSale(params: {
    pharmacyId: string;
    user: AppUser;
    saleId: string;
    mode: 'RETURN' | 'VOID';
  }): Promise<void> {
    const { pharmacyId, user, saleId, mode } = params;
    const requiredPerm = mode === 'VOID' ? 'POS_VOID_INVOICE' : 'POS_RETURN';
    if (!hasPermission(user.role, requiredPerm)) {
      throw new Error(
        mode === 'VOID'
          ? 'إلغاء الفاتورة النهائي متاح لمالك الصيدلية فقط.'
          : 'ليست لديك صلاحية تسجيل مرتجع.'
      );
    }

    const nowIso = new Date().toISOString();
    await localDb.transaction(
      'rw',
      [localDb.sales, localDb.batches, localDb.auditLogs, localDb.syncQueue],
      async () => {
        const sale = await localDb.sales.get(saleId);
        if (!sale || sale.status !== 'COMPLETED') {
          throw new Error('هذه الفاتورة غير قابلة للاسترجاع أو تم استرجاعها مسبقاً.');
        }

        sale.status = mode === 'VOID' ? 'VOIDED' : 'RETURNED';
        await localDb.sales.put(sale);

        // Restore exact batch quantities
        for (const item of sale.items) {
          for (const alloc of item.allocations) {
            const batch = await localDb.batches.get(alloc.batchId);
            if (batch) {
              batch.quantityBaseUnits += alloc.deductedBaseUnits;
              batch.updatedAt = nowIso;
              await localDb.batches.put(batch);
            }
          }
        }

        const auditLog: AuditLogEntry = {
          id: uuid(),
          pharmacyId,
          action: mode === 'VOID' ? 'SALE_VOIDED' : 'SALE_RETURNED',
          entityType: 'SaleInvoice',
          entityId: sale.id,
          summary: `${mode === 'VOID' ? 'إلغاء فاتورة' : 'مرتجع عميل للفاتورة'} ${sale.receiptNumber} (${sale.totalAmount} ج.م) وإعادة الرصيد للتشغيلات`,
          userId: user.id,
          userName: user.name,
          createdAt: nowIso,
        };

        await localDb.auditLogs.put(auditLog);
        await localDb.syncQueue.put(
          this.createSyncOp(
            pharmacyId,
            user,
            mode === 'VOID' ? 'VOID_SALE' : 'RETURN_SALE',
            { originalSaleId: sale.id, auditLog },
            nowIso
          )
        );
      }
    );

    void this.syncPendingOperations(pharmacyId);
  }

  /**
   * Receives a Supplier Purchase Invoice (or Supplier Return) with Bonus + Discount % Net Cost calculation.
   */
  static async receivePurchaseInvoice(params: {
    pharmacyId: string;
    user: AppUser;
    supplierId: string;
    invoiceNumber: string;
    items: PurchaseDraftItem[];
    paidAmount: number;
    isReturn?: boolean;
  }): Promise<PurchaseInvoice> {
    const { pharmacyId, user, supplierId, invoiceNumber, items, paidAmount, isReturn } = params;
    if (!hasPermission(user.role, 'PURCHASE_CREATE')) {
      throw new Error('ليست لديك صلاحية تسجيل فواتير المشتريات.');
    }
    if (items.length === 0) {
      throw new Error('أضف صنفاً واحداً على الأقل في فاتورة المشتريات.');
    }

    const nowIso = new Date().toISOString();
    const purchaseId = uuid();

    const created = await localDb.transaction(
      'rw',
      [
        localDb.products,
        localDb.batches,
        localDb.suppliers,
        localDb.purchases,
        localDb.auditLogs,
        localDb.syncQueue,
      ],
      async () => {
        const supplier = await localDb.suppliers.get(supplierId);
        if (!supplier) {
          throw new Error('يرجى اختيار المورد أولاً.');
        }

        const invoiceItems: PurchaseInvoiceItem[] = [];
        const touchedBatches: Batch[] = [];
        const updatedProducts: Product[] = [];
        let subtotalCost = 0;
        let isPartial = false;

        for (const line of items) {
          const product = await localDb.products.get(line.productId);
          if (!product) throw new Error('أحد الأصناف غير موجود.');

          if (line.receivedBoxes < line.orderedBoxes) {
            isPartial = true;
          }

          const calc = calculatePurchaseLineCost({
            receivedBoxes: line.receivedBoxes,
            bonusBoxes: line.bonusBoxes,
            publicPricePerBox: line.publicPricePerBox,
            pharmacistDiscountPct: line.pharmacistDiscountPct,
            extraDiscountPct: line.extraDiscountPct,
          });

          const basePerBox = getBaseUnitsPerBox(product);
          const deltaBaseUnits = calc.totalBoxesEnteredStock * basePerBox;

          // Check if matching batch (same product + batchNumber + expiryDate + salePrice) exists
          const cleanBatchNum = (line.batchNumber || `B-${Date.now().toString().slice(-4)}`).trim();
          const existingBatches = await localDb.batches
            .where('productId')
            .equals(product.id)
            .toArray();
          let batch = existingBatches.find(
            (b) =>
              b.batchNumber.toLowerCase() === cleanBatchNum.toLowerCase() &&
              b.expiryDate === line.expiryDate &&
              Math.abs(b.salePricePerBox - line.publicPricePerBox) < 0.01
          );

          if (batch) {
            if (isReturn) {
              if (batch.quantityBaseUnits < deltaBaseUnits) {
                throw new Error(`رصيد التشغيلة ${batch.batchNumber} لا يكفي لمرتجع المورد.`);
              }
              batch.quantityBaseUnits -= deltaBaseUnits;
            } else {
              batch.quantityBaseUnits += deltaBaseUnits;
              batch.netCostPerBox = calc.netCostPerBox;
              batch.purchasePricePerBox = calc.unitInvoiceCost;
            }
            batch.updatedAt = nowIso;
          } else {
            if (isReturn) {
              throw new Error(`لا توجد تشغيلة مطابقة لعمل مرتجع مورد للصنف ${product.name}.`);
            }
            batch = {
              id: uuid(),
              pharmacyId,
              productId: product.id,
              batchNumber: cleanBatchNum,
              expiryDate: line.expiryDate,
              quantityBaseUnits: deltaBaseUnits,
              purchasePricePerBox: calc.unitInvoiceCost,
              netCostPerBox: calc.netCostPerBox,
              salePricePerBox: line.publicPricePerBox,
              supplierId: supplier.id,
              purchaseInvoiceId: purchaseId,
              createdAt: nowIso,
              updatedAt: nowIso,
            };
          }

          await localDb.batches.put(batch);
          touchedBatches.push(batch);

          // Update product's latest default box price if higher/changed
          if (!isReturn && line.publicPricePerBox > 0 && product.defaultBoxSalePrice !== line.publicPricePerBox) {
            product.defaultBoxSalePrice = line.publicPricePerBox;
            product.updatedAt = nowIso;
            await localDb.products.put(product);
            updatedProducts.push(product);
          }

          subtotalCost += calc.lineTotalCost;
          invoiceItems.push({
            id: uuid(),
            productId: product.id,
            productName: product.name,
            batchId: batch.id,
            batchNumber: batch.batchNumber,
            expiryDate: batch.expiryDate,
            orderedBoxes: line.orderedBoxes,
            receivedBoxes: line.receivedBoxes,
            bonusBoxes: line.bonusBoxes,
            publicPricePerBox: line.publicPricePerBox,
            pharmacistDiscountPct: line.pharmacistDiscountPct,
            extraDiscountPct: line.extraDiscountPct,
            unitInvoiceCost: calc.unitInvoiceCost,
            netCostPerBox: calc.netCostPerBox,
            lineTotalCost: calc.lineTotalCost,
          });
        }

        subtotalCost = roundMoney(subtotalCost);
        const cleanPaid = roundMoney(Math.min(subtotalCost, Math.max(0, paidAmount)));
        const remainingAmount = roundMoney(subtotalCost - cleanPaid);

        if (isReturn) {
          supplier.balanceDue = roundMoney(Math.max(0, supplier.balanceDue - remainingAmount));
        } else {
          supplier.balanceDue = roundMoney(supplier.balanceDue + remainingAmount);
        }
        supplier.updatedAt = nowIso;
        await localDb.suppliers.put(supplier);

        const dueDateObj = new Date(nowIso);
        dueDateObj.setUTCDate(dueDateObj.getUTCDate() + (supplier.paymentTermsDays || 0));

        const purchase: PurchaseInvoice = {
          id: purchaseId,
          pharmacyId,
          invoiceNumber: invoiceNumber.trim() || `PUR-${Date.now().toString().slice(-5)}`,
          supplierId: supplier.id,
          supplierName: supplier.name,
          status: isReturn ? 'RETURNED' : isPartial ? 'RECEIVED_PARTIAL' : 'RECEIVED_FULL',
          isReturn: Boolean(isReturn),
          items: invoiceItems,
          subtotalCost,
          paidAmount: cleanPaid,
          remainingAmount,
          dueDate: dueDateObj.toISOString().slice(0, 10),
          createdByUserId: user.id,
          createdByUserName: user.name,
          createdAt: nowIso,
        };

        const auditLog: AuditLogEntry = {
          id: uuid(),
          pharmacyId,
          action: isReturn ? 'PURCHASE_RETURNED' : 'PURCHASE_RECEIVED',
          entityType: 'PurchaseInvoice',
          entityId: purchase.id,
          summary: `${isReturn ? 'مرتجع مشتريات للمورد' : 'استلام فاتورة مشتريات'} ${purchase.invoiceNumber} - ${supplier.name} بإجمالي ${subtotalCost} ج.م`,
          userId: user.id,
          userName: user.name,
          createdAt: nowIso,
        };

        await localDb.purchases.put(purchase);
        await localDb.auditLogs.put(auditLog);
        await localDb.syncQueue.put(
          this.createSyncOp(
            pharmacyId,
            user,
            'RECEIVE_PURCHASE',
            {
              purchase,
              batches: touchedBatches,
              updatedProducts,
              updatedSupplier: supplier,
              auditLog,
            },
            nowIso
          )
        );

        return purchase;
      }
    );

    void this.syncPendingOperations(pharmacyId);
    return created;
  }

  /**
   * Upserts a Product in Catalog (+ optional initial opening stock batch for fast 1-step entry!).
   */
  static async upsertProduct(params: {
    pharmacyId: string;
    user: AppUser;
    product: Omit<Product, 'id' | 'pharmacyId' | 'updatedAt'> & { id?: string };
    openingBatch?: {
      boxes: number;
      extraStrips?: number;
      expiryDate: string;
      batchNumber?: string;
      netCostPerBox: number;
    };
  }): Promise<Product> {
    const { pharmacyId, user, product: draft, openingBatch } = params;
    if (!hasPermission(user.role, 'CATALOG_EDIT')) {
      throw new Error('ليست لديك صلاحية إضافة أو تعديل الأصناف.');
    }

    const nowIso = new Date().toISOString();
    const savedProduct: Product = {
      id: draft.id ?? uuid(),
      pharmacyId,
      name: draft.name.trim(),
      activeIngredient: draft.activeIngredient.trim(),
      manufacturer: draft.manufacturer.trim(),
      category: draft.category.trim() || 'عام',
      barcode: draft.barcode.trim(),
      stripsPerBox: Math.max(1, Math.floor(draft.stripsPerBox || 1)),
      piecesPerStrip: Math.max(1, Math.floor(draft.piecesPerStrip || 1)),
      allowStripSale: draft.stripsPerBox > 1 ? Boolean(draft.allowStripSale) : false,
      allowPieceSale: draft.piecesPerStrip > 1 ? Boolean(draft.allowPieceSale) : false,
      defaultBoxSalePrice: roundMoney(Math.max(0, draft.defaultBoxSalePrice)),
      reorderLevelBoxes: Math.max(0, draft.reorderLevelBoxes || 0),
      updatedAt: nowIso,
    };

    let initialBatch: Batch | undefined;
    if (openingBatch && (openingBatch.boxes > 0 || (openingBatch.extraStrips ?? 0) > 0)) {
      const basePerBox = getBaseUnitsPerBox(savedProduct);
      const qtyBase =
        openingBatch.boxes * basePerBox +
        (openingBatch.extraStrips ?? 0) * savedProduct.piecesPerStrip;
      initialBatch = {
        id: uuid(),
        pharmacyId,
        productId: savedProduct.id,
        batchNumber: openingBatch.batchNumber?.trim() || `OPEN-${Date.now().toString().slice(-4)}`,
        expiryDate: openingBatch.expiryDate,
        quantityBaseUnits: qtyBase,
        purchasePricePerBox: openingBatch.netCostPerBox,
        netCostPerBox: openingBatch.netCostPerBox,
        salePricePerBox: savedProduct.defaultBoxSalePrice,
        createdAt: nowIso,
        updatedAt: nowIso,
      };
    }

    const auditLog: AuditLogEntry = {
      id: uuid(),
      pharmacyId,
      action: 'PRODUCT_UPSERTED',
      entityType: 'Product',
      entityId: savedProduct.id,
      summary: `${draft.id ? 'تعديل بيانات صنف' : 'إضافة صنف جديد'}: ${savedProduct.name} (سعر العلبة ${savedProduct.defaultBoxSalePrice} ج.م)`,
      userId: user.id,
      userName: user.name,
      createdAt: nowIso,
    };

    await localDb.transaction(
      'rw',
      [localDb.products, localDb.batches, localDb.auditLogs, localDb.syncQueue],
      async () => {
        await localDb.products.put(savedProduct);
        if (initialBatch) {
          await localDb.batches.put(initialBatch);
        }
        await localDb.auditLogs.put(auditLog);
        await localDb.syncQueue.put(
          this.createSyncOp(
            pharmacyId,
            user,
            'UPSERT_PRODUCT',
            { product: savedProduct, initialBatch, auditLog },
            nowIso
          )
        );
      }
    );

    void this.syncPendingOperations(pharmacyId);
    return savedProduct;
  }

  /**
   * Stocktaking & Stock Adjustment (الجرد والتسويات والتالف).
   */
  static async adjustBatchStock(params: {
    pharmacyId: string;
    user: AppUser;
    batchId: string;
    newQuantityBaseUnits: number;
    reason: AdjustmentReason;
    notes?: string;
  }): Promise<void> {
    const { pharmacyId, user, batchId, newQuantityBaseUnits, reason, notes } = params;
    if (!hasPermission(user.role, 'INVENTORY_ADJUST')) {
      throw new Error('ليست لديك صلاحية إجراء الجرد والتسويات.');
    }

    const nowIso = new Date().toISOString();
    await localDb.transaction(
      'rw',
      [localDb.batches, localDb.products, localDb.adjustments, localDb.auditLogs, localDb.syncQueue],
      async () => {
        const batch = await localDb.batches.get(batchId);
        if (!batch) throw new Error('التشغيلة غير موجودة.');
        const product = await localDb.products.get(batch.productId);

        const prev = batch.quantityBaseUnits;
        const next = Math.max(0, Math.round(newQuantityBaseUnits));
        const delta = next - prev;
        if (delta === 0) return;

        batch.quantityBaseUnits = next;
        batch.updatedAt = nowIso;
        await localDb.batches.put(batch);

        const adjustment: StockAdjustment = {
          id: uuid(),
          pharmacyId,
          productId: batch.productId,
          productName: product?.name ?? 'صنف',
          batchId: batch.id,
          batchNumber: batch.batchNumber,
          previousBaseUnits: prev,
          newBaseUnits: next,
          deltaBaseUnits: delta,
          reason,
          notes,
          createdByUserId: user.id,
          createdByUserName: user.name,
          createdAt: nowIso,
        };

        const reasonArabic =
          reason === 'STOCKTAKE'
            ? 'تسوية جرد فعلي'
            : reason === 'DAMAGED'
              ? 'تسجيل تالف/كسر'
              : reason === 'EXPIRED_WRITE_OFF'
                ? 'إعدام/عزل منتهي الصلاحية'
                : 'تسوية مخزنية';

        const auditLog: AuditLogEntry = {
          id: uuid(),
          pharmacyId,
          action: 'STOCK_ADJUSTED',
          entityType: 'Batch',
          entityId: batch.id,
          summary: `${reasonArabic} للصنف "${product?.name ?? ''}" (تشغيلة ${batch.batchNumber}) بفارق ${delta > 0 ? `+${delta}` : delta} وحدة أساسية`,
          userId: user.id,
          userName: user.name,
          createdAt: nowIso,
        };

        await localDb.adjustments.put(adjustment);
        await localDb.auditLogs.put(auditLog);
        await localDb.syncQueue.put(
          this.createSyncOp(
            pharmacyId,
            user,
            'ADJUST_STOCK',
            { adjustment, updatedBatch: batch, auditLog },
            nowIso
          )
        );
      }
    );

    void this.syncPendingOperations(pharmacyId);
  }

  /**
   * Upsert Supplier or Record Supplier Payment
   */
  static async upsertSupplier(params: {
    pharmacyId: string;
    user: AppUser;
    supplier: Omit<Supplier, 'id' | 'pharmacyId' | 'updatedAt'> & { id?: string };
  }): Promise<Supplier> {
    const nowIso = new Date().toISOString();
    const saved: Supplier = {
      id: params.supplier.id ?? uuid(),
      pharmacyId: params.pharmacyId,
      name: params.supplier.name.trim(),
      representativeName: params.supplier.representativeName.trim(),
      phone: params.supplier.phone.trim(),
      whatsapp: params.supplier.whatsapp.trim(),
      paymentTermsDays: Math.max(0, params.supplier.paymentTermsDays || 0),
      balanceDue: roundMoney(Math.max(0, params.supplier.balanceDue || 0)),
      updatedAt: nowIso,
    };

    await localDb.transaction('rw', [localDb.suppliers, localDb.syncQueue], async () => {
      await localDb.suppliers.put(saved);
      await localDb.syncQueue.put(
        this.createSyncOp(params.pharmacyId, params.user, 'UPSERT_SUPPLIER', { supplier: saved }, nowIso)
      );
    });

    void this.syncPendingOperations(params.pharmacyId);
    return saved;
  }

  static async paySupplier(params: {
    pharmacyId: string;
    user: AppUser;
    supplierId: string;
    amount: number;
  }): Promise<void> {
    const nowIso = new Date().toISOString();
    await localDb.transaction(
      'rw',
      [localDb.suppliers, localDb.auditLogs, localDb.syncQueue],
      async () => {
        const sup = await localDb.suppliers.get(params.supplierId);
        if (!sup) throw new Error('المورد غير موجود.');
        const amt = roundMoney(Math.max(0, params.amount));
        sup.balanceDue = roundMoney(Math.max(0, sup.balanceDue - amt));
        sup.updatedAt = nowIso;
        await localDb.suppliers.put(sup);

        const auditLog: AuditLogEntry = {
          id: uuid(),
          pharmacyId: params.pharmacyId,
          action: 'SUPPLIER_PAYMENT',
          entityType: 'Supplier',
          entityId: sup.id,
          summary: `سداد دفعة ${amt} ج.م للمورد "${sup.name}" (المتبقي: ${sup.balanceDue} ج.م)`,
          userId: params.user.id,
          userName: params.user.name,
          createdAt: nowIso,
        };
        await localDb.auditLogs.put(auditLog);
        await localDb.syncQueue.put(
          this.createSyncOp(
            params.pharmacyId,
            params.user,
            'RECORD_SUPPLIER_PAYMENT',
            { supplierId: sup.id, amount: amt, auditLog },
            nowIso
          )
        );
      }
    );

    void this.syncPendingOperations(params.pharmacyId);
  }

  /**
   * Add or Update Staff User (Owner only)
   */
  static async upsertStaffUser(params: {
    pharmacyId: string;
    actor: AppUser;
    staff: Omit<AppUser, 'id' | 'pharmacyId' | 'createdAt'> & { id?: string };
  }): Promise<AppUser> {
    if (!hasPermission(params.actor.role, 'MANAGE_USERS')) {
      throw new Error('إدارة المستخدمين والصلاحيات متاحة لمالك الصيدلية فقط.');
    }
    const nowIso = new Date().toISOString();
    const saved: AppUser = {
      id: params.staff.id ?? uuid(),
      pharmacyId: params.pharmacyId,
      name: params.staff.name.trim(),
      username: params.staff.username.trim() || 'staff',
      role: params.staff.role,
      pinCode: params.staff.pinCode.trim() || '0000',
      active: params.staff.active,
      createdAt: nowIso,
    };

    const auditLog: AuditLogEntry = {
      id: uuid(),
      pharmacyId: params.pharmacyId,
      action: 'USER_UPDATED',
      entityType: 'AppUser',
      entityId: saved.id,
      summary: `حفظ حساب مستخدم: ${saved.name} (${saved.role})`,
      userId: params.actor.id,
      userName: params.actor.name,
      createdAt: nowIso,
    };

    await localDb.transaction(
      'rw',
      [localDb.users, localDb.auditLogs, localDb.syncQueue],
      async () => {
        await localDb.users.put(saved);
        await localDb.auditLogs.put(auditLog);
        await localDb.syncQueue.put(
          this.createSyncOp(
            params.pharmacyId,
            params.actor,
            'UPSERT_USER',
            { user: saved, auditLog },
            nowIso
          )
        );
      }
    );

    void this.syncPendingOperations(params.pharmacyId);
    return saved;
  }

  /**
   * Full Two-Way Synchronization Engine (Push -> Pull with atomic revision check):
   * 1) Pushes all pending local UUID operations to PostgreSQL first so offline work is never lost.
   * 2) Compares local syncRevision against cloud syncRevision and pulls remote updates made on other devices.
   */
  static async synchronizePharmacy(
    pharmacyId: string,
    options?: { forcePull?: boolean; expectedMinRevision?: number }
  ): Promise<{
    syncedCount: number;
    pulled: boolean;
    remainingCount: number;
    online: boolean;
  }> {
    if (!ApiClient.isEffectivelyOnline() || !ApiClient.hasToken()) {
      const rem = await localDb.syncQueue.where('pharmacyId').equals(pharmacyId).count();
      return { syncedCount: 0, pulled: false, remainingCount: rem, online: false };
    }

    if (this.activeSyncPromise) {
      this.rerunRequested = true;
      if (options?.forcePull) {
        this.rerunForcePull = true;
      }
      if (options?.expectedMinRevision && options.expectedMinRevision > this.rerunExpectedRevision) {
        this.rerunExpectedRevision = options.expectedMinRevision;
      }
      return this.activeSyncPromise;
    }

    this.activeSyncPromise = this.runSyncLoop(pharmacyId, options);
    try {
      return await this.activeSyncPromise;
    } finally {
      this.activeSyncPromise = null;
    }
  }

  static async syncPendingOperations(pharmacyId: string): Promise<{
    syncedCount: number;
    pulled: boolean;
    remainingCount: number;
    online: boolean;
  }> {
    return this.synchronizePharmacy(pharmacyId);
  }

  private static async runSyncLoop(
    pharmacyId: string,
    initialOptions?: { forcePull?: boolean; expectedMinRevision?: number }
  ): Promise<{
    syncedCount: number;
    pulled: boolean;
    remainingCount: number;
    online: boolean;
  }> {
    let totalSynced = 0;
    let anyPulled = false;
    let forcePull = Boolean(initialOptions?.forcePull);
    let expectedMinRevision = initialOptions?.expectedMinRevision ?? 0;

    for (let pass = 0; pass < 3; pass += 1) {
      this.rerunRequested = false;
      this.rerunForcePull = false;
      this.rerunExpectedRevision = 0;

      if (!ApiClient.isEffectivelyOnline() || !ApiClient.hasToken()) {
        const rem = await localDb.syncQueue.where('pharmacyId').equals(pharmacyId).count();
        return { syncedCount: totalSynced, pulled: anyPulled, remainingCount: rem, online: false };
      }

      try {
        // --- STEP 1: PUSH pending local operations first ---
        const allQueued = await localDb.syncQueue
          .where('pharmacyId')
          .equals(pharmacyId)
          .sortBy('clientTimestamp');
        const actionable = allQueued.filter(
          (op) => op.status === 'PENDING' || (op.retryCount ?? 0) < 3
        );

        const localRevBeforePush = Number(
          (await localDb.meta.get(this.revisionKey(pharmacyId)))?.value ?? 0
        );
        let skipPullAfterCleanSingleDevicePush = false;

        if (actionable.length > 0) {
          const res = await ApiClient.pushSyncOperations(actionable);
          const completedIds = [...res.appliedIds, ...res.skippedDuplicateIds];
          if (completedIds.length > 0) {
            await localDb.syncQueue.bulkDelete(completedIds);
            totalSynced += completedIds.length;
          }

          for (const conflict of res.conflicts) {
            const prevOp = actionable.find((o) => o.id === conflict.operationId);
            const nextRetry = (prevOp?.retryCount ?? 0) + 1;
            await localDb.syncQueue.update(conflict.operationId, {
              status: 'CONFLICT',
              retryCount: nextRetry,
              errorMessage: conflict.reason,
            });
          }

          await localDb.meta.put({ key: 'lastSyncedAt', value: res.serverTimestamp });

          // Fast-path optimization: if this device was already in sync with localRevBeforePush
          // and our applied ops account for 100% of the server revision increment, no remote changes exist.
          if (
            !forcePull &&
            localRevBeforePush > 0 &&
            res.conflicts.length === 0 &&
            res.syncRevision === localRevBeforePush + res.appliedIds.length &&
            res.syncRevision >= expectedMinRevision
          ) {
            await localDb.meta.put({
              key: this.revisionKey(pharmacyId),
              value: String(res.syncRevision),
            });
            skipPullAfterCleanSingleDevicePush = true;
          }
        }

        // --- STEP 2: PULL remote changes from other devices if needed ---
        if (!skipPullAfterCleanSingleDevicePush) {
          const remainingActionable = await localDb.syncQueue
            .where('pharmacyId')
            .equals(pharmacyId)
            .filter((op) => op.status === 'PENDING' || (op.retryCount ?? 0) < 3)
            .count();

          if (remainingActionable === 0) {
            const currentLocalRev = Number(
              (await localDb.meta.get(this.revisionKey(pharmacyId)))?.value ?? 0
            );

            let shouldPull =
              forcePull ||
              currentLocalRev === 0 ||
              (expectedMinRevision > 0 && expectedMinRevision > currentLocalRev);

            if (!shouldPull) {
              const status = await ApiClient.getSyncStatus();
              if (status.syncRevision !== currentLocalRev) {
                shouldPull = true;
              }
            }

            if (shouldPull) {
              const { snapshot } = await ApiClient.pullSnapshot();
              const hydrated = await this.hydrateSnapshotToLocal(snapshot, {
                skipIfPendingQueue: true,
                preserveActiveUser: true,
              });
              if (hydrated) {
                anyPulled = true;
              } else {
                // A new local operation was queued while pull was in flight -> loop immediately to push it!
                this.rerunRequested = true;
              }
            }
          }
        }
      } catch {
        const rem = await localDb.syncQueue.where('pharmacyId').equals(pharmacyId).count();
        return { syncedCount: totalSynced, pulled: anyPulled, remainingCount: rem, online: false };
      }

      if (!this.rerunRequested) {
        break;
      }
      forcePull = this.rerunForcePull;
      expectedMinRevision = this.rerunExpectedRevision;
    }

    const rem = await localDb.syncQueue.where('pharmacyId').equals(pharmacyId).count();
    return { syncedCount: totalSynced, pulled: anyPulled, remainingCount: rem, online: true };
  }

  /**
   * Manual JSON Backup Export & Restore (Required by Section 7 of PRD for safe phone migration).
   */
  static async exportLocalBackup(pharmacyId: string): Promise<CloudSnapshot> {
    const pharmacy = await localDb.pharmacies.get(pharmacyId);
    if (!pharmacy) throw new Error('لا توجد بيانات صيدلية للتصدير.');

    const [users, suppliers, products, batches, purchases, sales, adjustments, auditLogs] =
      await Promise.all([
        localDb.users.where('pharmacyId').equals(pharmacyId).toArray(),
        localDb.suppliers.where('pharmacyId').equals(pharmacyId).toArray(),
        localDb.products.where('pharmacyId').equals(pharmacyId).toArray(),
        localDb.batches.where('pharmacyId').equals(pharmacyId).toArray(),
        localDb.purchases.where('pharmacyId').equals(pharmacyId).toArray(),
        localDb.sales.where('pharmacyId').equals(pharmacyId).toArray(),
        localDb.adjustments.where('pharmacyId').equals(pharmacyId).toArray(),
        localDb.auditLogs.where('pharmacyId').equals(pharmacyId).toArray(),
      ]);

    return {
      pharmacy,
      users,
      suppliers,
      products,
      batches,
      purchases,
      sales,
      adjustments,
      auditLogs,
      serverTimestamp: new Date().toISOString(),
    };
  }

  static async importLocalBackup(pharmacyId: string, backup: CloudSnapshot): Promise<void> {
    const normalized: CloudSnapshot = {
      ...backup,
      pharmacy: { ...backup.pharmacy, id: pharmacyId },
      users: (backup.users ?? []).map((x) => ({ ...x, pharmacyId })),
      suppliers: (backup.suppliers ?? []).map((x) => ({ ...x, pharmacyId })),
      products: (backup.products ?? []).map((x) => ({ ...x, pharmacyId })),
      batches: (backup.batches ?? []).map((x) => ({ ...x, pharmacyId })),
      purchases: (backup.purchases ?? []).map((x) => ({ ...x, pharmacyId })),
      sales: (backup.sales ?? []).map((x) => ({ ...x, pharmacyId })),
      adjustments: (backup.adjustments ?? []).map((x) => ({ ...x, pharmacyId })),
      auditLogs: (backup.auditLogs ?? []).map((x) => ({ ...x, pharmacyId })),
    };

    await this.hydrateSnapshotToLocal(normalized, { preserveActiveUser: false });
    if (ApiClient.isEffectivelyOnline() && ApiClient.hasToken()) {
      try {
        const { snapshot } = await ApiClient.restoreCloudBackup(normalized);
        await this.hydrateSnapshotToLocal(snapshot, { preserveActiveUser: true });
      } catch {
        // local restore already succeeded
      }
    }
  }
}
