import type { Batch, Product, SaleBatchAllocation, UnitType } from '../entities/types.js';
import { getBaseUnitsPerBox, roundMoney, toBaseUnits } from '../value-objects/UnitConversion.js';

export interface BatchInspection {
  sellableBatches: Batch[];     // Sorted strictly by FEFO (earliest expiryDate first)
  expiredBatches: Batch[];      // Blocked automatically from POS sales!
  totalSellableBaseUnits: number;
  totalExpiredBaseUnits: number;
  distinctSalePrices: number[]; // Detects "أزمة التسعيرتين" when length > 1
  hasMultiplePrices: boolean;
  primaryFefoBatch: Batch | null;
}

export interface FefoAllocationResult {
  allocations: SaleBatchAllocation[];
  effectiveUnitPrice: number;
  effectiveUnitNetCost: number;
  totalLinePrice: number;
  totalLineCogs: number;
  deductedBaseUnits: number;
}

export function isBatchExpired(expiryDateIso: string, referenceDateIso?: string): boolean {
  const today = (referenceDateIso ?? new Date().toISOString()).slice(0, 10);
  const exp = expiryDateIso.slice(0, 10);
  return exp < today;
}

export function daysUntilExpiry(expiryDateIso: string, referenceDateIso?: string): number {
  const todayStr = (referenceDateIso ?? new Date().toISOString()).slice(0, 10);
  const todayMs = new Date(`${todayStr}T00:00:00Z`).getTime();
  const expMs = new Date(`${expiryDateIso.slice(0, 10)}T00:00:00Z`).getTime();
  return Math.ceil((expMs - todayMs) / (1000 * 60 * 60 * 24));
}

/**
 * Inspects a product's batches, separating expired batches (strictly blocked on POS)
 * from sellable batches ordered by FEFO (First Expired, First Out), and detecting multi-price shelves.
 */
export function inspectProductBatches(
  batches: Batch[],
  referenceDateIso?: string
): BatchInspection {
  const nonEmpty = batches.filter((b) => b.quantityBaseUnits > 0);
  const expiredBatches: Batch[] = [];
  const sellableBatches: Batch[] = [];

  for (const batch of nonEmpty) {
    if (isBatchExpired(batch.expiryDate, referenceDateIso)) {
      expiredBatches.push(batch);
    } else {
      sellableBatches.push(batch);
    }
  }

  // Sort sellable batches by earliest expiry date first (FEFO), tie-breaking by creation time
  sellableBatches.sort((a, b) => {
    const cmp = a.expiryDate.localeCompare(b.expiryDate);
    if (cmp !== 0) return cmp;
    return a.createdAt.localeCompare(b.createdAt);
  });

  const totalSellableBaseUnits = sellableBatches.reduce((sum, b) => sum + b.quantityBaseUnits, 0);
  const totalExpiredBaseUnits = expiredBatches.reduce((sum, b) => sum + b.quantityBaseUnits, 0);

  const distinctSalePrices = Array.from(
    new Set(sellableBatches.map((b) => roundMoney(b.salePricePerBox)))
  ).sort((a, b) => a - b);

  return {
    sellableBatches,
    expiredBatches,
    totalSellableBaseUnits,
    totalExpiredBaseUnits,
    distinctSalePrices,
    hasMultiplePrices: distinctSalePrices.length > 1,
    primaryFefoBatch: sellableBatches[0] ?? null,
  };
}

/**
 * Allocates requested quantity across non-expired batches using FEFO (First Expired, First Out).
 * Optionally prioritizes a specific batch first if the pharmacist tapped a specific price/batch on the shelf.
 * Throws descriptive Arabic domain errors if expired or insufficient stock.
 */
export function allocateFefoForSale(params: {
  product: Product;
  batches: Batch[];
  unitType: UnitType;
  unitQuantity: number;
  preferredBatchId?: string;
  referenceDateIso?: string;
}): FefoAllocationResult {
  const { product, batches, unitType, unitQuantity, preferredBatchId, referenceDateIso } = params;

  if (unitQuantity <= 0) {
    throw new Error(`الكمية المطلوبة للصنف "${product.name}" يجب أن تكون أكبر من صفر.`);
  }

  const requiredBaseUnits = toBaseUnits(product, unitType, unitQuantity);
  const inspection = inspectProductBatches(batches, referenceDateIso);

  if (inspection.totalSellableBaseUnits === 0 && inspection.totalExpiredBaseUnits > 0) {
    throw new Error(
      `لا يمكن بيع "${product.name}": الكمية المتوفرة منتهية الصلاحية وتم حظر بيعها تلقائياً!`
    );
  }

  if (inspection.totalSellableBaseUnits < requiredBaseUnits) {
    throw new Error(
      `الرصيد الصالح للبيع من "${product.name}" غير كافٍ للكمية المطلوبة.`
    );
  }

  // Order candidate batches: if pharmacist explicitly selected a non-expired batch (e.g. التسعيرتين), take from it first, then FEFO
  let orderedBatches = [...inspection.sellableBatches];
  if (preferredBatchId) {
    const preferred = orderedBatches.find((b) => b.id === preferredBatchId);
    if (!preferred) {
      const maybeExpired = inspection.expiredBatches.find((b) => b.id === preferredBatchId);
      if (maybeExpired) {
        throw new Error(`التشغيلة المختارة (${maybeExpired.batchNumber}) منتهية الصلاحية وممنوع بيعها.`);
      }
    } else {
      orderedBatches = [preferred, ...orderedBatches.filter((b) => b.id !== preferredBatchId)];
    }
  }

  const basePerBox = getBaseUnitsPerBox(product);
  const allocations: SaleBatchAllocation[] = [];
  let remaining = requiredBaseUnits;
  let totalLinePrice = 0;
  let totalLineCogs = 0;

  for (const batch of orderedBatches) {
    if (remaining <= 0) break;
    const take = Math.min(batch.quantityBaseUnits, remaining);
    if (take <= 0) continue;

    allocations.push({
      batchId: batch.id,
      batchNumber: batch.batchNumber,
      expiryDate: batch.expiryDate,
      deductedBaseUnits: take,
      salePricePerBox: batch.salePricePerBox,
      netCostPerBox: batch.netCostPerBox,
    });

    totalLinePrice += (batch.salePricePerBox * take) / basePerBox;
    totalLineCogs += (batch.netCostPerBox * take) / basePerBox;
    remaining -= take;
  }

  totalLinePrice = roundMoney(totalLinePrice);
  totalLineCogs = roundMoney(totalLineCogs);

  return {
    allocations,
    effectiveUnitPrice: roundMoney(totalLinePrice / unitQuantity),
    effectiveUnitNetCost: roundMoney(totalLineCogs / unitQuantity),
    totalLinePrice,
    totalLineCogs,
    deductedBaseUnits: requiredBaseUnits,
  };
}
