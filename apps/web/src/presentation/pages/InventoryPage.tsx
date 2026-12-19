import React, { useCallback, useMemo, useState } from 'react';
import { useLiveQuery } from 'dexie-react-hooks';
import {
  AlertTriangle,
  Ban,
  Boxes,
  Camera,
  Check,
  CheckCircle2,
  ClipboardCheck,
  Edit3,
  PackagePlus,
  Plus,
  Search,
  Sparkles,
  Truck,
  X,
} from 'lucide-react';
import {
  baseUnitsToEquivalentBoxes,
  buildSearchableViewForPharmacyProduct,
  daysUntilExpiry,
  formatStockArabic,
  getBaseUnitsPerBox,
  hasAnyPermission,
  hasPermission,
  inspectProductBatches,
  parseScannedBarcode,
  scoreCatalogItemForQuery,
  type AdjustmentReason,
  type Batch,
  type ParsedBarcodeResult,
  type Product,
  type UnifiedMedicineSearchResult,
} from '@pharma/shared-domain';
import { localDb } from '../../infrastructure/db/DexieDatabase';
import { OfflinePharmacyService } from '../../application/OfflinePharmacyService';
import { CameraScannerModal } from '../components/CameraScannerModal';
import { SmartMedicineLookupBar } from '../components/SmartMedicineLookupBar';
import { useApp } from '../context/AppContext';

type FilterMode = 'ALL' | 'LOW_STOCK' | 'NEAR_EXPIRY' | 'EXPIRED' | 'MULTI_PRICE';

function defaultOneYearAheadIso(): string {
  const d = new Date();
  d.setUTCFullYear(d.getUTCFullYear() + 1);
  return d.toISOString().slice(0, 10);
}

