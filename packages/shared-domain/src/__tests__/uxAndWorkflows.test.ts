import { describe, expect, it, vi } from 'vitest';
import {
  InstantSearchCoordinator,
  applyCatalogSelectionToMedicineForm,
  applyManualFallbackToMedicineForm,
  buildBuiltInCentralCatalogItems,
  buildDemoPharmacyDataset,
  buildUnifiedMedicineSearchResults,
  parseScannedBarcode,
  type MedicineFormDraftState,
} from '../index.js';

describe('UX, Debounce, Stale-Response Safety, Field Ownership & Scanner Deduplication', () => {
  const catalog = buildBuiltInCentralCatalogItems('2026-12-18T00:00:00.000Z');

  // UX 16 & 17: Search-as-you-type without Enter + Debounce coalescing
  it('triggers search automatically while typing without Enter and debounces rapid keystrokes into a single request', async () => {
    vi.useFakeTimers();
    try {
      const calls: string[] = [];
      const delivered: Array<{ q: string; count: number }> = [];

      const coordinator = new InstantSearchCoordinator(
        async (q) => {
          calls.push(q);
          return buildUnifiedMedicineSearchResults({
            query: q,
            pharmacyProducts: [],
            catalogCandidates: catalog,
          });
        },
        (res, q) => {
          delivered.push({ q, count: res.length });
        },
        { debounceMs: 170, minChars: 2 }
      );

      // Single character (< 2 chars) does not fire search
      coordinator.typeQuery('ب');
      await vi.advanceTimersByTimeAsync(250);
      expect(calls).toHaveLength(0);

      // Rapid typing "بن" -> "بند" -> "بندو" -> "بندول" within 170ms window makes ONLY 1 search request!
      coordinator.typeQuery('بن');
      await vi.advanceTimersByTimeAsync(50);
      coordinator.typeQuery('بند');
      await vi.advanceTimersByTimeAsync(50);
      coordinator.typeQuery('بندو');
      await vi.advanceTimersByTimeAsync(50);
      coordinator.typeQuery('بندول');

      expect(calls).toHaveLength(0);
      await vi.advanceTimersByTimeAsync(175);

      expect(calls).toEqual(['بندول']);
      expect(delivered).toHaveLength(1);
      expect(delivered[0].q).toBe('بندول');
      expect(delivered[0].count).toBeGreaterThanOrEqual(4);
    } finally {
      vi.useRealTimers();
    }
  });

  // UX 18: Older slow search responses never overwrite newer results
  it('aborts and ignores outdated slower search responses so newer query results are never overwritten', async () => {
    let resolveSlowFirst!: (val: string[]) => void;
    let firstAborted = false;
    const delivered: Array<{ q: string; items: string[] }> = [];

    const coordinator = new InstantSearchCoordinator<string[]>(
      (q, signal) =>
        new Promise((resolve) => {
          signal.addEventListener('abort', () => {
            if (q === 'بن') firstAborted = true;
          });
          if (q === 'بن') {
            resolveSlowFirst = resolve;
          } else {
            // Newer query resolves immediately!
            resolve(['Panadol Advance 24']);
          }
        }),
      (items, q) => {
        delivered.push({ q, items });
      }
    );

    const p1 = coordinator.runImmediate('بن');
    const p2 = coordinator.runImmediate('بندول ادفانس');
    await p2;

    // Now the older slow request finally resolves AFTER the newer request already completed
    resolveSlowFirst(['Stale Old Result']);
    await p1;

    expect(firstAborted).toBe(true);
    expect(delivered).toEqual([{ q: 'بندول ادفانس', items: ['Panadol Advance 24'] }]);
  });

  // UX 19 & Inventory 25: Field ownership rules (Verified catalog vs Suggested price vs Pharmacy-owned values)
  it('populates central catalog fields without overwriting pharmacy-owned prices, costs, sales settings, or pharmacist edits', () => {
    const initialDraft: MedicineFormDraftState = {
      product: {
        name: '',
        activeIngredient: '',
        barcode: '',
        stripsPerBox: 1,
        piecesPerStrip: 1,
        allowStripSale: false,
        allowPieceSale: true, // Pharmacist prefers piece sale true
        defaultBoxSalePrice: undefined,
        reorderLevelBoxes: 7, // Pharmacist custom reorder level
      },
      openingBoxes: '5',
      openingNetCost: '33.5', // Pharmacist purchase cost
      openingExpiry: '2028-05-01',
      openingBatchNumber: '',
      suggestedCatalogPrice: null,
      packageReliable: false,
      recognizedExistingProduct: null,
    };

    const results = buildUnifiedMedicineSearchResults({
      query: '6221025048233', // Panadol Advance 500mg 24 Tablets (2 strips x 12, ref price 46)
      pharmacyProducts: [],
      catalogCandidates: catalog,
    });
    expect(results).toHaveLength(1);

    const mapped = applyCatalogSelectionToMedicineForm({
      current: initialDraft,
      selection: results[0],
      pharmacistEditedFields: new Set(['reorderLevelBoxes', 'allowPieceSale', 'openingNetCost']),
    });

    // Verified central fields populated
    expect(mapped.product.name).toContain('Panadol Advance');
    expect(mapped.product.activeIngredient).toBe('Paracetamol 500mg');
    expect(mapped.product.barcode).toBe('6221025048233');
    expect(mapped.product.stripsPerBox).toBe(2);
    expect(mapped.product.piecesPerStrip).toBe(12);

    // Pharmacy-owned fields strictly preserved!
    expect(mapped.product.defaultBoxSalePrice).toBeUndefined(); // Not silently forced!
    expect(mapped.suggestedCatalogPrice).toBe(46); // Offered clearly as suggestion!
    expect(mapped.openingNetCost).toBe('33.5'); // Purchase cost untouched!
    expect(mapped.product.reorderLevelBoxes).toBe(7); // Reorder level untouched!
    expect(mapped.product.allowPieceSale).toBe(true); // Sale setting untouched!
  });

  // UX 20: Empty results preserve scanned barcode or typed medicine name for immediate manual entry
  it('preserves scanned barcode and GS1 expiry/batch when moving to manual entry after empty search results', () => {
    const emptyDraft: MedicineFormDraftState = {
      product: { name: '', barcode: '', stripsPerBox: 1, piecesPerStrip: 1 },
      openingBoxes: '0',
      openingNetCost: '',
      openingExpiry: '2027-12-18',
      openingBatchNumber: '',
      suggestedCatalogPrice: null,
      packageReliable: false,
      recognizedExistingProduct: null,
    };

    const afterUnknownBarcode = applyManualFallbackToMedicineForm({
      current: emptyDraft,
      rawQuery: '(01)06229999999991(17)290430(10)LOT77',
      pharmacistEditedFields: new Set(),
    });
    expect(afterUnknownBarcode.product.barcode).toBe('6229999999991');
    expect(afterUnknownBarcode.openingExpiry).toBe('2029-04-30');
    expect(afterUnknownBarcode.openingBatchNumber).toBe('LOT77');

    const afterUnknownName = applyManualFallbackToMedicineForm({
      current: emptyDraft,
      rawQuery: 'تركيبة صيدلانية خاصة',
      pharmacistEditedFields: new Set(),
    });
    expect(afterUnknownName.product.name).toBe('تركيبة صيدلانية خاصة');
  });

  // UX 21: Scanner duplicate burst suppression
  it('suppresses duplicate rapid hardware scanner triggers for the same barcode', async () => {
    const executed: string[] = [];
    const coordinator = new InstantSearchCoordinator(
      async (q) => {
        executed.push(q);
        return q;
      },
      () => undefined,
      { scanDedupeWindowMs: 750 }
    );

    expect(coordinator.scanBarcode('6221044001125', 1000)).toBe(true);
    // Duplicate trigger 120ms later from USB scanner bounce -> suppressed!
    expect(coordinator.scanBarcode('6221044001125', 1120)).toBe(false);
    // Different barcode 200ms later -> accepted immediately!
    expect(coordinator.scanBarcode('6221044223107', 1320)).toBe(true);
    // Same barcode after cooldown (> 750ms) -> accepted!
    expect(coordinator.scanBarcode('6221044223107', 2200)).toBe(true);

    expect(executed).toEqual(['6221044001125', '6221044223107', '6221044223107']);
  });

  // Inventory 23 & 25: Selecting an existing pharmacy product switches to recognition state without overwriting saved values
  it('recognizes existing pharmacy medicine on scan/selection and preserves all saved pharmacy values', () => {
    const demo = buildDemoPharmacyDataset('ph-demo');
    const savedConcor = {
      ...demo.products.find((p) => p.barcode === '6223001450228')!,
      defaultBoxSalePrice: 85, // Pharmacy's own saved price (catalog ref is 81)
      allowStripSale: true,
      allowPieceSale: false,
    };

    const results = buildUnifiedMedicineSearchResults({
      query: '6223001450228',
      pharmacyProducts: [savedConcor],
      catalogCandidates: catalog,
    });

    expect(results).toHaveLength(1);
    expect(results[0].existingProduct?.id).toBe(savedConcor.id);

    const initialDraft: MedicineFormDraftState = {
      product: {},
      openingBoxes: '0',
      openingNetCost: '',
      openingExpiry: '2027-12-18',
      openingBatchNumber: '',
      suggestedCatalogPrice: null,
      packageReliable: false,
      recognizedExistingProduct: null,
    };

    const mapped = applyCatalogSelectionToMedicineForm({
      current: initialDraft,
      selection: results[0],
      pharmacistEditedFields: new Set(),
      parsedScan: parseScannedBarcode('6223001450228'),
    });

    expect(mapped.recognizedExistingProduct).not.toBeNull();
    expect(mapped.recognizedExistingProduct?.id).toBe(savedConcor.id);
    expect(mapped.recognizedExistingProduct?.defaultBoxSalePrice).toBe(85);
    expect(mapped.suggestedCatalogPrice).toBe(81);
  });
});
