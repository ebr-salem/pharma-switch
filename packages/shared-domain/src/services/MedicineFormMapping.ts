import type {
  Product,
  UnifiedMedicineSearchResult,
} from '../entities/types.js';
import {
  isLikelyBarcodeQuery,
  parseScannedBarcode,
  type ParsedBarcodeResult,
} from './MedicineSearchNormalizer.js';

export interface MedicineFormDraftState {
  product: Partial<Product>;
  openingBoxes: string;
  openingNetCost: string;
  openingExpiry: string;
  openingBatchNumber: string;
  suggestedCatalogPrice: number | null;
  packageReliable: boolean;
  recognizedExistingProduct: Product | null;
}

/**
 * Applies a selected UnifiedMedicineSearchResult to the existing MVP Medicine Form while
 * enforcing Section 10 Data Mapping & Field Ownership rules:
 * - If existingProduct is present (Scenario B): recognizes it immediately without creating a duplicate,
 *   preserving 100% of its saved pharmacy-specific price, reorder level, and strip/piece sale settings.
 * - If central catalog item (Scenario A): populates ONLY verified central product fields that have NOT
 *   been manually edited by the pharmacist, keeps selling price strictly as a suggestion requiring review,
 *   never populates purchase cost from external catalog, and populates strips/pieces ONLY when reliable.
 */
export function applyCatalogSelectionToMedicineForm(params: {
  current: MedicineFormDraftState;
  selection: UnifiedMedicineSearchResult;
  pharmacistEditedFields: ReadonlySet<string>;
  parsedScan?: ParsedBarcodeResult;
}): MedicineFormDraftState {
  const { current, selection, pharmacistEditedFields, parsedScan } = params;

  if (selection.existingProduct) {
    return {
      ...current,
      recognizedExistingProduct: selection.existingProduct,
      suggestedCatalogPrice: selection.suggestedPublicPrice,
      packageReliable: true,
    };
  }

  const base = current.product;
  const nextProduct: Partial<Product> = { ...base };

  if (selection.catalogItem?.id) {
    nextProduct.catalogId = selection.catalogItem.id;
  }
  if (!pharmacistEditedFields.has('name') || !base.name?.trim()) {
    nextProduct.name = selection.displayName;
  }
  if (!pharmacistEditedFields.has('activeIngredient') || !base.activeIngredient?.trim()) {
    nextProduct.activeIngredient = selection.activeIngredient;
  }
  if (!pharmacistEditedFields.has('barcode') || !base.barcode?.trim()) {
    nextProduct.barcode =
      selection.barcode ||
      (parsedScan?.isBarcode ? parsedScan.primaryBarcode : base.barcode ?? '');
  }
  nextProduct.manufacturer = selection.manufacturer || base.manufacturer || '';
  nextProduct.category = selection.category || base.category || 'أدوية عامة';

  if (
    selection.packageReliable &&
    selection.stripsPerBox !== null &&
    selection.piecesPerStrip !== null
  ) {
    if (!pharmacistEditedFields.has('stripsPerBox')) {
      nextProduct.stripsPerBox = selection.stripsPerBox;
    }
    if (!pharmacistEditedFields.has('piecesPerStrip')) {
      nextProduct.piecesPerStrip = selection.piecesPerStrip;
    }
  }

  // Note: defaultBoxSalePrice, reorderLevelBoxes, allowStripSale, allowPieceSale, openingBoxes,
  // and openingNetCost are strictly pharmacy-owned and NEVER overwritten by external catalog data!

  const nextExpiry =
    parsedScan?.expiryDate && !pharmacistEditedFields.has('openingExpiry')
      ? parsedScan.expiryDate
      : current.openingExpiry;

  const nextBatch = parsedScan?.batchNumber || current.openingBatchNumber;

  return {
    product: nextProduct,
    openingBoxes: current.openingBoxes,
    openingNetCost: current.openingNetCost,
    openingExpiry: nextExpiry,
    openingBatchNumber: nextBatch,
    suggestedCatalogPrice: selection.suggestedPublicPrice,
    packageReliable: selection.packageReliable,
    recognizedExistingProduct: null,
  };
}

