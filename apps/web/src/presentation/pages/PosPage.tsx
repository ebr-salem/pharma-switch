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
  Eye,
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
  getAvailableUnitsForProduct,
  getPaymentMethodLabel,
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
import { SaleInvoiceDetailsModal } from '../components/InvoiceDetailsModal';
import { BidiText } from '../components/BidiText';
import { ActionTooltip } from '../components/ActionControls';
import { useApp } from '../context/AppContext';
import { focusAndHighlightElement } from '../utils/sectionJump';
import {
  formatMoney,
  formatStockForLocale,
  formatUnitForLocale,
  t,
} from '../i18n/teamTranslations';

export const PosPage: React.FC = () => {
  const { activePharmacy, activeUser, showToast, locale } = useApp();
  const [searchQuery, setSearchQuery] = useState('');
  const [cart, setCart] = useState<CartDraftItem[]>([]);
  const [invoiceDiscount, setInvoiceDiscount] = useState<number>(0);
  const [scannerOpen, setScannerOpen] = useState(false);
  const [paymentModalOpen, setPaymentModalOpen] = useState(false);
  const [historyOpen, setHistoryOpen] = useState(false);
  const [selectedSale, setSelectedSale] = useState<SaleInvoice | null>(null);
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
          if (!nextPinned && localPinsKey && localPinnedIds.includes(product.id)) {
            const nextLocal = localPinnedIds.filter((id) => id !== product.id);
            setLocalPinnedIds(nextLocal);
            localStorage.setItem(localPinsKey, JSON.stringify(nextLocal));
          }
          showToast(
            nextPinned
              ? t(locale, `تم تثبيت "${product.name}" في البيع السريع`, `Pinned "${product.name}" to quick sale`)
              : t(locale, `تم إلغاء تثبيت "${product.name}"`, `Unpinned "${product.name}"`),
            'success'
          );
        } catch (err) {
          showToast(err instanceof Error ? err.message : t(locale, 'تعذر تحديث التثبيت', 'Failed to update pin'), 'error');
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
          ? t(locale, `تم تثبيت "${product.name}" على جهازك`, `Pinned "${product.name}" on this device`)
          : t(locale, `تم إلغاء تثبيت "${product.name}"`, `Unpinned "${product.name}"`),
        'success'
      );
    },
    [activePharmacy, activeUser, canEditCatalog, isProductPinned, localPinsKey, localPinnedIds, showToast, locale]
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
            t(
              locale,
              `محظور البيع: "${product.name}" منتهي الصلاحية بالكامل على الرف!`,
              `Blocked: "${product.name}" is completely expired on shelf!`
            ),
            'error'
          );
        } else {
          showToast(
            t(locale, `نفد رصيد "${product.name}" من المخزن.`, `"${product.name}" is out of stock.`),
            'error'
          );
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
            showToast(err instanceof Error ? err.message : t(locale, 'الرصيد لا يكفي', 'Insufficient stock'), 'error');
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
    [batchesByProduct, showToast, locale]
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
        showToast(
          t(locale, `لم يتم العثور على صنف بالباركود: ${clean}`, `No item found with barcode: ${clean}`),
          'error'
        );
        setSearchQuery('');
      }
    },
    [products, addProductToCart, showToast, locale]
  );

  useHardwareBarcodeScanner(
    handleBarcodeDetected,
    !scannerOpen && !paymentModalOpen && !historyOpen && !selectedSale
  );

  const pinnedProducts = useMemo(
    () => products.filter((p) => isProductPinned(p)),
    [products, isProductPinned]
  );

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
          error: err instanceof Error ? err.message : t(locale, 'رصيد غير كافٍ', 'Insufficient stock'),
        };
      }
    });
  }, [cart, batchesByProduct, locale]);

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
          t(
            locale,
            `تم البيع بنجاح (${sale.receiptNumber}) — الإجمالي ${sale.totalAmount} ج.م`,
            `Sale completed (${sale.receiptNumber}) — Total ${sale.totalAmount} EGP`
          ),
          'success'
        );
      } catch (err) {
        playErrorTone();
        showToast(err instanceof Error ? err.message : t(locale, 'تعذر إتمام البيع', 'Checkout failed'), 'error');
      }
    },
    [activePharmacy, activeUser, cart, invoiceDiscount, showToast, locale]
  );

  useEffect(() => {
    const anyModalOpen = paymentModalOpen || historyOpen || Boolean(selectedSale);
    const onKey = (e: KeyboardEvent) => {
      if (anyModalOpen) return;
      if (e.key === 'F2') {
        e.preventDefault();
        searchInputRef.current?.focus();
      } else if (e.key === 'F9' && cart.length > 0) {
        e.preventDefault();
        void executeCheckout([{ method: 'CASH', amount: cartNetTotal }]);
      }
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, [cart.length, cartNetTotal, executeCheckout, paymentModalOpen, historyOpen, selectedSale]);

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
        mode === 'VOID'
          ? t(locale, 'تم إلغاء الفاتورة وإرجاع الرصيد للمخزن', 'Invoice voided & stock restored')
          : t(locale, 'تم تسجيل مرتجع العميل بنجاح', 'Customer return recorded'),
        'success'
      );
    } catch (err) {
      showToast(err instanceof Error ? err.message : t(locale, 'فشلت العملية', 'Operation failed'), 'error');
    }
  };

  const currencyLabel = t(locale, 'ج.م', 'EGP');
  const currencyShort = t(locale, 'ج', 'EGP');

  return (
    <div className={`p-3 sm:p-5 max-w-7xl mx-auto ${cart.length > 0 ? 'pb-24 lg:pb-6' : ''}`}>
      <div className="grid grid-cols-1 lg:grid-cols-12 gap-4 lg:gap-5 items-start">
        {/* Start Column (7 cols on Desktop): Scan Bar, Pinned Rack & Medicine Carton Grid */}
        <div className="lg:col-span-7 space-y-3.5 min-w-0">
          {/* Camera Scan + Search + History Bar */}
          <div className="flex gap-1.5 sm:gap-2">
            <ActionTooltip label={t(locale, 'مسح الباركود بكاميرا الموبايل', 'Scan barcode with camera')} placement="bottom">
              <button
                type="button"
                onClick={() => setScannerOpen(true)}
                className="ps-btn-primary min-h-[46px] px-3 sm:px-4 shrink-0"
                aria-label={t(locale, 'مسح الباركود بالكاميرا', 'Scan barcode')}
              >
                <Camera className="w-5 h-5 shrink-0" />
                <span className="hidden sm:inline">{t(locale, 'باركود', 'Scan')}</span>
              </button>
            </ActionTooltip>

            <div className="relative flex-1 min-w-0">
              <Search className="w-4 h-4 sm:w-5 sm:h-5 text-ps-muted absolute start-3.5 top-1/2 -translate-y-1/2 pointer-events-none" />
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
                      showToast(
                        t(locale, `لا يوجد صنف مطابق للبحث: ${q}`, `No match for: ${q}`),
                        'error'
                      );
                      setSearchQuery('');
                    }
                  }
                }}
                placeholder={t(
                  locale,
                  'ابحث باسم الدواء، المادة الفعالة، أو الباركود...',
                  'Search trade name, active ingredient, or barcode...'
                )}
                aria-label={t(locale, 'البحث عن دواء أو باركود', 'Search medicine or barcode')}
                className="w-full min-h-[46px] ps-10 pe-9 lg:pe-16 py-2.5 rounded-lg bg-white border border-ps-strong shadow-ps-card text-sm font-bold text-ps-navy placeholder:text-slate-400 placeholder:font-normal focus:outline-none focus:border-brand-600 focus:ring-2 focus:ring-brand-600/20"
              />
              {searchQuery ? (
                <button
                  type="button"
                  onClick={() => setSearchQuery('')}
                  aria-label={t(locale, 'مسح البحث', 'Clear search')}
                  className="absolute end-2.5 top-1/2 -translate-y-1/2 w-6 h-6 rounded flex items-center justify-center text-slate-400 hover:text-ps-navy hover:bg-ps-recessed"
                >
                  <X className="w-4 h-4" />
                </button>
              ) : (
                <kbd className="hidden lg:inline-flex ps-stamp absolute end-2.5 top-1/2 -translate-y-1/2 pointer-events-none">
                  F2
                </kbd>
              )}
            </div>

            <ActionTooltip label={t(locale, 'سجل الفواتير والمرتجعات', 'Recent sales & returns')} placement="bottom">
              <button
                type="button"
                onClick={() => setHistoryOpen(true)}
                className="ps-btn-secondary min-h-[46px] px-3 sm:px-3.5 shrink-0"
                aria-label={t(locale, 'سجل الفواتير والمرتجعات', 'Recent sales & returns')}
              >
                <History className="w-5 h-5 shrink-0 text-ps-muted" />
                <span className="hidden sm:inline">{t(locale, 'الفواتير', 'Invoices')}</span>
              </button>
            </ActionTooltip>
          </div>

          {/* Last Sale Feedback Strip */}
          {lastCompletedSale && cart.length === 0 && (
            <div className="bg-emerald-50 border border-emerald-300 rounded-lg px-3.5 py-2.5 flex items-center justify-between gap-2 text-xs">
              <div className="flex items-center gap-2 font-extrabold text-emerald-950 min-w-0">
                <CheckCircle2 className="w-4 h-4 text-emerald-700 shrink-0" />
                <span className="truncate ps-num flex items-center gap-1.5 flex-wrap">
                  <span>{t(locale, 'آخر فاتورة:', 'Last sale:')}</span>
                  <span className="ps-stamp bg-white border-emerald-300 text-emerald-900">
                    {lastCompletedSale.receiptNumber}
                  </span>
                  <span>
                    {lastCompletedSale.totalAmount} {currencyLabel}
                  </span>
                </span>
              </div>
              <div className="flex items-center gap-3 shrink-0">
                <button
                  type="button"
                  onClick={() => setSelectedSale(lastCompletedSale)}
                  className="text-xs ps-link text-emerald-900 hover:text-emerald-950 decoration-emerald-700/70 inline-flex items-center gap-1 shrink-0"
                >
                  <Eye className="w-3.5 h-3.5 shrink-0" />
                  <span>{t(locale, 'عرض الفاتورة', 'View Invoice')}</span>
                </button>
                <button
                  type="button"
                  onClick={() => setLastCompletedSale(null)}
                  className="text-xs ps-link text-emerald-800 hover:text-emerald-950 decoration-emerald-700/70 shrink-0"
                >
                  {t(locale, 'إخفاء', 'Hide')}
                </button>
              </div>
            </div>
          )}

          {/* Pinned Fast-Movers Counter Rack */}
          {pinnedProducts.length > 0 && (
            <div className="ps-card p-2.5 space-y-2">
              <div className="flex items-center justify-between gap-2 px-0.5">
                <div className="inline-flex items-center gap-1.5 text-[11px] font-extrabold text-ps-navy">
                  <Pin className="w-3.5 h-3.5 text-brand-700 shrink-0" />
                  <span>{t(locale, 'الأصناف المثبتة (بيع سريع)', 'Pinned Fast-Movers')}</span>
                  <span className="ps-stamp bg-brand-50 border-brand-200 text-brand-800">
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
                      className={`inline-flex items-stretch rounded-lg border overflow-hidden text-xs ${
                        out
                          ? 'bg-ps-recessed border-ps-border opacity-65'
                          : 'bg-white border-ps-strong hover:border-brand-600'
                      }`}
                    >
                      <button
                        type="button"
                        onClick={() => addProductToCart(p)}
                        className="px-2.5 py-1.5 font-extrabold text-ps-navy hover:bg-brand-50 transition-colors inline-flex items-center gap-1.5"
                      >
                        <span className="max-w-[140px] truncate">{p.name}</span>
                        <span className="text-[11px] font-black text-brand-800 ps-num">
                          {activeBoxPrice} {currencyShort}
                        </span>
                      </button>
                      <button
                        type="button"
                        onClick={() => void togglePinProduct(p)}
                        aria-label={t(locale, `إلغاء تثبيت ${p.name}`, `Unpin ${p.name}`)}
                        title={t(locale, 'إلغاء التثبيت', 'Unpin')}
                        className="px-1.5 border-s border-ps-border text-ps-muted hover:bg-red-50 hover:text-red-700 flex items-center justify-center transition-colors"
                      >
                        <X className="w-3 h-3" />
                      </button>
                    </div>
                  );
                })}
              </div>
            </div>
          )}

          {/* Medicine Carton Quick-Pick Grid */}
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
                  className={`rounded-xl border transition-colors flex flex-col justify-between overflow-hidden ${
                    isOnlyExpired
                      ? 'bg-red-50/60 border-red-400'
                      : isOutOfStock
                        ? 'bg-ps-recessed border-ps-border opacity-70'
                        : inCart
                          ? 'bg-brand-50/65 border-brand-600 ring-1 ring-brand-600/30 shadow-ps-card'
                          : 'bg-white border-ps-border hover:border-brand-600 shadow-ps-card'
                  }`}
                >
                  <button
                    type="button"
                    onClick={() => addProductToCart(product)}
                    className="text-start p-3.5 pb-2.5 w-full flex items-start justify-between gap-2.5"
                  >
                    <div className="min-w-0 flex-1">
                      <div className="flex items-start gap-1.5 flex-wrap">
                        <BidiText
                          text={product.name}
                          className="font-extrabold text-sm text-ps-navy leading-snug line-clamp-2"
                        />
                        {inCart && (
                          <span className="px-1.5 py-0.5 rounded bg-brand-600 text-white text-[10px] font-extrabold shrink-0 ps-num">
                            {inCart.unitQuantity} {formatUnitForLocale(inCart.unitType, locale)}
                          </span>
                        )}
                      </div>
                      <div
                        dir="auto"
                        className="text-[11px] text-ps-muted font-semibold truncate mt-0.5"
                      >
                        {product.activeIngredient}
                      </div>
                    </div>

                    <div className="text-end shrink-0 ps-num">
                      <div className="font-black text-lg text-brand-800 leading-none">
                        {formatMoney(activeBoxPrice, locale)}{' '}
                        <span className="text-[11px] font-bold text-ps-muted">{currencyLabel}</span>
                      </div>
                      {product.allowStripSale && product.stripsPerBox > 1 && (
                        <div className="text-[11px] text-ps-muted font-bold mt-1">
                          {t(locale, 'الشريط:', 'Strip:')}{' '}
                          {getUnitPriceFromBoxPrice(product, activeBoxPrice, 'STRIP')} {currencyShort}
                        </div>
                      )}
                    </div>
                  </button>

                  {/* Carton Flap Footer: Stock + Alerts + Pin */}
                  <div className="flex items-center justify-between gap-1.5 px-3.5 py-2 bg-ps-recessed border-t border-ps-border/80 w-full flex-wrap">
                    <div className="flex items-center gap-1.5 flex-wrap min-w-0">
                      {isOnlyExpired ? (
                        <span className="inline-flex items-center gap-1 px-2 py-0.5 rounded bg-red-100 text-red-950 border-2 border-red-700 outline outline-1 outline-red-200 -outline-offset-4 text-[10px] font-black tracking-tight">
                          <Ban className="w-3 h-3 shrink-0 text-red-700" />
                          <span>{t(locale, 'منتهي الصلاحية', 'Expired (Blocked)')}</span>
                        </span>
                      ) : isOutOfStock ? (
                        <span className="text-[11px] font-bold text-ps-muted">
                          {t(locale, 'غير متوفر', 'Out of stock')}
                        </span>
                      ) : (
                        <span className="text-[11px] font-bold text-ps-navy ps-num">
                          {formatStockForLocale(product, inspection.totalSellableBaseUnits, locale)}
                        </span>
                      )}

                      {inspection.hasMultiplePrices && (
                        <span className="inline-flex items-center gap-1 px-1.5 py-0.5 rounded bg-amber-100 text-amber-950 border border-amber-300 text-[10px] font-extrabold ps-num">
                          <AlertTriangle className="w-3 h-3 shrink-0 text-amber-700" />
                          <span>
                            {inspection.distinctSalePrices.join(' / ')} {currencyShort}
                          </span>
                        </span>
                      )}
                    </div>

                    <ActionTooltip
                      label={pinned ? t(locale, 'إلغاء التثبيت', 'Unpin') : t(locale, 'تثبيت في البيع السريع', 'Pin to quick sale')}
                    >
                      <button
                        type="button"
                        onClick={() => void togglePinProduct(product)}
                        aria-label={
                          pinned
                            ? t(locale, `إلغاء تثبيت ${product.name}`, `Unpin ${product.name}`)
                            : t(locale, `تثبيت ${product.name}`, `Pin ${product.name}`)
                        }
                        className={`min-h-[28px] px-2 py-1 rounded border text-[11px] font-extrabold inline-flex items-center gap-1 shrink-0 transition-colors ${
                          pinned
                            ? 'bg-ps-dark border-ps-dark text-white hover:bg-ps-navy'
                            : 'bg-white border-ps-border text-ps-muted hover:text-brand-800 hover:border-brand-500'
                        }`}
                      >
                        {pinned ? (
                          <>
                            <PinOff className="w-3 h-3 shrink-0" />
                            <span>{t(locale, 'مثبت', 'Pinned')}</span>
                          </>
                        ) : (
                          <>
                            <Pin className="w-3 h-3 shrink-0" />
                            <span>{t(locale, 'تثبيت', 'Pin')}</span>
                          </>
                        )}
                      </button>
                    </ActionTooltip>
                  </div>
                </div>
              );
            })}

            {filteredProducts.length === 0 && (
              <div className="sm:col-span-2 ps-card p-8 text-center space-y-1.5">
                <div className="text-sm font-extrabold text-ps-navy">
                  {t(locale, `لا يوجد صنف مطابق للبحث «${searchQuery}»`, `No medicine matches "${searchQuery}"`)}
                </div>
                <p className="text-xs text-ps-muted font-medium">
                  {t(
                    locale,
                    'يمكنك إضافته فوراً بالاسم والباركود من تبويب «المخزون والجرد».',
                    'Add it instantly from the Inventory tab using smart lookup or barcode scan.'
                  )}
                </p>
              </div>
            )}
          </div>
        </div>

        {/* End Column (5 cols on Desktop): Active Sale Invoice Carton */}
        <div
          ref={invoiceSectionRef}
          id="active-pos-invoice"
          className="lg:col-span-5 ps-card shadow-ps-elevated overflow-hidden lg:sticky lg:top-[116px]"
        >
          {/* Solid Deep Navy Invoice Header + Teal Dosage Band */}
          <div className="px-4 py-3 bg-ps-dark text-white flex items-center justify-between gap-2">
            <div className="font-extrabold text-sm flex items-center gap-2">
              <Receipt className="w-4 h-4 text-brand-400 shrink-0" />
              <span>{t(locale, 'فاتورة البيع الحالية', 'Active Sale Invoice')}</span>
              {cart.length > 0 && (
                <span className="px-2 py-0.5 rounded bg-brand-600 text-white text-xs font-extrabold ps-num">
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
                className="px-2.5 py-1 rounded bg-slate-800 hover:bg-red-900/70 text-xs text-red-200 border border-slate-700 font-bold flex items-center gap-1 transition-colors"
              >
                <Trash2 className="w-3.5 h-3.5" />
                <span>{t(locale, 'تفريغ', 'Clear')}</span>
              </button>
            )}
          </div>
          <div className="h-1 bg-brand-600 w-full" aria-hidden="true" />

          {/* Cart Items */}
          <div className="divide-y divide-ps-border max-h-[52vh] overflow-y-auto bg-white">
            {evaluatedCart.length === 0 ? (
              <div className="p-8 text-center space-y-2.5">
                <div className="w-11 h-11 rounded-lg bg-ps-recessed border border-ps-border text-ps-muted flex items-center justify-center mx-auto">
                  <Receipt className="w-5 h-5" />
                </div>
                <p className="text-sm font-extrabold text-ps-navy">
                  {t(locale, 'اضغط على أي دواء أو امسح الباركود لبدء البيع', 'Tap any medicine or scan a barcode to start')}
                </p>
                <p className="text-xs text-ps-muted leading-relaxed max-w-xs mx-auto">
                  {t(
                    locale,
                    'الصرف يتم تلقائياً من التشغيلة الأقرب انتهاءً (FEFO) مع دعم تجزئة الشريط والقرص بلمسة واحدة.',
                    'FEFO automatically dispatches the nearest-expiry batch with 1-tap box, strip, or piece fractioning.'
                  )}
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
                      <div className="min-w-0 space-y-1">
                        <div className="font-extrabold text-sm text-ps-navy leading-snug">
                          <BidiText text={item.product.name} />
                        </div>
                        {/* Signature Move: Stamped FEFO Lot / Expiry Flap */}
                        {fefo && (
                          <div className="flex flex-wrap items-center gap-1.5 text-[11px] text-ps-muted font-semibold">
                            <span>FEFO</span>
                            <span className="ps-stamp">
                              LOT {fefo.allocations.map((a) => a.batchNumber).join('+')}
                            </span>
                            <span className="ps-stamp">
                              EXP {fefo.allocations[0]?.expiryDate.slice(0, 7)}
                            </span>
                          </div>
                        )}
                      </div>
                      <ActionTooltip label={t(locale, 'حذف الصنف من السلة', 'Remove item')}>
                        <button
                          type="button"
                          onClick={() => removeCartItem(item.product.id)}
                          className="w-8 h-8 flex items-center justify-center text-ps-muted hover:text-red-700 hover:bg-red-50 rounded-lg shrink-0 transition-colors"
                          aria-label={t(locale, 'حذف الصنف', 'Remove item')}
                        >
                          <X className="w-4 h-4" />
                        </button>
                      </ActionTooltip>
                    </div>

                    {/* Signature Move: Dosage-Band Unit Switcher (علبة / شريط / قرص) */}
                    {units.length > 1 && (
                      <div
                        role="group"
                        aria-label={t(locale, 'وحدة البيع', 'Dispensing unit')}
                        className="grid gap-1 p-1 rounded-lg bg-ps-recessed border border-ps-border"
                        style={{
                          gridTemplateColumns: `repeat(${units.length}, minmax(0, 1fr))`,
                        }}
                      >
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
                              className={`min-h-[36px] py-1.5 px-1.5 rounded-md text-[11px] sm:text-xs font-extrabold transition-colors ps-num ${
                                selected
                                  ? 'bg-brand-600 text-white'
                                  : 'bg-white text-ps-navy border border-ps-border hover:border-brand-500'
                              }`}
                            >
                              {u.label} ({uPrice} {currencyShort})
                            </button>
                          );
                        })}
                      </div>
                    )}

                    {/* Multi-Price Shelf Selector ("أزمة التسعيرتين") — Flat Full-Bleed Strip */}
                    {inspection.hasMultiplePrices && (
                      <div className="bg-amber-50 border-y border-amber-200 -mx-3.5 px-3.5 py-2.5 space-y-1.5">
                        <div className="text-[11px] font-extrabold text-amber-950 flex items-center gap-1.5">
                          <AlertTriangle className="w-3.5 h-3.5 text-amber-700 shrink-0" />
                          <span>
                            {t(
                              locale,
                              'تسعيرتان على الرف — اختر السعر المكتوب على العلبة:',
                              'Two shelf prices — pick the printed box price:'
                            )}
                          </span>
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
                                className={`px-2.5 py-1.5 rounded-md text-[11px] font-extrabold border transition-colors ps-num ${
                                  isSelected
                                    ? 'bg-amber-600 text-white border-amber-700'
                                    : 'bg-white text-amber-950 border-amber-300 hover:bg-amber-100/70'
                                }`}
                              >
                                {b.salePricePerBox} {currencyLabel} ({b.batchNumber} •{' '}
                                {formatStockForLocale(item.product, b.quantityBaseUnits, locale)})
                              </button>
                            );
                          })}
                        </div>
                      </div>
                    )}

                    {error && (
                      <div className="text-xs font-extrabold text-red-800 bg-red-50 border border-red-300 px-3 py-2 rounded-lg">
                        {error}
                      </div>
                    )}

                    {/* Quantity Stepper + Line Total */}
                    <div className="flex items-center justify-between pt-0.5">
                      <div className="flex items-center gap-1.5">
                        <button
                          type="button"
                          onClick={() =>
                            updateCartItem(item.product.id, (prev) => ({
                              ...prev,
                              unitQuantity: Math.max(1, prev.unitQuantity - 1),
                            }))
                          }
                          aria-label={t(locale, 'إنقاص الكمية', 'Decrease quantity')}
                          className="w-10 h-10 rounded-lg bg-ps-recessed hover:bg-slate-200 border border-ps-strong flex items-center justify-center text-ps-navy font-bold transition-colors"
                        >
                          <Minus className="w-4 h-4" />
                        </button>
                        <span className="min-w-[4.5rem] text-center font-black text-base text-ps-navy ps-num">
                          {item.unitQuantity}{' '}
                          <span className="text-xs font-bold text-ps-muted">
                            {formatUnitForLocale(item.unitType, locale)}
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
                          aria-label={t(locale, 'زيادة الكمية', 'Increase quantity')}
                          className="w-10 h-10 rounded-lg bg-brand-600 hover:bg-brand-700 text-white flex items-center justify-center font-bold transition-colors"
                        >
                          <Plus className="w-4 h-4" />
                        </button>
                      </div>

                      <div className="text-end ps-num">
                        <div className="font-black text-lg text-ps-navy">
                          {lineNet} <span className="text-xs font-bold text-ps-muted">{currencyLabel}</span>
                        </div>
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
                <label htmlFor="pos-invoice-discount" className="font-extrabold text-ps-navy">
                  {t(locale, `خصم الفاتورة (${currencyLabel}):`, `Invoice discount (${currencyLabel}):`)}
                </label>
                <input
                  id="pos-invoice-discount"
                  type="number"
                  min={0}
                  step="0.5"
                  value={invoiceDiscount || ''}
                  onChange={(e) => setInvoiceDiscount(Math.max(0, Number(e.target.value || 0)))}
                  placeholder="0"
                  className="w-24 px-2.5 py-1.5 min-h-[38px] rounded-lg border border-ps-strong text-center font-extrabold text-sm bg-white focus:outline-none focus:border-brand-600 ps-num"
                />
              </div>

              <div className="flex items-baseline justify-between pt-2.5 border-t border-dashed border-ps-strong">
                <span className="text-sm font-extrabold text-ps-navy">
                  {t(locale, 'الإجمالي المطلوب:', 'Total Due:')}
                </span>
                <span className="text-3xl font-black text-brand-800 ps-num leading-none">
                  {formatMoney(cartNetTotal, locale)}{' '}
                  <span className="text-sm font-extrabold text-ps-muted">{currencyLabel}</span>
                </span>
              </div>

              <div className="grid grid-cols-1 sm:grid-cols-12 gap-2">
                <button
                  type="button"
                  disabled={hasCartErrors || !canSell}
                  onClick={() => void executeCheckout([{ method: 'CASH', amount: cartNetTotal }])}
                  className="sm:col-span-8 min-h-[50px] py-3 px-3.5 rounded-lg bg-brand-600 hover:bg-brand-700 active:bg-brand-800 text-white font-extrabold text-sm sm:text-base flex items-center justify-center gap-2 transition-colors disabled:opacity-50 ps-num"
                >
                  <Banknote className="w-5 h-5 shrink-0" />
                  <span>
                    {t(
                      locale,
                      `تحصيل نقدي (${formatMoney(cartNetTotal, locale)} ج)`,
                      `Cash (${formatMoney(cartNetTotal, locale)} EGP)`
                    )}
                  </span>
                  <kbd className="hidden lg:inline-flex px-1.5 py-0.5 rounded bg-brand-800/70 border border-brand-400/50 text-[10px] font-mono font-bold text-brand-50 leading-none">
                    F9
                  </kbd>
                </button>

                <button
                  type="button"
                  disabled={hasCartErrors || !canSell}
                  onClick={() => {
                    setCashPart(String(Math.floor(cartNetTotal / 2)));
                    setPaymentModalOpen(true);
                  }}
                  className="sm:col-span-4 min-h-[50px] py-2.5 px-3 rounded-lg bg-ps-dark hover:bg-ps-navy text-white font-extrabold text-xs flex sm:flex-col items-center justify-center gap-1.5 sm:gap-0.5 leading-tight transition-colors disabled:opacity-50"
                >
                  <SplitSquareVertical className="w-4 h-4 text-brand-400 shrink-0" />
                  <span>{t(locale, 'إنستاباي / تقسيم', 'Split / Digital')}</span>
                </button>
              </div>
            </div>
          )}
        </div>
      </div>

      {/* Mobile Floating Thumb Checkout Strip (<lg) — clear above bottom tab indicator */}
      {cart.length > 0 && (
        <div className="lg:hidden fixed bottom-[76px] inset-x-2.5 z-20 bg-ps-dark text-white rounded-lg px-3 py-2.5 shadow-ps-elevated border border-slate-700 flex items-center justify-between gap-2">
          <button
            type="button"
            onClick={() => focusAndHighlightElement(invoiceSectionRef.current)}
            className="flex items-center gap-2 min-w-0 text-start"
          >
            <span className="px-2 py-0.5 rounded bg-brand-600 text-white text-xs font-black ps-num shrink-0">
              {cart.length}
            </span>
            <div className="min-w-0">
              <div className="text-xs font-extrabold text-white ps-num truncate">
                {t(locale, `الإجمالي: ${cartNetTotal} ج.م`, `Total: ${cartNetTotal} EGP`)}
              </div>
              <div className="text-[10px] text-brand-300 font-bold inline-flex items-center gap-0.5">
                <span>{t(locale, 'مراجعة وتجزئة الأصناف', 'Review & units')}</span>
                <ChevronDown className="w-3 h-3" />
              </div>
            </div>
          </button>

          <button
            type="button"
            disabled={hasCartErrors || !canSell}
            onClick={() => void executeCheckout([{ method: 'CASH', amount: cartNetTotal }])}
            className="min-h-[38px] px-3.5 py-1.5 rounded-lg bg-brand-600 hover:bg-brand-500 text-white font-extrabold text-xs flex items-center gap-1.5 shrink-0 disabled:opacity-50 ps-num"
          >
            <Banknote className="w-4 h-4 shrink-0" />
            <span>{t(locale, 'تحصيل نقدي', 'Cash')}</span>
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
          className="ps-modal-backdrop fixed inset-0 z-50 bg-ps-dark/75 flex items-end sm:items-center justify-center p-0 sm:p-4"
        >
          <div className="ps-modal-panel bg-white w-full sm:max-w-md rounded-t-xl sm:rounded-xl overflow-hidden shadow-ps-modal border border-ps-border">
            <div className="bg-ps-dark text-white px-5 py-3.5 flex items-center justify-between">
              <h3 id="payment-modal-title" className="font-extrabold text-sm ps-num">
                {t(
                  locale,
                  `دفع إلكتروني أو تقسيم (${cartNetTotal} ج.م)`,
                  `Digital or Split Payment (${cartNetTotal} EGP)`
                )}
              </h3>
              <button
                type="button"
                onClick={() => setPaymentModalOpen(false)}
                aria-label={t(locale, 'إغلاق', 'Close')}
                className="w-8 h-8 rounded-lg bg-slate-800 hover:bg-slate-700 text-slate-200 flex items-center justify-center"
              >
                <X className="w-4 h-4" />
              </button>
            </div>
            <div className="h-1 bg-brand-600 w-full" aria-hidden="true" />

            <div className="p-5 safe-sheet-bottom sm:pb-5 space-y-4">
              <div
                role="tablist"
                aria-label={t(locale, 'طريقة الدفع', 'Payment mode')}
                className="grid grid-cols-2 bg-ps-recessed border border-ps-border p-1 rounded-lg text-xs font-extrabold"
              >
                <button
                  type="button"
                  role="tab"
                  aria-selected={!isSplitMode}
                  onClick={() => setIsSplitMode(false)}
                  className={`min-h-[38px] py-2 rounded-md transition-colors ${
                    !isSplitMode
                      ? 'bg-ps-dark text-white shadow-sm'
                      : 'text-ps-muted hover:text-ps-navy hover:bg-white/70'
                  }`}
                >
                  {t(locale, 'وسيلة دفع واحدة', 'Single method')}
                </button>
                <button
                  type="button"
                  role="tab"
                  aria-selected={isSplitMode}
                  onClick={() => setIsSplitMode(true)}
                  className={`min-h-[38px] py-2 rounded-md transition-colors ${
                    isSplitMode
                      ? 'bg-ps-dark text-white shadow-sm'
                      : 'text-ps-muted hover:text-ps-navy hover:bg-white/70'
                  }`}
                >
                  {t(locale, 'تقسيم (نقدي + إلكتروني)', 'Split (Cash + Digital)')}
                </button>
              </div>

              {!isSplitMode ? (
                <div className="space-y-3.5">
                  <div className="grid grid-cols-3 gap-2">
                    {(
                      [
                        { id: 'INSTAPAY', label: 'InstaPay' },
                        { id: 'WALLET', label: t(locale, 'محفظة موبايل', 'Wallet') },
                        { id: 'CARD', label: t(locale, 'فيزا / كارت', 'Card') },
                      ] as { id: PaymentMethod; label: string }[]
                    ).map((m) => (
                      <button
                        key={m.id}
                        type="button"
                        onClick={() => setPrimaryMethod(m.id)}
                        className={`min-h-[60px] py-2.5 px-2 rounded-lg border text-xs font-extrabold flex flex-col items-center justify-center gap-1 transition-colors ${
                          primaryMethod === m.id
                            ? 'border-brand-600 bg-brand-600 text-white'
                            : 'border-ps-border bg-white text-ps-navy hover:bg-ps-recessed'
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
                    {t(
                      locale,
                      `تأكيد التحصيل (${cartNetTotal} ج.م - ${primaryMethod})`,
                      `Confirm Payment (${cartNetTotal} EGP - ${primaryMethod})`
                    )}
                  </button>
                </div>
              ) : (
                <div className="space-y-3.5">
                  <div>
                    <label
                      htmlFor="split-cash-part"
                      className="block text-xs font-extrabold text-ps-navy mb-1"
                    >
                      {t(locale, 'المبلغ المدفوع نقداً (كاش):', 'Cash amount paid:')}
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
                  <div className="flex items-center justify-between text-xs font-extrabold ps-well p-3">
                    <span className="text-ps-muted">
                      {t(locale, 'المتبقي إلكترونياً:', 'Remaining digital:')}
                    </span>
                    <span className="text-base font-black text-brand-800 ps-num">
                      {roundMoney(Math.max(0, cartNetTotal - Number(cashPart || 0)))} {currencyLabel}
                    </span>
                  </div>
                  <div className="grid grid-cols-3 gap-2">
                    {(
                      [
                        { id: 'INSTAPAY', label: 'InstaPay' },
                        { id: 'WALLET', label: t(locale, 'محفظة', 'Wallet') },
                        { id: 'CARD', label: t(locale, 'فيزا', 'Card') },
                      ] as { id: PaymentMethod; label: string }[]
                    ).map((m) => (
                      <button
                        key={m.id}
                        type="button"
                        onClick={() => setSecondMethod(m.id)}
                        className={`min-h-[42px] py-2 rounded-lg border text-xs font-extrabold transition-colors ${
                          secondMethod === m.id
                            ? 'border-brand-600 bg-brand-600 text-white'
                            : 'border-ps-border bg-white text-ps-navy hover:bg-ps-recessed'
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
                    {t(
                      locale,
                      `إتمام البيع المقسّم (${cartNetTotal} ج.م)`,
                      `Complete Split Sale (${cartNetTotal} EGP)`
                    )}
                  </button>
                </div>
              )}
            </div>
          </div>
        </div>
      )}

      {/* Recent Sales & 1-Tap Customer Return Drawer */}
      {historyOpen && (
        <div
          role="dialog"
          aria-modal="true"
          aria-labelledby="recent-sales-title"
          className="ps-modal-backdrop fixed inset-0 z-50 bg-ps-dark/75 flex items-end sm:items-center justify-center p-0 sm:p-4"
        >
          <div className="ps-modal-panel bg-white w-full sm:max-w-lg rounded-t-xl sm:rounded-xl overflow-hidden shadow-ps-modal border border-ps-border max-h-[88vh] flex flex-col">
            <div className="bg-ps-dark text-white px-5 py-3.5 flex items-center justify-between shrink-0">
              <div className="flex items-center gap-2">
                <History className="w-4 h-4 text-brand-400" />
                <h3 id="recent-sales-title" className="font-extrabold text-sm">
                  {t(locale, 'آخر المبيعات ومرتجعات العملاء', 'Recent Sales & Returns')}
                </h3>
              </div>
              <button
                type="button"
                onClick={() => setHistoryOpen(false)}
                aria-label={t(locale, 'إغلاق', 'Close')}
                className="w-8 h-8 rounded-lg bg-slate-800 hover:bg-slate-700 text-slate-200 flex items-center justify-center"
              >
                <X className="w-4 h-4" />
              </button>
            </div>
            <div className="h-1 bg-brand-600 w-full shrink-0" aria-hidden="true" />

            <div className="p-4 overflow-y-auto divide-y divide-ps-border space-y-3 safe-sheet-bottom sm:pb-4">
              {recentSales.length === 0 ? (
                <p className="text-center text-sm font-semibold text-ps-muted py-10">
                  {t(locale, 'لا توجد مبيعات مسجلة بعد.', 'No sales recorded yet.')}
                </p>
              ) : (
                recentSales.map((sale) => (
                  <div key={sale.id} className="pt-3 first:pt-0 space-y-2">
                    <div className="flex items-center justify-between gap-2 flex-wrap">
                      <button
                        type="button"
                        onClick={() => setSelectedSale(sale)}
                        className="flex items-center gap-2 text-start group rounded focus-visible:outline-2"
                      >
                        <span className="ps-stamp font-bold group-hover:border-brand-600 group-hover:text-brand-800 transition-colors">
                          {sale.receiptNumber}
                        </span>
                        <span className="text-xs text-ps-muted font-semibold">
                          {new Date(sale.createdAt).toLocaleTimeString(
                            locale === 'en' ? 'en-EG' : 'ar-EG',
                            { hour: '2-digit', minute: '2-digit' }
                          )}{' '}
                          • {sale.createdByUserName}
                        </span>
                      </button>
                      <div className="flex items-center gap-2 ps-num">
                        <span className="font-black text-sm text-brand-800">
                          {sale.totalAmount} {currencyLabel}
                        </span>
                        {sale.status !== 'COMPLETED' && (
                          <span className="px-2 py-0.5 rounded text-[10px] font-extrabold bg-red-100 text-red-900 border border-red-300">
                            {sale.status === 'RETURNED'
                              ? t(locale, 'مرتجع', 'Returned')
                              : t(locale, 'ملغاة', 'Voided')}
                          </span>
                        )}
                      </div>
                    </div>

                    <div className="flex flex-wrap gap-1.5">
                      {(sale.payments ?? []).map((p, idx) => (
                        <span
                          key={`${sale.id}-pay-${idx}`}
                          className="px-2 py-0.5 rounded bg-brand-50 text-brand-900 border border-brand-200 text-[10px] font-extrabold ps-num"
                        >
                          {getPaymentMethodLabel(p.method, locale)}: {p.amount} {currencyLabel}
                        </span>
                      ))}
                      {sale.status !== 'COMPLETED' && sale.statusChangedByUserName && (
                        <span className="px-2 py-0.5 rounded bg-ps-recessed text-ps-muted border border-ps-border text-[10px] font-bold">
                          {sale.status === 'VOIDED'
                            ? t(locale, 'أُلغيت بواسطة', 'Voided by')
                            : t(locale, 'مرتجع بواسطة', 'Returned by')}
                          : {sale.statusChangedByUserName}
                        </span>
                      )}
                    </div>

                    <div className="text-xs text-slate-700 font-medium leading-relaxed">
                      {sale.items
                        .map(
                          (i) =>
                            `${i.productName} (${i.unitQuantity} ${formatUnitForLocale(i.unitType, locale)})`
                        )
                        .join(locale === 'en' ? ', ' : ' ، ')}
                    </div>

                    <div className="flex flex-wrap gap-2 pt-1">
                      <button
                        type="button"
                        onClick={() => setSelectedSale(sale)}
                        className="min-h-[36px] px-3 py-1.5 rounded-lg bg-brand-50 hover:bg-brand-100 text-brand-900 border border-brand-200 text-xs font-extrabold flex items-center gap-1.5 transition-colors"
                      >
                        <Eye className="w-3.5 h-3.5 shrink-0" />
                        <span>{t(locale, 'عرض الفاتورة', 'View Details')}</span>
                      </button>
                      {sale.status === 'COMPLETED' && canReturn && (
                        <button
                          type="button"
                          onClick={() => void handleReturnOrVoid(sale.id, 'RETURN')}
                          className="min-h-[36px] px-3 py-1.5 rounded-lg bg-amber-50 hover:bg-amber-100 text-amber-950 border border-amber-300 text-xs font-extrabold flex items-center gap-1.5 transition-colors"
                        >
                          <RotateCcw className="w-3.5 h-3.5" />
                          <span>{t(locale, 'مرتجع عميل', 'Customer Return')}</span>
                        </button>
                      )}
                      {sale.status === 'COMPLETED' && canVoid && (
                        <button
                          type="button"
                          onClick={() => void handleReturnOrVoid(sale.id, 'VOID')}
                          className="min-h-[36px] px-3 py-1.5 rounded-lg bg-red-50 hover:bg-red-100 text-red-800 border border-red-300 text-xs font-extrabold transition-colors"
                        >
                          {t(locale, 'إلغاء الفاتورة', 'Void Invoice')}
                        </button>
                      )}
                    </div>
                  </div>
                ))
              )}
            </div>
          </div>
        </div>
      )}

      {/* Full Sale Invoice Details Popup */}
      <SaleInvoiceDetailsModal sale={selectedSale} onClose={() => setSelectedSale(null)} />
    </div>
  );
};
