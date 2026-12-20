import type { Batch, Product, PurchaseInvoice, Supplier } from '../entities/types.js';
import { getBaseUnitsPerBox, roundMoney } from '../value-objects/UnitConversion.js';

export interface SupplierPerformanceRow {
  supplierId: string;
  supplierName: string;
  balanceDue: number;
  invoicesCount: number;
  standaloneBatchesCount: number;
  totalNetSpend: number;
  spendSharePct: number;
  totalBoxesSupplied: number;
  totalBonusBoxes: number;
  distinctProductsCount: number;
  totalRetailValueSupplied: number;
  estimatedGrossProfit: number;
  weightedEffectiveSavingsPct: number;
  cheapestProductWinsCount: number;
  lastSupplyAt: string | null;
}

export interface ProductSupplierOffer {
  supplierId: string;
  supplierName: string;
  productId: string;
  productName: string;
  bestNetCostPerBox: number;
  latestNetCostPerBox: number;
  latestPublicPricePerBox: number;
  profitPerBox: number;
  effectiveMarginPct: number;
  lastPharmacistDiscountPct: number | null;
  totalBoxesSupplied: number;
  totalBonusBoxes: number;
  lastSuppliedAt: string;
  lastInvoiceNumber: string | null;
  isCheapestForProduct: boolean;
}

export interface ProductSupplierComparison {
  productId: string;
  productName: string;
  offers: ProductSupplierOffer[];
  cheapestOffer: ProductSupplierOffer | null;
  highestCostOffer: ProductSupplierOffer | null;
  maxSavingsPerBox: number;
}

export interface SupplierIntelligenceReport {
  suppliers: SupplierPerformanceRow[];
  grandTotalNetSpend: number;
  grandTotalBonusBoxes: number;
  grandEstimatedGrossProfit: number;
  topSupplierByVolume: SupplierPerformanceRow | null;
  cheapestSupplier: SupplierPerformanceRow | null;
  topBonusSupplier: SupplierPerformanceRow | null;
  topProfitSupplier: SupplierPerformanceRow | null;
  productComparisons: Record<string, ProductSupplierComparison>;
}

interface MutableSupplierAcc {
  supplierId: string;
  supplierName: string;
  balanceDue: number;
  invoicesCount: number;
  standaloneBatchesCount: number;
  totalNetSpend: number;
  totalBoxesSupplied: number;
  totalBonusBoxes: number;
  productIds: Set<string>;
  totalRetailValueSupplied: number;
  cheapestProductWinsCount: number;
  lastSupplyAt: string | null;
}

interface MutableOfferAcc {
  supplierId: string;
  supplierName: string;
  productId: string;
  productName: string;
  bestNetCostPerBox: number;
  latestNetCostPerBox: number;
  latestPublicPricePerBox: number;
  lastPharmacistDiscountPct: number | null;
  totalBoxesSupplied: number;
  totalBonusBoxes: number;
  lastSuppliedAt: string;
  lastInvoiceNumber: string | null;
}

function maxIso(current: string | null, candidate: string | null | undefined): string | null {
  if (!candidate) return current;
  if (!current) return candidate;
  return candidate > current ? candidate : current;
}

/**
 * Pure domain analytics engine answering:
 * - Who is the top supplier by purchase volume (spend & share %)?
 * - Who is the cheapest / most cost-effective supplier (weighted effective savings % off public price including free bonus boxes)?
 * - Who gives the most free bonus boxes & gross profit?
 * - For any specific medicine, which supplier gave the lowest net cost per box and how much profit per box it yielded?
 *
 * Guarantees zero double-counting between PurchaseInvoices and their generated Batches,
 * while still attributing standalone quick-added batches tagged with `supplierId`.
 */