/**
 * Preserves scanned barcode or typed medicine query when no catalog result is found
 * and the pharmacist continues directly with manual entry.
 */
export function applyManualFallbackToMedicineForm(params: {
  current: MedicineFormDraftState;
  rawQuery: string;
  pharmacistEditedFields: ReadonlySet<string>;
}): MedicineFormDraftState {
  const { current, rawQuery, pharmacistEditedFields } = params;
  const parsed = parseScannedBarcode(rawQuery);
  const nextProduct: Partial<Product> = { ...current.product };

  if (parsed.isBarcode) {
    if (!pharmacistEditedFields.has('barcode') || !nextProduct.barcode?.trim()) {
      nextProduct.barcode = parsed.primaryBarcode;
    }
  } else if (rawQuery.trim()) {
    if (!pharmacistEditedFields.has('name') || !nextProduct.name?.trim()) {
      nextProduct.name = rawQuery.trim();
    }
  }

  return {
    ...current,
    product: nextProduct,
    openingExpiry:
      parsed.expiryDate && !pharmacistEditedFields.has('openingExpiry')
        ? parsed.expiryDate
        : current.openingExpiry,
    openingBatchNumber: parsed.batchNumber || current.openingBatchNumber,
    recognizedExistingProduct: null,
  };
}

/**
 * Pure controller coordinating debounced search-as-you-type, stale-response cancellation,
 * and hardware scanner deduplication (testable deterministically without DOM flakiness).
 */
export class InstantSearchCoordinator<T> {
  private timer: ReturnType<typeof setTimeout> | null = null;
  private activeAbort: AbortController | null = null;
  private requestSeq = 0;
  private lastScanCode = '';
  private lastScanTime = 0;

  constructor(
    private readonly executor: (query: string, signal: AbortSignal) => Promise<T>,
    private readonly onResults: (results: T, query: string) => void,
    private readonly options: {
      debounceMs?: number;
      minChars?: number;
      scanDedupeWindowMs?: number;
    } = {}
  ) {}

  typeQuery(rawQuery: string, now = Date.now()): void {
    if (this.timer) {
      clearTimeout(this.timer);
      this.timer = null;
    }
    const trimmed = rawQuery.trim();
    const minChars = this.options.minChars ?? 2;
    if (!trimmed || (!isLikelyBarcodeQuery(trimmed) && trimmed.length < minChars)) {
      this.cancelInFlight();
      return;
    }

    const debounceMs = this.options.debounceMs ?? 170;
    this.timer = setTimeout(() => {
      void this.runImmediate(trimmed);
    }, debounceMs);
    void now;
  }

  scanBarcode(rawBarcode: string, now = Date.now()): boolean {
    const clean = rawBarcode.trim();
    if (!clean) return false;
    const windowMs = this.options.scanDedupeWindowMs ?? 750;
    if (this.lastScanCode === clean && now - this.lastScanTime < windowMs) {
      return false; // Duplicate scanner burst suppressed!
    }
    this.lastScanCode = clean;
    this.lastScanTime = now;

    if (this.timer) {
      clearTimeout(this.timer);
      this.timer = null;
    }
    void this.runImmediate(clean);
    return true;
  }

  async runImmediate(trimmedQuery: string): Promise<void> {
    this.cancelInFlight();
    const controller = new AbortController();
    this.activeAbort = controller;
    const seq = ++this.requestSeq;

    try {
      const res = await this.executor(trimmedQuery, controller.signal);
      if (seq !== this.requestSeq || controller.signal.aborted) {
        return; // Outdated response ignored!
      }
      this.onResults(res, trimmedQuery);
    } catch {
      // Aborted or failed handled upstream
    }
  }

  cancelInFlight(): void {
    if (this.activeAbort) {
      this.activeAbort.abort();
      this.activeAbort = null;
    }
  }
}
