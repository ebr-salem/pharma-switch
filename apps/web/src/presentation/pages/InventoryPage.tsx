import React, { useCallback, useMemo, useRef, useState } from 'react';
import { useLiveQuery } from 'dexie-react-hooks';
import {
  AlertTriangle,
  Ban,
  Boxes,
  Camera,
  Check,
  CheckCircle2,
  ChevronDown,
  ChevronUp,
  ClipboardCheck,
  Edit3,
  PackagePlus,
  Plus,
  Truck,
} from 'lucide-react';
import {
  baseUnitsToEquivalentBoxes,
  buildSearchableViewForPharmacyProduct,
  computeSupplierIntelligenceReport,
  daysUntilExpiry,
  formatStockArabic,
  getBaseUnitsPerBox,
  hasAnyPermission,
  hasPermission,
  inspectProductBatches,
  parseScannedBarcode,
  roundMoney,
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
import { CopyBarcodeChip } from '../components/CopyBarcodeChip';
import { SmartMedicineLookupBar } from '../components/SmartMedicineLookupBar';
import { BidiText } from '../components/BidiText';
import { IconActionButton } from '../components/ActionControls';
import {
  Badge,
  Button,
  DateField,
  EmptyState,
  Modal,
  NumericInput,
  SearchInput,
  SectionHeader,
  SegmentedTabs,
  SelectField,
  Switch,
  TextField,
} from '../components/ui';
import { useApp, useSectionJumpTarget } from '../context/AppContext';
import { formatMoney, formatStockForLocale, t } from '../i18n/teamTranslations';

type FilterMode = 'ALL' | 'LOW_STOCK' | 'NEAR_EXPIRY' | 'EXPIRED' | 'MULTI_PRICE';

function defaultOneYearAheadIso(): string {
  const d = new Date();
  d.setUTCFullYear(d.getUTCFullYear() + 1);
  return d.toISOString().slice(0, 10);
}

export const InventoryPage: React.FC = () => {
  const { activePharmacy, activeUser, jumpToSection, showToast, locale } = useApp();
  const inventoryListRef = useRef<HTMLDivElement | null>(null);
  useSectionJumpTarget('inventory-alerts-section', inventoryListRef);
  const currencyLabel = t(locale, 'ج.م', 'EGP');
  const currencyShort = t(locale, 'ج', 'EGP');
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

  // Add/Edit Product Modal (Preserves ALL 12 MVP Medicine & Initial Stock fields)
  const [editingProduct, setEditingProduct] = useState<Partial<Product> | null>(null);
  const [initialLookupSeed, setInitialLookupSeed] = useState('');
  const [showOpeningStock, setShowOpeningStock] = useState(false);
  const [openingBoxes, setOpeningBoxes] = useState('0');
  const [openingExpiry, setOpeningExpiry] = useState(defaultOneYearAheadIso);
  const [openingNetCost, setOpeningNetCost] = useState('');
  const [openingBatchNumber, setOpeningBatchNumber] = useState('');
  const [openingSupplierId, setOpeningSupplierId] = useState('');

  // Field Ownership & Catalog Provenance State
  const [pharmacistEditedFields, setPharmacistEditedFields] = useState<Set<string>>(
    () => new Set()
  );
  const [suggestedCatalogPrice, setSuggestedCatalogPrice] = useState<number | null>(null);
  const [catalogFilledNotice, setCatalogFilledNotice] = useState<{
    sourceLabel: string;
    packageReliable: boolean;
  } | null>(null);

  // Scenario B: Recognized Existing Pharmacy Product
  const [recognizedExistingProduct, setRecognizedExistingProduct] = useState<{
    product: Product;
    catalogRefPrice: number | null;
  } | null>(null);
  const [addStockBoxes, setAddStockBoxes] = useState('1');
  const [addStockNetCost, setAddStockNetCost] = useState('');
  const [addStockExpiry, setAddStockExpiry] = useState(defaultOneYearAheadIso);
  const [addStockBatchNum, setAddStockBatchNum] = useState('');
  const [addStockSupplierId, setAddStockSupplierId] = useState('');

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

  const suppliers =
    useLiveQuery(async () => {
      if (!activePharmacy) return [];
      return localDb.suppliers.where('pharmacyId').equals(activePharmacy.id).toArray();
    }, [activePharmacy?.id]) ?? [];

  const purchases =
    useLiveQuery(async () => {
      if (!activePharmacy) return [];
      return localDb.purchases.where('pharmacyId').equals(activePharmacy.id).toArray();
    }, [activePharmacy?.id]) ?? [];

  const supplierById = useMemo(() => new Map(suppliers.map((s) => [s.id, s])), [suppliers]);

  const supplierIntel = useMemo(
    () =>
      computeSupplierIntelligenceReport({
        suppliers,
        products,
        batches,
        purchases,
      }),
    [suppliers, products, batches, purchases]
  );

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
    setOpeningSupplierId('');
    setShowOpeningStock(Boolean(parsed.expiryDate || parsed.batchNumber));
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
      setAddStockSupplierId('');
      setEditingProduct((prev) => prev ?? { ...product });
    },
    [batches]
  );

  const handleSelectSmartSuggestion = useCallback(
    (result: UnifiedMedicineSearchResult, parsedScan?: ParsedBarcodeResult) => {
      if (result.existingProduct) {
        openExistingProductStockEntry(
          result.existingProduct,
          result.suggestedPublicPrice,
          parsedScan
        );
        return;
      }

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

      if (parsedScan?.expiryDate && !pharmacistEditedFields.has('openingExpiry')) {
        setOpeningExpiry(parsedScan.expiryDate);
        setShowOpeningStock(true);
      }
      if (parsedScan?.batchNumber) {
        setOpeningBatchNumber(parsedScan.batchNumber);
        setShowOpeningStock(true);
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
        setShowOpeningStock(true);
      }
      if (parsedBarcode.batchNumber) {
        setOpeningBatchNumber(parsedBarcode.batchNumber);
        setShowOpeningStock(true);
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
    setShowOpeningStock(false);
  };

  const handleSaveProduct = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!activePharmacy || !activeUser || !editingProduct) return;

    const cleanBc = (editingProduct.barcode ?? '').trim();
    if (!editingProduct.id && cleanBc) {
      const existingByBc = products.find((p) => p.barcode.trim() === cleanBc);
      if (existingByBc) {
        openExistingProductStockEntry(existingByBc, suggestedCatalogPrice);
        showToast(
          t(
            locale,
            `هذا الباركود مسجل بالفعل للصنف "${existingByBc.name}" — يمكنك إضافة رصيد له مباشرة.`,
            `This barcode belongs to "${existingByBc.name}" — add stock directly below.`
          ),
          'info'
        );
        return;
      }
    }

    const sellingPrice = Number(editingProduct.defaultBoxSalePrice ?? 0);
    if (!Number.isFinite(sellingPrice) || sellingPrice < 0.5) {
      showToast(
        t(locale, 'يرجى إدخال سعر بيع العلبة للجمهور.', 'Please enter the box selling price.'),
        'error'
      );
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
                supplierId: openingSupplierId || undefined,
              }
            : undefined,
      });
      closeProductModal();
      showToast(t(locale, 'تم حفظ بيانات الصنف بنجاح', 'Medicine saved successfully'), 'success');
    } catch (err) {
      showToast(err instanceof Error ? err.message : t(locale, 'تعذر حفظ الصنف', 'Save failed'), 'error');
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
        supplierId: addStockSupplierId || undefined,
      });

      closeProductModal();
      showToast(
        t(
          locale,
          `تمت إضافة ${boxesNum} علبة لرصيد "${recognizedExistingProduct.product.name}" (تشغيلة ${batch.batchNumber})`,
          `Added ${boxesNum} boxes to "${recognizedExistingProduct.product.name}" (${batch.batchNumber})`
        ),
        'success'
      );
    } catch (err) {
      showToast(err instanceof Error ? err.message : t(locale, 'تعذر إضافة الرصيد', 'Failed to add stock'), 'error');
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
      showToast(
        t(locale, 'تمت تسوية الجرد وحفظ العملية في سجل المراجعة', 'Stocktake saved to audit log'),
        'success'
      );
    } catch (err) {
      showToast(err instanceof Error ? err.message : t(locale, 'تعذر حفظ الجرد', 'Stocktake failed'), 'error');
    }
  };

  const recognizedInspection = useMemo(() => {
    if (!recognizedExistingProduct) return null;
    const pBatches = batches.filter((b) => b.productId === recognizedExistingProduct.product.id);
    return inspectProductBatches(pBatches);
  }, [recognizedExistingProduct, batches]);

  return (
    <div className="px-3 py-4 sm:px-5 sm:py-6 max-w-6xl mx-auto space-y-5">
      <SectionHeader
        as="h2"
        size="page"
        title={t(locale, 'المخزون والجرد', 'Inventory & Stock')}
        subtitle={t(
          locale,
          'إدارة الأصناف والتشغيلات ومتابعة النواقص والصلاحيات',
          'Manage medicines, batches, low-stock alerts, and expiry dates'
        )}
        actions={
          <div className="flex items-center gap-2">
            <Button
              variant="secondary"
              size="md"
              onClick={() => setScannerOpen(true)}
              icon={<Camera className="w-4 h-4 text-ink-secondary" />}
            >
              {t(locale, 'باركود', 'Scan')}
            </Button>
            {canEditCatalog && (
              <Button
                variant="primary"
                size="md"
                onClick={() => openNewProductModal()}
                icon={<Plus className="w-4 h-4" />}
              >
                {t(locale, 'صنف جديد', 'New Medicine')}
              </Button>
            )}
          </div>
        }
      />

      {/* Search + Inline Filter Tabs */}
      <div className="space-y-3">
        <SearchInput
          value={search}
          onValueChange={setSearch}
          clearLabel={t(locale, 'مسح البحث', 'Clear search')}
          placeholder={t(
            locale,
            'بحث بالاسم (عربي/إنجليزي)، المادة الفعالة، أو الباركود...',
            'Search by name, active ingredient, or barcode...'
          )}
        />

        <div ref={inventoryListRef} data-testid="inventory-alerts-section">
          <SegmentedTabs<FilterMode>
            variant="underline"
            ariaLabel={t(locale, 'تصفية المخزون', 'Inventory filters')}
            value={filterMode}
            onChange={setFilterMode}
            options={[
              { id: 'ALL', label: t(locale, 'الكل', 'All'), count: filterCounts.ALL },
              { id: 'LOW_STOCK', label: t(locale, 'نواقص', 'Low Stock'), count: filterCounts.LOW_STOCK },
              { id: 'NEAR_EXPIRY', label: t(locale, 'قريب الانتهاء', 'Near Expiry'), count: filterCounts.NEAR_EXPIRY },
              { id: 'EXPIRED', label: t(locale, 'منتهي', 'Expired'), count: filterCounts.EXPIRED },
              { id: 'MULTI_PRICE', label: t(locale, 'تسعيرتان', 'Dual Price'), count: filterCounts.MULTI_PRICE },
            ]}
          />
        </div>
      </div>

      {/* Unified Ruled Inventory Ledger */}
      <div className="bg-surface border border-border rounded-[10px] overflow-hidden">
        {rows.length === 0 ? (
          <EmptyState
            icon={<Boxes className="w-6 h-6" />}
            title={t(locale, 'لا توجد أصناف مطابقة', 'No medicines match')}
            description={t(
              locale,
              'جرّب تغيير الفلتر بالأعلى أو أضف صنفاً جديداً للمخزن.',
              'Try another filter above or add a new medicine.'
            )}
            action={
              canEditCatalog ? (
                <Button
                  variant="primary"
                  size="sm"
                  icon={<Plus className="w-4 h-4" />}
                  onClick={() => openNewProductModal()}
                >
                  {t(locale, 'إضافة صنف جديد', 'Add Medicine')}
                </Button>
              ) : undefined
            }
          />
        ) : (
          <div className="divide-y divide-border">
            {rows.map(({ product, inspection, isLowStock }) => {
              const allBatches = [...inspection.sellableBatches, ...inspection.expiredBatches];
              return (
                <div key={product.id} className="bg-surface">
                  {/* Product Header Row */}
                  <div className="px-4 sm:px-5 py-4 flex flex-col md:flex-row md:items-center justify-between gap-3">
                    <div className="min-w-0 flex-1 space-y-1">
                      <div className="flex items-center gap-2 flex-wrap">
                        <h3 className="font-semibold text-[15px] text-ink-primary leading-snug">
                          <BidiText text={product.name} />
                        </h3>
                        {isLowStock && (
                          <Badge tone="warning" className="ps-num">
                            {t(locale, `ناقص (حد ${product.reorderLevelBoxes})`, `Low (min ${product.reorderLevelBoxes})`)}
                          </Badge>
                        )}
                        {inspection.hasMultiplePrices && (
                          <Badge tone="warning" icon={<AlertTriangle className="w-3 h-3" />} className="ps-num">
                            {t(locale, 'تسعيرتان:', 'Dual:')} {inspection.distinctSalePrices.join(' / ')} {currencyShort}
                          </Badge>
                        )}
                      </div>

                      <div className="flex flex-wrap items-center gap-x-2.5 gap-y-1 text-xs text-ink-muted">
                        <span className="text-ink-secondary">
                          {product.activeIngredient || t(locale, 'بدون مادة فعالة', 'No active ingredient')}
                        </span>
                        {product.manufacturer && <span>• {product.manufacturer}</span>}
                        {product.barcode && <CopyBarcodeChip barcode={product.barcode} />}
                        <span className="ps-num">
                          {product.stripsPerBox} {t(locale, 'شريط', 'strips')} × {product.piecesPerStrip}{' '}
                          {t(locale, 'قرص', 'pcs')}
                        </span>
                      </div>
                    </div>

                    <div className="flex items-center justify-between md:justify-end gap-4 pt-2 md:pt-0 border-t md:border-t-0 border-border shrink-0">
                      <div className="flex items-baseline gap-4 ps-num">
                        <div className="text-start md:text-end">
                          <div className="text-xs text-ink-muted">{t(locale, 'سعر العلبة', 'Box price')}</div>
                          <div className="text-sm font-semibold text-ink-primary">
                            {formatMoney(
                              inspection.primaryFefoBatch?.salePricePerBox ?? product.defaultBoxSalePrice,
                              locale
                            )}{' '}
                            {currencyShort}
                          </div>
                        </div>

                        <div className="text-start md:text-end">
                          <div className="text-xs text-ink-muted">{t(locale, 'الرصيد الصالح', 'Sellable')}</div>
                          <div className="text-sm font-semibold text-primary">
                            {formatStockForLocale(product, inspection.totalSellableBaseUnits, locale)}
                          </div>
                        </div>
                      </div>

                      <div className="flex items-center gap-1.5 shrink-0">
                        {canAddStock && (
                          <Button
                            variant="secondary"
                            size="sm"
                            icon={<PackagePlus className="w-3.5 h-3.5 text-primary" />}
                            onClick={() => openExistingProductStockEntry(product)}
                          >
                            {t(locale, 'رصيد', 'Stock')}
                          </Button>
                        )}
                        {canEditCatalog && (
                          <IconActionButton
                            label={t(locale, 'تعديل بيانات الصنف', 'Edit medicine')}
                            icon={<Edit3 className="w-4 h-4" />}
                            onClick={() => {
                              setRecognizedExistingProduct(null);
                              setSuggestedCatalogPrice(null);
                              setCatalogFilledNotice(null);
                              setPharmacistEditedFields(new Set());
                              setEditingProduct(product);
                            }}
                          />
                        )}
                      </div>
                    </div>
                  </div>

                  {/* Nested Batch Sub-Rows — Flat Subtle Ledger */}
                  <div className="bg-subtle/55 border-t border-border divide-y divide-border">
                    {allBatches.map((b) => {
                      const days = daysUntilExpiry(b.expiryDate);
                      const expired = days < 0;
                      const near = !expired && days <= 90;

                      return (
                        <div
                          key={b.id}
                          className={`px-4 sm:px-5 py-2.5 flex flex-col sm:flex-row sm:items-center justify-between gap-2 text-xs ${
                            expired
                              ? 'bg-danger-soft/75'
                              : near
                                ? 'bg-warning-soft/75'
                                : ''
                          }`}
                        >
                          <div className="flex flex-wrap items-center gap-2 min-w-0 ps-num">
                            <span className="ps-stamp bg-surface">LOT {b.batchNumber}</span>
                            <span className="ps-stamp bg-surface">EXP {b.expiryDate}</span>
                            {b.supplierId && supplierById.has(b.supplierId) && (
                              <span className="inline-flex items-center gap-1 text-xs text-ink-secondary">
                                <Truck className="w-3.5 h-3.5 text-ink-muted shrink-0" aria-hidden="true" />
                                <span>{supplierById.get(b.supplierId)!.name}</span>
                              </span>
                            )}
                            {expired && (
                              <Badge tone="danger" icon={<Ban className="w-3 h-3" />}>
                                {t(locale, 'منتهي', 'Expired')}
                              </Badge>
                            )}
                            {near && (
                              <Badge tone="warning" icon={<AlertTriangle className="w-3 h-3" />}>
                                {t(locale, `باقي ${days} يوم`, `${days}d left`)}
                              </Badge>
                            )}
                          </div>

                          <div className="flex flex-wrap items-center justify-between sm:justify-end gap-x-4 gap-y-1.5 ps-num shrink-0">
                            <div className="flex flex-wrap items-center gap-x-4 gap-y-1 text-xs text-ink-muted">
                              <span>
                                {t(locale, 'بيع:', 'Sale:')}{' '}
                                <span className="text-ink-primary font-medium">
                                  {formatMoney(b.salePricePerBox, locale)} {currencyShort}
                                </span>
                              </span>
                              {canSeeCost && (
                                <span>
                                  {t(locale, 'تكلفة:', 'Cost:')}{' '}
                                  <span className="text-ink-primary font-medium">
                                    {formatMoney(b.netCostPerBox, locale)} {currencyShort}
                                  </span>
                                </span>
                              )}
                              {canSeeCost && b.salePricePerBox > b.netCostPerBox && (
                                <span>
                                  {t(locale, 'ربح:', 'Profit:')}{' '}
                                  <span className="text-success font-medium">
                                    {formatMoney(roundMoney(b.salePricePerBox - b.netCostPerBox), locale)}{' '}
                                    {currencyShort}
                                  </span>
                                </span>
                              )}
                              <span className="font-semibold text-ink-primary">
                                {formatStockForLocale(product, b.quantityBaseUnits, locale)}
                              </span>
                            </div>

                            {canAdjustInventory && (
                              <Button
                                variant="secondary"
                                size="sm"
                                className="min-h-[32px] px-2.5 py-1"
                                icon={<ClipboardCheck className="w-3.5 h-3.5 text-ink-secondary" />}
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
                              >
                                {t(locale, 'جرد', 'Count')}
                              </Button>
                            )}
                          </div>
                        </div>
                      );
                    })}

                    {allBatches.length === 0 && (
                      <div className="px-4 sm:px-5 py-2.5 text-xs text-ink-muted">
                        {t(
                          locale,
                          'لا توجد تشغيلات برصيد حالياً — اضغط «رصيد» لإضافة كمية أو سجّل فاتورة مشتريات.',
                          'No active batches — click "Stock" to add units or record a purchase invoice.'
                        )}
                      </div>
                    )}
                  </div>
                </div>
              );
            })}
          </div>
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
            showToast(
              t(locale, `تم التعرف على "${found.name}" المسجل بصيدليتك.`, `Recognized "${found.name}" in your inventory.`),
              'info'
            );
          } else {
            openNewProductModal(code.trim());
            showToast(
              t(locale, 'جاري البحث عن الباركود لتعبئة البيانات...', 'Searching catalog for barcode...'),
              'info'
            );
          }
        }}
      />

      {/* Add / Edit Medicine Modal */}
      <Modal
        isOpen={Boolean(editingProduct && activePharmacy)}
        onClose={closeProductModal}
        title={
          recognizedExistingProduct
            ? t(locale, 'إضافة رصيد لصنف مسجل', 'Add Stock to Existing Medicine')
            : editingProduct?.id
              ? t(locale, 'تعديل بيانات الدواء', 'Edit Medicine')
              : t(locale, 'إضافة دواء جديد', 'Add New Medicine')
        }
        closeLabel={t(locale, 'إغلاق', 'Close')}
        size="lg"
        bodyClassName="p-5 space-y-5"
      >
        {editingProduct && activePharmacy && (
          <>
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

            {/* SCENARIO B: Existing Medicine Recognized */}
            {recognizedExistingProduct ? (
              <form onSubmit={handleAddStockForExistingProduct} className="space-y-5">
                <div className="bg-success-soft/70 border border-success-border rounded-lg p-4 space-y-2.5">
                  <div className="flex items-center gap-2 font-semibold text-sm text-success">
                    <CheckCircle2 className="w-4 h-4 shrink-0" aria-hidden="true" />
                    <span>{t(locale, 'هذا الدواء مسجل بالفعل في صيدليتك', 'Already registered in your pharmacy')}</span>
                  </div>

                  <div className="font-semibold text-[15px] text-ink-primary">
                    {recognizedExistingProduct.product.name}
                  </div>

                  <div className="flex flex-wrap items-center gap-x-3 gap-y-1 text-xs text-ink-secondary ps-num">
                    <span>
                      {t(locale, 'سعر البيع المحفوظ:', 'Saved price:')}{' '}
                      <strong className="font-semibold text-ink-primary">
                        {formatMoney(recognizedExistingProduct.product.defaultBoxSalePrice, locale)}{' '}
                        {currencyLabel}
                      </strong>
                    </span>
                    <span>•</span>
                    <span>
                      {t(locale, 'الرصيد الحالي:', 'Current stock:')}{' '}
                      <strong className="font-semibold text-primary">
                        {recognizedInspection
                          ? formatStockForLocale(
                              recognizedExistingProduct.product,
                              recognizedInspection.totalSellableBaseUnits,
                              locale
                            )
                          : '0'}
                      </strong>
                    </span>
                    {recognizedExistingProduct.product.barcode && (
                      <CopyBarcodeChip
                        barcode={recognizedExistingProduct.product.barcode}
                        className="bg-surface"
                      />
                    )}
                  </div>

                  {canSeeCost &&
                    (() => {
                      const bestOffer =
                        supplierIntel.productComparisons[recognizedExistingProduct.product.id]
                          ?.cheapestOffer;
                      if (!bestOffer) return null;
                      return (
                        <div className="pt-2 border-t border-success-border text-xs text-ink-primary ps-num flex items-center gap-1.5 flex-wrap">
                          <Truck className="w-3.5 h-3.5 text-success shrink-0" aria-hidden="true" />
                          <span>
                            {t(locale, 'أفضل توريد سابق:', 'Best prior supply:')}{' '}
                            <strong>{bestOffer.supplierName}</strong> —{' '}
                            {t(locale, 'صافي', 'net')}{' '}
                            <strong>
                              {formatMoney(bestOffer.bestNetCostPerBox, locale)} {currencyShort}
                            </strong>{' '}
                            ({t(locale, 'ربح', 'profit')}{' '}
                            <span className="text-success font-medium">
                              {formatMoney(bestOffer.profitPerBox, locale)} {currencyShort}
                            </span>
                            )
                          </span>
                        </div>
                      );
                    })()}

                  {recognizedExistingProduct.catalogRefPrice !== null &&
                    Math.abs(
                      recognizedExistingProduct.catalogRefPrice -
                        recognizedExistingProduct.product.defaultBoxSalePrice
                    ) >= 0.25 && (
                      <div className="text-xs bg-warning-soft border border-warning-border text-warning rounded-md px-3 py-2 ps-num">
                        {t(
                          locale,
                          `السعر الاسترشادي في الدليل (${recognizedExistingProduct.catalogRefPrice} ج.م) يختلف عن سعرك المحفوظ (${recognizedExistingProduct.product.defaultBoxSalePrice} ج.م) — لم يتم تعديل سعرك تلقائياً.`,
                          `Catalog ref price (${recognizedExistingProduct.catalogRefPrice} EGP) differs from your saved price (${recognizedExistingProduct.product.defaultBoxSalePrice} EGP) — your price was preserved.`
                        )}
                      </div>
                    )}

                  <div className="flex flex-wrap items-center gap-4 pt-1 text-xs">
                    <button
                      type="button"
                      onClick={() => {
                        const prodToEdit = recognizedExistingProduct.product;
                        setRecognizedExistingProduct(null);
                        setSuggestedCatalogPrice(recognizedExistingProduct.catalogRefPrice);
                        setEditingProduct({ ...prodToEdit });
                      }}
                      className="ps-link"
                    >
                      <Edit3 className="w-3.5 h-3.5" aria-hidden="true" />
                      <span>{t(locale, 'تعديل بيانات الصنف', 'Edit medicine details')}</span>
                    </button>

                    <button
                      type="button"
                      onClick={() => {
                        closeProductModal();
                        jumpToSection('purchases', 'purchases-new-invoice');
                      }}
                      className="ps-link"
                    >
                      <Truck className="w-3.5 h-3.5" aria-hidden="true" />
                      <span>{t(locale, 'تسجيل في فاتورة مشتريات', 'Record purchase invoice')}</span>
                    </button>
                  </div>
                </div>

                {/* Add Stock Fields */}
                <div className="space-y-4">
                  <h4 className="text-sm font-semibold text-ink-primary">
                    {t(locale, 'إضافة كمية جديدة للمخزون', 'Add new stock quantity')}
                  </h4>
                  <div className="grid grid-cols-1 sm:grid-cols-3 gap-3.5">
                    <NumericInput
                      label={t(locale, 'عدد العلب المضافة', 'Boxes to add')}
                      min={1}
                      decimal={false}
                      required
                      suffix={t(locale, 'علبة', 'box')}
                      value={addStockBoxes}
                      onChange={(e) => setAddStockBoxes(e.target.value)}
                    />
                    <NumericInput
                      label={t(locale, 'صافي تكلفة العلبة', 'Net box cost')}
                      min={0}
                      step="0.25"
                      suffix={currencyShort}
                      value={addStockNetCost}
                      onChange={(e) => setAddStockNetCost(e.target.value)}
                      placeholder={t(locale, 'اختياري', 'Optional')}
                    />
                    <DateField
                      label={t(locale, 'تاريخ الصلاحية', 'Expiry date')}
                      required
                      value={addStockExpiry}
                      onChange={(e) => setAddStockExpiry(e.target.value)}
                    />
                  </div>

                  {suppliers.length > 0 && (
                    <SelectField
                      label={t(locale, 'المورد / المخزن (اختياري)', 'Supplier (optional)')}
                      helperText={t(
                        locale,
                        'يساعدك على مراجعة مسحوبات وأسعار كل مورد لاحقاً',
                        'Helps compare supply prices across suppliers later'
                      )}
                      value={addStockSupplierId}
                      onChange={(e) => setAddStockSupplierId(e.target.value)}
                    >
                      <option value="">
                        {t(locale, 'بدون تحديد مورد (رصيد عام)', 'No supplier (general stock)')}
                      </option>
                      {suppliers.map((s) => (
                        <option key={s.id} value={s.id}>
                          {s.name}
                        </option>
                      ))}
                    </SelectField>
                  )}
                </div>

                <div className="flex items-center justify-end gap-2 pt-3 border-t border-border">
                  <Button variant="secondary" onClick={closeProductModal}>
                    {t(locale, 'إلغاء', 'Cancel')}
                  </Button>
                  <Button
                    type="submit"
                    variant="primary"
                    icon={<PackagePlus className="w-4 h-4" />}
                  >
                    {t(locale, 'إضافة الرصيد للمخزون', 'Add Stock')}
                  </Button>
                </div>
              </form>
            ) : (
              /* SCENARIO A / Edit Medicine Form — Workflow-Grouped preserving ALL 12 MVP Fields */
              <form onSubmit={handleSaveProduct} className="space-y-6">
                {catalogFilledNotice && (
                  <div className="rounded-lg bg-info-soft border border-info-border px-3.5 py-2.5 text-xs text-info space-y-0.5">
                    <div className="font-medium">
                      {t(
                        locale,
                        'تمت تعبئة البيانات الأساسية من الدليل الدوائي الموثق.',
                        'Core product fields populated from verified catalog.'
                      )}
                    </div>
                    {!catalogFilledNotice.packageReliable && (
                      <div className="text-warning font-medium">
                        {t(
                          locale,
                          'يرجى مراجعة عدد الشرائط في العلبة وعدد الأقراص في الشريط.',
                          'Please verify strips per box and tablets per strip.'
                        )}
                      </div>
                    )}
                  </div>
                )}

                {/* Group 1: Medicine Identity */}
                <fieldset className="space-y-3.5">
                  <legend className="text-sm font-semibold text-ink-primary">
                    {t(locale, 'هوية الدواء', 'Medicine identity')}
                  </legend>
                  <div className="grid grid-cols-1 sm:grid-cols-2 gap-3.5">
                    <TextField
                      label={t(locale, 'اسم الدواء التجاري', 'Commercial medicine name')}
                      required
                      containerClassName="sm:col-span-2"
                      value={editingProduct.name ?? ''}
                      onChange={(e) => {
                        markFieldEditedByPharmacist('name');
                        setEditingProduct({ ...editingProduct, name: e.target.value });
                      }}
                      placeholder={t(locale, 'مثال: بنادول أدفانس - Panadol Advance', 'e.g. Panadol Advance 500mg')}
                    />
                    <TextField
                      label={t(locale, 'المادة الفعالة', 'Active ingredient')}
                      value={editingProduct.activeIngredient ?? ''}
                      onChange={(e) => {
                        markFieldEditedByPharmacist('activeIngredient');
                        setEditingProduct({ ...editingProduct, activeIngredient: e.target.value });
                      }}
                      placeholder="Paracetamol 500mg"
                    />
                    <TextField
                      label={t(locale, 'رقم الباركود', 'Barcode')}
                      dir="ltr"
                      monospace
                      value={editingProduct.barcode ?? ''}
                      onChange={(e) => {
                        markFieldEditedByPharmacist('barcode');
                        setEditingProduct({ ...editingProduct, barcode: e.target.value });
                      }}
                      placeholder="622xxxxxxxxxx"
                      trailingAdornment={
                        editingProduct.barcode?.trim() ? (
                          <CopyBarcodeChip barcode={editingProduct.barcode.trim()} variant="icon" />
                        ) : undefined
                      }
                    />
                  </div>
                </fieldset>

                {/* Group 2: Pricing & Stock Policy */}
                <fieldset className="space-y-3.5 pt-5 border-t border-border">
                  <legend className="text-sm font-semibold text-ink-primary">
                    {t(locale, 'التسعير وسياسة المخزون', 'Pricing & stock policy')}
                  </legend>
                  <div className="grid grid-cols-1 sm:grid-cols-2 gap-3.5 items-start">
                    <div className="space-y-2">
                      <NumericInput
                        label={t(locale, 'سعر بيع العلبة للجمهور', 'Public box selling price')}
                        required
                        step="0.25"
                        min={0.5}
                        suffix={currencyLabel}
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
                        placeholder="0.00"
                      />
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
                            className="w-full px-3 py-1.5 rounded-md bg-warning-soft hover:bg-[#fef3c7] border border-warning-border text-warning text-xs font-medium flex items-center justify-between gap-2 ps-num transition-colors"
                          >
                            <span>
                              {t(locale, `سعر استرشادي: ${suggestedCatalogPrice} ج.م`, `Suggested: ${suggestedCatalogPrice} EGP`)}
                            </span>
                            <span className="inline-flex items-center gap-0.5 text-primary underline underline-offset-2">
                              <Check className="w-3.5 h-3.5" aria-hidden="true" />
                              <span>{t(locale, 'اعتماد', 'Apply')}</span>
                            </span>
                          </button>
                        )}
                    </div>

                    <NumericInput
                      label={t(locale, 'حد إعادة الطلب (تنبيه النواقص)', 'Reorder level (low-stock alert)')}
                      min={0}
                      decimal={false}
                      suffix={t(locale, 'علبة', 'boxes')}
                      value={editingProduct.reorderLevelBoxes ?? 3}
                      onChange={(e) => {
                        markFieldEditedByPharmacist('reorderLevelBoxes');
                        setEditingProduct({
                          ...editingProduct,
                          reorderLevelBoxes: Number(e.target.value),
                        });
                      }}
                    />
                  </div>
                </fieldset>

                {/* Group 3: Packaging & Sales Configuration */}
                <fieldset className="space-y-3.5 pt-5 border-t border-border">
                  <legend className="text-sm font-semibold text-ink-primary">
                    {t(locale, 'العبوة وإعدادات البيع بالتجزئة', 'Packaging & dispensing rules')}
                  </legend>
                  <div className="grid grid-cols-1 sm:grid-cols-2 gap-3.5">
                    <NumericInput
                      label={t(locale, 'عدد الشرائط في العلبة', 'Strips per box')}
                      min={1}
                      decimal={false}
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
                    />
                    <NumericInput
                      label={t(locale, 'عدد الأقراص في الشريط', 'Tablets per strip')}
                      min={1}
                      decimal={false}
                      value={editingProduct.piecesPerStrip ?? 1}
                      onChange={(e) => {
                        markFieldEditedByPharmacist('piecesPerStrip');
                        setEditingProduct({
                          ...editingProduct,
                          piecesPerStrip: Math.max(1, Number(e.target.value || 1)),
                        });
                      }}
                    />
                  </div>

                  <div className="divide-y divide-border border border-border rounded-lg bg-surface">
                    <div className="px-3.5 py-3">
                      <Switch
                        checked={Boolean(editingProduct.allowStripSale)}
                        onCheckedChange={(checked) => {
                          markFieldEditedByPharmacist('allowStripSale');
                          setEditingProduct({
                            ...editingProduct,
                            allowStripSale: checked,
                          });
                        }}
                        label={t(locale, 'السماح ببيع الشريط', 'Allow strip sales')}
                        description={t(
                          locale,
                          'إتاحة خيار بيع شريط منفرد في نقطة البيع',
                          'Enable selling individual strips in POS'
                        )}
                      />
                    </div>
                    <div className="px-3.5 py-3">
                      <Switch
                        checked={Boolean(editingProduct.allowPieceSale)}
                        onCheckedChange={(checked) => {
                          markFieldEditedByPharmacist('allowPieceSale');
                          setEditingProduct({
                            ...editingProduct,
                            allowPieceSale: checked,
                          });
                        }}
                        label={t(locale, 'السماح ببيع القرص / القطعة', 'Allow tablet/unit sales')}
                        description={t(
                          locale,
                          'إتاحة خيار بيع قرص أو وحدة واحدة في نقطة البيع',
                          'Enable selling individual tablets or units in POS'
                        )}
                      />
                    </div>
                  </div>
                </fieldset>

                {/* Group 4: Optional Initial Stock (Progressive Disclosure on creation) */}
                {!editingProduct.id && (
                  <div className="pt-5 border-t border-border space-y-3.5">
                    <button
                      type="button"
                      onClick={() => setShowOpeningStock((v) => !v)}
                      aria-expanded={showOpeningStock}
                      className="w-full flex items-center justify-between gap-2 text-start py-1 text-sm font-semibold text-ink-primary hover:text-primary transition-colors"
                    >
                      <span>
                        {t(locale, 'رصيد افتتاحي على الرف (اختياري)', 'Optional initial stock')}
                      </span>
                      {showOpeningStock ? (
                        <ChevronUp className="w-4 h-4 text-ink-muted shrink-0" />
                      ) : (
                        <ChevronDown className="w-4 h-4 text-ink-muted shrink-0" />
                      )}
                    </button>

                    {showOpeningStock && (
                      <div className="space-y-3.5">
                        <div className="grid grid-cols-1 sm:grid-cols-3 gap-3.5">
                          <NumericInput
                            label={t(locale, 'عدد العلب الحالية', 'Current boxes')}
                            min={0}
                            decimal={false}
                            value={openingBoxes}
                            onChange={(e) => {
                              markFieldEditedByPharmacist('openingBoxes');
                              setOpeningBoxes(e.target.value);
                            }}
                          />
                          <NumericInput
                            label={t(locale, 'صافي تكلفة العلبة', 'Net box cost')}
                            min={0}
                            step="0.25"
                            suffix={currencyShort}
                            value={openingNetCost}
                            onChange={(e) => {
                              markFieldEditedByPharmacist('openingNetCost');
                              setOpeningNetCost(e.target.value);
                            }}
                            placeholder={t(locale, 'تكلفة الشراء', 'Cost')}
                          />
                          <DateField
                            label={t(locale, 'تاريخ الصلاحية', 'Expiry date')}
                            value={openingExpiry}
                            onChange={(e) => {
                              markFieldEditedByPharmacist('openingExpiry');
                              setOpeningExpiry(e.target.value);
                            }}
                          />
                        </div>

                        {suppliers.length > 0 && (
                          <SelectField
                            label={t(locale, 'المورد / المخزن (اختياري)', 'Supplier (optional)')}
                            helperText={t(
                              locale,
                              'لتتبع المسحوبات ومقارنة أسعار الموردين لنفس الصنف',
                              'Tracks which supplier supplied this opening batch'
                            )}
                            value={openingSupplierId}
                            onChange={(e) => setOpeningSupplierId(e.target.value)}
                          >
                            <option value="">
                              {t(locale, 'بدون تحديد مورد (رصيد عام)', 'No supplier (general stock)')}
                            </option>
                            {suppliers.map((s) => (
                              <option key={s.id} value={s.id}>
                                {s.name}
                              </option>
                            ))}
                          </SelectField>
                        )}
                      </div>
                    )}
                  </div>
                )}

                <div className="flex items-center justify-end gap-2 pt-4 border-t border-border">
                  <Button variant="secondary" onClick={closeProductModal}>
                    {t(locale, 'إلغاء', 'Cancel')}
                  </Button>
                  <Button type="submit" variant="primary">
                    {t(locale, 'حفظ الصنف', 'Save Medicine')}
                  </Button>
                </div>
              </form>
            )}
          </>
        )}
      </Modal>

      {/* In-Modal Camera Scanner */}
      <CameraScannerModal
        isOpen={modalScannerOpen}
        onClose={() => setModalScannerOpen(false)}
        title={t(locale, 'مسح باركود العلبة لتعبئة البيانات', 'Scan box barcode to auto-fill')}
        onDetected={(code) => {
          setInitialLookupSeed(code.trim());
        }}
      />

      {/* Quick Stocktaking Modal */}
      <Modal
        isOpen={Boolean(adjustTarget)}
        onClose={() => setAdjustTarget(null)}
        title={adjustTarget ? `${t(locale, 'جرد وتسوية:', 'Stocktake:')} ${adjustTarget.product.name}` : ''}
        closeLabel={t(locale, 'إغلاق', 'Close')}
        size="sm"
      >
        {adjustTarget && (
          <form onSubmit={handleConfirmAdjustment} className="space-y-4">
            <div className="text-xs text-ink-secondary ps-well px-3 py-2.5 flex items-center justify-between gap-2 flex-wrap ps-num">
              <span className="ps-stamp bg-surface">LOT {adjustTarget.batch.batchNumber}</span>
              <span>
                {t(locale, 'المسجل:', 'Recorded:')}{' '}
                <strong className="font-semibold text-primary">
                  {formatStockArabic(adjustTarget.product, adjustTarget.batch.quantityBaseUnits)}
                </strong>
              </span>
            </div>

            <div className="grid grid-cols-2 gap-3">
              <NumericInput
                label={t(locale, 'العلب الفعلية', 'Actual boxes')}
                min={0}
                decimal={false}
                align="center"
                containerClassName={adjustTarget.product.stripsPerBox > 1 ? '' : 'col-span-2'}
                value={adjBoxes}
                onChange={(e) => setAdjBoxes(e.target.value)}
              />
              {adjustTarget.product.stripsPerBox > 1 && (
                <NumericInput
                  label={t(locale, 'شرائط مفردة', 'Loose strips')}
                  min={0}
                  decimal={false}
                  align="center"
                  max={adjustTarget.product.stripsPerBox - 1}
                  value={adjStrips}
                  onChange={(e) => setAdjStrips(e.target.value)}
                />
              )}
            </div>

            <SelectField
              label={t(locale, 'سبب التسوية', 'Adjustment reason')}
              value={adjReason}
              onChange={(e) => setAdjReason(e.target.value as AdjustmentReason)}
            >
              <option value="STOCKTAKE">{t(locale, 'مطابقة جرد فعلي', 'Physical stocktake')}</option>
              <option value="DAMAGED">{t(locale, 'تالف / كسر عبوة', 'Damaged')}</option>
              <option value="EXPIRED_WRITE_OFF">{t(locale, 'عزل منتهي الصلاحية', 'Expired write-off')}</option>
            </SelectField>

            <div className="flex items-center justify-end gap-2 pt-2">
              <Button variant="secondary" onClick={() => setAdjustTarget(null)}>
                {t(locale, 'إلغاء', 'Cancel')}
              </Button>
              <Button type="submit" variant="primary">
                {t(locale, 'اعتماد الجرد', 'Save Stocktake')}
              </Button>
            </div>
          </form>
        )}
      </Modal>
    </div>
  );
};
