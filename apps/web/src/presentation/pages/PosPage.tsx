import React, { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { useLiveQuery } from 'dexie-react-hooks';
import {
  AlertTriangle,
  Banknote,
  Ban,
  Camera,
  CheckCircle2,
  ChevronDown,
  CreditCard,
  History,
  Minus,
  Pin,
  PinOff,
  Plus,
  Receipt,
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
  getPaymentMethodLabel,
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
import {
  OfflinePharmacyService,
  type CartDraftItem,
} from '../../application/OfflinePharmacyService';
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
  const invoiceSectionRef = useRef<HTMLDivElement | null>(null);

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

  const canSell = activeUser ? hasPermission(activeUser, 'POS_SELL') : false;
  const canReturn = activeUser ? hasPermission(activeUser, 'POS_RETURN') : false;
  const canVoid = activeUser ? hasPermission(activeUser, 'POS_VOID_INVOICE') : false;
  const canViewAllSales = activeUser ? hasPermission(activeUser, 'SALES_VIEW_ALL') : false;
  const canEditCatalog = activeUser ? hasPermission(activeUser, 'CATALOG_EDIT') : false;

  const localPinsKey =
    activePharmacy && activeUser
      ? `pharma_local_pins:${activePharmacy.id}:${activeUser.id}`
      : null;

  const [localPinnedIds, setLocalPinnedIds] = useState<string[]>([]);

  useEffect(() => {
    if (!localPinsKey) {
      setLocalPinnedIds([]);
      return;
    }
    try {
      const raw = localStorage.getItem(localPinsKey);
      const parsed = raw ? JSON.parse(raw) : [];
      setLocalPinnedIds(Array.isArray(parsed) ? parsed.filter((x) => typeof x === 'string') : []);
    } catch {
      setLocalPinnedIds([]);
    }
  }, [localPinsKey]);

  const isProductPinned = useCallback(
    (product: Product) => Boolean(product.isPinned) || localPinnedIds.includes(product.id),
    [localPinnedIds]
  );

  const togglePinProduct = useCallback(
    async (product: Product) => {
      if (!activePharmacy || !activeUser) return;
      const currentlyPinned = isProductPinned(product);
      const nextPinned = !currentlyPinned;

      if (canEditCatalog) {
        try {
          await OfflinePharmacyService.upsertProduct({
            pharmacyId: activePharmacy.id,
            user: activeUser,
            product: {
              ...product,
              isPinned: nextPinned,
            },
          });
          // Clean up any stale local pin when unpinning globally
          if (!nextPinned && localPinsKey && localPinnedIds.includes(product.id)) {
            const nextLocal = localPinnedIds.filter((id) => id !== product.id);
            setLocalPinnedIds(nextLocal);
            localStorage.setItem(localPinsKey, JSON.stringify(nextLocal));
          }
          showToast(
            nextPinned
              ? `تم تثبيت "${product.name}" في البيع السريع`
              : `تم إلغاء تثبيت "${product.name}"`,
            'success'
          );
        } catch (err) {
          showToast(err instanceof Error ? err.message : 'تعذر تحديث التثبيت', 'error');
        }
        return;
      }

      if (!localPinsKey) return;
      const nextLocal = nextPinned
        ? [...new Set([...localPinnedIds, product.id])]
        : localPinnedIds.filter((id) => id !== product.id);
      setLocalPinnedIds(nextLocal);
      localStorage.setItem(localPinsKey, JSON.stringify(nextLocal));
      showToast(
        nextPinned
          ? `تم تثبيت "${product.name}" على جهازك`
          : `تم إلغاء تثبيت "${product.name}"`,
        'success'
      );
    },
    [activePharmacy, activeUser, canEditCatalog, isProductPinned, localPinsKey, localPinnedIds, showToast]
  );

  const recentSales =
    useLiveQuery(async () => {
      if (!activePharmacy || !activeUser) return [];
      const list = await localDb.sales.where('pharmacyId').equals(activePharmacy.id).toArray();
      const scoped = canViewAllSales
        ? list
        : list.filter((s) => s.createdByUserId === activeUser.id);
      return scoped.sort((a, b) => b.createdAt.localeCompare(a.createdAt)).slice(0, 25);
    }, [activePharmacy?.id, activeUser?.id, canViewAllSales]) ?? [];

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
            `محظور البيع: "${product.name}" منتهي الصلاحية بالكامل على الرف!`,
            'error'
          );
        } else {
          showToast(`نفد رصيد "${product.name}" من المخزن.`, 'error');
        }
        setSearchQuery('');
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
      setSearchQuery('');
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
        setSearchQuery('');
      }
    },
    [products, addProductToCart, showToast]
  );

  // Automatic External USB / Bluetooth Barcode Scanner Listener
  useHardwareBarcodeScanner(handleBarcodeDetected, !scannerOpen && !paymentModalOpen);

  const pinnedProducts = useMemo(
    () => products.filter((p) => isProductPinned(p)),
    [products, isProductPinned]
  );

  // Filtered quick-pick catalog (pinned fast-movers always appear first when not searching)
  const filteredProducts = useMemo(() => {
    const q = searchQuery.trim().toLowerCase();
    if (!q) {
      const sorted = [...products].sort((a, b) => {
        const ap = isProductPinned(a) ? 1 : 0;
        const bp = isProductPinned(b) ? 1 : 0;
        if (bp !== ap) return bp - ap;
        return a.name.localeCompare(b.name);
      });
      return sorted.slice(0, 12);
    }
    return products
      .filter(
        (p) =>
          p.name.toLowerCase().includes(q) ||
          p.activeIngredient.toLowerCase().includes(q) ||
          p.barcode.includes(q) ||
          p.category.toLowerCase().includes(q)
      )
      .slice(0, 14);
  }, [products, searchQuery, isProductPinned]);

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

  const hasCartErrors = useMemo(
    () => evaluatedCart.some((x) => Boolean(x.error)),
    [evaluatedCart]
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
        setSearchQuery('');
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
    <div className={`p-3 sm:p-5 max-w-6xl mx-auto ${cart.length > 0 ? 'pb-20 lg:pb-5' : ''}`}>
      <div className="grid grid-cols-1 lg:grid-cols-12 gap-4 lg:gap-5 items-start">
        {/* Right Column (7 cols on Desktop): Instant Search, Camera Scan & Drug Touch Grid */}
        <div className="lg:col-span-7 space-y-3.5">
          {/* Top Camera Scan + Search + History Button */}
          <div className="flex gap-1.5 sm:gap-2">
            <button
              type="button"
              onClick={() => setScannerOpen(true)}
              className="ps-btn-primary min-h-[46px] px-3 sm:px-4 shrink-0"
              title="مسح الباركود بكاميرا الموبايل"
              aria-label="مسح الباركود بالكاميرا"
            >
              <Camera className="w-5 h-5 shrink-0" />
              <span className="hidden sm:inline">باركود</span>
            </button>

            <div className="relative flex-1 min-w-0">
              <Search className="w-4 h-4 sm:w-5 sm:h-5 text-slate-400 absolute right-3.5 top-1/2 -translate-y-1/2 pointer-events-none" />
              <input
                ref={searchInputRef}
                type="text"
                data-scanner-ready="true"
                value={searchQuery}
                onChange={(e) => setSearchQuery(e.target.value)}
                onKeyDown={(e) => {
                  if (e.key === 'Enter' && searchQuery.trim()) {
                    const q = searchQuery.trim();
                    const exactBarcode = products.find((p) => p.barcode === q);
                    if (exactBarcode) {
                      e.preventDefault();
                      addProductToCart(exactBarcode);
                      setSearchQuery('');
                    } else if (filteredProducts.length === 1) {
                      e.preventDefault();
                      addProductToCart(filteredProducts[0]);
                      setSearchQuery('');
                    } else if (filteredProducts.length === 0) {
                      e.preventDefault();
                      playErrorTone();
                      showToast(`لا يوجد صنف مطابق للبحث: ${q}`, 'error');
                      setSearchQuery('');
                    }
                  }
                }}
                placeholder="ابحث باسم الدواء، المادة الفعالة، أو الباركود..."
                aria-label="البحث عن دواء أو باركود"
                className="w-full min-h-[46px] pr-10 pl-9 py-2.5 rounded-xl bg-white border border-slate-300 shadow-ps-card text-sm font-bold text-ps-navy placeholder:text-slate-400 placeholder:font-normal focus:outline-none focus:border-brand-600 focus:ring-2 focus:ring-brand-600/20"
              />
              {searchQuery && (
                <button
                  type="button"
                  onClick={() => setSearchQuery('')}
                  aria-label="مسح البحث"
                  className="absolute left-2.5 top-1/2 -translate-y-1/2 w-6 h-6 rounded-md flex items-center justify-center text-slate-400 hover:text-slate-700 hover:bg-slate-100"
                >
                  <X className="w-4 h-4" />
                </button>
              )}
            </div>

            <button
              type="button"
              onClick={() => setHistoryOpen(true)}
              className="ps-btn-secondary min-h-[46px] px-3 sm:px-3.5 shrink-0"
              title="سجل الفواتير والمرتجعات"
              aria-label="سجل الفواتير والمرتجعات"
            >
              <History className="w-5 h-5 shrink-0 text-slate-600" />
              <span className="hidden sm:inline">المرتجعات</span>
            </button>
          </div>

          {/* Last Sale Quick Feedback Strip */}
          {lastCompletedSale && cart.length === 0 && (
            <div className="bg-emerald-50 border border-emerald-200 rounded-xl px-3.5 py-2.5 flex items-center justify-between gap-2 text-xs">
              <div className="flex items-center gap-2 font-extrabold text-emerald-950 min-w-0">
                <CheckCircle2 className="w-4 h-4 text-emerald-600 shrink-0" />
                <span className="truncate ps-num">
                  آخر فاتورة: <span className="ps-code">{lastCompletedSale.receiptNumber}</span> •{' '}
                  {lastCompletedSale.totalAmount} ج.م
                </span>
              </div>
              <button
                type="button"
                onClick={() => setLastCompletedSale(null)}
                className="text-emerald-800 hover:underline font-extrabold shrink-0"
              >
                إخفاء
              </button>
            </div>
          )}

          {/* Pinned Fast-Moving Medicines Strip (1-Tap Quick Sale) */}
          {pinnedProducts.length > 0 && (
            <div className="bg-amber-50/70 border border-amber-200 rounded-xl p-2.5 space-y-2">
              <div className="flex items-center justify-between gap-2 px-1">
                <div className="inline-flex items-center gap-1.5 text-[11px] font-extrabold text-amber-950">
                  <Pin className="w-3.5 h-3.5 text-amber-700 shrink-0" />
                  <span>الأصناف المثبتة (بيع سريع بضغطة واحدة)</span>
                  <span className="px-1.5 py-0.5 rounded bg-amber-200/70 text-amber-950 text-[10px] ps-num">
                    {pinnedProducts.length}
                  </span>
                </div>
              </div>
              <div className="flex flex-wrap gap-1.5">
                {pinnedProducts.map((p) => {
                  const pBatches = batchesByProduct.get(p.id) ?? [];
                  const inspection = inspectProductBatches(pBatches);
                  const activeBoxPrice =
                    inspection.primaryFefoBatch?.salePricePerBox ?? p.defaultBoxSalePrice;
                  const out = inspection.totalSellableBaseUnits <= 0;
                  return (
                    <div
                      key={`pin-${p.id}`}
                      className={`inline-flex items-stretch rounded-lg border overflow-hidden text-xs shadow-sm ${
                        out
                          ? 'bg-slate-100 border-slate-300 opacity-70'
                          : 'bg-white border-amber-300 hover:border-brand-500'
                      }`}
                    >
                      <button
                        type="button"
                        onClick={() => addProductToCart(p)}
                        className="px-2.5 py-1.5 font-extrabold text-ps-navy hover:bg-brand-50/70 transition-colors inline-flex items-center gap-1.5"
                      >
                        <span className="max-w-[140px] truncate">{p.name}</span>
                        <span className="text-[10px] font-black text-brand-700 ps-num">
                          {activeBoxPrice} ج
                        </span>
                      </button>
                      <button
                        type="button"
                        onClick={() => void togglePinProduct(p)}
                        aria-label={`إلغاء تثبيت ${p.name}`}
                        title="إلغاء التثبيت"
                        className="px-1.5 border-r border-amber-200 text-amber-700 hover:bg-amber-100 hover:text-red-700 flex items-center justify-center transition-colors"
                      >
                        <X className="w-3 h-3" />
                      </button>
                    </div>
                  );
                })}
              </div>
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
              const pinned = isProductPinned(product);

              return (
                <div
                  key={product.id}
                  className={`rounded-xl border transition-all duration-150 flex flex-col justify-between overflow-hidden ${
                    isOnlyExpired
                      ? 'bg-red-50/60 border-red-200'
                      : isOutOfStock
                        ? 'bg-slate-100/80 border-ps-border opacity-70'
                        : inCart
                          ? 'bg-brand-50/90 border-brand-600 ring-1 ring-brand-600 shadow-ps-card'
                          : pinned
                            ? 'bg-amber-50/30 border-amber-300 hover:border-brand-500 shadow-ps-card'
                            : 'bg-white border-ps-border hover:border-brand-500 shadow-ps-card'
                  }`}
                >
                  <button
                    type="button"
                    onClick={() => addProductToCart(product)}
                    className="text-right p-3.5 pb-2.5 w-full active:scale-[0.99] transition-transform flex items-start justify-between gap-2.5"
                  >
                    <div className="min-w-0 flex-1">
                      <div className="flex items-start gap-1.5 flex-wrap">
                        <span className="font-extrabold text-sm text-ps-navy leading-snug line-clamp-2">
                          {product.name}
                        </span>
                        {inCart && (
                          <span className="px-1.5 py-0.5 rounded-md bg-brand-600 text-white text-[10px] font-extrabold shrink-0 ps-num">
                            {inCart.unitQuantity} {getUnitLabelArabic(inCart.unitType)}
                          </span>
                        )}
                      </div>
                      <div className="text-[11px] text-ps-muted font-medium truncate mt-0.5">
                        {product.activeIngredient}
                      </div>
                    </div>

                    <div className="text-left shrink-0 ps-num">
                      <div className="font-black text-base text-brand-800 leading-tight">
                        {activeBoxPrice}{' '}
                        <span className="text-[11px] font-bold text-slate-500">ج.م</span>
                      </div>
                      {product.allowStripSale && product.stripsPerBox > 1 && (
                        <div className="text-[11px] text-slate-500 font-bold mt-0.5">
                          الشريط: {getUnitPriceFromBoxPrice(product, activeBoxPrice, 'STRIP')} ج
                        </div>
                      )}
                    </div>
                  </button>

                  <div className="flex items-center justify-between gap-1.5 px-3.5 py-2 border-t border-slate-100 w-full flex-wrap">
                    <div className="flex items-center gap-1.5 flex-wrap min-w-0">
                      {isOnlyExpired ? (
                        <span className="inline-flex items-center gap-1 px-2 py-0.5 rounded-md bg-red-100 text-red-900 border border-red-200 text-[11px] font-extrabold">
                          <Ban className="w-3 h-3 shrink-0" />
                          <span>منتهي الصلاحية (محظور)</span>
                        </span>
                      ) : isOutOfStock ? (
                        <span className="text-xs font-bold text-slate-400">غير متوفر بالمخزن</span>
                      ) : (
                        <span className="text-xs font-bold text-slate-700 ps-num">
                          المتاح: {formatStockArabic(product, inspection.totalSellableBaseUnits)}
                        </span>
                      )}

                      {inspection.hasMultiplePrices && (
                        <span className="inline-flex items-center gap-1 px-2 py-0.5 rounded-md bg-amber-100 text-amber-950 border border-amber-200 text-[10px] font-extrabold ps-num">
                          <AlertTriangle className="w-3 h-3 shrink-0 text-amber-700" />
                          <span>تسعيرتان ({inspection.distinctSalePrices.join(' / ')} ج)</span>
                        </span>
                      )}
                    </div>

                    <button
                      type="button"
                      onClick={() => void togglePinProduct(product)}
                      aria-label={pinned ? `إلغاء تثبيت ${product.name}` : `تثبيت ${product.name}`}
                      title={pinned ? 'إلغاء التثبيت من البيع السريع' : 'تثبيت في البيع السريع'}
                      className={`min-h-[28px] px-2 py-1 rounded-lg border text-[10px] font-extrabold inline-flex items-center gap-1 shrink-0 transition-colors ${
                        pinned
                          ? 'bg-amber-100 border-amber-300 text-amber-950 hover:bg-amber-200'
                          : 'bg-ps-recessed border-ps-border text-slate-600 hover:text-brand-800 hover:border-brand-300'
                      }`}
                    >
                      {pinned ? (
                        <>
                          <PinOff className="w-3 h-3 shrink-0" />
                          <span>مثبت</span>
                        </>
                      ) : (
                        <>
                          <Pin className="w-3 h-3 shrink-0" />
                          <span>تثبيت</span>
                        </>
                      )}
                    </button>
                  </div>
                </div>
              );
            })}

            {filteredProducts.length === 0 && (
              <div className="sm:col-span-2 ps-card p-8 text-center space-y-1.5">
                <div className="text-sm font-extrabold text-ps-navy">
                  لا يوجد صنف مطابق للبحث «{searchQuery}»
                </div>
                <p className="text-xs text-ps-muted font-medium">
                  يمكنك إضافته فوراً بالاسم والباركود من تبويب «المخزون والجرد».
                </p>
              </div>
            )}
          </div>
        </div>

        {/* Left Column (5 cols on Desktop): Active Sale Invoice & 1-Tap Checkout */}
        <div
          ref={invoiceSectionRef}
          id="active-pos-invoice"
          className="lg:col-span-5 bg-white rounded-2xl border border-ps-border shadow-ps-elevated overflow-hidden lg:sticky lg:top-20"
        >
          {/* Invoice Header */}
          <div className="px-4 py-3.5 bg-ps-dark text-white flex items-center justify-between">
            <div className="font-extrabold text-sm flex items-center gap-2">
              <Receipt className="w-4 h-4 text-brand-400 shrink-0" />
              <span>فاتورة البيع الحالية</span>
              {cart.length > 0 && (
                <span className="px-2 py-0.5 rounded-full bg-brand-600 text-white text-xs font-extrabold ps-num">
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
                className="px-2.5 py-1 rounded-lg bg-white/10 hover:bg-red-500/20 text-xs text-red-300 hover:text-red-200 font-bold flex items-center gap-1 transition-colors"
              >
                <Trash2 className="w-3.5 h-3.5" />
                <span>تفريغ</span>
              </button>
            )}
          </div>

          {/* Cart Items */}
          <div className="divide-y divide-slate-100 max-h-[54vh] overflow-y-auto">
            {evaluatedCart.length === 0 ? (
              <div className="p-8 text-center space-y-2">
                <div className="w-11 h-11 rounded-xl bg-ps-recessed border border-ps-border text-slate-400 flex items-center justify-center mx-auto">
                  <Receipt className="w-5 h-5" />
                </div>
                <p className="text-sm font-extrabold text-slate-700">
                  اضغط على أي دواء أو امسح الباركود لبدء البيع
                </p>
                <p className="text-xs text-ps-muted leading-relaxed max-w-xs mx-auto">
                  الصرف يتم تلقائياً من التشغيلة الأقرب انتهاءً (FEFO) مع دعم تجزئة الشريط والقرص بلمسة واحدة.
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
                  <div key={item.product.id} className="p-3.5 space-y-2.5 bg-white">
                    <div className="flex items-start justify-between gap-2">
                      <div className="min-w-0">
                        <div className="font-extrabold text-sm text-ps-navy leading-snug">
                          {item.product.name}
                        </div>
                        {fefo && (
                          <div className="text-[11px] text-ps-muted font-semibold mt-0.5 ps-num">
                            تشغيلة FEFO:{' '}
                            <span className="ps-code text-slate-700">
                              {fefo.allocations.map((a) => a.batchNumber).join(' + ')}
                            </span>{' '}
                            • صلاحية{' '}
                            <span className="ps-code">{fefo.allocations[0]?.expiryDate.slice(0, 7)}</span>
                          </div>
                        )}
                      </div>
                      <button
                        type="button"
                        onClick={() => removeCartItem(item.product.id)}
                        className="w-7 h-7 flex items-center justify-center text-slate-400 hover:text-red-600 hover:bg-red-50 rounded-lg shrink-0 transition-colors"
                        aria-label="حذف الصنف"
                      >
                        <X className="w-4 h-4" />
                      </button>
                    </div>

                    {/* 1-Tap Unit Fractioning Pills (علبة / شريط / قرص) */}
                    {units.length > 1 && (
                      <div className="flex flex-wrap gap-1.5">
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
                              className={`flex-1 min-w-[82px] min-h-[36px] py-1.5 px-2 rounded-lg text-xs font-extrabold border transition-colors ps-num ${
                                selected
                                  ? 'bg-brand-600 text-white border-brand-600 shadow-sm'
                                  : 'bg-ps-recessed text-slate-700 border-ps-border hover:bg-slate-100'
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
                      <div className="bg-amber-50 border border-amber-200 rounded-xl p-2.5 space-y-1.5">
                        <div className="text-[11px] font-extrabold text-amber-950 flex items-center gap-1.5">
                          <AlertTriangle className="w-3.5 h-3.5 text-amber-700 shrink-0" />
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
                                className={`px-2.5 py-1.5 rounded-lg text-[11px] font-extrabold border transition-colors ps-num ${
                                  isSelected
                                    ? 'bg-amber-600 text-white border-amber-700'
                                    : 'bg-white text-amber-950 border-amber-300 hover:bg-amber-100/60'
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
                      <div className="text-xs font-extrabold text-red-700 bg-red-50 border border-red-200 px-3 py-2 rounded-xl">
                        {error}
                      </div>
                    )}

                    {/* Quantity Stepper + Line Total */}
                    <div className="flex items-center justify-between pt-1">
                      <div className="flex items-center gap-1.5">
                        <button
                          type="button"
                          onClick={() =>
                            updateCartItem(item.product.id, (prev) => ({
                              ...prev,
                              unitQuantity: Math.max(1, prev.unitQuantity - 1),
                            }))
                          }
                          aria-label="إنقاص الكمية"
                          className="w-10 h-10 rounded-xl bg-slate-100 hover:bg-slate-200 flex items-center justify-center text-ps-navy font-bold active:scale-95 transition-transform"
                        >
                          <Minus className="w-4 h-4" />
                        </button>
                        <span className="min-w-[4.25rem] text-center font-black text-base text-ps-navy ps-num">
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
                          aria-label="زيادة الكمية"
                          className="w-10 h-10 rounded-xl bg-brand-100 hover:bg-brand-200 flex items-center justify-center text-brand-900 font-bold active:scale-95 transition-transform"
                        >
                          <Plus className="w-4 h-4" />
                        </button>
                      </div>

                      <div className="text-left ps-num">
                        <div className="font-black text-base text-ps-navy">{lineNet} ج.م</div>
                      </div>
                    </div>
                  </div>
                );
              })
            )}
          </div>

          {/* Instant Thumb Checkout Footer */}
          {cart.length > 0 && (
            <div className="p-4 bg-ps-recessed border-t border-ps-border space-y-3">
              <div className="flex items-center justify-between gap-2 text-xs">
                <label htmlFor="pos-invoice-discount" className="font-extrabold text-slate-600">
                  خصم على الفاتورة (ج.م):
                </label>
                <input
                  id="pos-invoice-discount"
                  type="number"
                  min={0}
                  step="0.5"
                  value={invoiceDiscount || ''}
                  onChange={(e) => setInvoiceDiscount(Math.max(0, Number(e.target.value || 0)))}
                  placeholder="0"
                  className="w-24 px-2.5 py-1.5 min-h-[36px] rounded-lg border border-slate-300 text-center font-extrabold text-sm bg-white focus:outline-none focus:border-brand-600 ps-num"
                />
              </div>

              <div className="flex items-baseline justify-between pt-0.5">
                <span className="text-sm font-extrabold text-slate-700">الإجمالي المطلوب:</span>
                <span className="text-2xl font-black text-brand-800 ps-num">
                  {cartNetTotal} <span className="text-sm font-extrabold">ج.م</span>
                </span>
              </div>

              <div className="grid grid-cols-1 sm:grid-cols-12 gap-2">
                {/* 1-Tap Instant Cash Sale */}
                <button
                  type="button"
                  disabled={hasCartErrors || !canSell}
                  onClick={() => void executeCheckout([{ method: 'CASH', amount: cartNetTotal }])}
                  className="sm:col-span-8 min-h-[48px] py-3 px-4 rounded-xl bg-brand-600 hover:bg-brand-700 active:bg-brand-800 active:scale-[0.99] text-white font-extrabold text-sm sm:text-base shadow-sm flex items-center justify-center gap-2 transition-all disabled:opacity-50 ps-num"
                >
                  <Banknote className="w-5 h-5 shrink-0" />
                  <span>تحصيل نقدي ({cartNetTotal} ج)</span>
                </button>

                {/* InstaPay / Wallet / Visa / Split Payment */}
                <button
                  type="button"
                  disabled={hasCartErrors || !canSell}
                  onClick={() => {
                    setCashPart(String(Math.floor(cartNetTotal / 2)));
                    setPaymentModalOpen(true);
                  }}
                  className="sm:col-span-4 min-h-[48px] py-2.5 px-3 rounded-xl bg-ps-dark hover:bg-ps-navy text-white font-extrabold text-xs flex sm:flex-col items-center justify-center gap-1.5 sm:gap-0.5 leading-tight transition-colors disabled:opacity-50"
                >
                  <SplitSquareVertical className="w-4 h-4 text-brand-400 shrink-0" />
                  <span>إنستاباي / تقسيم</span>
                </button>
              </div>
            </div>
          )}
        </div>
      </div>

      {/* Mobile Floating Thumb Checkout Strip (visible only on <lg when cart has items) */}
      {cart.length > 0 && (
        <div className="lg:hidden fixed bottom-[64px] inset-x-2.5 z-20 bg-ps-dark text-white rounded-xl px-3 py-2.5 shadow-ps-elevated border border-slate-800 flex items-center justify-between gap-2">
          <button
            type="button"
            onClick={() =>
              invoiceSectionRef.current?.scrollIntoView({ behavior: 'smooth', block: 'start' })
            }
            className="flex items-center gap-2 min-w-0 text-right"
          >
            <span className="px-2 py-0.5 rounded-md bg-brand-600 text-white text-xs font-black ps-num shrink-0">
              {cart.length}
            </span>
            <div className="min-w-0">
              <div className="text-xs font-extrabold text-white ps-num truncate">
                الإجمالي: {cartNetTotal} ج.م
              </div>
              <div className="text-[10px] text-brand-300 font-bold inline-flex items-center gap-0.5">
                <span>مراجعة وتجزئة الأصناف</span>
                <ChevronDown className="w-3 h-3" />
              </div>
            </div>
          </button>

          <button
            type="button"
            disabled={hasCartErrors}
            onClick={() => void executeCheckout([{ method: 'CASH', amount: cartNetTotal }])}
            className="min-h-[38px] px-3.5 py-1.5 rounded-lg bg-brand-600 hover:bg-brand-500 text-white font-extrabold text-xs flex items-center gap-1.5 shrink-0 disabled:opacity-50 ps-num"
          >
            <Banknote className="w-4 h-4 shrink-0" />
            <span>تحصيل نقدي</span>
          </button>
        </div>
      )}

      {/* Camera Barcode Modal */}
      <CameraScannerModal
        isOpen={scannerOpen}
        onClose={() => setScannerOpen(false)}
        onDetected={handleBarcodeDetected}
      />

      {/* InstaPay / Wallet / Card & Split Payment Drawer */}
      {paymentModalOpen && (
        <div
          role="dialog"
          aria-modal="true"
          aria-labelledby="payment-modal-title"
          className="ps-modal-backdrop fixed inset-0 z-50 bg-ps-dark/75 backdrop-blur-[2px] flex items-end sm:items-center justify-center p-0 sm:p-4"
        >
          <div className="ps-modal-panel bg-white w-full sm:max-w-md rounded-t-2xl sm:rounded-2xl p-5 safe-sheet-bottom sm:pb-5 shadow-ps-modal border border-ps-border space-y-4">
            <div className="flex items-center justify-between pb-3 border-b border-ps-border">
              <h3 id="payment-modal-title" className="font-extrabold text-base text-ps-navy ps-num">
                دفع إلكتروني أو تقسيم ({cartNetTotal} ج.م)
              </h3>
              <button
                type="button"
                onClick={() => setPaymentModalOpen(false)}
                aria-label="إغلاق"
                className="w-8 h-8 rounded-lg bg-slate-100 hover:bg-slate-200 text-slate-600 flex items-center justify-center"
              >
                <X className="w-4 h-4" />
              </button>
            </div>

            <div className="grid grid-cols-2 bg-slate-100 border border-ps-border p-1 rounded-xl text-xs font-extrabold">
              <button
                type="button"
                onClick={() => setIsSplitMode(false)}
                className={`min-h-[38px] py-2 rounded-lg transition-colors ${
                  !isSplitMode ? 'bg-white text-ps-navy shadow-sm' : 'text-slate-600'
                }`}
              >
                وسيلة دفع واحدة
              </button>
              <button
                type="button"
                onClick={() => setIsSplitMode(true)}
                className={`min-h-[38px] py-2 rounded-lg transition-colors ${
                  isSplitMode ? 'bg-white text-ps-navy shadow-sm' : 'text-slate-600'
                }`}
              >
                تقسيم (نقدي + إلكتروني)
              </button>
            </div>

            {!isSplitMode ? (
              <div className="space-y-3.5">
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
                      className={`min-h-[58px] py-2.5 px-2 rounded-xl border text-xs font-extrabold flex flex-col items-center justify-center gap-1 transition-colors ${
                        primaryMethod === m.id
                          ? 'border-brand-600 bg-brand-50 text-brand-900'
                          : 'border-ps-border bg-white text-slate-700 hover:bg-ps-recessed'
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
                  className="ps-btn-primary w-full py-3.5 font-extrabold ps-num"
                >
                  تأكيد التحصيل ({cartNetTotal} ج.م - {primaryMethod})
                </button>
              </div>
            ) : (
              <div className="space-y-3.5">
                <div>
                  <label
                    htmlFor="split-cash-part"
                    className="block text-xs font-extrabold text-slate-700 mb-1"
                  >
                    المبلغ المدفوع نقداً (كاش):
                  </label>
                  <input
                    id="split-cash-part"
                    type="number"
                    min={0}
                    max={cartNetTotal}
                    step="0.5"
                    value={cashPart}
                    onChange={(e) => setCashPart(e.target.value)}
                    className="ps-input font-black text-base text-center ps-num"
                  />
                </div>
                <div className="flex items-center justify-between text-xs font-extrabold bg-ps-recessed p-3 rounded-xl border border-ps-border">
                  <span className="text-slate-600">المتبقي إلكترونياً:</span>
                  <span className="text-base font-black text-brand-800 ps-num">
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
                      className={`min-h-[42px] py-2 rounded-xl border text-xs font-extrabold transition-colors ${
                        secondMethod === m.id
                          ? 'border-brand-600 bg-brand-50 text-brand-900'
                          : 'border-ps-border bg-white text-slate-700 hover:bg-ps-recessed'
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
                  className="ps-btn-primary w-full py-3.5 font-extrabold ps-num"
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
        <div
          role="dialog"
          aria-modal="true"
          aria-labelledby="recent-sales-title"
          className="ps-modal-backdrop fixed inset-0 z-50 bg-ps-dark/75 backdrop-blur-[2px] flex items-end sm:items-center justify-center p-0 sm:p-4"
        >
          <div className="ps-modal-panel bg-white w-full sm:max-w-lg rounded-t-2xl sm:rounded-2xl overflow-hidden shadow-ps-modal border border-ps-border max-h-[88vh] flex flex-col">
            <div className="px-4 sm:px-5 py-3.5 border-b border-ps-border flex items-center justify-between shrink-0">
              <div className="flex items-center gap-2">
                <div className="w-8 h-8 rounded-lg bg-brand-50 border border-brand-100 text-brand-700 flex items-center justify-center">
                  <History className="w-4 h-4" />
                </div>
                <h3 id="recent-sales-title" className="font-extrabold text-base text-ps-navy">
                  آخر المبيعات ومرتجعات العملاء
                </h3>
              </div>
              <button
                type="button"
                onClick={() => setHistoryOpen(false)}
                aria-label="إغلاق"
                className="w-8 h-8 rounded-lg bg-slate-100 hover:bg-slate-200 text-slate-600 flex items-center justify-center"
              >
                <X className="w-4 h-4" />
              </button>
            </div>

            <div className="p-4 overflow-y-auto divide-y divide-slate-100 space-y-3 safe-sheet-bottom sm:pb-4">
              {recentSales.length === 0 ? (
                <p className="text-center text-sm font-semibold text-ps-muted py-10">
                  لا توجد مبيعات مسجلة بعد.
                </p>
              ) : (
                recentSales.map((sale) => (
                  <div key={sale.id} className="pt-3 first:pt-0 space-y-2">
                    <div className="flex items-center justify-between gap-2 flex-wrap">
                      <div className="flex items-center gap-2">
                        <span className="ps-code font-bold text-sm text-ps-navy bg-slate-100 px-2 py-0.5 rounded-md">
                          {sale.receiptNumber}
                        </span>
                        <span className="text-xs text-ps-muted font-semibold">
                          {new Date(sale.createdAt).toLocaleTimeString('ar-EG', {
                            hour: '2-digit',
                            minute: '2-digit',
                          })}{' '}
                          • {sale.createdByUserName}
                        </span>
                      </div>
                      <div className="flex items-center gap-2 ps-num">
                        <span className="font-black text-sm text-brand-800">
                          {sale.totalAmount} ج.م
                        </span>
                        {sale.status !== 'COMPLETED' && (
                          <span className="px-2 py-0.5 rounded-md text-[10px] font-extrabold bg-red-100 text-red-900 border border-red-200">
                            {sale.status === 'RETURNED' ? 'مرتجع' : 'ملغاة'}
                          </span>
                        )}
                      </div>
                    </div>

                    <div className="flex flex-wrap gap-1.5">
                      {(sale.payments ?? []).map((p, idx) => (
                        <span
                          key={`${sale.id}-pay-${idx}`}
                          className="px-2 py-0.5 rounded-md bg-brand-50 text-brand-900 border border-brand-100 text-[10px] font-extrabold ps-num"
                        >
                          {getPaymentMethodLabel(p.method, 'ar')}: {p.amount} ج.م
                        </span>
                      ))}
                      {sale.status !== 'COMPLETED' && sale.statusChangedByUserName && (
                        <span className="px-2 py-0.5 rounded-md bg-slate-100 text-slate-600 border border-slate-200 text-[10px] font-bold">
                          {sale.status === 'VOIDED' ? 'أُلغيت بواسطة' : 'مرتجع بواسطة'}: {sale.statusChangedByUserName}
                        </span>
                      )}
                    </div>

                    <div className="text-xs text-slate-600 font-medium leading-relaxed">
                      {sale.items
                        .map(
                          (i) =>
                            `${i.productName} (${i.unitQuantity} ${getUnitLabelArabic(i.unitType)})`
                        )
                        .join(' ، ')}
                    </div>

                    {sale.status === 'COMPLETED' && (canReturn || canVoid) && (
                      <div className="flex flex-wrap gap-2 pt-1">
                        {canReturn && (
                          <button
                            type="button"
                            onClick={() => void handleReturnOrVoid(sale.id, 'RETURN')}
                            className="min-h-[36px] px-3 py-1.5 rounded-lg bg-amber-50 hover:bg-amber-100 text-amber-950 border border-amber-200 text-xs font-extrabold flex items-center gap-1.5 transition-colors"
                          >
                            <RotateCcw className="w-3.5 h-3.5" />
                            <span>مرتجع عميل</span>
                          </button>
                        )}
                        {canVoid && (
                          <button
                            type="button"
                            onClick={() => void handleReturnOrVoid(sale.id, 'VOID')}
                            className="min-h-[36px] px-3 py-1.5 rounded-lg bg-red-50 hover:bg-red-100 text-red-800 border border-red-200 text-xs font-extrabold transition-colors"
                          >
                            إلغاء الفاتورة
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