export const InventoryPage: React.FC = () => {
  const { activePharmacy, activeUser, setActiveTab, showToast } = useApp();
  const canEditCatalog = activeUser ? hasPermission(activeUser, 'CATALOG_EDIT') : false;
  const canAdjustInventory = activeUser ? hasPermission(activeUser, 'INVENTORY_ADJUST') : false;
  const canAddStock = activeUser
    ? hasAnyPermission(activeUser, ['INVENTORY_ADJUST', 'CATALOG_EDIT'])
    : false;
  const canSeeCost = activeUser
    ? hasAnyPermission(activeUser, ['VIEW_PROFIT_NUMBERS', 'PURCHASE_CREATE'])
    : false;
  const [search, setSearch] = useState('');
  const [filterMode, setFilterMode] = useState<FilterMode>('ALL');
  const [scannerOpen, setScannerOpen] = useState(false);
  const [modalScannerOpen, setModalScannerOpen] = useState(false);

  // Add/Edit Product Modal (Preserves all 12 MVP Medicine & Initial Stock fields)
  const [editingProduct, setEditingProduct] = useState<Partial<Product> | null>(null);
  const [initialLookupSeed, setInitialLookupSeed] = useState('');
  const [openingBoxes, setOpeningBoxes] = useState('0');
  const [openingExpiry, setOpeningExpiry] = useState(defaultOneYearAheadIso);
  const [openingNetCost, setOpeningNetCost] = useState('');
  const [openingBatchNumber, setOpeningBatchNumber] = useState('');

  // Field Ownership & Catalog Provenance State (Section 10)
  const [pharmacistEditedFields, setPharmacistEditedFields] = useState<Set<string>>(
    () => new Set()
  );
  const [suggestedCatalogPrice, setSuggestedCatalogPrice] = useState<number | null>(null);
  const [catalogFilledNotice, setCatalogFilledNotice] = useState<{
    sourceLabel: string;
    packageReliable: boolean;
  } | null>(null);

  // Scenario B: Recognized Existing Pharmacy Product inside the Medicine Entry Workflow
  const [recognizedExistingProduct, setRecognizedExistingProduct] = useState<{
    product: Product;
    catalogRefPrice: number | null;
  } | null>(null);
  const [addStockBoxes, setAddStockBoxes] = useState('1');
  const [addStockNetCost, setAddStockNetCost] = useState('');
  const [addStockExpiry, setAddStockExpiry] = useState(defaultOneYearAheadIso);
  const [addStockBatchNum, setAddStockBatchNum] = useState('');

  // Quick Stocktake / Adjustment Modal
  const [adjustTarget, setAdjustTarget] = useState<{ product: Product; batch: Batch } | null>(null);
  const [adjBoxes, setAdjBoxes] = useState('0');
  const [adjStrips, setAdjStrips] = useState('0');
  const [adjReason, setAdjReason] = useState<AdjustmentReason>('STOCKTAKE');

  const products =
    useLiveQuery(async () => {
      if (!activePharmacy) return [];
      return localDb.products.where('pharmacyId').equals(activePharmacy.id).toArray();
    }, [activePharmacy?.id]) ?? [];

  const batches =
    useLiveQuery(async () => {
      if (!activePharmacy) return [];
      return localDb.batches.where('pharmacyId').equals(activePharmacy.id).toArray();
    }, [activePharmacy?.id]) ?? [];

  const allEvaluatedRows = useMemo(() => {
    const map = new Map<string, Batch[]>();
    for (const b of batches) {
      const list = map.get(b.productId) ?? [];
      list.push(b);
      map.set(b.productId, list);
    }

    return products.map((product) => {
      const pBatches = map.get(product.id) ?? [];
      const inspection = inspectProductBatches(pBatches);
      const eqBoxes = baseUnitsToEquivalentBoxes(product, inspection.totalSellableBaseUnits);
      const isLowStock = eqBoxes <= product.reorderLevelBoxes;
      const hasNearExpiry = inspection.sellableBatches.some(
        (b) => daysUntilExpiry(b.expiryDate) <= 90
      );
      const hasExpired = inspection.expiredBatches.length > 0;
      const searchableView = buildSearchableViewForPharmacyProduct(product);
      return {
        product,
        pBatches,
        inspection,
        eqBoxes,
        isLowStock,
        hasNearExpiry,
        hasExpired,
        searchableView,
      };
    });
  }, [products, batches]);

  const filterCounts = useMemo(
    () => ({
      ALL: allEvaluatedRows.length,
      LOW_STOCK: allEvaluatedRows.filter((r) => r.isLowStock).length,
      NEAR_EXPIRY: allEvaluatedRows.filter((r) => r.hasNearExpiry).length,
      EXPIRED: allEvaluatedRows.filter((r) => r.hasExpired).length,
      MULTI_PRICE: allEvaluatedRows.filter((r) => r.inspection.hasMultiplePrices).length,
    }),
    [allEvaluatedRows]
  );

  const rows = useMemo(() => {
    const q = search.trim();
    return allEvaluatedRows.filter((r) => {
      if (q) {
        const qLower = q.toLowerCase();
        const directSubstring =
          r.product.name.toLowerCase().includes(qLower) ||
          r.product.activeIngredient.toLowerCase().includes(qLower) ||
          r.product.barcode.includes(q);
        const intelligentMatch =
          directSubstring || scoreCatalogItemForQuery(q, r.searchableView) !== null;
        if (!intelligentMatch) {
          return false;
        }
      }
      if (filterMode === 'LOW_STOCK') return r.isLowStock;
      if (filterMode === 'NEAR_EXPIRY') return r.hasNearExpiry;
      if (filterMode === 'EXPIRED') return r.hasExpired;
      if (filterMode === 'MULTI_PRICE') return r.inspection.hasMultiplePrices;
      return true;
    });
  }, [allEvaluatedRows, search, filterMode]);

  const markFieldEditedByPharmacist = useCallback((field: string) => {
    setPharmacistEditedFields((prev) => {
      if (prev.has(field)) return prev;
      const next = new Set(prev);
      next.add(field);
      return next;
    });
  }, []);

  const openNewProductModal = useCallback((prefillBarcodeOrQuery = '') => {
    const parsed = parseScannedBarcode(prefillBarcodeOrQuery);
    setRecognizedExistingProduct(null);
    setPharmacistEditedFields(new Set());
    setSuggestedCatalogPrice(null);
    setCatalogFilledNotice(null);
    setInitialLookupSeed(prefillBarcodeOrQuery);

    setEditingProduct({
      name: '',
      activeIngredient: '',
      manufacturer: '',
      category: 'أدوية عامة',
      barcode: parsed.isBarcode ? parsed.primaryBarcode : '',
      stripsPerBox: 1,
      piecesPerStrip: 1,
      allowStripSale: false,
      allowPieceSale: false,
      defaultBoxSalePrice: undefined,
      reorderLevelBoxes: 3,
    });
    setOpeningBoxes('0');
    setOpeningNetCost('');
    setOpeningExpiry(parsed.expiryDate ?? defaultOneYearAheadIso());
    setOpeningBatchNumber(parsed.batchNumber ?? '');
  }, []);

  const openExistingProductStockEntry = useCallback(
    (product: Product, catalogRefPrice: number | null = null, parsedScan?: ParsedBarcodeResult) => {
      const prodBatches = batches.filter((b) => b.productId === product.id);
      const latestCost =
        prodBatches.length > 0 ? String(prodBatches[prodBatches.length - 1].netCostPerBox) : '';

      setRecognizedExistingProduct({ product, catalogRefPrice });
      setAddStockBoxes('1');
      setAddStockNetCost(latestCost);
      setAddStockExpiry(parsedScan?.expiryDate ?? defaultOneYearAheadIso());
      setAddStockBatchNum(parsedScan?.batchNumber ?? '');
      // Ensure modal container is open
      setEditingProduct((prev) => prev ?? { ...product });
    },
    [batches]
  );

  const handleSelectSmartSuggestion = useCallback(
    (result: UnifiedMedicineSearchResult, parsedScan?: ParsedBarcodeResult) => {
      // Scenario B: Product already exists in this pharmacy -> recognize it & offer stock addition without duplicating!
      if (result.existingProduct) {
        openExistingProductStockEntry(
          result.existingProduct,
          result.suggestedPublicPrice,
          parsedScan
        );
        return;
      }

      // Scenario A: New medicine from Central Catalog -> populate verified Central Product Information ONLY,
      // never overwrite pharmacist-edited fields, and keep selling price as an explicit suggestion for confirmation!
      setRecognizedExistingProduct(null);

      setEditingProduct((prev) => {
        const base = prev ?? {};
        const next: Partial<Product> = { ...base };

        if (result.catalogItem?.id) {
          next.catalogId = result.catalogItem.id;
        }
        if (!pharmacistEditedFields.has('name') || !base.name?.trim()) {
          next.name = result.displayName;
        }
        if (!pharmacistEditedFields.has('activeIngredient') || !base.activeIngredient?.trim()) {
          next.activeIngredient = result.activeIngredient;
        }
        if (!pharmacistEditedFields.has('barcode') || !base.barcode?.trim()) {
          next.barcode =
            result.barcode ||
            (parsedScan?.isBarcode ? parsedScan.primaryBarcode : base.barcode ?? '');
        }
        next.manufacturer = result.manufacturer || base.manufacturer || '';
        next.category = result.category || base.category || 'أدوية عامة';

        // Package structure populated ONLY when reliable and untouched by pharmacist
        if (
          result.packageReliable &&
          result.stripsPerBox !== null &&
          result.piecesPerStrip !== null
        ) {
          if (!pharmacistEditedFields.has('stripsPerBox')) {
            next.stripsPerBox = result.stripsPerBox;
          }
          if (!pharmacistEditedFields.has('piecesPerStrip')) {
            next.piecesPerStrip = result.piecesPerStrip;
          }
        }

        return next;
      });

      // Extract GS1 DataMatrix expiry / batch if scanned from physical box and untouched
      if (parsedScan?.expiryDate && !pharmacistEditedFields.has('openingExpiry')) {
        setOpeningExpiry(parsedScan.expiryDate);
      }
      if (parsedScan?.batchNumber) {
        setOpeningBatchNumber(parsedScan.batchNumber);
      }

      setSuggestedCatalogPrice(result.suggestedPublicPrice);
      setCatalogFilledNotice({
        sourceLabel: result.displayName,
        packageReliable: result.packageReliable,
      });
    },
    [openExistingProductStockEntry, pharmacistEditedFields]
  );

  const handleContinueManualEntry = useCallback(
    ({ rawQuery, parsedBarcode }: { rawQuery: string; parsedBarcode: ParsedBarcodeResult }) => {
      setRecognizedExistingProduct(null);
      setEditingProduct((prev) => {
        const base = prev ?? {};
        const next = { ...base };
        if (parsedBarcode.isBarcode) {
          if (!pharmacistEditedFields.has('barcode') || !base.barcode?.trim()) {
            next.barcode = parsedBarcode.primaryBarcode;
          }
        } else if (rawQuery && (!pharmacistEditedFields.has('name') || !base.name?.trim())) {
          next.name = rawQuery;
        }
        return next;
      });
      if (parsedBarcode.expiryDate && !pharmacistEditedFields.has('openingExpiry')) {
        setOpeningExpiry(parsedBarcode.expiryDate);
      }
      if (parsedBarcode.batchNumber) {
        setOpeningBatchNumber(parsedBarcode.batchNumber);
      }
    },
    [pharmacistEditedFields]
  );

  const closeProductModal = () => {
    setEditingProduct(null);
    setRecognizedExistingProduct(null);
    setSuggestedCatalogPrice(null);
    setCatalogFilledNotice(null);
    setInitialLookupSeed('');
  };

  const handleSaveProduct = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!activePharmacy || !activeUser || !editingProduct) return;

    // Duplicate barcode check before creating a brand-new product: recognize existing pharmacy product gracefully
    const cleanBc = (editingProduct.barcode ?? '').trim();
    if (!editingProduct.id && cleanBc) {
      const existingByBc = products.find((p) => p.barcode.trim() === cleanBc);
      if (existingByBc) {
        openExistingProductStockEntry(existingByBc, suggestedCatalogPrice);
        showToast(
          `هذا الباركود مسجل بالفعل للصنف "${existingByBc.name}" — يمكنك إضافة رصيد له مباشرة.`,
          'info'
        );
        return;
      }
    }

    const sellingPrice = Number(editingProduct.defaultBoxSalePrice ?? 0);
    if (!Number.isFinite(sellingPrice) || sellingPrice < 0.5) {
      showToast('يرجى إدخال أو اعتماد سعر بيع العلبة للجمهور (ج.م).', 'error');
      return;
    }

    try {
      const openBoxesNum = Math.max(0, Number(openingBoxes || 0));
      await OfflinePharmacyService.upsertProduct({
        pharmacyId: activePharmacy.id,
        user: activeUser,
        product: {
          id: editingProduct.id,
          catalogId: editingProduct.catalogId,
          name: editingProduct.name ?? '',
          activeIngredient: editingProduct.activeIngredient ?? '',
          manufacturer: editingProduct.manufacturer ?? '',
          category: editingProduct.category ?? 'عام',
          barcode: cleanBc,
          stripsPerBox: Number(editingProduct.stripsPerBox || 1),
          piecesPerStrip: Number(editingProduct.piecesPerStrip || 1),
          allowStripSale: Boolean(editingProduct.allowStripSale),
          allowPieceSale: Boolean(editingProduct.allowPieceSale),
          defaultBoxSalePrice: sellingPrice,
          reorderLevelBoxes: Number(editingProduct.reorderLevelBoxes ?? 3),
          ...(editingProduct.isPinned ? { isPinned: true } : {}),
        },
        openingBatch:
          !editingProduct.id && openBoxesNum > 0
            ? {
                boxes: openBoxesNum,
                expiryDate: openingExpiry,
                batchNumber: openingBatchNumber || undefined,
                netCostPerBox: Number(openingNetCost || 0) || sellingPrice * 0.8,
              }
            : undefined,
      });
      closeProductModal();
      showToast('تم حفظ بيانات الصنف بنجاح', 'success');
    } catch (err) {
      showToast(err instanceof Error ? err.message : 'تعذر حفظ الصنف', 'error');
    }
  };

  const handleAddStockForExistingProduct = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!activePharmacy || !activeUser || !recognizedExistingProduct) return;

    try {
      const boxesNum = Math.max(0, Math.floor(Number(addStockBoxes || 0)));
      const costNum = addStockNetCost.trim() ? Number(addStockNetCost) : undefined;

      const batch = await OfflinePharmacyService.addStockToExistingProduct({
        pharmacyId: activePharmacy.id,
        user: activeUser,
        productId: recognizedExistingProduct.product.id,
        additionalBoxes: boxesNum,
        expiryDate: addStockExpiry,
        netCostPerBox: costNum,
        batchNumber: addStockBatchNum.trim() || undefined,
      });

      closeProductModal();
      showToast(
        `تمت إضافة ${boxesNum} علبة لرصيد "${recognizedExistingProduct.product.name}" (تشغيلة ${batch.batchNumber}) بنجاح!`,
        'success'
      );
    } catch (err) {
      showToast(err instanceof Error ? err.message : 'تعذر إضافة الرصيد', 'error');
    }
  };

  const handleConfirmAdjustment = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!activePharmacy || !activeUser || !adjustTarget) return;
    try {
      const { product, batch } = adjustTarget;
      const basePerBox = getBaseUnitsPerBox(product);
      const newBase =
        Math.max(0, Math.floor(Number(adjBoxes || 0))) * basePerBox +
        Math.max(0, Math.floor(Number(adjStrips || 0))) * product.piecesPerStrip;

      await OfflinePharmacyService.adjustBatchStock({
        pharmacyId: activePharmacy.id,
        user: activeUser,
        batchId: batch.id,
        newQuantityBaseUnits: newBase,
        reason: adjReason,
      });
      setAdjustTarget(null);
      showToast('تمت تسوية الجرد وحفظ العملية في سجل المراجعة', 'success');
    } catch (err) {
      showToast(err instanceof Error ? err.message : 'تعذر حفظ الجرد', 'error');
    }
  };

  const recognizedInspection = useMemo(() => {
    if (!recognizedExistingProduct) return null;
    const pBatches = batches.filter((b) => b.productId === recognizedExistingProduct.product.id);
    return inspectProductBatches(pBatches);
  }, [recognizedExistingProduct, batches]);

  return (
    <div className="p-3 sm:p-5 max-w-6xl mx-auto space-y-4">
      {/* Top Search & Action Bar — Responsive from 320px to 1440px */}
      <div className="flex flex-col sm:flex-row items-stretch sm:items-center gap-2">
        <div className="relative flex-1 min-w-0">
          <Search className="w-4 h-4 text-slate-400 absolute right-3.5 top-1/2 -translate-y-1/2 pointer-events-none" />
          <input
            type="text"
            value={search}
            onChange={(e) => setSearch(e.target.value)}
            placeholder="بحث في المخزن بالاسم (عربي/إنجليزي) أو المادة الفعالة أو الباركود..."
            className="w-full min-h-[44px] pr-10 pl-9 py-2.5 rounded-xl bg-white border border-slate-300 text-sm font-bold text-ps-navy placeholder:text-slate-400 placeholder:font-normal shadow-ps-card focus:outline-none focus:border-brand-600 focus:ring-2 focus:ring-brand-600/20"
          />
          {search && (
            <button
              type="button"
              onClick={() => setSearch('')}
              aria-label="مسح البحث"
              className="absolute left-2.5 top-1/2 -translate-y-1/2 w-6 h-6 rounded-md flex items-center justify-center text-slate-400 hover:text-slate-700"
            >
              <X className="w-4 h-4" />
            </button>
          )}
        </div>

        <div className="grid grid-cols-2 sm:flex gap-2 shrink-0">
          <button
            type="button"
            onClick={() => setScannerOpen(true)}
            className="ps-btn-navy text-xs sm:text-sm px-3.5"
          >
            <Camera className="w-4 h-4 shrink-0" />
            <span>بحث بباركود</span>
          </button>
          {canEditCatalog && (
            <button
              type="button"
              onClick={() => openNewProductModal()}
              className="ps-btn-primary text-xs sm:text-sm px-4"
            >
              <Plus className="w-4 h-4 shrink-0" />
              <span>صنف جديد</span>
            </button>
          )}
        </div>
      </div>

      {/* Quick Filter Pills with Live Counts */}
      <div className="flex sm:flex-wrap gap-1.5 overflow-x-auto sm:overflow-visible no-scrollbar pb-1">
        {(
          [
            { id: 'ALL', label: 'كل الأصناف', count: filterCounts.ALL },
            { id: 'LOW_STOCK', label: 'نواقص قاربت النفاد', count: filterCounts.LOW_STOCK },
            { id: 'NEAR_EXPIRY', label: 'قرب انتهاء الصلاحية', count: filterCounts.NEAR_EXPIRY },
            { id: 'EXPIRED', label: 'منتهي الصلاحية (معزول)', count: filterCounts.EXPIRED },
            { id: 'MULTI_PRICE', label: 'تسعيرتان على الرف', count: filterCounts.MULTI_PRICE },
          ] as { id: FilterMode; label: string; count: number }[]
        ).map((f) => {
          const active = filterMode === f.id;
          return (
            <button
              key={f.id}
              type="button"
              onClick={() => setFilterMode(f.id)}
              className={`min-h-[38px] px-3.5 py-1.5 rounded-xl text-xs font-extrabold whitespace-nowrap border transition-colors inline-flex items-center gap-1.5 ps-num ${
                active
                  ? 'bg-ps-dark text-white border-ps-dark shadow-sm'
                  : 'bg-white text-slate-700 border-ps-border hover:bg-ps-recessed'
              }`}
            >
              <span>{f.label}</span>
              <span
                className={`px-1.5 py-0.5 rounded-md text-[10px] font-black ${
                  active ? 'bg-brand-600 text-white' : 'bg-slate-100 text-slate-600'
                }`}
              >
                {f.count}
              </span>
            </button>
          );
        })}
      </div>

      {/* Inventory & Batches List */}
      <div className="space-y-3">
        {rows.length === 0 ? (
          <div className="ps-card p-10 text-center space-y-2">
            <Boxes className="w-7 h-7 text-slate-400 mx-auto" />
            <div className="text-sm font-extrabold text-ps-navy">
              لا توجد أصناف مطابقة للفلتر أو البحث الحالي
            </div>
            <p className="text-xs text-ps-muted">
              جرّب تغيير الفلتر بالأعلى أو أضف صنفاً جديداً للمخزن.
            </p>
          </div>
        ) : (
          rows.map(({ product, inspection, isLowStock }) => (
            <div key={product.id} className="ps-card p-4 space-y-3.5">
              <div className="flex flex-col sm:flex-row sm:items-start justify-between gap-3">
                <div className="space-y-1 min-w-0">
                  <div className="flex items-center gap-2 flex-wrap">
                    <h3 className="font-extrabold text-base text-ps-navy leading-snug">
                      {product.name}
                    </h3>
                    {isLowStock && (
                      <span className="px-2 py-0.5 rounded-md bg-amber-100 text-amber-950 border border-amber-200 text-[11px] font-extrabold ps-num">
                        ناقص (حد الطلب {product.reorderLevelBoxes} علب)
                      </span>
                    )}
                    {inspection.hasMultiplePrices && (
                      <span className="inline-flex items-center gap-1 px-2 py-0.5 rounded-md bg-amber-50 text-amber-950 border border-amber-300 text-[11px] font-extrabold ps-num">
                        <AlertTriangle className="w-3 h-3 text-amber-700 shrink-0" />
                        <span>تسعيرتان: {inspection.distinctSalePrices.join(' / ')} ج</span>
                      </span>
                    )}
                  </div>
                  <p className="text-xs text-ps-muted font-medium leading-relaxed">
                    {product.activeIngredient || 'بدون مادة فعالة'}
                    {product.manufacturer ? ` • ${product.manufacturer}` : ''} • باركود:{' '}
                    <span className="ps-code text-slate-700">{product.barcode || '—'}</span> •
                    العلبة = {product.stripsPerBox} شريط × {product.piecesPerStrip} قرص
                  </p>
                </div>

                <div className="flex items-center justify-between sm:justify-end gap-2 pt-2 sm:pt-0 border-t sm:border-t-0 border-slate-100 shrink-0">
                  <div className="text-right sm:text-left ps-num ml-1">
                    <div className="text-[11px] text-ps-muted font-bold">الرصيد الصالح للبيع</div>
                    <div className="text-sm sm:text-base font-black text-brand-800">
                      {formatStockArabic(product, inspection.totalSellableBaseUnits)}
                    </div>
                  </div>
                  {canAddStock && (
                    <button
                      type="button"
                      onClick={() => openExistingProductStockEntry(product)}
                      className="min-h-[38px] px-2.5 py-2 rounded-xl bg-brand-50 hover:bg-brand-100 border border-brand-200 text-brand-900 text-xs font-extrabold inline-flex items-center gap-1.5 transition-colors"
                      title="إضافة رصيد لهذا الصنف"
                    >
                      <PackagePlus className="w-3.5 h-3.5 text-brand-700" />
                      <span>+ رصيد</span>
                    </button>
                  )}
                  {canEditCatalog && (
                    <button
                      type="button"
                      onClick={() => {
                        setRecognizedExistingProduct(null);
                        setSuggestedCatalogPrice(null);
                        setCatalogFilledNotice(null);
                        setPharmacistEditedFields(new Set());
                        setEditingProduct(product);
                      }}
                      className="min-h-[38px] px-2.5 py-2 rounded-xl bg-ps-recessed hover:bg-slate-200/70 border border-ps-border text-slate-700 text-xs font-bold inline-flex items-center gap-1.5 transition-colors"
                      title="تعديل بيانات الصنف"
                    >
                      <Edit3 className="w-3.5 h-3.5" />
                      <span className="sm:hidden">تعديل</span>
                    </button>
                  )}
                </div>
              </div>

              {/* Active & Expired Batches Grid with 1-Tap Stocktaking */}
              <div className="grid grid-cols-1 md:grid-cols-2 gap-2.5 pt-2.5 border-t border-slate-100">
                {[...inspection.sellableBatches, ...inspection.expiredBatches].map((b) => {
                  const days = daysUntilExpiry(b.expiryDate);
                  const expired = days < 0;
                  const near = !expired && days <= 90;

                  return (
                    <div
                      key={b.id}
                      className={`px-3.5 py-2.5 rounded-xl border flex items-center justify-between gap-2.5 text-xs ${
                        expired
                          ? 'bg-red-50/80 border-red-200 text-red-950'
                          : near
                            ? 'bg-amber-50/80 border-amber-200 text-amber-950'
                            : 'bg-ps-recessed border-ps-border text-ps-navy'
                      }`}
                    >
                      <div className="space-y-1 min-w-0 ps-num">
                        <div className="font-extrabold flex items-center gap-1.5 flex-wrap">
                          <span>
                            تشغيلة <span className="ps-code">{b.batchNumber}</span>
                          </span>
                          {expired && (
                            <span className="inline-flex items-center gap-1 text-[10px] bg-red-600 text-white px-1.5 py-0.5 rounded font-extrabold">
                              <Ban className="w-2.5 h-2.5" />
                              <span>منتهي</span>
                            </span>
                          )}
                          {near && (
                            <span className="inline-flex items-center gap-1 text-[10px] bg-amber-500 text-ps-dark px-1.5 py-0.5 rounded font-black">
                              <AlertTriangle className="w-2.5 h-2.5" />
                              <span>باقي {days} يوم</span>
                            </span>
                          )}
                        </div>
                        <div className="text-[11px] text-slate-600 font-semibold">
                          صلاحية: <span className="ps-code">{b.expiryDate}</span> • بيع:{' '}
                          <strong className="text-ps-navy">{b.salePricePerBox} ج</strong>
                          {canSeeCost ? ` • تكلفة: ${b.netCostPerBox} ج` : ''}
                        </div>
                        <div className="font-black text-brand-900">
                          الكمية: {formatStockArabic(product, b.quantityBaseUnits)}
                        </div>
                      </div>

                      {canAdjustInventory && (
                        <button
                          type="button"
                          onClick={() => {
                            const basePerBox = getBaseUnitsPerBox(product);
                            const boxes = Math.floor(b.quantityBaseUnits / basePerBox);
                            const remStrips =
                              product.stripsPerBox > 1
                                ? Math.floor(
                                    (b.quantityBaseUnits % basePerBox) / product.piecesPerStrip
                                  )
                                : 0;
                            setAdjBoxes(String(boxes));
                            setAdjStrips(String(remStrips));
                            setAdjReason(expired ? 'EXPIRED_WRITE_OFF' : 'STOCKTAKE');
                            setAdjustTarget({ product, batch: b });
                          }}
                          className="min-h-[36px] px-3 py-1.5 rounded-lg bg-white hover:bg-brand-600 hover:text-white hover:border-brand-600 border border-slate-300 text-ps-navy font-extrabold flex items-center gap-1.5 shrink-0 transition-colors"
                        >
                          <ClipboardCheck className="w-3.5 h-3.5" />
                          <span>جرد</span>
                        </button>
                      )}
                    </div>
                  );
                })}

                {inspection.sellableBatches.length === 0 &&
                  inspection.expiredBatches.length === 0 && (
                    <div className="text-xs text-ps-muted font-medium py-1">
                      لا توجد تشغيلات برصيد حالياً — اضغط «+ رصيد» أو أضف عبر «فواتير المشتريات».
                    </div>
                  )}
              </div>
            </div>
          ))
        )}
      </div>

      {/* Top-Level Camera Scanner Modal */}
      <CameraScannerModal
        isOpen={scannerOpen}
        onClose={() => setScannerOpen(false)}
        onDetected={(code) => {
          const parsed = parseScannedBarcode(code);
          const found = products.find(
            (p) =>
              p.barcode &&
              (p.barcode === code.trim() || parsed.candidateBarcodes.includes(p.barcode))
          );
          if (found) {
            setSearch(found.barcode);
            openExistingProductStockEntry(found, null, parsed);
            showToast(`تم التعرف على "${found.name}" المسجل بصيدليتك.`, 'info');
          } else {
            openNewProductModal(code.trim());
            showToast('جاري البحث الذكي عن الباركود لتعبئة بيانات الدواء...', 'info');
          }
        }}
      />

      {/* Add / Edit Product & Smart Medicine Entry Modal */}
      {editingProduct && activePharmacy && (
        <div
          role="dialog"
          aria-modal="true"
          aria-labelledby="edit-product-title"
          className="ps-modal-backdrop fixed inset-0 z-50 bg-ps-dark/75 backdrop-blur-[2px] flex items-end sm:items-center justify-center p-0 sm:p-4"
        >
          <div className="ps-modal-panel bg-white w-full sm:max-w-lg rounded-t-2xl sm:rounded-2xl p-5 safe-sheet-bottom sm:pb-5 shadow-ps-modal border border-ps-border space-y-4 max-h-[92vh] overflow-y-auto">
            <div className="flex items-center justify-between pb-3 border-b border-ps-border">
              <h3 id="edit-product-title" className="font-extrabold text-base text-ps-navy">
                {recognizedExistingProduct
                  ? 'إضافة رصيد لصنف مسجل بالصيدلية'
                  : editingProduct.id
                    ? 'تعديل بيانات الدواء'
                    : 'إضافة دواء / صنف جديد'}
              </h3>
              <button
                type="button"
                onClick={closeProductModal}
                aria-label="إغلاق"
                className="w-8 h-8 rounded-lg bg-slate-100 hover:bg-slate-200 text-slate-600 flex items-center justify-center"
              >
                <X className="w-4 h-4" />
              </button>
            </div>

            {/* Unified Instant Medicine Search at the beginning of the medicine entry experience */}
            {(!editingProduct.id || recognizedExistingProduct) && (
              <SmartMedicineLookupBar
                pharmacyId={activePharmacy.id}
                pharmacyProducts={products}
                initialBarcodeOrQuery={initialLookupSeed}
                onSelectSuggestion={handleSelectSmartSuggestion}
                onContinueManualEntry={handleContinueManualEntry}
                onOpenCameraScanner={() => setModalScannerOpen(true)}
              />
            )}

            {/* SCENARIO B: Existing Medicine Recognized — Prevent Duplicate & Offer Existing Stock Workflow */}
            {recognizedExistingProduct ? (
              <form onSubmit={handleAddStockForExistingProduct} className="space-y-3.5 text-xs">
                <div className="bg-emerald-50/90 border border-emerald-200 rounded-xl p-3.5 space-y-2">
                  <div className="flex items-start justify-between gap-2">
                    <div className="flex items-center gap-1.5 font-extrabold text-emerald-950 text-sm">
                      <CheckCircle2 className="w-4 h-4 text-emerald-700 shrink-0" />
                      <span>هذا الدواء مسجل بالفعل في مخزن صيدليتك</span>
                    </div>
                  </div>

                  <div className="font-extrabold text-ps-navy text-sm">
                    {recognizedExistingProduct.product.name}
                  </div>

                  <div className="flex flex-wrap items-center gap-x-3 gap-y-1 text-[11px] text-slate-700 font-bold ps-num">
                    <span>
                      سعر البيع المحفوظ:{' '}
                      <strong className="text-emerald-900">
                        {recognizedExistingProduct.product.defaultBoxSalePrice} ج.م
                      </strong>
                    </span>
                    <span>•</span>
                    <span>
                      الرصيد الحالي:{' '}
                      <strong className="text-brand-800">
                        {recognizedInspection
                          ? formatStockArabic(
                              recognizedExistingProduct.product,
                              recognizedInspection.totalSellableBaseUnits
                            )
                          : '0'}
                      </strong>
                    </span>
                    {recognizedExistingProduct.product.barcode && (
                      <>
                        <span>•</span>
                        <span className="ps-code">
                          {recognizedExistingProduct.product.barcode}
                        </span>
                      </>
                    )}
                  </div>

                  {recognizedExistingProduct.catalogRefPrice !== null &&
                    Math.abs(
                      recognizedExistingProduct.catalogRefPrice -
                        recognizedExistingProduct.product.defaultBoxSalePrice
                    ) >= 0.25 && (
                      <div className="text-[11px] bg-amber-50 border border-amber-200 text-amber-950 rounded-lg px-2.5 py-1.5 font-bold ps-num">
                        ملاحظة مرجعية: السعر الاسترشادي في الدليل (
                        {recognizedExistingProduct.catalogRefPrice} ج.م) يختلف عن سعرك المحفوظ (
                        {recognizedExistingProduct.product.defaultBoxSalePrice} ج.م) — لم يتم تغيير
                        سعرك تلقائياً.
                      </div>
                    )}

                  <div className="flex flex-wrap gap-2 pt-1">
                    <button
                      type="button"
                      onClick={() => {
                        const prodToEdit = recognizedExistingProduct.product;
                        setRecognizedExistingProduct(null);
                        setSuggestedCatalogPrice(recognizedExistingProduct.catalogRefPrice);
                        setEditingProduct({ ...prodToEdit });
                      }}
                      className="px-2.5 py-1.5 rounded-lg bg-white hover:bg-slate-100 border border-emerald-300 text-ps-navy font-extrabold inline-flex items-center gap-1 transition-colors"
                    >
                      <Edit3 className="w-3.5 h-3.5 text-brand-700" />
                      <span>تعديل بيانات الصنف المحفوظة</span>
                    </button>

                    <button
                      type="button"
                      onClick={() => {
                        closeProductModal();
                        setActiveTab('purchases');
                      }}
                      className="px-2.5 py-1.5 rounded-lg bg-white hover:bg-slate-100 border border-emerald-300 text-ps-navy font-extrabold inline-flex items-center gap-1 transition-colors"
                    >
                      <Truck className="w-3.5 h-3.5 text-brand-700" />
                      <span>تسجيل في فاتورة مشتريات مورد</span>
                    </button>
                  </div>
                </div>

                <div className="bg-brand-50/70 border border-brand-100 rounded-xl p-3.5 space-y-2.5">
                  <div className="font-extrabold text-brand-950">
                    إضافة كمية جديدة للمخزون (دون تكرار الصنف):
                  </div>
                  <div className="grid grid-cols-1 sm:grid-cols-3 gap-2.5">
                    <div>
                      <label className="block text-[11px] font-extrabold text-slate-700 mb-1">
                        عدد العلب الحالية (المضافة)
                      </label>
                      <input
                        type="number"
                        min={1}
                        required
                        value={addStockBoxes}
                        onChange={(e) => setAddStockBoxes(e.target.value)}
                        className="ps-input bg-white min-h-[38px] py-1.5 font-black ps-num"
                      />
                    </div>
                    <div>
                      <label className="block text-[11px] font-extrabold text-slate-700 mb-1">
                        صافي تكلفة العلبة
                      </label>
                      <input
                        type="number"
                        min={0}
                        step="0.25"
                        value={addStockNetCost}
                        onChange={(e) => setAddStockNetCost(e.target.value)}
                        placeholder="اختياري"
                        className="ps-input bg-white min-h-[38px] py-1.5 font-bold ps-num"
                      />
                    </div>
                    <div>
                      <label className="block text-[11px] font-extrabold text-slate-700 mb-1">
                        الصلاحية
                      </label>
                      <input
                        type="date"
                        required
                        dir="ltr"
                        value={addStockExpiry}
                        onChange={(e) => setAddStockExpiry(e.target.value)}
                        className="ps-input bg-white min-h-[38px] py-1.5 px-2 font-bold ps-num text-center"
                      />
                    </div>
                  </div>
                </div>

                <button type="submit" className="ps-btn-primary w-full py-3.5 font-extrabold">
                  <PackagePlus className="w-4 h-4 shrink-0" />
                  <span>إضافة الرصيد للمخزون الحالي</span>
                </button>
              </form>
            ) : (
              /* SCENARIO A (New Medicine) & Existing Medicine Edit Form — Preserving ALL 12 MVP Fields */
              <form onSubmit={handleSaveProduct} className="space-y-4">
                {catalogFilledNotice && (
                  <div className="rounded-xl bg-teal-50/80 border border-teal-200 px-3 py-2 text-[11px] text-teal-950 space-y-0.5">
                    <div className="font-extrabold flex items-center gap-1.5">
                      <Sparkles className="w-3.5 h-3.5 text-brand-600 shrink-0" />
                      <span>تم تعبئة بيانات الدواء الأساسية من الدليل الدوائي الموثق</span>
                    </div>
                    {!catalogFilledNotice.packageReliable && (
                      <div className="text-amber-900 font-bold">
                        يرجى مراجعة وتأكيد «عدد الشرائط في العلبة» و«عدد الأقراص في الشريط» لهذه
                        العبوة.
                      </div>
                    )}
                  </div>
                )}

                <div className="grid grid-cols-1 sm:grid-cols-2 gap-3 text-xs">
                  <div className="sm:col-span-2">
                    <label className="block font-extrabold text-slate-700 mb-1">
                      اسم الدواء التجاري
                    </label>
                    <input
                      type="text"
                      required
                      value={editingProduct.name ?? ''}
                      onChange={(e) => {
                        markFieldEditedByPharmacist('name');
                        setEditingProduct({ ...editingProduct, name: e.target.value });
                      }}
                      placeholder="مثال: بنادول أدفانس - Panadol Advance"
                      className="ps-input font-bold"
                    />
                  </div>

                  <div>
                    <label className="block font-extrabold text-slate-700 mb-1">
                      المادة الفعالة
                    </label>
                    <input
                      type="text"
                      value={editingProduct.activeIngredient ?? ''}
                      onChange={(e) => {
                        markFieldEditedByPharmacist('activeIngredient');
                        setEditingProduct({ ...editingProduct, activeIngredient: e.target.value });
                      }}
                      placeholder="Paracetamol 500mg"
                      className="ps-input"
                    />
                  </div>

                  <div>
                    <label className="block font-extrabold text-slate-700 mb-1">رقم الباركود</label>
                    <input
                      type="text"
                      dir="ltr"
                      value={editingProduct.barcode ?? ''}
                      onChange={(e) => {
                        markFieldEditedByPharmacist('barcode');
                        setEditingProduct({ ...editingProduct, barcode: e.target.value });
                      }}
                      placeholder="622xxxxxxxxxx"
                      className="ps-input ps-code text-right"
                    />
                  </div>

                  <div>
                    <label className="block font-extrabold text-slate-700 mb-1">
                      سعر بيع العلبة للجمهور (ج.م)
                    </label>
                    <input
                      type="number"
                      step="0.25"
                      min={0.5}
                      required
                      value={
                        editingProduct.defaultBoxSalePrice !== undefined
                          ? editingProduct.defaultBoxSalePrice
                          : ''
                      }
                      onChange={(e) => {
                        markFieldEditedByPharmacist('defaultBoxSalePrice');
                        setEditingProduct({
                          ...editingProduct,
                          defaultBoxSalePrice:
                            e.target.value === '' ? undefined : Number(e.target.value),
                        });
                      }}
                      placeholder="أدخل سعر البيع"
                      className="ps-input font-black ps-num"
                    />
                    {/* Suggested Reference Selling Price — Clearly labeled as suggestion requiring pharmacist confirmation */}
                    {suggestedCatalogPrice !== null &&
                      suggestedCatalogPrice > 0 &&
                      editingProduct.defaultBoxSalePrice !== suggestedCatalogPrice && (
                        <button
                          type="button"
                          onClick={() => {
                            markFieldEditedByPharmacist('defaultBoxSalePrice');
                            setEditingProduct({
                              ...editingProduct,
                              defaultBoxSalePrice: suggestedCatalogPrice,
                            });
                          }}
                          className="mt-1.5 w-full px-2.5 py-1.5 rounded-lg bg-amber-50 hover:bg-amber-100 border border-amber-300 text-amber-950 text-[11px] font-extrabold flex items-center justify-between gap-1.5 ps-num transition-colors"
                        >
                          <span>سعر مقترح بالدليل: {suggestedCatalogPrice} ج.م</span>
                          <span className="inline-flex items-center gap-0.5 text-brand-800 underline">
                            <Check className="w-3 h-3" />
                            <span>اعتماد</span>
                          </span>
                        </button>
                      )}
                  </div>

                  <div>
                    <label className="block font-extrabold text-slate-700 mb-1">
                      حد إعادة الطلب (تنبيه النواقص)
                    </label>
                    <input
                      type="number"
                      min={0}
                      value={editingProduct.reorderLevelBoxes ?? 3}
                      onChange={(e) => {
                        markFieldEditedByPharmacist('reorderLevelBoxes');
                        setEditingProduct({
                          ...editingProduct,
                          reorderLevelBoxes: Number(e.target.value),
                        });
                      }}
                      className="ps-input font-bold ps-num"
                    />
                  </div>

                  {/* Unit Fractioning Setup */}
                  <div>
                    <label className="block font-extrabold text-slate-700 mb-1">
                      عدد الشرائط في العلبة
                    </label>
                    <input
                      type="number"
                      min={1}
                      value={editingProduct.stripsPerBox ?? 1}
                      onChange={(e) => {
                        markFieldEditedByPharmacist('stripsPerBox');
                        const v = Math.max(1, Number(e.target.value || 1));
                        setEditingProduct({
                          ...editingProduct,
                          stripsPerBox: v,
                          allowStripSale: pharmacistEditedFields.has('allowStripSale')
                            ? Boolean(editingProduct.allowStripSale) && v > 1
                            : v > 1,
                        });
                      }}
                      className="ps-input font-bold ps-num"
                    />
                  </div>

                  <div>
                    <label className="block font-extrabold text-slate-700 mb-1">
                      عدد الأقراص في الشريط
                    </label>
                    <input
                      type="number"
                      min={1}
                      value={editingProduct.piecesPerStrip ?? 1}
                      onChange={(e) => {
                        markFieldEditedByPharmacist('piecesPerStrip');
                        setEditingProduct({
                          ...editingProduct,
                          piecesPerStrip: Math.max(1, Number(e.target.value || 1)),
                        });
                      }}
                      className="ps-input font-bold ps-num"
                    />
                  </div>

                  <div className="sm:col-span-2 flex flex-wrap gap-4 pt-1">
                    <label className="flex items-center gap-2 font-extrabold text-slate-700 cursor-pointer">
                      <input
                        type="checkbox"
                        checked={Boolean(editingProduct.allowStripSale)}
                        onChange={(e) => {
                          markFieldEditedByPharmacist('allowStripSale');
                          setEditingProduct({
                            ...editingProduct,
                            allowStripSale: e.target.checked,
                          });
                        }}
                        className="w-4 h-4 accent-brand-600"
                      />
                      <span>السماح ببيع الشريط</span>
                    </label>
                    <label className="flex items-center gap-2 font-extrabold text-slate-700 cursor-pointer">
                      <input
                        type="checkbox"
                        checked={Boolean(editingProduct.allowPieceSale)}
                        onChange={(e) => {
                          markFieldEditedByPharmacist('allowPieceSale');
                          setEditingProduct({
                            ...editingProduct,
                            allowPieceSale: e.target.checked,
                          });
                        }}
                        className="w-4 h-4 accent-brand-600"
                      />
                      <span>السماح ببيع القرص/القطعة</span>
                    </label>
                  </div>

                  {/* Optional Opening Stock on Creation */}
                  {!editingProduct.id && (
                    <div className="sm:col-span-2 bg-brand-50/70 border border-brand-100 rounded-xl p-3.5 space-y-2.5">
                      <div className="font-extrabold text-brand-950">
                        رصيد افتتاحي سريع على الرف (اختياري):
                      </div>
                      <div className="grid grid-cols-1 sm:grid-cols-3 gap-2.5">
                        <div>
                          <label className="block text-[11px] font-extrabold text-slate-700 mb-1">
                            عدد العلب الحالية
                          </label>
                          <input
                            type="number"
                            min={0}
                            value={openingBoxes}
                            onChange={(e) => {
                              markFieldEditedByPharmacist('openingBoxes');
                              setOpeningBoxes(e.target.value);
                            }}
                            className="ps-input bg-white min-h-[38px] py-1.5 font-bold ps-num"
                          />
                        </div>
                        <div>
                          <label className="block text-[11px] font-extrabold text-slate-700 mb-1">
                            صافي تكلفة العلبة
                          </label>
                          <input
                            type="number"
                            min={0}
                            step="0.25"
                            value={openingNetCost}
                            onChange={(e) => {
                              markFieldEditedByPharmacist('openingNetCost');
                              setOpeningNetCost(e.target.value);
                            }}
                            placeholder="تكلفة الشراء"
                            className="ps-input bg-white min-h-[38px] py-1.5 font-bold ps-num"
                          />
                        </div>
                        <div>
                          <label className="block text-[11px] font-extrabold text-slate-700 mb-1">
                            الصلاحية
                          </label>
                          <input
                            type="date"
                            dir="ltr"
                            value={openingExpiry}
                            onChange={(e) => {
                              markFieldEditedByPharmacist('openingExpiry');
                              setOpeningExpiry(e.target.value);
                            }}
                            className="ps-input bg-white min-h-[38px] py-1.5 px-2 font-bold ps-num text-center"
                          />
                        </div>
                      </div>
                    </div>
                  )}
                </div>

                <button type="submit" className="ps-btn-primary w-full py-3.5 font-extrabold">
                  حفظ الصنف
                </button>
              </form>
            )}
          </div>
        </div>
      )}

      {/* In-Modal Camera Scanner for Direct Barcode Lookup inside Medicine Form */}
      <CameraScannerModal
        isOpen={modalScannerOpen}
        onClose={() => setModalScannerOpen(false)}
        title="مسح باركود العلبة لتعبئة بيانات الدواء"
        onDetected={(code) => {
          setInitialLookupSeed(code.trim());
        }}
      />

      {/* Quick Stocktaking (الجرد الفعلي والتسويات) Modal */}
      {adjustTarget && (
        <div
          role="dialog"
          aria-modal="true"
          aria-labelledby="stocktake-modal-title"
          className="ps-modal-backdrop fixed inset-0 z-50 bg-ps-dark/75 backdrop-blur-[2px] flex items-end sm:items-center justify-center p-0 sm:p-4"
        >
          <form
            onSubmit={handleConfirmAdjustment}
            className="ps-modal-panel bg-white w-full sm:max-w-sm rounded-t-2xl sm:rounded-2xl p-5 safe-sheet-bottom sm:pb-5 shadow-ps-modal border border-ps-border space-y-3.5"
          >
            <div className="flex items-center justify-between pb-3 border-b border-ps-border">
              <h3
                id="stocktake-modal-title"
                className="font-extrabold text-base text-ps-navy truncate"
              >
                جرد وتسوية: {adjustTarget.product.name}
              </h3>
              <button
                type="button"
                onClick={() => setAdjustTarget(null)}
                aria-label="إغلاق"
                className="w-8 h-8 rounded-lg bg-slate-100 hover:bg-slate-200 text-slate-600 flex items-center justify-center shrink-0"
              >
                <X className="w-4 h-4" />
              </button>
            </div>

            <div className="text-xs text-slate-600 bg-ps-recessed border border-ps-border rounded-xl p-2.5 ps-num">
              تشغيلة{' '}
              <span className="ps-code font-bold text-ps-navy">
                {adjustTarget.batch.batchNumber}
              </span>{' '}
              • الرصيد المسجل:{' '}
              <strong className="text-brand-800">
                {formatStockArabic(adjustTarget.product, adjustTarget.batch.quantityBaseUnits)}
              </strong>
            </div>

            <div className="grid grid-cols-2 gap-2.5 text-xs">
              <div className={adjustTarget.product.stripsPerBox > 1 ? '' : 'col-span-2'}>
                <label className="block font-extrabold text-slate-700 mb-1">
                  العلب الفعلية على الرف
                </label>
                <input
                  type="number"
                  min={0}
                  value={adjBoxes}
                  onChange={(e) => setAdjBoxes(e.target.value)}
                  className="ps-input font-black text-base text-center ps-num"
                />
              </div>
              {adjustTarget.product.stripsPerBox > 1 && (
                <div>
                  <label className="block font-extrabold text-slate-700 mb-1">
                    شرائط مفردة إضافية
                  </label>
                  <input
                    type="number"
                    min={0}
                    max={adjustTarget.product.stripsPerBox - 1}
                    value={adjStrips}
                    onChange={(e) => setAdjStrips(e.target.value)}
                    className="ps-input font-black text-base text-center ps-num"
                  />
                </div>
              )}
            </div>

            <div>
              <label className="block text-xs font-extrabold text-slate-700 mb-1">
                سبب التسوية
              </label>
              <select
                value={adjReason}
                onChange={(e) => setAdjReason(e.target.value as AdjustmentReason)}
                className="ps-select text-xs"
              >
                <option value="STOCKTAKE">مطابقة جرد فعلي (عجز / زيادة)</option>
                <option value="DAMAGED">تالف / كسر عبوة</option>
                <option value="EXPIRED_WRITE_OFF">عزل وتجنيب منتهي الصلاحية</option>
              </select>
            </div>

            <button type="submit" className="ps-btn-primary w-full py-3 font-extrabold">
              اعتماد الجرد الفعلي
            </button>
          </form>
        </div>
      )}
    </div>
  );
};