export function computeSupplierIntelligenceReport(params: {
  suppliers: Supplier[];
  products: Product[];
  batches: Batch[];
  purchases: PurchaseInvoice[];
}): SupplierIntelligenceReport {
  const productMap = new Map(params.products.map((p) => [p.id, p]));
  const supplierAccMap = new Map<string, MutableSupplierAcc>();
  const offerAccMap = new Map<string, MutableOfferAcc>();
  const countedBatchIds = new Set<string>();

  const ensureSupplierAcc = (supplierId: string, fallbackName: string): MutableSupplierAcc => {
    const existing = supplierAccMap.get(supplierId);
    if (existing) return existing;
    const acc: MutableSupplierAcc = {
      supplierId,
      supplierName: fallbackName || supplierId,
      balanceDue: 0,
      invoicesCount: 0,
      standaloneBatchesCount: 0,
      totalNetSpend: 0,
      totalBoxesSupplied: 0,
      totalBonusBoxes: 0,
      productIds: new Set<string>(),
      totalRetailValueSupplied: 0,
      cheapestProductWinsCount: 0,
      lastSupplyAt: null,
    };
    supplierAccMap.set(supplierId, acc);
    return acc;
  };

  // Seed all current pharmacy suppliers first so balanceDue and 0-activity suppliers remain present
  for (const s of params.suppliers) {
    const acc = ensureSupplierAcc(s.id, s.name);
    acc.supplierName = s.name;
    acc.balanceDue = roundMoney(Math.max(0, s.balanceDue || 0));
  }

  // Sort purchases chronologically (oldest -> newest) so `latest*` offer fields reflect the newest invoice
  const sortedPurchases = [...params.purchases].sort((a, b) =>
    (a.createdAt || '').localeCompare(b.createdAt || '')
  );

  for (const pur of sortedPurchases) {
    if (!pur.supplierId) continue;
    const supAcc = ensureSupplierAcc(pur.supplierId, pur.supplierName);
    const isReturn = Boolean(pur.isReturn) || pur.status === 'RETURNED';

    if (!isReturn) {
      supAcc.invoicesCount += 1;
      supAcc.lastSupplyAt = maxIso(supAcc.lastSupplyAt, pur.createdAt);
    }

    for (const item of pur.items ?? []) {
      const received = Math.max(0, Number(item.receivedBoxes) || 0);
      const bonus = Math.max(0, Number(item.bonusBoxes) || 0);
      const totalBoxes = received + bonus;
      const publicPrice = Math.max(0, Number(item.publicPricePerBox) || 0);
      const lineSpend = Math.max(0, Number(item.lineTotalCost) || 0);
      const lineRetail = totalBoxes * publicPrice;
      const netCost = Math.max(0, Number(item.netCostPerBox) || 0);

      if (isReturn) {
        supAcc.totalNetSpend -= lineSpend;
        supAcc.totalBoxesSupplied -= totalBoxes;
        supAcc.totalBonusBoxes -= bonus;
        supAcc.totalRetailValueSupplied -= lineRetail;
        continue;
      }

      if (item.batchId) {
        countedBatchIds.add(item.batchId);
      }

      supAcc.totalNetSpend += lineSpend;
      supAcc.totalBoxesSupplied += totalBoxes;
      supAcc.totalBonusBoxes += bonus;
      supAcc.totalRetailValueSupplied += lineRetail;
      if (item.productId) {
        supAcc.productIds.add(item.productId);
      }

      if (item.productId && totalBoxes > 0 && netCost > 0) {
        const offerKey = `${item.productId}::${pur.supplierId}`;
        const existingOffer = offerAccMap.get(offerKey);
        const productName =
          productMap.get(item.productId)?.name || item.productName || item.productId;

        if (!existingOffer) {
          offerAccMap.set(offerKey, {
            supplierId: pur.supplierId,
            supplierName: supAcc.supplierName,
            productId: item.productId,
            productName,
            bestNetCostPerBox: netCost,
            latestNetCostPerBox: netCost,
            latestPublicPricePerBox: publicPrice,
            lastPharmacistDiscountPct:
              typeof item.pharmacistDiscountPct === 'number'
                ? item.pharmacistDiscountPct
                : null,
            totalBoxesSupplied: totalBoxes,
            totalBonusBoxes: bonus,
            lastSuppliedAt: pur.createdAt,
            lastInvoiceNumber: pur.invoiceNumber || null,
          });
        } else {
          existingOffer.supplierName = supAcc.supplierName;
          existingOffer.productName = productName;
          existingOffer.bestNetCostPerBox = Math.min(existingOffer.bestNetCostPerBox, netCost);
          existingOffer.totalBoxesSupplied += totalBoxes;
          existingOffer.totalBonusBoxes += bonus;
          if (!existingOffer.lastSuppliedAt || pur.createdAt >= existingOffer.lastSuppliedAt) {
            existingOffer.latestNetCostPerBox = netCost;
            existingOffer.latestPublicPricePerBox = publicPrice;
            existingOffer.lastPharmacistDiscountPct =
              typeof item.pharmacistDiscountPct === 'number'
                ? item.pharmacistDiscountPct
                : existingOffer.lastPharmacistDiscountPct;
            existingOffer.lastSuppliedAt = pur.createdAt;
            existingOffer.lastInvoiceNumber = pur.invoiceNumber || null;
          }
        }
      }
    }
  }

  // Include standalone batches tagged with supplierId that were NOT created by a counted PurchaseInvoice
  const standaloneBatches = [...params.batches]
    .filter(
      (b) =>
        Boolean(b.supplierId) &&
        !b.purchaseInvoiceId &&
        !countedBatchIds.has(b.id) &&
        b.quantityBaseUnits > 0
    )
    .sort((a, b) => (a.updatedAt || a.createdAt || '').localeCompare(b.updatedAt || b.createdAt || ''));

  for (const b of standaloneBatches) {
    const supplierId = b.supplierId!;
    const supAcc = ensureSupplierAcc(supplierId, supplierId);
    const product = productMap.get(b.productId);
    const basePerBox = product ? Math.max(1, getBaseUnitsPerBox(product)) : 1;
    const eqBoxes = b.quantityBaseUnits / basePerBox;
    const netCost = Math.max(0, Number(b.netCostPerBox) || 0);
    const salePrice = Math.max(0, Number(b.salePricePerBox) || product?.defaultBoxSalePrice || 0);
    const lineSpend = roundMoney(eqBoxes * netCost);
    const lineRetail = roundMoney(eqBoxes * salePrice);
    const ts = b.updatedAt || b.createdAt || '';

    supAcc.standaloneBatchesCount += 1;
    supAcc.totalNetSpend += lineSpend;
    supAcc.totalBoxesSupplied += eqBoxes;
    supAcc.totalRetailValueSupplied += lineRetail;
    supAcc.lastSupplyAt = maxIso(supAcc.lastSupplyAt, ts);
    if (b.productId) {
      supAcc.productIds.add(b.productId);
    }

    if (b.productId && eqBoxes > 0 && netCost > 0) {
      const offerKey = `${b.productId}::${supplierId}`;
      const existingOffer = offerAccMap.get(offerKey);
      const productName = product?.name || b.productId;

      if (!existingOffer) {
        offerAccMap.set(offerKey, {
          supplierId,
          supplierName: supAcc.supplierName,
          productId: b.productId,
          productName,
          bestNetCostPerBox: netCost,
          latestNetCostPerBox: netCost,
          latestPublicPricePerBox: salePrice,
          lastPharmacistDiscountPct: null,
          totalBoxesSupplied: eqBoxes,
          totalBonusBoxes: 0,
          lastSuppliedAt: ts,
          lastInvoiceNumber: null,
        });
      } else {
        existingOffer.bestNetCostPerBox = Math.min(existingOffer.bestNetCostPerBox, netCost);
        existingOffer.totalBoxesSupplied += eqBoxes;
        if (!existingOffer.lastSuppliedAt || ts >= existingOffer.lastSuppliedAt) {
          existingOffer.latestNetCostPerBox = netCost;
          existingOffer.latestPublicPricePerBox = salePrice;
          existingOffer.lastSuppliedAt = ts;
        }
      }
    }
  }

  // Group offers per product to compute head-to-head cheapest supplier & savings per box
  const offersByProduct = new Map<string, MutableOfferAcc[]>();
  for (const offer of offerAccMap.values()) {
    const list = offersByProduct.get(offer.productId) ?? [];
    list.push(offer);
    offersByProduct.set(offer.productId, list);
  }

  const productComparisons: Record<string, ProductSupplierComparison> = {};
  for (const [productId, rawOffers] of offersByProduct.entries()) {
    const sorted = [...rawOffers].sort((a, b) => {
      if (Math.abs(a.bestNetCostPerBox - b.bestNetCostPerBox) >= 0.01) {
        return a.bestNetCostPerBox - b.bestNetCostPerBox;
      }
      return a.latestNetCostPerBox - b.latestNetCostPerBox;
    });

    const minBestCost = sorted[0]?.bestNetCostPerBox ?? 0;
    const maxBestCost = sorted[sorted.length - 1]?.bestNetCostPerBox ?? minBestCost;

    const offers: ProductSupplierOffer[] = sorted.map((o) => {
      const profitPerBox = roundMoney(Math.max(0, o.latestPublicPricePerBox - o.latestNetCostPerBox));
      const effectiveMarginPct =
        o.latestPublicPricePerBox > 0
          ? roundMoney((profitPerBox / o.latestPublicPricePerBox) * 100)
          : 0;
      const isCheapestForProduct = Math.abs(o.bestNetCostPerBox - minBestCost) < 0.01;
      return {
        supplierId: o.supplierId,
        supplierName: o.supplierName,
        productId: o.productId,
        productName: o.productName,
        bestNetCostPerBox: roundMoney(o.bestNetCostPerBox),
        latestNetCostPerBox: roundMoney(o.latestNetCostPerBox),
        latestPublicPricePerBox: roundMoney(o.latestPublicPricePerBox),
        profitPerBox,
        effectiveMarginPct,
        lastPharmacistDiscountPct: o.lastPharmacistDiscountPct,
        totalBoxesSupplied: roundMoney(o.totalBoxesSupplied),
        totalBonusBoxes: roundMoney(o.totalBonusBoxes),
        lastSuppliedAt: o.lastSuppliedAt,
        lastInvoiceNumber: o.lastInvoiceNumber,
        isCheapestForProduct,
      };
    });

    // Only award a head-to-head "cheapest win" when at least 2 suppliers offered the same medicine
    if (offers.length >= 2) {
      for (const o of offers) {
        if (o.isCheapestForProduct) {
          const acc = supplierAccMap.get(o.supplierId);
          if (acc) acc.cheapestProductWinsCount += 1;
        }
      }
    }

    const productName = productMap.get(productId)?.name || sorted[0]?.productName || productId;
    productComparisons[productId] = {
      productId,
      productName,
      offers,
      cheapestOffer: offers[0] ?? null,
      highestCostOffer: offers[offers.length - 1] ?? null,
      maxSavingsPerBox: offers.length >= 2 ? roundMoney(Math.max(0, maxBestCost - minBestCost)) : 0,
    };
  }

  // Finalize clamped supplier rows
  const clampedRows = Array.from(supplierAccMap.values()).map((acc) => {
    const totalNetSpend = roundMoney(Math.max(0, acc.totalNetSpend));
    const totalBoxesSupplied = roundMoney(Math.max(0, acc.totalBoxesSupplied));
    const totalBonusBoxes = roundMoney(Math.max(0, acc.totalBonusBoxes));
    const totalRetailValueSupplied = roundMoney(Math.max(0, acc.totalRetailValueSupplied));
    const estimatedGrossProfit = roundMoney(Math.max(0, totalRetailValueSupplied - totalNetSpend));
    const weightedEffectiveSavingsPct =
      totalRetailValueSupplied > 0
        ? roundMoney(((totalRetailValueSupplied - totalNetSpend) / totalRetailValueSupplied) * 100)
        : 0;

    return {
      supplierId: acc.supplierId,
      supplierName: acc.supplierName,
      balanceDue: acc.balanceDue,
      invoicesCount: acc.invoicesCount,
      standaloneBatchesCount: acc.standaloneBatchesCount,
      totalNetSpend,
      spendSharePct: 0,
      totalBoxesSupplied,
      totalBonusBoxes,
      distinctProductsCount: acc.productIds.size,
      totalRetailValueSupplied,
      estimatedGrossProfit,
      weightedEffectiveSavingsPct,
      cheapestProductWinsCount: acc.cheapestProductWinsCount,
      lastSupplyAt: acc.lastSupplyAt,
    } satisfies SupplierPerformanceRow;
  });

  const grandTotalNetSpend = roundMoney(clampedRows.reduce((s, r) => s + r.totalNetSpend, 0));
  const grandTotalBonusBoxes = roundMoney(clampedRows.reduce((s, r) => s + r.totalBonusBoxes, 0));
  const grandEstimatedGrossProfit = roundMoney(
    clampedRows.reduce((s, r) => s + r.estimatedGrossProfit, 0)
  );

  for (const r of clampedRows) {
    r.spendSharePct =
      grandTotalNetSpend > 0 ? roundMoney((r.totalNetSpend / grandTotalNetSpend) * 100) : 0;
  }

  clampedRows.sort((a, b) => {
    if (b.totalNetSpend !== a.totalNetSpend) return b.totalNetSpend - a.totalNetSpend;
    if (b.balanceDue !== a.balanceDue) return b.balanceDue - a.balanceDue;
    return a.supplierName.localeCompare(b.supplierName);
  });

  const topSupplierByVolume =
    [...clampedRows]
      .filter((r) => r.totalNetSpend > 0)
      .sort((a, b) =>
        b.totalNetSpend !== a.totalNetSpend
          ? b.totalNetSpend - a.totalNetSpend
          : b.totalBoxesSupplied - a.totalBoxesSupplied
      )[0] ?? null;

  const cheapestSupplier =
    [...clampedRows]
      .filter((r) => r.totalRetailValueSupplied > 0 && r.totalBoxesSupplied > 0)
      .sort((a, b) => {
        if (b.weightedEffectiveSavingsPct !== a.weightedEffectiveSavingsPct) {
          return b.weightedEffectiveSavingsPct - a.weightedEffectiveSavingsPct;
        }
        if (b.cheapestProductWinsCount !== a.cheapestProductWinsCount) {
          return b.cheapestProductWinsCount - a.cheapestProductWinsCount;
        }
        return b.totalNetSpend - a.totalNetSpend;
      })[0] ?? null;

  const topBonusSupplier =
    [...clampedRows]
      .filter((r) => r.totalBonusBoxes > 0)
      .sort((a, b) =>
        b.totalBonusBoxes !== a.totalBonusBoxes
          ? b.totalBonusBoxes - a.totalBonusBoxes
          : b.totalNetSpend - a.totalNetSpend
      )[0] ?? null;

  const topProfitSupplier =
    [...clampedRows]
      .filter((r) => r.estimatedGrossProfit > 0)
      .sort((a, b) =>
        b.estimatedGrossProfit !== a.estimatedGrossProfit
          ? b.estimatedGrossProfit - a.estimatedGrossProfit
          : b.weightedEffectiveSavingsPct - a.weightedEffectiveSavingsPct
      )[0] ?? null;

  return {
    suppliers: clampedRows,
    grandTotalNetSpend,
    grandTotalBonusBoxes,
    grandEstimatedGrossProfit,
    topSupplierByVolume,
    cheapestSupplier,
    topBonusSupplier,
    topProfitSupplier,
    productComparisons,
  };
}
