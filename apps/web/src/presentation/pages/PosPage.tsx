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
import {
  Badge,
  Button,
  EmptyState,
  Modal,
  NumericInput,
  SearchInput,
  SegmentedTabs,
} from '../components/ui';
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
  const [paymentMode, setPaymentMode] = useState<'single' | 'split'>('single');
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
              `محظور البيع: "${product.name}" منتهي الصلاحية بالكامل على الرف.`,
              `Blocked: "${product.name}" is completely expired on shelf.`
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
        setPaymentMode('single');
        setLastCompletedSale(sale);
        showToast(
          t(
            locale,
            `تم البيع بنجاح (${sale.receiptNumber}) — ${formatMoney(sale.totalAmount, locale)} ج.م`,
            `Sale completed (${sale.receiptNumber}) — ${formatMoney(sale.totalAmount, locale)} EGP`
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
    <div className={`px-3 py-4 sm:px-5 sm:py-5 max-w-7xl mx-auto ${cart.length > 0 ? 'pb-28 lg:pb-6' : ''}`}>
      <div className="grid grid-cols-1 lg:grid-cols-12 gap-5 items-start">
        {/* Start Column (7 cols): Search, Pinned Strip & Unified Hairline Quick-Pick Ledger */}
        <div className="lg:col-span-7 space-y-4 min-w-0">
          {/* Primary Search & Actions Bar */}
          <div className="flex gap-2">
            <SearchInput
              ref={searchInputRef}
              size="lg"
              data-scanner-ready="true"
              containerClassName="flex-1"
              value={searchQuery}
              onValueChange={setSearchQuery}
              shortcut="F2"
              clearLabel={t(locale, 'مسح البحث', 'Clear search')}
              aria-label={t(locale, 'البحث عن دواء أو باركود', 'Search medicine or barcode')}
              placeholder={t(
                locale,
                'ابحث باسم الدواء، المادة الفعالة، أو الباركود...',
                'Search trade name, active ingredient, or barcode...'
              )}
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
            />

            <ActionTooltip label={t(locale, 'مسح الباركود بالكاميرا', 'Scan barcode with camera')} placement="bottom">
              <Button
                variant="secondary"
                className="min-h-[46px] px-3 sm:px-3.5 shrink-0"
                onClick={() => setScannerOpen(true)}
                aria-label={t(locale, 'مسح الباركود بالكاميرا', 'Scan barcode')}
                icon={<Camera className="w-4 h-4 text-ink-secondary" />}
              >
                <span className="hidden sm:inline">{t(locale, 'باركود', 'Scan')}</span>
              </Button>
            </ActionTooltip>

            <ActionTooltip label={t(locale, 'سجل الفواتير والمرتجعات', 'Recent sales & returns')} placement="bottom">
              <Button
                variant="secondary"
                className="min-h-[46px] px-3 sm:px-3.5 shrink-0"
                onClick={() => setHistoryOpen(true)}
                aria-label={t(locale, 'سجل الفواتير والمرتجعات', 'Recent sales & returns')}
                icon={<History className="w-4 h-4 text-ink-secondary" />}
              >
                <span className="hidden sm:inline">{t(locale, 'الفواتير', 'Invoices')}</span>
              </Button>
            </ActionTooltip>
          </div>

          {/* Last Sale Inline Confirmation Strip */}
          {lastCompletedSale && cart.length === 0 && (
            <div className="bg-success-soft border border-success-border rounded-lg px-3.5 py-2.5 flex items-center justify-between gap-2 text-xs">
              <div className="flex items-center gap-2 font-medium text-success min-w-0">
                <CheckCircle2 className="w-4 h-4 shrink-0" aria-hidden="true" />
                <span className="truncate ps-num flex items-center gap-1.5 flex-wrap">
                  <span>{t(locale, 'تمت الفاتورة:', 'Last sale:')}</span>
                  <span className="ps-stamp bg-white border-success-border text-success">
                    {lastCompletedSale.receiptNumber}
                  </span>
                  <span className="font-semibold">
                    {formatMoney(lastCompletedSale.totalAmount, locale)} {currencyLabel}
                  </span>
                </span>
              </div>
              <div className="flex items-center gap-3 shrink-0">
                <button
                  type="button"
                  onClick={() => setSelectedSale(lastCompletedSale)}
                  className="text-xs font-medium text-success hover:underline underline-offset-4 inline-flex items-center gap-1 shrink-0"
                >
                  <Eye className="w-3.5 h-3.5 shrink-0" aria-hidden="true" />
                  <span>{t(locale, 'عرض', 'View')}</span>
                </button>
                <button
                  type="button"
                  onClick={() => setLastCompletedSale(null)}
                  aria-label={t(locale, 'إخفاء', 'Dismiss')}
                  className="text-success/80 hover:text-success p-0.5 rounded"
                >
                  <X className="w-3.5 h-3.5" />
                </button>
              </div>
            </div>
          )}

          {/* Inline Pinned Fast-Movers Strip (plain — no enclosing card box) */}
          {pinnedProducts.length > 0 && (
            <div className="flex flex-wrap items-center gap-1.5">
              <span className="inline-flex items-center gap-1 text-xs font-medium text-ink-muted me-1">
                <Pin className="w-3.5 h-3.5 text-primary shrink-0" aria-hidden="true" />
                <span>{t(locale, 'سريع:', 'Pinned:')}</span>
              </span>
              {pinnedProducts.map((p) => {
                const pBatches = batchesByProduct.get(p.id) ?? [];
                const inspection = inspectProductBatches(pBatches);
                const activeBoxPrice =
                  inspection.primaryFefoBatch?.salePricePerBox ?? p.defaultBoxSalePrice;
                const out = inspection.totalSellableBaseUnits <= 0;
                return (
                  <div
                    key={`pin-${p.id}`}
                    className={`inline-flex items-stretch rounded-md border overflow-hidden text-xs bg-surface ${
                      out
                        ? 'border-border opacity-60'
                        : 'border-border-strong hover:border-primary'
                    }`}
                  >
                    <button
                      type="button"
                      onClick={() => addProductToCart(p)}
                      className="min-h-[34px] px-2.5 py-1 font-medium text-ink-primary hover:bg-primary-soft transition-colors inline-flex items-center gap-1.5"
                    >
                      <span className="max-w-[140px] truncate">{p.name}</span>
                      <span className="text-primary font-semibold ps-num">
                        {formatMoney(activeBoxPrice, locale)} {currencyShort}
                      </span>
                    </button>
                    <button
                      type="button"
                      onClick={() => void togglePinProduct(p)}
                      aria-label={t(locale, `إلغاء تثبيت ${p.name}`, `Unpin ${p.name}`)}
                      className="px-1.5 border-s border-border text-ink-muted hover:bg-danger-soft hover:text-danger flex items-center justify-center transition-colors"
                    >
                      <X className="w-3 h-3" />
                    </button>
                  </div>
                );
              })}
            </div>
          )}

          {/* Unified Ruled Medicine Quick-Pick Surface */}
          <div className="bg-surface border border-border rounded-[10px] overflow-hidden">
            <div className="px-4 py-2.5 bg-subtle/60 border-b border-border flex items-center justify-between gap-2 text-xs text-ink-secondary">
              <span className="font-medium">
                {searchQuery.trim()
                  ? t(locale, 'نتائج البحث', 'Search Results')
                  : t(locale, 'الأصناف المتاحة للاختيار السريع', 'Quick-Pick Medicines')}
              </span>
              <span className="ps-num text-ink-muted">{filteredProducts.length}</span>
            </div>

            {filteredProducts.length === 0 ? (
              <EmptyState
                title={t(locale, `لا يوجد صنف مطابق لـ «${searchQuery}»`, `No medicine matches "${searchQuery}"`)}
                description={t(
                  locale,
                  'يمكنك إضافته بالاسم أو الباركود من قسم «المخزون».',
                  'Add it from the Inventory section using smart lookup or barcode scan.'
                )}
              />
            ) : (
              <div className="grid grid-cols-1 sm:grid-cols-2">
                {filteredProducts.map((product, idx) => {
                  const pBatches = batchesByProduct.get(product.id) ?? [];
                  const inspection = inspectProductBatches(pBatches);
                  const isOutOfStock = inspection.totalSellableBaseUnits <= 0;
                  const isOnlyExpired = isOutOfStock && inspection.totalExpiredBaseUnits > 0;
                  const activeBoxPrice =
                    inspection.primaryFefoBatch?.salePricePerBox ?? product.defaultBoxSalePrice;
                  const inCart = cart.find((c) => c.product.id === product.id);
                  const pinned = isProductPinned(product);
                  const isEndCol = idx % 2 === 1;

                  return (
                    <div
                      key={product.id}
                      className={`group flex flex-col justify-between border-b border-border last:border-b-0 ${
                        isEndCol ? 'sm:border-s sm:border-border' : ''
                      } ${
                        isOnlyExpired
                          ? 'bg-danger-soft/50'
                          : isOutOfStock
                            ? 'bg-subtle/40 opacity-70'
                            : inCart
                              ? 'bg-primary-soft/70'
                              : 'bg-surface hover:bg-subtle/40'
                      } transition-colors`}
                    >
                      <button
                        type="button"
                        onClick={() => addProductToCart(product)}
                        className="text-start px-4 pt-3.5 pb-2 w-full flex items-start justify-between gap-3"
                      >
                        <div className="min-w-0 flex-1 space-y-0.5">
                          <div className="flex items-start gap-1.5 flex-wrap">
                            <BidiText
                              text={product.name}
                              className="font-semibold text-[15px] text-ink-primary leading-snug line-clamp-2"
                            />
                            {inCart && (
                              <Badge tone="primary" className="ps-num">
                                {inCart.unitQuantity} {formatUnitForLocale(inCart.unitType, locale)}
                              </Badge>
                            )}
                          </div>
                          {product.activeIngredient && (
                            <div
                              dir="auto"
                              className="text-xs text-ink-muted truncate"
                            >
                              {product.activeIngredient}
                            </div>
                          )}
                        </div>

                        <div className="text-end shrink-0 ps-num">
                          <div className="font-semibold text-base text-primary leading-tight">
                            {formatMoney(activeBoxPrice, locale)}{' '}
                            <span className="text-xs font-normal text-ink-muted">{currencyShort}</span>
                          </div>
                          {product.allowStripSale && product.stripsPerBox > 1 && (
                            <div className="text-xs text-ink-muted mt-0.5">
                              {t(locale, 'شريط:', 'Strip:')}{' '}
                              {getUnitPriceFromBoxPrice(product, activeBoxPrice, 'STRIP')} {currencyShort}
                            </div>
                          )}
                        </div>
                      </button>

                      <div className="flex items-center justify-between gap-2 px-4 pb-3 pt-0.5 flex-wrap">
                        <div className="flex items-center gap-2 flex-wrap min-w-0">
                          {isOnlyExpired ? (
                            <Badge tone="danger" icon={<Ban className="w-3 h-3" />}>
                              {t(locale, 'منتهي الصلاحية', 'Expired (Blocked)')}
                            </Badge>
                          ) : isOutOfStock ? (
                            <span className="text-xs text-ink-muted">
                              {t(locale, 'غير متوفر', 'Out of stock')}
                            </span>
                          ) : (
                            <span className="text-xs text-ink-secondary ps-num">
                              {formatStockForLocale(product, inspection.totalSellableBaseUnits, locale)}
                            </span>
                          )}

                          {inspection.hasMultiplePrices && (
                            <Badge tone="warning" icon={<AlertTriangle className="w-3 h-3" />} className="ps-num">
                              {inspection.distinctSalePrices.join(' / ')} {currencyShort}
                            </Badge>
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
                            className={`w-7 h-7 rounded-md inline-flex items-center justify-center transition-colors shrink-0 ${
                              pinned
                                ? 'text-primary bg-primary-soft hover:bg-[#dfeeec]'
                                : 'text-ink-muted hover:text-ink-primary hover:bg-subtle'
                            }`}
                          >
                            {pinned ? (
                              <PinOff className="w-3.5 h-3.5" />
                            ) : (
                              <Pin className="w-3.5 h-3.5" />
                            )}
                          </button>
                        </ActionTooltip>
                      </div>
                    </div>
                  );
                })}
              </div>
            )}
          </div>
        </div>

        {/* End Column (5 cols): Sticky Active Sale Invoice — Clean Light Header */}
        <div
          ref={invoiceSectionRef}
          id="active-pos-invoice"
          className="lg:col-span-5 bg-surface border border-border rounded-[10px] shadow-ps-elevated overflow-hidden lg:sticky lg:top-[76px]"
        >
          {/* Light Structural Header */}
          <div className="px-4 py-3.5 bg-surface border-b border-border flex items-center justify-between gap-2">
            <div className="flex items-center gap-2 min-w-0">
              <Receipt className="w-4 h-4 text-primary shrink-0" aria-hidden="true" />
              <h2 className="font-semibold text-[15px] text-ink-primary truncate">
                {t(locale, 'فاتورة البيع الحالية', 'Active Sale Invoice')}
              </h2>
              {cart.length > 0 && (
                <Badge tone="primary" className="ps-num">
                  {cart.length}
                </Badge>
              )}
            </div>
            {cart.length > 0 && (
              <Button
                variant="ghost"
                size="sm"
                icon={<Trash2 className="w-3.5 h-3.5" />}
                onClick={() => {
                  setCart([]);
                  setInvoiceDiscount(0);
                }}
                className="text-danger hover:bg-danger-soft hover:text-danger px-2.5"
              >
                {t(locale, 'تفريغ', 'Clear')}
              </Button>
            )}
          </div>

          {/* Cart Items */}
          <div className="divide-y divide-border max-h-[52vh] overflow-y-auto bg-surface">
            {evaluatedCart.length === 0 ? (
              <EmptyState
                icon={<Receipt className="w-6 h-6 text-ink-muted/70" />}
                title={t(locale, 'السلة فارغة', 'Invoice is empty')}
                description={t(
                  locale,
                  'اضغط على أي صنف أو امسح الباركود لبدء البيع. يتم صرف التشغيلة الأقرب انتهاءً تلقائياً.',
                  'Tap any medicine or scan a barcode to start. Nearest-expiry batches dispatch automatically.'
                )}
              />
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
                  <div key={item.product.id} className="p-4 space-y-2.5 bg-surface">
                    <div className="flex items-start justify-between gap-2">
                      <div className="min-w-0 space-y-1">
                        <div className="font-semibold text-[15px] text-ink-primary leading-snug">
                          <BidiText text={item.product.name} />
                        </div>
                        {fefo && (
                          <div className="flex flex-wrap items-center gap-1.5 text-xs text-ink-muted">
                            <span className="ps-stamp">
                              LOT {fefo.allocations.map((a) => a.batchNumber).join('+')}
                            </span>
                            <span className="ps-stamp">
                              EXP {fefo.allocations[0]?.expiryDate.slice(0, 7)}
                            </span>
                          </div>
                        )}
                      </div>
                      <ActionTooltip label={t(locale, 'حذف الصنف', 'Remove item')}>
                        <button
                          type="button"
                          onClick={() => removeCartItem(item.product.id)}
                          aria-label={t(locale, 'حذف الصنف', 'Remove item')}
                          className="w-8 h-8 inline-flex items-center justify-center text-ink-muted hover:text-danger hover:bg-danger-soft rounded-md shrink-0 transition-colors"
                        >
                          <X className="w-4 h-4" />
                        </button>
                      </ActionTooltip>
                    </div>

                    {/* Dosage-Band Unit Switcher (Box / Strip / Piece) */}
                    {units.length > 1 && (
                      <div
                        role="group"
                        aria-label={t(locale, 'وحدة البيع', 'Dispensing unit')}
                        className="grid gap-1 p-1 rounded-lg bg-subtle border border-border"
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
                              className={`min-w-0 min-h-[36px] py-1.5 px-1.5 sm:px-2 rounded-md text-xs font-medium text-center leading-tight transition-colors ps-num ${
                                selected
                                  ? 'bg-primary text-white'
                                  : 'bg-surface text-ink-secondary hover:text-ink-primary'
                              }`}
                            >
                              {u.label} ({uPrice} {currencyShort})
                            </button>
                          );
                        })}
                      </div>
                    )}

                    {/* Multi-Price Shelf Selector ("أزمة التسعيرتين") */}
                    {inspection.hasMultiplePrices && (
                      <div className="bg-warning-soft border-y border-warning-border -mx-4 px-4 py-2.5 space-y-2">
                        <div className="text-xs font-medium text-warning flex items-center gap-1.5">
                          <AlertTriangle className="w-3.5 h-3.5 shrink-0" aria-hidden="true" />
                          <span>
                            {t(
                              locale,
                              'تسعيرتان على الرف — اختر السعر المطبوع على العلبة:',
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
                                className={`min-h-[34px] px-2.5 py-1 rounded-md text-xs font-medium border transition-colors ps-num ${
                                  isSelected
                                    ? 'bg-warning text-white border-warning'
                                    : 'bg-surface text-warning border-warning-border hover:bg-[#fef3c7]'
                                }`}
                              >
                                {formatMoney(b.salePricePerBox, locale)} {currencyLabel} ({b.batchNumber} •{' '}
                                {formatStockForLocale(item.product, b.quantityBaseUnits, locale)})
                              </button>
                            );
                          })}
                        </div>
                      </div>
                    )}

                    {error && (
                      <div
                        role="alert"
                        className="text-xs font-medium text-danger bg-danger-soft border border-danger-border px-3 py-2 rounded-lg"
                      >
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
                          className="w-9 h-9 rounded-lg bg-surface hover:bg-subtle border border-border-strong flex items-center justify-center text-ink-primary transition-colors"
                        >
                          <Minus className="w-4 h-4" />
                        </button>
                        <span className="min-w-[4.5rem] text-center font-semibold text-sm text-ink-primary ps-num">
                          {item.unitQuantity}{' '}
                          <span className="text-xs font-normal text-ink-muted">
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
                          className="w-9 h-9 rounded-lg bg-primary hover:bg-primary-hover text-white flex items-center justify-center transition-colors"
                        >
                          <Plus className="w-4 h-4" />
                        </button>
                      </div>

                      <div className="text-end ps-num font-semibold text-base text-ink-primary">
                        {formatMoney(lineNet, locale)}{' '}
                        <span className="text-xs font-normal text-ink-muted">{currencyLabel}</span>
                      </div>
                    </div>
                  </div>
                );
              })
            )}
          </div>

          {/* Checkout Footer */}
          {cart.length > 0 && (
            <div className="p-4 bg-subtle/70 border-t border-border space-y-3.5">
              <div className="flex items-center justify-between gap-3">
                <label
                  htmlFor="pos-invoice-discount"
                  className="text-[13px] font-medium text-ink-secondary shrink-0"
                >
                  {t(locale, 'خصم الفاتورة', 'Invoice discount')}
                </label>
                <NumericInput
                  id="pos-invoice-discount"
                  size="sm"
                  min={0}
                  step="0.5"
                  align="center"
                  suffix={currencyShort}
                  value={invoiceDiscount || ''}
                  onChange={(e) => setInvoiceDiscount(Math.max(0, Number(e.target.value || 0)))}
                  placeholder="0"
                  containerClassName="w-32"
                />
              </div>

              <div className="flex items-baseline justify-between pt-3 border-t border-dashed border-border-strong">
                <span className="text-sm font-semibold text-ink-primary">
                  {t(locale, 'الإجمالي المطلوب', 'Total Due')}
                </span>
                <span className="text-[28px] font-bold text-primary ps-num leading-none">
                  {formatMoney(cartNetTotal, locale)}{' '}
                  <span className="text-sm font-medium text-ink-muted">{currencyLabel}</span>
                </span>
              </div>

              <div className="grid grid-cols-1 sm:grid-cols-12 gap-2">
                <Button
                  variant="primary"
                  size="lg"
                  disabled={hasCartErrors || !canSell}
                  onClick={() => void executeCheckout([{ method: 'CASH', amount: cartNetTotal }])}
                  icon={<Banknote className="w-5 h-5" />}
                  className="sm:col-span-8 ps-num"
                >
                  <span>
                    {t(
                      locale,
                      `تحصيل نقدي (${formatMoney(cartNetTotal, locale)} ج)`,
                      `Cash (${formatMoney(cartNetTotal, locale)} EGP)`
                    )}
                  </span>
                  <kbd className="hidden lg:inline-flex px-1.5 py-0.5 rounded bg-white/15 border border-white/25 text-xs font-mono leading-none">
                    F9
                  </kbd>
                </Button>

                <Button
                  variant="secondary"
                  size="lg"
                  disabled={hasCartErrors || !canSell}
                  onClick={() => {
                    setCashPart(String(Math.floor(cartNetTotal / 2)));
                    setPaymentModalOpen(true);
                  }}
                  icon={<SplitSquareVertical className="w-4 h-4 text-ink-secondary" />}
                  className="sm:col-span-4 text-xs sm:text-[13px] px-2.5"
                >
                  {t(locale, 'دفع إلكتروني', 'Split / Pay')}
                </Button>
              </div>
            </div>
          )}
        </div>
      </div>

      {/* Mobile Floating Checkout Strip (<lg) */}
      {cart.length > 0 && (
        <div className="lg:hidden fixed bottom-[68px] inset-x-3 z-20 bg-surface border border-border-strong rounded-[10px] px-3 py-2 shadow-ps-elevated flex items-center justify-between gap-2">
          <button
            type="button"
            onClick={() => focusAndHighlightElement(invoiceSectionRef.current)}
            className="flex items-center gap-2.5 min-w-0 text-start"
          >
            <Badge tone="primary" className="ps-num">
              {cart.length}
            </Badge>
            <div className="min-w-0">
              <div className="text-sm font-semibold text-ink-primary ps-num truncate leading-tight">
                {formatMoney(cartNetTotal, locale)} {currencyLabel}
              </div>
              <div className="text-xs text-primary font-medium inline-flex items-center gap-0.5">
                <span>{t(locale, 'مراجعة الفاتورة', 'Review invoice')}</span>
                <ChevronDown className="w-3 h-3" />
              </div>
            </div>
          </button>

          <Button
            variant="primary"
            size="sm"
            disabled={hasCartErrors || !canSell}
            onClick={() => void executeCheckout([{ method: 'CASH', amount: cartNetTotal }])}
            icon={<Banknote className="w-4 h-4" />}
            className="min-h-[40px] px-3.5 shrink-0"
          >
            {t(locale, 'تحصيل نقدي', 'Cash')}
          </Button>
        </div>
      )}

      {/* Camera Barcode Modal */}
      <CameraScannerModal
        isOpen={scannerOpen}
        onClose={() => setScannerOpen(false)}
        onDetected={handleBarcodeDetected}
      />

      {/* Digital / Split Payment Modal */}
      <Modal
        isOpen={paymentModalOpen}
        onClose={() => setPaymentModalOpen(false)}
        title={t(locale, 'دفع إلكتروني أو تقسيم', 'Digital or Split Payment')}
        subtitle={
          <span className="ps-num">
            {t(locale, 'المبلغ المطلوب:', 'Amount due:')} {formatMoney(cartNetTotal, locale)}{' '}
            {currencyLabel}
          </span>
        }
        closeLabel={t(locale, 'إغلاق', 'Close')}
        size="md"
        bodyClassName="p-5 space-y-4"
      >
        <SegmentedTabs
          variant="segmented"
          fullWidth
          ariaLabel={t(locale, 'طريقة الدفع', 'Payment mode')}
          value={paymentMode}
          onChange={setPaymentMode}
          options={[
            { id: 'single', label: t(locale, 'وسيلة دفع واحدة', 'Single method') },
            { id: 'split', label: t(locale, 'تقسيم (نقدي + إلكتروني)', 'Split payment') },
          ]}
        />

        {paymentMode === 'single' ? (
          <div className="space-y-4">
            <div className="grid grid-cols-3 gap-2">
              {(
                [
                  { id: 'INSTAPAY', label: 'InstaPay' },
                  { id: 'WALLET', label: t(locale, 'محفظة', 'Wallet') },
                  { id: 'CARD', label: t(locale, 'بطاقة', 'Card') },
                ] as { id: PaymentMethod; label: string }[]
              ).map((m) => (
                <button
                  key={m.id}
                  type="button"
                  onClick={() => setPrimaryMethod(m.id)}
                  className={`min-h-[60px] py-2.5 px-2 rounded-lg border text-[13px] font-medium flex flex-col items-center justify-center gap-1 transition-colors ${
                    primaryMethod === m.id
                      ? 'border-primary bg-primary-soft text-primary'
                      : 'border-border-strong bg-surface text-ink-primary hover:bg-subtle'
                  }`}
                >
                  <CreditCard className="w-4 h-4" aria-hidden="true" />
                  <span>{m.label}</span>
                </button>
              ))}
            </div>
            <Button
              variant="primary"
              size="lg"
              fullWidth
              onClick={() =>
                void executeCheckout([{ method: primaryMethod, amount: cartNetTotal }])
              }
              className="ps-num"
            >
              {t(
                locale,
                `تأكيد التحصيل (${formatMoney(cartNetTotal, locale)} ج.م)`,
                `Confirm Payment (${formatMoney(cartNetTotal, locale)} EGP)`
              )}
            </Button>
          </div>
        ) : (
          <div className="space-y-4">
            <NumericInput
              id="split-cash-part"
              label={t(locale, 'المبلغ المدفوع نقداً', 'Cash amount paid')}
              min={0}
              max={cartNetTotal}
              step="0.5"
              suffix={currencyLabel}
              value={cashPart}
              onChange={(e) => setCashPart(e.target.value)}
            />

            <div className="flex items-center justify-between text-sm ps-well px-3.5 py-2.5">
              <span className="text-ink-secondary">
                {t(locale, 'المتبقي إلكترونياً', 'Remaining digital')}
              </span>
              <span className="text-base font-semibold text-primary ps-num">
                {formatMoney(roundMoney(Math.max(0, cartNetTotal - Number(cashPart || 0))), locale)}{' '}
                {currencyLabel}
              </span>
            </div>

            <div className="grid grid-cols-3 gap-2">
              {(
                [
                  { id: 'INSTAPAY', label: 'InstaPay' },
                  { id: 'WALLET', label: t(locale, 'محفظة', 'Wallet') },
                  { id: 'CARD', label: t(locale, 'بطاقة', 'Card') },
                ] as { id: PaymentMethod; label: string }[]
              ).map((m) => (
                <button
                  key={m.id}
                  type="button"
                  onClick={() => setSecondMethod(m.id)}
                  className={`min-h-[42px] py-2 rounded-lg border text-[13px] font-medium transition-colors ${
                    secondMethod === m.id
                      ? 'border-primary bg-primary-soft text-primary'
                      : 'border-border-strong bg-surface text-ink-primary hover:bg-subtle'
                  }`}
                >
                  {m.label}
                </button>
              ))}
            </div>

            <Button
              variant="primary"
              size="lg"
              fullWidth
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
              className="ps-num"
            >
              {t(
                locale,
                `إتمام البيع المقسّم (${formatMoney(cartNetTotal, locale)} ج.م)`,
                `Complete Split Sale (${formatMoney(cartNetTotal, locale)} EGP)`
              )}
            </Button>
          </div>
        )}
      </Modal>

      {/* Recent Sales & Returns Modal */}
      <Modal
        isOpen={historyOpen}
        onClose={() => setHistoryOpen(false)}
        title={t(locale, 'آخر المبيعات والمرتجعات', 'Recent Sales & Returns')}
        closeLabel={t(locale, 'إغلاق', 'Close')}
        size="lg"
        bodyClassName="p-0"
      >
        {recentSales.length === 0 ? (
          <EmptyState
            icon={<History className="w-6 h-6" />}
            title={t(locale, 'لا توجد مبيعات مسجلة بعد', 'No sales recorded yet')}
          />
        ) : (
          <div className="divide-y divide-border">
            {recentSales.map((sale) => (
              <div key={sale.id} className="px-5 py-3.5 space-y-2">
                <div className="flex items-center justify-between gap-2 flex-wrap">
                  <button
                    type="button"
                    onClick={() => setSelectedSale(sale)}
                    className="flex items-center gap-2 text-start group rounded"
                  >
                    <span className="ps-stamp group-hover:border-primary group-hover:text-primary transition-colors">
                      {sale.receiptNumber}
                    </span>
                    <span className="text-xs text-ink-muted">
                      {new Date(sale.createdAt).toLocaleTimeString(
                        locale === 'en' ? 'en-EG' : 'ar-EG',
                        { hour: '2-digit', minute: '2-digit' }
                      )}{' '}
                      • {sale.createdByUserName}
                    </span>
                  </button>
                  <div className="flex items-center gap-2 ps-num">
                    <span className="font-semibold text-sm text-ink-primary">
                      {formatMoney(sale.totalAmount, locale)} {currencyLabel}
                    </span>
                    {sale.status !== 'COMPLETED' && (
                      <Badge tone={sale.status === 'RETURNED' ? 'warning' : 'danger'}>
                        {sale.status === 'RETURNED'
                          ? t(locale, 'مرتجع', 'Returned')
                          : t(locale, 'ملغاة', 'Voided')}
                      </Badge>
                    )}
                  </div>
                </div>

                <div className="text-xs text-ink-secondary leading-relaxed">
                  {sale.items
                    .map(
                      (i) =>
                        `${i.productName} (${i.unitQuantity} ${formatUnitForLocale(i.unitType, locale)})`
                    )
                    .join(locale === 'en' ? ', ' : ' ، ')}
                </div>

                <div className="flex flex-wrap items-center gap-1.5">
                  {(sale.payments ?? []).map((p, idx) => (
                    <Badge key={`${sale.id}-pay-${idx}`} tone="neutral" className="ps-num">
                      {getPaymentMethodLabel(p.method, locale)}: {formatMoney(p.amount, locale)}{' '}
                      {currencyShort}
                    </Badge>
                  ))}
                </div>

                <div className="flex flex-wrap items-center gap-2 pt-0.5">
                  <Button
                    variant="secondary"
                    size="sm"
                    icon={<Eye className="w-3.5 h-3.5" />}
                    onClick={() => setSelectedSale(sale)}
                  >
                    {t(locale, 'التفاصيل', 'Details')}
                  </Button>
                  {sale.status === 'COMPLETED' && canReturn && (
                    <Button
                      variant="secondary"
                      size="sm"
                      icon={<RotateCcw className="w-3.5 h-3.5 text-warning" />}
                      onClick={() => void handleReturnOrVoid(sale.id, 'RETURN')}
                    >
                      {t(locale, 'مرتجع', 'Return')}
                    </Button>
                  )}
                  {sale.status === 'COMPLETED' && canVoid && (
                    <Button
                      variant="destructive-outline"
                      size="sm"
                      onClick={() => void handleReturnOrVoid(sale.id, 'VOID')}
                    >
                      {t(locale, 'إلغاء', 'Void')}
                    </Button>
                  )}
                </div>
              </div>
            ))}
          </div>
        )}
      </Modal>

      <SaleInvoiceDetailsModal sale={selectedSale} onClose={() => setSelectedSale(null)} />
    </div>
  );
};
