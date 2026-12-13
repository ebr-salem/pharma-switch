import React, { useMemo, useState } from 'react';
import { useLiveQuery } from 'dexie-react-hooks';
import {
  AlertTriangle,
  Ban,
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

  const products = useLiveQuery(async () => {
    if (!activePharmacy) return [];
    return localDb.products.where('pharmacyId').equals(activePharmacy.id).toArray();
  }, [activePharmacy?.id]) ?? [];

  const batches = useLiveQuery(async () => {
    if (!activePharmacy) return [];
    return localDb.batches.where('pharmacyId').equals(activePharmacy.id).toArray();
  }, [activePharmacy?.id]) ?? [];

  const rows = useMemo(() => {
    const map = new Map<string, Batch[]>();
    for (const b of batches) {
      const list = map.get(b.productId) ?? [];
      list.push(b);
      map.set(b.productId, list);
    }

    return products
      .map((product) => {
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
      })
      .filter((r) => {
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
  }, [products, batches, search, filterMode]);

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
      {/* Top Search & Add Product Bar */}
      <div className="flex flex-wrap items-center gap-2">
        <div className="relative flex-1 min-w-[210px]">
          <Search className="w-4 h-4 text-slate-400 absolute right-3.5 top-1/2 -translate-y-1/2" />
          <input
            type="text"
            value={search}
            onChange={(e) => setSearch(e.target.value)}
            placeholder="بحث في المخزن بالاسم أو المادة الفعالة أو الباركود..."
            className="w-full pr-10 pl-4 py-3 rounded-2xl bg-white border border-slate-300 text-sm font-semibold shadow-sm"
          />
        </div>
        <button
          type="button"
          onClick={() => setScannerOpen(true)}
          className="px-3.5 py-3 rounded-2xl bg-slate-900 text-white text-xs sm:text-sm font-bold flex items-center gap-1.5"
        >
          <Camera className="w-4 h-4" />
          <span>بحث بباركود</span>
        </button>
        <button
          type="button"
          onClick={() => openNewProductModal()}
          className="px-4 py-3 rounded-2xl bg-teal-700 hover:bg-teal-800 text-white text-xs sm:text-sm font-extrabold flex items-center gap-1.5 shadow-sm"
        >
          <Plus className="w-4 h-4" />
          <span>صنف جديد</span>
        </button>
      </div>

      {/* Quick Filter Pills */}
      <div className="flex gap-1.5 overflow-x-auto pb-1">
        {(
          [
            { id: 'ALL', label: `كل الأصناف (${products.length})` },
            { id: 'LOW_STOCK', label: 'نواقص قاربت النفاد' },
            { id: 'NEAR_EXPIRY', label: 'قرب انتهاء الصلاحية' },
            { id: 'EXPIRED', label: 'منتهي الصلاحية (معزول)' },
            { id: 'MULTI_PRICE', label: 'تسعيرتان على الرف' },
          ] as { id: FilterMode; label: string }[]
        ).map((f) => (
          <button
            key={f.id}
            type="button"
            onClick={() => setFilterMode(f.id)}
            className={`px-3.5 py-2 rounded-xl text-xs font-extrabold whitespace-nowrap border transition-all ${
              filterMode === f.id
                ? 'bg-teal-700 text-white border-teal-700 shadow-sm'
                : 'bg-white text-slate-700 border-slate-200 hover:bg-slate-100'
            }`}
          >
            {f.label}
          </button>
        ))}
      </div>

      {/* Inventory & Batches List */}
      <div className="space-y-3">
        {rows.map(({ product, inspection, isLowStock }) => (
          <div
            key={product.id}
            className="bg-white rounded-3xl border border-slate-200 p-4 shadow-sm space-y-3"
          >
            <div className="flex items-start justify-between gap-2">
              <div>
                <div className="flex items-center gap-2 flex-wrap">
                  <h3 className="font-extrabold text-base text-slate-900">{product.name}</h3>
                  {isLowStock && (
                    <span className="px-2 py-0.5 rounded-full bg-amber-100 text-amber-900 text-[11px] font-extrabold">
                      ناقص (حد الطلب {product.reorderLevelBoxes} علب)
                    </span>
                  )}
                  {inspection.hasMultiplePrices && (
                    <span className="px-2 py-0.5 rounded-full bg-purple-100 text-purple-900 text-[11px] font-extrabold">
                      تسعيرتان: {inspection.distinctSalePrices.join(' / ')} ج
                    </span>
                  )}
                </div>
                <p className="text-xs text-slate-500">
                  {product.activeIngredient} • {product.manufacturer} • باركود: {product.barcode || '—'} •
                  العلبة = {product.stripsPerBox} شريط × {product.piecesPerStrip} قرص
                </p>
              </div>

              <div className="flex items-center gap-2 shrink-0">
                <div className="text-left">
                  <div className="text-xs text-slate-500 font-bold">الرصيد الصالح للبيع</div>
                  <div className="text-sm font-black text-teal-800">
                    {formatStockArabic(product, inspection.totalSellableBaseUnits)}
                  </div>
                </div>
                <button
                  type="button"
                  onClick={() => setEditingProduct(product)}
                  className="p-2 rounded-xl bg-slate-100 hover:bg-slate-200 text-slate-700"
                  title="تعديل بيانات الصنف"
                >
                  <Edit3 className="w-4 h-4" />
                </button>
              </div>
            </div>

            {/* Active & Expired Batches Table/Chips with 1-Tap Stocktaking */}
            <div className="grid grid-cols-1 sm:grid-cols-2 gap-2 pt-2 border-t border-slate-100">
              {[...inspection.sellableBatches, ...inspection.expiredBatches].map((b) => {
                const days = daysUntilExpiry(b.expiryDate);
                const expired = days < 0;
                const near = !expired && days <= 90;

                return (
                  <div
                    key={b.id}
                    className={`px-3 py-2.5 rounded-2xl border flex items-center justify-between gap-2 text-xs ${
                      expired
                        ? 'bg-red-50 border-red-200 text-red-950'
                        : near
                          ? 'bg-amber-50 border-amber-200 text-amber-950'
                          : 'bg-slate-50 border-slate-200 text-slate-800'
                    }`}
                  >
                    <div className="space-y-0.5">
                      <div className="font-extrabold flex items-center gap-1.5">
                        <span>تشغيلة {b.batchNumber}</span>
                        {expired && (
                          <span className="inline-flex items-center gap-0.5 text-[10px] bg-red-600 text-white px-1.5 py-0.5 rounded">
                            <Ban className="w-2.5 h-2.5" /> منتهي
                          </span>
                        )}
                        {near && (
                          <span className="inline-flex items-center gap-0.5 text-[10px] bg-amber-500 text-slate-950 px-1.5 py-0.5 rounded font-black">
                            <AlertTriangle className="w-2.5 h-2.5" /> باقي {days} يوم
                          </span>
                        )}
                      </div>
                      <div className="text-[11px] opacity-80">
                        صلاحية: {b.expiryDate} • بيع: <strong>{b.salePricePerBox} ج</strong> • تكلفة:{' '}
                        {b.netCostPerBox} ج
                      </div>
                      <div className="font-black text-teal-900">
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
                            ? Math.floor((b.quantityBaseUnits % basePerBox) / product.piecesPerStrip)
                            : 0;
                        setAdjBoxes(String(boxes));
                        setAdjStrips(String(remStrips));
                        setAdjReason(expired ? 'EXPIRED_WRITE_OFF' : 'STOCKTAKE');
                        setAdjustTarget({ product, batch: b });
                      }}
                      className="px-2.5 py-1.5 rounded-xl bg-white hover:bg-teal-700 hover:text-white border border-slate-300 font-bold flex items-center gap-1 shrink-0 transition-colors"
                    >
                      <ClipboardCheck className="w-3.5 h-3.5" />
                      <span>جرد</span>
                    </button>
                  </div>
                );
              })}

              {inspection.sellableBatches.length === 0 && inspection.expiredBatches.length === 0 && (
                <div className="text-xs text-slate-400 italic">
                  لا توجد تشغيلات برصيد حالياً — أضف رصيداً عبر «فواتير المشتريات».
                </div>
              )}
            </div>
          </div>
        ))}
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
        <div className="fixed inset-0 z-50 bg-slate-950/75 backdrop-blur-sm flex items-end sm:items-center justify-center p-0 sm:p-4">
          <form
            onSubmit={handleSaveProduct}
            className="bg-white w-full sm:max-w-lg rounded-t-3xl sm:rounded-3xl p-5 shadow-2xl space-y-3 max-h-[90vh] overflow-y-auto"
          >
            <div className="flex items-center justify-between">
              <h3 className="font-extrabold text-base">
                {editingProduct.id ? 'تعديل بيانات الدواء' : 'إضافة دواء / صنف جديد'}
              </h3>
              <button
                type="button"
                onClick={() => setEditingProduct(null)}
                className="p-1.5 rounded-full bg-slate-100"
              >
                <X className="w-4 h-4" />
              </button>
            </div>

            <div className="grid grid-cols-1 sm:grid-cols-2 gap-3 text-xs">
              <div className="sm:col-span-2">
                <label className="block font-bold text-slate-700 mb-1">اسم الدواء التجاري</label>
                <input
                  type="text"
                  required
                  value={editingProduct.name ?? ''}
                  onChange={(e) => setEditingProduct({ ...editingProduct, name: e.target.value })}
                  placeholder="مثال: بنادول أدفانس - Panadol Advance"
                  className="w-full px-3.5 py-2.5 rounded-xl border border-slate-300 text-sm font-bold"
                />
              </div>

              <div>
                <label className="block font-bold text-slate-700 mb-1">المادة الفعالة</label>
                <input
                  type="text"
                  value={editingProduct.activeIngredient ?? ''}
                  onChange={(e) =>
                    setEditingProduct({ ...editingProduct, activeIngredient: e.target.value })
                  }
                  placeholder="Paracetamol 500mg"
                  className="w-full px-3.5 py-2 rounded-xl border border-slate-300 text-sm"
                />
              </div>

              <div>
                <label className="block font-bold text-slate-700 mb-1">رقم الباركود</label>
                <input
                  type="text"
                  value={editingProduct.barcode ?? ''}
                  onChange={(e) => setEditingProduct({ ...editingProduct, barcode: e.target.value })}
                  placeholder="622xxxxxxxxxx"
                  className="w-full px-3.5 py-2 rounded-xl border border-slate-300 text-sm font-mono"
                />
              </div>

              <div>
                <label className="block font-bold text-slate-700 mb-1">سعر بيع العلبة للجمهور (ج.م)</label>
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
                  className="w-full px-3.5 py-2 rounded-xl border border-slate-300 text-sm font-black"
                />
              </div>

              <div>
                <label className="block font-bold text-slate-700 mb-1">حد إعادة الطلب (تنبيه النواقص)</label>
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
                  className="w-full px-3.5 py-2 rounded-xl border border-slate-300 text-sm font-bold"
                />
              </div>

              {/* Unit Fractioning Setup */}
              <div>
                <label className="block font-bold text-slate-700 mb-1">عدد الشرائط في العلبة</label>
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
                  className="w-full px-3.5 py-2 rounded-xl border border-slate-300 text-sm font-bold"
                />
              </div>

              <div>
                <label className="block font-bold text-slate-700 mb-1">عدد الأقراص في الشريط</label>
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
                  className="w-full px-3.5 py-2 rounded-xl border border-slate-300 text-sm font-bold"
                />
              </div>

              <div className="sm:col-span-2 flex gap-4 pt-1">
                <label className="flex items-center gap-2 font-bold text-slate-700">
                  <input
                    type="checkbox"
                    checked={Boolean(editingProduct.allowStripSale)}
                    onChange={(e) =>
                      setEditingProduct({ ...editingProduct, allowStripSale: e.target.checked })
                    }
                    className="accent-teal-700"
                  />
                  <span>السماح ببيع الشريط</span>
                </label>
                <label className="flex items-center gap-2 font-bold text-slate-700">
                  <input
                    type="checkbox"
                    checked={Boolean(editingProduct.allowPieceSale)}
                    onChange={(e) =>
                      setEditingProduct({ ...editingProduct, allowPieceSale: e.target.checked })
                    }
                    className="accent-teal-700"
                  />
                  <span>السماح ببيع القرص/القطعة</span>
                </label>
              </div>

              {/* Optional Opening Stock on Creation */}
              {!editingProduct.id && (
                <div className="sm:col-span-2 bg-teal-50/70 border border-teal-100 rounded-2xl p-3 space-y-2">
                  <div className="font-extrabold text-teal-900">
                    رصيد افتتاحي سريع على الرف (اختياري):
                  </div>
                  <div className="grid grid-cols-3 gap-2">
                    <div>
                      <label className="block text-[11px] font-bold mb-1">عدد العلب الحالية</label>
                      <input
                        type="number"
                        min={0}
                        value={openingBoxes}
                        onChange={(e) => setOpeningBoxes(e.target.value)}
                        className="w-full px-2.5 py-1.5 rounded-xl border border-slate-300 bg-white font-bold"
                      />
                    </div>
                    <div>
                      <label className="block text-[11px] font-bold mb-1">صافي تكلفة العلبة</label>
                      <input
                        type="number"
                        min={0}
                        step="0.25"
                        value={openingNetCost}
                        onChange={(e) => setOpeningNetCost(e.target.value)}
                        className="w-full px-2.5 py-1.5 rounded-xl border border-slate-300 bg-white font-bold"
                      />
                    </div>
                    <div>
                      <label className="block text-[11px] font-bold mb-1">الصلاحية</label>
                      <input
                        type="date"
                        value={openingExpiry}
                        onChange={(e) => setOpeningExpiry(e.target.value)}
                        className="w-full px-2 py-1.5 rounded-xl border border-slate-300 bg-white font-bold"
                      />
                    </div>
                  </div>
                </div>
              )}
            </div>

            <button
              type="submit"
              className="w-full py-3.5 rounded-2xl bg-teal-700 hover:bg-teal-800 text-white font-black text-sm shadow-lg"
            >
              حفظ الصنف
            </button>
          </form>
        </div>
      )}

      {/* Quick Stocktaking (الجرد الفعلي والتسويات) Modal */}
      {adjustTarget && (
        <div className="fixed inset-0 z-50 bg-slate-950/75 backdrop-blur-sm flex items-end sm:items-center justify-center p-0 sm:p-4">
          <form
            onSubmit={handleConfirmAdjustment}
            className="bg-white w-full sm:max-w-sm rounded-t-3xl sm:rounded-3xl p-5 shadow-2xl space-y-3"
          >
            <div className="flex items-center justify-between">
              <h3 className="font-extrabold text-base">
                جرد وتسوية: {adjustTarget.product.name}
              </h3>
              <button
                type="button"
                onClick={() => setAdjustTarget(null)}
                className="p-1.5 rounded-full bg-slate-100"
              >
                <X className="w-4 h-4" />
              </button>
            </div>
            <p className="text-xs text-slate-500">
              تشغيلة {adjustTarget.batch.batchNumber} • الرصيد المسجل حالياً:{' '}
              <strong>
                {formatStockArabic(adjustTarget.product, adjustTarget.batch.quantityBaseUnits)}
              </strong>
            </p>

            <div className="grid grid-cols-2 gap-2.5 text-xs">
              <div>
                <label className="block font-bold text-slate-700 mb-1">العلب الفعلية على الرف</label>
                <input
                  type="number"
                  min={0}
                  value={adjBoxes}
                  onChange={(e) => setAdjBoxes(e.target.value)}
                  className="w-full px-3 py-2.5 rounded-xl border border-slate-300 font-black text-base text-center"
                />
              </div>
              {adjustTarget.product.stripsPerBox > 1 && (
                <div>
                  <label className="block font-bold text-slate-700 mb-1">شرائط مفردة إضافية</label>
                  <input
                    type="number"
                    min={0}
                    max={adjustTarget.product.stripsPerBox - 1}
                    value={adjStrips}
                    onChange={(e) => setAdjStrips(e.target.value)}
                    className="w-full px-3 py-2.5 rounded-xl border border-slate-300 font-black text-base text-center"
                  />
                </div>
              )}
            </div>

            <div>
              <label className="block text-xs font-bold text-slate-700 mb-1">سبب التسوية</label>
              <select
                value={adjReason}
                onChange={(e) => setAdjReason(e.target.value as AdjustmentReason)}
                className="w-full px-3 py-2.5 rounded-xl border border-slate-300 text-xs font-bold bg-white"
              >
                <option value="STOCKTAKE">مطابقة جرد فعلي (عجز / زيادة)</option>
                <option value="DAMAGED">تالف / كسر عبوة</option>
                <option value="EXPIRED_WRITE_OFF">عزل وتجنيب منتهي الصلاحية</option>
              </select>
            </div>

            <button
              type="submit"
              className="w-full py-3 rounded-2xl bg-teal-700 text-white font-black text-sm"
            >
              اعتماد الجرد الفعلي
            </button>
          </form>
        </div>
      )}
    </div>
  );
};
