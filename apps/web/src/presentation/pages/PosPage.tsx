import React, { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { useLiveQuery } from 'dexie-react-hooks';
import {
  AlertTriangle,
  Banknote,
  Ban,
  Camera,
  CheckCircle2,
  CreditCard,
  History,
  Minus,
  Plus,
  RotateCcw,
  Search,
  SplitSquareVertical,
  Trash2,
  X,
} from 'lucide-react';
import {
  allocateFefoForSale,
  formatStockArabic,
  getAvailableUnitsForProduct,
  getUnitLabelArabic,
  getUnitPriceFromBoxPrice,
  hasPermission,
  inspectProductBatches,
  roundMoney,
  type Batch,
  type PaymentMethod,
  type PaymentSplit,
  type Product,
  type SaleInvoice,
  type UnitType,
} from '@pharma/shared-domain';
import { localDb } from '../../infrastructure/db/DexieDatabase';
import { OfflinePharmacyService, type CartDraftItem } from '../../application/OfflinePharmacyService';
import { useHardwareBarcodeScanner } from '../../infrastructure/scanner/useHardwareScanner';
import {
  playErrorTone,
  playScanBeep,
  playSuccessChime,
} from '../../infrastructure/scanner/audioFeedback';
import { CameraScannerModal } from '../components/CameraScannerModal';
import { useApp } from '../context/AppContext';

export const PosPage: React.FC = () => {
  const { activePharmacy, activeUser, showToast } = useApp();
  const [searchQuery, setSearchQuery] = useState('');
  const [cart, setCart] = useState<CartDraftItem[]>([]);
  const [invoiceDiscount, setInvoiceDiscount] = useState<number>(0);
  const [scannerOpen, setScannerOpen] = useState(false);
  const [paymentModalOpen, setPaymentModalOpen] = useState(false);
  const [historyOpen, setHistoryOpen] = useState(false);
  const [lastCompletedSale, setLastCompletedSale] = useState<SaleInvoice | null>(null);

  // Split payment state inside drawer
  const [primaryMethod, setPrimaryMethod] = useState<PaymentMethod>('INSTAPAY');
  const [isSplitMode, setIsSplitMode] = useState(false);
  const [cashPart, setCashPart] = useState<string>('');
  const [secondMethod, setSecondMethod] = useState<PaymentMethod>('INSTAPAY');

  const searchInputRef = useRef<HTMLInputElement | null>(null);

  const products = useLiveQuery(async () => {
    if (!activePharmacy) return [];
    return localDb.products.where('pharmacyId').equals(activePharmacy.id).toArray();
  }, [activePharmacy?.id]) ?? [];

  const batches = useLiveQuery(async () => {
    if (!activePharmacy) return [];
    return localDb.batches.where('pharmacyId').equals(activePharmacy.id).toArray();
  }, [activePharmacy?.id]) ?? [];

  const recentSales = useLiveQuery(async () => {
    if (!activePharmacy) return [];
    const list = await localDb.sales.where('pharmacyId').equals(activePharmacy.id).toArray();
    return list.sort((a, b) => b.createdAt.localeCompare(a.createdAt)).slice(0, 15);
  }, [activePharmacy?.id]) ?? [];

  const batchesByProduct = useMemo(() => {
    const map = new Map<string, Batch[]>();
    for (const b of batches) {
      const arr = map.get(b.productId) ?? [];
      arr.push(b);
      map.set(b.productId, arr);
    }
    return map;
  }, [batches]);

  const addProductToCart = useCallback(
    (product: Product) => {
      const pBatches = batchesByProduct.get(product.id) ?? [];
      const inspection = inspectProductBatches(pBatches);

      if (inspection.totalSellableBaseUnits <= 0) {
        playErrorTone();
        if (inspection.totalExpiredBaseUnits > 0) {
          showToast(
            `⛔ محظور البيع: "${product.name}" منتهي الصلاحية بالكامل على الرف!`,
            'error'
          );
        } else {
          showToast(`نفد رصيد "${product.name}" من المخزن.`, 'error');
        }
        return;
      }

      playScanBeep();
      setCart((prev) => {
        const idx = prev.findIndex((c) => c.product.id === product.id);
        if (idx >= 0) {
          const existing = prev[idx];
          try {
            allocateFefoForSale({
              product,
              batches: pBatches,
              unitType: existing.unitType,
              unitQuantity: existing.unitQuantity + 1,
              preferredBatchId: existing.preferredBatchId,
            });
            const next = [...prev];
            next[idx] = { ...existing, unitQuantity: existing.unitQuantity + 1 };
            return next;
          } catch (err) {
            playErrorTone();
            showToast(err instanceof Error ? err.message : 'الرصيد لا يكفي', 'error');
            return prev;
          }
        }
        return [
          ...prev,
          {
            product,
            unitType: 'BOX',
            unitQuantity: 1,
            discountAmount: 0,
          },
        ];
      });
    },
    [batchesByProduct, showToast]
  );

  const handleBarcodeDetected = useCallback(
    (code: string) => {
      const clean = code.trim();
      const match = products.find((p) => p.barcode === clean);
      if (match) {
        addProductToCart(match);
        setSearchQuery('');
      } else {
        playErrorTone();
        showToast(`لم يتم العثور على صنف بالباركود: ${clean}`, 'error');
        setSearchQuery(clean);
      }
    },
    [products, addProductToCart, showToast]
  );

  // Automatic External USB / Bluetooth Barcode Scanner Listener
  useHardwareBarcodeScanner(handleBarcodeDetected, !scannerOpen && !paymentModalOpen);

  // Filtered quick-pick catalog
  const filteredProducts = useMemo(() => {
    const q = searchQuery.trim().toLowerCase();
    if (!q) return products.slice(0, 12);
    return products
      .filter(
        (p) =>
          p.name.toLowerCase().includes(q) ||
          p.activeIngredient.toLowerCase().includes(q) ||
          p.barcode.includes(q) ||
          p.category.toLowerCase().includes(q)
      )
      .slice(0, 14);
  }, [products, searchQuery]);

  // Compute live FEFO pricing for every cart line
  const evaluatedCart = useMemo(() => {
    return cart.map((item) => {
      const pBatches = batchesByProduct.get(item.product.id) ?? [];
      const inspection = inspectProductBatches(pBatches);
      try {
        const fefo = allocateFefoForSale({
          product: item.product,
          batches: pBatches,
          unitType: item.unitType,
          unitQuantity: item.unitQuantity,
          preferredBatchId: item.preferredBatchId,
        });
        const lineNet = roundMoney(Math.max(0, fefo.totalLinePrice - item.discountAmount));
        return {
          item,
          inspection,
          fefo,
          lineNet,
          error: null as string | null,
        };
      } catch (err) {
        return {
          item,
          inspection,
          fefo: null,
          lineNet: 0,
          error: err instanceof Error ? err.message : 'رصيد غير كافٍ',
        };
      }
    });
  }, [cart, batchesByProduct]);

  const cartSubtotal = useMemo(
    () => roundMoney(evaluatedCart.reduce((s, x) => s + x.lineNet, 0)),
    [evaluatedCart]
  );
  const cartNetTotal = useMemo(
    () => roundMoney(Math.max(0, cartSubtotal - Math.max(0, invoiceDiscount))),
    [cartSubtotal, invoiceDiscount]
  );

  const updateCartItem = (productId: string, updater: (prev: CartDraftItem) => CartDraftItem) => {
    setCart((prev) =>
      prev.map((item) => (item.product.id === productId ? updater(item) : item))
    );
  };

  const removeCartItem = (productId: string) => {
    setCart((prev) => prev.filter((item) => item.product.id !== productId));
  };

  const executeCheckout = useCallback(
    async (payments: PaymentSplit[]) => {
      if (!activePharmacy || !activeUser) return;
      try {
        const sale = await OfflinePharmacyService.completeSale({
          pharmacyId: activePharmacy.id,
          user: activeUser,
          cartItems: cart,
          invoiceDiscountAmount: invoiceDiscount,
          payments,
        });
        playSuccessChime();
        setCart([]);
        setInvoiceDiscount(0);
        setPaymentModalOpen(false);
        setIsSplitMode(false);
        setLastCompletedSale(sale);
        showToast(
          `تم البيع بنجاح (${sale.receiptNumber}) — الإجمالي ${sale.totalAmount} ج.م`,
          'success'
        );
      } catch (err) {
        playErrorTone();
        showToast(err instanceof Error ? err.message : 'تعذر إتمام البيع', 'error');
      }
    },
    [activePharmacy, activeUser, cart, invoiceDiscount, showToast]
  );

  // Desktop keyboard shortcuts: F2 focus search, F9 instant cash checkout
  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      if (e.key === 'F2') {
        e.preventDefault();
        searchInputRef.current?.focus();
      } else if (e.key === 'F9' && cart.length > 0 && !paymentModalOpen) {
        e.preventDefault();
        void executeCheckout([{ method: 'CASH', amount: cartNetTotal }]);
      }
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, [cart.length, cartNetTotal, executeCheckout, paymentModalOpen]);

  const handleReturnOrVoid = async (saleId: string, mode: 'RETURN' | 'VOID') => {
    if (!activePharmacy || !activeUser) return;
    try {
      await OfflinePharmacyService.returnOrVoidSale({
        pharmacyId: activePharmacy.id,
        user: activeUser,
        saleId,
        mode,
      });
      showToast(
        mode === 'VOID' ? 'تم إلغاء الفاتورة وإرجاع الرصيد للمخزن' : 'تم تسجيل مرتجع العميل بنجاح',
        'success'
      );
    } catch (err) {
      showToast(err instanceof Error ? err.message : 'فشلت العملية', 'error');
    }
  };

  return (
    <div className="p-3 sm:p-5 max-w-6xl mx-auto">
      <div className="grid grid-cols-1 lg:grid-cols-12 gap-4 items-start">
        {/* Right Column (7 cols on Desktop): Instant Search, Camera Scan & Drug Touch Grid */}
        <div className="lg:col-span-7 space-y-3">
          {/* Top Search + Camera Scan + History Button */}
          <div className="flex gap-2">
            <div className="relative flex-1">
              <Search className="w-5 h-5 text-slate-400 absolute right-3.5 top-1/2 -translate-y-1/2 pointer-events-none" />
              <input
                ref={searchInputRef}
                type="text"
                data-scanner-ready="true"
                value={searchQuery}
                onChange={(e) => setSearchQuery(e.target.value)}
                onKeyDown={(e) => {
                  if (e.key === 'Enter' && searchQuery.trim()) {
                    const exactBarcode = products.find((p) => p.barcode === searchQuery.trim());
                    if (exactBarcode) {
                      addProductToCart(exactBarcode);
                      setSearchQuery('');
                    } else if (filteredProducts.length === 1) {
                      addProductToCart(filteredProducts[0]);
                      setSearchQuery('');
                    }
                  }
                }}
                placeholder="ابحث باسم الدواء، المادة الفعالة، أو الباركود (F2)..."
                className="w-full pr-11 pl-9 py-3.5 rounded-2xl bg-white border border-slate-300 shadow-sm text-sm font-semibold focus:outline-none focus:ring-2 focus:ring-teal-600"
              />
              {searchQuery && (
                <button
                  type="button"
                  onClick={() => setSearchQuery('')}
                  className="absolute left-3 top-1/2 -translate-y-1/2 text-slate-400 hover:text-slate-600"
                >
                  <X className="w-4 h-4" />
                </button>
              )}
            </div>

            <button
              type="button"
              onClick={() => setScannerOpen(true)}
              className="px-4 py-3.5 rounded-2xl bg-teal-700 hover:bg-teal-800 active:scale-95 text-white font-bold text-sm shadow-sm flex items-center gap-1.5 shrink-0"
              title="مسح الباركود بكاميرا الموبايل"
            >
              <Camera className="w-5 h-5" />
              <span className="hidden sm:inline">باركود</span>
            </button>

            <button
              type="button"
              onClick={() => setHistoryOpen(true)}
              className="px-3.5 py-3.5 rounded-2xl bg-white hover:bg-slate-100 text-slate-700 border border-slate-300 font-bold text-sm shadow-sm flex items-center gap-1.5 shrink-0"
              title="سجل الفواتير والمرتجعات"
            >
              <History className="w-5 h-5" />
              <span className="hidden sm:inline">المرتجعات</span>
            </button>
          </div>

          {/* Last Sale Quick Feedback Strip */}
          {lastCompletedSale && cart.length === 0 && (
            <div className="bg-emerald-50 border border-emerald-200 rounded-2xl px-4 py-2.5 flex items-center justify-between text-xs">
              <div className="flex items-center gap-2 font-bold text-emerald-900">
                <CheckCircle2 className="w-4 h-4 text-emerald-600 shrink-0" />
                <span>
                  آخر فاتورة: {lastCompletedSale.receiptNumber} • {lastCompletedSale.totalAmount} ج.م
                </span>
              </div>
              <button
                type="button"
                onClick={() => setLastCompletedSale(null)}
                className="text-emerald-700 hover:underline font-bold"
              >
                إخفاء
              </button>
            </div>
          )}

          {/* Fast 1-Tap Product Cards Grid */}
          <div className="grid grid-cols-1 sm:grid-cols-2 gap-2.5">
            {filteredProducts.map((product) => {
              const pBatches = batchesByProduct.get(product.id) ?? [];
              const inspection = inspectProductBatches(pBatches);
              const isOutOfStock = inspection.totalSellableBaseUnits <= 0;
              const isOnlyExpired = isOutOfStock && inspection.totalExpiredBaseUnits > 0;
              const activeBoxPrice =
                inspection.primaryFefoBatch?.salePricePerBox ?? product.defaultBoxSalePrice;
              const inCart = cart.find((c) => c.product.id === product.id);

              return (
                <button
                  key={product.id}
                  type="button"
                  onClick={() => addProductToCart(product)}
                  className={`text-right p-3.5 rounded-2xl border transition-all active:scale-[0.99] flex flex-col justify-between gap-2 ${
                    isOnlyExpired
                      ? 'bg-red-50/70 border-red-200 opacity-90'
                      : isOutOfStock
                        ? 'bg-slate-100 border-slate-200 opacity-65'
                        : inCart
                          ? 'bg-teal-50/70 border-teal-500 ring-1 ring-teal-500 shadow-sm'
                          : 'bg-white border-slate-200 hover:border-teal-400 shadow-sm'
                  }`}
                >
                  <div className="flex items-start justify-between gap-2 w-full">
                    <div className="min-w-0">
                      <div className="font-extrabold text-sm text-slate-900 truncate">
                        {product.name}
                      </div>
                      <div className="text-[11px] text-slate-500 truncate">
                        {product.activeIngredient}
                      </div>
                    </div>
                    <div className="text-left shrink-0">
                      <div className="font-black text-base text-teal-800">
                        {activeBoxPrice} <span className="text-[11px] font-bold">ج.م</span>
                      </div>
                      {product.allowStripSale && product.stripsPerBox > 1 && (
                        <div className="text-[10px] text-slate-500 font-semibold">
                          الشريط: {getUnitPriceFromBoxPrice(product, activeBoxPrice, 'STRIP')} ج
                        </div>
                      )}
                    </div>
                  </div>

                  <div className="flex items-center justify-between gap-1.5 pt-1 border-t border-slate-100 w-full">
                    {isOnlyExpired ? (
                      <span className="inline-flex items-center gap-1 px-2 py-0.5 rounded-lg bg-red-100 text-red-800 text-[11px] font-extrabold">
                        <Ban className="w-3 h-3" />
                        منتهي الصلاحية (محظور)
                      </span>
                    ) : (
                      <span
                        className={`text-xs font-bold ${
                          isOutOfStock ? 'text-slate-400' : 'text-slate-700'
                        }`}
                      >
                        {formatStockArabic(product, inspection.totalSellableBaseUnits)}
                      </span>
                    )}

                    {inspection.hasMultiplePrices && (
                      <span className="inline-flex items-center gap-1 px-2 py-0.5 rounded-lg bg-amber-100 text-amber-900 text-[10px] font-extrabold">
                        <AlertTriangle className="w-3 h-3" />
                        تسعيرتان ({inspection.distinctSalePrices.join(' / ')} ج)
                      </span>
                    )}
                  </div>
                </button>
              );
            })}

            {filteredProducts.length === 0 && (
              <div className="sm:col-span-2 bg-white rounded-2xl border border-slate-200 p-8 text-center text-sm text-slate-500">
                لا يوجد صنف مطابق للبحث «{searchQuery}». يمكنك إضافته فوراً من تبويب المخزن.
              </div>
            )}
          </div>
        </div>

        {/* Left Column (5 cols on Desktop): Active Sale Invoice & 1-Tap Checkout */}
        <div className="lg:col-span-5 bg-white rounded-3xl border border-slate-200 shadow-md overflow-hidden sticky top-20">
          <div className="px-4 py-3.5 bg-slate-900 text-white flex items-center justify-between">
            <div className="font-extrabold text-sm flex items-center gap-2">
              <span>فاتورة البيع الحالية</span>
              {cart.length > 0 && (
                <span className="px-2 py-0.5 rounded-full bg-teal-500 text-slate-950 text-xs font-black">
                  {cart.length}
                </span>
              )}
            </div>
            {cart.length > 0 && (
              <button
                type="button"
                onClick={() => {
                  setCart([]);
                  setInvoiceDiscount(0);
                }}
                className="text-xs text-red-300 hover:text-red-200 font-bold flex items-center gap-1"
              >
                <Trash2 className="w-3.5 h-3.5" />
                <span>تفريغ</span>
              </button>
            )}
          </div>

          {/* Cart Items */}
          <div className="divide-y divide-slate-100 max-h-[52vh] overflow-y-auto">
            {evaluatedCart.length === 0 ? (
              <div className="p-8 text-center space-y-2">
                <p className="text-sm font-bold text-slate-500">
                  اضغط على أي دواء أو امسح الباركود لبدء البيع فوراً
                </p>
                <p className="text-xs text-slate-400">
                  الصرف يتم تلقائياً من التشغيلة الأقرب انتهاءً (FEFO) مع دعم تجزئة الشريط والقرص بلمسة واحدة
                </p>
              </div>
            ) : (
              evaluatedCart.map(({ item, inspection, fefo, lineNet, error }) => {
                const units = getAvailableUnitsForProduct(item.product);
                const activeBoxPrice =
                  (item.preferredBatchId
                    ? inspection.sellableBatches.find((b) => b.id === item.preferredBatchId)
                        ?.salePricePerBox
                    : inspection.primaryFefoBatch?.salePricePerBox) ??
                  item.product.defaultBoxSalePrice;

                return (
                  <div key={item.product.id} className="p-3.5 space-y-2.5">
                    <div className="flex items-start justify-between gap-2">
                      <div className="min-w-0">
                        <div className="font-extrabold text-sm text-slate-900">
                          {item.product.name}
                        </div>
                        {fefo && (
                          <div className="text-[11px] text-slate-500 font-medium">
                            تشغيلة FEFO: {fefo.allocations.map((a) => a.batchNumber).join(' + ')} (صلاحية{' '}
                            {fefo.allocations[0]?.expiryDate.slice(0, 7)})
                          </div>
                        )}
                      </div>
                      <button
                        type="button"
                        onClick={() => removeCartItem(item.product.id)}
                        className="p-1.5 text-slate-400 hover:text-red-600 rounded-lg"
                        aria-label="حذف الصنف"
                      >
                        <X className="w-4 h-4" />
                      </button>
                    </div>

                    {/* 1-Tap Unit Fractioning Pills (علبة / شريط / قرص) */}
                    {units.length > 1 && (
                      <div className="flex gap-1.5">
                        {units.map((u) => {
                          const uPrice = getUnitPriceFromBoxPrice(
                            item.product,
                            activeBoxPrice,
                            u.type
                          );
                          const selected = item.unitType === u.type;
                          return (
                            <button
                              key={u.type}
                              type="button"
                              onClick={() =>
                                updateCartItem(item.product.id, (prev) => ({
                                  ...prev,
                                  unitType: u.type as UnitType,
                                  unitQuantity: 1,
                                }))
                              }
                              className={`flex-1 py-1.5 px-2 rounded-xl text-xs font-bold border transition-all ${
                                selected
                                  ? 'bg-teal-700 text-white border-teal-700 shadow-sm'
                                  : 'bg-slate-50 text-slate-700 border-slate-200 hover:bg-slate-100'
                              }`}
                            >
                              {u.label} ({uPrice} ج)
                            </button>
                          );
                        })}
                      </div>
                    )}

                    {/* Multi-Price Shelf Selector ("أزمة التسعيرتين") */}
                    {inspection.hasMultiplePrices && (
                      <div className="bg-amber-50 border border-amber-200 rounded-xl p-2 space-y-1.5">
                        <div className="text-[11px] font-extrabold text-amber-900 flex items-center gap-1">
                          <AlertTriangle className="w-3.5 h-3.5 shrink-0" />
                          <span>يوجد تسعيرتان على الرف — اختر السعر المكتوب على العلبة:</span>
                        </div>
                        <div className="flex flex-wrap gap-1.5">
                          {inspection.sellableBatches.map((b, bIdx) => {
                            const isSelected = item.preferredBatchId
                              ? item.preferredBatchId === b.id
                              : bIdx === 0;
                            return (
                              <button
                                key={b.id}
                                type="button"
                                onClick={() =>
                                  updateCartItem(item.product.id, (prev) => ({
                                    ...prev,
                                    preferredBatchId: b.id,
                                  }))
                                }
                                className={`px-2.5 py-1 rounded-lg text-[11px] font-bold border ${
                                  isSelected
                                    ? 'bg-amber-600 text-white border-amber-700'
                                    : 'bg-white text-amber-950 border-amber-300'
                                }`}
                              >
                                {b.salePricePerBox} ج.م ({b.batchNumber} •{' '}
                                {formatStockArabic(item.product, b.quantityBaseUnits)})
                              </button>
                            );
                          })}
                        </div>
                      </div>
                    )}

                    {error && (
                      <div className="text-xs font-bold text-red-600 bg-red-50 px-2.5 py-1.5 rounded-xl">
                        {error}
                      </div>
                    )}

                    {/* Quantity Stepper + Line Total */}
                    <div className="flex items-center justify-between pt-1">
                      <div className="flex items-center gap-2">
                        <button
                          type="button"
                          onClick={() =>
                            updateCartItem(item.product.id, (prev) => ({
                              ...prev,
                              unitQuantity: Math.max(1, prev.unitQuantity - 1),
                            }))
                          }
                          className="w-9 h-9 rounded-xl bg-slate-100 hover:bg-slate-200 flex items-center justify-center text-slate-800 font-bold active:scale-95"
                        >
                          <Minus className="w-4 h-4" />
                        </button>
                        <span className="min-w-[3.5rem] text-center font-black text-base text-slate-900">
                          {item.unitQuantity}{' '}
                          <span className="text-xs font-bold text-slate-500">
                            {getUnitLabelArabic(item.unitType)}
                          </span>
                        </span>
                        <button
                          type="button"
                          onClick={() =>
                            updateCartItem(item.product.id, (prev) => ({
                              ...prev,
                              unitQuantity: prev.unitQuantity + 1,
                            }))
                          }
                          className="w-9 h-9 rounded-xl bg-teal-100 hover:bg-teal-200 flex items-center justify-center text-teal-900 font-bold active:scale-95"
                        >
                          <Plus className="w-4 h-4" />
                        </button>
                      </div>

                      <div className="text-left">
                        <div className="font-black text-base text-slate-900">{lineNet} ج.م</div>
                      </div>
                    </div>
                  </div>
                );
              })
            )}
          </div>

          {/* Instant Thumb Checkout Footer */}
          {cart.length > 0 && (
            <div className="p-4 bg-slate-50 border-t border-slate-200 space-y-3">
              <div className="flex items-center justify-between gap-2 text-xs">
                <span className="font-bold text-slate-600">خصم على الفاتورة (ج.م):</span>
                <input
                  type="number"
                  min={0}
                  step="0.5"
                  value={invoiceDiscount || ''}
                  onChange={(e) => setInvoiceDiscount(Math.max(0, Number(e.target.value || 0)))}
                  placeholder="0"
                  className="w-24 px-2.5 py-1.5 rounded-xl border border-slate-300 text-center font-bold text-sm bg-white"
                />
              </div>

              <div className="flex items-center justify-between">
                <span className="text-sm font-extrabold text-slate-700">الإجمالي المطلوب:</span>
                <span className="text-2xl font-black text-teal-800">{cartNetTotal} ج.م</span>
              </div>

              <div className="grid grid-cols-12 gap-2">
                {/* 1-Tap Instant Cash Sale (80% of pharmacy transactions!) */}
                <button
                  type="button"
                  disabled={evaluatedCart.some((x) => Boolean(x.error))}
                  onClick={() =>
                    void executeCheckout([{ method: 'CASH', amount: cartNetTotal }])
                  }
                  className="col-span-8 py-3.5 px-4 rounded-2xl bg-teal-700 hover:bg-teal-800 active:scale-[0.98] text-white font-black text-sm sm:text-base shadow-lg shadow-teal-700/25 flex items-center justify-center gap-2 disabled:opacity-50"
                >
                  <Banknote className="w-5 h-5" />
                  <span>تحصيل نقدي ({cartNetTotal} ج)</span>
                </button>

                {/* InstaPay / Wallet / Visa / Split Payment */}
                <button
                  type="button"
                  disabled={evaluatedCart.some((x) => Boolean(x.error))}
                  onClick={() => {
                    setCashPart(String(Math.floor(cartNetTotal / 2)));
                    setPaymentModalOpen(true);
                  }}
                  className="col-span-4 py-3.5 px-2.5 rounded-2xl bg-slate-900 hover:bg-slate-800 text-white font-bold text-xs flex flex-col items-center justify-center leading-tight disabled:opacity-50"
                >
                  <SplitSquareVertical className="w-4 h-4 mb-0.5 text-teal-300" />
                  <span>إنستاباي / تقسيم</span>
                </button>
              </div>
            </div>
          )}
        </div>
      </div>

      {/* Camera Barcode Modal */}
      <CameraScannerModal
        isOpen={scannerOpen}
        onClose={() => setScannerOpen(false)}
        onDetected={handleBarcodeDetected}
      />

      {/* InstaPay / Wallet / Card & Split Payment Drawer */}
      {paymentModalOpen && (
        <div className="fixed inset-0 z-50 bg-slate-950/75 backdrop-blur-sm flex items-end sm:items-center justify-center p-0 sm:p-4">
          <div className="bg-white w-full sm:max-w-md rounded-t-3xl sm:rounded-3xl p-5 shadow-2xl space-y-4">
            <div className="flex items-center justify-between">
              <h3 className="font-extrabold text-base text-slate-900">
                دفع إلكتروني أو تقسيم الدفع ({cartNetTotal} ج.م)
              </h3>
              <button
                type="button"
                onClick={() => setPaymentModalOpen(false)}
                className="p-1.5 rounded-full bg-slate-100 text-slate-600"
              >
                <X className="w-5 h-5" />
              </button>
            </div>

            <div className="grid grid-cols-2 bg-slate-100 p-1 rounded-2xl text-xs font-bold">
              <button
                type="button"
                onClick={() => setIsSplitMode(false)}
                className={`py-2.5 rounded-xl ${
                  !isSplitMode ? 'bg-teal-700 text-white shadow' : 'text-slate-600'
                }`}
              >
                وسيلة دفع واحدة
              </button>
              <button
                type="button"
                onClick={() => setIsSplitMode(true)}
                className={`py-2.5 rounded-xl ${
                  isSplitMode ? 'bg-teal-700 text-white shadow' : 'text-slate-600'
                }`}
              >
                تقسيم (نقدي + إلكتروني)
              </button>
            </div>

            {!isSplitMode ? (
              <div className="space-y-3">
                <div className="grid grid-cols-3 gap-2">
                  {(
                    [
                      { id: 'INSTAPAY', label: 'InstaPay' },
                      { id: 'WALLET', label: 'محفظة موبايل' },
                      { id: 'CARD', label: 'فيزا / كارت' },
                    ] as { id: PaymentMethod; label: string }[]
                  ).map((m) => (
                    <button
                      key={m.id}
                      type="button"
                      onClick={() => setPrimaryMethod(m.id)}
                      className={`py-3 px-2 rounded-2xl border text-xs font-extrabold flex flex-col items-center gap-1 ${
                        primaryMethod === m.id
                          ? 'border-teal-600 bg-teal-50 text-teal-900'
                          : 'border-slate-200 text-slate-700'
                      }`}
                    >
                      <CreditCard className="w-4 h-4" />
                      <span>{m.label}</span>
                    </button>
                  ))}
                </div>
                <button
                  type="button"
                  onClick={() =>
                    void executeCheckout([{ method: primaryMethod, amount: cartNetTotal }])
                  }
                  className="w-full py-3.5 rounded-2xl bg-teal-700 hover:bg-teal-800 text-white font-black text-sm shadow-lg"
                >
                  تأكيد التحصيل ({cartNetTotal} ج.م - {primaryMethod})
                </button>
              </div>
            ) : (
              <div className="space-y-3">
                <div>
                  <label className="block text-xs font-bold text-slate-700 mb-1">
                    المبلغ المدفوع نقداً (كاش):
                  </label>
                  <input
                    type="number"
                    min={0}
                    max={cartNetTotal}
                    step="0.5"
                    value={cashPart}
                    onChange={(e) => setCashPart(e.target.value)}
                    className="w-full px-4 py-2.5 rounded-xl border border-slate-300 font-black text-base text-center"
                  />
                </div>
                <div className="flex items-center justify-between text-xs font-bold bg-slate-50 p-3 rounded-xl border border-slate-200">
                  <span>المتبقي إلكترونياً:</span>
                  <span className="text-base font-black text-teal-800">
                    {roundMoney(Math.max(0, cartNetTotal - Number(cashPart || 0)))} ج.م
                  </span>
                </div>
                <div className="grid grid-cols-3 gap-2">
                  {(
                    [
                      { id: 'INSTAPAY', label: 'InstaPay' },
                      { id: 'WALLET', label: 'محفظة' },
                      { id: 'CARD', label: 'فيزا' },
                    ] as { id: PaymentMethod; label: string }[]
                  ).map((m) => (
                    <button
                      key={m.id}
                      type="button"
                      onClick={() => setSecondMethod(m.id)}
                      className={`py-2.5 rounded-xl border text-xs font-bold ${
                        secondMethod === m.id
                          ? 'border-teal-600 bg-teal-50 text-teal-900'
                          : 'border-slate-200 text-slate-700'
                      }`}
                    >
                      {m.label}
                    </button>
                  ))}
                </div>
                <button
                  type="button"
                  onClick={() => {
                    const cashVal = roundMoney(
                      Math.min(cartNetTotal, Math.max(0, Number(cashPart || 0)))
                    );
                    const remVal = roundMoney(cartNetTotal - cashVal);
                    const splits: PaymentSplit[] = [];
                    if (cashVal > 0) splits.push({ method: 'CASH', amount: cashVal });
                    if (remVal > 0) splits.push({ method: secondMethod, amount: remVal });
                    void executeCheckout(splits);
                  }}
                  className="w-full py-3.5 rounded-2xl bg-teal-700 hover:bg-teal-800 text-white font-black text-sm shadow-lg"
                >
                  إتمام البيع المقسّم ({cartNetTotal} ج.م)
                </button>
              </div>
            )}
          </div>
        </div>
      )}

      {/* Recent Sales & 1-Tap Customer Return Drawer */}
      {historyOpen && (
        <div className="fixed inset-0 z-50 bg-slate-950/75 backdrop-blur-sm flex items-end sm:items-center justify-center p-0 sm:p-4">
          <div className="bg-white w-full sm:max-w-lg rounded-t-3xl sm:rounded-3xl overflow-hidden shadow-2xl max-h-[85vh] flex flex-col">
            <div className="px-5 py-4 border-b border-slate-100 flex items-center justify-between">
              <h3 className="font-extrabold text-base text-slate-900">
                آخر المبيعات ومرتجعات العملاء
              </h3>
              <button
                type="button"
                onClick={() => setHistoryOpen(false)}
                className="p-1.5 rounded-full bg-slate-100 text-slate-600"
              >
                <X className="w-5 h-5" />
              </button>
            </div>

            <div className="p-4 overflow-y-auto divide-y divide-slate-100 space-y-3">
              {recentSales.length === 0 ? (
                <p className="text-center text-sm text-slate-500 py-8">لا توجد مبيعات مسجلة بعد.</p>
              ) : (
                recentSales.map((sale) => (
                  <div key={sale.id} className="pt-3 first:pt-0 space-y-2">
                    <div className="flex items-center justify-between">
                      <div>
                        <span className="font-black text-sm text-slate-900">
                          {sale.receiptNumber}
                        </span>
                        <span className="text-xs text-slate-500 mr-2">
                          {new Date(sale.createdAt).toLocaleTimeString('ar-EG', {
                            hour: '2-digit',
                            minute: '2-digit',
                          })}{' '}
                          • {sale.createdByUserName}
                        </span>
                      </div>
                      <div className="flex items-center gap-2">
                        <span className="font-black text-sm text-teal-800">
                          {sale.totalAmount} ج.م
                        </span>
                        {sale.status !== 'COMPLETED' && (
                          <span className="px-2 py-0.5 rounded-full text-[10px] font-bold bg-red-100 text-red-800">
                            {sale.status === 'RETURNED' ? 'مرتجع' : 'ملغاة'}
                          </span>
                        )}
                      </div>
                    </div>

                    <div className="text-xs text-slate-600">
                      {sale.items
                        .map(
                          (i) => `${i.productName} (${i.unitQuantity} ${getUnitLabelArabic(i.unitType)})`
                        )
                        .join(' ، ')}
                    </div>

                    {sale.status === 'COMPLETED' && (
                      <div className="flex gap-2 pt-1">
                        <button
                          type="button"
                          onClick={() => void handleReturnOrVoid(sale.id, 'RETURN')}
                          className="px-3 py-1.5 rounded-xl bg-amber-50 hover:bg-amber-100 text-amber-900 border border-amber-200 text-xs font-bold flex items-center gap-1"
                        >
                          <RotateCcw className="w-3.5 h-3.5" />
                          <span>مرتجع عميل</span>
                        </button>
                        {activeUser && hasPermission(activeUser.role, 'POS_VOID_INVOICE') && (
                          <button
                            type="button"
                            onClick={() => void handleReturnOrVoid(sale.id, 'VOID')}
                            className="px-3 py-1.5 rounded-xl bg-red-50 hover:bg-red-100 text-red-700 border border-red-200 text-xs font-bold"
                          >
                            إلغاء نهائي (للمالك)
                          </button>
                        )}
                      </div>
                    )}
                  </div>
                ))
              )}
            </div>
          </div>
        </div>
      )}
    </div>
  );
};
