import { describe, expect, it } from 'vitest';
import {
  allocateFefoForSale,
  calculatePurchaseLineCost,
  computeDailyOwnerSummary,
  computeNextSaleReceiptSeq,
  deduplicateChronologicalSaleReceipts,
  formatStockArabic,
  getBaseUnitsPerBox,
  getUnitPriceFromBoxPrice,
  inspectProductBatches,
  parseSaleReceiptSeq,
  toBaseUnits,
  buildDemoPharmacyDataset,
  type Batch,
  type Product,
  type SaleInvoice,
} from '../index.js';

describe('Pharmacy Pure Domain Core', () => {
  const concor3Strips: Product = {
    id: 'prod-concor',
    pharmacyId: 'ph-1',
    name: 'كونكور 5 مجم',
    activeIngredient: 'Bisoprolol 5mg',
    manufacturer: 'Merck',
    category: 'ضغط وقلب',
    barcode: '6223001450228',
    stripsPerBox: 3,
    piecesPerStrip: 10,
    allowStripSale: true,
    allowPieceSale: false,
    defaultBoxSalePrice: 81,
    reorderLevelBoxes: 3,
    updatedAt: '2026-12-13T00:00:00Z',
  };

  it('handles 3-strip box fractioning (1/3 box) with zero floating-point error', () => {
    expect(getBaseUnitsPerBox(concor3Strips)).toBe(30);
    const initialStock = toBaseUnits(concor3Strips, 'BOX', 2); // 60 base units
    const soldOneStrip = toBaseUnits(concor3Strips, 'STRIP', 1); // 10 base units
    const afterOneStrip = initialStock - soldOneStrip; // 50 base units = 1 box and 2 strips
    expect(afterOneStrip).toBe(50);
    expect(formatStockArabic(concor3Strips, afterOneStrip)).toBe('علبة و شريطان');

    // Selling 2 more strips leaves exact 1 box (30 base units), zero drift!
    const afterThreeStrips = afterOneStrip - toBaseUnits(concor3Strips, 'STRIP', 2);
    expect(afterThreeStrips).toBe(30);
    expect(formatStockArabic(concor3Strips, afterThreeStrips)).toBe('علبة');
    expect(getUnitPriceFromBoxPrice(concor3Strips, 81, 'STRIP')).toBe(27);
  });

  it('enforces FEFO ordering, blocks expired batches, and detects multi-price shelves', () => {
    const batches: Batch[] = [
      {
        id: 'b-expired',
        pharmacyId: 'ph-1',
        productId: concor3Strips.id,
        batchNumber: 'EXP-01',
        expiryDate: '2026-10-01',
        quantityBaseUnits: 60,
        purchasePricePerBox: 50,
        netCostPerBox: 50,
        salePricePerBox: 66,
        createdAt: '2026-01-01T00:00:00Z',
        updatedAt: '2026-01-01T00:00:00Z',
      },
      {
        id: 'b-later',
        pharmacyId: 'ph-1',
        productId: concor3Strips.id,
        batchNumber: 'NEW-03',
        expiryDate: '2028-03-01',
        quantityBaseUnits: 60,
        purchasePricePerBox: 66,
        netCostPerBox: 60,
        salePricePerBox: 90,
        createdAt: '2026-06-01T00:00:00Z',
        updatedAt: '2026-06-01T00:00:00Z',
      },
      {
        id: 'b-sooner',
        pharmacyId: 'ph-1',
        productId: concor3Strips.id,
        batchNumber: 'OLD-02',
        expiryDate: '2027-04-01',
        quantityBaseUnits: 20, // 2 strips left at old price 81 EGP
        purchasePricePerBox: 60,
        netCostPerBox: 54,
        salePricePerBox: 81,
        createdAt: '2026-03-01T00:00:00Z',
        updatedAt: '2026-03-01T00:00:00Z',
      },
    ];

    const inspection = inspectProductBatches(batches, '2026-12-13');
    expect(inspection.expiredBatches).toHaveLength(1);
    expect(inspection.sellableBatches.map((b) => b.id)).toEqual(['b-sooner', 'b-later']);
    expect(inspection.hasMultiplePrices).toBe(true);
    expect(inspection.distinctSalePrices).toEqual([81, 90]);

    // Selling 1 box (3 strips = 30 base units) must consume 20 units from b-sooner (FEFO) + 10 units from b-later!
    const alloc = allocateFefoForSale({
      product: concor3Strips,
      batches,
      unitType: 'BOX',
      unitQuantity: 1,
      referenceDateIso: '2026-12-13',
    });
    expect(alloc.allocations).toHaveLength(2);
    expect(alloc.allocations[0]).toMatchObject({ batchId: 'b-sooner', deductedBaseUnits: 20 });
    expect(alloc.allocations[1]).toMatchObject({ batchId: 'b-later', deductedBaseUnits: 10 });
    // Price: (2/3 * 81 = 54) + (1/3 * 90 = 30) = 84 EGP
    expect(alloc.totalLinePrice).toBe(84);
    // COGS: (2/3 * 54 = 36) + (1/3 * 60 = 20) = 56 EGP
    expect(alloc.totalLineCogs).toBe(56);
  });

  it('calculates true net unit cost after pharmacist discount, extra discount, and bonus boxes', () => {
    // Public price 100 EGP, 20% pharmacist discount -> 80 EGP/box. Buy 10 boxes + 2 free bonus boxes = 800 EGP / 12 boxes = 66.67 EGP true cost!
    const calc = calculatePurchaseLineCost({
      receivedBoxes: 10,
      bonusBoxes: 2,
      publicPricePerBox: 100,
      pharmacistDiscountPct: 20,
      extraDiscountPct: 0,
    });
    expect(calc.unitInvoiceCost).toBe(80);
    expect(calc.lineTotalCost).toBe(800);
    expect(calc.totalBoxesEnteredStock).toBe(12);
    expect(calc.netCostPerBox).toBe(66.67);
    expect(calc.expectedProfitPerBox).toBe(33.33);
  });

  it('builds consistent Demo Pharmacy dataset answering the 4 daily questions', () => {
    const refDate = new Date('2026-12-13T09:00:00Z');
    const demo = buildDemoPharmacyDataset('demo-test', refDate);
    const summary = computeDailyOwnerSummary({
      products: demo.products,
      batches: demo.batches,
      sales: demo.sales,
      suppliers: demo.suppliers,
      referenceDateIso: '2026-12-13',
    });
    expect(summary.todayInvoicesCount).toBe(2);
    expect(summary.todaySalesTotal).toBe(302);
    expect(summary.todayNetProfit).toBe(79.86);
    expect(summary.expiredBatches.length).toBeGreaterThanOrEqual(1);
    expect(summary.expiringSoonBatches.length).toBeGreaterThanOrEqual(1);
    expect(summary.lowStockItems.length).toBeGreaterThanOrEqual(2);
  });

  it('parses, computes next, and deduplicates pharmacy sale receipt numbers chronologically', () => {
    expect(parseSaleReceiptSeq('S-1001')).toBe(1001);
    expect(parseSaleReceiptSeq(' s-42 ')).toBe(42);
    expect(parseSaleReceiptSeq('CUSTOM-1')).toBeNull();
    expect(parseSaleReceiptSeq('')).toBeNull();

    expect(computeNextSaleReceiptSeq([])).toBe(1001);
    expect(computeNextSaleReceiptSeq([{ receiptNumber: 'S-1001' }, { receiptNumber: 'S-1002' }])).toBe(1003);
    // Staff device with 0 visible sales still honors server-supplied minNextSeq
    expect(computeNextSaleReceiptSeq([], 1002)).toBe(1002);

    const demo = buildDemoPharmacyDataset('ph-seq-test', new Date('2026-12-20T12:00:00Z'));
    const ownerSale: SaleInvoice = {
      ...demo.sales[0],
      id: 'sale-owner-first',
      receiptNumber: 'S-1001',
      totalAmount: 62,
      createdAt: '2026-12-20T12:04:38.521Z',
    };
    const staffSale: SaleInvoice = {
      ...demo.sales[1],
      id: 'sale-staff-second',
      receiptNumber: 'S-1001',
      totalAmount: 124,
      createdAt: '2026-12-20T12:13:44.703Z',
    };

    const firstRun = deduplicateChronologicalSaleReceipts([staffSale, ownerSale], 1001);
    expect(firstRun.sales.find((s) => s.id === 'sale-owner-first')?.receiptNumber).toBe('S-1001');
    expect(firstRun.sales.find((s) => s.id === 'sale-staff-second')?.receiptNumber).toBe('S-1002');
    expect(firstRun.reassigned).toEqual({ 'sale-staff-second': 'S-1002' });
    expect(firstRun.nextSaleSeq).toBe(1003);

    // Idempotent second run changes nothing
    const secondRun = deduplicateChronologicalSaleReceipts(firstRun.sales, firstRun.nextSaleSeq);
    expect(Object.keys(secondRun.reassigned)).toHaveLength(0);
    expect(secondRun.nextSaleSeq).toBe(1003);
  });
});
