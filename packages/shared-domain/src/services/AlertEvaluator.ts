import type { Batch, Product, SaleInvoice, Supplier } from '../entities/types.js';
import { baseUnitsToEquivalentBoxes, getBaseUnitsPerBox, roundMoney } from '../value-objects/UnitConversion.js';
import { daysUntilExpiry, inspectProductBatches } from './FefoAllocator.js';

export interface ExpiryAlertItem {
  batchId: string;
  productId: string;
  productName: string;
  batchNumber: string;
  expiryDate: string;
  daysRemaining: number;
  isExpired: boolean;
  equivalentBoxes: number;
  estimatedCostAtRisk: number;
}

export interface LowStockAlertItem {
  productId: string;
  productName: string;
  availableBoxes: number;
  reorderLevelBoxes: number;
  suggestedOrderBoxes: number;
}

export interface DailyOwnerSummary {
  // Question 1: كم بعت اليوم؟
  todaySalesTotal: number;
  todayInvoicesCount: number;
  todayPaymentBreakdown: {
    CASH: number;
    INSTAPAY: number;
    WALLET: number;
    CARD: number;
  };
  // Question 2: كم ربحت فعلاً؟
  todayCogsTotal: number;
  todayNetProfit: number;
  todayProfitMarginPct: number;
  // Question 3: ماذا أوشك على النفاد أو الانتهاء؟
  lowStockItems: LowStockAlertItem[];
  expiringSoonBatches: ExpiryAlertItem[]; // <= 90 days
  expiredBatches: ExpiryAlertItem[];
  // Question 4: كم عليّ للموردين؟ وكم قيمة المخزن؟
  totalSupplierPayables: number;
  totalInventoryCostValue: number;
  totalInventoryRetailValue: number;
}

export function computeDailyOwnerSummary(params: {
  products: Product[];
  batches: Batch[];
  sales: SaleInvoice[];
  suppliers: Supplier[];
  referenceDateIso?: string;
  nearExpiryThresholdDays?: number;
}): DailyOwnerSummary {
  const todayStr = (params.referenceDateIso ?? new Date().toISOString()).slice(0, 10);
  const nearDays = params.nearExpiryThresholdDays ?? 90;

  const productMap = new Map(params.products.map((p) => [p.id, p]));
  const batchesByProduct = new Map<string, Batch[]>();
  for (const b of params.batches) {
    const list = batchesByProduct.get(b.productId) ?? [];
    list.push(b);
    batchesByProduct.set(b.productId, list);
  }

  let todaySalesTotal = 0;
  let todayCogsTotal = 0;
  let todayNetProfit = 0;
  let todayInvoicesCount = 0;
  const todayPaymentBreakdown = { CASH: 0, INSTAPAY: 0, WALLET: 0, CARD: 0 };

  for (const sale of params.sales) {
    if (sale.status === 'VOIDED') continue;
    if (sale.createdAt.slice(0, 10) !== todayStr) continue;

    if (sale.status === 'COMPLETED') {
      todayInvoicesCount += 1;
      todaySalesTotal += sale.totalAmount;
      todayCogsTotal += sale.totalCogs;
      todayNetProfit += sale.netProfit;
      for (const p of sale.payments) {
        todayPaymentBreakdown[p.method] = roundMoney(
          (todayPaymentBreakdown[p.method] ?? 0) + p.amount
        );
      }
    } else if (sale.status === 'RETURNED') {
      // Returned invoices recorded today reduce net sales if parent was earlier, or if recorded as negative return invoice
      if (sale.parentSaleId) {
        todaySalesTotal += sale.totalAmount; // negative on return entry
        todayCogsTotal += sale.totalCogs;
        todayNetProfit += sale.netProfit;
        for (const p of sale.payments) {
          todayPaymentBreakdown[p.method] = roundMoney(
            (todayPaymentBreakdown[p.method] ?? 0) + p.amount
          );
        }
      }
    }
  }

  todaySalesTotal = roundMoney(todaySalesTotal);
  todayCogsTotal = roundMoney(todayCogsTotal);
  todayNetProfit = roundMoney(todayNetProfit);
  const todayProfitMarginPct =
    todaySalesTotal > 0 ? roundMoney((todayNetProfit / todaySalesTotal) * 100) : 0;

  const lowStockItems: LowStockAlertItem[] = [];
  const expiringSoonBatches: ExpiryAlertItem[] = [];
  const expiredBatches: ExpiryAlertItem[] = [];
  let totalInventoryCostValue = 0;
  let totalInventoryRetailValue = 0;

  for (const product of params.products) {
    const pBatches = batchesByProduct.get(product.id) ?? [];
    const inspection = inspectProductBatches(pBatches, todayStr);
    const availableBoxes = baseUnitsToEquivalentBoxes(product, inspection.totalSellableBaseUnits);

    if (availableBoxes <= product.reorderLevelBoxes) {
      lowStockItems.push({
        productId: product.id,
        productName: product.name,
        availableBoxes,
        reorderLevelBoxes: product.reorderLevelBoxes,
        suggestedOrderBoxes: Math.max(2, product.reorderLevelBoxes * 2 - Math.ceil(availableBoxes)),
      });
    }

    const basePerBox = getBaseUnitsPerBox(product);
    for (const b of pBatches) {
      if (b.quantityBaseUnits <= 0) continue;
      const eqBoxes = baseUnitsToEquivalentBoxes(product, b.quantityBaseUnits);
      const costVal = roundMoney((b.netCostPerBox * b.quantityBaseUnits) / basePerBox);
      const retailVal = roundMoney((b.salePricePerBox * b.quantityBaseUnits) / basePerBox);

      const days = daysUntilExpiry(b.expiryDate, todayStr);
      if (days < 0) {
        expiredBatches.push({
          batchId: b.id,
          productId: product.id,
          productName: product.name,
          batchNumber: b.batchNumber,
          expiryDate: b.expiryDate,
          daysRemaining: days,
          isExpired: true,
          equivalentBoxes: eqBoxes,
          estimatedCostAtRisk: costVal,
        });
      } else {
        totalInventoryCostValue += costVal;
        totalInventoryRetailValue += retailVal;
        if (days <= nearDays) {
          expiringSoonBatches.push({
            batchId: b.id,
            productId: product.id,
            productName: product.name,
            batchNumber: b.batchNumber,
            expiryDate: b.expiryDate,
            daysRemaining: days,
            isExpired: false,
            equivalentBoxes: eqBoxes,
            estimatedCostAtRisk: costVal,
          });
        }
      }
    }
  }

  lowStockItems.sort((a, b) => a.availableBoxes - b.availableBoxes);
  expiringSoonBatches.sort((a, b) => a.daysRemaining - b.daysRemaining);
  expiredBatches.sort((a, b) => a.daysRemaining - b.daysRemaining);

  const totalSupplierPayables = roundMoney(
    params.suppliers.reduce((sum, s) => sum + Math.max(0, s.balanceDue), 0)
  );

  // Also include orphan batches if any product was missing
  void productMap;

  return {
    todaySalesTotal,
    todayInvoicesCount,
    todayPaymentBreakdown,
    todayCogsTotal,
    todayNetProfit,
    todayProfitMarginPct,
    lowStockItems,
    expiringSoonBatches,
    expiredBatches,
    totalSupplierPayables,
    totalInventoryCostValue: roundMoney(totalInventoryCostValue),
    totalInventoryRetailValue: roundMoney(totalInventoryRetailValue),
  };
}
