import React, { useMemo, useState } from 'react';
import { useLiveQuery } from 'dexie-react-hooks';
import {
  AlertTriangle,
  Ban,
  Boxes,
  Camera,
  ClipboardCheck,
  Edit3,
  Plus,
  Search,
  X,
} from 'lucide-react';
import {
  baseUnitsToEquivalentBoxes,
  daysUntilExpiry,
  formatStockArabic,
  getBaseUnitsPerBox,
  inspectProductBatches,
  type AdjustmentReason,
  type Batch,
  type Product,
} from '@pharma/shared-domain';
import { localDb } from '../../infrastructure/db/DexieDatabase';
import { OfflinePharmacyService } from '../../application/OfflinePharmacyService';
import { CameraScannerModal } from '../components/CameraScannerModal';
import { useApp } from '../context/AppContext';

type FilterMode = 'ALL' | 'LOW_STOCK' | 'NEAR_EXPIRY' | 'EXPIRED' | 'MULTI_PRICE';

export const InventoryPage: React.FC = () => {
  const { activePharmacy, activeUser, showToast } = useApp();
  const [search, setSearch] = useState('');
  const [filterMode, setFilterMode] = useState<FilterMode>('ALL');
  const [scannerOpen, setScannerOpen] = useState(false);

  // Add/Edit Product Modal
  const [editingProduct, setEditingProduct] = useState<Partial<Product> | null>(null);
  const [openingBoxes, setOpeningBoxes] = useState('0');
  const [openingExpiry, setOpeningExpiry] = useState(() => {
    const d = new Date();
    d.setUTCFullYear(d.getUTCFullYear() + 1);
    return d.toISOString().slice(0, 10);
  });
  const [openingNetCost, setOpeningNetCost] = useState('');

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
      return {
        product,
        pBatches,
        inspection,
        eqBoxes,
        isLowStock,
        hasNearExpiry,
        hasExpired,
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
    return allEvaluatedRows.filter((r) => {
      const q = search.trim().toLowerCase();
      if (
        q &&
        !r.product.name.toLowerCase().includes(q) &&
        !r.product.activeIngredient.toLowerCase().includes(q) &&
        !r.product.barcode.includes(q)
      ) {
        return false;
      }
      if (filterMode === 'LOW_STOCK') return r.isLowStock;
      if (filterMode === 'NEAR_EXPIRY') return r.hasNearExpiry;
      if (filterMode === 'EXPIRED') return r.hasExpired;
      if (filterMode === 'MULTI_PRICE') return r.inspection.hasMultiplePrices;
      return true;
    });
  }, [allEvaluatedRows, search, filterMode]);

  const openNewProductModal = (prefillBarcode = '') => {
    setEditingProduct({
      name: '',
      activeIngredient: '',
      manufacturer: '',
      category: 'أدوية عامة',
      barcode: prefillBarcode,
      stripsPerBox: 2,
      piecesPerStrip: 10,
      allowStripSale: true,
      allowPieceSale: false,
      defaultBoxSalePrice: 50,
      reorderLevelBoxes: 3,
    });
    setOpeningBoxes('0');
    setOpeningNetCost('40');
  };

  const handleSaveProduct = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!activePharmacy || !activeUser || !editingProduct) return;
    try {
      const openBoxesNum = Math.max(0, Number(openingBoxes || 0));
      await OfflinePharmacyService.upsertProduct({
        pharmacyId: activePharmacy.id,
        user: activeUser,
        product: {
          id: editingProduct.id,
          name: editingProduct.name ?? '',
          activeIngredient: editingProduct.activeIngredient ?? '',
          manufacturer: editingProduct.manufacturer ?? '',
          category: editingProduct.category ?? 'عام',
          barcode: editingProduct.barcode ?? '',
          stripsPerBox: Number(editingProduct.stripsPerBox || 1),
          piecesPerStrip: Number(editingProduct.piecesPerStrip || 1),
          allowStripSale: Boolean(editingProduct.allowStripSale),
          allowPieceSale: Boolean(editingProduct.allowPieceSale),
          defaultBoxSalePrice: Number(editingProduct.defaultBoxSalePrice || 0),
          reorderLevelBoxes: Number(editingProduct.reorderLevelBoxes || 0),
        },
        openingBatch:
          !editingProduct.id && openBoxesNum > 0
            ? {
                boxes: openBoxesNum,
                expiryDate: openingExpiry,
                netCostPerBox:
                  Number(openingNetCost || 0) ||
                  Number(editingProduct.defaultBoxSalePrice || 0) * 0.8,
              }
            : undefined,
      });
      setEditingProduct(null);
      showToast('تم حفظ بيانات الصنف بنجاح', 'success');
    } catch (err) {
      showToast(err instanceof Error ? err.message : 'تعذر حفظ الصنف', 'error');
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
            placeholder="بحث في المخزن بالاسم أو المادة الفعالة أو الباركود..."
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
          <button
            type="button"
            onClick={() => openNewProductModal()}
            className="ps-btn-primary text-xs sm:text-sm px-4"
          >
            <Plus className="w-4 h-4 shrink-0" />
            <span>صنف جديد</span>
          </button>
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

                <div className="flex items-center justify-between sm:justify-end gap-3 pt-2 sm:pt-0 border-t sm:border-t-0 border-slate-100 shrink-0">
                  <div className="text-right sm:text-left ps-num">
                    <div className="text-[11px] text-ps-muted font-bold">الرصيد الصالح للبيع</div>
                    <div className="text-sm sm:text-base font-black text-brand-800">
                      {formatStockArabic(product, inspection.totalSellableBaseUnits)}
                    </div>
                  </div>
                  <button
                    type="button"
                    onClick={() => setEditingProduct(product)}
                    className="min-h-[38px] px-2.5 py-2 rounded-xl bg-ps-recessed hover:bg-slate-200/70 border border-ps-border text-slate-700 text-xs font-bold inline-flex items-center gap-1.5 transition-colors"
                    title="تعديل بيانات الصنف"
                  >
                    <Edit3 className="w-3.5 h-3.5" />
                    <span className="sm:hidden">تعديل</span>
                  </button>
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
                          <strong className="text-ps-navy">{b.salePricePerBox} ج</strong> • تكلفة:{' '}
                          {b.netCostPerBox} ج
                        </div>
                        <div className="font-black text-brand-900">
                          الكمية: {formatStockArabic(product, b.quantityBaseUnits)}
                        </div>
                      </div>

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
                    </div>
                  );
                })}

                {inspection.sellableBatches.length === 0 &&
                  inspection.expiredBatches.length === 0 && (
                    <div className="text-xs text-ps-muted font-medium py-1">
                      لا توجد تشغيلات برصيد حالياً — أضف رصيداً عبر «فواتير المشتريات».
                    </div>
                  )}
              </div>
            </div>
          ))
        )}
      </div>

      {/* Camera Scanner Modal */}
      <CameraScannerModal
        isOpen={scannerOpen}
        onClose={() => setScannerOpen(false)}
        onDetected={(code) => {
          const found = products.find((p) => p.barcode === code.trim());
          if (found) {
            setSearch(code.trim());
          } else {
            openNewProductModal(code.trim());
            showToast('باركود جديد! يمكنك تسجيل بيانات الصنف الآن.', 'info');
          }
        }}
      />

      {/* Add / Edit Product Modal */}
      {editingProduct && (
        <div
          role="dialog"
          aria-modal="true"
          aria-labelledby="edit-product-title"
          className="ps-modal-backdrop fixed inset-0 z-50 bg-ps-dark/75 backdrop-blur-[2px] flex items-end sm:items-center justify-center p-0 sm:p-4"
        >
          <form
            onSubmit={handleSaveProduct}
            className="ps-modal-panel bg-white w-full sm:max-w-lg rounded-t-2xl sm:rounded-2xl p-5 safe-sheet-bottom sm:pb-5 shadow-ps-modal border border-ps-border space-y-4 max-h-[92vh] overflow-y-auto"
          >
            <div className="flex items-center justify-between pb-3 border-b border-ps-border">
              <h3 id="edit-product-title" className="font-extrabold text-base text-ps-navy">
                {editingProduct.id ? 'تعديل بيانات الدواء' : 'إضافة دواء / صنف جديد'}
              </h3>
              <button
                type="button"
                onClick={() => setEditingProduct(null)}
                aria-label="إغلاق"
                className="w-8 h-8 rounded-lg bg-slate-100 hover:bg-slate-200 text-slate-600 flex items-center justify-center"
              >
                <X className="w-4 h-4" />
              </button>
            </div>

            <div className="grid grid-cols-1 sm:grid-cols-2 gap-3 text-xs">
              <div className="sm:col-span-2">
                <label className="block font-extrabold text-slate-700 mb-1">
                  اسم الدواء التجاري
                </label>
                <input
                  type="text"
                  required
                  value={editingProduct.name ?? ''}
                  onChange={(e) => setEditingProduct({ ...editingProduct, name: e.target.value })}
                  placeholder="مثال: بنادول أدفانس - Panadol Advance"
                  className="ps-input font-bold"
                />
              </div>

              <div>
                <label className="block font-extrabold text-slate-700 mb-1">المادة الفعالة</label>
                <input
                  type="text"
                  value={editingProduct.activeIngredient ?? ''}
                  onChange={(e) =>
                    setEditingProduct({ ...editingProduct, activeIngredient: e.target.value })
                  }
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
                  onChange={(e) =>
                    setEditingProduct({ ...editingProduct, barcode: e.target.value })
                  }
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
                  value={editingProduct.defaultBoxSalePrice ?? 0}
                  onChange={(e) =>
                    setEditingProduct({
                      ...editingProduct,
                      defaultBoxSalePrice: Number(e.target.value),
                    })
                  }
                  className="ps-input font-black ps-num"
                />
              </div>

              <div>
                <label className="block font-extrabold text-slate-700 mb-1">
                  حد إعادة الطلب (تنبيه النواقص)
                </label>
                <input
                  type="number"
                  min={0}
                  value={editingProduct.reorderLevelBoxes ?? 3}
                  onChange={(e) =>
                    setEditingProduct({
                      ...editingProduct,
                      reorderLevelBoxes: Number(e.target.value),
                    })
                  }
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
                    const v = Math.max(1, Number(e.target.value || 1));
                    setEditingProduct({
                      ...editingProduct,
                      stripsPerBox: v,
                      allowStripSale: v > 1,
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
                  onChange={(e) =>
                    setEditingProduct({
                      ...editingProduct,
                      piecesPerStrip: Math.max(1, Number(e.target.value || 1)),
                    })
                  }
                  className="ps-input font-bold ps-num"
                />
              </div>

              <div className="sm:col-span-2 flex flex-wrap gap-4 pt-1">
                <label className="flex items-center gap-2 font-extrabold text-slate-700 cursor-pointer">
                  <input
                    type="checkbox"
                    checked={Boolean(editingProduct.allowStripSale)}
                    onChange={(e) =>
                      setEditingProduct({ ...editingProduct, allowStripSale: e.target.checked })
                    }
                    className="w-4 h-4 accent-brand-600"
                  />
                  <span>السماح ببيع الشريط</span>
                </label>
                <label className="flex items-center gap-2 font-extrabold text-slate-700 cursor-pointer">
                  <input
                    type="checkbox"
                    checked={Boolean(editingProduct.allowPieceSale)}
                    onChange={(e) =>
                      setEditingProduct({ ...editingProduct, allowPieceSale: e.target.checked })
                    }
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
                        onChange={(e) => setOpeningBoxes(e.target.value)}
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
                        onChange={(e) => setOpeningNetCost(e.target.value)}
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
                        onChange={(e) => setOpeningExpiry(e.target.value)}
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
        </div>
      )}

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
              تشغيلة <span className="ps-code font-bold text-ps-navy">{adjustTarget.batch.batchNumber}</span>{' '}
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
