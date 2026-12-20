import { describe, expect, it } from 'vitest';
import {
  buildDemoPharmacyDataset,
  computeSupplierIntelligenceReport,
  type Batch,
  type Product,
  type PurchaseInvoice,
  type Supplier,
} from '../index.js';

describe('Supplier Analytics & Per-Medicine Price Comparison', () => {
  const suppliers: Supplier[] = [
    {
      id: 'sup-a',
      pharmacyId: 'ph-1',
      name: 'ابن سينا فارما',
      representativeName: 'أ. كريم',
      phone: '01000000001',
      whatsapp: '201000000001',
      paymentTermsDays: 15,
      balanceDue: 1200,
      updatedAt: '2026-12-20T00:00:00Z',
    },
    {
      id: 'sup-b',
      pharmacyId: 'ph-1',
      name: 'المتحدة للصيادلة',
      representativeName: 'أ. مصطفى',
      phone: '01000000002',
      whatsapp: '201000000002',
      paymentTermsDays: 30,
      balanceDue: 500,
      updatedAt: '2026-12-20T00:00:00Z',
    },
    {
      id: 'sup-c',
      pharmacyId: 'ph-1',
      name: 'فارما أوفرسيز',
      representativeName: 'أ. هاني',
      phone: '01000000003',
      whatsapp: '201000000003',
      paymentTermsDays: 7,
      balanceDue: 0,
      updatedAt: '2026-12-20T00:00:00Z',
    },
  ];

  const products: Product[] = [
    {
      id: 'p-panadol',
      pharmacyId: 'ph-1',
      name: 'بنادول إكسترا - Panadol Extra',
      activeIngredient: 'Paracetamol',
      manufacturer: 'GSK',
      category: 'مسكنات',
      barcode: '6221044001125',
      stripsPerBox: 2,
      piecesPerStrip: 12,
      allowStripSale: true,
      allowPieceSale: false,
      defaultBoxSalePrice: 100,
      reorderLevelBoxes: 5,
      updatedAt: '2026-12-20T00:00:00Z',
    },
    {
      id: 'p-syrup',
      pharmacyId: 'ph-1',
      name: 'سيتال شراب - Cetal Syrup',
      activeIngredient: 'Paracetamol',
      manufacturer: 'EIPICO',
      category: 'أطفال',
      barcode: '6221001050189',
      stripsPerBox: 1,
      piecesPerStrip: 1,
      allowStripSale: false,
      allowPieceSale: false,
      defaultBoxSalePrice: 30,
      reorderLevelBoxes: 5,
      updatedAt: '2026-12-20T00:00:00Z',
    },
  ];

  it('ranks cheapest supplier by weighted effective savings % (discount + bonus) rather than raw box cost', () => {
    const purchases: PurchaseInvoice[] = [
      // Supplier A: buys expensive 100 EGP item with 20% discount + 2 bonus on 10 => 800 / 12 = 66.67 net (33.33% effective savings!)
      {
        id: 'pur-a1',
        pharmacyId: 'ph-1',
        invoiceNumber: 'INV-A1',
        supplierId: 'sup-a',
        supplierName: 'ابن سينا فارما',
        status: 'RECEIVED_FULL',
        items: [
          {
            id: 'i-a1',
            productId: 'p-panadol',
            productName: products[0].name,
            batchId: 'b-a1',
            batchNumber: 'A-1',
            expiryDate: '2028-01-01',
            orderedBoxes: 10,
            receivedBoxes: 10,
            bonusBoxes: 2,
            publicPricePerBox: 100,
            pharmacistDiscountPct: 20,
            extraDiscountPct: 0,
            unitInvoiceCost: 80,
            netCostPerBox: 66.67,
            lineTotalCost: 800,
          },
        ],
        subtotalCost: 800,
        paidAmount: 800,
        remainingAmount: 0,
        createdByUserId: 'u1',
        createdByUserName: 'Owner',
        createdAt: '2026-12-10T10:00:00Z',
      },
      // Supplier B: buys cheap 30 EGP syrup with only 15% discount, 0 bonus => raw box cost is lower (25.5 EGP)
      // BUT effective savings is only 15% vs Supplier A's 33.33%!
      {
        id: 'pur-b1',
        pharmacyId: 'ph-1',
        invoiceNumber: 'INV-B1',
        supplierId: 'sup-b',
        supplierName: 'المتحدة للصيادلة',
        status: 'RECEIVED_FULL',
        items: [
          {
            id: 'i-b1',
            productId: 'p-syrup',
            productName: products[1].name,
            batchId: 'b-b1',
            batchNumber: 'B-1',
            expiryDate: '2028-01-01',
            orderedBoxes: 10,
            receivedBoxes: 10,
            bonusBoxes: 0,
            publicPricePerBox: 30,
            pharmacistDiscountPct: 15,
            extraDiscountPct: 0,
            unitInvoiceCost: 25.5,
            netCostPerBox: 25.5,
            lineTotalCost: 255,
          },
        ],
        subtotalCost: 255,
        paidAmount: 255,
        remainingAmount: 0,
        createdByUserId: 'u1',
        createdByUserName: 'Owner',
        createdAt: '2026-12-11T10:00:00Z',
      },
      // Supplier B also supplies Panadol at 18% discount, 0 bonus => 82 EGP net
      {
        id: 'pur-b2',
        pharmacyId: 'ph-1',
        invoiceNumber: 'INV-B2',
        supplierId: 'sup-b',
        supplierName: 'المتحدة للصيادلة',
        status: 'RECEIVED_FULL',
        items: [
          {
            id: 'i-b2',
            productId: 'p-panadol',
            productName: products[0].name,
            batchId: 'b-b2',
            batchNumber: 'B-2',
            expiryDate: '2028-02-01',
            orderedBoxes: 10,
            receivedBoxes: 10,
            bonusBoxes: 0,
            publicPricePerBox: 100,
            pharmacistDiscountPct: 18,
            extraDiscountPct: 0,
            unitInvoiceCost: 82,
            netCostPerBox: 82,
            lineTotalCost: 820,
          },
        ],
        subtotalCost: 820,
        paidAmount: 320,
        remainingAmount: 500,
        createdByUserId: 'u1',
        createdByUserName: 'Owner',
        createdAt: '2026-12-12T10:00:00Z',
      },
    ];

    const report = computeSupplierIntelligenceReport({
      suppliers,
      products,
      batches: [],
      purchases,
    });

    // Top by volume is Supplier B (1075 EGP vs 800 EGP)
    expect(report.topSupplierByVolume?.supplierId).toBe('sup-b');
    expect(report.topSupplierByVolume?.totalNetSpend).toBe(1075);
    expect(report.topSupplierByVolume?.spendSharePct).toBe(57.33);

    // Cheapest / most cost-effective is Supplier A (33.33% effective savings + 1 head-to-head win!)
    expect(report.cheapestSupplier?.supplierId).toBe('sup-a');
    expect(report.cheapestSupplier?.weightedEffectiveSavingsPct).toBe(33.33);
    expect(report.cheapestSupplier?.cheapestProductWinsCount).toBe(1);

    // Top bonus supplier is Supplier A (2 bonus boxes)
    expect(report.topBonusSupplier?.supplierId).toBe('sup-a');
    expect(report.topBonusSupplier?.totalBonusBoxes).toBe(2);

    // Per-medicine comparison for Panadol Extra
    const panadolComp = report.productComparisons['p-panadol'];
    expect(panadolComp.offers).toHaveLength(2);
    expect(panadolComp.cheapestOffer?.supplierId).toBe('sup-a');
    expect(panadolComp.cheapestOffer?.bestNetCostPerBox).toBe(66.67);
    expect(panadolComp.cheapestOffer?.profitPerBox).toBe(33.33);
    expect(panadolComp.cheapestOffer?.effectiveMarginPct).toBe(33.33);
    expect(panadolComp.cheapestOffer?.isCheapestForProduct).toBe(true);
    expect(panadolComp.highestCostOffer?.supplierId).toBe('sup-b');
    expect(panadolComp.maxSavingsPerBox).toBe(15.33);
  });

  it('deducts supplier returns without corrupting best-price comparison and avoids double-counting linked batches', () => {
    const purchases: PurchaseInvoice[] = [
      {
        id: 'pur-1',
        pharmacyId: 'ph-1',
        invoiceNumber: 'INV-1',
        supplierId: 'sup-a',
        supplierName: 'ابن سينا فارما',
        status: 'RECEIVED_FULL',
        items: [
          {
            id: 'item-1',
            productId: 'p-panadol',
            productName: products[0].name,
            batchId: 'batch-linked-by-invoice',
            batchNumber: 'L-1',
            expiryDate: '2028-01-01',
            orderedBoxes: 10,
            receivedBoxes: 10,
            bonusBoxes: 0,
            publicPricePerBox: 100,
            pharmacistDiscountPct: 20,
            extraDiscountPct: 0,
            unitInvoiceCost: 80,
            netCostPerBox: 80,
            lineTotalCost: 800,
          },
        ],
        subtotalCost: 800,
        paidAmount: 800,
        remainingAmount: 0,
        createdByUserId: 'u1',
        createdByUserName: 'Owner',
        createdAt: '2026-12-10T00:00:00Z',
      },
      {
        id: 'pur-ret',
        pharmacyId: 'ph-1',
        invoiceNumber: 'RET-1',
        supplierId: 'sup-a',
        supplierName: 'ابن سينا فارما',
        status: 'RETURNED',
        isReturn: true,
        items: [
          {
            id: 'item-ret',
            productId: 'p-panadol',
            productName: products[0].name,
            batchId: 'batch-linked-by-invoice',
            batchNumber: 'L-1',
            expiryDate: '2028-01-01',
            orderedBoxes: 2,
            receivedBoxes: 2,
            bonusBoxes: 0,
            publicPricePerBox: 100,
            pharmacistDiscountPct: 20,
            extraDiscountPct: 0,
            unitInvoiceCost: 80,
            netCostPerBox: 80,
            lineTotalCost: 160,
          },
        ],
        subtotalCost: 160,
        paidAmount: 0,
        remainingAmount: 160,
        createdByUserId: 'u1',
        createdByUserName: 'Owner',
        createdAt: '2026-12-12T00:00:00Z',
      },
    ];

    const batches: Batch[] = [
      // Linked to pur-1 -> MUST NOT be double-counted!
      {
        id: 'batch-linked-by-invoice',
        pharmacyId: 'ph-1',
        productId: 'p-panadol',
        batchNumber: 'L-1',
        expiryDate: '2028-01-01',
        quantityBaseUnits: 8 * 24,
        purchasePricePerBox: 80,
        netCostPerBox: 80,
        salePricePerBox: 100,
        supplierId: 'sup-a',
        purchaseInvoiceId: 'pur-1',
        createdAt: '2026-12-10T00:00:00Z',
        updatedAt: '2026-12-12T00:00:00Z',
      },
      // Standalone quick-added batch tagged with sup-c -> MUST be included!
      {
        id: 'batch-standalone-c',
        pharmacyId: 'ph-1',
        productId: 'p-syrup',
        batchNumber: 'SC-1',
        expiryDate: '2028-05-01',
        quantityBaseUnits: 5,
        purchasePricePerBox: 21,
        netCostPerBox: 21,
        salePricePerBox: 30,
        supplierId: 'sup-c',
        createdAt: '2026-12-15T00:00:00Z',
        updatedAt: '2026-12-15T00:00:00Z',
      },
    ];

    const report = computeSupplierIntelligenceReport({
      suppliers,
      products,
      batches,
      purchases,
    });

    const supA = report.suppliers.find((s) => s.supplierId === 'sup-a')!;
    expect(supA.totalNetSpend).toBe(640); // 800 - 160 return, NOT double-counted with batch!
    expect(supA.totalBoxesSupplied).toBe(8); // 10 - 2
    expect(supA.estimatedGrossProfit).toBe(160); // 800 retail - 640 net
    expect(supA.invoicesCount).toBe(1);

    const supC = report.suppliers.find((s) => s.supplierId === 'sup-c')!;
    expect(supC.standaloneBatchesCount).toBe(1);
    expect(supC.totalNetSpend).toBe(105); // 5 * 21
    expect(supC.estimatedGrossProfit).toBe(45); // 5 * (30 - 21)
    expect(supC.weightedEffectiveSavingsPct).toBe(30); // 45 / 150
  });

  it('produces immediate multi-supplier head-to-head comparison on the Demo Pharmacy dataset', () => {
    const demo = buildDemoPharmacyDataset('demo-sup-test', new Date('2026-12-20T09:00:00Z'));
    const report = computeSupplierIntelligenceReport({
      suppliers: demo.suppliers,
      products: demo.products,
      batches: demo.batches,
      purchases: demo.purchases,
    });

    expect(report.topSupplierByVolume?.supplierId).toBe('demo-sup-test-sup-ibnsina');
    // Pharma Overseas holds Panthenol Cream (sale 42, net 26.25 => 37.5% effective savings)
    expect(report.cheapestSupplier?.supplierId).toBe('demo-sup-test-sup-overseas');
    expect(report.cheapestSupplier?.weightedEffectiveSavingsPct).toBe(37.5);
    expect(report.topBonusSupplier?.supplierId).toBe('demo-sup-test-sup-ibnsina');
    expect(report.topBonusSupplier?.totalBonusBoxes).toBe(3);

    const panadolComp = report.productComparisons['demo-sup-test-prod-panadol-extra'];
    expect(panadolComp.offers).toHaveLength(2);
    expect(panadolComp.cheapestOffer?.supplierId).toBe('demo-sup-test-sup-ibnsina');
    expect(panadolComp.cheapestOffer?.bestNetCostPerBox).toBe(61.33);
    expect(panadolComp.highestCostOffer?.supplierId).toBe('demo-sup-test-sup-ucp');
    expect(panadolComp.highestCostOffer?.bestNetCostPerBox).toBe(75.44);
    expect(panadolComp.maxSavingsPerBox).toBe(14.11);
  });
});
